import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { videoMetadata, VIDEO_ACCEPT, uploadVideoToBunny } from '../src/lib/video-upload.js'

const CHUNK_SIZE = 8 * 1024 * 1024
const credentials = {
  videoId: 'test-video', libraryId: '123', signature: 'test-signature',
  expirationTime: 2000000000, embedUrl: 'https://example.com/embed', thumbnailUrl: '', title: 'Sentadilla',
}

async function serverFor(t, handler) {
  const server = createServer(handler)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => {
    server.close(resolve)
    server.closeAllConnections()
  }))
  return `http://127.0.0.1:${server.address().port}/upload`
}

// El cliente Node de TUS recibe Buffer; el browser recibe File/Blob sin copiarlo.
function video(size) {
  return Object.assign(Buffer.alloc(size, 7), { name: 'sentadilla.MOV', size, type: '' })
}

test('acepta MOV en mayúsculas, sin MIME o con MIME genérico, y conserva otros videos', () => {
  assert.ok(VIDEO_ACCEPT.includes('.mov'))
  for (const type of ['', 'application/octet-stream', 'video/quicktime']) {
    const data = videoMetadata(new File(['video'], 'sentadilla.MOV', { type }), 'Sentadilla')
    assert.equal(data.type, 'video/quicktime')
  }
  assert.equal(videoMetadata(new File(['video'], 'test.mp4')).type, 'video/mp4')
  assert.equal(videoMetadata(new File(['video'], 'test.webm')).type, 'video/webm')
  assert.throws(() => videoMetadata(new File([], 'test.mov')), /vacío/)
  assert.throws(() => videoMetadata(new File(['text'], 'test.txt', { type: 'text/plain' })), /archivo de video/)
})

test('sube por bloques y reanuda desde el offset confirmado tras un fallo de red', async (t) => {
  let offset = 0
  let creations = 0
  let failed = false
  let heads = 0
  let uploadMetadata
  const chunks = []
  const endpoint = await serverFor(t, async (req, res) => {
    assert.equal(req.headers.authorizationsignature, credentials.signature)
    assert.equal(req.headers.videoid, credentials.videoId)
    assert.equal(req.headers.libraryid, credentials.libraryId)
    res.setHeader('Tus-Resumable', '1.0.0')
    if (req.method === 'POST') {
      creations++
      uploadMetadata = Object.fromEntries(req.headers['upload-metadata'].split(',').map((part) => {
        const [key, value] = part.split(' ')
        return [key, Buffer.from(value, 'base64').toString()]
      }))
      res.writeHead(201, { Location: `${endpoint}/1` }).end()
    } else if (req.method === 'HEAD') {
      heads++
      res.writeHead(200, { 'Upload-Offset': offset, 'Upload-Length': 2 * CHUNK_SIZE + 19 }).end()
    } else {
      assert.equal(req.method, 'PATCH')
      assert.equal(Number(req.headers['upload-offset']), offset)
      let received = 0
      for await (const chunk of req) received += chunk.length
      if (offset === CHUNK_SIZE && !failed) {
        failed = true
        res.writeHead(503).end()
        return
      }
      assert.ok(received <= CHUNK_SIZE)
      chunks.push(received)
      offset += received
      res.writeHead(204, { 'Upload-Offset': offset }).end()
    }
  })
  const progress = []
  const result = await uploadVideoToBunny(video(2 * CHUNK_SIZE + 19), { ...credentials, endpoint }, {
    onProgress: (value) => progress.push(value),
  })
  assert.deepEqual(chunks, [CHUNK_SIZE, CHUNK_SIZE, 19])
  assert.equal(creations, 1)
  assert.equal(heads, 1)
  assert.equal(failed, true)
  assert.equal(uploadMetadata.filetype, 'video/quicktime')
  assert.equal(uploadMetadata.title, 'Sentadilla')
  assert.equal(progress.at(-1), 100)
  assert.deepEqual(result, { videoId: credentials.videoId, embedUrl: credentials.embedUrl, thumbnailUrl: '' })
})

test('cancelar interrumpe la transferencia y nunca informa éxito', async (t) => {
  const controller = new AbortController()
  let requests = 0
  const progress = []
  const endpoint = await serverFor(t, (req, res) => {
    requests++
    if (req.method === 'POST') res.writeHead(201, { Location: `${endpoint}/1` }).end()
    else {
      req.on('error', () => {})
      req.once('data', () => controller.abort())
    }
  })
  await assert.rejects(uploadVideoToBunny(video(CHUNK_SIZE + 1), { ...credentials, endpoint }, {
    signal: controller.signal,
    onProgress: (value) => progress.push(value),
  }), { name: 'AbortError' })
  assert.equal(requests, 2)
  assert.ok(!progress.includes(100))
})

test('una autorización rechazada da un error claro y no se reintenta indefinidamente', async (t) => {
  let requests = 0
  const endpoint = await serverFor(t, (_req, res) => {
    requests++
    res.writeHead(401).end()
  })
  await assert.rejects(uploadVideoToBunny(video(100), { ...credentials, endpoint }), /autorización/)
  assert.equal(requests, 1)
})

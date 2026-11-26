const VIDEO_TYPES = {
  mov: 'video/quicktime',
  qt: 'video/quicktime',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  wmv: 'video/x-ms-wmv',
  flv: 'video/x-flv',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
  ts: 'video/mp2t',
}

// Algunos dispositivos entregan MOV sin MIME o como application/octet-stream.
export const VIDEO_ACCEPT = `video/*,${Object.keys(VIDEO_TYPES).map((ext) => `.${ext}`).join(',')}`

export function videoMetadata(file, title) {
  if (!file || typeof file.slice !== 'function' || !Number.isSafeInteger(file.size) || file.size <= 0) {
    throw new Error('Seleccioná un archivo de video que no esté vacío.')
  }
  const extension = file.name?.split('.').pop().toLowerCase()
  const type = VIDEO_TYPES[extension] || file.type
  if (!type || !/^video\/[a-z0-9.+-]+$/i.test(type)) {
    throw new Error('Seleccioná un archivo de video, por ejemplo MOV, MP4 o WebM.')
  }
  return {
    name: file.name.slice(0, 255),
    size: file.size,
    type,
    title: (title?.trim() || file.name).slice(0, 200),
  }
}

export async function uploadVideoToBunny(file, credentials, { signal, onProgress } = {}) {
  signal?.throwIfAborted()
  // El cliente TUS sólo se descarga al subir un video, fuera del bundle inicial.
  const { Upload } = await import('tus-js-client')
  signal?.throwIfAborted()
  const metadata = videoMetadata(file, credentials.title)

  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (err) => {
      if (settled) return
      settled = true
      signal?.removeEventListener('abort', abort)
      if (err) reject(err)
      else resolve({
        videoId: credentials.videoId,
        embedUrl: credentials.embedUrl,
        thumbnailUrl: credentials.thumbnailUrl,
      })
    }
    const upload = new Upload(file, {
      endpoint: credentials.endpoint,
      // Bloques secuenciales: consumo acotado también en celulares y proxies.
      chunkSize: 8 * 1024 * 1024,
      parallelUploads: 1,
      retryDelays: [0, 1000, 3000, 5000, 10000],
      // Cada autorización crea un video nuevo. No mezclar URLs de firmas previas.
      storeFingerprintForResuming: false,
      headers: {
        AuthorizationSignature: credentials.signature,
        AuthorizationExpire: String(credentials.expirationTime),
        LibraryId: credentials.libraryId,
        VideoId: credentials.videoId,
      },
      metadata: { filename: metadata.name, filetype: metadata.type, title: metadata.title },
      onProgress: (sent, total) => {
        if (!settled) onProgress?.(Math.min(99, Math.round(sent * 100 / total)))
      },
      onSuccess: () => {
        if (settled) return
        onProgress?.(100)
        finish()
      },
      onError: (err) => {
        const status = err.originalResponse?.getStatus()
        finish(new Error(status === 400 || status === 401 || status === 403
          ? 'La autorización del video venció o fue rechazada. Volvé a seleccionar el archivo.'
          : 'No se pudo subir el video. Revisá tu conexión e intentá de nuevo.'))
      },
    })
    const abort = () => {
      // Abort sin terminar el recurso remoto: Bunny no exige soportar DELETE de TUS.
      void upload.abort().catch(() => {})
      finish(new DOMException('Subida cancelada', 'AbortError'))
    }
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    else upload.start()
  })
}

import { useEffect, useState } from 'react'
import { Tag, Save, Loader2 } from 'lucide-react'
import Button from '../../components/Button'
import { Input } from '../../components/Field'
import { api } from '../../lib/api'

const fmt = (n) => new Intl.NumberFormat('es-AR').format(n)

// Panel para editar los precios de los planes. Cada plan tiene su precio base y,
// opcionalmente, un precio promocional (menor). Si hay promo, en la web se muestra
// el precio original tachado y el promocional al lado como "lo que paga el cliente".
export default function Precios() {
  const [plans, setPlans] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .adminListPlans()
      .then(setPlans)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
  }, [])

  const onSaved = (saved) => {
    setPlans((prev) => prev.map((p) => (p.id === saved.id ? { ...p, ...saved } : p)))
  }

  return (
    <div>
      <div className="mb-6">
        <p className="kicker text-muted">Catálogo</p>
        <h2 className="mt-1 font-display text-xl font-extrabold uppercase text-white">Precios</h2>
        <p className="mt-2 text-sm text-muted">
          Editá el precio base y, si querés, un <strong className="text-white">precio promocional</strong> menor. El
          precio promocional se muestra en la web al lado del precio original tachado y es el que paga el cliente. Al
          pagar con stablecoin (MetaMask) el monto se convierte a USD con la cotización del dólar cripto en el momento.
        </p>
      </div>

      {error && (
        <p className="mb-6 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>
      )}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="h-56 animate-pulse rounded-2xl bg-ink-2" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {plans.map((plan) => (
            <PlanPriceCard key={plan.id} plan={plan} onSaved={onSaved} />
          ))}
        </div>
      )}
    </div>
  )
}

function PlanPriceCard({ plan, onSaved }) {
  const [precio, setPrecio] = useState(String(plan.precio ?? ''))
  const [precioPromo, setPrecioPromo] = useState(plan.precioPromo != null ? String(plan.precioPromo) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [ok, setOk] = useState(false)

  const onSave = async (e) => {
    e.preventDefault()
    setError('')
    setOk(false)
    const precioNum = Number(precio)
    if (!Number.isFinite(precioNum) || precioNum <= 0) return setError('El precio debe ser un número positivo.')
    const promoRaw = precioPromo.trim()
    let promoNum = null
    if (promoRaw) {
      promoNum = Number(promoRaw)
      if (!Number.isFinite(promoNum) || promoNum <= 0) return setError('El precio promocional debe ser un número positivo.')
      if (promoNum >= precioNum) return setError('El precio promocional tiene que ser menor al precio original.')
    }
    setSaving(true)
    try {
      const saved = await api.adminUpdatePlan(plan.id, { precio: precioNum, precioPromo: promoNum })
      onSaved(saved)
      setOk(true)
      setTimeout(() => setOk(false), 2500)
    } catch (err) {
      setError(err.message || 'No se pudo guardar.')
    } finally {
      setSaving(false)
    }
  }

  const previewPromo = (() => {
    const n = Number(precioPromo)
    return precioPromo.trim() && Number.isFinite(n) && n > 0 ? n : null
  })()
  const previewPrecio = Number(precio)

  return (
    <form onSubmit={onSave} className="surface flex flex-col gap-4 p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="kicker text-muted">
            <Tag size={12} className="mr-1 inline" /> {plan.id}
          </p>
          <h3 className="mt-1 font-display text-lg font-bold text-white">{plan.nombre}</h3>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="Precio (ARS)"
          type="number"
          min="1"
          step="1"
          value={precio}
          onChange={(e) => setPrecio(e.target.value)}
          required
        />
        <Input
          label="Precio promocional (ARS)"
          hint="Opcional. Dejalo vacío para no mostrar promo."
          type="number"
          min="1"
          step="1"
          value={precioPromo}
          onChange={(e) => setPrecioPromo(e.target.value)}
        />
      </div>

      {/* Preview — así se ve en la web. */}
      <div className="rounded-xl border border-line bg-ink-3 p-4">
        <p className="kicker text-muted">Vista previa</p>
        <div className="mt-2 flex items-end gap-2">
          {previewPromo != null && Number.isFinite(previewPrecio) ? (
            <>
              <span className="font-display text-2xl font-black text-white">${fmt(previewPromo)}</span>
              <span className="pb-1 text-sm text-muted line-through">${fmt(previewPrecio)}</span>
              <span className="kicker pb-1 text-muted">ARS</span>
            </>
          ) : (
            <>
              <span className="font-display text-2xl font-black text-white">
                ${Number.isFinite(previewPrecio) ? fmt(previewPrecio) : '—'}
              </span>
              <span className="kicker pb-1 text-muted">ARS</span>
            </>
          )}
        </div>
      </div>

      {error && (
        <p className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
      )}
      {ok && !error && (
        <p className="rounded-xl border border-ok/40 bg-ok/10 px-3 py-2 text-sm text-ok">Precio actualizado.</p>
      )}

      <div className="flex justify-end">
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? <><Loader2 size={14} className="animate-spin" /> Guardando…</> : <><Save size={14} /> Guardar</>}
        </Button>
      </div>
    </form>
  )
}

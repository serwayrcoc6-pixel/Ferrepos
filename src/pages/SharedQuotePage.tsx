import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { QuoteModal } from '../components/QuoteModal'
import { db, getSettings } from '../db/database'
import type { AppSettings } from '../types'

export function SharedQuotePage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const settings = useLiveQuery(() => getSettings())
  const quote = useLiveQuery(async () => (Number.isInteger(Number(id)) ? await db.quotes.get(Number(id)) : undefined) ?? null, [id])

  if (!settings) return <p className="text-sm text-slate-400">Cargando cotización…</p>
  if (quote === undefined) return <p className="text-sm text-slate-400">Buscando cotización…</p>
  if (!quote) {
    return (
      <div className="glass rounded-3xl p-6">
        <h2 className="text-xl font-semibold">Cotización no encontrada</h2>
        <p className="mt-2 text-sm text-slate-400">El enlace solo abre cotizaciones guardadas en este dispositivo.</p>
        <Link to="/cotizaciones" className="mt-4 inline-block rounded-2xl bg-white/10 px-4 py-2 text-sm">Ir a Cotizaciones</Link>
      </div>
    )
  }

  return <QuoteModal quote={quote} settings={settings as AppSettings} onClose={() => navigate('/cotizaciones')} />
}

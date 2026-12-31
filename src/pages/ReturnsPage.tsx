import { saleFolio } from '../lib/folio'
import { useLiveQuery } from 'dexie-react-hooks'
import { useShowMore } from '../components/ShowMore'
import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { ReturnDialog } from '../components/ReturnDialog'
import { refundLabel, returnDestinationLabel } from '../lib/returns'
import { useSession } from '../context/SessionContext'
import { createWarranty, updateWarranty, warrantyExpiry } from '../db/afterSales'
import { db, getSettings } from '../db/database'
import { formatDate, formatDateTime } from '../lib/dates'
import { formatMoney, parseMoney } from '../lib/money'
import { WARRANTY_LABELS, type Sale, type WarrantyStatus } from '../types'

const folio = (id?: number) => saleFolio(id)

export function ReturnsPage() {
  const session = useSession()
  const canReturn = session.can('salesReturns')
  const canWarranty = session.can('salesWarranties')
  const settings = useLiveQuery(() => getSettings())
  const sales = useLiveQuery(() => db.sales.orderBy('createdAt').reverse().toArray(), [], [])
  const returns = useLiveQuery(() => db.returns.orderBy('createdAt').reverse().toArray(), [], [])
  const warranties = useLiveQuery(() => db.warranties.orderBy('createdAt').reverse().toArray(), [], [])
  const [tab, setTab] = useState<'returns' | 'warranties'>(canReturn ? 'returns' : 'warranties')
  const [query, setQuery] = useState('')
  const [returnSale, setReturnSale] = useState<Sale | null>(null)
  const [claim, setClaim] = useState<{ sale: Sale; productId: number } | null>(null)
  const [claimQty, setClaimQty] = useState('1')
  const [issue, setIssue] = useState('')
  const [resolution, setResolution] = useState<Record<number, string>>({})
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [now] = useState(() => Date.now())
  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = (sales ?? []).filter((sale) => tab === 'returns' || sale.items.some((item) => item.warrantyDays))
    return list
      .filter((sale) => !q || [folio(sale.id), sale.customerName ?? '', ...sale.items.map((item) => item.name)].some((value) => value.toLowerCase().includes(q)))
      .slice(0, 8)
  }, [sales, query, tab])

  const returnsPage = useShowMore(returns ?? [], 8)
  const warrantyPage = useShowMore(warranties ?? [], 8)
  if (!canReturn && !canWarranty) return <Navigate to="/" replace />

  async function run(action: () => Promise<unknown>, message: string) {
    setError('')
    setNotice('')
    try {
      await action()
      setNotice(message)
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la acción.')
      return false
    }
  }

  async function submitClaim() {
    if (!claim?.sale.id) return
    const ok = await run(() => createWarranty({ saleId: claim.sale.id!, productId: claim.productId, qty: parseMoney(claimQty), issue }), 'Reclamo de garantía registrado.')
    if (ok) setClaim(null)
  }

  function changeStatus(id: number, status: WarrantyStatus) {
    void run(() => updateWarranty(id, status, resolution[id]), status === 'replaced' ? 'Producto reemplazado y descontado del inventario.' : `Garantía marcada como ${WARRANTY_LABELS[status].toLowerCase()}.`)
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Ventas</p>
        <h2 className="mt-1 text-3xl font-semibold">Devoluciones y garantías</h2>
        <p className="mt-1 text-sm text-slate-400">Registra devoluciones y da seguimiento a los reclamos de garantía.</p>
      </div>
      <div className="flex gap-2">
        {canReturn ? <button type="button" onClick={() => { setTab('returns'); setError(''); setNotice('') }} className={`rounded-full px-4 py-2 text-sm ${tab === 'returns' ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}>Devoluciones</button> : null}
        {canWarranty ? <button type="button" onClick={() => { setTab('warranties'); setError(''); setNotice('') }} className={`rounded-full px-4 py-2 text-sm ${tab === 'warranties' ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}>Garantías</button> : null}
      </div>
      {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
      {error && !claim ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="glass self-start rounded-3xl p-4">
          <h3 className="font-semibold">{tab === 'returns' ? 'Nueva devolución' : 'Productos con garantía'}</h3>
          <label className="relative mt-3 block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar folio, cliente o producto" aria-label="Buscar venta" className="field field-search" />
          </label>
          {matches.length === 0 ? (
            <p className="mt-4 rounded-2xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">
              {tab === 'returns' ? 'No hay ventas que coincidan.' : 'No hay ventas con garantía. Asigna días de garantía al editar un producto en Inventario.'}
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {matches.map((sale) => (
                <li key={sale.id} className="rounded-2xl bg-white/5 p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium">{folio(sale.id)} · {formatMoney(sale.total, locale, currency)}</p>
                      <p className="text-xs text-slate-400">{formatDateTime(sale.createdAt, locale)} · {sale.customerName || 'Cliente mostrador'}</p>
                    </div>
                    {tab === 'returns' && sale.cod?.status === 'pending' ? <span className="rounded-xl status-low px-3 py-2 text-xs">Pendiente de cobro al entregar</span> : tab === 'returns' ? <button type="button" onClick={() => setReturnSale(sale)} className="rounded-xl bg-orange-500/20 px-3 py-2 text-xs text-orange-100">Devolver</button> : null}
                  </div>
                  {tab === 'warranties' ? (
                    <ul className="mt-2 space-y-1">
                      {sale.items.filter((item, index) => item.warrantyDays && sale.items.findIndex((other) => other.productId === item.productId) === index).map((item) => {
                        const expires = warrantyExpiry(sale, item.productId) ?? 0
                        const valid = expires >= now
                        return (
                          <li key={item.productId} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span>{item.name} · {valid ? `vigente hasta ${formatDate(expires, locale)}` : `venció el ${formatDate(expires, locale)}`}</span>
                            {valid ? <button type="button" onClick={() => { setClaim({ sale, productId: item.productId }); setClaimQty('1'); setIssue(''); setError('') }} className="rounded-xl bg-cyan-400/15 px-3 py-1.5 text-cyan-200">Registrar reclamo</button> : null}
                          </li>
                        )
                      })}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="glass self-start rounded-3xl p-4">
          <h3 className="font-semibold">{tab === 'returns' ? 'Historial de devoluciones' : 'Reclamos de garantía'}</h3>
          {tab === 'returns' ? (
            (returns ?? []).length === 0 ? <p className="mt-4 rounded-2xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">Todavía no hay devoluciones.</p> : (
              <>
              <ul className="mt-3 space-y-2">
                {returnsPage.page.map((item) => (
                  <li key={item.id} className="rounded-2xl bg-white/5 p-3 text-sm">
                    <p className="font-medium">{folio(item.saleId)} · {formatMoney(item.total, locale, currency)} · {refundLabel(item)}</p>
                    <p className="text-xs text-slate-400">{formatDateTime(item.createdAt, locale)} · {item.customerName || 'Cliente mostrador'}{item.cashierName ? ` · ${item.cashierName}` : ''}</p>
                    <p className="mt-1 text-xs">{item.items.map((line) => `${line.qty} x ${line.name}`).join(', ')}</p>
                    {item.condition ? <p className={`mt-1 text-xs ${item.destination === 'waste' ? 'text-orange-300' : 'text-cyan-200'}`}>{returnDestinationLabel(item)}</p> : null}
                    {item.reason ? <p className="mt-1 text-xs text-slate-400">Motivo: {item.reason}</p> : null}
                  </li>
                ))}
              </ul>
              {returnsPage.more}
              </>
            )
          ) : (warranties ?? []).length === 0 ? <p className="mt-4 rounded-2xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">Todavía no hay reclamos de garantía.</p> : (
            <>
            <ul className="mt-3 space-y-2">
              {warrantyPage.page.map((item) => {
                const open = item.status === 'open' || item.status === 'review'
                return (
                  <li key={item.id} className="rounded-2xl bg-white/5 p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">{item.qty} x {item.productName}</p>
                      <span className={`rounded-full px-2 py-0.5 text-xs ${item.status === 'replaced' ? 'status-ok' : item.status === 'rejected' ? 'status-out' : 'status-low'}`}>{WARRANTY_LABELS[item.status]}</span>
                    </div>
                    <p className="text-xs text-slate-400">{folio(item.saleId)} · {item.customerName || 'Cliente mostrador'} · {formatDateTime(item.createdAt, locale)}</p>
                    <p className="mt-1 text-xs">Falla: {item.issue}</p>
                    {item.resolution ? <p className="mt-1 text-xs text-slate-400">Resolución: {item.resolution}</p> : null}
                    {open && item.id ? (
                      <div className="mt-2 space-y-2">
                        <input aria-label={`Resolución de ${item.productName}`} value={resolution[item.id] ?? ''} onChange={(event) => setResolution((current) => ({ ...current, [item.id!]: event.target.value }))} placeholder="Nota de resolución (opcional)" className="field" />
                        <div className="flex flex-wrap gap-2 text-xs">
                          {item.status === 'open' ? <button type="button" onClick={() => changeStatus(item.id!, 'review')} className="rounded-xl bg-white/10 px-3 py-2">Pasar a revisión</button> : null}
                          <button type="button" onClick={() => changeStatus(item.id!, 'replaced')} className="rounded-xl bg-cyan-400 px-3 py-2 font-semibold text-slate-950">Reemplazar producto</button>
                          <button type="button" onClick={() => changeStatus(item.id!, 'rejected')} className="rounded-xl bg-orange-500/20 px-3 py-2 text-orange-100">Rechazar</button>
                        </div>
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
            {warrantyPage.more}
            </>
          )}
        </section>
      </div>

      {returnSale ? <ReturnDialog sale={returnSale} onClose={() => setReturnSale(null)} onDone={(message) => { setReturnSale(null); setNotice(message) }} /> : null}
      {claim ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4">
          <div role="dialog" aria-label="Registrar reclamo de garantía" className="panel-solid w-full max-w-md rounded-3xl p-5">
            <h3 className="text-lg font-semibold">Reclamo de garantía</h3>
            <p className="mt-1 text-sm text-slate-400">{claim.sale.items.find((item) => item.productId === claim.productId)?.name} · {folio(claim.sale.id)}</p>
            <label className="mt-3 block text-xs text-slate-400">Cantidad<input value={claimQty} onChange={(event) => setClaimQty(event.target.value)} inputMode="decimal" className="field mt-1" /></label>
            <label className="mt-3 block text-xs text-slate-400">Falla<textarea value={issue} onChange={(event) => setIssue(event.target.value)} rows={3} className="field mt-1" placeholder="Ejemplo: el taladro no enciende" /></label>
            {error ? <p role="alert" className="mt-3 text-sm text-orange-300">{error}</p> : null}
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => void submitClaim()} className="flex-1 rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950">Guardar reclamo</button>
              <button type="button" onClick={() => setClaim(null)} className="rounded-2xl bg-white/10 px-4 py-3 text-sm">Cancelar</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

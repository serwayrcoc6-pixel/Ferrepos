import { saleFolio } from '../lib/folio'
import { codLabel } from '../lib/sales'
import { PendingBadge } from '../components/PendingBadge'
import { useLiveQuery } from 'dexie-react-hooks'
import { useShowMore } from '../components/ShowMore'
import { PackageCheck, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useSession } from '../context/SessionContext'
import { deliveryBalances, recordPickup } from '../db/afterSales'
import { db, getSettings } from '../db/database'
import { formatDateTime } from '../lib/dates'
import { parseMoney } from '../lib/money'

const folio = (id?: number) => saleFolio(id)

export function DeliveriesPage() {
  const session = useSession()
  const [params] = useSearchParams()
  const settings = useLiveQuery(() => getSettings())
  const sales = useLiveQuery(() => db.sales.orderBy('createdAt').reverse().filter((sale) => sale.partialDelivery === true).toArray())
  const pickups = useLiveQuery(() => db.deliveryPickups.orderBy('createdAt').reverse().toArray(), [], [])
  const returns = useLiveQuery(() => db.returns.toArray(), [], [])
  const [query, setQuery] = useState('')
  const [view, setView] = useState<'pending' | 'done' | 'all'>(params.get('venta') ? 'all' : 'pending')
  const [openId, setOpenId] = useState<number | null>(() => Number(params.get('venta')) || null)
  const [qty, setQty] = useState<Record<number, string>>({})
  const [receivedBy, setReceivedBy] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const locale = settings?.locale ?? 'es-MX'

  const orders = useMemo(() => (sales ?? []).map((sale) => {
    const balances = deliveryBalances(sale, pickups ?? [], returns ?? [])
    const sold = balances.reduce((sum, item) => sum + item.sold, 0)
    const pending = balances.reduce((sum, item) => sum + item.pending, 0)
    return { sale, balances, sold, pending, history: (pickups ?? []).filter((item) => item.saleId === sale.id) }
  }), [sales, pickups, returns])

  const q = query.trim().toLowerCase()
  const visible = orders.filter((order) =>
    (view === 'all' || (view === 'pending' ? order.pending > 0 : order.pending === 0)) &&
    (!q || [folio(order.sale.id), order.sale.customerName ?? '', ...order.balances.map((item) => item.name)].some((value) => value.toLowerCase().includes(q))))

  function toggle(id: number) {
    setOpenId((current) => (current === id ? null : id))
    setQty({})
    setReceivedBy('')
    setError('')
    setNotice('')
  }

  async function deliver(saleId: number) {
    setError('')
    setNotice('')
    try {
      await recordPickup({ saleId, receivedBy, items: Object.entries(qty).map(([productId, value]) => ({ productId: Number(productId), qty: parseMoney(value || '0') })) })
      setQty({})
      setReceivedBy('')
      setNotice(`Entrega registrada para ${folio(saleId)}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la entrega.')
    }
  }
  const ordersPage = useShowMore(visible, 8)

  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Ventas</p>
        <h2 className="mt-1 text-3xl font-semibold">Entrega de material por partes</h2>
        <p className="mt-1 text-sm text-slate-400">Controla el material que el cliente ya pagó y va retirando poco a poco.</p>
      </div>
      <section className="glass flex flex-wrap items-center gap-2 rounded-3xl p-4">
        <label className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar cliente, folio o material" aria-label="Buscar entrega" className="field field-search" />
        </label>
        {([['pending', 'Pendientes'], ['done', 'Completadas'], ['all', 'Todas']] as const).map(([id, label]) => (
          <button key={id} type="button" onClick={() => setView(id)} className={`rounded-full px-3 py-2 text-sm ${view === id ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}>{label}</button>
        ))}
      </section>
      {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}

      {sales === undefined ? <p className="text-sm text-slate-400">Cargando entregas…</p> : visible.length === 0 ? (
        <div className="glass rounded-3xl px-4 py-12 text-center">
          <PackageCheck className="mx-auto h-8 w-8 text-cyan-300" />
          <p className="mt-3 font-medium">No hay entregas en esta vista</p>
          <p className="mt-1 text-sm text-slate-400">En el punto de venta elige un cliente y activa “Entrega por partes” al cobrar.</p>
          {session.can('pos') ? <Link to="/caja" className="mt-4 inline-block rounded-2xl bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950">Ir al punto de venta</Link> : null}
        </div>
      ) : (
        <>
        <ul className="space-y-3">
          {ordersPage.page.map(({ sale, balances, sold, pending, history }) => {
            const id = sale.id!
            const open = openId === id
            const progress = sold > 0 ? Math.round(((sold - pending) / sold) * 100) : 100
            return (
              <li key={id} className="glass rounded-3xl p-4">
                <button type="button" aria-expanded={open} onClick={() => toggle(id)} className="w-full text-left">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">{sale.customerName || 'Cliente'} · {folio(id)}</p>
                      {sale.cod?.status === 'pending' ? <div className="mt-1"><PendingBadge kind="cod" /></div> : sale.cod ? <p className="text-xs text-cyan-200">Pago contra entrega · {codLabel(sale.cod)}</p> : null}
                      <p className="text-xs text-slate-400">{formatDateTime(sale.createdAt, locale)} · {balances.map((item) => `${item.pending} de ${item.sold} ${item.name}`).join(' · ')}</p>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-xs ${pending > 0 ? 'status-low' : 'status-ok'}`}>{pending > 0 ? `${progress}% entregado` : 'Completada'}</span>
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-cyan-400" style={{ width: `${progress}%` }} /></div>
                </button>
                {open ? (
                  <div className="mt-4 grid gap-4 lg:grid-cols-2">
                    <div>
                      <h3 className="text-sm font-semibold">Material</h3>
                      <ul className="mt-2 space-y-2">
                        {balances.map((item) => (
                          <li key={item.productId} className="flex items-center justify-between gap-3 rounded-2xl bg-white/5 p-3 text-sm">
                            <div>
                              <p className="font-medium">{item.name}</p>
                              <p className="text-xs text-slate-400">Comprado {item.sold} · Entregado {item.delivered} · Pendiente {item.pending} ({item.unit})</p>
                            </div>
                            {item.pending > 0 ? (
                              <span className="w-24 shrink-0">
                                <input aria-label={`Cantidad a entregar de ${item.name}`} value={qty[item.productId] ?? ''} onChange={(event) => setQty((current) => ({ ...current, [item.productId]: event.target.value }))} inputMode="decimal" placeholder="0" className="field" />
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                      {pending > 0 ? (
                        <>
                          <label className="mt-3 block text-xs text-slate-400">Quién retira<input value={receivedBy} onChange={(event) => setReceivedBy(event.target.value)} placeholder={sale.customerName || 'Nombre de quien retira'} className="field mt-1" /></label>
                          {error ? <p role="alert" className="mt-2 text-sm text-orange-300">{error}</p> : null}
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button type="button" onClick={() => void deliver(id)} className="rounded-2xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950">Registrar entrega</button>
                            <button type="button" onClick={() => setQty(Object.fromEntries(balances.filter((item) => item.pending > 0).map((item) => [item.productId, String(item.pending)])))} className="rounded-2xl bg-white/10 px-4 py-2.5 text-sm">Llenar todo lo pendiente</button>
                          </div>
                        </>
                      ) : null}
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold">Historial de retiros</h3>
                      {history.length === 0 ? <p className="mt-2 text-sm text-slate-400">El cliente todavía no ha retirado material.</p> : (
                        <ul className="mt-2 space-y-2">
                          {history.map((item) => (
                            <li key={item.id} className="rounded-2xl bg-white/5 p-3 text-sm">
                              <p>{item.qty} x {item.productName}</p>
                              <p className="text-xs text-slate-400">{formatDateTime(item.createdAt, locale)} · Retiró {item.receivedBy || '—'} · Entregó {item.deliveredBy}</p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
        {ordersPage.more}
        </>
      )}
    </div>
  )
}

import { folioColumn, saleFolio } from '../lib/folio'
import { useLiveQuery } from 'dexie-react-hooks'
import { FileDown } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { CodCollectDialog, ConfirmDelete, CreditPayDialog, SaleEditDialog } from '../components/RecordDialogs'
import { deleteSale, markDelivered } from '../db/records'
import { Link, useSearchParams } from 'react-router-dom'
import { PendingBadge } from '../components/PendingBadge'
import { pendingDeliveryIds } from '../lib/pendingOrders'
import { ExcelButton } from '../components/ExcelButton'
import { downloadExcel } from '../lib/excel'
import { ExecutiveSummary } from '../components/ExecutiveSummary'
import { TaxCurrencyStrip } from '../components/TaxCurrencyStrip'
import { taxCurrencyRows } from '../lib/taxCurrency'
import { dualCurrencyOn, saleSecondary, toSecondary } from '../lib/currency'
import { creditTermsLabel, downPaymentLabel } from '../lib/credit'
import { profitSummary, saleProfit, stockFinance } from '../lib/finance'
import { PdfActions } from '../components/PdfActions'
import { ReturnDialog } from '../components/ReturnDialog'
import { TicketModal } from '../components/TicketModal'
import { useSession } from '../context/SessionContext'
import { saleDocument } from '../lib/premiumPdf'
import { db, getSettings } from '../db/database'
import { saveTicketWidth } from '../db/operations'
import { formatDate, formatDateTime, fromDateInput, toDateInput } from '../lib/dates'
import { downloadDocumentPdf } from '../lib/reportPdf'
import { formatMoney, roundMoney } from '../lib/money'
import { saleEmployee, salePayLabel, salePayStatus } from '../lib/sales'
import { PAYMENT_LABELS, type AppSettings, type Sale, type SalePayStatus, type TicketWidth } from '../types'

const PAGE_SIZE = 10

function saleCustomer(sale: Sale): string {
  return sale.customerName?.trim() || 'Cliente mostrador'
}

function currentMonth(): { from: string; to: string } {
  const now = new Date()
  return {
    from: toDateInput(new Date(now.getFullYear(), now.getMonth(), 1).getTime()),
    to: toDateInput(new Date(now.getFullYear(), now.getMonth() + 1, 0).getTime()),
  }
}

export function SalesHistoryPage() {
  const session = useSession()
  const [returnSale, setReturnSale] = useState<Sale | null>(null)
  const [notice, setNotice] = useState('')
  const [dialog, setDialog] = useState<ReactNode>(null)
  const credits = useLiveQuery(() => db.credits.toArray(), [], [])
  const closeDialog = () => setDialog(null)
  const settings = useLiveQuery(() => getSettings())
  const sales = useLiveQuery(() => db.sales.orderBy('createdAt').reverse().toArray(), [])
  const returns = useLiveQuery(() => db.returns.toArray(), [], [])
  const purchases = useLiveQuery(() => db.purchases.toArray(), [], [])
  const movements = useLiveQuery(() => db.cashMovements.toArray(), [], [])
  const payroll = useLiveQuery(() => db.payrollPayments.toArray(), [], [])
  const products = useLiveQuery(() => db.products.toArray(), [], [])
  const seeMargins = session.can('marginsSales')
  const canDeliver = session.can('salesEdit') || session.can('salesPay') || session.can('salesDeliveries') || session.can('freight')
  const [params, setParams] = useSearchParams()
  const onlyPending = params.get('pendientes') === '1'
  const [from, setFrom] = useState(() => (onlyPending ? '' : currentMonth().from))
  const [to, setTo] = useState(() => (onlyPending ? '' : currentMonth().to))
  const pickups = useLiveQuery(() => db.deliveryPickups.toArray(), [], [])
  const pendingDeliveries = useMemo(() => pendingDeliveryIds(sales ?? [], pickups ?? [], returns ?? []), [sales, pickups, returns])
  const [status, setStatus] = useState<'all' | SalePayStatus>('all')
  const [customer, setCustomer] = useState('')
  const [employee, setEmployee] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [ticket, setTicket] = useState<Sale | null>(null)
  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'

  const customerOptions = useMemo(() => [...new Set((sales ?? []).map(saleCustomer))].sort((a, b) => a.localeCompare(b, 'es')), [sales])
  const employeeOptions = useMemo(() => [...new Set((sales ?? []).map(saleEmployee))].sort((a, b) => a.localeCompare(b, 'es')), [sales])

  const visible = useMemo(() => {
    const [first, last] = from && to && from > to ? [to, from] : [from, to]
    const start = first ? fromDateInput(first) : 0
    const end = last ? fromDateInput(last, true) : Number.POSITIVE_INFINITY
    return (sales ?? []).filter((sale) => {
      if (sale.createdAt < start || sale.createdAt > end) return false
      if (status !== 'all' && salePayStatus(sale) !== status) return false
      if (customer && saleCustomer(sale) !== customer) return false
      if (employee && saleEmployee(sale) !== employee) return false
      if (onlyPending && sale.cod?.status !== 'pending' && !pendingDeliveries.has(sale.id ?? 0)) return false
      return true
    })
  }, [sales, from, to, status, customer, employee, onlyPending, pendingDeliveries])

  const scoped = onlyPending || status !== 'all' || Boolean(customer || employee)
  const executive = useMemo(() => {
    const [first, last] = from && to && from > to ? [to, from] : [from, to]
    const start = first ? fromDateInput(first) : 0
    const end = last ? fromDateInput(last, true) : Number.POSITIVE_INFINITY
    const inRange = (item: { createdAt: number }) => item.createdAt >= start && item.createdAt <= end
    const ids = new Set(visible.map((sale) => sale.id))
    const refunds = (returns ?? []).filter((item) => inRange(item) && (!scoped || ids.has(item.saleId)))
    return {
      summary: profitSummary(visible, refunds, scoped ? [] : (movements ?? []).filter(inRange), scoped ? [] : (payroll ?? []).filter(inRange), sales ?? []),
      purchases: scoped ? 0 : (purchases ?? []).filter(inRange).reduce((sum, item) => sum + item.total, 0),
    }
  }, [visible, sales, returns, purchases, movements, payroll, from, to, scoped])
  const invested = useMemo(() => stockFinance(products ?? []).invested, [products])
  const money = (value: number) => formatMoney(value, locale, currency)

  function filter<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value)
      setLimit(PAGE_SIZE)
    }
  }

  const month = currentMonth()
  const isDefault = !onlyPending && from === month.from && to === month.to && status === 'all' && !customer && !employee

  function resetFilters() {
    if (onlyPending) setParams({}, { replace: true })
    setFrom(month.from)
    setTo(month.to)
    setStatus('all')
    setCustomer('')
    setEmployee('')
    setLimit(PAGE_SIZE)
  }

  async function saveWidth(width: TicketWidth) {
    await saveTicketWidth(width)
  }

  function exportPdf() {
    if (!settings) return
    const [first, last] = from && to && from > to ? [to, from] : [from, to]
    const day = (value: string) => formatDate(fromDateInput(value), locale)
    const period = first && last ? `${day(first)} al ${day(last)}` : first ? `Desde ${day(first)}` : last ? `Hasta ${day(last)}` : 'Todas las fechas'
    const sum = (list: Sale[]) => roundMoney(list.reduce((acc, sale) => acc + sale.total, 0))
    const total = sum(visible)
    const paid = sum(visible.filter((sale) => salePayStatus(sale) === 'paid'))
    const profit = roundMoney(visible.reduce((acc, sale) => acc + saleProfit(sale).profit, 0))
    const summary = [
      { label: 'Ventas', value: String(visible.length) },
      { label: 'Total vendido', value: money(total) },
      { label: 'Pagado', value: money(paid) },
      { label: 'Deuda / Crédito', value: money(roundMoney(total - paid)) },
    ]
    if (seeMargins) summary.push({ label: 'Ganancia bruta', value: money(executive.summary.gross) })
    if (session.can('reportExpenses')) summary.push({ label: 'Gastos', value: money(executive.summary.expenses) })
    if (seeMargins) summary.push({ label: 'Nóminas', value: money(executive.summary.payroll) }, { label: 'Ganancia neta', value: money(executive.summary.net) })
    summary.push(...taxCurrencyRows(executive.summary, settings, seeMargins).map(({ label, value }) => ({ label, value })))
    try {
      downloadDocumentPdf({
        title: 'Reporte de ventas',
        subtitle: period,
        filters: [
          `Fechas: ${period}`,
          `Cliente: ${customer || 'Todos'}`,
          `Empleado: ${employee || 'Todos'}`,
          `Estado: ${status === 'all' ? 'Todos' : status === 'paid' ? 'Pagado' : 'Deuda / Crédito'}`,
          ...(onlyPending ? ['Solo pedidos pendientes'] : []),
        ],
        summary,
        columns: [
          { label: folioColumn(settings), weight: 0.9 },
          { label: 'Fecha', weight: 1.3 },
          { label: 'Cliente', weight: 1.5 },
          { label: 'Empleado', weight: 1.2 },
          { label: 'Pago', weight: 1 },
          { label: 'Estado', weight: 1.1 },
          { label: 'Total', align: 'right', weight: 1 },
          ...(seeMargins ? [{ label: 'Ganancia', align: 'right' as const, weight: 1 }] : []),
        ],
        rows: visible.map((sale) => [
          saleFolio(sale.id),
          formatDateTime(sale.createdAt, locale),
          saleCustomer(sale),
          saleEmployee(sale),
          sale.creditPlan?.downPayment ? `${PAYMENT_LABELS[sale.paymentMethod]} · inicial ${money(sale.creditPlan.downPayment)}` : PAYMENT_LABELS[sale.paymentMethod],
          salePayLabel(sale),
          money(sale.total),
          ...(seeMargins ? [money(saleProfit(sale).profit)] : []),
        ]),
        totals: ['Total', `${visible.length} ${visible.length === 1 ? 'venta' : 'ventas'}`, '', '', '', '', money(total), ...(seeMargins ? [money(profit)] : [])],
        emptyText: 'No hay ventas con estos filtros.',
      }, settings, `ventas-${first || 'inicio'}-${last || 'hoy'}.pdf`)
      setNotice(`PDF exportado con ${visible.length} ${visible.length === 1 ? 'venta' : 'ventas'}.`)
    } catch {
      setNotice('No se pudo generar el PDF de ventas.')
    }
  }

  async function exportExcel() {
    if (!settings) return
    const [first, last] = from && to && from > to ? [to, from] : [from, to]
    const day = (value: string) => formatDate(fromDateInput(value), locale)
    const period = first && last ? `${day(first)} al ${day(last)}` : first ? `Desde ${day(first)}` : last ? `Hasta ${day(last)}` : 'Todas las fechas'
    const code = (id?: number) => saleFolio(id)
    const sum = (pick: (sale: Sale) => number) => roundMoney(visible.reduce((acc, sale) => acc + pick(sale), 0))
    const filters = [`Fechas: ${period}`, `Cliente: ${customer || 'Todos'}`, `Empleado: ${employee || 'Todos'}`, `Estado: ${status === 'all' ? 'Todos' : status === 'paid' ? 'Pagado' : 'Deuda / Crédito'}`, ...(onlyPending ? ['Solo pedidos pendientes'] : [])]
    const discount = (sale: Sale) => sale.discountAmount + (sale.pointsDiscount ?? 0) + (sale.storeCreditUsed ?? 0)
    const withTax = settings.taxEnabled !== false || visible.some((sale) => (sale.taxAmount ?? 0) > 0)
    const withFreight = (settings.modules.posAdvanced !== false && settings.modules.posDelivery !== false) || visible.some((sale) => (sale.deliveryFee ?? 0) > 0)
    const dual = dualCurrencyOn(settings)
    await downloadExcel([
      {
        name: 'Ventas',
        title: 'Ventas',
        subtitle: period,
        notes: [`Filtros · ${filters.join('  |  ')}`],
        summary: [
          { label: 'Ventas', value: executive.summary.salesTotal, kind: 'money' },
          { label: 'Devoluciones', value: executive.summary.returnsTotal, kind: 'money' },
          ...(session.can('reportExpenses') ? [{ label: 'Gastos', value: executive.summary.expenses, kind: 'money' as const }] : []),
          ...(seeMargins ? [{ label: 'Nóminas', value: executive.summary.payroll, kind: 'money' as const }, { label: 'Ganancia neta', value: executive.summary.net, kind: 'money' as const }] : []),
          ...taxCurrencyRows(executive.summary, settings, seeMargins).map(({ label, value }) => ({ label, value })),
        ],
        columns: [
          { label: folioColumn(settings), kind: 'code' }, { label: 'Fecha', kind: 'date' }, { label: 'Cliente' }, { label: 'Empleado' }, { label: 'Pago' }, { label: 'Estado' },
          { label: 'Subtotal', kind: 'money' }, { label: 'Descuento', kind: 'money' }, ...(withTax ? [{ label: 'Impuesto', kind: 'money' as const }] : []), ...(withFreight ? [{ label: 'Flete', kind: 'money' as const }] : []), { label: 'Total', kind: 'money' },
          ...(dual ? [{ label: `Total ${settings.secondaryCurrency}`, kind: 'number' as const }] : []),
          ...(seeMargins ? [{ label: 'Ganancia', kind: 'money' as const }, { label: 'Margen', kind: 'percent' as const }] : []),
        ],
        rows: visible.map((sale) => [
          code(sale.id), sale.createdAt, saleCustomer(sale), saleEmployee(sale), sale.creditPlan?.downPayment ? `${PAYMENT_LABELS[sale.paymentMethod]} · inicial ${money(sale.creditPlan.downPayment)}` : PAYMENT_LABELS[sale.paymentMethod], salePayLabel(sale),
          sale.subtotal, roundMoney(discount(sale)), ...(withTax ? [sale.taxAmount ?? 0] : []), ...(withFreight ? [sale.deliveryFee ?? 0] : []), sale.total,
          ...(dual ? [toSecondary(sale.total, settings.exchangeRate)] : []),
          ...(seeMargins ? [saleProfit(sale).profit, saleProfit(sale).margin / 100] : []),
        ]),
        totals: ['Total', null, null, null, null, null, sum((sale) => sale.subtotal), sum(discount), ...(withTax ? [sum((sale) => sale.taxAmount ?? 0)] : []), ...(withFreight ? [sum((sale) => sale.deliveryFee ?? 0)] : []), sum((sale) => sale.total), ...(dual ? [toSecondary(sum((sale) => sale.total), settings.exchangeRate)] : []), ...(seeMargins ? [sum((sale) => saleProfit(sale).profit), null] : [])],
      },
      {
        name: 'Detalle',
        title: 'Detalle de ventas',
        subtitle: period,
        columns: [{ label: folioColumn(settings), kind: 'code' }, { label: 'Fecha', kind: 'date' }, { label: 'Cliente' }, { label: 'Código', kind: 'code' }, { label: 'Producto' }, { label: 'Unidad' }, { label: 'Cantidad', kind: 'number' }, { label: 'Precio', kind: 'money' }, { label: 'Importe', kind: 'money' }],
        rows: visible.flatMap((sale) => sale.items.map((item) => [code(sale.id), sale.createdAt, saleCustomer(sale), item.barcode, item.name, item.unitLabel ?? 'Unidad', item.qty, item.unitPrice, roundMoney(item.qty * item.unitPrice)])),
      },
    ], settings, `ventas-${first || 'inicio'}-${last || 'hoy'}.xlsx`)
  }

  const page = visible.slice(0, limit)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Ventas</p>
          <h2 className="mt-1 text-3xl font-semibold">Historial de ventas</h2>
          <p className="mt-1 text-sm text-slate-400">Se muestran las ventas del mes en curso. Ajusta fecha, cliente, empleado o estado para filtrarlas al instante.</p>
        </div>
        {session.can('salesExport') ? <div className="flex flex-wrap items-center gap-2">
          <ExcelButton onExport={exportExcel} disabled={!settings || sales === undefined} />
          <button type="button" disabled={!settings || sales === undefined} onClick={exportPdf} className="inline-flex items-center gap-2 rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-50">
            <FileDown className="h-4 w-4" />Exportar PDF
          </button>
        </div> : null}
      </div>

      <section className="glass grid gap-2 rounded-3xl p-4 sm:grid-cols-2 xl:grid-cols-5">
        <label className="text-xs text-slate-400">
          Desde
          <input type="date" value={from} onChange={(event) => filter(setFrom)(event.target.value)} className="field mt-1" />
        </label>
        <label className="text-xs text-slate-400">
          Hasta
          <input type="date" value={to} onChange={(event) => filter(setTo)(event.target.value)} className="field mt-1" />
        </label>
        <label className="text-xs text-slate-400">
          Cliente
          <select value={customer} onChange={(event) => filter(setCustomer)(event.target.value)} className="field mt-1">
            <option value="">Todos los clientes</option>
            {customerOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label className="text-xs text-slate-400">
          Empleado
          <select value={employee} onChange={(event) => filter(setEmployee)(event.target.value)} className="field mt-1">
            <option value="">Todos los empleados</option>
            {employeeOptions.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label className="text-xs text-slate-400">
          Estado
          <select value={status} onChange={(event) => filter(setStatus)(event.target.value as 'all' | SalePayStatus)} className="field mt-1">
            <option value="all">Todos</option>
            <option value="paid">Pagado</option>
            <option value="debt">Deuda / Crédito</option>
          </select>
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 sm:col-span-2 xl:col-span-5">
          <span aria-live="polite">{onlyPending ? 'Pedidos pendientes de cobro o entrega' : isDefault ? 'Ventas del mes en curso' : 'Filtros aplicados'} · {visible.length} {visible.length === 1 ? 'venta' : 'ventas'} · {formatMoney(visible.reduce((sum, sale) => sum + sale.total, 0), locale, currency)}</span>
          <div className="flex flex-wrap gap-2">
            {from || to ? <button type="button" onClick={() => { setFrom(''); setTo(''); setLimit(PAGE_SIZE) }} className="rounded-xl bg-white/10 px-3 py-1.5 text-slate-200">Todas las fechas</button> : null}
            {isDefault ? null : <button type="button" onClick={resetFilters} className="rounded-xl bg-white/10 px-3 py-1.5 text-slate-200">Volver al mes en curso</button>}
          </div>
        </div>
      </section>

      <ExecutiveSummary
        summary={executive.summary}
        tickets={visible.length}
        purchases={executive.purchases}
        invested={invested}
        money={money}
        scoped={scoped}
        show={{ sales: true, margins: seeMargins, investment: session.can('reportInvestment'), purchases: session.can('reportPurchases'), expenses: session.can('reportExpenses') }}
      />
      <TaxCurrencyStrip summary={executive.summary} settings={settings} showNet={seeMargins} />

      {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}

      {sales === undefined ? (
        <p className="glass rounded-3xl px-4 py-14 text-center text-sm text-slate-400">Cargando ventas…</p>
      ) : visible.length === 0 ? (
        <div className="glass rounded-3xl px-4 py-14 text-center">
          <p className="font-medium">No hay ventas con estos filtros</p>
          <p className="mt-2 text-sm text-slate-400">Cambia las fechas o los filtros para ver otros tickets.</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-slate-400">Mostrando {page.length} de {visible.length} {visible.length === 1 ? 'venta' : 'ventas'}</p>
          <ul className="space-y-2" aria-label="Ventas">
            {page.map((sale) => {
              const codPending = sale.cod?.status === 'pending'
              const toDeliver = pendingDeliveries.has(sale.id ?? 0)
              return (
              <li key={sale.id} className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3" style={codPending || toDeliver ? { boxShadow: `inset 4px 0 0 ${codPending ? '#f97316' : '#fbbf24'}` } : undefined}>
                <div>
                  <p className="font-medium">
                    {saleFolio(sale.id)} · {formatMoney(sale.total, locale, currency)}
                    {settings && dualCurrencyOn(settings) ? ` · ${saleSecondary(sale, settings)?.[1]}` : ''}
                  </p>
                  <p className="text-sm text-slate-400">
                    {formatDateTime(sale.createdAt, locale)} · {salePayLabel(sale)} · {saleEmployee(sale)} · {sale.items.length}{' '}
                    {sale.items.length === 1 ? 'producto' : 'productos'} · {saleCustomer(sale)}
                    {sale.partialDelivery ? ' · Entrega por partes' : sale.deliveryMode === 'delivery' ? ' · Envío a domicilio' : ''}
                  </p>
                  {codPending || toDeliver ? <div className="mt-1.5 flex flex-wrap gap-1.5">{codPending ? <PendingBadge kind="cod" amount={money(sale.total)} /> : null}{toDeliver ? <PendingBadge kind="delivery" /> : null}</div> : null}
                  {sale.creditPlan?.downPayment ? <p className="mt-0.5 text-xs text-cyan-200">{downPaymentLabel(sale, money)}</p> : null}
                  {sale.creditPlan ? <p className="mt-0.5 text-xs text-slate-400">{creditTermsLabel(sale.creditPlan)} · total crédito {money(sale.creditPlan.total)}</p> : null}
                  {seeMargins ? <p className="mt-1 text-xs text-cyan-200">Ganancia {money(saleProfit(sale).profit)} · Margen {saleProfit(sale).margin.toFixed(1)}%</p> : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setTicket(sale)} className="rounded-xl bg-white/10 px-3 py-2 text-xs">Ticket</button>
                  {session.can('salesPay') && sale.cod?.status === 'pending' ? (
                    <button type="button" onClick={() => setDialog(<CodCollectDialog kind="sale" id={sale.id!} label={saleFolio(sale.id)} amount={sale.total} onClose={closeDialog} onDone={setNotice} />)} className="rounded-xl bg-cyan-400 px-3 py-2 text-xs font-semibold text-slate-950">Cobrar</button>
                  ) : null}
                  {session.can('salesPay') && sale.paymentMethod === 'credit' && sale.customerId && (credits.find((credit) => credit.customerName === sale.customerName)?.balance ?? 0) > 0 ? (
                    <button type="button" onClick={() => setDialog(<CreditPayDialog customerId={sale.customerId} onClose={closeDialog} onDone={setNotice} />)} className="rounded-xl bg-cyan-400/15 px-3 py-2 text-xs text-cyan-200">Abonar</button>
                  ) : null}
                  {toDeliver && !codPending && !sale.partialDelivery && canDeliver ? <button type="button" onClick={() => void markDelivered(sale.id!).then(() => setNotice(`${saleFolio(sale.id)} marcado como entregado.`), (err: unknown) => setNotice(err instanceof Error ? err.message : 'No se pudo actualizar la entrega.'))} className="rounded-xl bg-white/10 px-3 py-2 text-xs">Marcar entregado</button> : null}
                  {session.can('salesEdit') ? <button type="button" onClick={() => setDialog(<SaleEditDialog sale={sale} onClose={closeDialog} onDone={setNotice} />)} className="rounded-xl bg-white/10 px-3 py-2 text-xs">Editar</button> : null}
                  {settings && session.can('salesExport') ? <PdfActions compact build={() => saleDocument(sale, settings)} settings={settings} /> : null}
                  {sale.partialDelivery && settings?.modules.partialDelivery && session.can('salesDeliveries') ? (
                    <Link to={`/entregas?venta=${sale.id}`} className="rounded-xl bg-cyan-400/15 px-3 py-2 text-xs text-cyan-200">Entregas</Link>
                  ) : null}
                  {settings?.modules.returns && session.can('salesReturns') && sale.cod?.status !== 'pending' ? (
                    <button type="button" onClick={() => setReturnSale(sale)} className="rounded-xl bg-orange-500/20 px-3 py-2 text-xs text-orange-100">Devolver</button>
                  ) : null}
                  {session.can('salesDelete') ? <button type="button" onClick={() => setDialog(<ConfirmDelete title={`Eliminar ${saleFolio(sale.id)}`} message="Se anulará la venta y los productos volverán al inventario." onClose={closeDialog} onConfirm={async () => { await deleteSale(sale.id!); setNotice(`Venta ${saleFolio(sale.id)} eliminada.`) }} />)} className="rounded-xl bg-white/5 px-3 py-2 text-xs status-text-out">Eliminar</button> : null}
                </div>
              </li>
              )
            })}
          </ul>
          {visible.length > limit ? (
            <div className="flex justify-center">
              <button type="button" onClick={() => setLimit((current) => current + PAGE_SIZE)} className="rounded-2xl bg-white/10 px-6 py-3 text-sm font-semibold">
                Ver más
              </button>
            </div>
          ) : null}
        </>
      )}

      {dialog}

      {returnSale ? (
        <ReturnDialog sale={returnSale} onClose={() => setReturnSale(null)} onDone={(message) => { setReturnSale(null); setNotice(message) }} />
      ) : null}

      {ticket && settings ? (
        <TicketModal sale={ticket} settings={settings as AppSettings} onClose={() => setTicket(null)} onWidthChange={(width) => void saveWidth(width)} />
      ) : null}
    </div>
  )
}

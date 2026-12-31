import { folioColumn, saleFolio } from '../lib/folio'
import { salePayments } from '../lib/credit'
import { useLiveQuery } from 'dexie-react-hooks'
import { HandCoins, PiggyBank, Banknote, FileDown, RotateCcw, ShoppingBag, Truck, Users } from 'lucide-react'
import { pendingDeliveryIds } from '../lib/pendingOrders'
import { partnerShares, payrollSettings, payrollTotals } from '../lib/payroll'
import { ProfitBreakdown } from '../components/ProfitBreakdown'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ExecutiveCard } from '../components/ExecutiveCard'
import { ExecutiveSummary } from '../components/ExecutiveSummary'
import { useShowMore } from '../components/ShowMore'
import { HandoverAlerts } from '../components/HandoverAlerts'
import { useSession } from '../context/SessionContext'
import { db, getSettings } from '../db/database'
import { formatDate, formatDateTime, periodRange, toDateInput, type PeriodPreset } from '../lib/dates'
import { TaxCurrencyStrip } from '../components/TaxCurrencyStrip'
import { taxCurrencyRows } from '../lib/taxCurrency'
import { formatMoney, roundMoney } from '../lib/money'
import { purchaseCodAmount, saleEmployee } from '../lib/sales'
import { downloadDocumentPdf, type ReportSection } from '../lib/reportPdf'
import { PAYMENT_LABELS } from '../types'
import { isExpense, marginPercent, profitSummary, saleProfit, stockFinance } from '../lib/finance'

const PRESETS: { id: PeriodPreset; label: string }[] = [
  { id: 'today', label: 'Hoy' },
  { id: 'week', label: 'Esta semana' },
  { id: 'month', label: 'Este mes' },
  { id: 'year', label: 'Este año' },
  { id: 'custom', label: 'Rango' },
]

export function DashboardPage() {
  const session = useSession()
  const settings = useLiveQuery(() => getSettings())
  const sales = useLiveQuery(() => db.sales.toArray(), [], [])
  const purchases = useLiveQuery(() => db.purchases.toArray(), [], [])
  const returns = useLiveQuery(() => db.returns.toArray(), [], [])
  const customers = useLiveQuery(() => db.customers.toArray(), [], [])
  const users = useLiveQuery(() => db.users.toArray(), [], [])
  const expenses = useLiveQuery(() => db.cashMovements.toArray(), [], [])
  const products = useLiveQuery(() => db.products.toArray(), [], [])
  const seeSales = session.can('reportSales')
  const seePurchases = session.can('reportPurchases')
  const seeProfits = session.can('marginsSummary')
  const seeExpenses = session.can('reportExpenses')
  const seeInvestment = session.can('reportInvestment')
  const invested = useMemo(() => stockFinance(products ?? []).invested, [products])
  const [preset, setPreset] = useState<PeriodPreset>('today')
  const [from, setFrom] = useState(() => toDateInput(Date.now()))
  const [to, setTo] = useState(() => toDateInput(Date.now()))
  const [customerId, setCustomerId] = useState('')
  const [employee, setEmployee] = useState('')
  const [exportError, setExportError] = useState('')

  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'
  const range = useMemo(() => periodRange(preset, from, to), [preset, from, to])
  const scoped = Boolean(customerId || employee)
  const payrollPayments = useLiveQuery(() => db.payrollPayments.toArray(), [], [])
  const seePayroll = Boolean(settings?.modules.payroll) && session.can('payroll')
  const seePartnerPayroll = seePayroll && session.admin && Boolean(settings?.modules.partners) && payrollSettings(settings).partnersEnabled
  const payroll = useMemo(() => payrollTotals((payrollPayments ?? []).filter((item) => item.createdAt >= range.start && item.createdAt <= range.end && (!employee || (item.kind === 'employee' && item.name === employee)))), [payrollPayments, range, employee])
  const partnerData = useLiveQuery(async () => ({ partners: await db.partners.toArray(), moves: await db.capitalMoves.toArray() }))
  const pickups = useLiveQuery(() => db.deliveryPickups.toArray(), [], [])
  const pending = useMemo(() => {
    const name = customers?.find((item) => String(item.id) === customerId)?.name
    const open = (sales ?? []).filter((sale) => (!customerId || String(sale.customerId ?? '') === customerId || sale.customerName === name) && (!employee || saleEmployee(sale) === employee))
    const codSales = open.filter((sale) => sale.cod?.status === 'pending')
    const codOrders = seePurchases && !employee ? (purchases ?? []).filter((item) => item.cod?.status === 'pending' && (!customerId || item.requesterName === name)) : []
    const deliveries = pendingDeliveryIds(open, pickups ?? [], returns ?? [])
    const deliverySales = open.filter((sale) => deliveries.has(sale.id ?? 0))
    return {
      codCount: codSales.length + codOrders.length,
      codSales: codSales.length,
      codOrders: codOrders.length,
      codTotal: roundMoney(codSales.reduce((sum, sale) => sum + sale.total, 0) + codOrders.reduce((sum, item) => sum + purchaseCodAmount(item), 0)),
      deliveryCount: deliverySales.length,
      deliveryTotal: roundMoney(deliverySales.reduce((sum, sale) => sum + sale.total, 0)),
    }
  }, [sales, purchases, pickups, returns, customers, customerId, employee, seePurchases])

  const report = useMemo(() => {
    const periodSales = (sales ?? []).filter((sale) => {
      if (sale.createdAt < range.start || sale.createdAt > range.end) return false
      if (customerId && String(sale.customerId ?? '') !== customerId && sale.customerName !== customers?.find((item) => String(item.id) === customerId)?.name) {
        return false
      }
      if (employee && saleEmployee(sale) !== employee) return false
      return true
    })
    const saleIds = new Set(periodSales.map((sale) => sale.id))
    const periodReturns = (returns ?? []).filter((item) => {
      if (item.createdAt < range.start || item.createdAt > range.end) return false
      if (scoped && !saleIds.has(item.saleId)) return false
      return true
    })
    const periodPurchases = scoped
      ? []
      : (purchases ?? []).filter((item) => item.createdAt >= range.start && item.createdAt <= range.end)
    const periodExpenses = scoped
      ? []
      : (expenses ?? []).filter((item) => item.createdAt >= range.start && item.createdAt <= range.end && isExpense(item))
    const newClients = (customers ?? []).filter((item) => {
      if (item.createdAt < range.start || item.createdAt > range.end) return false
      if (customerId && String(item.id) !== customerId) return false
      return true
    })

    const salesTotal = roundMoney(periodSales.reduce((sum, sale) => sum + sale.total, 0))
    const returnsTotal = roundMoney(periodReturns.reduce((sum, item) => sum + item.total, 0))
    const purchasesTotal = roundMoney(periodPurchases.reduce((sum, item) => sum + item.total, 0))

    const productMap = new Map<string, { name: string; qty: number; total: number }>()
    for (const sale of periodSales) {
      for (const item of sale.items) {
        const current = productMap.get(item.name) ?? { name: item.name, qty: 0, total: 0 }
        current.qty += item.qty
        current.total += item.unitPrice * item.qty
        productMap.set(item.name, current)
      }
    }
    for (const item of periodReturns) {
      for (const line of item.items) {
        const current = productMap.get(line.name)
        if (!current) continue
        current.qty = Math.max(0, current.qty - line.qty)
        current.total = Math.max(0, current.total - line.unitPrice * line.qty)
      }
    }
    const topProducts = [...productMap.values()].sort((a, b) => b.qty - a.qty).slice(0, 6)

    const buckets = new Map<string, { label: string; ventas: number; compras: number; at: number }>()
    const dayMs = 24 * 60 * 60 * 1000
    const span = range.end - range.start
    const byHour = span <= dayMs + 1000
    const stampLabel = (stamp: number) => {
      const date = new Date(stamp)
      if (byHour) return `${String(date.getHours()).padStart(2, '0')}:00`
      return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}`
    }
    const ensure = (stamp: number) => {
      const label = stampLabel(stamp)
      if (!buckets.has(label)) buckets.set(label, { label, ventas: 0, compras: 0, at: stamp })
      return buckets.get(label)!
    }
    for (const sale of periodSales) ensure(sale.createdAt).ventas += sale.total
    for (const purchase of periodPurchases) ensure(purchase.createdAt).compras += purchase.total
    const series = [...buckets.values()].sort((a, b) => a.at - b.at)

    return {
      salesTotal,
      purchasesTotal,
      returnsTotal,
      newClients: newClients.length,
      tickets: periodSales.length,
      topProducts,
      series,
      summary: profitSummary(periodSales, periodReturns, periodExpenses, scoped ? [] : (payrollPayments ?? []).filter((item) => item.createdAt >= range.start && item.createdAt <= range.end), sales ?? []),
      recent: [...periodSales].sort((a, b) => b.createdAt - a.createdAt),
    }
  }, [sales, purchases, returns, customers, expenses, payrollPayments, range, customerId, employee, scoped])

  const employeeOptions = useMemo(() => {
    const names = new Set<string>()
    for (const user of users ?? []) names.add(user.name)
    for (const sale of sales ?? []) names.add(saleEmployee(sale))
    return [...names].sort((a, b) => a.localeCompare(b, 'es'))
  }, [users, sales])

  const recent = useShowMore(report.recent, 8, `${range.start}|${range.end}|${customerId}|${employee}`)
  const money = (value: number) => formatMoney(value, locale, currency)
  const partnerCuts = useMemo(() => {
    if (!session.admin || !settings?.modules.partners || !partnerData) return []
    const shares = partnerShares(partnerData.partners, partnerData.moves, settings.partnerShareMode ?? 'fixed')
    const cuts = partnerData.partners.filter((partner) => partner.active).map((partner) => ({ name: partner.name, share: shares.get(partner.id ?? 0) ?? 0 }))
    const total = cuts.reduce((sum, item) => sum + item.share, 0)
    return settings.partnerShareMode === 'capital' ? (total > 0 ? cuts : []) : roundMoney(total) === 100 ? cuts : []
  }, [session.admin, settings, partnerData])

  function exportPdf() {
    if (!settings) return
    setExportError('')
    const { summary } = report
    const start = formatDate(range.start, locale)
    const end = formatDate(range.end, locale)
    const period = start === end ? start : `${start} al ${end}`
    const presetLabel = PRESETS.find((item) => item.id === preset)?.label ?? ''
    const customer = (customers ?? []).find((item) => String(item.id) === customerId)?.name
    const pct = (value: number) => `${value.toFixed(1)}%`
    const cards = [
      ...(seeSales ? [{ label: 'Ventas', value: money(summary.salesTotal) }, { label: 'Tickets', value: String(report.tickets) }, { label: 'Ticket promedio', value: money(report.tickets ? summary.salesTotal / report.tickets : 0) }] : []),
      ...(seeProfits ? [{ label: 'Ganancia neta', value: money(summary.net) }, { label: 'Margen bruto', value: pct(marginPercent(summary.gross, summary.revenue)) }] : []),
      ...(seePurchases ? [{ label: 'Compras', value: money(report.purchasesTotal) }] : []),
      ...(seeExpenses ? [{ label: 'Gastos', value: money(summary.expenses) }] : []),
      ...(seeInvestment ? [{ label: 'Inversión en inventario', value: money(invested) }] : []),
      ...(seeSales ? [{ label: 'Devoluciones', value: money(report.returnsTotal) }] : []),
      ...(seeSales ? taxCurrencyRows(summary, settings, seeProfits).map(({ label, value }) => ({ label, value })) : []),
      { label: 'Clientes nuevos', value: String(report.newClients) },
    ]
    const sections: ReportSection[] = []
    if (seeProfits) {
      sections.push({
        title: 'Resultado del periodo',
        columns: [{ label: 'Concepto', weight: 2 }, { label: 'Importe', align: 'right' }],
        rows: [
          ...(summary.tax ? [['Ventas cobradas', money(summary.billed)], ['Impuestos cobrados', money(summary.tax)]] : []),
          [summary.tax ? 'Ventas sin impuestos' : 'Ingresos netos', money(summary.revenue)],
          ['Costo de lo vendido', money(summary.cost)],
          ['Ganancia bruta', `${money(summary.gross)} (${pct(marginPercent(summary.gross, summary.revenue))})`],
          ...(seeExpenses ? [['Gastos operativos', money(summary.expenses)]] : []),
          ['Nóminas de empleados', money(summary.payroll)],
        ],
        totals: ['Ganancia neta', `${money(summary.net)} (${pct(marginPercent(summary.net, summary.revenue))})`],
      })
    }
    if (seePayroll) {
      sections.push({
        title: 'Nómina y socios',
        columns: [{ label: 'Concepto', weight: 2 }, { label: 'Importe', align: 'right' }],
        rows: [['Nóminas de empleados', money(payroll.employees)], ...(seePartnerPayroll ? [['Retiros de socios', money(payroll.withdrawn)], ['Capital reinvertido', money(payroll.reinvested)]] : [])],
      })
    }
    if (seeSales) {
      const byMethod = new Map<string, { count: number; total: number }>()
      for (const part of report.recent.flatMap(salePayments)) {
        const label = PAYMENT_LABELS[part.method] ?? part.method
        const current = byMethod.get(label) ?? { count: 0, total: 0 }
        current.count += 1
        current.total += part.amount
        byMethod.set(label, current)
      }
      sections.push({
        title: 'Ventas por método de pago',
        columns: [{ label: 'Método', weight: 2 }, { label: 'Tickets', align: 'right' }, { label: 'Total', align: 'right' }, { label: 'Participación', align: 'right' }],
        rows: [...byMethod.entries()].sort((a, b) => b[1].total - a[1].total).map(([label, item]) => [label, String(item.count), money(item.total), pct(report.salesTotal ? (item.total / report.salesTotal) * 100 : 0)]),
        emptyText: 'No hay ventas en este periodo.',
      })
      sections.push({
        title: 'Productos más vendidos',
        columns: [{ label: '#', weight: 0.4 }, { label: 'Producto', weight: 3 }, { label: 'Cantidad', align: 'right' }, { label: 'Importe', align: 'right', weight: 1.3 }],
        rows: report.topProducts.map((item, index) => [String(index + 1), item.name, String(roundMoney(item.qty)), money(item.total)]),
        emptyText: 'Todavía no hay productos vendidos en este periodo.',
      })
      const shown = report.recent.slice(0, 25)
      sections.push({
        title: report.recent.length > shown.length ? `Ventas recientes (${shown.length} de ${report.recent.length})` : 'Ventas del periodo',
        columns: [
          { label: folioColumn(settings), weight: 1.1 }, { label: 'Fecha', weight: 1.6 }, { label: 'Cliente', weight: 1.5 }, { label: 'Empleado', weight: 1.2 }, { label: 'Total', align: 'right', weight: 1.1 },
          ...(seeProfits ? [{ label: 'Ganancia', align: 'right' as const, weight: 1.1 }] : []),
        ],
        rows: shown.map((sale) => [saleFolio(sale.id), formatDateTime(sale.createdAt, locale), sale.customerName || 'Mostrador', saleEmployee(sale), money(sale.total), ...(seeProfits ? [money(saleProfit(sale).profit)] : [])]),
        totals: ['Total', '', '', '', money(shown.reduce((sum, sale) => sum + sale.total, 0)), ...(seeProfits ? [money(shown.reduce((sum, sale) => sum + saleProfit(sale).profit, 0))] : [])],
        emptyText: 'No hay ventas en este periodo.',
      })
    }
    const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
    const points = report.series.length > 31
      ? [...report.series.reduce((map, item) => {
        const date = new Date(item.at)
        const key = date.toLocaleDateString(locale, { month: 'short' })
        const current = map.get(key) ?? { label: key, ventas: 0, compras: 0 }
        current.ventas += item.ventas
        current.compras += item.compras
        return map.set(key, current)
      }, new Map<string, { label: string; ventas: number; compras: number }>()).values()]
      : report.series
    try {
      downloadDocumentPdf({
        title: 'Resumen ejecutivo',
        subtitle: `${preset === 'custom' ? 'Periodo' : presetLabel}: ${period} · ${currency}`,
        filters: [`Cliente: ${customer ?? 'Todos'}`, `Empleado: ${employee || 'Todos'}`, ...(scoped && (seePurchases || seeExpenses) ? ['Compras y gastos no se incluyen al filtrar ventas'] : [])],
        summary: cards,
        chart: seeSales || seePurchases ? {
          title: seeSales && seePurchases ? 'Evolución de ventas y compras' : seeSales ? 'Evolución de ventas' : 'Evolución de compras',
          labels: points.map((item) => item.label),
          series: [
            ...(seeSales ? [{ label: 'Ventas', values: points.map((item) => item.ventas) }] : []),
            ...(seePurchases ? [{ label: 'Compras', values: points.map((item) => item.compras), color: [249, 115, 22] as [number, number, number] }] : []),
          ],
          format: (value) => compact.format(value),
        } : undefined,
        columns: [],
        rows: [],
        sections,
      }, settings, `resumen-ejecutivo-${toDateInput(range.start)}-${toDateInput(range.end)}.pdf`)
    } catch (err) {
      setExportError(err instanceof Error ? `No se pudo generar el PDF: ${err.message}` : 'No se pudo generar el PDF.')
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Tablero ejecutivo</p>
          <h2 className="mt-1 text-3xl font-semibold">Dashboard</h2>
          <p className="mt-1 text-sm text-slate-400">
            Indicadores del periodo según tus permisos. Los datos de ejemplo viven en este dispositivo.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {session.can('reportExport') ? (
            <button type="button" onClick={exportPdf} disabled={!settings} className="inline-flex items-center justify-center gap-2 rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-50">
              <FileDown className="h-4 w-4" /> Exportar PDF
            </button>
          ) : null}
          {session.can('pos') ? <Link
            to="/caja"
            className="neon-ember inline-flex items-center justify-center rounded-2xl bg-orange-500 px-4 py-3 text-sm font-semibold text-white"
          >
            Abrir caja rápida
          </Link> : null}
        </div>
      </div>
      {exportError ? <p role="alert" className="text-sm text-orange-300">{exportError}</p> : null}

      <section className="glass space-y-3 rounded-3xl p-4">
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPreset(item.id)}
              className={`rounded-full px-3 py-2 text-sm ${preset === item.id ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="grid gap-2 md:grid-cols-4">
          {preset === 'custom' ? (
            <>
              <label className="text-xs text-slate-400">
                Desde
                <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="field mt-1" />
              </label>
              <label className="text-xs text-slate-400">
                Hasta
                <input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="field mt-1" />
              </label>
            </>
          ) : null}
          <label className="text-xs text-slate-400">
            Cliente
            <select value={customerId} onChange={(event) => setCustomerId(event.target.value)} className="field mt-1">
              <option value="">Todos los clientes</option>
              {(customers ?? []).map((customer) => (
                <option key={customer.id} value={customer.id}>{customer.name}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-slate-400">
            Empleado
            <select value={employee} onChange={(event) => setEmployee(event.target.value)} className="field mt-1">
              <option value="">Todos los empleados</option>
              {employeeOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <HandoverAlerts />

      <ExecutiveSummary
        summary={report.summary}
        tickets={report.tickets}
        purchases={report.purchasesTotal}
        invested={invested}
        money={money}
        scoped={scoped}
        show={{ sales: seeSales, margins: seeProfits, investment: seeInvestment, purchases: seePurchases, expenses: seeExpenses }}
      />
      {seeSales ? <TaxCurrencyStrip summary={report.summary} settings={settings} showNet={seeProfits} /> : null}

      {seeProfits && !scoped ? (
        <ProfitBreakdown summary={report.summary} money={money} locale={locale} partners={partnerCuts} reservePercent={partnerCuts.length ? Math.min(100, Math.max(0, settings?.partnerReinvest ?? 0)) : 0} onSelectMonth={(a, b) => { setFrom(a); setTo(b); setPreset('custom') }} />
      ) : null}

      {seeSales ? (
        <section className="glass grid gap-3 rounded-3xl p-4 sm:grid-cols-2 sm:p-5" aria-label="Pedidos pendientes" style={{ boxShadow: 'inset 0 0 0 1px rgba(249, 115, 22, 0.45)' }}>
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl" style={{ background: '#f97316', color: '#1c0a00' }}><Banknote className="h-5 w-5" /></span>
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">Pago contra entrega por cobrar</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{money(pending.codTotal)}</p>
              <p className="mt-1 text-xs text-slate-400">{pending.codCount} {pending.codCount === 1 ? 'pedido pendiente' : 'pedidos pendientes'} de cobro</p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl" style={{ background: '#fbbf24', color: '#1f1300' }}><Truck className="h-5 w-5" /></span>
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">Pedidos pendientes de entregar</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{pending.deliveryCount}</p>
              <p className="mt-1 text-xs text-slate-400">Valor de los pedidos: {money(pending.deliveryTotal)}</p>
            </div>
          </div>
          {pending.codCount > 0 || pending.deliveryCount > 0 ? (
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              {session.can('sales') && (pending.codSales > 0 || pending.deliveryCount > 0) ? <Link to="/ventas?pendientes=1" className="rounded-xl bg-white/10 px-3 py-2 text-xs">Ver pedidos pendientes</Link> : null}
              {session.can('purchases') && pending.codOrders > 0 ? <Link to="/compras" className="rounded-xl bg-white/10 px-3 py-2 text-xs">Ver encargos en Compras ({pending.codOrders})</Link> : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {seePayroll ? (
        <section aria-label="Nómina y socios" className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-slate-400">Nómina y socios</h3>
            <Link to="/nomina?tab=historial" className="rounded-xl bg-white/10 px-3 py-1.5 text-xs">Ver nómina</Link>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-3">
            <ExecutiveCard icon={Banknote} label="Nóminas de empleados" value={money(payroll.employees)} hint={`${payroll.employeeCount} ${payroll.employeeCount === 1 ? 'pago' : 'pagos'} · Bonos ${money(payroll.bonuses)}`} tone="sky" />
            {seePartnerPayroll ? <>
              <ExecutiveCard icon={HandCoins} label="Retiros de socios" value={money(payroll.withdrawn)} hint={`${payroll.withdrawnCount} ${payroll.withdrawnCount === 1 ? 'retiro' : 'retiros'} en el periodo`} tone="violet" />
              <ExecutiveCard icon={PiggyBank} label="Capital reinvertido" value={money(payroll.reinvested)} hint={`${payroll.reinvestedCount} ${payroll.reinvestedCount === 1 ? 'reinversión' : 'reinversiones'} en el periodo`} tone="emerald" />
            </> : null}
          </div>
        </section>
      ) : null}

      <section className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-3">
        {seeSales ? <ExecutiveCard icon={RotateCcw} label="Devoluciones" value={money(report.returnsTotal)} hint="Tickets devueltos en el periodo" tone="amber" /> : null}
        <ExecutiveCard icon={Users} label="Clientes nuevos" value={String(report.newClients)} hint="Altas de clientes en el periodo" tone="sky" />
        {seeSales ? <ExecutiveCard icon={ShoppingBag} label="Producto líder" value={report.topProducts[0]?.name ?? 'Sin ventas'} hint={report.topProducts[0] ? `${report.topProducts[0].qty} piezas` : 'Aún no hay movimiento'} tone="violet" /> : null}
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        {seeSales || seePurchases ? <div className="glass rounded-3xl p-5">
          <h3 className="mb-4 text-lg font-semibold">{seeSales && seePurchases ? 'Ventas y compras' : seeSales ? 'Ventas' : 'Compras'}</h3>
          {report.series.length === 0 ? (
            <EmptyChart text="No hay movimiento en este periodo." />
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={report.series}>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" />
                  <XAxis dataKey="label" stroke="#94a3b8" fontSize={12} />
                  <YAxis stroke="#94a3b8" fontSize={12} />
                  <Tooltip
                    contentStyle={{ background: '#10151c', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 16 }}
                    formatter={(value) => formatMoney(Number(value ?? 0), locale, currency)}
                  />
                  <Legend />
                  {seeSales ? <Line type="monotone" dataKey="ventas" name="Ventas" stroke="#22d3ee" strokeWidth={2} dot={{ r: 3 }} /> : null}
                  {seePurchases ? <Line type="monotone" dataKey="compras" name="Compras" stroke="#f97316" strokeWidth={2} dot={{ r: 3 }} /> : null}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div> : null}

        {seeSales ? <div className="glass rounded-3xl p-5">
          <h3 className="mb-4 text-lg font-semibold">Top productos más vendidos</h3>
          {report.topProducts.length === 0 ? (
            <EmptyChart text="Todavía no hay productos vendidos en este periodo." />
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.topProducts} layout="vertical" margin={{ left: 16, right: 12 }}>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" />
                  <XAxis type="number" stroke="#94a3b8" fontSize={12} />
                  <YAxis type="category" dataKey="name" width={120} stroke="#94a3b8" fontSize={11} />
                  <Tooltip
                    contentStyle={{ background: '#10151c', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 16 }}
                    formatter={(value, name) => (name === 'total' ? formatMoney(Number(value ?? 0), locale, currency) : String(value ?? 0))}
                  />
                  <Bar dataKey="qty" name="Piezas" fill="#22d3ee" radius={[0, 8, 8, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div> : null}
      </section>

      {seeSales ? (
        <section className="glass overflow-hidden rounded-3xl">
          <h3 className="px-5 pt-5 text-lg font-semibold">Ventas del periodo</h3>
          {report.recent.length === 0 ? <p className="px-5 py-8 text-sm text-slate-400">No hay ventas en este periodo.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-4 py-3">{folioColumn(settings)}</th>
                    <th className="px-4 py-3">Fecha</th>
                    <th className="px-4 py-3">Cliente</th>
                    <th className="px-4 py-3">Empleado</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    {seeProfits ? <th className="px-4 py-3 text-right">Ganancia</th> : null}
                    {seeProfits ? <th className="px-4 py-3 text-right">Margen</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {recent.page.map((sale) => {
                    const result = saleProfit(sale)
                    return (
                      <tr key={sale.id} className="border-t border-white/5">
                        <td className="px-4 py-3">{saleFolio(sale.id)}</td>
                        <td className="px-4 py-3 text-slate-300">{formatDateTime(sale.createdAt, locale)}</td>
                        <td className="px-4 py-3">{sale.customerName || 'Mostrador'}</td>
                        <td className="px-4 py-3 text-slate-300">{saleEmployee(sale)}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">{money(sale.total)}</td>
                        {seeProfits ? <td className={`whitespace-nowrap px-4 py-3 text-right ${result.profit < 0 ? 'status-text-out' : ''}`}>{money(result.profit)}</td> : null}
                        {seeProfits ? <td className="px-4 py-3 text-right">{result.margin.toFixed(1)}%</td> : null}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {recent.more}
        </section>
      ) : null}
    </div>
  )
}

function EmptyChart({ text }: { text: string }) {
  return (
    <div className="grid h-72 place-items-center rounded-2xl border border-dashed border-white/10 text-sm text-slate-400">
      {text}
    </div>
  )
}

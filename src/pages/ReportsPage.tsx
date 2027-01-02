import { CashRegistersOverview } from '../components/CashRegistersOverview'
import { TaxCurrencyStrip } from '../components/TaxCurrencyStrip'
import { taxCurrencyRows } from '../lib/taxCurrency'
import { dualCurrencyOn, secondaryMoney } from '../lib/currency'
import { folioColumn, saleFolio } from '../lib/folio'
import { useLiveQuery } from 'dexie-react-hooks'
import { Activity, FileDown, FileSpreadsheet, Hash, Search, TrendingUp, Wallet } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { ConfirmDelete, CreditPayDialog, ExpenseEditDialog } from '../components/RecordDialogs'
import { deleteExpense } from '../db/records'
import { Link, Navigate, useParams } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ExecutiveCard, type ExecTone } from '../components/ExecutiveCard'
import { ExecutiveSummary } from '../components/ExecutiveSummary'
import { useShowMore } from '../components/ShowMore'
import { ExpenseDialog } from '../components/ExpenseDialog'
import { STATUS_META, type StockStatus } from '../hooks/useStockAlerts'
import { useSession } from '../context/SessionContext'
import { db, getSettings } from '../db/database'
import { productStatus } from '../db/operations'
import { downloadExcel } from '../lib/excel'
import { formatDate, formatDateTime, fromDateInput, periodRange, toDateInput, type PeriodPreset } from '../lib/dates'
import { purchaseMethodLabel } from '../lib/purchasePayments'
import { employeePayroll, isExpense, linesCost, profitSummary, returnedCost, returnTax, saleProfit, saleRevenue, stockFinance } from '../lib/finance'
import { formatMoney, roundMoney } from '../lib/money'
import { downloadDocumentPdf } from '../lib/reportPdf'
import { saleEmployee } from '../lib/sales'
import { baseUnit, EXPENSE_CATEGORIES, EXPENSE_METHOD_LABELS, PAYMENT_LABELS, type CashMovement, type Permission } from '../types'

const KINDS = ['ventas', 'ganancias', 'inversion', 'compras', 'gastos', 'inventario'] as const
type ReportKind = (typeof KINDS)[number]

const TITLES: Record<ReportKind, string> = {
  ventas: 'Ventas',
  ganancias: 'Ganancias',
  inversion: 'Inversión',
  compras: 'Compras',
  gastos: 'Gastos',
  inventario: 'Inventario',
}

const REPORT_PERMISSION: Record<ReportKind, Permission> = {
  ventas: 'reportSales',
  ganancias: 'reportProfits',
  inversion: 'reportInvestment',
  compras: 'reportPurchases',
  gastos: 'reportExpenses',
  inventario: 'reportInventory',
}

const PRESETS: { id: PeriodPreset; label: string }[] = [
  { id: 'today', label: 'Hoy' },
  { id: 'week', label: 'Esta semana' },
  { id: 'month', label: 'Este mes' },
  { id: 'year', label: 'Este año' },
  { id: 'custom', label: 'Rango' },
]

interface Column {
  label: string
  kind?: 'text' | 'money' | 'number' | 'date' | 'day'
  weight?: number
}

type Cell = string | number | null

interface Filter {
  key: string
  label: string
  options: [string, string][]
}

interface Report {
  columns: Column[]
  rows: Cell[][]
  expenses?: CashMovement[]
  totals?: Cell[]
  summary: { label: string; value: number; kind?: 'money' | 'number' }[]
  chart: { date: string; total: number }[]
  chartLabel: string
  chartMoney: boolean
  filters: Filter[]
  executive?: { summary: ReturnType<typeof profitSummary>; tickets: number; purchases: number; scoped: boolean }
  finance?: ReturnType<typeof profitSummary>
}

function fold(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

function options(values: string[]): [string, string][] {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')).map((value) => [value, value])
}

function series(entries: [number, number][], monthly: boolean) {
  const map = new Map<string, number>()
  for (const [stamp, amount] of entries) {
    const day = toDateInput(stamp)
    const key = monthly ? day.slice(0, 7) : day
    map.set(key, roundMoney((map.get(key) ?? 0) + amount))
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, total]) => ({ date, total }))
}

const byNewest = <T extends { createdAt: number }>(items: T[]) => [...items].sort((a, b) => b.createdAt - a.createdAt)
const sum = <T,>(items: T[], pick: (item: T) => number) => roundMoney(items.reduce((total, item) => total + pick(item), 0))
const folio = (id?: number) => saleFolio(id)

export function ReportsPage() {
  const { kind } = useParams()
  const session = useSession()
  const canSeeProfits = session.can('reportInvestment')
  const seeMargins = session.can('marginsSales')
  const allowed = KINDS.filter((item) => session.can(REPORT_PERMISSION[item]))
  const settings = useLiveQuery(() => getSettings())
  const sales = useLiveQuery(() => db.sales.toArray())
  const returns = useLiveQuery(() => db.returns.toArray(), [], [])
  const purchases = useLiveQuery(() => db.purchases.toArray(), [], [])
  const expenses = useLiveQuery(() => db.cashMovements.toArray(), [], [])
  const payroll = useLiveQuery(() => db.payrollPayments.toArray(), [], [])
  const products = useLiveQuery(() => db.products.orderBy('name').toArray(), [], [])
  const stocks = useLiveQuery(() => db.warehouseStocks.toArray(), [], [])
  const warehouses = useLiveQuery(() => db.warehouses.orderBy('name').toArray(), [], [])
  const moves = useLiveQuery(() => db.stockMoves.toArray(), [], [])
  const [preset, setPreset] = useState<PeriodPreset>('month')
  const [from, setFrom] = useState(() => toDateInput(periodRange('month').start))
  const [to, setTo] = useState(() => toDateInput(Date.now()))
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [expenseOpen, setExpenseOpen] = useState(false)
  const [dialog, setDialog] = useState<ReactNode>(null)
  const closeDialog = () => setDialog(null)

  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'
  const range = useMemo(() => periodRange(preset, from, to), [preset, from, to])
  const report: ReportKind = KINDS.includes(kind as ReportKind) ? (kind as ReportKind) : 'ventas'
  const expirations = settings?.modules?.expirations !== false
  const multiWarehouse = settings?.modules?.multiWarehouse !== false

  const [today] = useState(() => Date.now())
  const [shownReport, setShownReport] = useState(report)
  if (shownReport !== report) {
    setShownReport(report)
    setSelected({})
    setQuery('')
    setNotice('')
    setError('')
    setExpenseOpen(false)
  }

  const data = useMemo<Report>(() => {
    const inRange = (item: { createdAt: number }) => item.createdAt >= range.start && item.createdAt <= range.end
    const q = fold(query)
    const matches = (...values: (string | undefined)[]) => !q || values.some((value) => value && fold(value).includes(q))
    const pick = (key: string, value: string) => !selected[key] || selected[key] === value
    const monthly = range.end - range.start > 62 * 86_400_000
    const periodSales = (sales ?? []).filter(inRange)
    const periodReturns = (returns ?? []).filter(inRange)
    const periodExpenses = (expenses ?? []).filter((item) => inRange(item) && isExpense(item))
    const periodPayroll = employeePayroll(payroll ?? []).filter(inRange)
    const withTax = settings?.taxEnabled !== false || periodSales.some((sale) => (sale.taxAmount ?? 0) > 0)
    const dual = settings && dualCurrencyOn(settings) ? settings : undefined

    if (report === 'ventas') {
      const list = byNewest(periodSales.filter((sale) =>
        pick('payment', sale.paymentMethod) && pick('employee', saleEmployee(sale)) &&
        matches(folio(sale.id), sale.customerName || 'Mostrador', saleEmployee(sale), ...sale.items.map((item) => item.name))))
      const ids = new Set(list.map((sale) => sale.id))
      const scoped = Boolean(q || selected.payment || selected.employee)
      const refunds = scoped ? periodReturns.filter((item) => ids.has(item.saleId)) : periodReturns
      const total = sum(list, (sale) => sale.total)
      const refunded = sum(refunds, (item) => item.total)
      return {
        filters: [
          { key: 'payment', label: 'Forma de pago', options: Object.entries(PAYMENT_LABELS) },
          { key: 'employee', label: 'Empleado', options: options(periodSales.map(saleEmployee)) },
        ],
        columns: [
          { label: folioColumn(settings), weight: 1.1 }, { label: 'Fecha', kind: 'date', weight: 1.6 }, { label: 'Cliente', weight: 1.5 },
          { label: 'Empleado', weight: 1.3 }, { label: 'Pago', weight: 1.1 }, ...(withTax ? [{ label: 'Impuesto', kind: 'money' as const }] : []), { label: 'Total', kind: 'money', weight: 1.1 },
          ...(dual ? [{ label: `Total ${dual.secondaryCurrency}`, weight: 1.1 }] : []),
          ...(seeMargins ? [{ label: 'Ganancia', kind: 'money' as const, weight: 1.1 }, { label: 'Margen', weight: 0.8 }] : []),
        ],
        rows: list.map((sale) => [folio(sale.id), sale.createdAt, sale.customerName || 'Mostrador', saleEmployee(sale), PAYMENT_LABELS[sale.paymentMethod], ...(withTax ? [sale.taxAmount ?? 0] : []), sale.total, ...(dual ? [secondaryMoney(sale.total, dual)] : []), ...(seeMargins ? [saleProfit(sale).profit, `${saleProfit(sale).margin.toFixed(1)}%`] : [])]),
        totals: ['Total', null, null, null, null, ...(withTax ? [sum(list, (sale) => sale.taxAmount ?? 0)] : []), total, ...(dual ? [secondaryMoney(total, dual)] : []), ...(seeMargins ? [sum(list, (sale) => saleProfit(sale).profit), null] : [])],
        executive: {
          summary: profitSummary(list, refunds, scoped ? [] : periodExpenses, scoped ? [] : periodPayroll, sales ?? []),
          tickets: list.length,
          purchases: scoped ? 0 : sum((purchases ?? []).filter(inRange), (item) => item.total),
          scoped,
        },
        summary: [
          { label: 'Ventas', value: total },
          { label: 'Tickets', value: list.length, kind: 'number' },
          { label: 'Ticket promedio', value: list.length ? roundMoney(total / list.length) : 0 },
          { label: 'Devoluciones', value: refunded },
        ],
        chart: series(list.map((sale) => [sale.createdAt, sale.total]), monthly),
        chartLabel: 'Ventas',
        chartMoney: true,
      }
    }

    if (report === 'ganancias') {
      const list = periodSales.filter((sale) => pick('employee', saleEmployee(sale)) && matches(folio(sale.id), sale.customerName || 'Mostrador', saleEmployee(sale)))
      const scoped = Boolean(q || selected.employee)
      const saleMap = new Map((sales ?? []).map((sale) => [sale.id, sale]))
      const refunds = scoped
        ? periodReturns.filter((item) => {
          const sale = saleMap.get(item.saleId)
          return sale ? pick('employee', saleEmployee(sale)) && matches(folio(sale.id), sale.customerName || 'Mostrador', saleEmployee(sale)) : false
        })
        : periodReturns
      const costs = scoped ? [] : periodExpenses
      const salaries = scoped ? [] : periodPayroll
      const result = profitSummary(list, refunds, costs, salaries, sales ?? [])
      const entries = byNewest([
        ...list.map((sale) => ({ createdAt: sale.createdAt, label: `Venta ${folio(sale.id)}`, revenue: saleRevenue(sale), cost: linesCost(sale.items), expense: 0 })),
        ...refunds.map((item) => ({ createdAt: item.createdAt, label: `Devolución ${folio(item.saleId)}`, revenue: -roundMoney(item.total - returnTax(item, saleMap.get(item.saleId))), cost: -returnedCost(item), expense: 0 })),
        ...costs.map((item) => ({ createdAt: item.createdAt, label: `Gasto: ${item.concept || 'Gasto'}`, revenue: 0, cost: 0, expense: item.amount })),
        ...salaries.map((item) => ({ createdAt: item.createdAt, label: `Nómina: ${item.name}`, revenue: 0, cost: 0, expense: item.total })),
      ])
      return {
        finance: result,
        filters: [{ key: 'employee', label: 'Empleado', options: options(periodSales.map(saleEmployee)) }],
        columns: [
          { label: 'Fecha', kind: 'date', weight: 1.5 }, { label: 'Movimiento', weight: 2 }, { label: withTax || result.tax ? 'Ingreso sin impuestos' : 'Ingreso', kind: 'money', weight: 1.1 },
          { label: 'Costo', kind: 'money', weight: 1.1 }, { label: 'Gasto', kind: 'money', weight: 1.1 }, { label: 'Resultado', kind: 'money', weight: 1.1 },
        ],
        rows: entries.map((item) => [item.createdAt, item.label, item.revenue, roundMoney(item.cost), item.expense, roundMoney(item.revenue - item.cost - item.expense)]),
        totals: ['Total', null, result.revenue, result.cost, roundMoney(result.expenses + result.payroll), result.net],
        summary: [
          { label: withTax || result.tax ? 'Ingresos sin impuestos' : 'Ingresos netos', value: result.revenue },
          { label: 'Ganancia bruta', value: result.gross },
          { label: 'Gastos', value: result.expenses },
          { label: 'Nóminas', value: result.payroll },
          { label: 'Ganancia neta', value: result.net },
        ],
        chart: series(entries.map((item) => [item.createdAt, item.revenue - item.cost - item.expense]), monthly),
        chartLabel: 'Ganancia neta',
        chartMoney: true,
      }
    }

    if (report === 'compras') {
      const period = (purchases ?? []).filter(inRange)
      const list = byNewest(period.filter((item) =>
        pick('supplier', item.supplierName) && pick('status', item.paymentStatus) &&
        matches(item.supplierName, item.requesterName, ...item.items.map((line) => line.name))))
      const total = sum(list, (item) => item.total)
      const freight = sum(list, (item) => item.freight ?? 0)
      const balance = sum(list, (item) => item.balance)
      return {
        filters: [
          { key: 'supplier', label: 'Proveedor', options: options(period.map((item) => item.supplierName)) },
          { key: 'status', label: 'Estado', options: [['paid', 'Pagado'], ['credit', 'Deuda / Crédito']] },
        ],
        columns: [
          { label: 'Fecha', kind: 'date', weight: 1.5 }, { label: 'Proveedor', weight: 1.5 }, { label: 'Solicitó', weight: 1.5 },
          { label: 'Estado', weight: 1 }, { label: 'Método', weight: 1 }, { label: 'Flete', kind: 'money' }, { label: 'Pendiente', kind: 'money' }, { label: 'Total', kind: 'money', weight: 1.1 },
        ],
        rows: list.map((item) => [
          item.createdAt, item.supplierName,
          item.requesterName ? `${item.requesterName} (${item.requesterType === 'customer' ? 'cliente' : 'empleado'})` : '—',
          item.paymentStatus === 'paid' ? 'Pagado' : 'Crédito', purchaseMethodLabel(item) || '—', item.freight ?? 0, item.balance, item.total,
        ]),
        totals: ['Total', null, null, null, null, freight, balance, total],
        summary: [
          { label: 'Compras', value: total },
          { label: 'Registros', value: list.length, kind: 'number' },
          { label: 'Fletes', value: freight },
          { label: 'Por pagar', value: balance },
        ],
        chart: series(list.map((item) => [item.createdAt, item.total]), monthly),
        chartLabel: 'Compras',
        chartMoney: true,
      }
    }

    if (report === 'gastos') {
      const list = byNewest(periodExpenses.filter((item) => pick('category', item.category ?? 'Otro') && matches(item.concept, item.payee, item.category, item.receipt)))
      const total = sum(list, (item) => item.amount)
      const byCategory = new Map<string, number>()
      for (const item of list) byCategory.set(item.category ?? 'Otro', (byCategory.get(item.category ?? 'Otro') ?? 0) + item.amount)
      const top = [...byCategory.entries()].sort((a, b) => b[1] - a[1])[0]
      return {
        filters: [{ key: 'category', label: 'Categoría', options: EXPENSE_CATEGORIES.map((item) => [item, item]) }],
        columns: [
          { label: 'Fecha', kind: 'date', weight: 1.5 }, { label: 'Categoría' }, { label: 'Concepto', weight: 2 },
          { label: 'Pagado a', weight: 1.3 }, { label: 'Pago' }, { label: 'Monto', kind: 'money', weight: 1.1 },
        ],
        expenses: list,
        rows: list.map((item) => [
          item.createdAt, item.category ?? 'Otro', item.receipt ? `${item.concept} (${item.receipt})` : item.concept || 'Gasto',
          item.payee || '—', item.shiftId ? 'Caja' : EXPENSE_METHOD_LABELS[item.paymentMethod ?? 'cash'], item.amount,
        ]),
        totals: ['Total', null, null, null, null, total],
        summary: [
          { label: 'Gastos', value: total },
          { label: 'Registros', value: list.length, kind: 'number' },
          { label: top ? `Mayor: ${top[0]}` : 'Mayor categoría', value: roundMoney(top?.[1] ?? 0) },
          { label: 'Promedio', value: list.length ? roundMoney(total / list.length) : 0 },
        ],
        chart: series(list.map((item) => [item.createdAt, item.amount]), monthly),
        chartLabel: 'Gastos',
        chartMoney: true,
      }
    }

    const all = products ?? []
    const warehouseName = new Map((warehouses ?? []).map((item) => [item.id, item.name]))
    const productMap = new Map(all.map((item) => [item.id, item]))
    const filters: Filter[] = [
      { key: 'view', label: 'Vista', options: [['moves', 'Movimientos del periodo']] },
      { key: 'category', label: 'Categoría', options: options(all.map((item) => item.category)) },
    ]

    if (report === 'inventario' && selected.view === 'moves') {
      const list = byNewest((moves ?? []).filter((item) => inRange(item) && pick('category', productMap.get(item.productId)?.category ?? '') && pick('type', item.type) && matches(item.productName, item.reason)))
      const incoming = sum(list.filter((item) => item.type === 'in'), (item) => item.qty)
      const outgoing = sum(list.filter((item) => item.type === 'out'), (item) => item.qty)
      return {
        filters: [...filters, { key: 'type', label: 'Tipo', options: [['in', 'Entrada'], ['out', 'Salida']] }],
        columns: [
          { label: 'Fecha', kind: 'date', weight: 1.5 }, { label: 'Producto', weight: 2 }, { label: 'Tipo' },
          { label: 'Cantidad', kind: 'number' }, { label: 'Motivo', weight: 2 },
        ],
        rows: list.map((item) => [item.createdAt, item.productName, item.type === 'in' ? 'Entrada' : 'Salida', item.type === 'in' ? item.qty : -item.qty, item.reason]),
        summary: [
          { label: 'Movimientos', value: list.length, kind: 'number' },
          { label: 'Entradas', value: incoming, kind: 'number' },
          { label: 'Salidas', value: outgoing, kind: 'number' },
          { label: 'Balance', value: roundMoney(incoming - outgoing), kind: 'number' },
        ],
        chart: series(list.map((item) => [item.createdAt, item.type === 'in' ? item.qty : -item.qty]), monthly),
        chartLabel: 'Movimiento neto',
        chartMoney: false,
      }
    }

    const warehouseFilter = multiWarehouse ? selected.warehouse : ''
    const warehouseFilters: Filter[] = multiWarehouse ? [{ key: 'warehouse', label: 'Almacén', options: options((warehouses ?? []).map((item) => item.name)) }] : []
    const stockByProduct = new Map<number, { name: string; qty: number }[]>()
    for (const stock of stocks ?? []) {
      const entry = stockByProduct.get(stock.productId) ?? []
      entry.push({ name: warehouseName.get(stock.warehouseId) ?? 'Almacén', qty: stock.qty })
      stockByProduct.set(stock.productId, entry)
    }
    const list = all
      .map((product) => {
        const places = stockByProduct.get(product.id ?? 0) ?? []
        const stock = warehouseFilter ? places.find((place) => place.name === warehouseFilter)?.qty ?? 0 : product.stock
        return { ...product, stock, places }
      })
      .filter((product) =>
        (!warehouseFilter || product.places.some((place) => place.name === warehouseFilter) || product.warehouse === warehouseFilter) &&
        pick('category', product.category) && pick('status', productStatus(product)) && matches(product.name, product.barcode, product.brand))
    const finance = stockFinance(list)
    const units = sum(list, (item) => item.stock)
    const alerts = list.filter((item) => productStatus(item) !== 'Activo').length
    const columns: Column[] = [
      { label: 'Producto', weight: 2.2 }, { label: 'Categoría', weight: 1.2 }, { label: 'Stock', kind: 'number', weight: 0.8 },
      { label: 'Unidad', weight: 0.8 }, { label: 'Estado', weight: 1.4 },
      ...(canSeeProfits ? [{ label: 'Capital', kind: 'money' as const, weight: 1.1 }] : []),
      { label: 'Valor venta', kind: 'money', weight: 1.1 },
      ...(expirations ? [{ label: 'Vence', kind: 'day' as const, weight: 1.1 }] : []),
    ]
    const byCategory = new Map<string, number>()
    for (const item of list) {
      const value = (canSeeProfits || report === 'inversion' ? item.purchasePrice : item.salePrice) * Math.max(0, item.stock)
      byCategory.set(item.category, roundMoney((byCategory.get(item.category) ?? 0) + value))
    }
    if (report === 'inversion') {
      const ranked = [...list].sort((a, b) => b.purchasePrice * b.stock - a.purchasePrice * a.stock)
      return {
        filters: [filters[1], ...warehouseFilters],
        columns: [
          { label: 'Producto', weight: 2.2 }, { label: 'Categoría', weight: 1.2 }, { label: 'Stock', kind: 'number', weight: 0.8 },
          { label: 'Costo unitario', kind: 'money', weight: 1.1 }, { label: 'Capital invertido', kind: 'money', weight: 1.2 },
        ],
        rows: ranked.map((item) => [item.name, item.category, item.stock, item.purchasePrice, roundMoney(item.purchasePrice * Math.max(0, item.stock))]),
        totals: ['Total', null, units, null, finance.invested],
        summary: [
          { label: 'Capital invertido', value: finance.invested },
          { label: 'Valor de venta', value: finance.saleValue },
          { label: 'Productos', value: list.length, kind: 'number' },
          { label: 'Unidades', value: units, kind: 'number' },
        ],
        chart: [...byCategory.entries()].sort((a, b) => b[1] - a[1]).map(([date, total]) => ({ date, total })),
        chartLabel: 'Capital por categoría',
        chartMoney: true,
      }
    }
    return {
      filters: [
        ...filters,
        ...warehouseFilters,
        { key: 'status', label: 'Estado', options: (Object.keys(STATUS_META) as StockStatus[]).map((status) => [status, STATUS_META[status].label]) },
      ],
      columns,
      rows: list.map((item) => [
        item.name, item.category, item.stock, baseUnit(item.unit), STATUS_META[productStatus(item)].label,
        ...(canSeeProfits ? [roundMoney(item.purchasePrice * Math.max(0, item.stock))] : []),
        roundMoney(item.salePrice * Math.max(0, item.stock)),
        ...(expirations ? [item.expiresAt ? fromDateInput(item.expiresAt) : null] : []),
      ]),
      totals: ['Total', null, units, null, null, ...(canSeeProfits ? [finance.invested] : []), finance.saleValue, ...(expirations ? [null] : [])],
      summary: [
        { label: 'Productos', value: list.length, kind: 'number' },
        { label: 'Con alerta', value: alerts, kind: 'number' },
        ...(canSeeProfits ? [{ label: 'Capital invertido', value: finance.invested }] : [{ label: 'Unidades', value: units, kind: 'number' as const }]),
        { label: 'Valor de venta', value: finance.saleValue },
      ],
      chart: [...byCategory.entries()].sort((a, b) => b[1] - a[1]).map(([date, total]) => ({ date, total })),
      chartLabel: canSeeProfits ? 'Capital por categoría' : 'Valor de venta por categoría',
      chartMoney: true,
    }
  }, [report, range, query, selected, sales, returns, purchases, expenses, payroll, products, stocks, warehouses, moves, canSeeProfits, expirations, multiWarehouse, seeMargins, settings])
  const expenseActions = Boolean(data.expenses) && (session.can('reportEdit') || session.can('reportDelete'))
  const paged = useShowMore(data.rows, 15, `${report}|${range.start}|${range.end}|${query}|${JSON.stringify(selected)}`)
  const invested = useMemo(() => stockFinance(products ?? []).invested, [products])

  const money = (value: number) => formatMoney(value, locale, currency)
  const usesPeriod = report !== 'inversion' && (report !== 'inventario' || selected.view === 'moves')
  const periodLabel = usesPeriod
    ? `${formatDate(range.start, locale)} al ${formatDate(range.end, locale)}`
    : `Existencias actuales al ${formatDate(today, locale)}`

  function display(cell: Cell, column: Column): string {
    if (cell === null || cell === '') return ''
    if (typeof cell === 'string') return cell
    if (column.kind === 'money') return money(cell)
    if (column.kind === 'date') return formatDateTime(cell, locale)
    if (column.kind === 'day') return formatDate(cell, locale)
    return String(cell)
  }

  const summary = data.summary.map((item) => ({ label: item.label, value: item.kind === 'number' ? String(item.value) : money(item.value) }))
  const finance = data.executive?.summary ?? data.finance
  const extra = [
    ...(data.executive && session.can('reportExpenses') ? [{ label: 'Gastos', value: money(data.executive.summary.expenses) }] : []),
    ...(data.executive && seeMargins ? [{ label: 'Nóminas', value: money(data.executive.summary.payroll) }, { label: 'Ganancia neta', value: money(data.executive.summary.net) }] : []),
    ...(finance ? taxCurrencyRows(finance, settings, report === 'ganancias' || seeMargins).map(({ label, value }) => ({ label, value })) : []),
  ]
  const activeFilters = [
    ...(query.trim() ? [`Búsqueda: ${query.trim()}`] : []),
    ...data.filters.flatMap((filter) => {
      const value = selected[filter.key]
      const option = filter.options.find(([id]) => id === value)
      return option ? [`${filter.label}: ${option[1]}`] : []
    }),
  ]
  const filename = `ferrepos-${report}-${usesPeriod ? `${toDateInput(range.start)}_${toDateInput(range.end)}` : toDateInput(today)}`

  function runExport(action: () => void, message: string) {
    setError('')
    setNotice('')
    try {
      action()
      setNotice(message)
    } catch (err) {
      setError(err instanceof Error ? `No se pudo exportar: ${err.message}` : 'No se pudo exportar el reporte.')
    }
  }

  async function exportExcel() {
    if (!settings) return
    setError('')
    setNotice('')
    try {
      await downloadExcel([{
        name: TITLES[report],
        title: `Reporte de ${TITLES[report].toLowerCase()}`,
        subtitle: periodLabel,
        notes: [...(activeFilters.length ? [`Filtros · ${activeFilters.join('  |  ')}`] : []), ...(extra.length ? [extra.map((item) => `${item.label}: ${item.value}`).join('  |  ')] : [])],
        summary: data.summary.map((item) => ({ label: item.label, value: item.value, kind: item.kind ?? 'money' })),
        columns: data.columns.map((column) => ({ label: column.label, kind: column.label === folioColumn(settings) ? 'code' : column.kind ?? 'text' })),
        rows: data.rows,
        totals: data.totals,
      }], settings, `${filename}.xlsx`)
      setNotice('Archivo de Excel descargado.')
    } catch (err) {
      setError(err instanceof Error ? `No se pudo exportar: ${err.message}` : 'No se pudo exportar el reporte.')
    }
  }

  function exportPdf() {
    if (!settings) return
    runExport(() => {
      downloadDocumentPdf({
        title: `Reporte de ${TITLES[report].toLowerCase()}`,
        subtitle: periodLabel,
        filters: activeFilters,
        summary: [...summary, ...extra],
        columns: data.columns.map((column) => ({ label: column.label, weight: column.weight, align: column.kind === 'money' || column.kind === 'number' ? 'right' : 'left' })),
        rows: data.rows.map((row) => row.map((cell, index) => display(cell, data.columns[index]))),
        totals: data.totals?.map((cell, index) => display(cell, data.columns[index])),
      }, settings, `${filename}.pdf`)
    }, 'Reporte PDF descargado.')
  }

  if (!kind || !KINDS.includes(kind as ReportKind)) return <Navigate to={allowed[0] ? `/reportes/${allowed[0]}` : '/'} replace />
  if (!allowed.includes(report)) {
    return (
      <div className="glass rounded-3xl p-6">
        <h2 className="text-xl font-semibold">{TITLES[report]}</h2>
        <p className="mt-2 text-sm text-slate-400">Tu usuario no tiene permiso para ver este reporte.</p>
        {allowed[0] ? <Link to={`/reportes/${allowed[0]}`} className="mt-4 inline-block rounded-2xl bg-white/10 px-4 py-2 text-sm">Ir al reporte de {TITLES[allowed[0]].toLowerCase()}</Link> : null}
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Reportes</p>
          <h2 className="mt-1 text-3xl font-semibold">{TITLES[report]}</h2>
          <p className="mt-1 text-sm text-slate-400">{periodLabel}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {session.can('reportPay') ? (
            <button type="button" onClick={() => setDialog(<CreditPayDialog onClose={closeDialog} onDone={setNotice} />)} className="rounded-2xl bg-white/10 px-4 py-2 text-sm">Registrar abono</button>
          ) : null}
          {report === 'gastos' && session.can('reportCreate') ? (
            <button type="button" onClick={() => setExpenseOpen(true)} className="rounded-2xl bg-orange-500 px-4 py-2 text-sm font-semibold text-white">+ Registrar Gasto</button>
          ) : null}
          {session.can('reportExport') ? <>
          <button type="button" onClick={exportPdf} disabled={!settings} className="inline-flex items-center gap-2 rounded-2xl bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">
            <FileDown className="h-4 w-4" /> PDF
          </button>
          <button type="button" onClick={() => void exportExcel()} disabled={!settings} className="inline-flex items-center gap-2 rounded-2xl bg-white/10 px-4 py-2 text-sm disabled:opacity-50">
            <FileSpreadsheet className="h-4 w-4" /> Excel
          </button>
          </> : null}
        </div>
      </div>

      <nav className="flex flex-wrap gap-2" aria-label="Tipos de reporte">
        {allowed.map((item) => (
          <Link key={item} to={`/reportes/${item}`} aria-current={item === report ? 'page' : undefined} className={`rounded-full px-3 py-2 text-sm ${item === report ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}>
            {TITLES[item]}
          </Link>
        ))}
      </nav>

      {session.admin || session.can('cash') ? <CashRegistersOverview settings={settings} /> : null}

      {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
      {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}

      <section className="glass space-y-3 rounded-3xl p-4" aria-label="Filtros del reporte">
        {usesPeriod ? (
          <div className="flex flex-wrap items-end gap-2">
            {PRESETS.map((item) => (
              <button key={item.id} type="button" aria-pressed={preset === item.id} onClick={() => setPreset(item.id)} className={`rounded-full px-3 py-2 text-sm ${preset === item.id ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}>
                {item.label}
              </button>
            ))}
            {preset === 'custom' ? (
              <>
                <label className="w-40 text-xs text-slate-400">Desde<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="field mt-1" /></label>
                <label className="w-40 text-xs text-slate-400">Hasta<input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="field mt-1" /></label>
              </>
            ) : null}
          </div>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="relative block self-end">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar en el reporte" aria-label="Buscar en el reporte" className="field field-search" />
          </label>
          {data.filters.map((filter) => (
            <label key={filter.key} className="text-xs text-slate-400">
              {filter.label}
              <select
                value={selected[filter.key] ?? ''}
                onChange={(event) => setSelected((current) => (filter.key === 'view' ? { view: event.target.value } : { ...current, [filter.key]: event.target.value }))}
                className="field mt-1"
              >
                <option value="">{filter.key === 'view' ? 'Existencias actuales' : 'Todos'}</option>
                {filter.options.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
          ))}
        </div>
        {activeFilters.length ? (
          <button type="button" onClick={() => { setQuery(''); setSelected({}) }} className="text-xs text-cyan-200 underline">Limpiar filtros</button>
        ) : null}
      </section>

      {data.executive ? (
        <ExecutiveSummary
          {...data.executive}
          invested={invested}
          money={money}
          show={{ sales: true, margins: seeMargins, investment: canSeeProfits, purchases: session.can('reportPurchases'), expenses: session.can('reportExpenses') }}
        />
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
          {summary.map((item, index) => (
            <ExecutiveCard key={item.label} icon={[Wallet, Hash, TrendingUp, Activity][index % 4]} tone={data.summary[index].value < 0 ? 'rose' : (['cyan', 'sky', 'violet', 'amber'] as ExecTone[])[index % 4]} label={item.label} value={item.value} />
          ))}
        </div>
      )}
      {finance ? <TaxCurrencyStrip summary={finance} settings={settings} showNet={report === 'ganancias' || seeMargins} /> : null}
      {report === 'ganancias' && (query.trim() || selected.employee) ? <p className="text-xs text-slate-400">Los gastos generales y las nóminas no se incluyen al filtrar por empleado o búsqueda.</p> : null}

      <section className="glass rounded-3xl p-4">
        <h3 className="mb-2 text-sm font-semibold">{data.chartLabel}</h3>
        <div className="h-60 min-w-0">
          {data.chart.length === 0 ? (
            <p className="grid h-full place-items-center text-sm text-slate-400">No hay datos para graficar con estos filtros.</p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.chart}>
                <CartesianGrid stroke="rgba(127,127,127,0.18)" vertical={false} />
                <XAxis dataKey="date" stroke="#94a3b8" fontSize={12} />
                <YAxis stroke="#94a3b8" fontSize={12} />
                <Tooltip
                  formatter={(value) => [data.chartMoney ? money(Number(value)) : String(value), data.chartLabel]}
                  contentStyle={{ background: '#10151c', border: '1px solid #334155', borderRadius: 12, color: '#f8fafc' }}
                  itemStyle={{ color: '#f8fafc' }}
                  cursor={{ fill: 'rgba(127,127,127,0.12)' }}
                />
                <Bar dataKey="total" fill="#22d3ee" radius={[8, 8, 0, 0]} maxBarSize={56} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      <section className="glass overflow-x-auto rounded-3xl">
        {sales === undefined ? <p className="p-5 text-sm text-slate-400">Cargando reporte…</p> : data.rows.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="font-medium">No hay registros con estos filtros</p>
            <p className="mt-1 text-sm text-slate-400">{report === 'gastos' ? 'Cambia el periodo o registra un gasto nuevo.' : 'Cambia el periodo o limpia los filtros.'}</p>
          </div>
        ) : (
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-slate-400">
              <tr>{data.columns.map((column) => <th key={column.label} className={`px-3 py-3 ${column.kind === 'money' || column.kind === 'number' ? 'text-right' : ''}`}>{column.label}</th>)}{expenseActions ? <th className="px-3 py-3">Acciones</th> : null}</tr>
            </thead>
            <tbody>
              {paged.page.map((row, index) => (
                <tr key={index} className="border-t border-white/5">
                  {row.map((cell, cellIndex) => {
                    const column = data.columns[cellIndex]
                    const numeric = column.kind === 'money' || column.kind === 'number'
                    return <td key={cellIndex} className={`px-3 py-3 ${numeric ? 'whitespace-nowrap text-right' : ''} ${numeric && typeof cell === 'number' && cell < 0 ? 'status-text-out' : ''}`}>{display(cell, column) || '—'}</td>
                  })}
                  {expenseActions ? (() => {
                    const expense = data.expenses?.[index]
                    return (
                      <td className="px-3 py-3">
                        {expense && !expense.purchaseId && !expense.supplierPaymentId ? (
                          <div className="flex gap-1">
                            {session.can('reportEdit') ? <button type="button" onClick={() => setDialog(<ExpenseEditDialog expense={expense} onClose={closeDialog} onDone={setNotice} />)} className="rounded-lg bg-white/10 px-2 py-1 text-xs">Editar</button> : null}
                            {session.can('reportDelete') ? <button type="button" onClick={() => setDialog(<ConfirmDelete title="Eliminar gasto" message={`Se eliminará el gasto "${expense.concept}".`} onClose={closeDialog} onConfirm={async () => { await deleteExpense(expense.id!); setNotice('Gasto eliminado.') }} />)} className="rounded-lg bg-white/10 px-2 py-1 text-xs status-text-out">Eliminar</button> : null}
                          </div>
                        ) : null}
                      </td>
                    )
                  })() : null}
                </tr>
              ))}
            </tbody>
            {data.totals ? (
              <tfoot>
                <tr className="border-t border-white/10 font-semibold">
                  {data.totals.map((cell, index) => {
                    const column = data.columns[index]
                    return <td key={index} className={`px-3 py-3 ${column.kind === 'money' || column.kind === 'number' ? 'whitespace-nowrap text-right' : ''}`}>{display(cell, column)}</td>
                  })}
                </tr>
              </tfoot>
            ) : null}
          </table>
        )}
      </section>
      {paged.more}

      {dialog}
      {expenseOpen ? <ExpenseDialog locale={locale} currency={currency} onClose={() => setExpenseOpen(false)} onSaved={setNotice} /> : null}
    </div>
  )
}

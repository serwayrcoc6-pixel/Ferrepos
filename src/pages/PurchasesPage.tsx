import { folioColumn } from '../lib/folio'
import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState, type ReactNode } from 'react'
import { ReceiptAskDialog } from '../components/ReceiptAskDialog'
import { LinesAskTicket } from '../components/ReceiptTickets'
import { linesTicketText, purchaseReceiptDocument, supplierPaymentDocument } from '../lib/receiptDocs'
import { OperationReceipt } from '../components/OperationReceipt'
import { printMode, pulseCashDrawer } from '../lib/printRules'
import { CodCollectDialog, ConfirmDelete } from '../components/RecordDialogs'
import { Switch } from '../components/Switch'
import { deletePurchase } from '../db/records'
import { codLabel, purchaseCodAmount } from '../lib/sales'
import { PendingBadge } from '../components/PendingBadge'
import { productLabel } from '../lib/sizes'
import { useShowMore } from '../components/ShowMore'
import { ExcelButton } from '../components/ExcelButton'
import { downloadExcel } from '../lib/excel'
import { PdfActions } from '../components/PdfActions'
import { SplitPayments, type SplitDraft } from '../components/SplitPayments'
import { purchaseMethodLabel, purchasePaymentLines } from '../lib/purchasePayments'
import { useSession } from '../context/SessionContext'
import { purchaseDocument } from '../lib/premiumPdf'
import { db, getOpenShift, getSettings } from '../db/database'
import { paySupplier, registerPurchase, saveSupplier, saveTicketWidth } from '../db/operations'
import { playPosSound } from '../lib/soundEffects'
import { formatDateTime, stampForDate, toDateInput } from '../lib/dates'
import { formatMoney, parseMoney, roundMoney } from '../lib/money'
import {
  downloadSupplierPaymentPdf,
  printPurchase,
  printSupplierPayment,
} from '../lib/receipts'
import { PURCHASE_PAY_LABELS, SUPPLIER_PAY_LABELS, type AppSettings, type PurchasePayMethod, type Purchase, type PurchasePayment, type PurchaseRequester, type Supplier, type SupplierPayment, type SupplierPayMethod } from '../types'

interface DraftLine {
  productId: string
  qty: string
  unitCost: string
}

const EMPTY_SUPPLIER = { name: '', phone: '', address: '', email: '', freightCost: '' }

export function PurchasesPage() {
  const session = useSession()
  const users = useLiveQuery(() => db.users.toArray(), [], [])
  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), [], [])
  const settings = useLiveQuery(() => getSettings())
  const suppliers = useLiveQuery(() => db.suppliers.orderBy('name').toArray(), [], [])
  const products = useLiveQuery(() => db.products.orderBy('name').toArray(), [], [])
  const warehouses = useLiveQuery(() => db.warehouses.orderBy('name').toArray(), [], [])
  const purchases = useLiveQuery(() => db.purchases.orderBy('createdAt').reverse().toArray(), [], [])
  const payments = useLiveQuery(() => db.supplierPayments.orderBy('createdAt').reverse().toArray(), [], [])
  const [tab, setTab] = useState<'compra' | 'abonos'>('compra')
  const [supplierForm, setSupplierForm] = useState(EMPTY_SUPPLIER)
  const [editingSupplier, setEditingSupplier] = useState<number | undefined>()
  const [purchaseDate, setPurchaseDate] = useState(() => toDateInput(Date.now()))
  const [requesterType, setRequesterType] = useState<PurchaseRequester>('employee')
  const [requesterName, setRequesterName] = useState(() => session.user?.name ?? '')
  const [freight, setFreight] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [warehouseName, setWarehouseName] = useState('Principal')
  const [paymentStatus, setPaymentStatus] = useState<PurchasePayment>('paid')
  const [purchaseMethod, setPurchaseMethod] = useState<PurchasePayMethod>('transfer')
  const [mixed, setMixed] = useState(false)
  const [splits, setSplits] = useState<SplitDraft[]>([])
  const [initial, setInitial] = useState('')
  const [lines, setLines] = useState<DraftLine[]>([{ productId: '', qty: '1', unitCost: '' }])
  const [payAmount, setPayAmount] = useState('')
  const [paySupplierId, setPaySupplierId] = useState('')
  const shift = useLiveQuery(() => getOpenShift(session.user?.id), [session.user?.id])
  const [payMethod, setPayMethod] = useState<SupplierPayMethod>('cash')
  const [payDate, setPayDate] = useState(() => toDateInput(Date.now()))
  const [payNote, setPayNote] = useState('')
  const [paidBy, setPaidBy] = useState(() => session.user?.name ?? '')
  const supplierPage = useShowMore(suppliers ?? [], 8)
  const paymentPage = useShowMore(payments ?? [], 8)
  const purchasePage = useShowMore(purchases ?? [], 8)
  const multiWarehouse = settings?.modules?.multiWarehouse !== false
  const [lastPurchase, setLastPurchase] = useState<Purchase | null>(null)
  const [lastPayment, setLastPayment] = useState<SupplierPayment | null>(null)
  const [receipt, setReceipt] = useState<{ title: string; lines: string[]; cash: boolean; auto: boolean } | null>(null)
  const [receiptAsk, setReceiptAsk] = useState<
    | { kind: 'purchase'; title: string; lines: string[]; cash: boolean; purchase: Purchase }
    | { kind: 'payment'; title: string; lines: string[]; cash: boolean; payment: SupplierPayment }
    | null
  >(null)
  const [error, setError] = useState('')
  const [purchaseError, setPurchaseError] = useState('')
  const [notice, setNotice] = useState('')
  const [cod, setCod] = useState(false)
  const [codAmount, setCodAmount] = useState<string | null>(null)
  const [dialog, setDialog] = useState<ReactNode>(null)
  const closeDialog = () => setDialog(null)
  const codOn = Boolean(settings?.modules.cod)

  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'
  const pending = useMemo(() => roundMoney((suppliers ?? []).reduce((sum, item) => sum + item.balance, 0)), [suppliers])

  const subtotal = roundMoney(lines.reduce((sum, line) => sum + (line.productId ? (Number.parseFloat(line.qty) || 0) * parseMoney(line.unitCost) : 0), 0))
  const freightValue = roundMoney(parseMoney(freight))
  const total = roundMoney(subtotal + freightValue)
  const money = (value: number) => formatMoney(value, locale, currency)
  const codSuggested = roundMoney(lines.reduce((sum, line) => sum + ((products ?? []).find((item) => String(item.id) === line.productId)?.salePrice ?? 0) * (Number.parseFloat(line.qty) || 0), 0))
  const codValue = codAmount === null ? codSuggested : roundMoney(parseMoney(codAmount))
  const onCredit = paymentStatus === 'credit'
  const initialValue = onCredit ? roundMoney(parseMoney(initial)) : 0
  const dueNow = onCredit ? initialValue : total
  const splitParts = splits.map((part) => ({ method: part.method, amount: roundMoney(parseMoney(part.amount)) }))
  const cashNow = dueNow <= 0 ? 0 : mixed ? splitParts.find((part) => part.method === 'cash')?.amount ?? 0 : purchaseMethod === 'cash' ? dueNow : 0
  const usesCash = mixed ? splits.some((part) => part.method === 'cash') : purchaseMethod === 'cash'

  function toggleMixed(next: boolean) {
    setMixed(next)
    if (next && splits.length < 2) {
      const other = (Object.keys(PURCHASE_PAY_LABELS) as PurchasePayMethod[]).find((method) => method !== purchaseMethod)!
      setSplits([{ method: purchaseMethod, amount: '' }, { method: other, amount: '' }])
    }
  }

  function chooseSupplier(id: string, cost?: number) {
    setSupplierId(id)
    const supplier = (suppliers ?? []).find((item) => String(item.id) === id)
    const value = cost ?? supplier?.freightCost ?? 0
    setFreight(value ? String(value) : '')
  }

  function editSupplier(supplier: Supplier) {
    setEditingSupplier(supplier.id)
    setSupplierForm({
      name: supplier.name,
      phone: supplier.phone ?? '',
      address: supplier.address ?? '',
      email: supplier.email ?? '',
      freightCost: supplier.freightCost ? String(supplier.freightCost) : '',
    })
    setError('')
    setNotice('')
  }

  function resetSupplier() {
    setEditingSupplier(undefined)
    setSupplierForm(EMPTY_SUPPLIER)
  }

  const supplierField = (key: keyof typeof EMPTY_SUPPLIER) => ({
    value: supplierForm[key],
    onChange: (event: { target: { value: string } }) => setSupplierForm((current) => ({ ...current, [key]: event.target.value })),
    className: 'field mt-1',
  })

  async function handleSupplier() {
    setError('')
    setNotice('')
    try {
      const freightCost = parseMoney(supplierForm.freightCost)
      const id = await saveSupplier({ id: editingSupplier, ...supplierForm, freightCost })
      if (!editingSupplier || supplierId === String(id)) chooseSupplier(String(id), freightCost)
      resetSupplier()
      setNotice('Proveedor guardado.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el proveedor.')
    }
  }

  function offerReceipt(title: string, lines: string[], cash: boolean, source: { kind: 'purchase'; purchase: Purchase } | { kind: 'payment'; payment: SupplierPayment }) {
    if (!settings) return
    const mode = printMode(settings, 'purchase')
    if (mode === 'off') {
      if (cash) void pulseCashDrawer(settings as AppSettings)
      return
    }
    if (mode === 'ask') setReceiptAsk({ title, lines, cash, ...source })
    else setReceipt({ title, lines, cash, auto: true })
  }

  async function handlePurchase() {
    setError('')
    setPurchaseError('')
    setNotice('')
    try {
      const purchase = await registerPurchase({
        supplierId: Number(supplierId),
        paymentStatus,
        paymentMethod: purchaseMethod,
        payments: mixed && dueNow > 0 ? splitParts : undefined,
        initialPayment: onCredit ? initialValue : undefined,
        warehouseName: multiWarehouse ? warehouseName : undefined,
        createdAt: stampForDate(purchaseDate),
        freight: freightValue,
        requesterType,
        requesterName,
        cod: codOn && requesterType === 'customer' && cod,
        codAmount: codOn && requesterType === 'customer' && cod ? codValue : undefined,
        items: lines.map((line) => ({
          productId: Number(line.productId),
          qty: Number.parseFloat(line.qty) || 0,
          unitCost: parseMoney(line.unitCost),
        })),
      })
      playPosSound('purchase')
      setLines([{ productId: '', qty: '1', unitCost: '' }])
      setLastPurchase(purchase)
      offerReceipt('Comprobante de compra', [
        `Proveedor: ${purchase.supplierName}`,
        `Total: ${money(purchase.total)}`,
        purchase.paymentStatus === 'paid' ? 'Pagado' : `Saldo pendiente: ${money(purchase.balance)}`,
      ], Boolean(purchase.shiftId), { kind: 'purchase', purchase })
      setMixed(false)
      setSplits([])
      setInitial('')
      setCod(false)
      setCodAmount(null)
      setNotice(`Compra registrada por ${money(purchase.total)}. El stock${multiWarehouse ? ` de ${warehouseName}` : ''} ya se actualizó.${purchase.initialPayment ? ` Abono inicial ${money(purchase.initialPayment)}; saldo pendiente ${money(purchase.balance)}.` : ''}${purchase.shiftId ? ` Se descontaron ${money(cashNow)} de la caja abierta.` : ''}${purchase.cod ? ' El pedido del cliente quedó pendiente de cobro al entregar.' : ''}`)
    } catch (err) {
      setPurchaseError(err instanceof Error ? err.message : 'No se pudo registrar la compra.')
    }
  }

  async function handlePay() {
    setError('')
    setNotice('')
    try {
      if (!payDate) throw new Error('Indica la fecha del abono.')
      if (!paidBy) throw new Error('Elige el empleado que pagó.')
      const payment = await paySupplier(Number(paySupplierId), parseMoney(payAmount), { paymentMethod: payMethod, createdAt: stampForDate(payDate), note: payNote, paidBy })
      setPayAmount('')
      setPayNote('')
      if (payment.balanceAfter <= 0) setPaySupplierId('')
      setLastPayment(payment)
      setNotice(payment.shiftId ? `Abono registrado. Se descontaron ${formatMoney(payment.amount, locale, currency)} de la caja abierta.` : 'Abono registrado.')
      offerReceipt('Comprobante de abono', [
        `Proveedor: ${payment.supplierName}`,
        `Abono: ${money(payment.amount)}`,
        `Saldo restante: ${money(payment.balanceAfter)}`,
      ], Boolean(payment.shiftId), { kind: 'payment', payment })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el abono.')
    }
  }

  async function exportExcel() {
    if (!settings) return
    const list = purchases ?? []
    const code = (id?: number) => `CP-${String(id ?? 0).padStart(6, '0')}`
    const sum = (pick: (item: Purchase) => number) => roundMoney(list.reduce((total, item) => total + pick(item), 0))
    await downloadExcel([
      {
        name: 'Compras',
        title: 'Compras',
        subtitle: `${list.length} compras`,
        columns: [
          { label: folioColumn(settings), kind: 'code' }, { label: 'Fecha', kind: 'date' }, { label: 'Proveedor' }, { label: 'Tipo de solicitud' }, { label: 'Solicitante' },
          { label: 'Estado' }, { label: 'Método de pago' }, { label: 'Subtotal', kind: 'money' }, { label: 'Flete', kind: 'money' }, { label: 'Total', kind: 'money' }, { label: 'Abono inicial', kind: 'money' }, { label: 'Pendiente', kind: 'money' },
        ],
        rows: list.map((item) => [
          code(item.id), item.createdAt, item.supplierName, item.requesterType === 'customer' ? 'Encargo de cliente' : 'Compra de empleado', item.requesterName ?? item.createdBy ?? '',
          item.paymentStatus === 'paid' ? 'Pagado' : 'Deuda / Crédito', purchaseMethodLabel(item),
          item.subtotal ?? item.total - (item.freight ?? 0), item.freight ?? 0, item.total, item.initialPayment ?? 0, item.balance,
        ]),
        totals: ['Total', null, null, null, null, null, null, sum((item) => item.subtotal ?? item.total - (item.freight ?? 0)), sum((item) => item.freight ?? 0), sum((item) => item.total), sum((item) => item.initialPayment ?? 0), sum((item) => item.balance)],
      },
      {
        name: 'Detalle',
        title: 'Detalle de compras',
        columns: [{ label: folioColumn(settings), kind: 'code' }, { label: 'Fecha', kind: 'date' }, { label: 'Proveedor' }, { label: 'Código', kind: 'code' }, { label: 'Producto' }, { label: 'Cantidad', kind: 'number' }, { label: 'Costo unitario', kind: 'money' }, { label: 'Importe', kind: 'money' }],
        rows: list.flatMap((item) => item.items.map((line) => [code(item.id), item.createdAt, item.supplierName, line.barcode, line.name, line.qty, line.unitCost, roundMoney(line.qty * line.unitCost)])),
      },
      {
        name: 'Proveedores',
        title: 'Proveedores',
        columns: [{ label: 'Proveedor' }, { label: 'Teléfono', kind: 'code' }, { label: 'Correo' }, { label: 'Dirección' }, { label: 'Flete habitual', kind: 'money' }, { label: 'Saldo pendiente', kind: 'money' }],
        rows: (suppliers ?? []).map((item) => [item.name, item.phone ?? '', item.email ?? '', item.address ?? '', item.freightCost ?? 0, item.balance]),
      },
    ], settings, `ferrepos-compras-${toDateInput(Date.now())}.xlsx`)
  }

  function receiptButtons(purchase: Purchase) {
    if (!settings) return null
    return (
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="rounded-xl bg-white/10 px-3 py-2 text-xs" onClick={() => printPurchase(purchase, settings)}>Imprimir</button>
        {session.can('purchaseExport') ? <PdfActions compact build={() => purchaseDocument(purchase, settings, (suppliers ?? []).find((item) => item.id === purchase.supplierId))} settings={settings} /> : null}
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Compras</p>
          <h2 className="mt-1 text-3xl font-semibold">Compras y proveedores</h2>
          <p className="mt-1 text-sm text-slate-400">Registra entradas, abona deudas e imprime el comprobante de cada movimiento.</p>
        </div>
        {session.can('purchaseExport') ? <ExcelButton onExport={exportExcel} disabled={!settings} /> : null}
      </div>

      <div className="flex rounded-full bg-white/5 p-1 text-sm w-fit">
        <button type="button" onClick={() => setTab('compra')} className={`rounded-full px-4 py-2 ${tab === 'compra' ? 'bg-cyan-400 text-slate-950' : ''}`}>Compra</button>
        {session.can('supplierPayments') ? <button type="button" onClick={() => setTab('abonos')} className={`rounded-full px-4 py-2 ${tab === 'abonos' ? 'bg-orange-500 text-white' : ''}`}>Abonar deudas</button> : null}
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <article className="glass rounded-3xl p-4">
          <p className="text-xs uppercase tracking-wide text-slate-400">Saldo por pagar</p>
          <p className="mt-2 text-2xl font-semibold text-orange-200">{formatMoney(pending, locale, currency)}</p>
        </article>
        <article className="glass rounded-3xl p-4">
          <p className="text-xs uppercase tracking-wide text-slate-400">Proveedores</p>
          <p className="mt-2 text-2xl font-semibold">{suppliers?.length ?? 0}</p>
        </article>
        <article className="glass rounded-3xl p-4">
          <p className="text-xs uppercase tracking-wide text-slate-400">Compras registradas</p>
          <p className="mt-2 text-2xl font-semibold">{purchases?.length ?? 0}</p>
        </article>
      </div>

      {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
      {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}

      {tab === 'compra' ? (
        <div className={`grid gap-4 ${session.can('purchaseCreate') ? 'xl:grid-cols-2' : ''}`}>
          <section className="glass rounded-3xl p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">{!session.can('suppliers') ? 'Proveedores' : editingSupplier ? 'Editar proveedor' : 'Nuevo proveedor'}</h3>
              {editingSupplier ? <button type="button" onClick={resetSupplier} className="rounded-full bg-white/10 px-3 py-1 text-xs">Cancelar</button> : null}
            </div>
            {session.can('suppliers') ? <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-400">Nombre del proveedor<input {...supplierField('name')} placeholder="Nombre" /></label>
              <label className="text-xs text-slate-400">Teléfono<input {...supplierField('phone')} inputMode="tel" placeholder="Teléfono" /></label>
              <label className="text-xs text-slate-400 sm:col-span-2">Dirección<input {...supplierField('address')} placeholder="Dirección del proveedor" /></label>
              <label className="text-xs text-slate-400">Correo electrónico<input type="email" {...supplierField('email')} placeholder="ventas@proveedor.com" /></label>
              <label className="text-xs text-slate-400">Costo de fletes<input {...supplierField('freightCost')} inputMode="decimal" placeholder="0.00" /></label>
              <button type="button" onClick={() => void handleSupplier()} className="rounded-2xl bg-white/10 py-3 text-sm sm:col-span-2">Guardar proveedor</button>
            </div> : null}
            <ul className="mt-4 space-y-2">
              {supplierPage.page.map((supplier) => (
                <li key={supplier.id} className="flex items-start justify-between gap-3 rounded-2xl bg-white/5 px-3 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium">{supplier.name}</p>
                    <p className="break-words text-xs text-slate-400">{[supplier.phone, supplier.email, supplier.address].filter(Boolean).join(' · ') || 'Sin datos de contacto'}</p>
                    <p className="text-xs text-slate-400">Flete: {formatMoney(supplier.freightCost ?? 0, locale, currency)}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className={supplier.balance > 0 ? 'text-orange-200' : 'text-slate-400'}>{formatMoney(supplier.balance, locale, currency)}</span>
                    {session.can('suppliers') ? <button type="button" onClick={() => editSupplier(supplier)} aria-label={`Editar proveedor ${supplier.name}`} className="rounded-lg bg-white/10 px-2 py-1 text-xs">Editar</button> : null}
                  </div>
                </li>
              ))}
            </ul>
            {supplierPage.more}
          </section>

          {session.can('purchaseCreate') ? <section className="glass rounded-3xl p-5">
            <h3 className="text-lg font-semibold">Registrar compra</h3>
            <div className="mt-4 grid gap-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs text-slate-400">Proveedor
                  <select value={supplierId} onChange={(event) => chooseSupplier(event.target.value)} className="field mt-1">
                    <option value="">Elige un proveedor</option>
                    {(suppliers ?? []).map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
                    ))}
                  </select>
                </label>
                {multiWarehouse ? <label className="text-xs text-slate-400">Almacén de entrada
                  <select value={warehouseName} onChange={(event) => setWarehouseName(event.target.value)} className="field mt-1">
                    {(warehouses ?? []).filter((item) => item.active).map((warehouse) => (
                      <option key={warehouse.id} value={warehouse.name}>{warehouse.name}</option>
                    ))}
                  </select>
                </label> : null}
                <label className="text-xs text-slate-400">Fecha de compra / solicitud
                  <input type="date" value={purchaseDate} onChange={(event) => setPurchaseDate(event.target.value)} className="field mt-1" />
                </label>
                <label className="text-xs text-slate-400">¿Quién lo solicitó?
                  <select
                    value={requesterType}
                    onChange={(event) => {
                      const next = event.target.value as PurchaseRequester
                      setRequesterType(next)
                      setRequesterName(next === 'employee' ? session.user?.name ?? '' : '')
                    }}
                    className="field mt-1"
                  >
                    <option value="employee">Empleado</option>
                    <option value="customer">Cliente por encargo</option>
                  </select>
                </label>
                <label className="text-xs text-slate-400 sm:col-span-2">
                  {requesterType === 'customer' ? 'Cliente que hizo el encargo' : 'Empleado solicitante'}
                  {requesterType === 'employee' ? (
                    <select value={requesterName} onChange={(event) => setRequesterName(event.target.value)} className="field mt-1">
                      <option value="">Elige un empleado</option>
                      {(users ?? []).filter((user) => user.active !== false).map((user) => <option key={user.id} value={user.name}>{user.name}</option>)}
                    </select>
                  ) : (
                    <>
                      <input list="purchase-customers" value={requesterName} onChange={(event) => setRequesterName(event.target.value)} className="field mt-1" placeholder="Elige o escribe el nombre del cliente" />
                      <datalist id="purchase-customers">
                        {(customers ?? []).map((customer) => <option key={customer.id} value={customer.name} />)}
                      </datalist>
                    </>
                  )}
                </label>
                {codOn && requesterType === 'customer' ? <div className="sm:col-span-2"><Switch label="Pago contra entrega" help="El pedido del cliente quedará pendiente de cobro al entregar. El pago al proveedor se indica abajo." checked={cod} onChange={setCod} /></div> : null}
              </div>
              {lines.map((line, index) => (
                <div key={index} className="grid gap-2 md:grid-cols-[1.4fr_0.6fr_0.8fr]">
                  <select
                    value={line.productId}
                    onChange={(event) => {
                      const product = (products ?? []).find((item) => String(item.id) === event.target.value)
                      setLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, productId: event.target.value, unitCost: product ? String(product.purchasePrice) : item.unitCost } : item))
                    }}
                    className="field"
                  >
                    <option value="">Producto</option>
                    {(products ?? []).map((product) => (
                      <option key={product.id} value={product.id}>{settings?.modules.sizes !== false ? productLabel(product) : product.name}</option>
                    ))}
                  </select>
                  <input value={line.qty} onChange={(event) => setLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, qty: event.target.value } : item))} className="field" placeholder="Cant." />
                  <input value={line.unitCost} onChange={(event) => setLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, unitCost: event.target.value } : item))} className="field" placeholder="Costo" />
                </div>
              ))}
              <button type="button" onClick={() => setLines((current) => [...current, { productId: '', qty: '1', unitCost: '' }])} className="rounded-2xl bg-white/10 py-2 text-sm">Agregar línea</button>
              <label className="text-xs text-slate-400">Flete
                <input value={freight} onChange={(event) => setFreight(event.target.value)} className="field mt-1" inputMode="decimal" placeholder="0.00" />
              </label>
              <dl className="space-y-1 rounded-2xl bg-white/5 p-3 text-sm">
                <div className="flex justify-between"><dt className="text-slate-400">Subtotal productos</dt><dd>{formatMoney(subtotal, locale, currency)}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-400">Flete</dt><dd>{formatMoney(freightValue, locale, currency)}</dd></div>
                <div className="flex justify-between border-t border-white/10 pt-1 text-base font-semibold"><dt>Total de la compra</dt><dd>{formatMoney(total, locale, currency)}</dd></div>
              </dl>
              <div className="space-y-3 rounded-2xl bg-white/5 p-3">
                <p className="text-xs text-slate-400">{requesterType === 'customer' ? 'Pago del encargo de cliente' : 'Pago de la compra de empleado'}</p>
                <div className="flex rounded-full bg-white/5 p-1 text-sm" role="group" aria-label="Forma de pago de la compra">
                  <button type="button" aria-pressed={paymentStatus === 'paid'} onClick={() => setPaymentStatus('paid')} className={`flex-1 rounded-full px-3 py-2 ${paymentStatus === 'paid' ? 'bg-cyan-400 text-slate-950' : ''}`}>Contado</button>
                  <button type="button" aria-pressed={paymentStatus === 'credit'} onClick={() => setPaymentStatus('credit')} className={`flex-1 rounded-full px-3 py-2 ${paymentStatus === 'credit' ? 'bg-orange-500 text-white' : ''}`}>Crédito</button>
                </div>
                {onCredit ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="text-xs text-slate-400">Abono inicial (opcional)
                      <input value={initial} onChange={(event) => setInitial(event.target.value)} className="field mt-1" inputMode="decimal" placeholder="0.00" />
                    </label>
                    <div className="rounded-2xl bg-orange-500/10 px-3 py-2">
                      <p className="text-xs text-slate-400">Saldo pendiente</p>
                      <p className="text-lg font-semibold tabular-nums text-orange-200">{money(Math.max(0, roundMoney(total - initialValue)))}</p>
                    </div>
                    {initialValue > 0 && initialValue >= total ? <p role="alert" className="text-xs text-orange-300 sm:col-span-2">El abono inicial debe ser menor que el total. Para pagar todo, usa Contado.</p> : null}
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-400">{!onCredit ? 'Método de pago' : initialValue > 0 ? 'Método del abono inicial' : 'Método de pago previsto'}</p>
                  {dueNow > 0 || !onCredit ? (
                    <div className="flex rounded-full bg-white/5 p-0.5 text-xs" role="group" aria-label="Tipo de pago">
                      <button type="button" aria-pressed={!mixed} onClick={() => toggleMixed(false)} className={`rounded-full px-3 py-1.5 ${!mixed ? 'bg-cyan-400 font-semibold text-slate-950' : ''}`}>Un método</button>
                      <button type="button" aria-pressed={mixed} onClick={() => toggleMixed(true)} className={`rounded-full px-3 py-1.5 ${mixed ? 'bg-cyan-400 font-semibold text-slate-950' : ''}`}>Pago mixto</button>
                    </div>
                  ) : null}
                </div>
                {mixed && (dueNow > 0 || !onCredit) ? <SplitPayments parts={splits} onChange={setSplits} target={dueNow} money={money} /> : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Método de pago de la compra">
                    {(Object.entries(PURCHASE_PAY_LABELS) as [PurchasePayMethod, string][]).map(([id, label]) => (
                      <button key={id} type="button" aria-pressed={purchaseMethod === id} onClick={() => setPurchaseMethod(id)} className={`rounded-xl px-2 py-2 text-xs ${purchaseMethod === id ? 'bg-cyan-400 font-semibold text-slate-950' : 'bg-white/10'}`}>{label}</button>
                    ))}
                  </div>
                )}
                {usesCash && (!onCredit || initialValue > 0) ? (
                  <p className={`rounded-xl px-3 py-2 text-xs ${shift?.id ? 'bg-cyan-400/10 text-cyan-200' : 'status-low'}`}>
                    {shift?.id ? `Se descontarán ${money(cashNow)} del efectivo de la caja abierta.` : 'No hay una caja abierta. Abre la caja o elige otro método de pago.'}
                  </p>
                ) : null}
                {onCredit ? <p className="text-xs text-slate-400">El saldo pendiente queda como deuda con el proveedor y se liquida en Abonar deudas.</p> : null}
              </div>
              {codOn && requesterType === 'customer' && cod ? (
                <label className="block rounded-2xl p-3 ring-1 ring-[#f97316]/50 text-xs text-slate-300">Monto a cobrar al cliente
                  <input value={codAmount ?? (codSuggested ? codSuggested.toFixed(2) : '')} onChange={(event) => setCodAmount(event.target.value)} className="field mt-1" inputMode="decimal" placeholder="0.00" />
                  <span className="mt-1 block text-slate-400">Se calcula con el precio de venta de los productos. Cámbialo si acordaste otro monto.</span>
                </label>
              ) : null}
              {purchaseError ? <p role="alert" className="text-sm text-orange-300">{purchaseError}</p> : null}
              <button type="button" onClick={() => void handlePurchase()} className="neon-ember rounded-2xl bg-orange-500 py-3 text-sm font-semibold text-white">Guardar compra</button>
              {lastPurchase ? receiptButtons(lastPurchase) : null}
            </div>
          </section> : null}
        </div>
      ) : (
        <section className="glass rounded-3xl p-5">
          <h3 className="text-lg font-semibold">Abonar a deudas de proveedores</h3>
          <p className="mt-1 text-sm text-slate-400">El abono se aplica a las compras a crédito más antiguas y deja un comprobante.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs text-slate-400">Proveedor
              <select value={paySupplierId} onChange={(event) => setPaySupplierId(event.target.value)} className="field mt-1">
                <option value="">Proveedor con deuda</option>
                {(suppliers ?? []).filter((item) => item.balance > 0).map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>{supplier.name} · {formatMoney(supplier.balance, locale, currency)}</option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-400">Monto
              <input value={payAmount} onChange={(event) => setPayAmount(event.target.value)} className="field mt-1" inputMode="decimal" placeholder="0.00" />
            </label>
            <label className="text-xs text-slate-400">Fecha del pago
              <input type="date" value={payDate} onChange={(event) => setPayDate(event.target.value)} className="field mt-1" />
            </label>
            <label className="text-xs text-slate-400">Empleado que pagó
              <select value={paidBy} onChange={(event) => setPaidBy(event.target.value)} className="field mt-1">
                <option value="">Elige un empleado</option>
                {(users ?? []).filter((user) => user.active !== false).map((user) => <option key={user.id} value={user.name}>{user.name}</option>)}
              </select>
            </label>
            <div className="sm:col-span-2 lg:col-span-4">
              <p className="mb-1 text-xs text-slate-400">Método de pago</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Método de pago">
                {(Object.entries(SUPPLIER_PAY_LABELS) as [SupplierPayMethod, string][]).map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={payMethod === id} onClick={() => setPayMethod(id)} className={`rounded-xl px-3 py-2.5 text-sm ${payMethod === id ? 'bg-cyan-400 font-semibold text-slate-950' : 'bg-white/10'}`}>{label}</button>
                ))}
              </div>
              {payMethod === 'cash' ? (
                <p className={`mt-2 rounded-xl px-3 py-2 text-xs ${shift?.id ? 'bg-cyan-400/10 text-cyan-200' : 'status-low'}`}>
                  {shift?.id ? 'El monto se descontará automáticamente del efectivo de la caja abierta.' : 'No hay una caja abierta. Abre la caja o elige otro método de pago.'}
                </p>
              ) : null}
            </div>
            <label className="text-xs text-slate-400 sm:col-span-2 lg:col-span-3">Nota / comentario
              <input value={payNote} onChange={(event) => setPayNote(event.target.value)} className="field mt-1" placeholder="Ej. Referencia de transferencia o número de recibo" />
            </label>
            <button type="button" onClick={() => void handlePay()} className="self-end rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 sm:col-span-2 lg:col-span-1">Registrar abono</button>
          </div>
          {lastPayment && settings ? (
            <div className="mt-4 rounded-2xl bg-white/5 p-4 text-sm">
              <p>Último abono a {lastPayment.supplierName}: {formatMoney(lastPayment.amount, locale, currency)}</p>
              <p className="text-slate-400">Saldo restante {formatMoney(lastPayment.balanceAfter, locale, currency)}</p>
              <div className="mt-2 flex gap-2">
                <button type="button" className="rounded-xl bg-white/10 px-3 py-1 text-xs" onClick={() => printSupplierPayment(lastPayment, settings)}>Imprimir</button>
                {session.can('purchaseExport') ? <button type="button" className="rounded-xl bg-white/10 px-3 py-1 text-xs" onClick={() => downloadSupplierPaymentPdf(lastPayment, settings)}>PDF</button> : null}
              </div>
            </div>
          ) : null}
          <h4 className="mt-6 text-sm font-semibold">Historial de abonos</h4>
          {(payments ?? []).length === 0 ? <p className="mt-2 text-sm text-slate-400">Todavía no hay abonos a proveedores.</p> : (
            <ul className="mt-3 space-y-2">
              {paymentPage.page.map((payment) => (
                <li key={payment.id} className="rounded-2xl bg-white/5 px-3 py-3 text-sm">
                  <div className="flex justify-between gap-2">
                    <p>{payment.supplierName}</p>
                    <p>{formatMoney(payment.amount, locale, currency)}</p>
                  </div>
                  <p className="text-xs text-slate-400">{formatDateTime(payment.createdAt, locale)} · saldo {formatMoney(payment.balanceAfter, locale, currency)}</p>
                  {payment.paymentMethod || payment.paidBy ? <p className="text-xs text-slate-400">{[payment.paymentMethod ? SUPPLIER_PAY_LABELS[payment.paymentMethod] : '', payment.paidBy ? `Pagó ${payment.paidBy}` : '', payment.note ?? ''].filter(Boolean).join(' · ')}</p> : null}
                  {settings ? (
                    <div className="mt-2 flex gap-2">
                      <button type="button" className="rounded-xl bg-white/10 px-3 py-1 text-xs" onClick={() => printSupplierPayment(payment, settings)}>Imprimir</button>
                      {session.can('purchaseExport') ? <button type="button" className="rounded-xl bg-white/10 px-3 py-1 text-xs" onClick={() => downloadSupplierPaymentPdf(payment, settings)}>PDF</button> : null}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {paymentPage.more}
        </section>
      )}


      <section className="glass rounded-3xl p-5">
        <h3 className="mb-4 text-lg font-semibold">Historial de compras</h3>
        {(purchases ?? []).length === 0 ? (
          <p className="text-sm text-slate-400">Aún no hay compras. Registra la primera para sumar stock.</p>
        ) : (
          <ul className="space-y-2">
            {purchasePage.page.map((purchase) => (
              <li key={purchase.id} className="rounded-2xl bg-white/5 px-3 py-3 text-sm">
                <div className="flex flex-wrap justify-between gap-2">
                  <p className="font-medium">{purchase.supplierName}</p>
                  <p>{formatMoney(purchase.total, locale, currency)}</p>
                </div>
                <p className="text-xs text-slate-400">
                  {formatDateTime(purchase.createdAt, locale)} · {purchase.paymentStatus === 'paid' ? 'Pagado' : 'Deuda / Crédito'}
                  {purchase.paymentMethod ? ` · ${purchaseMethodLabel(purchase)}` : ''}
                  {purchase.balance > 0 ? ` · pendiente ${formatMoney(purchase.balance, locale, currency)}` : ''}
                </p>
                {purchasePaymentLines(purchase, money).map((line) => <p key={line} className="text-xs text-cyan-200">{line}</p>)}
                {purchase.requesterName || purchase.freight ? (
                  <p className="text-xs text-slate-400">
                    {purchase.requesterName ? `${purchase.requesterType === 'customer' ? 'Encargo de cliente' : 'Solicitó'}: ${purchase.requesterName}` : ''}
                    {purchase.freight ? `${purchase.requesterName ? ' · ' : ''}incluye flete ${formatMoney(purchase.freight, locale, currency)}` : ''}
                  </p>
                ) : null}
                {purchase.cod?.status === 'pending' ? <div className="mt-1"><PendingBadge kind="cod" amount={money(purchaseCodAmount(purchase))} /></div> : purchase.cod ? <p className="mt-1 inline-block rounded-lg px-2 py-0.5 text-xs status-ok">Pago contra entrega · {codLabel(purchase.cod)} · {money(purchaseCodAmount(purchase))}</p> : null}
                <div className="flex flex-wrap items-end gap-2">
                  {receiptButtons(purchase)}
                  {purchase.cod?.status === 'pending' && (session.can('supplierPayments') || session.can('purchaseCreate')) ? <button type="button" onClick={() => setDialog(<CodCollectDialog kind="purchase" id={purchase.id!} label={`el pedido de ${purchase.requesterName ?? 'cliente'}`} amount={purchaseCodAmount(purchase)} onClose={closeDialog} onDone={setNotice} />)} className="rounded-xl bg-cyan-400 px-3 py-2 text-xs font-semibold text-slate-950">Cobrar al cliente</button> : null}
                  {session.can('purchaseDelete') ? <button type="button" onClick={() => setDialog(<ConfirmDelete title="Eliminar compra" message={`Se anulará la compra a ${purchase.supplierName} y se descontará el stock que ingresó.`} onClose={closeDialog} onConfirm={async () => { await deletePurchase(purchase.id!); if (lastPurchase?.id === purchase.id) setLastPurchase(null); setNotice('Compra eliminada.') }} />)} className="rounded-xl bg-white/5 px-3 py-2 text-xs status-text-out">Eliminar</button> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        {purchasePage.more}
      </section>
      {dialog}
      {receiptAsk && settings ? (() => {
        const supplier = (suppliers ?? []).find((item) => item.id === (receiptAsk.kind === 'purchase' ? receiptAsk.purchase.supplierId : receiptAsk.payment.supplierId))
        const appSettings = settings as AppSettings
        return (
          <ReceiptAskDialog
            settings={appSettings}
            title={receiptAsk.title}
            renderTicket={(width) => <LinesAskTicket title={receiptAsk.title} lines={receiptAsk.lines} settings={appSettings} width={width} />}
            ticketText={linesTicketText(receiptAsk.title, receiptAsk.lines, appSettings)}
            document={receiptAsk.kind === 'purchase' ? purchaseReceiptDocument(receiptAsk.purchase, appSettings, supplier) : supplierPaymentDocument(receiptAsk.payment, appSettings)}
            phone={supplier?.phone}
            email={supplier?.email}
            drawer={receiptAsk.cash && Boolean(appSettings.cashDrawerAuto)}
            onClose={() => setReceiptAsk(null)}
            onWidthChange={(width) => void saveTicketWidth(width)}
          />
        )
      })() : null}
      {receipt && settings ? <OperationReceipt title={receipt.title} lines={receipt.lines} settings={settings as AppSettings} autoPrint={receipt.auto} drawer={receipt.cash && Boolean(settings.cashDrawerAuto)} onClose={() => setReceipt(null)} onWidthChange={(width) => void saveTicketWidth(width)} /> : null}
    </div>
  )
}

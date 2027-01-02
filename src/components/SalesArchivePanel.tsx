import { useLiveQuery } from 'dexie-react-hooks'
import { Archive, Download, Search, ShieldCheck, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useSession } from '../context/SessionContext'
import { archiveDownloadReady, downloadYearArchive, listSaleYears, purgeYearSales, sendYearPurgeCode } from '../db/salesArchive'
import type { MailChallenge } from '../db/mail'
import { formatMoney } from '../lib/money'
import {
  ARCHIVE_TABS,
  archiveBrowseItems,
  groupArchiveRecords,
  paymentLabel,
  readArchiveFile,
  shiftStamp,
  type ArchiveBrowseItem,
  type ArchiveDocKind,
  type ArchivedPurchase,
  type ArchivedQuote,
  type ArchivedSale,
  type ArchivedShift,
  type SalesArchiveFile,
} from '../lib/salesArchive'
import { getSettings } from '../db/database'
import { TicketModal } from './TicketModal'
import { QuoteModal } from './QuoteModal'
import { CashTicketModal } from './CashTicketModal'
import { OperationReceipt } from './OperationReceipt'

export function SalesArchivePanel() {
  const session = useSession()
  const settings = useLiveQuery(() => getSettings())
  const years = useLiveQuery(() => listSaleYears(), [], [])
  const [year, setYear] = useState<number | ''>('')
  const [downloaded, setDownloaded] = useState(false)
  const [challenge, setChallenge] = useState<MailChallenge | null>(null)
  const [code, setCode] = useState('')
  const [pin, setPin] = useState('')
  const [includePurchases, setIncludePurchases] = useState(false)
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [archive, setArchive] = useState<SalesArchiveFile | null>(null)
  const [tab, setTab] = useState<ArchiveDocKind>('sales')
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<ArchiveBrowseItem | null>(null)
  const [month, setMonth] = useState<number | null>(null)
  const [day, setDay] = useState<number | null>(null)
  const [reprintSale, setReprintSale] = useState<ArchivedSale | null>(null)
  const [reprintQuote, setReprintQuote] = useState<ArchivedQuote | null>(null)
  const [reprintShift, setReprintShift] = useState<ArchivedShift | null>(null)
  const [reprintPurchase, setReprintPurchase] = useState<ArchivedPurchase | null>(null)

  const selected = years.find((item) => item.year === year)
  const money = (value: number) => formatMoney(value, settings?.locale ?? 'es-MX', settings?.currency ?? 'MXN')
  const codeReady = Boolean(challenge && /^\d{6}$/.test(code.trim()))
  const canPurge = Boolean(session.admin && selected && downloaded && codeReady && pin.trim())

  useEffect(() => {
    if (year === '' && years[0]) setYear(years[0].year)
  }, [year, years])

  useEffect(() => {
    setDownloaded(false)
    setChallenge(null)
    setCode('')
    setPin('')
    setIncludePurchases(false)
    setNotice('')
    setError('')
    if (year === '') return
    void archiveDownloadReady(year).then(setDownloaded)
  }, [year])

  const records = useMemo(() => (archive ? archiveBrowseItems(archive, tab) : []), [archive, tab])
  const months = useMemo(() => groupArchiveRecords(records, query, (item) => item), [records, query])
  const selectedMonth = months.find((item) => item.month === month) ?? null
  const selectedDay = selectedMonth?.days.find((item) => item.day === day) ?? null

  if (!session.admin && !session.can('settingsArchivo')) return null

  async function run(label: string, task: () => Promise<void>) {
    setBusy(label)
    setError('')
    setNotice('')
    try {
      await task()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la acción.')
    } finally {
      setBusy('')
    }
  }

  function openReprint(item: ArchiveBrowseItem) {
    if (!archive) return
    if (tab === 'sales') setReprintSale(archive.sales.find((sale) => sale.id === item.id && sale.createdAt === item.createdAt) ?? null)
    if (tab === 'quotes') setReprintQuote(archive.quotes.find((quote) => quote.id === item.id && quote.createdAt === item.createdAt) ?? null)
    if (tab === 'shifts') setReprintShift(archive.shifts.find((shift) => shift.id === item.id && shiftStamp(shift) === item.createdAt) ?? null)
    if (tab === 'purchases') setReprintPurchase(archive.purchases.find((purchase) => purchase.id === item.id && purchase.createdAt === item.createdAt) ?? null)
  }

  return (
    <section className="glass space-y-5 rounded-3xl p-5" aria-label="Archivo Histórico y Limpieza Anual">
      <div>
        <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Administración</p>
        <h3 className="mt-1 flex items-center gap-2 text-xl font-semibold"><Archive className="h-5 w-5 text-cyan-300" />Archivo Histórico y Limpieza Anual</h3>
        <p className="mt-1 text-sm text-slate-400">Descarga el archivo fiscal del año separado por ventas, compras, cierres y cotizaciones. Después de tres confirmaciones puedes vaciar esos registros del dispositivo y de la nube. Productos, inventario y clientes se conservan.</p>
      </div>

      <label className="block text-sm">
        <span className="mb-1 block text-slate-300">Año con registros</span>
        <select value={year} onChange={(event) => setYear(event.target.value ? Number(event.target.value) : '')} className="field">
          {years.length === 0 ? <option value="">No hay registros</option> : null}
          {years.map((item) => (
            <option key={item.year} value={item.year}>{item.year} · {item.ticketCount} ventas · {item.purchaseCount} compras · {item.shiftCount} cierres · {item.quoteCount} cotizaciones</option>
          ))}
        </select>
      </label>
      {selected ? <p className="text-sm text-slate-300">Vista previa: {selected.ticketCount} tickets de venta por {money(selected.totalAmount)}, {selected.purchaseCount} compras, {selected.shiftCount} cierres y {selected.quoteCount} cotizaciones en {selected.year}.</p> : null}

      <div className="grid gap-3 rounded-2xl bg-white/5 p-4">
        <h4 className="font-semibold">Opción 1 · Archivar el año en PC</h4>
        <p className="text-xs text-slate-400">El Excel trae una hoja por tipo de documento. El archivo de consulta sirve para revisar o reimprimir meses después, sin mezclar ventas, compras, cierres y cotizaciones.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!selected || Boolean(busy)} onClick={() => void run('download', async () => {
            if (year === '') return
            const saved = await downloadYearArchive(year)
            setDownloaded(true)
            setNotice(`Se descargaron ${saved.ticketCount} ventas, ${saved.purchases.length} compras, ${saved.shifts.length} cierres y ${saved.quotes.length} cotizaciones de ${year}.`)
          })} className="inline-flex items-center gap-2 rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-40">
            <Download className="h-4 w-4" />Descargar Archivo Fiscal y Consulta (.xlsx + .json)
          </button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-white/10 px-4 py-3 text-sm">
            <Search className="h-4 w-4" />Consultar Archivo Histórico (Desde archivo .json)
            <input type="file" accept=".json,.gz,application/json,application/gzip" className="hidden" onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (!file) return
              void run('consult', async () => {
                const loaded = await readArchiveFile(file)
                setArchive(loaded)
                setTab('sales')
                setFound(null)
                setMonth(null)
                setDay(null)
                setReprintSale(null)
                setReprintQuote(null)
                setReprintShift(null)
                setReprintPurchase(null)
                setQuery('')
                setNotice(`Archivo de ${loaded.year} cargado: ${loaded.sales.length} ventas, ${loaded.purchases.length} compras, ${loaded.shifts.length} cierres y ${loaded.quotes.length} cotizaciones.`)
              })
            }} />
          </label>
        </div>
        {archive ? (
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-2">
              {ARCHIVE_TABS.map((item) => (
                <button key={item.id} type="button" onClick={() => { setTab(item.id); setMonth(null); setDay(null); setFound(null) }} className={`rounded-full px-3 py-2 text-sm ${tab === item.id ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}>
                  {item.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <input value={query} onChange={(event) => { setQuery(event.target.value); setFound(null) }} className="field min-w-48 flex-1" placeholder="Filtro opcional: folio, número, cliente o proveedor" />
            </div>
            {months.length === 0 ? <p className="text-sm text-orange-300">No hay registros de este tipo que coincidan con ese filtro.</p> : (
              <div className="flex flex-wrap gap-2">
                {months.map((item) => (
                  <button key={item.month} type="button" onClick={() => { setMonth(item.month); setDay(null); setFound(null) }} className={`rounded-full px-3 py-2 text-sm ${month === item.month ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}>
                    {item.label} · {item.ticketCount}
                  </button>
                ))}
              </div>
            )}
            {selectedMonth ? (
              <div className="flex flex-wrap gap-2">
                {selectedMonth.days.map((item) => (
                  <button key={item.day} type="button" onClick={() => { setDay(item.day); setFound(null) }} className={`rounded-full px-3 py-2 text-sm ${day === item.day ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}>
                    {item.day} · {item.ticketCount} {item.ticketCount === 1 ? 'registro' : 'registros'}
                  </button>
                ))}
              </div>
            ) : null}
            {selectedDay ? (
              <div className="grid gap-2">
                {selectedDay.sales.map((item) => (
                  <article key={`${item.id}-${item.createdAt}`} className="rounded-2xl bg-slate-950/40 p-3 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">{item.folio}</p>
                        <p className="text-slate-400">{item.time} · {item.party} · {money(item.total)}</p>
                        <p className="mt-1 text-slate-300">{item.detail}</p>
                      </div>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setFound(item)} className="rounded-xl bg-white/10 px-3 py-2 text-xs">Ver detalle</button>
                        <button type="button" onClick={() => openReprint(item)} className="rounded-xl bg-cyan-400 px-3 py-2 text-xs font-semibold text-slate-950">Reimprimir</button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : null}
            {found ? <ArchiveDetail archive={archive} tab={tab} item={found} money={money} /> : null}
          </div>
        ) : null}
        {reprintSale && settings ? <TicketModal sale={reprintSale} settings={settings} onClose={() => setReprintSale(null)} onWidthChange={() => undefined} /> : null}
        {reprintQuote && settings ? <QuoteModal quote={reprintQuote} settings={settings} onClose={() => setReprintQuote(null)} /> : null}
        {reprintShift && settings ? <CashTicketModal shift={reprintShift} settings={settings} onClose={() => setReprintShift(null)} onWidthChange={() => undefined} /> : null}
        {reprintPurchase && settings ? (
          <OperationReceipt
            title={`Compra ${reprintPurchase.folio}`}
            lines={[
              reprintPurchase.date + ' · ' + reprintPurchase.time,
              'Proveedor: ' + reprintPurchase.supplierName,
              ...reprintPurchase.items.map((item) => `${item.qty} ${item.name} · ${money(item.unitCost)}`),
              `Total ${money(reprintPurchase.total)}`,
            ]}
            settings={settings}
            onClose={() => setReprintPurchase(null)}
            onWidthChange={() => undefined}
          />
        ) : null}
      </div>

      <div className="grid gap-3 rounded-2xl bg-white/5 p-4">
        <h4 className="font-semibold">Opción 2 · Vaciar historial del año en dispositivo y nube</h4>
        <p className="text-xs text-slate-400">El botón permanece bloqueado hasta completar el respaldo, el código de 6 dígitos enviado por EmailJS y el PIN del administrador. Se vacían ventas, cierres de caja y cotizaciones de ese año. Las compras solo se vacían si marcas la casilla.</p>
        <ol className="grid gap-2 text-sm text-slate-300">
          <li>Paso 1 · Respaldo obligatorio: {downloaded ? 'archivo de este año descargado.' : 'descarga primero el archivo del año seleccionado.'}</li>
          <li>Paso 2 · Código de seguridad por correo.</li>
          <li>Paso 3 · PIN de administrador.</li>
        </ol>
        <button type="button" disabled={!downloaded || Boolean(busy) || year === ''} onClick={() => void run('mail', async () => {
          if (year === '') return
          const next = await sendYearPurgeCode(year)
          setChallenge(next)
          setNotice(`Código enviado a ${next.to}. Vence en 10 minutos.`)
        })} className="justify-self-start rounded-2xl bg-white/10 px-4 py-3 text-sm disabled:opacity-40">
          Enviar código de autorización al correo
        </button>
        <input value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} className="field" inputMode="numeric" placeholder="Código de 6 dígitos" disabled={!challenge} />
        <input value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} className="field" inputMode="numeric" type="password" placeholder="PIN del administrador" autoComplete="off" />
        <label className="flex items-start gap-2 text-sm text-slate-300">
          <input type="checkbox" checked={includePurchases} onChange={(event) => setIncludePurchases(event.target.checked)} className="mt-1" />
          <span>También vaciar las compras a proveedores de ese año</span>
        </label>
        <button type="button" disabled={!canPurge || Boolean(busy)} onClick={() => void run('purge', async () => {
          if (year === '' || !challenge) return
          const removed = await purgeYearSales({ year, challenge, code, pin, includePurchases })
          setDownloaded(false)
          setChallenge(null)
          setCode('')
          setPin('')
          setIncludePurchases(false)
          setNotice(`Se vaciaron ${removed} registros de ${year} en este dispositivo y en la nube.`)
        })} className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#b91c1c] px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">
          {canPurge ? <Trash2 className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}Vaciar historial de ese año
        </button>
      </div>

      {busy ? <p className="text-sm text-slate-400">Trabajando…</p> : null}
      {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
      {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
    </section>
  )
}

function ArchiveDetail({ archive, tab, item, money }: { archive: SalesArchiveFile; tab: ArchiveDocKind; item: ArchiveBrowseItem; money: (value: number) => string }) {
  if (tab === 'sales') {
    const sale = archive.sales.find((entry) => entry.id === item.id && entry.createdAt === item.createdAt)
    if (!sale) return null
    return (
      <article className="rounded-2xl bg-slate-950/40 p-4 text-sm">
        <p className="font-semibold">{sale.folio}</p>
        <p className="mt-1 text-slate-400">{sale.date} · {sale.time} · {sale.cashierName || 'Sin cajero'} · {sale.status}</p>
        <p className="mt-1">Cliente: {sale.customerName || 'Mostrador'}{sale.customerTaxId ? ` · NIT ${sale.customerTaxId}` : ''}</p>
        <p>Pago: {paymentLabel(sale)} · Total {money(sale.total)}</p>
        <ul className="mt-2 grid gap-1 text-slate-300">
          {sale.items.map((line, index) => (
            <li key={`${line.productId}-${index}`}>{line.qty} {line.unitLabel || 'Unidad'} · {line.name} · {money(line.unitPrice)}</li>
          ))}
        </ul>
      </article>
    )
  }
  if (tab === 'purchases') {
    const purchase = archive.purchases.find((entry) => entry.id === item.id && entry.createdAt === item.createdAt)
    if (!purchase) return null
    return (
      <article className="rounded-2xl bg-slate-950/40 p-4 text-sm">
        <p className="font-semibold">{purchase.folio}</p>
        <p className="mt-1 text-slate-400">{purchase.date} · {purchase.time} · {purchase.createdBy || 'Sin usuario'}</p>
        <p className="mt-1">Proveedor: {purchase.supplierName}</p>
        <p>Total {money(purchase.total)} · {purchase.paymentStatus === 'credit' ? 'Crédito' : 'Pagada'}</p>
        <ul className="mt-2 grid gap-1 text-slate-300">
          {purchase.items.map((line, index) => (
            <li key={`${line.productId}-${index}`}>{line.qty} · {line.name} · {money(line.unitCost)}</li>
          ))}
        </ul>
      </article>
    )
  }
  if (tab === 'shifts') {
    const shift = archive.shifts.find((entry) => entry.id === item.id && shiftStamp(entry) === item.createdAt)
    if (!shift) return null
    return (
      <article className="rounded-2xl bg-slate-950/40 p-4 text-sm">
        <p className="font-semibold">{shift.folio}</p>
        <p className="mt-1 text-slate-400">{shift.date} · {shift.time} · {shift.closedBy || shift.cashier}</p>
        <p>Apertura {money(shift.openingAmount)} · Esperado {money(shift.expectedCash ?? 0)} · Contado {money(shift.countedCash ?? 0)}</p>
        <p>Diferencia {money(shift.difference ?? 0)} · Ventas {shift.salesCount ?? 0}</p>
        {shift.note ? <p className="mt-1 text-slate-300">{shift.note}</p> : null}
      </article>
    )
  }
  const quote = archive.quotes.find((entry) => entry.id === item.id && entry.createdAt === item.createdAt)
  if (!quote) return null
  return (
    <article className="rounded-2xl bg-slate-950/40 p-4 text-sm">
      <p className="font-semibold">{quote.folio}</p>
      <p className="mt-1 text-slate-400">{quote.date} · {quote.time} · {quote.sellerName || 'Sin vendedor'} · {quote.status === 'converted' ? 'Convertida' : 'Abierta'}</p>
      <p className="mt-1">Cliente: {quote.customerName || 'Mostrador'}</p>
      <p>Total {money(quote.total)}</p>
      <ul className="mt-2 grid gap-1 text-slate-300">
        {quote.items.map((line, index) => (
          <li key={`${line.productId}-${index}`}>{line.qty} {line.unitLabel || 'Unidad'} · {line.name} · {money(line.unitPrice)}</li>
        ))}
      </ul>
    </article>
  )
}

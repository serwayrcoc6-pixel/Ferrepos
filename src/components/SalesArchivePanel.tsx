import { useLiveQuery } from 'dexie-react-hooks'
import { Archive, Download, Search, ShieldCheck, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useSession } from '../context/SessionContext'
import { archiveDownloadReady, downloadYearArchive, listSaleYears, purgeYearSales, sendYearPurgeCode } from '../db/salesArchive'
import type { MailChallenge } from '../db/mail'
import { formatMoney } from '../lib/money'
import { archiveMonthGroups, paymentLabel, readArchiveFile, type ArchivedSale, type SalesArchiveFile } from '../lib/salesArchive'
import { getSettings } from '../db/database'
import { TicketModal } from './TicketModal'

export function SalesArchivePanel() {
  const session = useSession()
  const settings = useLiveQuery(() => getSettings())
  const years = useLiveQuery(() => listSaleYears(), [], [])
  const [year, setYear] = useState<number | ''>('')
  const [downloaded, setDownloaded] = useState(false)
  const [challenge, setChallenge] = useState<MailChallenge | null>(null)
  const [code, setCode] = useState('')
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [archive, setArchive] = useState<SalesArchiveFile | null>(null)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<ArchivedSale | null>(null)
  const [month, setMonth] = useState<number | null>(null)
  const [day, setDay] = useState<number | null>(null)
  const [reprint, setReprint] = useState<ArchivedSale | null>(null)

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
    setNotice('')
    setError('')
    if (year === '') return
    void archiveDownloadReady(year).then(setDownloaded)
  }, [year])

  const months = useMemo(() => (archive ? archiveMonthGroups(archive, query) : []), [archive, query])
  const selectedMonth = months.find((item) => item.month === month) ?? null
  const selectedDay = selectedMonth?.days.find((item) => item.day === day) ?? null
  const detail = found

  if (!session.admin) return null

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

  return (
    <section className="glass space-y-5 rounded-3xl p-5" aria-label="Archivo Histórico y Limpieza Anual de Ventas">
      <div>
        <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Administración</p>
        <h3 className="mt-1 flex items-center gap-2 text-xl font-semibold"><Archive className="h-5 w-5 text-cyan-300" />Archivo Histórico y Limpieza Anual de Ventas</h3>
        <p className="mt-1 text-sm text-slate-400">Descarga el archivo fiscal del año en esta PC y, solo después de tres confirmaciones, vacía esos tickets del dispositivo y de la nube. Productos, inventario, clientes y los demás años se conservan.</p>
      </div>

      <label className="block text-sm">
        <span className="mb-1 block text-slate-300">Año con ventas registradas</span>
        <select value={year} onChange={(event) => setYear(event.target.value ? Number(event.target.value) : '')} className="field">
          {years.length === 0 ? <option value="">No hay tickets registrados</option> : null}
          {years.map((item) => (
            <option key={item.year} value={item.year}>{item.year} · {item.ticketCount} {item.ticketCount === 1 ? 'ticket' : 'tickets'} · {money(item.totalAmount)}</option>
          ))}
        </select>
      </label>
      {selected ? <p className="text-sm text-slate-300">Vista previa: {selected.ticketCount} {selected.ticketCount === 1 ? 'ticket' : 'tickets'} en {selected.year}, por {money(selected.totalAmount)}.</p> : null}

      <div className="grid gap-3 rounded-2xl bg-white/5 p-4">
        <h4 className="font-semibold">Opción 1 · Archivar tickets del año en PC</h4>
        <p className="text-xs text-slate-400">El Excel queda listo para impuestos y contabilidad. El archivo de consulta sirve para devoluciones o reclamos meses después, sin ocupar espacio en Supabase.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!selected || Boolean(busy)} onClick={() => void run('download', async () => {
            if (year === '') return
            const saved = await downloadYearArchive(year)
            setDownloaded(true)
            setNotice(`Se descargaron ${saved.ticketCount} tickets de ${year} en Excel y en el archivo de consulta.`)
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
                setFound(null)
                setMonth(null)
                setDay(null)
                setReprint(null)
                setQuery('')
                setNotice(`Archivo de ${loaded.year} cargado: ${loaded.ticketCount} tickets.`)
              })
            }} />
          </label>
        </div>
        {archive ? (
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-2">
              <input value={query} onChange={(event) => { setQuery(event.target.value); setFound(null) }} className="field min-w-48 flex-1" placeholder="Filtro opcional: folio, número o cliente" />
            </div>
            {months.length === 0 ? <p className="text-sm text-orange-300">No hay tickets que coincidan con ese filtro.</p> : (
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
                    {item.day} · {item.ticketCount} {item.ticketCount === 1 ? 'ticket' : 'tickets'}
                  </button>
                ))}
              </div>
            ) : null}
            {selectedDay ? (
              <div className="grid gap-2">
                {selectedDay.sales.map((sale) => (
                  <article key={`${sale.id}-${sale.createdAt}`} className="rounded-2xl bg-slate-950/40 p-3 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">{sale.folio}</p>
                        <p className="text-slate-400">{sale.time} · {sale.customerName || 'Mostrador'} · {money(sale.total)}</p>
                        <p className="mt-1 text-slate-300">{sale.items.map((item) => `${item.qty} ${item.name}`).join(', ')}</p>
                      </div>
                      <div className="flex gap-2">
                        <button type="button" onClick={() => setFound(sale)} className="rounded-xl bg-white/10 px-3 py-2 text-xs">Ver detalle</button>
                        <button type="button" onClick={() => setReprint(sale)} className="rounded-xl bg-cyan-400 px-3 py-2 text-xs font-semibold text-slate-950">Reimprimir</button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : null}
            {detail ? <ArchiveTicket sale={detail} money={money} /> : null}
          </div>
        ) : null}
        {reprint && settings ? <TicketModal sale={reprint} settings={settings} onClose={() => setReprint(null)} onWidthChange={() => undefined} /> : null}
      </div>

      <div className="grid gap-3 rounded-2xl bg-white/5 p-4">
        <h4 className="font-semibold">Opción 2 · Vaciar historial del año en dispositivo y nube</h4>
        <p className="text-xs text-slate-400">El botón permanece bloqueado hasta completar el respaldo, el código de 6 dígitos enviado por EmailJS y el PIN del administrador.</p>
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
        <button type="button" disabled={!canPurge || Boolean(busy)} onClick={() => void run('purge', async () => {
          if (year === '' || !challenge) return
          const removed = await purgeYearSales({ year, challenge, code, pin })
          setDownloaded(false)
          setChallenge(null)
          setCode('')
          setPin('')
          setNotice(`Se vaciaron ${removed} tickets de ${year} en este dispositivo y en la nube.`)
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

function ArchiveTicket({ sale, money }: { sale: ArchivedSale; money: (value: number) => string }) {
  return (
    <article className="rounded-2xl bg-slate-950/40 p-4 text-sm">
      <p className="font-semibold">{sale.folio}</p>
      <p className="mt-1 text-slate-400">{sale.date} · {sale.time} · {sale.cashierName || 'Sin cajero'} · {sale.status}</p>
      <p className="mt-1">Cliente: {sale.customerName || 'Mostrador'}{sale.customerTaxId ? ` · NIT ${sale.customerTaxId}` : ''}</p>
      <p>Pago: {paymentLabel(sale)} · Total {money(sale.total)}</p>
      <ul className="mt-2 grid gap-1 text-slate-300">
        {sale.items.map((item, index) => (
          <li key={`${item.productId}-${index}`}>{item.qty} {item.unitLabel || 'Unidad'} · {item.name} · {money(item.unitPrice)}</li>
        ))}
      </ul>
      <p className="mt-2 text-slate-400">Descuento {money(sale.discountAmount + (sale.pointsDiscount ?? 0) + (sale.storeCreditUsed ?? 0))} · Impuesto {money(sale.taxAmount ?? 0)}</p>
    </article>
  )
}

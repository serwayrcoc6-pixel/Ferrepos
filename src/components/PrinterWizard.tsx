import { Bluetooth, Cable, CheckCircle2, Globe, Printer, RefreshCw, Usb } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { detectPrinters, pairPrinter, printerSupport, printTicket, watchPrinters, type DetectedPrinter } from '../lib/printer'
import { DEFAULT_PRINTER, type AppSettings, type PrinterConnection, type PrinterSettings } from '../types'
import { Switch } from './Switch'

const CONNECTIONS: { id: PrinterConnection; label: string; hint: string; icon: typeof Usb }[] = [
  { id: 'usb', label: 'USB', hint: 'Cable USB directo con WebUSB', icon: Usb },
  { id: 'serial', label: 'Cable / Serie', hint: 'Puerto COM o adaptador USB-serie', icon: Cable },
  { id: 'bluetooth', label: 'Bluetooth', hint: 'Impresora térmica inalámbrica', icon: Bluetooth },
  { id: 'browser', label: 'Navegador', hint: 'Impresora instalada en el sistema', icon: Globe },
]

export function PrinterWizard({ settings, onChange, getPreview }: { settings: AppSettings; onChange: (printer: PrinterSettings) => void; getPreview: () => HTMLElement | null }) {
  const printer = { ...DEFAULT_PRINTER, ...settings.printer }
  const support = printerSupport()
  const [devices, setDevices] = useState<DetectedPrinter[]>([])
  const [scanning, setScanning] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const scan = useCallback(async () => {
    setScanning(true)
    try {
      setDevices(await detectPrinters())
    } finally {
      setScanning(false)
    }
  }, [])

  useEffect(() => {
    let alive = true
    const refresh = () => void detectPrinters().then((list) => { if (alive) setDevices(list) })
    refresh()
    const stop = watchPrinters(refresh)
    return () => { alive = false; stop() }
  }, [])

  function choose(device: DetectedPrinter) {
    onChange({ ...printer, connection: device.connection, name: device.name, vendorId: device.vendorId, productId: device.productId })
    setError('')
    setMessage(`${device.name} quedó seleccionada.`)
  }

  function selectConnection(connection: PrinterConnection) {
    setError('')
    setMessage('')
    if (connection === 'browser') {
      onChange({ ...DEFAULT_PRINTER, baudRate: printer.baudRate, cut: printer.cut })
      return
    }
    const known = devices.find((device) => device.connection === connection)
    if (known) choose(known)
    else onChange({ ...printer, connection, name: CONNECTIONS.find((item) => item.id === connection)!.label, vendorId: undefined, productId: undefined })
  }

  async function pair() {
    if (printer.connection === 'browser') return
    setError('')
    setMessage('')
    try {
      const device = await pairPrinter(printer.connection)
      if (device) {
        choose(device)
        await scan()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo emparejar la impresora.')
    }
  }

  async function test() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await printTicket(settings, settings.ticketWidth, getPreview(), printer)
      setMessage(result || 'Se abrió la impresión de prueba del navegador.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo imprimir la prueba.')
    } finally {
      setBusy(false)
    }
  }

  const label = CONNECTIONS.find((item) => item.id === printer.connection)?.label
  return (
    <section className="grid gap-3 rounded-2xl border border-white/10 p-4" aria-label="Asistente de conexión de impresora">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-semibold"><Printer className="h-4 w-4 text-cyan-300" />Asistente de conexión de impresora</h3>
          <p className="mt-1 text-xs text-slate-400">Detecta impresoras por USB o cable y elige cómo imprimir tus tickets.</p>
        </div>
        <button type="button" onClick={() => void scan()} className="flex shrink-0 items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs">
          <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} /> Detectar
        </button>
      </div>

      <div className="rounded-xl bg-white/5 p-3 text-sm">
        <p className="text-xs uppercase tracking-wide text-slate-400">Puertos detectados</p>
        {devices.length ? (
          <ul className="mt-2 grid gap-2">
            {devices.map((device) => {
              const active = device.connection === printer.connection && device.name === printer.name
              return (
                <li key={device.key}>
                  <button type="button" onClick={() => choose(device)} className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm ${active ? 'bg-cyan-400/15 ring-1 ring-cyan-400/50' : 'bg-white/5'}`}>
                    <span>{device.name}</span>
                    {active ? <CheckCircle2 className="h-4 w-4 text-cyan-300" /> : <span className="text-xs text-cyan-200">Usar</span>}
                  </button>
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-slate-400">
            {support.usb || support.serial
              ? 'No hay impresoras emparejadas todavía. Conecta el cable, elige el tipo de conexión y pulsa Emparejar impresora. Después se detectará automáticamente.'
              : 'Este navegador no permite detectar puertos USB o serie. Usa Chrome o Edge en computadora, o imprime con el navegador.'}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de conexión de impresora">
        {CONNECTIONS.map((item) => (
          <button key={item.id} type="button" role="radio" aria-checked={printer.connection === item.id} onClick={() => selectConnection(item.id)} className={`rounded-2xl p-3 text-left ${printer.connection === item.id ? 'bg-cyan-400/15 ring-1 ring-cyan-400/50' : 'bg-white/5'}`}>
            <item.icon className="h-4 w-4 text-cyan-300" />
            <span className="mt-1 block text-sm font-medium">{item.label}</span>
            <span className="block text-xs text-slate-400">{support[item.id] ? item.hint : 'No disponible en este navegador'}</span>
          </button>
        ))}
      </div>

      <p className="text-sm">Impresora activa: <strong>{printer.name}</strong> <span className="text-slate-400">· {label}</span></p>

      {printer.connection !== 'browser' ? (
        <>
          <button type="button" disabled={!support[printer.connection]} onClick={() => void pair()} className="rounded-2xl bg-white/10 px-3 py-2.5 text-sm font-medium disabled:opacity-50">Emparejar impresora</button>
          {printer.connection === 'serial' ? (
            <label className="text-sm text-slate-300">Velocidad del puerto
              <select value={printer.baudRate} onChange={(event) => onChange({ ...printer, baudRate: Number(event.target.value) })} className="field mt-1">
                {[9600, 19200, 38400, 57600, 115200].map((rate) => <option key={rate} value={rate}>{rate} bps</option>)}
              </select>
            </label>
          ) : null}
          <Switch label="Cortar papel al terminar" checked={printer.cut} onChange={(cut) => onChange({ ...printer, cut })} />
          <p className="text-xs text-slate-400">La impresión directa usa comandos ESC/POS, compatibles con la mayoría de impresoras térmicas.</p>
        </>
      ) : (
        <p className="text-xs text-slate-400">Se abrirá el diálogo de impresión del sistema con el mismo ticket de la vista previa, ajustado a {settings.ticketWidth} mm.</p>
      )}

      <button type="button" disabled={busy} onClick={() => void test()} className="rounded-2xl bg-white/10 px-3 py-2.5 text-sm font-medium disabled:opacity-50">{busy ? 'Imprimiendo…' : 'Imprimir prueba'}</button>
      {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
      {message ? <p role="status" className="text-sm text-cyan-200">{message}</p> : null}
    </section>
  )
}

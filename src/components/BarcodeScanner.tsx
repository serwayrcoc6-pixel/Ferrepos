import { ImageUp, ScanBarcode, SwitchCamera, X } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { Html5Qrcode } from 'html5-qrcode'

const SCAN_WIDTH = 960
let sequence = 0
let cameraQueue: Promise<void> = Promise.resolve()

function queue(task: () => Promise<void>): Promise<void> {
  cameraQueue = cameraQueue.then(task).catch(() => undefined)
  return cameraQueue
}

async function createScanner(host: HTMLElement): Promise<{ scanner: Html5Qrcode; node: HTMLDivElement }> {
  const { Html5Qrcode, Html5QrcodeSupportedFormats: F } = await import('html5-qrcode')
  const node = document.createElement('div')
  node.id = `barcode-scanner-${++sequence}`
  // html5-qrcode decodes at the element's layout width, so lay it out wide and scale it down.
  node.style.width = `${SCAN_WIDTH}px`
  node.style.transformOrigin = 'top left'
  host.appendChild(node)
  const scanner = new Html5Qrcode(node.id, {
    verbose: false,
    formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128, F.CODE_39, F.CODE_93, F.ITF, F.CODABAR, F.QR_CODE, F.DATA_MATRIX],
    useBarCodeDetectorIfSupported: true,
  })
  return { scanner, node }
}

function cameraError(err: unknown): string {
  const text = String(err instanceof Error ? `${err.name} ${err.message}` : err)
  if (/NotAllowed|Permission|denied/i.test(text)) return 'Permite el acceso a la cámara en tu navegador para escanear códigos.'
  if (/NotFound|no camera|Requested device not found|DevicesNotFound/i.test(text)) return 'No se encontró una cámara en este dispositivo.'
  if (/NotReadable|in use|Could not start/i.test(text)) return 'La cámara está siendo usada por otra aplicación.'
  return 'No se pudo abrir la cámara.'
}

export function BarcodeScanner({ onScan, onClose }: { onScan: (code: string) => void; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const [facing, setFacing] = useState<'environment' | 'user'>('environment')
  const [status, setStatus] = useState<'starting' | 'ready' | 'error'>('starting')
  const [error, setError] = useState('')
  const done = useRef(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const finish = (code: string) => {
    if (done.current) return
    done.current = true
    navigator.vibrate?.(80)
    onScan(code.trim())
  }
  const detected = useEffectEvent((code: string) => finish(code))
  const close = useEffectEvent(() => onClose())

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    let cancelled = false
    let current: { scanner: Html5Qrcode; node: HTMLDivElement } | undefined
    let observer: ResizeObserver | undefined
    const release = async () => {
      if (!current) return
      const { scanner, node } = current
      current = undefined
      observer?.disconnect()
      if (host.current) host.current.style.height = ''
      try {
        if (scanner.isScanning) await scanner.stop()
        scanner.clear()
      } catch {
        // The camera may already be closed by the browser.
      }
      node.remove()
    }
    void queue(async () => {
      if (cancelled) return
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
          throw new Error('insecure')
        }
        if (!host.current) return
        const frame = host.current
        current = await createScanner(frame)
        if (cancelled) return release()
        const { node } = current
        const fit = () => {
          const scale = frame.clientWidth / SCAN_WIDTH
          node.style.transform = `scale(${scale})`
          frame.style.height = `${Math.round(node.offsetHeight * scale)}px`
        }
        observer = new ResizeObserver(fit)
        observer.observe(frame)
        observer.observe(node)
        fit()
        await current.scanner.start(
          { facingMode: facing },
          {
            fps: 10,
            qrbox: (width, height) => ({ width: Math.max(50, Math.floor(width * 0.9)), height: Math.max(50, Math.floor(Math.min(height * 0.7, width * 0.55))) }),
            disableFlip: true,
          },
          (text) => { if (!cancelled) detected(text) },
          () => undefined,
        )
        if (cancelled) return release()
        void current.scanner.applyVideoConstraints({ width: { ideal: 1280 }, height: { ideal: 720 } }).catch(() => undefined)
        setStatus('ready')
      } catch (err) {
        await release()
        if (cancelled) return
        setStatus('error')
        setError(err instanceof Error && err.message === 'insecure' ? 'La cámara solo funciona en una conexión segura (HTTPS).' : cameraError(err))
      }
    })
    return () => {
      cancelled = true
      void queue(release)
    }
  }, [facing])

  async function readFile(file?: File) {
    if (!file) return
    setError('')
    const holder = document.createElement('div')
    holder.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden'
    document.body.appendChild(holder)
    try {
      const { scanner } = await createScanner(holder)
      const code = await scanner.scanFile(file, false)
      scanner.clear()
      finish(code)
    } catch {
      setError('No se encontró un código legible en esa imagen.')
    } finally {
      holder.remove()
    }
  }

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-black/75 p-3" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Escanear código" className="panel-solid w-full max-w-md overflow-hidden rounded-3xl p-4" onClick={(event) => event.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-lg font-semibold"><ScanBarcode className="h-5 w-5 text-cyan-300" />Escanear código</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar escáner" className="rounded-full bg-white/10 p-2"><X className="h-4 w-4" /></button>
        </div>
        <div className="relative min-h-48 overflow-hidden rounded-2xl bg-black">
          <div ref={host} className="barcode-camera relative w-full overflow-hidden" />
          {status !== 'ready' ? (
            <div className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-white/80">
              {status === 'starting' ? 'Abriendo la cámara…' : 'Puedes leer el código desde una foto.'}
            </div>
          ) : null}
        </div>
        {status === 'ready' ? <p className="mt-2 text-center text-xs text-slate-400">Apunta al código de barras y mantenlo dentro del recuadro.</p> : null}
        {error ? <p role="alert" className="mt-2 text-center text-sm text-orange-300">{error}</p> : null}
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {status === 'ready' ? (
            <button type="button" onClick={() => { setStatus('starting'); setError(''); setFacing((value) => (value === 'environment' ? 'user' : 'environment')) }} className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm">
              <SwitchCamera className="h-4 w-4" />Cambiar cámara
            </button>
          ) : null}
          <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2 text-sm">
            <ImageUp className="h-4 w-4" />Leer desde foto
          </button>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" aria-label="Foto del código de barras" onChange={(event) => { void readFile(event.target.files?.[0]); event.target.value = '' }} />
        </div>
      </div>
    </div>
  )
}

import { GripHorizontal, X } from 'lucide-react'
import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { quickCreateCustomer } from '../db/operations'

export function PosDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-3" onClick={onClose}>
      <div role="dialog" aria-label={title} onClick={(event) => event.stopPropagation()} className="panel-solid max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold">{title}</h3>
          <button type="button" onClick={onClose} className="rounded-full bg-white/10 p-2" aria-label="Cerrar">
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function QuickCustomerDialog({ onClose, onCreated, submitLabel = 'Guardar y usar en esta venta' }: { onClose: () => void; onCreated: (id: number) => void; submitLabel?: string }) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [taxId, setTaxId] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function save() {
    setBusy(true)
    setError('')
    try {
      onCreated(await quickCreateCustomer(name, phone, taxId, address))
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el cliente.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <PosDialog title="Nuevo cliente" onClose={onClose}>
      <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); void save() }}>
        <label className="text-xs text-slate-400">Nombre<input autoFocus value={name} onChange={(event) => setName(event.target.value)} className="field mt-1" placeholder="Nombre del cliente" required /></label>
        <label className="text-xs text-slate-400">Teléfono<input value={phone} onChange={(event) => setPhone(event.target.value)} className="field mt-1" placeholder="Teléfono" inputMode="tel" /></label>
        <label className="text-xs text-slate-400">Dirección<input value={address} onChange={(event) => setAddress(event.target.value)} className="field mt-1" placeholder="Calle, número y colonia" /></label>
        <label className="text-xs text-slate-400">RUC / NIT / RFC<input value={taxId} onChange={(event) => setTaxId(event.target.value)} className="field mt-1" placeholder="Opcional" /></label>
        {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
        <button type="submit" disabled={busy} className="rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950 disabled:opacity-60">{submitLabel}</button>
      </form>
    </PosDialog>
  )
}

type Operator = '+' | '-' | '×' | '÷'

function compute(a: number, b: number, op: Operator): number {
  if (op === '+') return a + b
  if (op === '-') return a - b
  if (op === '×') return a * b
  return b === 0 ? Number.NaN : a / b
}

function show(value: number): string {
  if (!Number.isFinite(value)) return 'Error'
  return String(Math.round(value * 1e8) / 1e8)
}

export function QuickCalculator({ onClose }: { onClose: () => void }) {
  const [display, setDisplay] = useState('0')
  const [stored, setStored] = useState<number | null>(null)
  const [operator, setOperator] = useState<Operator | null>(null)
  const [fresh, setFresh] = useState(true)
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null)
  const drag = useRef<{ dx: number; dy: number } | null>(null)
  const box = useRef<HTMLDivElement>(null)

  function digit(value: string) {
    if (fresh || display === 'Error') {
      setDisplay(value === '.' ? '0.' : value)
      setFresh(false)
      return
    }
    if (value === '.' && display.includes('.')) return
    setDisplay(display === '0' && value !== '.' ? value : display + value)
  }

  function choose(op: Operator) {
    const value = Number(display)
    if (stored != null && operator && !fresh) {
      const result = compute(stored, value, operator)
      setStored(result)
      setDisplay(show(result))
    } else {
      setStored(value)
    }
    setOperator(op)
    setFresh(true)
  }

  function equals() {
    if (stored == null || !operator) return
    setDisplay(show(compute(stored, Number(display), operator)))
    setStored(null)
    setOperator(null)
    setFresh(true)
  }

  function clear() {
    setDisplay('0')
    setStored(null)
    setOperator(null)
    setFresh(true)
  }

  function back() {
    if (fresh) return
    setDisplay(display.length > 1 ? display.slice(0, -1) : '0')
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    const rect = box.current?.getBoundingClientRect()
    if (!rect) return
    drag.current = { dx: event.clientX - rect.left, dy: event.clientY - rect.top }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current || !box.current) return
    const maxX = window.innerWidth - box.current.offsetWidth
    const maxY = window.innerHeight - box.current.offsetHeight
    setPosition({
      x: Math.min(Math.max(0, event.clientX - drag.current.dx), Math.max(0, maxX)),
      y: Math.min(Math.max(0, event.clientY - drag.current.dy), Math.max(0, maxY)),
    })
  }

  const key = 'h-11 rounded-xl bg-white/10 text-base font-medium hover:bg-white/15'
  const opKey = 'h-11 rounded-xl bg-cyan-400/15 text-base font-semibold text-cyan-200'

  return (
    <div
      ref={box}
      role="dialog"
      aria-label="Calculadora rápida"
      tabIndex={-1}
      onKeyDown={(event) => {
        const k = event.key
        if (/^[0-9.]$/.test(k)) digit(k)
        else if (k === '+' || k === '-') choose(k)
        else if (k === '*') choose('×')
        else if (k === '/') { event.preventDefault(); choose('÷') }
        else if (k === 'Enter' || k === '=') { event.preventDefault(); equals() }
        else if (k === 'Backspace') back()
        else if (k === 'Escape') onClose()
      }}
      className="panel-solid fixed z-40 w-64 rounded-3xl p-3 outline-none"
      style={position ? { left: position.x, top: position.y } : { left: 16, bottom: 16 }}
    >
      <div
        className="mb-2 flex cursor-move touch-none items-center justify-between select-none"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={() => { drag.current = null }}
      >
        <span className="flex items-center gap-2 text-sm font-semibold"><GripHorizontal className="h-4 w-4 text-slate-400" />Calculadora rápida</span>
        <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={onClose} className="rounded-full bg-white/10 p-1.5" aria-label="Cerrar calculadora">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="mb-2 rounded-2xl bg-white/5 px-3 py-2 text-right">
        <p className="h-4 text-xs text-slate-400">{stored != null && operator ? `${show(stored)} ${operator}` : ''}</p>
        <output aria-label="Resultado" className="block truncate text-2xl font-semibold">{display}</output>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        <button type="button" className={key} onClick={clear}>C</button>
        <button type="button" className={key} onClick={back} aria-label="Borrar dígito">⌫</button>
        <button type="button" className={key} onClick={() => setDisplay(show(Number(display) / 100))}>%</button>
        <button type="button" className={opKey} onClick={() => choose('÷')}>÷</button>
        {['7', '8', '9'].map((d) => <button key={d} type="button" className={key} onClick={() => digit(d)}>{d}</button>)}
        <button type="button" className={opKey} onClick={() => choose('×')}>×</button>
        {['4', '5', '6'].map((d) => <button key={d} type="button" className={key} onClick={() => digit(d)}>{d}</button>)}
        <button type="button" className={opKey} onClick={() => choose('-')}>-</button>
        {['1', '2', '3'].map((d) => <button key={d} type="button" className={key} onClick={() => digit(d)}>{d}</button>)}
        <button type="button" className={opKey} onClick={() => choose('+')}>+</button>
        <button type="button" className={`${key} col-span-2`} onClick={() => digit('0')}>0</button>
        <button type="button" className={key} onClick={() => digit('.')}>.</button>
        <button type="button" className="h-11 rounded-xl bg-cyan-400 text-base font-semibold text-slate-950" onClick={equals}>=</button>
      </div>
    </div>
  )
}

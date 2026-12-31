import { CornerDownLeft, Delete } from 'lucide-react'

export type KeypadMode = 'qty' | 'cash' | 'code'

const MODES: { id: KeypadMode; label: string }[] = [
  { id: 'qty', label: 'Cantidad' },
  { id: 'cash', label: 'Efectivo' },
  { id: 'code', label: 'Código' },
]

export function PosKeypad({ mode, onMode, value, onValue, onApply, hint, cashEnabled }: {
  mode: KeypadMode
  onMode: (mode: KeypadMode) => void
  value: string
  onValue: (value: string) => void
  onApply: () => void
  hint: string
  cashEnabled: boolean
}) {
  function press(key: string) {
    if (value.length >= 18) return
    if (key === '.') {
      if (mode === 'code' || value.includes('.')) return
      onValue(`${value || '0'}.`)
      return
    }
    onValue(value === '0' && mode !== 'code' ? key : value + key)
  }

  const key = 'grid min-h-14 place-items-center rounded-2xl bg-white/10 text-2xl font-semibold transition hover:bg-white/15 active:scale-95 disabled:opacity-40 xl:min-h-14'

  return (
    <div className="flex flex-col gap-2" role="group" aria-label="Teclado numérico">
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-white/5 p-1">
        {MODES.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={mode === item.id}
            disabled={item.id === 'cash' && !cashEnabled}
            onClick={() => onMode(item.id)}
            className={`rounded-xl px-1 py-2 text-xs font-medium disabled:opacity-40 ${mode === item.id ? 'bg-cyan-400 text-slate-950' : ''}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="rounded-2xl bg-black/30 px-3 py-2 ring-1 ring-white/10">
        <p className="truncate text-xs text-slate-400">{hint}</p>
        <output aria-label="Valor del teclado" className="block truncate text-right text-3xl font-semibold tabular-nums">{value || '0'}</output>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {['7', '8', '9', '4', '5', '6', '1', '2', '3'].map((digit) => (
          <button key={digit} type="button" className={key} onClick={() => press(digit)}>{digit}</button>
        ))}
        <button type="button" className={key} disabled={mode === 'code'} onClick={() => press('.')}>.</button>
        <button type="button" className={key} onClick={() => press('0')}>0</button>
        <button type="button" className={key} aria-label="Borrar dígito" onClick={() => onValue(value.slice(0, -1))}><Delete className="h-6 w-6" /></button>
      </div>
      <div className="grid grid-cols-[1fr_2fr] gap-2">
        <button type="button" className={`${key} text-lg`} aria-label="Limpiar teclado" onClick={() => onValue('')}>C</button>
        <button type="button" onClick={onApply} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-cyan-400 text-base font-semibold text-slate-950 active:scale-95 xl:min-h-14">
          <CornerDownLeft className="h-5 w-5" />
          {mode === 'qty' ? 'Aplicar cantidad' : mode === 'cash' ? 'Aplicar efectivo' : 'Buscar código'}
        </button>
      </div>
    </div>
  )
}

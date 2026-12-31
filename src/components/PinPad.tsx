import { Delete } from 'lucide-react'
import { useEffect, useRef } from 'react'

function digitFromEvent(event: KeyboardEvent): string | null {
  if (event.key >= '0' && event.key <= '9') return event.key
  if (event.code.startsWith('Numpad') && event.code.length === 7) {
    const digit = event.code.slice(6)
    if (digit >= '0' && digit <= '9') return digit
  }
  return null
}

export function PinPad({
  value,
  onChange,
  onSubmit,
  onCancel,
  disabled = false,
  submitLabel = 'Continuar',
  expectedLength,
}: {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  onCancel?: () => void
  disabled?: boolean
  submitLabel?: string
  expectedLength?: 4 | 6
}) {
  const ready = expectedLength ? value.length === expectedLength : value.length === 4 || value.length === 6
  const submitRef = useRef(onSubmit)
  const cancelRef = useRef(onCancel)
  const changeRef = useRef(onChange)
  const valueRef = useRef(value)
  const autoTried = useRef('')

  useEffect(() => {
    submitRef.current = onSubmit
    cancelRef.current = onCancel
    changeRef.current = onChange
    valueRef.current = value
  }, [onCancel, onChange, onSubmit, value])

  function press(digit: string) {
    if (disabled || value.length >= 6) return
    onChange(`${value}${digit}`)
  }

  useEffect(() => {
    autoTried.current = ''
  }, [expectedLength])

  useEffect(() => {
    if (value.length < 4) autoTried.current = ''
  }, [value])

  useEffect(() => {
    if (disabled) return
    const complete = expectedLength ? value.length === expectedLength : value.length === 6
    const maybeFour = !expectedLength && value.length === 4
    if (!complete && !maybeFour) return
    if (autoTried.current === value) return

    const run = () => {
      if (autoTried.current === valueRef.current) return
      autoTried.current = valueRef.current
      submitRef.current()
    }

    if (complete) {
      run()
      return
    }

    const timer = window.setTimeout(run, 650)
    return () => window.clearTimeout(timer)
  }, [disabled, expectedLength, value])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (disabled) return
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      const digit = digitFromEvent(event)
      if (digit) {
        event.preventDefault()
        if (valueRef.current.length >= 6) return
        changeRef.current(`${valueRef.current}${digit}`)
        return
      }
      if (event.key === 'Backspace') {
        event.preventDefault()
        changeRef.current(valueRef.current.slice(0, -1))
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        if (valueRef.current) changeRef.current('')
        else cancelRef.current?.()
        return
      }
      if (event.key === 'Enter' && (valueRef.current.length === 4 || valueRef.current.length === 6)) {
        event.preventDefault()
        submitRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [disabled])

  return (
    <div className="grid gap-3">
      <div className="flex justify-center gap-2" aria-hidden="true">
        {Array.from({ length: Math.max(4, value.length) }, (_, index) => (
          <span key={index} className={`h-3 w-3 rounded-full ${index < value.length ? 'bg-cyan-300' : 'bg-white/15'}`} />
        ))}
      </div>
      <p className="text-center text-xs text-slate-400">
        {expectedLength ? `PIN de ${expectedLength} dígitos` : 'PIN de 4 o 6 dígitos'} · teclado o teclado numérico
      </p>
      <div className="grid grid-cols-3 gap-2">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
          <button key={digit} type="button" disabled={disabled} onClick={() => press(digit)} className="grid min-h-14 place-items-center rounded-2xl bg-white/10 text-2xl font-semibold hover:bg-white/15 disabled:opacity-50">
            {digit}
          </button>
        ))}
        <button type="button" disabled={disabled || !value} onClick={() => onChange(value.slice(0, -1))} className="grid min-h-14 place-items-center rounded-2xl bg-white/5 text-slate-300 hover:bg-white/10 disabled:opacity-40" aria-label="Borrar">
          <Delete className="h-5 w-5" />
        </button>
        <button type="button" disabled={disabled} onClick={() => press('0')} className="grid min-h-14 place-items-center rounded-2xl bg-white/10 text-2xl font-semibold hover:bg-white/15 disabled:opacity-50">
          0
        </button>
        <button type="button" disabled={disabled || !ready} onClick={onSubmit} className="grid min-h-14 place-items-center rounded-2xl bg-cyan-400 px-2 text-sm font-semibold text-slate-950 disabled:opacity-40">
          {submitLabel}
        </button>
      </div>
    </div>
  )
}

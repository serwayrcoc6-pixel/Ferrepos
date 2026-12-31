import { useState } from 'react'
import { authorizeCreditOverride } from '../lib/creditAuth'
import { PosDialog } from './PosTools'

export function CreditUnlockDialog({ customerName, days, onClose, onAuthorized }: {
  customerName: string
  days: number
  onClose: () => void
  onAuthorized: (pin: string, name: string) => void
}) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit() {
    setBusy(true)
    setError('')
    try {
      const name = await authorizeCreditOverride(pin)
      onAuthorized(pin.trim(), name)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo autorizar.')
      setBusy(false)
    }
  }

  return (
    <PosDialog title="Desbloquear con autorización" onClose={onClose}>
      <p className="text-sm text-slate-300">{customerName} tiene una cuota vencida{days > 0 ? ` hace ${days} ${days === 1 ? 'día' : 'días'}` : ''}. Para darle un nuevo crédito, pide el PIN del administrador o de un usuario con el permiso Autorizar crédito a clientes con mora.</p>
      <label className="mt-3 block text-xs text-slate-400">
        PIN de autorización
        <input value={pin} onChange={(event) => setPin(event.target.value)} className="field mt-1" type="password" inputMode="numeric" autoComplete="off" />
      </label>
      {error ? <p role="alert" className="mt-2 text-sm text-orange-300">{error}</p> : null}
      <button type="button" disabled={busy || !pin.trim()} onClick={() => void submit()} className="mt-4 w-full rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-50">
        {busy ? 'Verificando…' : 'Autorizar este crédito'}
      </button>
    </PosDialog>
  )
}

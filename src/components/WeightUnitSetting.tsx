import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { useSession } from '../context/SessionContext'
import { getSettings } from '../db/database'
import { saveWeightUnit } from '../db/logistics'
import { systemWeightUnit, WEIGHT_UNITS, weightShort } from '../lib/logistics'
import type { WeightUnit } from '../types'

export function WeightUnitSetting() {
  const session = useSession()
  const settings = useLiveQuery(() => getSettings())
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const unit = systemWeightUnit(settings ?? null)

  async function change(next: WeightUnit) {
    setNotice('')
    setError('')
    setBusy(true)
    try {
      const converted = await saveWeightUnit(next)
      setNotice(`Unidad de peso cambiada a ${weightShort(next)}.${converted ? ` Se convirtieron ${converted} ${converted === 1 ? 'producto' : 'productos'}.` : ''}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar la unidad de peso.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="text-sm">
      <label className="block">
        <span className="mb-1 block text-slate-300">Unidad de peso del sistema</span>
        <select value={unit} disabled={!settings || busy || !(session.admin || session.can('settings') || session.can('settingsNegocio') || session.can('adminEdit'))} onChange={(event) => void change(event.target.value as WeightUnit)} className="field disabled:opacity-60">
          {WEIGHT_UNITS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      <p className="mt-1 text-xs text-slate-400">Se usa en todos los productos, fletes y camiones. Al cambiarla, los pesos existentes se convierten automáticamente.</p>
      {notice ? <p role="status" className="mt-1 text-xs text-cyan-200">{notice}</p> : null}
      {error ? <p role="alert" className="mt-1 text-xs text-orange-300">{error}</p> : null}
    </div>
  )
}

import { useState } from 'react'
import { Switch } from './Switch'
import { saveSoundSettings } from '../db/operations'
import { DEFAULT_SOUND_SETTINGS, isDeviceSoundsMuted, normalizeSoundSettings, playPosSound, setDeviceSoundsMuted, type SoundEvent } from '../lib/soundEffects'
import type { SoundSettings } from '../types'

const EVENTS: { key: keyof Pick<SoundSettings, 'sales' | 'purchases' | 'quotes' | 'cash' | 'scan'>; label: string; help: string; preview: SoundEvent }[] = [
  { key: 'sales', label: 'Ventas', help: 'Doble timbre al cobrar una venta.', preview: 'sale' },
  { key: 'purchases', label: 'Compras', help: 'Confirmación al registrar el ingreso de mercancía.', preview: 'purchase' },
  { key: 'quotes', label: 'Cotizaciones', help: 'Dos notas suaves al guardar o emitir una cotización.', preview: 'quote' },
  { key: 'cash', label: 'Apertura/Cierre de caja', help: 'Acorde de apertura y acorde de cierre de turno.', preview: 'cashOpen' },
  { key: 'scan', label: 'Escaneo de código de barras', help: 'Beep al leer un código y tono grave si no existe.', preview: 'scanOk' },
]

export function SoundSettingsPanel({
  sounds,
  canConfigure,
  onChange,
}: {
  sounds?: SoundSettings
  canConfigure: boolean
  onChange: (sounds: SoundSettings) => void
}) {
  const current = normalizeSoundSettings(sounds ?? DEFAULT_SOUND_SETTINGS)
  const [deviceMuted, setDeviceMuted] = useState(() => isDeviceSoundsMuted())
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  async function persist(next: SoundSettings) {
    onChange(next)
    setError('')
    try {
      await saveSoundSettings(next)
      setNotice('Sonidos guardados. El cambio ya está aplicado.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron guardar los sonidos.')
    }
  }

  function preview(event: SoundEvent) {
    playPosSound(event, { preview: true, sounds: current })
  }

  return (
    <div className="grid gap-4">
      <div>
        <h3 className="font-semibold">Sonidos y Alertas del POS</h3>
        <p className="mt-1 text-xs text-slate-400">Los tonos se generan en el dispositivo, sin archivos de audio. Cada cambio se aplica de inmediato.</p>
      </div>

      <Switch
        label="Silenciar este dispositivo"
        help="Apaga el audio solo en este monitor o caja, aunque el negocio tenga los sonidos activos."
        checked={deviceMuted}
        onChange={(muted) => {
          setDeviceSoundsMuted(muted)
          setDeviceMuted(muted)
          setNotice(muted ? 'Este dispositivo quedó en silencio.' : 'Este dispositivo vuelve a reproducir sonidos.')
        }}
      />

      <fieldset disabled={!canConfigure} className="grid gap-4 disabled:opacity-60">
        <Switch
          label="Activar sonidos del sistema"
          help="Interruptor general para ventas, compras, cotizaciones, caja y escaneo."
          checked={current.enabled}
          onChange={(enabled) => void persist({ ...current, enabled })}
        />

        <label className="block text-sm">
          <span className="mb-1 flex items-center justify-between gap-3 text-slate-300">
            <span>Volumen</span>
            <span className="text-xs text-slate-400">{Math.round(current.volume * 100)}%</span>
          </span>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(current.volume * 100)}
            onChange={(event) => onChange({ ...current, volume: Number(event.target.value) / 100 })}
            onMouseUp={(event) => void persist({ ...current, volume: Number((event.target as HTMLInputElement).value) / 100 })}
            onTouchEnd={(event) => void persist({ ...current, volume: Number((event.target as HTMLInputElement).value) / 100 })}
            className="w-full accent-cyan-400"
          />
        </label>

        <div className="grid gap-2">
          {EVENTS.map((item) => (
            <div key={item.key} className="flex flex-col gap-2 rounded-2xl bg-white/5 p-2 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <Switch
                  label={item.label}
                  help={item.help}
                  checked={current[item.key]}
                  disabled={!current.enabled}
                  onChange={(value) => void persist({ ...current, [item.key]: value })}
                />
              </div>
              <button
                type="button"
                onClick={() => preview(item.preview)}
                className="shrink-0 rounded-xl bg-white/10 px-3 py-2 text-xs font-medium text-cyan-200"
              >
                Probar sonido
              </button>
            </div>
          ))}
          <div className="flex justify-end">
            <button type="button" onClick={() => preview('cashClose')} className="rounded-xl bg-white/10 px-3 py-2 text-xs font-medium text-cyan-200">
              Probar cierre de caja
            </button>
          </div>
        </div>
      </fieldset>

      {notice ? <p className="text-xs text-cyan-200" role="status">{notice}</p> : null}
      {error ? <p className="text-sm text-orange-300" role="alert">{error}</p> : null}
    </div>
  )
}

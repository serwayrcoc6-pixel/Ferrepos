import { useLiveQuery } from 'dexie-react-hooks'
import { Sparkles, Weight } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSession } from '../context/SessionContext'
import { db } from '../db/database'
import { cartWeight, choiceFromInfo, defaultFreightChoice, formatKg, freightPlan, measureUnits, systemWeightUnit, zoneHistory, type FreightChoice } from '../lib/logistics'
import { formatMoney, parseMoney, roundMoney } from '../lib/money'
import { FREIGHT_MODE_LABELS, type AppSettings, type FreightInfo, type FreightMode, type Product, type SaleLine } from '../types'

type Line = Pick<SaleLine, 'productId' | 'qty' | 'saleUnit' | 'packSize' | 'components'>

export function useFreight(settings: AppSettings | undefined, lines: Line[], products: Product[], defaultMode: FreightMode = 'trip') {
  const [draft, setDraft] = useState<FreightChoice | null>(null)
  const choice = draft ?? defaultFreightChoice(settings, defaultMode)
  const map = useMemo(() => new Map(products.map((product) => [product.id, product])), [products])
  const { weightKg, missing } = cartWeight(lines, map, measureUnits(settings))
  const plan = freightPlan(settings, choice, weightKg)
  const fee = choice.mode === 'manual' ? roundMoney(Math.max(0, parseMoney(choice.manual))) : plan.suggested
  const reset = useCallback(() => setDraft(null), [])
  const load = useCallback((info: FreightInfo | undefined, previous?: number, keepFee = false) => {
    const next = choiceFromInfo(info, previous, settings, defaultMode)
    setDraft(keepFee && previous !== undefined ? { ...next, mode: 'manual', manual: String(previous) } : next)
  }, [settings, defaultMode])
  return {
    settings,
    choice,
    plan,
    weightKg,
    missing,
    fee,
    info: plan.info,
    update: (patch: Partial<FreightChoice>) => setDraft({ ...choice, ...patch }),
    reset,
    load,
  }
}

export type FreightState = ReturnType<typeof useFreight>

export function FreightCalculator({ freight, wide = false }: { freight: FreightState; wide?: boolean }) {
  const session = useSession()
  const records = useLiveQuery(async () => [
    ...await db.sales.filter((sale) => sale.deliveryMode === 'delivery' && Boolean(sale.freight)).toArray(),
    ...await db.quotes.filter((quote) => quote.deliveryMode === 'delivery' && Boolean(quote.freight)).toArray(),
  ], [], [])
  const { settings, choice, plan, weightKg, missing, update } = freight
  const fmtWeight = (kg: number) => formatKg(kg, systemWeightUnit(settings ?? null))
  const money = (value: number) => formatMoney(value, settings?.locale ?? 'es-MX', settings?.currency ?? 'MXN')
  const history = plan.zone ? zoneHistory(plan.zone, records ?? []) : null
  const historyTotal = history ? roundMoney(choice.mode === 'zone' ? history.average : history.average * plan.trips) : 0
  const load = plan.vehicle ? Math.min(100, (weightKg / (plan.vehicle.capacityKg * plan.trips)) * 100) : 0
  const input = 'mt-1 w-full rounded-xl bg-black/30 px-3 py-2 text-sm text-slate-100 outline-none ring-1 ring-white/10 focus:ring-cyan-400/60'

  function setMode(mode: FreightMode) {
    update({ mode, manual: mode === 'manual' ? String(freight.fee) : choice.manual })
  }

  return (
    <div className={`grid ${wide ? 'grid-cols-2 items-start gap-2 xl:grid-cols-4' : 'gap-3'}`} aria-label="Cálculo de flete">
      <label className="block min-w-0 text-xs text-slate-400">Zona de entrega
        <select value={plan.zone?.id ?? ''} onChange={(event) => update({ zoneId: event.target.value })} className={input}>
          <option value="">Tarifa general · {money(settings?.deliveryFee ?? 0)}</option>
          {plan.zones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name} · {money(zone.rate)}</option>)}
        </select>
      </label>
      <label className="block min-w-0 text-xs text-slate-400">Vehículo
        <select value={plan.vehicle?.id ?? ''} onChange={(event) => update({ vehicleId: event.target.value })} className={input} disabled={!plan.fleet.length}>
          {plan.fleet.length ? plan.fleet.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.name} · {fmtWeight(vehicle.capacityKg)}</option>) : <option value="">Sin vehículos</option>}
        </select>
      </label>
      <div className={`rounded-xl bg-white/5 px-3 py-2 text-xs ${wide ? 'col-span-2 md:col-span-1' : ''}`}>
        <p className="flex items-center gap-1.5 text-sm font-semibold"><Weight className="h-4 w-4 text-cyan-300" />Peso total {fmtWeight(weightKg)}</p>
        <p className="mt-0.5 text-slate-400">{plan.vehicle ? `${plan.trips} ${plan.trips === 1 ? 'viaje' : 'viajes'} en ${plan.vehicle.name} (máx. ${fmtWeight(plan.vehicle.capacityKg)})` : 'Configura un vehículo para calcular viajes.'}</p>
        {plan.vehicle ? <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-cyan-400" style={{ width: `${load}%` }} /></div> : null}
        {missing ? <p className="mt-1 text-orange-300">{missing} {missing === 1 ? 'producto sin peso registrado' : 'productos sin peso registrado'}.</p> : null}
      </div>
      <div className={`space-y-2 ${wide ? 'col-span-2 md:col-span-1' : ''}`}>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-white/5 p-1 text-xs" role="group" aria-label="Cobro de flete">
          {(Object.keys(FREIGHT_MODE_LABELS) as FreightMode[]).map((mode) => (
            <button key={mode} type="button" aria-pressed={choice.mode === mode} onClick={() => setMode(mode)} className={`rounded-lg px-1 py-1.5 ${choice.mode === mode ? 'bg-cyan-400 font-semibold text-slate-950' : ''}`}>{FREIGHT_MODE_LABELS[mode]}</button>
          ))}
        </div>
        {choice.mode === 'manual' ? (
          <label className="block text-xs text-slate-400">Costo de flete
            <input value={choice.manual} onChange={(event) => update({ manual: event.target.value })} inputMode="decimal" className={input} />
          </label>
        ) : (
          <p className="text-xs text-slate-400">
            Flete sugerido <strong className="text-sm text-cyan-200">{money(plan.suggested)}</strong>
            {choice.mode === 'trip' ? ` · ${plan.trips} × ${money(plan.rate)}` : ' · tarifa única de zona'}
          </p>
        )}
        {history && historyTotal !== freight.fee ? (
          <button type="button" onClick={() => update({ mode: 'manual', manual: String(historyTotal) })} className="flex items-center gap-1.5 text-left text-xs text-cyan-300 underline">
            <Sparkles className="h-3.5 w-3.5 shrink-0" />Usar promedio anterior de esta zona: {money(historyTotal)}
          </button>
        ) : null}
        {session.can('freight') && !plan.fleet.length ? <Link to="/fletes" className="block text-xs text-cyan-300 underline">Configurar fletes</Link> : null}
      </div>
    </div>
  )
}

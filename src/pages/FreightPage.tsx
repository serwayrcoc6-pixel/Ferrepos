import { useSession } from '../context/SessionContext'
import { CodCollectDialog } from '../components/RecordDialogs'
import { codLabel, deliveryPending } from '../lib/sales'
import { PendingBadge } from '../components/PendingBadge'
import { markDelivered } from '../db/records'
import { saleFolio } from '../lib/folio'
import { useLiveQuery } from 'dexie-react-hooks'
import { MapPin, Pencil, Sparkles, Trash2, Truck } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { Switch } from '../components/Switch'
import { db, getSettings } from '../db/database'
import { deleteVehicle, deleteZone, saveVehicle, saveZone } from '../db/logistics'
import { deliveryZones, fold, formatKg, systemWeightUnit, toKg, vehicles, weightInput, weightShort, zoneHistory } from '../lib/logistics'
import { formatMoney, parseMoney } from '../lib/money'
import { FREIGHT_MODE_LABELS, type DeliveryZone, type Sale, type Vehicle } from '../types'
import { formatDateTime } from '../lib/dates'
import { useShowMore } from '../components/ShowMore'

const EMPTY_ZONE = { name: '', rate: '', note: '', active: true }
const EMPTY_VEHICLE = { name: '', capacity: '', tripRate: '', active: true }

export function FreightPage() {
  const session = useSession()
  const [collecting, setCollecting] = useState<Sale | null>(null)
  const settings = useLiveQuery(() => getSettings())
  const sales = useLiveQuery(() => db.sales.filter((sale) => sale.deliveryMode === 'delivery').toArray(), [], [])
  const quotes = useLiveQuery(() => db.quotes.filter((quote) => quote.deliveryMode === 'delivery').toArray(), [], [])
  const [zoneForm, setZoneForm] = useState(EMPTY_ZONE)
  const [zoneId, setZoneId] = useState<string>()
  const [vehicleForm, setVehicleForm] = useState(EMPTY_VEHICLE)
  const [vehicleId, setVehicleId] = useState<string>()
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const locale = settings?.locale ?? 'es-MX'
  const money = (value: number) => formatMoney(value, locale, settings?.currency ?? 'MXN')
  const zones = deliveryZones(settings)
  const fleet = vehicles(settings)
  const weight = systemWeightUnit(settings ?? null)
  const fmtWeight = (kg: number) => formatKg(kg, weight)
  const records = useMemo(() => [...(sales ?? []), ...(quotes ?? [])], [sales, quotes])
  const pastZones = useMemo(() => [...new Set(records.map((record) => record.freight?.zoneName).filter((name): name is string => Boolean(name)))], [records])
  const deliveries = useMemo(() => [...(sales ?? [])].sort((a, b) => b.createdAt - a.createdAt), [sales])
  const page = useShowMore(deliveries, 6)
  const history = zoneForm.name.trim() ? zoneHistory({ id: zoneId ?? '', name: zoneForm.name }, records) : null

  async function run(task: () => Promise<void>, done: string) {
    setMessage(null)
    try {
      await task()
      setMessage({ ok: true, text: done })
      return true
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'No se pudo guardar.' })
      return false
    }
  }

  function changeZoneName(name: string) {
    const past = zoneHistory({ id: zoneId ?? '', name }, records)
    setZoneForm((current) => ({ ...current, name, rate: !zoneId && past && (!current.rate || pastZones.some((item) => fold(item) === fold(name))) ? String(past.average) : current.rate }))
  }

  function editZone(zone: DeliveryZone) {
    setZoneId(zone.id)
    setZoneForm({ name: zone.name, rate: String(zone.rate), note: zone.note ?? '', active: zone.active })
  }

  function editVehicle(vehicle: Vehicle) {
    setVehicleId(vehicle.id)
    setVehicleForm({ name: vehicle.name, capacity: weightInput(vehicle.capacityKg, 'kg', weight), tripRate: vehicle.tripRate ? String(vehicle.tripRate) : '', active: vehicle.active })
  }

  async function submitZone(event: FormEvent) {
    event.preventDefault()
    if (!zoneForm.rate.trim()) { setMessage({ ok: false, text: 'Escribe la tarifa base de la zona.' }); return }
    if (await run(() => saveZone({ id: zoneId, name: zoneForm.name, rate: parseMoney(zoneForm.rate), note: zoneForm.note, active: zoneForm.active }), 'Zona de entrega guardada.')) {
      setZoneId(undefined)
      setZoneForm(EMPTY_ZONE)
    }
  }

  async function submitVehicle(event: FormEvent) {
    event.preventDefault()
    const previous = fleet.find((item) => item.id === vehicleId)
    const capacityKg = previous && vehicleForm.capacity === weightInput(previous.capacityKg, 'kg', weight) ? previous.capacityKg : toKg(Number(vehicleForm.capacity.replace(',', '.')), weight)
    if (await run(() => saveVehicle({ id: vehicleId, name: vehicleForm.name, capacityKg, tripRate: parseMoney(vehicleForm.tripRate), active: vehicleForm.active }), 'Vehículo guardado.')) {
      setVehicleId(undefined)
      setVehicleForm(EMPTY_VEHICLE)
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Administración</p>
        <h2 className="mt-1 text-3xl font-semibold">Fletes y Entregas</h2>
        <p className="mt-1 text-sm text-slate-400">Logística de entregas: configura zonas y la capacidad de carga de tus vehículos para calcular fletes en el Punto de Venta y Cotizaciones.</p>
      </div>
      {message ? <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-cyan-200' : 'text-orange-300'}`}>{message.text}</p> : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="glass min-w-0 space-y-4 rounded-3xl p-5" aria-label="Zonas de entrega">
          <h3 className="flex items-center gap-2 text-lg font-semibold"><MapPin className="h-5 w-5 text-cyan-300" />Zonas de entrega</h3>
          {session.can(zoneId ? 'adminEdit' : 'adminCreate') ? <form onSubmit={(event) => void submitZone(event)} className="grid gap-3 rounded-2xl bg-white/5 p-3 sm:grid-cols-2">
            <label className="text-xs text-slate-400">Nombre de la zona
              <input list="past-zones" value={zoneForm.name} onChange={(event) => changeZoneName(event.target.value)} className="field mt-1" placeholder="Ej. Colonia Centro" required />
              <datalist id="past-zones">{pastZones.map((name) => <option key={name} value={name} />)}</datalist>
            </label>
            <label className="text-xs text-slate-400">Tarifa base
              <input value={zoneForm.rate} onChange={(event) => setZoneForm({ ...zoneForm, rate: event.target.value })} className="field mt-1" inputMode="decimal" placeholder="0.00" />
            </label>
            {history ? (
              <button type="button" onClick={() => setZoneForm({ ...zoneForm, rate: String(history.average) })} className="flex items-center gap-2 rounded-xl bg-cyan-400/10 px-3 py-2 text-left text-xs text-cyan-200 sm:col-span-2">
                <Sparkles className="h-4 w-4 shrink-0" />Sugerencia según {history.count} {history.count === 1 ? 'envío anterior' : 'envíos anteriores'}: {money(history.average)} por viaje
              </button>
            ) : null}
            <label className="text-xs text-slate-400 sm:col-span-2">Referencia (opcional)
              <input value={zoneForm.note} onChange={(event) => setZoneForm({ ...zoneForm, note: event.target.value })} className="field mt-1" placeholder="Colonias o distancia aproximada" />
            </label>
            <div className="sm:col-span-2"><Switch label="Zona activa" checked={zoneForm.active} onChange={(active) => setZoneForm({ ...zoneForm, active })} /></div>
            <div className="flex gap-2 sm:col-span-2">
              <button type="submit" className="rounded-2xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950">{zoneId ? 'Guardar zona' : 'Agregar zona'}</button>
              {zoneId ? <button type="button" onClick={() => { setZoneId(undefined); setZoneForm(EMPTY_ZONE) }} className="rounded-2xl bg-white/10 px-4 py-2.5 text-sm">Cancelar</button> : null}
            </div>
          </form> : null}
          {zones.length === 0 ? <p className="text-sm text-slate-400">No hay zonas. Se usará el flete general de {money(settings?.deliveryFee ?? 0)}.</p> : (
            <ul className="space-y-2">
              {zones.map((zone) => {
                const past = zoneHistory(zone, records)
                return (
                  <li key={zone.id} className={`flex items-center gap-2 rounded-2xl bg-white/5 p-3 ${zone.active ? '' : 'opacity-60'}`}>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{zone.name}{zone.active ? '' : ' · Inactiva'}</p>
                      <p className="text-xs text-slate-400">{[zone.note, past ? `Promedio cobrado ${money(past.average)}` : 'Sin envíos registrados'].filter(Boolean).join(' · ')}</p>
                    </div>
                    <span className="font-semibold tabular-nums text-cyan-200">{money(zone.rate)}</span>
                    {session.can('adminEdit') ? <button type="button" aria-label={`Editar zona ${zone.name}`} onClick={() => editZone(zone)} className="rounded-xl bg-white/10 p-2"><Pencil className="h-4 w-4" /></button> : null}
                    {session.can('adminDelete') ? <button type="button" aria-label={`Eliminar zona ${zone.name}`} onClick={() => window.confirm(`¿Eliminar la zona ${zone.name}?`) && void run(() => deleteZone(zone.id), 'Zona eliminada.')} className="rounded-xl bg-white/10 p-2 text-orange-200"><Trash2 className="h-4 w-4" /></button> : null}
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <section className="glass min-w-0 space-y-4 rounded-3xl p-5" aria-label="Vehículos">
          <h3 className="flex items-center gap-2 text-lg font-semibold"><Truck className="h-5 w-5 text-cyan-300" />Vehículos y camiones</h3>
          {session.can(vehicleId ? 'adminEdit' : 'adminCreate') ? <form onSubmit={(event) => void submitVehicle(event)} className="grid gap-3 rounded-2xl bg-white/5 p-3 sm:grid-cols-2">
            <label className="text-xs text-slate-400 sm:col-span-2">Vehículo
              <input value={vehicleForm.name} onChange={(event) => setVehicleForm({ ...vehicleForm, name: event.target.value })} className="field mt-1" placeholder="Ej. Camión 3 toneladas" required />
            </label>
            <label className="text-xs text-slate-400">Capacidad máxima ({weightShort(weight)})
              <input value={vehicleForm.capacity} onChange={(event) => setVehicleForm({ ...vehicleForm, capacity: event.target.value })} className="field mt-1" inputMode="decimal" placeholder={weight === 'lb' ? '2000' : '1000'} required />
            </label>
            <label className="text-xs text-slate-400">Recargo por viaje (opcional)
              <input value={vehicleForm.tripRate} onChange={(event) => setVehicleForm({ ...vehicleForm, tripRate: event.target.value })} className="field mt-1" inputMode="decimal" placeholder="0.00" />
            </label>
            <div className="sm:col-span-2"><Switch label="Vehículo disponible" checked={vehicleForm.active} onChange={(active) => setVehicleForm({ ...vehicleForm, active })} /></div>
            <div className="flex gap-2 sm:col-span-2">
              <button type="submit" className="rounded-2xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950">{vehicleId ? 'Guardar vehículo' : 'Agregar vehículo'}</button>
              {vehicleId ? <button type="button" onClick={() => { setVehicleId(undefined); setVehicleForm(EMPTY_VEHICLE) }} className="rounded-2xl bg-white/10 px-4 py-2.5 text-sm">Cancelar</button> : null}
            </div>
          </form> : null}
          {fleet.length === 0 ? <p className="text-sm text-slate-400">Agrega un vehículo para calcular cuántos viajes necesita cada envío.</p> : (
            <ul className="space-y-2">
              {fleet.map((vehicle) => (
                <li key={vehicle.id} className={`flex items-center gap-2 rounded-2xl bg-white/5 p-3 ${vehicle.active ? '' : 'opacity-60'}`}>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{vehicle.name}{vehicle.active ? '' : ' · No disponible'}</p>
                    <p className="text-xs text-slate-400">Capacidad {fmtWeight(vehicle.capacityKg)}{vehicle.tripRate ? ` · Recargo ${money(vehicle.tripRate)} por viaje` : ''}</p>
                  </div>
                  {session.can('adminEdit') ? <button type="button" aria-label={`Editar ${vehicle.name}`} onClick={() => editVehicle(vehicle)} className="rounded-xl bg-white/10 p-2"><Pencil className="h-4 w-4" /></button> : null}
                  {session.can('adminDelete') ? <button type="button" aria-label={`Eliminar ${vehicle.name}`} onClick={() => window.confirm(`¿Eliminar ${vehicle.name}?`) && void run(() => deleteVehicle(vehicle.id), 'Vehículo eliminado.')} className="rounded-xl bg-white/10 p-2 text-orange-200"><Trash2 className="h-4 w-4" /></button> : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="glass rounded-3xl p-5">
        <h3 className="mb-3 text-lg font-semibold">Entregas recientes</h3>
        {deliveries.length === 0 ? <p className="text-sm text-slate-400">Todavía no hay ventas con envío a domicilio.</p> : (
          <ul className="space-y-2">
            {page.page.map((sale) => (
              <li key={sale.id} className="flex flex-wrap justify-between gap-2 rounded-2xl bg-white/5 p-3 text-sm">
                <div>
                  <p className="font-medium">{saleFolio(sale.id)} · {sale.customerName || 'Cliente mostrador'}</p>
                  <p className="text-xs text-slate-400">
                    {formatDateTime(sale.deliveryAt ?? sale.createdAt, locale)}
                    {sale.freight ? ` · ${sale.freight.zoneName ?? 'Sin zona'} · ${sale.freight.vehicleName ?? 'Sin vehículo'} · ${fmtWeight(sale.freight.weightKg)} · ${sale.freight.trips} ${sale.freight.trips === 1 ? 'viaje' : 'viajes'} · ${FREIGHT_MODE_LABELS[sale.freight.mode]}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {sale.cod?.status === 'pending' ? <PendingBadge kind="cod" amount={money(sale.total)} /> : sale.cod ? <span className="rounded-lg px-2 py-0.5 text-xs status-ok">{codLabel(sale.cod)}</span> : null}
                  {deliveryPending(sale) ? <PendingBadge kind="delivery" /> : null}
                  {deliveryPending(sale) && sale.cod?.status !== 'pending' ? <button type="button" onClick={() => void run(() => markDelivered(sale.id!), 'Pedido marcado como entregado.')} className="rounded-xl bg-white/10 px-3 py-1.5 text-xs">Marcar entregado</button> : null}
                  {sale.cod?.status === 'pending' && session.can('salesPay') ? <button type="button" onClick={() => setCollecting(sale)} className="rounded-xl bg-cyan-400 px-3 py-1.5 text-xs font-semibold text-slate-950">Cobrar</button> : null}
                  <span className="font-semibold tabular-nums">{money(sale.deliveryFee ?? 0)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
        {page.more}
      </section>
      {collecting ? <CodCollectDialog kind="sale" id={collecting.id!} label={saleFolio(collecting.id)} amount={collecting.total} onClose={() => setCollecting(null)} onDone={() => undefined} /> : null}
    </div>
  )
}

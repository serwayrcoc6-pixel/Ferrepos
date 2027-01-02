import { assertPermission, assertSignedIn } from '../lib/access'
import { can } from '../lib/auth'
import { convertWeight, deliveryZones, fold, measureUnits, newId, rememberWeightUnit, vehicles, WEIGHT_REFERENCE } from '../lib/logistics'
import { roundMoney } from '../lib/money'
import { sizeGroups } from '../lib/sizes'
import type { AppSettings, DeliveryZone, SizeGroup, UnitDefinition, Vehicle, WeightUnit } from '../types'
import { db, enqueueSync, getSettings } from './database'

function stampCatalog<T extends { id: string }>(record: T): T & { updatedAt: number; pendingSync: true } {
  return { ...record, updatedAt: Date.now(), pendingSync: true }
}

function withTombstone(settings: AppSettings, kind: 'units' | 'zones' | 'vehicles', id: string, remove = false): AppSettings['catalogTombstones'] {
  const current = { ...(settings.catalogTombstones?.[kind] ?? {}) }
  if (remove) delete current[id]
  else current[id] = Date.now()
  return { ...settings.catalogTombstones, [kind]: current }
}

async function markCatalogPending(): Promise<void> {
  const { markSettingsPendingSync } = await import('./cloudNotice')
  await markSettingsPendingSync()
}

async function pushCatalogNow(): Promise<void> {
  await markCatalogPending()
  const { pushStoreSettings } = await import('./cloudPull')
  try {
    await pushStoreSettings()
  } catch {
    // The local catalog stays pending so the next pull cannot wipe it.
  }
}

const LOCKED_UNITS = ['Unidad', 'Caja']

export function unitLocked(name: string): boolean {
  return LOCKED_UNITS.includes(name)
}

export async function saveWeightUnit(unit: WeightUnit): Promise<number> {
  const actor = assertSignedIn()
  if (actor.role !== 'admin' && !can(actor, 'settings') && !can(actor, 'settingsNegocio') && !(can(actor, 'units') && can(actor, 'adminEdit'))) {
    throw new Error('No tienes permiso para esta acción.')
  }
  if (unit !== 'kg' && unit !== 'lb') throw new Error('Elige libras o kilogramos.')
  const converted = await db.transaction('rw', [db.settings, db.products, db.syncQueue, db.meta], async () => {
    const settings = await getSettings()
    const products = await db.products.filter((product) => (product.weight ?? 0) > 0 && (product.weightUnit ?? 'kg') !== unit).toArray()
    const now = Date.now()
    for (const product of products) {
      await db.products.update(product.id!, { weight: convertWeight(product.weight!, product.weightUnit ?? 'kg', unit), weightUnit: unit, updatedAt: now, syncStatus: 'pending' })
      await enqueueSync('products', product.id!, 'upsert')
    }
    await db.settings.put({ ...settings, weightUnit: unit })
    return products.length
  })
  rememberWeightUnit({ weightUnit: unit })
  return converted
}

export async function saveUnit(input: Omit<UnitDefinition, 'id'> & { id?: string }): Promise<void> {
  assertPermission('units')
  assertPermission(input.id ? 'adminEdit' : 'adminCreate')
  const name = input.name.trim()
  if (!name) throw new Error('Escribe el nombre de la unidad.')
  if (fold(name) === WEIGHT_REFERENCE) throw new Error('Usa otro nombre, por ejemplo Kilogramo.')
  if (!(input.factor > 0) || !Number.isFinite(input.factor)) throw new Error('El factor de equivalencia debe ser mayor a cero.')
  await markCatalogPending()
  await db.transaction('rw', [db.settings, db.products, db.syncQueue, db.meta], async () => {
    const settings = await getSettings()
    const units = measureUnits(settings)
    const current = units.find((unit) => unit.id === input.id)
    if (units.some((unit) => unit.id !== input.id && fold(unit.name) === fold(name))) throw new Error('Ya existe una unidad con ese nombre.')
    if (current && unitLocked(current.name) && current.name !== name) throw new Error(`La unidad ${current.name} no se puede renombrar.`)
    const base = !input.base || input.base === current?.name ? name : input.base
    const record: UnitDefinition = stampCatalog({ id: current?.id ?? newId(), name, abbreviation: input.abbreviation.trim() || name.slice(0, 3).toLowerCase(), factor: base === name ? 1 : input.factor, base, active: input.active })
    let next = current ? units.map((unit) => (unit.id === current.id ? record : unit)) : [...units, record]
    if (current && current.name !== name) {
      next = next.map((unit) => (unit.base === current.name ? stampCatalog({ ...unit, base: name }) : unit))
      const affected = await db.products.filter((product) => product.unit === current.name).toArray()
      for (const product of affected) {
        await db.products.update(product.id!, { unit: name, updatedAt: Date.now(), syncStatus: 'pending' })
        await enqueueSync('products', product.id!, 'upsert')
      }
    }
    const seen = new Set<string>()
    let cursor: UnitDefinition | undefined = record
    while (cursor && cursor.base !== cursor.name && cursor.base !== WEIGHT_REFERENCE) {
      if (seen.has(cursor.name)) throw new Error('Esa equivalencia crea una referencia circular entre unidades.')
      seen.add(cursor.name)
      const parent: string = cursor.base
      cursor = next.find((unit) => unit.name === parent)
      if (!cursor) throw new Error('Elige una unidad de referencia válida.')
    }
    if (!next.some((unit) => unit.active)) throw new Error('Deja al menos una unidad activa.')
    await db.settings.put({ ...settings, measureUnits: next, catalogTombstones: withTombstone(settings, 'units', record.id, true) })
  })
  await pushCatalogNow()
}

export async function deleteUnit(id: string): Promise<void> {
  assertPermission('units')
  assertPermission('adminDelete')
  const settings = await getSettings()
  const units = measureUnits(settings)
  const unit = units.find((item) => item.id === id)
  if (!unit) return
  if (unitLocked(unit.name)) throw new Error(`La unidad ${unit.name} no se puede eliminar.`)
  if (await db.products.filter((product) => product.unit === unit.name).count()) throw new Error('Hay productos que usan esta unidad. Desactívala en su lugar.')
  if (units.some((item) => item.id !== id && item.base === unit.name)) throw new Error('Otra unidad usa esta como referencia.')
  const next = units.filter((item) => item.id !== id)
  if (!next.some((item) => item.active)) throw new Error('Deja al menos una unidad activa.')
  await markCatalogPending()
  await db.settings.put({ ...settings, measureUnits: next, catalogTombstones: withTombstone(settings, 'units', id) })
  await pushCatalogNow()
}

export async function saveSizeGroup(input: Omit<SizeGroup, 'id'> & { id?: string }): Promise<void> {
  assertPermission('units')
  assertPermission(input.id ? 'adminEdit' : 'adminCreate')
  const name = input.name.trim()
  if (!name) throw new Error('Escribe el nombre del grupo de tallas.')
  if (input.sizes.length === 0) throw new Error('Agrega al menos una talla.')
  const settings = await getSettings()
  if (!settings.modules.sizes) throw new Error('Las tallas están desactivadas en Configuración.')
  const groups = sizeGroups(settings)
  if (groups.some((group) => group.id !== input.id && fold(group.name) === fold(name))) throw new Error('Ya existe un grupo de tallas con ese nombre.')
  const record: SizeGroup = { id: input.id ?? newId(), name, sizes: input.sizes, active: input.active }
  const next = input.id ? groups.map((group) => (group.id === input.id ? record : group)) : [...groups, record]
  await db.settings.put({ ...settings, sizeGroups: next })
}

export async function deleteSizeGroup(id: string): Promise<void> {
  assertPermission('units')
  assertPermission('adminDelete')
  const settings = await getSettings()
  await db.settings.put({ ...settings, sizeGroups: sizeGroups(settings).filter((group) => group.id !== id) })
}

export async function saveZone(input: Omit<DeliveryZone, 'id'> & { id?: string }): Promise<void> {
  assertPermission('freight')
  assertPermission(input.id ? 'adminEdit' : 'adminCreate')
  const name = input.name.trim()
  if (!name) throw new Error('Escribe el nombre de la zona.')
  if (!(input.rate >= 0)) throw new Error('La tarifa base no puede ser negativa.')
  const settings = await getSettings()
  const zones = deliveryZones(settings)
  if (zones.some((zone) => zone.id !== input.id && fold(zone.name) === fold(name))) throw new Error('Ya existe una zona con ese nombre.')
  await markCatalogPending()
  const record: DeliveryZone = stampCatalog({ id: input.id ?? newId(), name, rate: roundMoney(input.rate), note: input.note?.trim() || undefined, active: input.active })
  const next = input.id ? zones.map((zone) => (zone.id === input.id ? record : zone)) : [...zones, record]
  await db.settings.put({ ...settings, deliveryZones: next, catalogTombstones: withTombstone(settings, 'zones', record.id, true) })
  await pushCatalogNow()
}

export async function deleteZone(id: string): Promise<void> {
  assertPermission('freight')
  assertPermission('adminDelete')
  const settings = await getSettings()
  await markCatalogPending()
  await db.settings.put({ ...settings, deliveryZones: deliveryZones(settings).filter((zone) => zone.id !== id), catalogTombstones: withTombstone(settings, 'zones', id) })
  await pushCatalogNow()
}

export async function saveVehicle(input: Omit<Vehicle, 'id'> & { id?: string }): Promise<void> {
  assertPermission('freight')
  assertPermission(input.id ? 'adminEdit' : 'adminCreate')
  const name = input.name.trim()
  if (!name) throw new Error('Escribe el nombre del vehículo.')
  if (!(input.capacityKg > 0)) throw new Error('La capacidad máxima debe ser mayor a cero.')
  if (!(input.tripRate >= 0)) throw new Error('El recargo por viaje no puede ser negativo.')
  await markCatalogPending()
  const settings = await getSettings()
  const fleet = vehicles(settings)
  const record: Vehicle = stampCatalog({ id: input.id ?? newId(), name, capacityKg: Math.round(input.capacityKg * 10000) / 10000, tripRate: roundMoney(input.tripRate), active: input.active })
  const next = input.id ? fleet.map((vehicle) => (vehicle.id === input.id ? record : vehicle)) : [...fleet, record]
  await db.settings.put({ ...settings, vehicles: next, catalogTombstones: withTombstone(settings, 'vehicles', record.id, true) })
  await pushCatalogNow()
}

export async function deleteVehicle(id: string): Promise<void> {
  assertPermission('freight')
  assertPermission('adminDelete')
  const settings = await getSettings()
  await markCatalogPending()
  await db.settings.put({ ...settings, vehicles: vehicles(settings).filter((vehicle) => vehicle.id !== id), catalogTombstones: withTombstone(settings, 'vehicles', id) })
  await pushCatalogNow()
}

import type { AppSettings, DeliveryZone, FreightInfo, FreightMode, Product, Quote, Sale, SaleLine, UnitDefinition, Vehicle, WeightUnit } from '../types'
import { roundMoney } from './money'

export const KG_PER_LB = 0.45359237
export const WEIGHT_REFERENCE = 'kg'

export const WEIGHT_UNITS: { id: WeightUnit; label: string; short: string }[] = [
  { id: 'lb', label: 'Libras (lbs)', short: 'lbs' },
  { id: 'kg', label: 'Kilogramos (kg)', short: 'kg' },
]

let currentWeightUnit: WeightUnit = 'kg'

export function systemWeightUnit(settings?: Pick<AppSettings, 'weightUnit'> | null): WeightUnit {
  if (settings === undefined) return currentWeightUnit
  return settings?.weightUnit === 'lb' ? 'lb' : 'kg'
}

export function rememberWeightUnit(settings?: Pick<AppSettings, 'weightUnit'> | null): void {
  currentWeightUnit = systemWeightUnit(settings ?? null)
}

export function weightShort(unit: WeightUnit = currentWeightUnit): string {
  return unit === 'lb' ? 'lbs' : 'kg'
}

export const DEFAULT_UNITS: UnitDefinition[] = [
  { id: 'unidad', name: 'Unidad', abbreviation: 'u', factor: 1, base: 'Unidad', active: true },
  { id: 'libra', name: 'Libra', abbreviation: 'lb', factor: 0.4536, base: WEIGHT_REFERENCE, active: true },
  { id: 'quintal', name: 'Quintal', abbreviation: 'qq', factor: 100, base: 'Libra', active: true },
  { id: 'saco', name: 'Saco', abbreviation: 'sc', factor: 1, base: 'Unidad', active: true },
  { id: 'metro', name: 'Metro', abbreviation: 'm', factor: 1, base: 'Metro', active: true },
  { id: 'caja', name: 'Caja', abbreviation: 'cj', factor: 1, base: 'Unidad', active: true },
  { id: 'galon', name: 'Galón', abbreviation: 'gal', factor: 1, base: 'Galón', active: true },
  { id: 'tonelada', name: 'Tonelada', abbreviation: 't', factor: 1000, base: WEIGHT_REFERENCE, active: true },
]

export const DEFAULT_ZONES: DeliveryZone[] = []

export const DEFAULT_VEHICLES: Vehicle[] = [
  { id: 'pickup', name: 'Pick-up (ejemplo)', capacityKg: 1000, tripRate: 0, active: true },
  { id: 'camion', name: 'Camión (ejemplo)', capacityKg: 4500, tripRate: 0, active: true },
]

export function fold(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

export function measureUnits(settings?: Pick<AppSettings, 'measureUnits'> | null): UnitDefinition[] {
  return Array.isArray(settings?.measureUnits) ? settings.measureUnits : DEFAULT_UNITS
}

export function deliveryZones(settings?: Pick<AppSettings, 'deliveryZones'> | null): DeliveryZone[] {
  return Array.isArray(settings?.deliveryZones) ? settings.deliveryZones : DEFAULT_ZONES
}

export function vehicles(settings?: Pick<AppSettings, 'vehicles'> | null): Vehicle[] {
  return Array.isArray(settings?.vehicles) ? settings.vehicles : DEFAULT_VEHICLES
}

export function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function unitKg(units: UnitDefinition[], name: string, seen = new Set<string>()): number | undefined {
  if (name === WEIGHT_REFERENCE) return 1
  if (seen.has(name)) return undefined
  seen.add(name)
  const unit = units.find((item) => item.name === name)
  if (!unit || unit.base === unit.name || !(unit.factor > 0)) return undefined
  const parent = unitKg(units, unit.base, seen)
  return parent === undefined ? undefined : unit.factor * parent
}

export function toKg(weight: number, unit: WeightUnit = 'kg'): number {
  return unit === 'lb' ? weight * KG_PER_LB : weight
}

export function productWeightKg(product: Pick<Product, 'weight' | 'weightUnit' | 'unit'>, units: UnitDefinition[]): number {
  if (product.weight && product.weight > 0) return toKg(product.weight, product.weightUnit)
  return product.unit ? unitKg(units, product.unit) ?? 0 : 0
}

export function fromKg(kg: number, unit: WeightUnit = currentWeightUnit): number {
  return unit === 'lb' ? kg / KG_PER_LB : kg
}

export function convertWeight(weight: number, from: WeightUnit = 'kg', to: WeightUnit = currentWeightUnit): number {
  if (from === to) return weight
  const value = fromKg(toKg(weight, from), to)
  return Math.round(value * 100) / 100 || Math.round(value * 10000) / 10000
}

export function weightInput(weight: number, from: WeightUnit = 'kg', to: WeightUnit = currentWeightUnit): string {
  return String(convertWeight(weight, from, to))
}

export function weightLabel(product: Pick<Product, 'weight' | 'weightUnit'>, unit: WeightUnit = currentWeightUnit): string {
  return product.weight && product.weight > 0 ? formatKg(toKg(product.weight, product.weightUnit), unit) : ''
}

export function formatKg(value: number, unit: WeightUnit = currentWeightUnit): string {
  return `${new Intl.NumberFormat('es-MX', { maximumFractionDigits: 2 }).format(fromKg(value, unit))} ${weightShort(unit)}`
}

export function unitEquivalence(unit: Pick<UnitDefinition, 'factor' | 'base'>, weight: WeightUnit = currentWeightUnit): string {
  if (unit.base === WEIGHT_REFERENCE) return `${weightInput(unit.factor, 'kg', weight)} ${weightShort(weight)}`
  return `${unit.factor} ${unit.base}`
}

export function cartWeight(lines: Pick<SaleLine, 'productId' | 'qty' | 'saleUnit' | 'packSize' | 'components'>[], products: Map<number | undefined, Product>, units: UnitDefinition[]) {
  let total = 0
  let missing = 0
  const add = (productId: number, qty: number) => {
    const product = products.get(productId)
    if (!product) return
    const kg = productWeightKg(product, units)
    if (kg > 0) total += kg * qty
    else missing += 1
  }
  for (const line of lines) {
    if (line.components) for (const part of line.components) add(part.productId, part.qty * line.qty)
    else add(line.productId, line.saleUnit === 'pack' ? line.qty * (line.packSize || 1) : line.qty)
  }
  return { weightKg: Math.round(total * 10000) / 10000, missing }
}

export function tripsFor(weightKg: number, capacityKg?: number): number {
  if (!capacityKg || capacityKg <= 0 || weightKg <= 0) return 1
  return Math.max(1, Math.ceil(weightKg / capacityKg - 1e-9))
}

export interface FreightChoice {
  zoneId: string
  vehicleId: string
  mode: FreightMode
  manual: string
}

export function zoneHistory(zone: Pick<DeliveryZone, 'id' | 'name'>, records: (Sale | Quote)[]): { average: number; count: number } | null {
  const name = fold(zone.name)
  const rates = records.flatMap((record) => {
    const info = record.freight
    if (record.deliveryMode !== 'delivery' || !info || !(record.deliveryFee && record.deliveryFee > 0)) return []
    if ('status' in record && record.status === 'converted') return []
    if (info.zoneId !== zone.id && fold(info.zoneName ?? '') !== name) return []
    const divisor = info.mode === 'zone' ? 1 : Math.max(1, info.trips)
    return [record.deliveryFee / divisor]
  })
  if (!rates.length) return null
  return { average: roundMoney(rates.reduce((sum, value) => sum + value, 0) / rates.length), count: rates.length }
}

export function freightPlan(settings: AppSettings | undefined, choice: FreightChoice, weightKg: number) {
  const zones = deliveryZones(settings).filter((zone) => zone.active)
  const fleet = vehicles(settings).filter((vehicle) => vehicle.active)
  const zone = zones.find((item) => item.id === choice.zoneId)
  const suggestedVehicle = [...fleet].sort((a, b) => a.capacityKg - b.capacityKg).find((item) => item.capacityKg >= weightKg)
    ?? [...fleet].sort((a, b) => b.capacityKg - a.capacityKg)[0]
  const vehicle = fleet.find((item) => item.id === choice.vehicleId) ?? suggestedVehicle
  const trips = tripsFor(weightKg, vehicle?.capacityKg)
  const zoneRate = zone?.rate ?? settings?.deliveryFee ?? 0
  const tripRate = roundMoney(zoneRate + (vehicle?.tripRate ?? 0))
  const rate = choice.mode === 'zone' ? zoneRate : tripRate
  const suggested = roundMoney(choice.mode === 'zone' ? zoneRate : tripRate * trips)
  const info: FreightInfo = {
    zoneId: zone?.id,
    zoneName: zone?.name,
    vehicleId: vehicle?.id,
    vehicleName: vehicle?.name,
    mode: choice.mode,
    weightKg,
    trips,
    rate,
  }
  return { zones, fleet, zone, vehicle, trips, rate, suggested, info }
}

export function defaultFreightChoice(settings?: AppSettings, mode: FreightChoice['mode'] = 'trip'): FreightChoice {
  const zone = deliveryZones(settings).find((item) => item.active)
  return { zoneId: zone?.id ?? '', vehicleId: '', mode, manual: '' }
}

export function choiceFromInfo(info: FreightInfo | undefined, fee: number | undefined, settings?: AppSettings, mode: FreightChoice['mode'] = 'trip'): FreightChoice {
  if (!info) return fee !== undefined ? { ...defaultFreightChoice(settings, mode), zoneId: '', mode: 'manual', manual: String(fee) } : defaultFreightChoice(settings, mode)
  return { zoneId: info.zoneId ?? '', vehicleId: info.vehicleId ?? '', mode: info.mode, manual: fee !== undefined ? String(fee) : '' }
}

export function freightSummary(info: FreightInfo, unit: WeightUnit = currentWeightUnit): string {
  return [info.zoneName, info.vehicleName, info.weightKg > 0 ? formatKg(info.weightKg, unit) : '', `${info.trips} ${info.trips === 1 ? 'viaje' : 'viajes'}`].filter(Boolean).join(' · ')
}

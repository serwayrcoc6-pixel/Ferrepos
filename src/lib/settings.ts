import { DEFAULT_MODULES, DEFAULT_PDF, DEFAULT_TICKET, type AppSettings, type FolioSettings, type MacroSettings } from '../types'
import { DEFAULT_FOLIO } from './folio'
import { DEFAULT_PRINT_RULES } from './printRules'
import { DEFAULT_SOUND_SETTINGS, normalizeSoundSettings } from './soundEffects'

const FALLBACK: AppSettings = {
  id: 'main',
  storeName: '',
  storeTagline: '',
  storeAddress: '',
  storePhone: '',
  taxId: '',
  ticketWidth: 80,
  ticketReference: '',
  ticketFooter: 'Gracias por su compra',
  currency: 'MXN',
  locale: 'es-MX',
  taxEnabled: true,
  taxOnlyWithTaxId: false,
  taxRate: 0,
  taxMode: 'additional',
  palette: 'cyan',
  loyaltySpendStep: 10,
  loyaltyPointsPerStep: 1,
  loyaltyPointValue: 0.5,
  loyaltyMinPurchase: 0,
  loyaltyExpireDays: 0,
  dualCurrency: false,
  secondaryCurrency: 'USD',
  exchangeRate: 7.8,
  partnerShareMode: 'fixed',
  modules: { ...DEFAULT_MODULES },
  backupEvery: 24,
  backupUnit: 'hours',
  deliveryFee: 0,
  deliveryZones: [],
  pdf: { ...DEFAULT_PDF },
  ticket: { ...DEFAULT_TICKET },
  printRules: { ...DEFAULT_PRINT_RULES },
  backupContinuous: true,
  backupOnExit: true,
  autoSync: true,
  lightPalette: 'snow',
  posStyle: 'classic',
  sounds: { ...DEFAULT_SOUND_SETTINGS },
}

function asArray<T>(value: unknown, fallback: T[]): T[] {
  return Array.isArray(value) ? (value as T[]) : fallback
}

function asRecord<T extends object>(value: unknown, fallback: T): T {
  return value && typeof value === 'object' && !Array.isArray(value) ? { ...fallback, ...(value as T) } : { ...fallback }
}

function asFolio(value: unknown): FolioSettings | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const folio = value as FolioSettings
  return {
    ...DEFAULT_FOLIO,
    ...folio,
    segments: Array.isArray(folio.segments) ? folio.segments : [],
  }
}

function asMacros(value: unknown): MacroSettings | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const macros = value as MacroSettings
  return {
    shortcuts: macros.shortcuts && typeof macros.shortcuts === 'object' && !Array.isArray(macros.shortcuts) ? macros.shortcuts : {},
    items: Array.isArray(macros.items) ? macros.items : [],
  }
}

export function normalizeSettings(current?: Partial<AppSettings> | null): AppSettings {
  const source = current && typeof current === 'object' ? current : {}
  const pdf = asRecord(source.pdf, DEFAULT_PDF)
  return {
    ...FALLBACK,
    ...source,
    id: 'main',
    storeName: source.storeName ?? '',
    storeTagline: source.storeTagline ?? '',
    storeAddress: source.storeAddress ?? '',
    storePhone: source.storePhone ?? '',
    taxId: source.taxId ?? '',
    ticketReference: source.ticketReference ?? '',
    ticketFooter: source.ticketFooter || FALLBACK.ticketFooter,
    currency: source.currency || FALLBACK.currency,
    locale: source.locale || FALLBACK.locale,
    modules: { ...DEFAULT_MODULES, ...(source.modules && typeof source.modules === 'object' ? source.modules : {}) },
    pdf: { ...pdf, secondaryColor: pdf.secondaryColor ?? pdf.color ?? DEFAULT_PDF.color },
    pdfByKind: source.pdfByKind && typeof source.pdfByKind === 'object' && !Array.isArray(source.pdfByKind) ? source.pdfByKind : undefined,
    ticket: asRecord(source.ticket, DEFAULT_TICKET),
    printRules: asRecord(source.printRules, DEFAULT_PRINT_RULES),
    measureUnits: Array.isArray(source.measureUnits) ? source.measureUnits : undefined,
    sizeGroups: Array.isArray(source.sizeGroups) ? source.sizeGroups : undefined,
    deliveryZones: asArray(source.deliveryZones, []),
    vehicles: Array.isArray(source.vehicles) ? source.vehicles : undefined,
    catalogTombstones: source.catalogTombstones && typeof source.catalogTombstones === 'object' && !Array.isArray(source.catalogTombstones) ? source.catalogTombstones : undefined,
    folio: asFolio(source.folio),
    macros: asMacros(source.macros),
    email: source.email && typeof source.email === 'object' && !Array.isArray(source.email) ? source.email : undefined,
    payroll: source.payroll && typeof source.payroll === 'object' && !Array.isArray(source.payroll) ? source.payroll : undefined,
    creditRules: source.creditRules && typeof source.creditRules === 'object' && !Array.isArray(source.creditRules) ? source.creditRules : undefined,
    printer: source.printer && typeof source.printer === 'object' && !Array.isArray(source.printer) ? source.printer : undefined,
    syncSchedule: source.syncSchedule && typeof source.syncSchedule === 'object' && !Array.isArray(source.syncSchedule) ? source.syncSchedule : undefined,
    sounds: normalizeSoundSettings(source.sounds),
  }
}

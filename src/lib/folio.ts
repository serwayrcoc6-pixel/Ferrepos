import type { AppSettings, FolioSettings } from '../types'

export const DEFAULT_FOLIO: FolioSettings = { label: 'Folio', prefix: 'FP-', digits: 6, segments: [] }

let current: FolioSettings = DEFAULT_FOLIO

export function folioSettings(settings?: Pick<AppSettings, 'folio'> | null): FolioSettings {
  if (!settings?.folio) return DEFAULT_FOLIO
  return {
    ...DEFAULT_FOLIO,
    ...settings.folio,
    segments: Array.isArray(settings.folio.segments) ? settings.folio.segments : [],
  }
}

export function rememberFolio(settings?: Pick<AppSettings, 'folio'> | null): void {
  current = folioSettings(settings)
}

export function folioNumber(id: number | undefined, config: FolioSettings = current): number {
  const value = id ?? 0
  const segments = Array.isArray(config.segments) ? config.segments : []
  const segment = [...segments].reverse().find((item) => item.fromId <= value)
  return segment ? segment.start + (value - segment.fromId) : value
}

export function formatFolio(number: number, config: FolioSettings = current): string {
  return `${config.prefix}${String(number).padStart(config.digits, '0')}`
}

export function saleFolio(id?: number, settings?: Pick<AppSettings, 'folio'> | null): string {
  const config = settings ? folioSettings(settings) : current
  return formatFolio(folioNumber(id, config), config)
}

export function folioLabel(settings?: Pick<AppSettings, 'folio'> | null): string {
  return (settings ? folioSettings(settings) : current).label.trim()
}

export function folioLine(code: string, settings?: Pick<AppSettings, 'folio'> | null): string {
  const label = folioLabel(settings)
  return label ? `${label} ${code}` : code
}

export function folioColumn(settings?: Pick<AppSettings, 'folio'> | null): string {
  return folioLabel(settings) || 'Número'
}

export function nextFolio(lastId: number, config: FolioSettings = current): number {
  return folioNumber(lastId + 1, config)
}

export function withFolioStart(config: FolioSettings, lastId: number, raw: string): FolioSettings {
  const clean = raw.trim()
  if (!/^\d{1,10}$/.test(clean)) throw new Error('Escribe un número inicial válido, por ejemplo 0001.')
  const start = Number(clean)
  const fromId = lastId + 1
  const segments = config.segments.filter((item) => item.fromId < fromId)
  const base = { ...config, digits: Math.max(1, clean.length), segments }
  if (folioNumber(fromId, base) === start) return base
  return { ...base, segments: [...segments, { fromId, start }] }
}

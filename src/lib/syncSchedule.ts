import type { AppSettings, SyncSchedule } from '../types'

export const DEFAULT_SYNC_SCHEDULE: SyncSchedule = { mode: 'both', everyMinutes: 60, idleMinutes: 5 }

export const SYNC_INTERVALS: [number, string][] = [
  [15, 'Cada 15 minutos'],
  [30, 'Cada 30 minutos'],
  [60, 'Cada hora'],
  [120, 'Cada 2 horas'],
  [240, 'Cada 4 horas'],
  [480, 'Cada 8 horas'],
  [1440, 'Una vez al día'],
]

export const IDLE_OPTIONS = [2, 5, 10, 15, 30]

export function syncSchedule(settings?: Pick<AppSettings, 'syncSchedule'> | null): SyncSchedule {
  const value = { ...DEFAULT_SYNC_SCHEDULE, ...settings?.syncSchedule }
  return {
    mode: value.mode === 'interval' || value.mode === 'idle' ? value.mode : 'both',
    everyMinutes: Math.max(5, Number(value.everyMinutes) || DEFAULT_SYNC_SCHEDULE.everyMinutes),
    idleMinutes: Math.max(1, Number(value.idleMinutes) || DEFAULT_SYNC_SCHEDULE.idleMinutes),
  }
}

export function intervalLabel(minutes: number): string {
  return SYNC_INTERVALS.find(([value]) => value === minutes)?.[1] ?? `Cada ${minutes} minutos`
}

export type PeriodPreset = 'today' | 'week' | 'month' | 'year' | 'custom'

export function startOfLocalDay(date = new Date()): number {
  const copy = new Date(date)
  copy.setHours(0, 0, 0, 0)
  return copy.getTime()
}

export function endOfLocalDay(date = new Date()): number {
  const copy = new Date(date)
  copy.setHours(23, 59, 59, 999)
  return copy.getTime()
}

export function toDateInput(timestamp: number): string {
  const date = new Date(timestamp)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export function periodRange(preset: PeriodPreset, from?: string, to?: string, now = new Date()): { start: number; end: number } {
  if (preset === 'custom' && (from || to)) {
    const first = from || to!
    const last = to || from!
    const [start, end] = first <= last ? [first, last] : [last, first]
    return { start: fromDateInput(start), end: fromDateInput(end, true) }
  }
  const end = endOfLocalDay(now)
  if (preset === 'week') {
    const start = new Date(now)
    const day = start.getDay()
    const diff = day === 0 ? 6 : day - 1
    start.setDate(start.getDate() - diff)
    return { start: startOfLocalDay(start), end }
  }
  if (preset === 'month') {
    return { start: startOfLocalDay(new Date(now.getFullYear(), now.getMonth(), 1)), end }
  }
  if (preset === 'year') {
    return { start: startOfLocalDay(new Date(now.getFullYear(), 0, 1)), end }
  }
  return { start: startOfLocalDay(now), end }
}

export function fromDateInput(value: string, end = false): number {
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(year, (month || 1) - 1, day || 1)
  return end ? endOfLocalDay(date) : startOfLocalDay(date)
}

export function formatDateTime(timestamp: number, locale = 'es-MX'): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(timestamp)
}

export function formatTime(timestamp: number, locale = 'es-MX'): string {
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
  }).format(timestamp)
}

export function formatDayLabel(date = new Date(), locale = 'es-MX'): string {
  const label = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(date)
  return label.charAt(0).toUpperCase() + label.slice(1)
}

export function formatDate(timestamp: number, locale = 'es-MX'): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(timestamp)
}

export function stampForDate(value: string, now = Date.now()): number {
  if (!value || value === toDateInput(now)) return now
  return fromDateInput(value) + 12 * 60 * 60 * 1000
}

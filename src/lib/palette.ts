import type { PaletteId, ThemeMode } from '../types'

export interface Palette {
  id: PaletteId
  label: string
  accent: string
  warm: string
  background: string
  light?: boolean
}

export const PALETTES: Palette[] = [
  { id: 'cyan', label: 'Cian industrial', accent: '#22d3ee', warm: '#f97316', background: '#07090d' },
  { id: 'emerald', label: 'Esmeralda', accent: '#34d399', warm: '#f59e0b', background: '#07090d' },
  { id: 'violet', label: 'Violeta', accent: '#a78bfa', warm: '#fb7185', background: '#07090d' },
  { id: 'amber', label: 'Ámbar', accent: '#fbbf24', warm: '#38bdf8', background: '#07090d' },
  { id: 'rose', label: 'Rosa acero', accent: '#fb7185', warm: '#2dd4bf', background: '#07090d' },
  { id: 'industrial', label: 'Rojo industrial', accent: '#ef4444', warm: '#f59e0b', background: '#07090d' },
  { id: 'black', label: 'Negro puro', accent: '#e5e7eb', warm: '#a1a1aa', background: '#000000' },
  { id: 'titanium', label: 'Gris titanio', accent: '#94a3b8', warm: '#cbd5e1', background: '#1e293b' },
  { id: 'snow', label: 'Blanco Nieve', accent: '#2563eb', warm: '#ea580c', background: '#f8fafc', light: true },
  { id: 'executive', label: 'Gris Ejecutivo', accent: '#334155', warm: '#b45309', background: '#e7eaee', light: true },
  { id: 'sand', label: 'Arena Industrial', accent: '#9a5b13', warm: '#0f766e', background: '#f3ebdd', light: true },
  { id: 'light', label: 'Blanco claro', accent: '#0f766e', warm: '#c2410c', background: '#f4f7f8', light: true },
]

export const THEME_OPTIONS: { id: ThemeMode; label: string; hint: string }[] = [
  { id: 'light', label: 'Claro', hint: 'Siempre claro' },
  { id: 'dark', label: 'Oscuro', hint: 'Siempre oscuro' },
  { id: 'auto', label: 'Automático según hora', hint: 'Claro de 6:00 a 18:00 y oscuro por la noche' },
  { id: 'system', label: 'Automático según dispositivo', hint: 'Sigue el tema de tu equipo' },
]

let currentPalette: PaletteId = 'cyan'
let currentLight: PaletteId = 'snow'
let currentTheme: ThemeMode | undefined

export function isLightPalette(id: PaletteId | undefined): boolean {
  return Boolean(PALETTES.find((item) => item.id === id)?.light)
}

export function isDaytime(now = new Date()): boolean {
  const hour = now.getHours()
  return hour >= 6 && hour < 18
}

export function resolveTheme(palette: PaletteId, theme: ThemeMode | undefined, now = new Date()): 'light' | 'dark' {
  if (theme === 'auto') return isDaytime(now) ? 'light' : 'dark'
  if (theme === 'system') return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  if (theme) return theme
  return isLightPalette(palette) ? 'light' : 'dark'
}

function paint(): void {
  const mode = resolveTheme(currentPalette, currentTheme)
  const light = isLightPalette(currentPalette)
  const palette = mode === 'light' ? (light ? currentPalette : currentLight) : light ? 'titanium' : currentPalette
  const root = document.documentElement
  root.dataset.palette = palette
  root.dataset.theme = mode
  root.style.colorScheme = mode
  root.classList.toggle('dark', mode === 'dark')
  const background = PALETTES.find((item) => item.id === palette)?.background ?? '#07090d'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background)
}

export function applyPalette(palette: PaletteId, lightPalette?: PaletteId): void {
  currentPalette = palette
  if (lightPalette && isLightPalette(lightPalette)) currentLight = lightPalette
  paint()
}

export function applyTheme(theme: ThemeMode | undefined): void {
  currentTheme = theme
  paint()
}

const THEME_KEY = 'ferrepos-theme'

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'auto' || value === 'system'
}

export function readStoredTheme(userId?: number): ThemeMode | undefined {
  if (!userId || typeof localStorage === 'undefined') return undefined
  const value = localStorage.getItem(`${THEME_KEY}-${userId}`)
  return isThemeMode(value) ? value : undefined
}

export function writeStoredTheme(userId: number | undefined, theme: ThemeMode | null | undefined): void {
  if (!userId || typeof localStorage === 'undefined') return
  if (!theme) localStorage.removeItem(`${THEME_KEY}-${userId}`)
  else localStorage.setItem(`${THEME_KEY}-${userId}`, theme)
}

export function preferredTheme(userId: number | undefined, userTheme: ThemeMode | undefined, storeTheme: ThemeMode | undefined): ThemeMode | undefined {
  return readStoredTheme(userId) ?? userTheme ?? storeTheme
}

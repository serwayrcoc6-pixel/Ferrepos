import type { SoundSettings } from '../types'

export type SoundEvent = 'sale' | 'purchase' | 'quote' | 'cashOpen' | 'cashClose' | 'scanOk' | 'scanMiss'

export const DEFAULT_SOUND_SETTINGS: SoundSettings = {
  enabled: true,
  volume: 0.7,
  sales: true,
  purchases: true,
  quotes: true,
  cash: true,
  scan: true,
}

const DEVICE_MUTE_KEY = 'ferrepos-device-sounds-muted'

let audioContext: AudioContext | null = null
let cachedSounds: SoundSettings = { ...DEFAULT_SOUND_SETTINGS }

export function normalizeSoundSettings(value?: Partial<SoundSettings> | null): SoundSettings {
  const source = value && typeof value === 'object' ? value : {}
  const volume = typeof source.volume === 'number' && Number.isFinite(source.volume) ? Math.min(1, Math.max(0, source.volume)) : DEFAULT_SOUND_SETTINGS.volume
  return {
    enabled: source.enabled !== false,
    volume,
    sales: source.sales !== false,
    purchases: source.purchases !== false,
    quotes: source.quotes !== false,
    cash: source.cash !== false,
    scan: source.scan !== false,
  }
}

export function rememberSoundSettings(value?: Partial<SoundSettings> | null): SoundSettings {
  cachedSounds = normalizeSoundSettings(value)
  return cachedSounds
}

export function isDeviceSoundsMuted(): boolean {
  try {
    return localStorage.getItem(DEVICE_MUTE_KEY) === '1'
  } catch {
    return false
  }
}

export function setDeviceSoundsMuted(muted: boolean): void {
  try {
    localStorage.setItem(DEVICE_MUTE_KEY, muted ? '1' : '0')
  } catch {
    // El silencio local queda solo en memoria si el navegador bloquea el almacenamiento.
  }
}

function eventEnabled(event: SoundEvent, sounds: SoundSettings): boolean {
  if (event === 'sale') return sounds.sales
  if (event === 'purchase') return sounds.purchases
  if (event === 'quote') return sounds.quotes
  if (event === 'cashOpen' || event === 'cashClose') return sounds.cash
  return sounds.scan
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!audioContext) audioContext = new Ctor()
  if (audioContext.state === 'suspended') void audioContext.resume()
  return audioContext
}

function tone(
  ctx: AudioContext,
  destination: AudioNode,
  frequency: number,
  start: number,
  duration: number,
  type: OscillatorType,
  peak: number,
): void {
  const oscillator = ctx.createOscillator()
  const gain = ctx.createGain()
  oscillator.type = type
  oscillator.frequency.setValueAtTime(frequency, start)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  oscillator.connect(gain)
  gain.connect(destination)
  oscillator.start(start)
  oscillator.stop(start + duration + 0.02)
}

function noiseBurst(ctx: AudioContext, destination: AudioNode, start: number, duration: number, peak: number): void {
  const frames = Math.max(1, Math.floor(ctx.sampleRate * duration))
  const buffer = ctx.createBuffer(1, frames, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let index = 0; index < frames; index += 1) data[index] = (Math.random() * 2 - 1) * (1 - index / frames)
  const source = ctx.createBufferSource()
  const filter = ctx.createBiquadFilter()
  const gain = ctx.createGain()
  source.buffer = buffer
  filter.type = 'highpass'
  filter.frequency.value = 1800
  gain.gain.setValueAtTime(peak, start)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  source.connect(filter)
  filter.connect(gain)
  gain.connect(destination)
  source.start(start)
  source.stop(start + duration + 0.02)
}

function renderEvent(ctx: AudioContext, event: SoundEvent, volume: number): void {
  const master = ctx.createGain()
  master.gain.value = Math.max(0.0001, volume)
  master.connect(ctx.destination)
  const now = ctx.currentTime + 0.01

  if (event === 'sale') {
    noiseBurst(ctx, master, now, 0.045, 0.18)
    tone(ctx, master, 988, now + 0.02, 0.09, 'triangle', 0.28)
    tone(ctx, master, 1319, now + 0.11, 0.14, 'triangle', 0.32)
    tone(ctx, master, 1760, now + 0.2, 0.18, 'sine', 0.22)
    return
  }
  if (event === 'purchase') {
    tone(ctx, master, 196, now, 0.16, 'sine', 0.34)
    tone(ctx, master, 247, now + 0.12, 0.22, 'triangle', 0.3)
    return
  }
  if (event === 'quote') {
    tone(ctx, master, 784, now, 0.08, 'sine', 0.2)
    tone(ctx, master, 988, now + 0.1, 0.1, 'sine', 0.18)
    return
  }
  if (event === 'cashOpen') {
    tone(ctx, master, 523, now, 0.16, 'sine', 0.22)
    tone(ctx, master, 659, now + 0.08, 0.16, 'sine', 0.22)
    tone(ctx, master, 784, now + 0.16, 0.22, 'triangle', 0.24)
    return
  }
  if (event === 'cashClose') {
    tone(ctx, master, 784, now, 0.14, 'triangle', 0.22)
    tone(ctx, master, 659, now + 0.1, 0.14, 'sine', 0.2)
    tone(ctx, master, 523, now + 0.2, 0.24, 'sine', 0.22)
    return
  }
  if (event === 'scanOk') {
    tone(ctx, master, 1860, now, 0.055, 'square', 0.16)
    return
  }
  tone(ctx, master, 164, now, 0.11, 'triangle', 0.28)
}

export function playPosSound(event: SoundEvent, options?: { preview?: boolean; sounds?: Partial<SoundSettings> | null }): void {
  const sounds = normalizeSoundSettings(options?.sounds ?? cachedSounds)
  if (isDeviceSoundsMuted()) return
  if (!sounds.enabled || sounds.volume <= 0) return
  if (!options?.preview && !eventEnabled(event, sounds)) return
  const ctx = getAudioContext()
  if (!ctx) return
  try {
    renderEvent(ctx, event, sounds.volume)
  } catch {
    // Un fallo de audio no debe interrumpir la venta ni el escaneo.
  }
}

export async function playPosSoundFromSettings(event: SoundEvent, options?: { preview?: boolean }): Promise<void> {
  try {
    const { getSettings } = await import('../db/database')
    const settings = await getSettings()
    rememberSoundSettings(settings.sounds)
    playPosSound(event, { preview: options?.preview, sounds: settings.sounds })
  } catch {
    playPosSound(event, options)
  }
}

import { useObjectUrl } from '../hooks/useObjectUrl'
import type { StoredImage } from '../lib/storedImage'
import type { AppSettings } from '../types'

export function brandLogo(settings?: Pick<AppSettings, 'logo' | 'logoLight'> | null, light = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light'): StoredImage | undefined {
  if (light) return settings?.logoLight || settings?.logo
  return settings?.logo
}

export function StoreLogo({ logo, name, className = 'h-10 w-10', fallback = false, thermal = false }: { logo?: StoredImage; name: string; className?: string; fallback?: boolean; thermal?: boolean }) {
  const url = useObjectUrl(logo)
  if (url) return <img src={url} alt={name} className={`${className} rounded-xl ${thermal ? 'object-contain bg-white' : 'object-cover'}`} style={thermal ? { imageRendering: 'auto' } : undefined} />
  if (!fallback) return null
  const letter = (name.trim()[0] || 'F').toUpperCase()
  return (
    <span className={`${className} grid place-items-center rounded-xl bg-cyan-400/20 text-sm font-semibold text-cyan-200`} aria-hidden="true">
      {letter}
    </span>
  )
}

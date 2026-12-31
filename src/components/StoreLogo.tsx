import { useObjectUrl } from '../hooks/useObjectUrl'

export function StoreLogo({ logo, name, className = 'h-10 w-10', fallback = false }: { logo?: Blob; name: string; className?: string; fallback?: boolean }) {
  const url = useObjectUrl(logo)
  if (url) return <img src={url} alt={name} className={`${className} rounded-xl object-cover`} />
  if (!fallback) return null
  const letter = (name.trim()[0] || 'F').toUpperCase()
  return (
    <span className={`${className} grid place-items-center rounded-xl bg-cyan-400/20 text-sm font-semibold text-cyan-200`} aria-hidden="true">
      {letter}
    </span>
  )
}

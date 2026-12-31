import { useObjectUrl } from '../hooks/useObjectUrl'

export function StoreLogo({ logo, name, className = 'h-10 w-10' }: { logo?: Blob; name: string; className?: string }) {
  const url = useObjectUrl(logo)
  if (!url) return null
  return <img src={url} alt={name} className={`${className} rounded-xl object-cover`} />
}

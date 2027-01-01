import { Package } from 'lucide-react'
import { useObjectUrl } from '../hooks/useObjectUrl'
import type { StoredImage } from '../lib/storedImage'

interface ProductThumbProps {
  photo?: StoredImage
  name: string
  className?: string
}

export function ProductThumb({ photo, name, className = 'h-12 w-12' }: ProductThumbProps) {
  const url = useObjectUrl(photo)

  if (url) {
    return (
      <img
        src={url}
        alt={name}
        className={`${className} rounded-xl object-cover ring-1 ring-white/10`}
      />
    )
  }

  return (
    <div
      className={`${className} grid place-items-center rounded-xl bg-cyan-400/10 text-cyan-300 ring-1 ring-cyan-400/20`}
      aria-hidden="true"
    >
      <Package className="h-5 w-5" />
    </div>
  )
}

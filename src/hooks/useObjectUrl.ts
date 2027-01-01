import { useEffect, useState } from 'react'
import { imageSrc, type StoredImage } from '../lib/storedImage'

export function useObjectUrl(image?: StoredImage | null): string | null {
  const [url, setUrl] = useState<string | null>(() => imageSrc(image) ?? (typeof image === 'string' ? image : null))

  useEffect(() => {
    if (!image) {
      setUrl(null)
      return
    }
    if (typeof image === 'string') {
      setUrl(image)
      return
    }
    const next = URL.createObjectURL(image)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [image])

  return url
}

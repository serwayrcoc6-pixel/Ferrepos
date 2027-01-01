export type StoredImage = string | Blob

export function isImageUrl(value: unknown): value is string {
  return typeof value === 'string' && (/^data:image\//i.test(value) || /^https?:\/\//i.test(value) || value.startsWith('blob:'))
}

export function imageSrc(image?: StoredImage | null): string | null {
  if (!image) return null
  if (typeof image === 'string') return image || null
  return null
}

export function storedImageBytes(image?: StoredImage | null): number {
  if (!image) return 0
  if (typeof image === 'string') {
    const comma = image.indexOf(',')
    if (comma < 0) return image.length
    return Math.max(0, Math.round((image.length - comma - 1) * 0.75))
  }
  return image.size
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return `data:${blob.type || 'image/webp'};base64,${btoa(binary)}`
}

export async function toStoredImage(value: unknown): Promise<string | undefined> {
  if (value == null || value === '') return undefined
  if (typeof value === 'string') return value
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    try {
      return await blobToDataUrl(value)
    } catch {
      return undefined
    }
  }
  return undefined
}

export async function storedImageToBlob(image?: StoredImage | null): Promise<Blob | undefined> {
  if (!image) return undefined
  if (typeof image !== 'string') return image
  try {
    const response = await fetch(image)
    return await response.blob()
  } catch {
    return undefined
  }
}

export async function sanitizeStoredImages<T>(value: T): Promise<T> {
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    return (await toStoredImage(value)) as T
  }
  if (Array.isArray(value)) {
    return (await Promise.all(value.map((item) => sanitizeStoredImages(item)))) as T
  }
  if (value && typeof value === 'object') {
    const entries = await Promise.all(
      Object.entries(value as Record<string, unknown>).map(async ([key, item]) => [key, await sanitizeStoredImages(item)]),
    )
    return Object.fromEntries(entries) as T
  }
  return value
}

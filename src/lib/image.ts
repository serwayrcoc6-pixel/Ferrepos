import imageCompression from 'browser-image-compression'

const MAX_BYTES = 40 * 1024
const MAX_SIDE = 400

export interface CompressedPhoto {
  blob: Blob
  bytes: number
  type: string
}

export async function compressProductPhoto(file: File): Promise<CompressedPhoto> {
  if (!file.type.startsWith('image/')) {
    throw new Error('El archivo seleccionado no es una imagen.')
  }

  let quality = 0.84
  let side = MAX_SIDE
  let blob: Blob | null = null

  for (let attempt = 0; attempt < 7; attempt += 1) {
    const compressed = await imageCompression(file, {
      maxSizeMB: 0.039,
      maxWidthOrHeight: side,
      useWebWorker: true,
      fileType: 'image/webp',
      initialQuality: quality,
    })
    blob = compressed
    if (compressed.size <= MAX_BYTES) break
    quality = Math.max(0.4, quality - 0.1)
    side = Math.max(240, side - 32)
  }

  if (!blob || blob.size > MAX_BYTES) {
    throw new Error('No se pudo dejar la foto por debajo de 40 KB. Prueba con otra imagen.')
  }

  const type = blob.type || 'image/webp'
  return { blob, bytes: blob.size, type }
}

export async function compressLogo(file: File): Promise<CompressedPhoto> {
  if (!file.type.startsWith('image/')) {
    throw new Error('El logotipo debe ser una imagen.')
  }
  const compressed = await imageCompression(file, {
    maxSizeMB: 0.08,
    maxWidthOrHeight: 512,
    useWebWorker: true,
    fileType: 'image/webp',
    initialQuality: 0.86,
  })
  return { blob: compressed, bytes: compressed.size, type: compressed.type || 'image/webp' }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

export async function compressPromoImage(file: File): Promise<CompressedPhoto> {
  if (!file.type.startsWith('image/')) throw new Error('El archivo seleccionado no es una imagen.')
  const compressed = await imageCompression(file, {
    maxSizeMB: 0.15,
    maxWidthOrHeight: 1000,
    useWebWorker: true,
    fileType: 'image/webp',
    initialQuality: 0.82,
  })
  if (compressed.type !== 'image/webp') throw new Error('Este navegador no pudo convertir la imagen a WebP.')
  return { blob: compressed, bytes: compressed.size, type: compressed.type }
}

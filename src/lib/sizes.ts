import type { AppSettings, Product, SizeGroup } from '../types'

export const DEFAULT_SIZE_GROUPS: SizeGroup[] = [
  { id: 'ropa', name: 'Ropa y guantes', sizes: ['S', 'M', 'L', 'XL'], active: true },
  { id: 'calzado', name: 'Calzado', sizes: ['38', '39', '40', '41', '42', '43', '44'], active: true },
]

export function sizeGroups(settings?: Pick<AppSettings, 'sizeGroups'> | null): SizeGroup[] {
  return Array.isArray(settings?.sizeGroups) ? settings.sizeGroups : DEFAULT_SIZE_GROUPS
}

export function parseSizes(raw: string): string[] {
  const out: string[] = []
  for (const token of raw.split(/[,;\n]/).map((item) => item.trim()).filter(Boolean)) {
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(token)
    const values = range && Number(range[2]) >= Number(range[1]) && Number(range[2]) - Number(range[1]) <= 60
      ? Array.from({ length: Number(range[2]) - Number(range[1]) + 1 }, (_, i) => String(Number(range[1]) + i))
      : [token]
    for (const value of values) if (!out.some((item) => item.toLowerCase() === value.toLowerCase())) out.push(value)
  }
  return out
}

export function productLabel(product: Pick<Product, 'name' | 'size'>): string {
  return product.size ? `${product.name} · Talla ${product.size}` : product.name
}

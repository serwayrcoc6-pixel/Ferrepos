import type { PriceMode, Product } from '../types'

export function wholesaleAvailable(product: Product): boolean {
  return product.wholesalePrice > 0 && product.wholesaleMinQty > 0
}

export function resolveLinePrice(
  product: Product,
  qty: number,
  mode?: PriceMode,
  manual = false,
): { unitPrice: number; priceMode: PriceMode } {
  if (mode === 'wholesale' && product.wholesalePrice > 0 && (manual || qty >= product.wholesaleMinQty)) {
    return { unitPrice: product.wholesalePrice, priceMode: 'wholesale' }
  }
  if (manual && mode === 'public') {
    return { unitPrice: product.salePrice, priceMode: 'public' }
  }
  if (wholesaleAvailable(product) && qty >= product.wholesaleMinQty) {
    return { unitPrice: product.wholesalePrice, priceMode: 'wholesale' }
  }
  return { unitPrice: product.salePrice, priceMode: 'public' }
}

export function defaultQuoteUnit(product: Product): string {
  const unit = product.unit && product.unit !== 'Caja' ? product.unit : 'Unidad'
  if (unit === 'Libra') return 'Libras'
  if (unit === 'Metro') return 'Metros'
  return unit
}

export function quoteUnitOptions(product: Product, units: string[]): string[] {
  const base = defaultQuoteUnit(product)
  const options = [...new Set(units.map((unit) => (unit === 'Libra' ? 'Libras' : unit === 'Metro' ? 'Metros' : unit)))]
  return options.includes(base) ? options : [base, ...options]
}

export function hasBoxPrice(product: Product): boolean {
  return (product.packSize ?? 0) > 1 && (product.packPrice ?? 0) > 0
}

export function priceQuoteLine(product: Product, qty: number, unit: string, mode?: PriceMode, manual = false) {
  if (unit === 'Caja') {
    if (!hasBoxPrice(product)) throw new Error(`${product.name} no tiene precio por caja. Configúralo en Inventario.`)
    return { unitPrice: product.packPrice ?? 0, priceMode: 'pack' as PriceMode, saleUnit: 'pack' as const, packSize: product.packSize, baseQty: qty * (product.packSize ?? 1), unitLabel: 'Caja', priceManual: false }
  }
  const priced = resolveLinePrice(product, qty, mode, manual || mode === 'wholesale')
  return { ...priced, saleUnit: 'unit' as const, packSize: undefined, baseQty: qty, unitLabel: unit, priceManual: true }
}

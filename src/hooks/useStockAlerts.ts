import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { db } from '../db/database'
import { productStatus } from '../db/operations'

export type StockStatus = ReturnType<typeof productStatus>

export const STATUS_META: Record<StockStatus, { label: string; className: string }> = {
  Activo: { label: 'Activo / Stock óptimo', className: 'status-ok' },
  'Stock bajo': { label: 'Stock bajo / Casi agotado', className: 'status-low' },
  Agotado: { label: 'Agotado', className: 'status-out' },
}

export function useStockAlerts() {
  const products = useLiveQuery(() => db.products.toArray(), [], [])
  return useMemo(() => {
    const alerts = (products ?? [])
      .filter((product) => productStatus(product) !== 'Activo')
      .sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name, 'es'))
    const out = alerts.filter((product) => product.stock <= 0).length
    return { alerts, out, low: alerts.length - out }
  }, [products])
}

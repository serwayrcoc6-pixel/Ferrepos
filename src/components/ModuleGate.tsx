import { useLiveQuery } from 'dexie-react-hooks'
import { Navigate } from 'react-router-dom'
import { useSession } from '../context/SessionContext'
import { getSettings } from '../db/database'
import { firstAllowedPath } from '../lib/accessCatalog'
import type { ModuleFlags } from '../types'
import type { ReactNode } from 'react'

export function ModuleGate({ module, children }: { module: keyof ModuleFlags; children: ReactNode }) {
  const session = useSession()
  const settings = useLiveQuery(() => getSettings())
  if (!settings) return null
  const reportsOff = (module === 'reportSummary' || module.startsWith('report')) && settings.modules.reports === false
  const warehouseOff = module === 'warehouses' && settings.modules.multiWarehouse === false
  if (settings.modules[module] === false || reportsOff || warehouseOff) {
    const next = firstAllowedPath(session.can, settings.modules)
    return <Navigate to={next} replace />
  }
  return children
}

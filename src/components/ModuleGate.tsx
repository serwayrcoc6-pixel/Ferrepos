import { useLiveQuery } from 'dexie-react-hooks'
import { Navigate } from 'react-router-dom'
import { getSettings } from '../db/database'
import type { ModuleFlags } from '../types'
import type { ReactNode } from 'react'

export function ModuleGate({ module, children }: { module: keyof ModuleFlags; children: ReactNode }) {
  const settings = useLiveQuery(() => getSettings())
  if (!settings) return null
  if (settings.modules[module] === false) return <Navigate to="/" replace />
  return children
}

import { useLiveQuery } from 'dexie-react-hooks'
import { Navigate } from 'react-router-dom'
import { useSession } from '../context/SessionContext'
import { getSettings } from '../db/database'
import { firstAllowedPath } from '../lib/accessCatalog'
import type { Permission } from '../types'
import type { ReactNode } from 'react'

export function RequirePermission({
  permission,
  adminOnly = false,
  orPermission,
  anyOf,
  children,
}: {
  permission?: Permission
  adminOnly?: boolean
  orPermission?: Permission
  anyOf?: Permission[]
  children: ReactNode
}) {
  const session = useSession()
  const settings = useLiveQuery(() => getSettings())
  const fallback = firstAllowedPath(session.can, settings?.modules)
  const allowedOr = Boolean(orPermission && session.can(orPermission))
  if (adminOnly && !session.admin && !allowedOr) return <Navigate to={fallback} replace />
  if (anyOf?.length && !anyOf.some((item) => session.can(item)) && !allowedOr) return <Navigate to={fallback} replace />
  if (permission && !session.can(permission) && !allowedOr) return <Navigate to={fallback} replace />
  return children
}

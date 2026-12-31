import { Navigate } from 'react-router-dom'
import { useSession } from '../context/SessionContext'
import type { Permission } from '../types'
import type { ReactNode } from 'react'

export function RequirePermission({
  permission,
  adminOnly = false,
  orPermission,
  children,
}: {
  permission?: Permission
  adminOnly?: boolean
  orPermission?: Permission
  children: ReactNode
}) {
  const session = useSession()
  if (adminOnly && !session.admin && !(orPermission && session.can(orPermission))) return <Navigate to="/" replace />
  if (permission && !session.can(permission)) return <Navigate to="/" replace />
  return children
}

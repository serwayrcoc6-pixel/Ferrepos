import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import { syncPending } from '../db/sync'
import { activateDeviceAccess, completePasswordChange, createInitialAdmin, loginWithPasswordAndPin, loginWithPin, loginWithQuickPin, loginWithUserId, prepareCloudAccess, unlockWithPin } from '../db/admin'
import { endSession, restoreSession, setActor, startSession } from '../lib/access'
import { can, effectivePermissions, isAdmin, PERMISSIONS_VERSION, RESET_PERMISSION } from '../lib/auth'
import { EMPLOYEE_PERMISSIONS, type AppUser, type Permission, type StaffRole } from '../types'

const ROLE_KEY = 'ferrepos-active-role'

export interface ActiveRoleOption {
  key: string
  label: string
  permissions: Permission[]
}

interface SessionValue {
  user: AppUser | null
  loading: boolean
  login: (username: string, pin: string) => Promise<void>
  loginUser: (userId: number, pin: string) => Promise<void>
  loginQuickPin: (pin: string) => Promise<void>
  createAdmin: (input: { name: string; username: string; phone: string; email: string; pin: string; password: string; confirmPassword: string }) => Promise<void>
  loginCloud: (email: string) => Promise<{ email: string; userId?: number; needsPinSetup: boolean }>
  loginPasswordPin: (input: { login: string; password: string; pin: string }) => Promise<AppUser>
  completePasswordChange: (userId: number, password: string, confirm: string) => Promise<void>
  enterUser: (user: AppUser) => Promise<void>
  activateDevice: (input: { email: string; pin: string; confirm: string; name?: string; username?: string; phone?: string }) => Promise<void>
  logout: () => void
  locked: boolean
  lock: () => void
  unlock: (pin: string) => Promise<void>
  can: (permission: Permission) => boolean
  admin: boolean
  baseRole: string
  activeRole: string
  roleOptions: ActiveRoleOption[]
  switchRole: (key: string) => void
}

const SessionContext = createContext<SessionValue | null>(null)

function roleLabel(user: AppUser): string {
  return user.role === 'admin' ? 'Administrador' : user.roleName || 'Empleado'
}

function optionsFor(user: AppUser | null, roles: StaffRole[]): ActiveRoleOption[] {
  if (!user) return []
  const custom = (list: StaffRole[]) => list.map((role) => ({ key: String(role.id), label: role.name, permissions: effectivePermissions(role) }))
  if (user.role === 'admin') {
    const reset = can(user, RESET_PERMISSION)
    const list = custom(roles).map((option) => (reset ? option : { ...option, permissions: option.permissions.filter((item) => item !== RESET_PERMISSION) }))
    return [{ key: 'employee', label: 'Empleado', permissions: [...EMPLOYEE_PERMISSIONS] }, ...list]
  }
  return custom(roles.filter((role) => role.id != null && role.id !== user.roleId && user.extraRoleIds?.includes(role.id)))
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<number | null>(null)
  const [locked, setLocked] = useState(false)
  const [booting, setBooting] = useState(true)
  const [roleKey, setRoleKey] = useState(() => sessionStorage.getItem(ROLE_KEY) ?? '')
  const liveSession = useLiveQuery(async () => {
    if (!userId) return { id: null as number | null, user: null as AppUser | null, roles: [] as StaffRole[] }
    return { id: userId, user: (await db.users.get(userId)) ?? null, roles: await db.roles.orderBy('name').toArray() }
  }, [userId])

  useEffect(() => {
    void restoreSession().then((user) => {
      setUserId(user?.id ?? null)
      setBooting(false)
    })
  }, [])

  const matched = liveSession != null && liveSession.id === userId
  const liveUser = matched ? liveSession.user : null
  const roles = matched ? liveSession.roles : undefined
  const roleOptions = useMemo(() => optionsFor(liveUser, roles ?? []), [liveUser, roles])
  const selected = roleOptions.find((option) => option.key === roleKey)
  const effective = useMemo<AppUser | null>(() => {
    if (!liveUser) return null
    if (!selected) return liveUser
    return { ...liveUser, role: 'employee', roleName: selected.label, permissions: selected.permissions, permissionsVersion: PERMISSIONS_VERSION }
  }, [liveUser, selected])

  useEffect(() => {
    if (!userId || !matched) return
    if (!effective || !effective.active) {
      sessionStorage.removeItem(ROLE_KEY)
      void endSession().then(() => setUserId(null))
      return
    }
    setActor(effective)
  }, [userId, matched, effective])

  const user = effective?.active ? effective : null
  const loading = booting || (userId != null && !matched)
  const baseRole = liveUser ? roleLabel(liveUser) : ''
  const activeRole = selected?.key ?? ''

  async function enter(next: AppUser) {
    if (!next.id) throw new Error('No se pudo iniciar sesión.')
    sessionStorage.removeItem(ROLE_KEY)
    setRoleKey('')
    setLocked(false)
    await startSession(next)
    setUserId(next.id)
  }

  const value = useMemo<SessionValue>(
    () => ({
      user,
      loading,
      admin: isAdmin(user),
      can: (permission) => can(user, permission),
      baseRole,
      activeRole,
      roleOptions,
      locked,
      switchRole: (key) => {
        if (key) sessionStorage.setItem(ROLE_KEY, key)
        else sessionStorage.removeItem(ROLE_KEY)
        setRoleKey(key)
      },
      login: async (username, pin) => {
        await enter(await loginWithPin(username, pin))
      },
      loginUser: async (id, pin) => {
        await enter(await loginWithUserId(id, pin))
      },
      loginQuickPin: async (pin) => {
        await enter(await loginWithQuickPin(pin))
      },
      createAdmin: async (input) => {
        await enter(await createInitialAdmin(input))
        void syncPending().catch(() => undefined)
      },
      loginCloud: async (email) => {
        const prepared = await prepareCloudAccess(email)
        return { email: prepared.email, userId: prepared.user?.id, needsPinSetup: prepared.needsPinSetup }
      },
      loginPasswordPin: async (input) => loginWithPasswordAndPin(input),
      completePasswordChange: async (userId, password, confirm) => {
        await enter(await completePasswordChange(userId, password, confirm))
        void syncPending().catch(() => undefined)
      },
      enterUser: async (next) => {
        await enter(next)
      },
      activateDevice: async (input) => {
        await enter(await activateDeviceAccess(input))
        void syncPending().catch(() => undefined)
      },
      logout: () => {
        sessionStorage.removeItem(ROLE_KEY)
        setRoleKey('')
        setLocked(false)
        void endSession().then(() => setUserId(null))
      },
      lock: () => {
        if (userId) setLocked(true)
      },
      unlock: async (pin) => {
        if (!userId) throw new Error('Inicia sesión para continuar.')
        await unlockWithPin(userId, pin)
        setLocked(false)
      },
    }),
    [user, loading, baseRole, activeRole, roleOptions, locked, userId],
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error('La sesión no está disponible.')
  return value
}

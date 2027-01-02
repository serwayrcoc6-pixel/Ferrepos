import { currentActor } from './access'

const KEY = 'ferrepos-employee-cloud'

export interface EmployeeCloudTicket {
  identifier: string
  password: string
  pin: string
  negocioId?: string
}

export function saveEmployeeTicket(ticket: EmployeeCloudTicket): void {
  const raw = JSON.stringify(ticket)
  sessionStorage.setItem(KEY, raw)
  localStorage.setItem(KEY, raw)
}

export function readEmployeeTicket(): EmployeeCloudTicket | null {
  try {
    const raw = sessionStorage.getItem(KEY) || localStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as EmployeeCloudTicket
    if (!parsed.identifier || !parsed.password || !parsed.pin) return null
    return parsed
  } catch {
    return null
  }
}

export function updateEmployeeTicketPassword(password: string): void {
  const current = readEmployeeTicket()
  if (!current || !password) return
  saveEmployeeTicket({ ...current, password })
}

export function updateEmployeeTicketPin(pin: string): void {
  const current = readEmployeeTicket()
  if (!current || !pin) return
  saveEmployeeTicket({ ...current, pin })
}

export function clearEmployeeTicket(): void {
  sessionStorage.removeItem(KEY)
  localStorage.removeItem(KEY)
}

export function ensureEmployeeCloudTicket(): EmployeeCloudTicket | null {
  const current = readEmployeeTicket()
  if (current) return current
  const actor = currentActor()
  if (!actor || actor.role === 'admin' || !actor.tempPassword || !actor.accessPin) return null
  const ticket = {
    identifier: (actor.email || actor.username).trim(),
    password: actor.tempPassword,
    pin: actor.accessPin,
    negocioId: actor.negocioId,
  }
  if (!ticket.identifier) return null
  saveEmployeeTicket(ticket)
  return ticket
}

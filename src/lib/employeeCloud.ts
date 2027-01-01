const KEY = 'ferrepos-employee-cloud'

export interface EmployeeCloudTicket {
  identifier: string
  password: string
  pin: string
  negocioId?: string
}

export function saveEmployeeTicket(ticket: EmployeeCloudTicket): void {
  sessionStorage.setItem(KEY, JSON.stringify(ticket))
}

export function readEmployeeTicket(): EmployeeCloudTicket | null {
  try {
    const raw = sessionStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as EmployeeCloudTicket
    if (!parsed.identifier || !parsed.password || !parsed.pin) return null
    return parsed
  } catch {
    return null
  }
}

export function clearEmployeeTicket(): void {
  sessionStorage.removeItem(KEY)
}

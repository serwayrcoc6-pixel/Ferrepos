import { assertAdmin, assertPermission, assertSignedIn } from '../lib/access'
import { can, isAdmin } from '../lib/auth'
import { toDateInput } from '../lib/dates'
import { stockFinance } from '../lib/finance'
import { roundMoney } from '../lib/money'
import { companyValue, daysBetween, overtimeBonus, partnerShares, payrollCode, payrollSettings, payrollStatus, reinvestedShares, salesBonusDue, salesBonusPayoutOf, vacationBalance, vacationRuleOf } from '../lib/payroll'
import type { AppUser, ExpenseMethod, LeaveKind, LeaveRequest, PayrollEmployee, PayrollPayment, PayrollSettings } from '../types'
import { db, enqueueSync, getOpenShift, getSettings } from './database'

const DATE = /^\d{4}-\d{2}-\d{2}$/

async function enabled() {
  const settings = await getSettings()
  if (!settings.modules.payroll) throw new Error('El módulo de Nómina está desactivado en Configuración.')
  return settings
}

function manager(action: 'adminCreate' | 'adminEdit' | 'adminPay' | 'adminDelete'): AppUser {
  assertPermission('payroll')
  return assertPermission(action)
}

export function canReviewLeave(user: AppUser | null): boolean {
  return isAdmin(user) || (can(user, 'payroll') && can(user, 'adminEdit'))
}

export async function savePayrollSettings(patch: Partial<PayrollSettings>): Promise<void> {
  manager('adminEdit')
  if (patch.partnersEnabled !== undefined || patch.companyValue !== undefined) assertAdmin()
  const settings = await enabled()
  const email = patch.adminEmail?.trim()
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Escribe un correo válido para el administrador.')
  if (patch.companyValue !== undefined && !(patch.companyValue >= 0)) throw new Error('El valor del negocio no puede ser negativo.')
  await db.settings.put({ ...settings, payroll: { ...payrollSettings(settings), ...patch, ...(patch.adminEmail !== undefined ? { adminEmail: email || undefined } : {}) } })
}

export async function savePayrollEmployee(input: Omit<PayrollEmployee, 'updatedAt' | 'startDate' | 'overtimeHours'>): Promise<void> {
  await enabled()
  const current = input.id ? await db.payrollEmployees.get(input.id) : input.userId ? await db.payrollEmployees.where('userId').equals(input.userId).first() : undefined
  if (input.id && !current) throw new Error('Este empleado ya no está en nómina.')
  manager(current ? 'adminEdit' : 'adminCreate')
  const userId = current ? current.userId : input.userId || undefined
  const user = userId ? await db.users.get(userId) : undefined
  if (userId && !user?.id && !current) throw new Error('Elige un empleado.')
  const userName = userId ? user?.name ?? current!.userName : input.userName.trim()
  const position = input.position?.trim() || undefined
  const phone = input.phone?.trim() || undefined
  const email = input.email?.trim() || undefined
  if (email && !/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(email)) throw new Error('Revisa el correo del empleado.')
  if (!userId) {
    if (!userName) throw new Error('Escribe el nombre completo del empleado.')
    if (!position) throw new Error('Escribe el cargo o puesto del empleado.')
    if (phone && !/^[\d\s()+.-]{5,25}$/.test(phone)) throw new Error('Revisa el teléfono del empleado.')
  }
  if (!(input.salary > 0)) throw new Error('El salario base debe ser mayor a cero.')
  const day = (value: number) => Number.isInteger(value) && value >= 1 && value <= 31
  if (input.frequency === 'weekly' && !(input.weekday >= 0 && input.weekday <= 6)) throw new Error('Elige el día de la semana en que se paga.')
  if (input.frequency !== 'weekly' && !day(input.payDay)) throw new Error('El día de pago debe estar entre 1 y 31.')
  if (input.frequency === 'biweekly' && (!day(input.secondPayDay) || input.secondPayDay <= input.payDay)) throw new Error('El segundo día de pago debe ser posterior al primero y estar entre 1 y 31.')
  if (!DATE.test(input.hireDate)) throw new Error('Indica la fecha de ingreso.')
  const vacationRule = vacationRuleOf(input)
  const vacationEvery = Math.max(1, Math.round(input.vacationEvery ?? 1))
  const vacationEarn = input.vacationEarn ?? (vacationRule === 'year' ? input.vacationDays : 1)
  if (input.vacationEnabled) {
    if (vacationRule === 'year' && !(input.vacationDays > 0 && input.vacationDays <= 365)) throw new Error('Indica los días de vacaciones por año.')
    if (vacationRule !== 'year' && !(vacationEvery >= 1 && vacationEvery <= 365)) throw new Error('Indica cada cuántos días o meses se acumulan las vacaciones.')
    if (vacationRule !== 'year' && !(vacationEarn > 0 && vacationEarn <= 365)) throw new Error('Indica cuántos días de descanso se acumulan.')
  }
  const salesBonusEnabled = Boolean(userId) && input.salesBonusEnabled
  const salesBonusPayout = salesBonusPayoutOf(input)
  if (salesBonusEnabled) {
    if (!(input.salesBonusValue > 0)) throw new Error('Indica el valor del bono por ventas.')
    if (input.salesBonusMode === 'percent' && input.salesBonusValue > 100) throw new Error('El bono por ventas no puede superar el 100%.')
    if (input.salesBonusMode === 'goal' && !(input.salesGoal > 0)) throw new Error('Indica la meta de ventas del bono.')
    if (salesBonusPayout === 'date' && !DATE.test(input.salesBonusDate ?? '')) throw new Error('Elige en el calendario la fecha de entrega del bono.')
  }
  if (input.overtimeEnabled && !(input.overtimeRate > 0)) throw new Error('Indica el pago por hora extra.')
  const today = toDateInput(Date.now())
  const scheduleChanged = current && (current.frequency !== input.frequency || current.weekday !== input.weekday || current.payDay !== input.payDay || current.secondPayDay !== input.secondPayDay || (!current.active && input.active))
  const record: PayrollEmployee = {
    ...input,
    id: current?.id,
    userId,
    userName,
    position,
    phone,
    email,
    salesBonusEnabled,
    vacationRule: input.vacationEnabled ? vacationRule : undefined,
    vacationEvery: input.vacationEnabled && vacationRule !== 'year' ? vacationEvery : undefined,
    vacationEarn: input.vacationEnabled && vacationRule !== 'year' ? vacationEarn : undefined,
    vacationDays: input.vacationEnabled && vacationRule !== 'year' ? vacationEarn : input.vacationDays,
    salesBonusPayout: salesBonusEnabled ? salesBonusPayout : undefined,
    salesBonusDate: salesBonusEnabled && salesBonusPayout === 'date' ? input.salesBonusDate : undefined,
    salary: roundMoney(input.salary),
    startDate: current && !scheduleChanged ? current.startDate : today,
    overtimeHours: input.overtimeEnabled ? current?.overtimeHours : undefined,
    updatedAt: Date.now(),
  }
  if (!current) delete record.id
  await db.payrollEmployees.put(record)
}

export async function deletePayrollEmployee(id: number): Promise<void> {
  manager('adminDelete')
  await db.payrollEmployees.delete(id)
}

export async function setOvertimeHours(id: number, hours: number): Promise<void> {
  manager('adminEdit')
  if (!(hours >= 0 && hours <= 744)) throw new Error('Revisa las horas extra.')
  const employee = await db.payrollEmployees.get(id)
  if (!employee?.id) throw new Error('Este empleado no tiene nómina configurada.')
  await db.payrollEmployees.update(employee.id, { overtimeHours: roundMoney(hours), updatedAt: Date.now() })
}

export async function payEmployee(input: { employeeId: number; payDate: string; overtimeHours: number; extraBonus: number; deductions: number; method: ExpenseMethod; note?: string }): Promise<PayrollPayment> {
  const actor = manager('adminPay')
  if (!(input.overtimeHours >= 0) || !(input.extraBonus >= 0) || !(input.deductions >= 0)) throw new Error('Las horas extra, bonos y deducciones no pueden ser negativos.')
  return db.transaction('rw', [db.settings, db.payrollEmployees, db.payrollPayments, db.sales, db.returns, db.cashMovements, db.shifts, db.users], async () => {
    await enabled()
    const employee = await db.payrollEmployees.get(input.employeeId)
    if (!employee?.id || !employee.active) throw new Error('Este empleado no tiene una nómina activa.')
    const history = employee.userId ? await db.payrollPayments.where('userId').equals(employee.userId).toArray() : await db.payrollPayments.where('employeeId').equals(employee.id).toArray()
    const status = payrollStatus(employee, history)
    if (status.payDate !== input.payDate) throw new Error('Este periodo de nómina ya fue pagado.')
    const sales = await db.sales.toArray()
    const returns = await db.returns.toArray()
    const due = salesBonusDue(employee, sales, returns, history, status.periodFrom, status.periodTo, status.payDate)
    const salesTotal = due.salesTotal
    const bonus = due.bonus
    const hours = employee.overtimeEnabled ? roundMoney(input.overtimeHours) : 0
    const overtime = overtimeBonus(employee, hours)
    const extraBonus = roundMoney(input.extraBonus)
    const deductions = roundMoney(input.deductions)
    const total = roundMoney(employee.salary + bonus + overtime + extraBonus - deductions)
    if (total <= 0) throw new Error('Las deducciones superan el pago de nómina.')
    const now = Date.now()
    const user = employee.userId ? await db.users.get(employee.userId) : undefined
    const payment: PayrollPayment = {
      kind: 'employee', employeeId: employee.id, userId: employee.userId, position: employee.position, name: user?.name ?? employee.userName, frequency: employee.frequency,
      payDate: status.payDate, periodFrom: status.periodFrom, periodTo: status.periodTo,
      base: employee.salary, salesTotal, salesBonus: bonus, overtimeHours: hours || undefined, overtimeBonus: overtime,
      extraBonus, deductions, total, method: input.method, note: input.note?.trim() || undefined, paidBy: actor.name, createdAt: now,
    }
    let shiftId = 0
    if (input.method === 'register') {
      const shift = await getOpenShift()
      if (!shift?.id) throw new Error('No hay una caja tuya abierta para pagar desde caja.')
      shiftId = shift.id
    }
    const id = await db.payrollPayments.add(payment)
    payment.id = id
    if (shiftId) {
      payment.expenseId = await db.cashMovements.add({ shiftId, kind: 'out', amount: total, concept: `Nómina ${payrollCode(id)}`, category: 'Otro', payee: payment.name, paymentMethod: input.method, receipt: payrollCode(id), payrollId: id, registeredBy: actor.name, createdAt: now, syncStatus: 'pending' })
      await db.payrollPayments.update(id, { expenseId: payment.expenseId })
    }
    await db.payrollEmployees.update(employee.id, { overtimeHours: undefined })
    return payment
  })
}

export async function confirmPayrollReceived(id: number): Promise<void> {
  const actor = assertSignedIn()
  await enabled()
  const payment = await db.payrollPayments.get(id)
  if (!payment?.id || payment.kind !== 'employee') throw new Error('Este pago de nómina ya no está disponible.')
  if (!actor.id || payment.userId !== actor.id) throw new Error('Solo puedes confirmar tus propios pagos.')
  if (payment.receivedAt) return
  await db.payrollPayments.update(payment.id, { receivedAt: Date.now(), receivedBy: actor.name })
  const { flushCloudSoon } = await import('./sync')
  flushCloudSoon()
}

export async function voidEmployeePayment(id: number): Promise<void> {
  manager('adminDelete')
  await db.transaction('rw', [db.payrollPayments, db.cashMovements, db.shifts], async () => {
    const payment = await db.payrollPayments.get(id)
    if (!payment) return
    if (payment.kind !== 'employee') throw new Error('Los movimientos de socios se corrigen desde Socios.')
    if (payment.expenseId) {
      const expense = await db.cashMovements.get(payment.expenseId)
      if (expense?.shiftId && (await db.shifts.get(expense.shiftId))?.status === 'closed') throw new Error('Este pago salió de una caja que ya está cerrada.')
      await db.cashMovements.delete(payment.expenseId)
    }
    await db.payrollPayments.delete(id)
  })
}

export async function setPartnerReinvest(partnerId: number, reinvest: boolean): Promise<void> {
  assertAdmin()
  await db.partners.update(partnerId, { reinvest, updatedAt: Date.now(), syncStatus: 'pending' })
  await enqueueSync('partners', partnerId, 'upsert')
}

export async function payPartner(input: { partnerId: number; amount: number; reinvest: boolean; from: string; to: string; method: ExpenseMethod; note?: string }): Promise<PayrollPayment> {
  assertAdmin()
  const actor = manager('adminPay')
  const amount = roundMoney(input.amount)
  if (!(amount > 0)) throw new Error('El monto debe ser mayor a cero.')
  if (!DATE.test(input.from) || !DATE.test(input.to) || input.from > input.to) throw new Error('Revisa el periodo de utilidades.')
  return db.transaction('rw', [db.settings, db.partners, db.capitalMoves, db.payrollPayments, db.products, db.syncQueue, db.meta], async () => {
    const settings = await enabled()
    const config = payrollSettings(settings)
    if (!settings.modules.partners || !config.partnersEnabled) throw new Error('La nómina de socios está desactivada.')
    const partners = await db.partners.toArray()
    const partner = partners.find((item) => item.id === input.partnerId)
    if (!partner?.id || !partner.active) throw new Error('Elige un socio activo.')
    const moves = await db.capitalMoves.toArray()
    const mode = settings.partnerShareMode ?? 'fixed'
    const before = partnerShares(partners, moves, mode).get(partner.id) ?? 0
    const now = Date.now()
    const move = { partnerId: partner.id, partnerName: partner.name, amount, kind: input.reinvest ? 'reinvest' as const : 'payout' as const, note: input.note?.trim() || `Nómina de socios ${input.from} a ${input.to}`, payrollFrom: input.from, payrollTo: input.to, createdAt: now, syncStatus: 'pending' as const }
    let after = before
    if (input.reinvest) {
      if (mode === 'capital') {
        after = partnerShares(partners, [...moves, move], mode).get(partner.id) ?? 0
      } else {
        const value = companyValue(settings, moves, stockFinance(await db.products.toArray()).invested)
        if (!(value > 0)) throw new Error('Indica el valor del negocio para calcular las nuevas acciones.')
        if (!(partners.filter((item) => item.active).reduce((sum, item) => sum + item.percent, 0) > 0)) throw new Error('Asigna porcentajes a los socios antes de reinvertir.')
        const next = reinvestedShares(partners, partner.id, amount, value)
        for (const [id, percent] of next) {
          await db.partners.update(id, { percent, updatedAt: now, syncStatus: 'pending' })
          await enqueueSync('partners', id, 'upsert')
        }
        after = next.get(partner.id) ?? before
        await db.settings.put({ ...settings, payroll: { ...config, companyValue: roundMoney(value + amount) } })
      }
    }
    const capitalMoveId = await db.capitalMoves.add(move)
    await db.partners.update(partner.id, { reinvest: input.reinvest })
    const payment: PayrollPayment = {
      kind: 'partner', partnerId: partner.id, name: partner.name, payDate: toDateInput(now), periodFrom: input.from, periodTo: input.to,
      base: amount, salesBonus: 0, overtimeBonus: 0, extraBonus: 0, deductions: 0, total: amount, method: input.method,
      note: input.note?.trim() || undefined, reinvested: input.reinvest, shareBefore: before, shareAfter: after, capitalMoveId, paidBy: actor.name, createdAt: now,
    }
    payment.id = await db.payrollPayments.add(payment)
    return payment
  })
}

export async function requestLeave(input: { kind: LeaveKind; from: string; to: string; reason: string }): Promise<number> {
  const user = assertSignedIn()
  await enabled()
  if (!DATE.test(input.from) || !DATE.test(input.to) || input.to < input.from) throw new Error('Elige en el calendario la fecha o el rango de días.')
  if (input.from < toDateInput(Date.now())) throw new Error('Elige una fecha de hoy en adelante.')
  const days = daysBetween(input.from, input.to)
  if (days > 90) throw new Error('Una solicitud puede abarcar hasta 90 días.')
  const reason = input.reason.trim()
  if (!reason) throw new Error('Escribe una nota o motivo para tu solicitud.')
  if (reason.length > 500) throw new Error('El motivo puede tener hasta 500 caracteres.')
  const own = await db.leaveRequests.where('userId').equals(user.id!).toArray()
  if (own.some((item) => (item.status === 'pending' || item.status === 'approved') && item.from <= input.to && item.to >= input.from)) throw new Error('Ya tienes una solicitud en esas fechas.')
  if (input.kind === 'vacation') {
    const employee = await db.payrollEmployees.where('userId').equals(user.id!).first()
    const balance = employee ? vacationBalance(employee, own) : null
    if (!balance) throw new Error('Tu nómina no tiene vacaciones activadas. Elige Descanso o Permiso.')
    if (days > balance.available - balance.pending) throw new Error(`Solo tienes ${Math.max(0, Math.round((balance.available - balance.pending) * 10) / 10)} días de vacaciones disponibles.`)
  }
  const request: LeaveRequest = { userId: user.id!, userName: user.name, kind: input.kind, from: input.from, to: input.to, days, reason, status: 'pending', createdAt: Date.now() }
  return db.leaveRequests.add(request)
}

export async function recordEmployeeLeave(employeeId: number, input: { kind: LeaveKind; from: string; to: string; reason: string }): Promise<void> {
  const actor = manager('adminEdit')
  await enabled()
  const employee = await db.payrollEmployees.get(employeeId)
  if (!employee?.id) throw new Error('Este empleado no tiene nómina configurada.')
  if (!DATE.test(input.from) || !DATE.test(input.to) || input.to < input.from) throw new Error('Revisa las fechas del descanso.')
  const days = daysBetween(input.from, input.to)
  if (days > 90) throw new Error('Un descanso puede abarcar hasta 90 días.')
  const own = (await db.leaveRequests.toArray()).filter((item) => employee.userId ? item.userId === employee.userId : item.employeeId === employee.id)
  if (own.some((item) => (item.status === 'pending' || item.status === 'approved') && item.from <= input.to && item.to >= input.from)) throw new Error('Este empleado ya tiene un descanso en esas fechas.')
  if (input.kind === 'vacation') {
    const balance = vacationBalance(employee, own)
    if (!balance) throw new Error('Este empleado no tiene vacaciones activadas.')
    if (days > balance.available - balance.pending) throw new Error(`Solo tiene ${Math.max(0, Math.round((balance.available - balance.pending) * 10) / 10)} días de vacaciones disponibles.`)
  }
  const now = Date.now()
  await db.leaveRequests.add({ userId: employee.userId, employeeId: employee.id, userName: employee.userName, kind: input.kind, from: input.from, to: input.to, days, reason: input.reason.trim() || 'Registrado por administración', status: 'approved', createdAt: now, reviewedBy: actor.name, reviewedAt: now, seen: true })
}

export async function reviewLeave(id: number, status: 'approved' | 'rejected', note?: string): Promise<void> {
  const actor = assertSignedIn()
  if (!canReviewLeave(actor)) throw new Error('No tienes permiso para revisar solicitudes.')
  const request = await db.leaveRequests.get(id)
  if (request?.status !== 'pending') throw new Error('Esta solicitud ya fue revisada.')
  if (request.userId === actor.id && !isAdmin(actor)) throw new Error('Otro administrador debe revisar tu propia solicitud.')
  await db.leaveRequests.update(id, { status, reviewedBy: actor.name, reviewedAt: Date.now(), reviewNote: note?.trim() || undefined, seen: request.userId === actor.id })
}

export async function cancelLeave(id: number): Promise<void> {
  const user = assertSignedIn()
  const request = await db.leaveRequests.get(id)
  if (!request || request.userId !== user.id) throw new Error('No puedes cancelar esta solicitud.')
  if (request.status !== 'pending') throw new Error('Solo puedes cancelar solicitudes pendientes.')
  await db.leaveRequests.update(id, { status: 'cancelled', seen: true })
}

export async function markLeaveSeen(): Promise<void> {
  const user = assertSignedIn()
  await db.leaveRequests.where('userId').equals(user.id!).filter((item) => (item.status === 'approved' || item.status === 'rejected') && !item.seen).modify({ seen: true })
}

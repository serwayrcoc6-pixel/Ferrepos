import type { AppSettings, AppUser, CapitalMove, LeaveRequest, Partner, PayFrequency, PayrollEmployee, PayrollPayment, PayrollSettings, Sale, SaleReturn, SalesBonusPayout, VacationRule } from '../types'
import { formatDate, fromDateInput, toDateInput } from './dates'
import { formatMoney, roundMoney } from './money'

export const DEFAULT_PAYROLL: PayrollSettings = { partnersEnabled: true }
export const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
export const PAYS_PER_YEAR: Record<PayFrequency, number> = { weekly: 52, biweekly: 24, monthly: 12 }
const DAY = 86_400_000

export function payrollSettings(settings?: Pick<AppSettings, 'payroll'> | null): PayrollSettings {
  return { ...DEFAULT_PAYROLL, ...settings?.payroll }
}

export function payrollCode(id?: number): string {
  return `NM-${String(id ?? 0).padStart(6, '0')}`
}

export function addDays(date: string, days: number): string {
  const value = new Date(fromDateInput(date))
  value.setDate(value.getDate() + days)
  return toDateInput(value.getTime())
}

export function daysBetween(from: string, to: string): number {
  return Math.round((fromDateInput(to) - fromDateInput(from)) / DAY) + 1
}

export function monthsCompleted(from: string, to: string): number {
  if (from > to) return 0
  const start = new Date(fromDateInput(from))
  const end = new Date(fromDateInput(to))
  let months = (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth())
  if (end.getDate() < start.getDate()) months -= 1
  return Math.max(0, months)
}

export function vacationRuleOf(employee: Pick<PayrollEmployee, 'vacationRule'>): VacationRule {
  return employee.vacationRule === 'days' || employee.vacationRule === 'months' ? employee.vacationRule : 'year'
}

export function salesBonusPayoutOf(employee: Pick<PayrollEmployee, 'salesBonusPayout'>): SalesBonusPayout {
  return employee.salesBonusPayout === 'year' || employee.salesBonusPayout === 'date' ? employee.salesBonusPayout : 'each'
}

export function vacationRuleLabel(employee: PayrollEmployee): string {
  const rule = vacationRuleOf(employee)
  if (rule === 'days') return `Cada ${employee.vacationEvery ?? 1} días trabajados acumula ${employee.vacationEarn ?? employee.vacationDays} día(s)`
  if (rule === 'months') return `Cada ${employee.vacationEvery ?? 1} mes(es) acumula ${employee.vacationEarn ?? 1} día(s)`
  return `${employee.vacationDays} al año`
}

export function salesBonusPayoutLabel(employee: PayrollEmployee, locale = 'es-MX'): string {
  const payout = salesBonusPayoutOf(employee)
  if (payout === 'year') return 'Bono a fin de año'
  if (payout === 'date') return employee.salesBonusDate ? `Bono el ${shortDate(employee.salesBonusDate, locale)}` : 'Bono en fecha específica'
  return 'Bono en cada pago'
}

export function shortDate(date: string, locale = 'es-MX'): string {
  return formatDate(fromDateInput(date), locale)
}

export function rangeLabel(from: string, to: string, locale = 'es-MX'): string {
  return from === to ? shortDate(from, locale) : `${shortDate(from, locale)} – ${shortDate(to, locale)}`
}

type Schedule = Pick<PayrollEmployee, 'frequency' | 'weekday' | 'payDay' | 'secondPayDay'>

function monthDay(year: number, month: number, day: number): string {
  const last = new Date(year, month + 1, 0).getDate()
  return toDateInput(new Date(year, month, Math.min(day, last)).getTime())
}

export function paydaysBetween(schedule: Schedule, from: string, to: string): string[] {
  if (from > to) return []
  const result: string[] = []
  if (schedule.frequency === 'weekly') {
    const offset = (schedule.weekday - new Date(fromDateInput(from)).getDay() + 7) % 7
    for (let day = addDays(from, offset); day <= to; day = addDays(day, 7)) result.push(day)
    return result
  }
  const days = schedule.frequency === 'biweekly' ? [schedule.payDay, schedule.secondPayDay] : [schedule.payDay]
  const cursor = new Date(fromDateInput(from))
  cursor.setDate(1)
  while (toDateInput(cursor.getTime()) <= to) {
    const dates = [...new Set(days.map((day) => monthDay(cursor.getFullYear(), cursor.getMonth(), day)))].sort()
    for (const date of dates) if (date >= from && date <= to) result.push(date)
    cursor.setMonth(cursor.getMonth() + 1)
  }
  return result
}

export function nextPayday(schedule: Schedule, after: string): string {
  return paydaysBetween(schedule, addDays(after, 1), addDays(after, 62))[0] ?? addDays(after, 30)
}

export function previousPayday(schedule: Schedule, before: string): string {
  return paydaysBetween(schedule, addDays(before, -62), addDays(before, -1)).at(-1) ?? addDays(before, -30)
}

export function scheduleLabel(schedule: Schedule): string {
  if (schedule.frequency === 'weekly') return `Cada ${WEEKDAYS[schedule.weekday].toLowerCase()}`
  if (schedule.frequency === 'biweekly') return `Días ${schedule.payDay} y ${schedule.secondPayDay} de cada mes`
  return `Día ${schedule.payDay} de cada mes`
}

export function annualSalary(employee: Pick<PayrollEmployee, 'salary' | 'frequency'>): number {
  return roundMoney(employee.salary * PAYS_PER_YEAR[employee.frequency])
}

export function paymentOwner(payment: PayrollPayment): string {
  if (payment.kind === 'partner') return `partner:${payment.partnerId}`
  return payment.userId ? `user:${payment.userId}` : `employee:${payment.employeeId}`
}

export function isPaymentOf(payment: PayrollPayment, employee: Pick<PayrollEmployee, 'id' | 'userId'>): boolean {
  if (payment.kind !== 'employee') return false
  if (employee.userId) return payment.userId === employee.userId
  return payment.employeeId != null && payment.employeeId === employee.id
}

export function payrollStatus(employee: PayrollEmployee, payments: PayrollPayment[], today = toDateInput(Date.now())) {
  const paid = payments.filter((item) => isPaymentOf(item, employee)).map((item) => item.payDate).sort()
  const last = paid.at(-1)
  const start = last && last >= employee.startDate ? addDays(last, 1) : employee.startDate
  const due = employee.active ? paydaysBetween(employee, start, today) : []
  const payDate = due[0] ?? nextPayday(employee, today)
  const previous = previousPayday(employee, payDate)
  const periodFrom = addDays(last && last > previous ? last : previous, 1)
  return { due, payDate, periodFrom, periodTo: payDate, overdue: due.length > 0 && due[0] < today }
}

export function employeeSales(employee: Pick<PayrollEmployee, 'userId' | 'userName'>, sales: Sale[], returns: SaleReturn[], from: string, to: string): number {
  if (!employee.userId) return 0
  const start = fromDateInput(from)
  const end = fromDateInput(to, true)
  const own = sales.filter((sale) => sale.createdAt >= start && sale.createdAt <= end && (sale.cashierId ? sale.cashierId === employee.userId : sale.cashierName === employee.userName))
  const ids = new Set(own.map((sale) => sale.id))
  const refunded = returns.filter((item) => ids.has(item.saleId)).reduce((sum, item) => sum + item.total, 0)
  return roundMoney(Math.max(0, own.reduce((sum, sale) => sum + sale.total, 0) - refunded))
}

export function salesBonus(employee: PayrollEmployee, salesTotal: number): number {
  if (!employee.salesBonusEnabled || salesTotal <= 0) return 0
  if (employee.salesBonusMode === 'goal') return employee.salesGoal > 0 && salesTotal >= employee.salesGoal ? roundMoney(employee.salesBonusValue) : 0
  return roundMoney(salesTotal * employee.salesBonusValue / 100)
}

export function salesBonusDue(employee: PayrollEmployee, sales: Sale[], returns: SaleReturn[], payments: PayrollPayment[], periodFrom: string, periodTo: string, payDate: string) {
  const periodSales = employeeSales(employee, sales, returns, periodFrom, periodTo)
  if (!employee.salesBonusEnabled) return { salesTotal: periodSales, bonus: 0, note: '' }
  const payout = salesBonusPayoutOf(employee)
  if (payout === 'each') return { salesTotal: periodSales, bonus: salesBonus(employee, periodSales), note: '' }
  const year = payDate.slice(0, 4)
  const yearStart = `${year}-01-01`
  const own = payments.filter((item) => isPaymentOf(item, employee))
  if (payout === 'year') {
    const salesTotal = employeeSales(employee, sales, returns, yearStart, periodTo)
    const paidThisYear = own.filter((item) => item.payDate.startsWith(year) && item.salesBonus > 0).reduce((sum, item) => sum + item.salesBonus, 0)
    const lastDecember = paydaysBetween(employee, `${year}-12-01`, `${year}-12-31`).at(-1)
    if (!lastDecember || payDate !== lastDecember || paidThisYear > 0) {
      return { salesTotal: periodSales, bonus: 0, note: 'El bono por ventas se acumula y se entrega a fin de año.' }
    }
    return { salesTotal, bonus: Math.max(0, roundMoney(salesBonus(employee, salesTotal) - paidThisYear)), note: 'Bono por ventas del año.' }
  }
  const due = employee.salesBonusDate
  if (!due) return { salesTotal: periodSales, bonus: 0, note: 'Falta la fecha de entrega del bono.' }
  const already = own.some((item) => item.salesBonus > 0 && item.payDate >= due)
  if (payDate < due || already) return { salesTotal: periodSales, bonus: 0, note: `El bono por ventas se entrega el ${shortDate(due)}.` }
  const lastBonus = own.filter((item) => item.salesBonus > 0).map((item) => item.payDate).sort().at(-1)
  const from = lastBonus ? addDays(lastBonus, 1) : (employee.startDate && employee.startDate < due ? employee.startDate : yearStart)
  const to = due < periodTo ? due : periodTo
  const salesTotal = employeeSales(employee, sales, returns, from, to)
  return { salesTotal, bonus: salesBonus(employee, salesTotal), note: `Bono por ventas hasta el ${shortDate(due)}.` }
}

export function overtimeBonus(employee: PayrollEmployee, hours: number): number {
  return employee.overtimeEnabled && hours > 0 ? roundMoney(hours * employee.overtimeRate) : 0
}

export function bonusLabel(employee: PayrollEmployee, money: (value: number) => string): string {
  const parts: string[] = []
  if (employee.salesBonusEnabled) parts.push(`${employee.salesBonusMode === 'goal' ? `${money(employee.salesBonusValue)} al vender ${money(employee.salesGoal)}` : `${employee.salesBonusValue}% de sus ventas`} · ${salesBonusPayoutLabel(employee)}`)
  if (employee.overtimeEnabled) parts.push(`${money(employee.overtimeRate)} por hora extra`)
  return parts.join(' · ') || 'Sin bonos'
}

export function vacationBalance(employee: PayrollEmployee, requests: LeaveRequest[], today = toDateInput(Date.now())) {
  if (!employee.vacationEnabled) return null
  const worked = employee.hireDate > today ? 0 : daysBetween(employee.hireDate, today)
  const rule = vacationRuleOf(employee)
  let accrued = Math.round((worked / 365) * employee.vacationDays * 10) / 10
  if (rule === 'days') {
    const every = Math.max(1, employee.vacationEvery ?? 1)
    const earn = employee.vacationEarn ?? employee.vacationDays
    accrued = Math.floor(worked / every) * earn
  } else if (rule === 'months') {
    const every = Math.max(1, employee.vacationEvery ?? 1)
    const earn = employee.vacationEarn ?? 1
    accrued = Math.floor(monthsCompleted(employee.hireDate, today) / every) * earn
  }
  const own = requests.filter((item) => employee.userId ? item.userId === employee.userId : item.employeeId != null && item.employeeId === employee.id)
  const used = own.filter((item) => item.kind === 'vacation' && item.status === 'approved').reduce((sum, item) => sum + item.days, 0)
  const pending = own.filter((item) => item.kind === 'vacation' && item.status === 'pending').reduce((sum, item) => sum + item.days, 0)
  return { perYear: employee.vacationDays, accrued, used, pending, available: Math.round((accrued - used) * 10) / 10, ruleLabel: vacationRuleLabel(employee) }
}

export function paymentLines(payment: PayrollPayment): [string, number][] {
  if (payment.kind === 'partner') return [[payment.reinvested ? 'Utilidad reinvertida' : 'Retiro de utilidades', payment.total]]
  const lines: [string, number][] = [['Salario base', payment.base]]
  if (payment.salesBonus) lines.push(['Bono por ventas', payment.salesBonus])
  if (payment.overtimeBonus) lines.push([`Horas extra (${payment.overtimeHours ?? 0} h)`, payment.overtimeBonus])
  if (payment.extraBonus) lines.push(['Bono adicional', payment.extraBonus])
  if (payment.deductions) lines.push(['Deducciones', -payment.deductions])
  return lines
}

export function totalBonus(payment: PayrollPayment): number {
  return roundMoney(payment.salesBonus + payment.overtimeBonus + payment.extraBonus)
}

export function payrollTotals(payments: PayrollPayment[]) {
  const sum = (list: PayrollPayment[]) => roundMoney(list.reduce((total, item) => total + item.total, 0))
  const employees = payments.filter((item) => item.kind === 'employee')
  const withdrawn = payments.filter((item) => item.kind === 'partner' && !item.reinvested)
  const reinvested = payments.filter((item) => item.kind === 'partner' && item.reinvested)
  return {
    employees: sum(employees), employeeCount: employees.length,
    bonuses: roundMoney(employees.reduce((total, item) => total + totalBonus(item), 0)),
    withdrawn: sum(withdrawn), withdrawnCount: withdrawn.length,
    reinvested: sum(reinvested), reinvestedCount: reinvested.length,
  }
}

export function profitMoveInPeriod(move: CapitalMove, from: string, to: string): boolean {
  if (move.kind !== 'payout' && move.kind !== 'reinvest') return false
  const start = move.periodFrom ?? move.payrollFrom
  const end = move.periodTo ?? move.payrollTo
  if (start && end) return start <= to && end >= from
  const day = toDateInput(move.createdAt)
  return day >= from && day <= to
}

export function partnerCapital(moves: CapitalMove[]): Map<number, number> {
  const map = new Map<number, number>()
  for (const move of moves) {
    const kind = move.kind ?? 'merchandise'
    if (kind === 'payout') continue
    map.set(move.partnerId, roundMoney((map.get(move.partnerId) ?? 0) + (kind === 'withdrawal' ? -move.amount : move.amount)))
  }
  return map
}

export function partnerShares(partners: Partner[], moves: CapitalMove[], mode: AppSettings['partnerShareMode']): Map<number, number> {
  if (mode !== 'capital') return new Map(partners.map((partner) => [partner.id ?? 0, partner.percent]))
  const capital = partnerCapital(moves)
  const total = [...capital.values()].reduce((sum, value) => sum + Math.max(0, value), 0)
  return new Map(partners.map((partner) => [partner.id ?? 0, total > 0 ? roundMoney(Math.max(0, capital.get(partner.id ?? 0) ?? 0) / total * 100) : 0]))
}

export function reinvestedShares(partners: Partner[], partnerId: number, amount: number, value: number): Map<number, number> {
  const active = partners.filter((partner) => partner.active)
  const whole = active.reduce((sum, partner) => sum + partner.percent, 0)
  const stakes = active.map((partner) => ({ id: partner.id ?? 0, stake: value * partner.percent / whole + (partner.id === partnerId ? amount : 0) }))
  const total = stakes.reduce((sum, item) => sum + item.stake, 0)
  const result = new Map(stakes.map((item) => [item.id, roundMoney(item.stake / total * whole)]))
  const drift = roundMoney(whole - [...result.values()].reduce((sum, share) => sum + share, 0))
  const largest = [...result.entries()].sort((a, b) => b[1] - a[1])[0]
  if (largest && drift) result.set(largest[0], roundMoney(largest[1] + drift))
  return result
}

export function companyValue(settings: Pick<AppSettings, 'payroll'>, moves: CapitalMove[], inventory: number): number {
  const configured = payrollSettings(settings).companyValue
  if (configured && configured > 0) return configured
  const capital = roundMoney([...partnerCapital(moves).values()].reduce((sum, value) => sum + Math.max(0, value), 0))
  return capital > 0 ? capital : roundMoney(inventory)
}

export interface DuePay {
  employee: PayrollEmployee
  payDate: string
  amount: number
}

export function duePayroll(employees: PayrollEmployee[], payments: PayrollPayment[], sales: Sale[], returns: SaleReturn[], today = toDateInput(Date.now())): DuePay[] {
  return employees.flatMap((employee) => {
    const status = payrollStatus(employee, payments, today)
    if (!status.due.length) return []
    const bonus = salesBonusDue(employee, sales, returns, payments, status.periodFrom, status.periodTo, status.payDate).bonus + overtimeBonus(employee, employee.overtimeHours ?? 0)
    return [{ employee, payDate: status.payDate, amount: roundMoney(employee.salary + bonus) }]
  })
}

export function adminEmail(settings: Pick<AppSettings, 'payroll'>, users: AppUser[]): string {
  const configured = payrollSettings(settings).adminEmail?.trim()
  if (configured) return configured
  const admins = users.filter((user) => user.role === 'admin' && user.active && user.email)
  return (admins.find((user) => user.primaryAdmin) ?? admins[0])?.email ?? ''
}

export function payrollEmail(due: DuePay[], settings: AppSettings, users: AppUser[], today = toDateInput(Date.now())) {
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const to = adminEmail(settings, users)
  const subject = `Día de pago de nómina · ${settings.storeName} · ${shortDate(today, settings.locale)}`
  const total = roundMoney(due.reduce((sum, item) => sum + item.amount, 0))
  const body = [
    `Resumen de nómina pendiente de ${settings.storeName}`,
    '',
    ...due.map((item) => `- ${item.employee.userName}: ${money(item.amount)} (pago del ${shortDate(item.payDate, settings.locale)}, ${scheduleLabel(item.employee).toLowerCase()})`),
    '',
    `Total estimado: ${money(total)}`,
  ].join('\n')
  return { to, subject, body, total, href: `mailto:${encodeURIComponent(to).replace('%40', '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` }
}

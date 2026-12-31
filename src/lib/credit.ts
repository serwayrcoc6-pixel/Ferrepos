import { CREDIT_FREQUENCY_LABELS, PAYMENT_LABELS, type CreditPayment, type DownPaymentMethod, type PaymentMethod, type AppSettings, type CreditRules, type Customer, type CreditFrequency, type CreditInstallment, type CreditPlan, type CreditTerms, type Sale, type SaleReturn } from '../types'
import { roundMoney } from './money'

export const DEFAULT_CREDIT_TERMS: CreditTerms = { frequency: 'monthly', installments: 1, interestRate: 0 }
export const MAX_INSTALLMENTS = 60

export const CREDIT_UNIT: Record<CreditFrequency, [string, string]> = {
  weekly: ['semana', 'semanas'],
  biweekly: ['quincena', 'quincenas'],
  monthly: ['mes', 'meses'],
}

export function creditTermsLabel(terms: CreditTerms): string {
  const [one, many] = CREDIT_UNIT[terms.frequency]
  const interest = terms.interestRate > 0 ? `${terms.interestRate}% de interés` : 'Sin interés (0%)'
  return `${CREDIT_FREQUENCY_LABELS[terms.frequency]} · ${terms.installments} ${terms.installments === 1 ? one : many} · ${interest}`
}

export function cleanCreditTerms(terms: CreditTerms): CreditTerms {
  const installments = Math.floor(terms.installments)
  if (!Number.isFinite(installments) || installments < 1 || installments > MAX_INSTALLMENTS) {
    throw new Error(`El plazo debe ser de 1 a ${MAX_INSTALLMENTS} cuotas.`)
  }
  const interestRate = roundMoney(terms.interestRate || 0)
  if (interestRate < 0 || interestRate > 100) throw new Error('El interés debe estar entre 0% y 100%.')
  return { frequency: terms.frequency, installments, interestRate }
}

function dueDate(start: number, frequency: CreditFrequency, index: number): number {
  const date = new Date(start)
  date.setHours(23, 59, 59, 0)
  if (frequency === 'monthly') {
    const day = date.getDate()
    date.setDate(1)
    date.setMonth(date.getMonth() + index)
    const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
    date.setDate(Math.min(day, last))
    return date.getTime()
  }
  date.setDate(date.getDate() + index * (frequency === 'weekly' ? 7 : 15))
  return date.getTime()
}

export function buildCreditPlan(principal: number, terms: CreditTerms, start = Date.now()): CreditPlan {
  const clean = cleanCreditTerms(terms)
  const base = roundMoney(Math.max(0, principal))
  const interest = roundMoney(base * (clean.interestRate / 100))
  const total = roundMoney(base + interest)
  const each = Math.floor((total / clean.installments) * 100) / 100
  const schedule = Array.from({ length: clean.installments }, (_, i) => ({
    number: i + 1,
    dueAt: dueDate(start, clean.frequency, i + 1),
    amount: i === clean.installments - 1 ? roundMoney(total - each * (clean.installments - 1)) : each,
  }))
  return { ...clean, principal: base, interest, total, schedule }
}

export function previewCreditPlan(principal: number, terms: CreditTerms, start?: number): CreditPlan | null {
  try {
    return buildCreditPlan(principal, terms, start)
  } catch {
    return null
  }
}

export interface ScheduledInstallment extends CreditInstallment {
  saleId: number
  count: number
  paid: number
  status: 'paid' | 'overdue' | 'pending'
}

export function creditRefund(sale: Sale, refund: number): number {
  const plan = sale.creditPlan
  if (!plan || plan.principal <= 0) return refund
  const down = plan.downPayment ?? 0
  return roundMoney(refund * ((plan.total + down) / (plan.principal + down)))
}

export const DOWN_PAYMENT_METHODS: DownPaymentMethod[] = ['cash', 'card', 'transfer']

export function downPaymentLabel(sale: Pick<Sale, 'creditPlan'>, money: (value: number) => string): string {
  const plan = sale.creditPlan
  if (!plan?.downPayment) return ''
  return `Pago inicial ${money(plan.downPayment)} (${PAYMENT_LABELS[plan.downPaymentMethod ?? 'cash']}) · Fiado ${money(plan.principal)}`
}

export function salePayments(sale: Pick<Sale, 'paymentMethod' | 'total' | 'creditPlan'>): { method: PaymentMethod; amount: number }[] {
  const down = sale.paymentMethod === 'credit' ? sale.creditPlan?.downPayment ?? 0 : 0
  if (down <= 0) return [{ method: sale.paymentMethod, amount: sale.total }]
  return [
    { method: sale.creditPlan?.downPaymentMethod ?? 'cash', amount: down },
    { method: 'credit', amount: roundMoney(sale.total - down) },
  ]
}

export function customerSchedule(sales: Sale[], returns: SaleReturn[], balance: number, now = Date.now()): ScheduledInstallment[] {
  const refunded = new Map<number, number>()
  for (const entry of returns) {
    if (entry.condition && entry.creditKind !== 'credit') continue
    refunded.set(entry.saleId, (refunded.get(entry.saleId) ?? 0) + entry.total)
  }
  const items: (ScheduledInstallment & { planned: boolean })[] = []
  for (const sale of sales) {
    if (sale.paymentMethod !== 'credit' || !sale.id) continue
    const plan = sale.creditPlan
    let refund = creditRefund(sale, refunded.get(sale.id) ?? 0)
    const schedule = plan?.schedule ?? [{ number: 1, dueAt: sale.createdAt, amount: sale.total }]
    for (const item of [...schedule].reverse()) {
      const cut = Math.min(refund, item.amount)
      refund = roundMoney(refund - cut)
      const amount = roundMoney(item.amount - cut)
      if (amount > 0) items.push({ ...item, amount, saleId: sale.id, count: schedule.length, paid: 0, status: 'pending', planned: Boolean(plan) })
    }
  }
  items.sort((a, b) => a.dueAt - b.dueAt || a.saleId - b.saleId)
  // Payments settle the earliest due dates first, so the remaining balance sits on the latest ones.
  let owed = Math.max(0, balance)
  for (const item of [...items].reverse()) {
    const pending = Math.min(owed, item.amount)
    owed = roundMoney(owed - pending)
    item.paid = roundMoney(item.amount - pending)
    item.status = pending <= 0 ? 'paid' : item.dueAt < now ? 'overdue' : 'pending'
  }
  return items.filter((item) => item.planned).map(({ planned: _planned, ...item }) => item)
}

export const CREDIT_FREQUENCIES = Object.keys(CREDIT_FREQUENCY_LABELS) as CreditFrequency[]

export const DEFAULT_FREQUENCY_MAX: Record<CreditFrequency, number> = { weekly: 12, biweekly: 12, monthly: 12 }

export const DEFAULT_CREDIT_RULES: CreditRules = {
  enabled: true,
  terms: DEFAULT_CREDIT_TERMS,
  allowPosOverride: false,
  maxInstallments: 12,
  maxByFrequency: { ...DEFAULT_FREQUENCY_MAX },
  allowExceedMax: false,
  authorizedMaxByFrequency: { ...DEFAULT_FREQUENCY_MAX },
  interestFreeInstallments: 3,
  interestRate: 0,
  interestFreeByFrequency: { weekly: 4, biweekly: 2, monthly: 1 },
  interestRateByFrequency: { weekly: 5, biweekly: 5, monthly: 8 },
  extraInterestRate: 0,
  requireRegistered: false,
  blockOverdue: false,
  graceDays: 0,
}

function frequencyMax(value: Partial<Record<CreditFrequency, number>> | undefined, fallback: number): Record<CreditFrequency, number> {
  const base = Math.min(MAX_INSTALLMENTS, Math.max(1, Math.floor(fallback) || 1))
  return {
    weekly: clampInstallments(value?.weekly ?? base),
    biweekly: clampInstallments(value?.biweekly ?? base),
    monthly: clampInstallments(value?.monthly ?? base),
  }
}

function clampInstallments(value: number): number {
  const count = Math.floor(value)
  if (!Number.isFinite(count)) return 1
  return Math.min(MAX_INSTALLMENTS, Math.max(1, count))
}

export function creditRules(settings?: Pick<AppSettings, 'creditRules'> | null): CreditRules {
  const saved = settings?.creditRules
  const legacyMax = saved?.maxInstallments ?? DEFAULT_CREDIT_RULES.maxInstallments
  const maxByFrequency = frequencyMax(saved?.maxByFrequency, saved?.maxByFrequency ? 12 : legacyMax)
  const authorizedMaxByFrequency = frequencyMax(saved?.authorizedMaxByFrequency, saved?.authorizedMaxByFrequency ? 12 : legacyMax)
  for (const frequency of CREDIT_FREQUENCIES) {
    if (authorizedMaxByFrequency[frequency] < maxByFrequency[frequency]) authorizedMaxByFrequency[frequency] = maxByFrequency[frequency]
  }
  const legacyInterest = saved?.interestRate ?? saved?.terms?.interestRate ?? 0
  const legacyFree = saved?.interestFreeInstallments ?? (legacyInterest > 0 ? 0 : DEFAULT_CREDIT_RULES.interestFreeInstallments ?? 3)
  const migrated = Boolean(saved && !saved.interestFreeByFrequency)
  const interestFreeByFrequency = frequencyFree(saved?.interestFreeByFrequency, migrated ? legacyFree : undefined)
  const interestRateByFrequency = frequencyRate(saved?.interestRateByFrequency, migrated ? legacyInterest : undefined)
  return {
    ...DEFAULT_CREDIT_RULES,
    ...saved,
    terms: { ...DEFAULT_CREDIT_TERMS, ...saved?.terms },
    maxInstallments: Math.max(maxByFrequency.weekly, maxByFrequency.biweekly, maxByFrequency.monthly),
    maxByFrequency,
    authorizedMaxByFrequency,
    allowExceedMax: Boolean(saved?.allowExceedMax),
    interestFreeInstallments: legacyFree,
    interestRate: legacyInterest,
    interestFreeByFrequency,
    interestRateByFrequency,
    extraInterestRate: saved?.extraInterestRate ?? 0,
    graceDays: cleanGraceDays(saved?.graceDays),
  }
}

export function cleanGraceDays(value: number | undefined): number {
  const days = Math.floor(value ?? 0)
  if (!Number.isFinite(days)) return 0
  return Math.min(30, Math.max(0, days))
}

const DAY_MS = 86_400_000

export function daysPastDue(dueAt: number, now = Date.now()): number {
  if (now <= dueAt) return 0
  const dueDay = new Date(dueAt)
  dueDay.setHours(0, 0, 0, 0)
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  return Math.max(1, Math.round((today.getTime() - dueDay.getTime()) / DAY_MS))
}

export function installmentInMora(item: Pick<ScheduledInstallment, 'status' | 'dueAt'>, graceDays: number, now = Date.now()): boolean {
  return item.status !== 'paid' && now > item.dueAt + cleanGraceDays(graceDays) * DAY_MS
}

export function overdueDays(schedule: ScheduledInstallment[], now = Date.now()): number {
  return schedule.reduce((max, item) => item.status === 'overdue' ? Math.max(max, daysPastDue(item.dueAt, now)) : max, 0)
}

export function moraDays(schedule: ScheduledInstallment[], graceDays: number, now = Date.now()): number {
  return schedule.reduce((max, item) => installmentInMora(item, graceDays, now) ? Math.max(max, daysPastDue(item.dueAt, now)) : max, 0)
}

export type PaymentHabit = 'ontime' | 'late'

export function customerPunctuality(
  sales: Sale[],
  returns: SaleReturn[],
  payments: CreditPayment[],
  graceDays: number,
  now = Date.now(),
): PaymentHabit | null {
  const refunded = new Map<number, number>()
  for (const entry of returns) {
    if (entry.condition && entry.creditKind !== 'credit') continue
    refunded.set(entry.saleId, (refunded.get(entry.saleId) ?? 0) + entry.total)
  }
  const items: { dueAt: number; amount: number; left: number; settledAt: number; saleId: number }[] = []
  for (const sale of sales) {
    if (sale.paymentMethod !== 'credit' || !sale.id || !sale.creditPlan) continue
    let refund = creditRefund(sale, refunded.get(sale.id) ?? 0)
    for (const item of [...sale.creditPlan.schedule].reverse()) {
      const cut = Math.min(refund, item.amount)
      refund = roundMoney(refund - cut)
      const amount = roundMoney(item.amount - cut)
      if (amount > 0) items.push({ dueAt: item.dueAt, amount, left: amount, settledAt: 0, saleId: sale.id })
    }
  }
  items.sort((a, b) => a.dueAt - b.dueAt || a.saleId - b.saleId)
  const ordered = [...payments].sort((a, b) => a.createdAt - b.createdAt)
  for (const payment of ordered) {
    let left = payment.amount
    for (const item of items) {
      if (left <= 0) break
      if (item.left <= 0) continue
      const take = Math.min(left, item.left)
      item.left = roundMoney(item.left - take)
      left = roundMoney(left - take)
      if (item.left <= 0) item.settledAt = payment.createdAt
    }
  }
  const limit = cleanGraceDays(graceDays) * DAY_MS
  let settled = 0
  let late = false
  for (const item of items) {
    if (item.left <= 0 && item.settledAt) {
      settled += 1
      if (item.settledAt > item.dueAt + limit) late = true
    } else if (item.left > 0 && now > item.dueAt + limit) {
      late = true
    }
  }
  if (late) return 'late'
  if (settled > 0) return 'ontime'
  return null
}

function frequencyFree(value: Partial<Record<CreditFrequency, number>> | undefined, fallback?: number): Record<CreditFrequency, number> {
  const defaults = DEFAULT_CREDIT_RULES.interestFreeByFrequency!
  const pick = (frequency: CreditFrequency) => {
    const raw = value?.[frequency] ?? fallback ?? defaults[frequency]
    const count = Math.floor(raw)
    return Number.isFinite(count) ? Math.min(MAX_INSTALLMENTS, Math.max(0, count)) : defaults[frequency]
  }
  return { weekly: pick('weekly'), biweekly: pick('biweekly'), monthly: pick('monthly') }
}

function frequencyRate(value: Partial<Record<CreditFrequency, number>> | undefined, fallback?: number): Record<CreditFrequency, number> {
  const defaults = DEFAULT_CREDIT_RULES.interestRateByFrequency!
  const pick = (frequency: CreditFrequency) => {
    const raw = value?.[frequency] ?? fallback ?? defaults[frequency]
    return Number.isFinite(raw) ? roundMoney(Math.min(100, Math.max(0, raw))) : defaults[frequency]
  }
  return { weekly: pick('weekly'), biweekly: pick('biweekly'), monthly: pick('monthly') }
}

export function normalInstallmentMax(rules: CreditRules, frequency: CreditFrequency): number {
  return rules.maxByFrequency?.[frequency] ?? rules.maxInstallments
}

export function allowedInstallmentMax(rules: CreditRules, frequency: CreditFrequency): number {
  const normal = normalInstallmentMax(rules, frequency)
  if (!rules.allowExceedMax) return normal
  return Math.max(normal, rules.authorizedMaxByFrequency?.[frequency] ?? normal)
}

export function creditInterest(rules: CreditRules, frequency: CreditFrequency, installments: number): { rate: number; baseRate: number; extraRate: number; free: boolean; exceeded: boolean } {
  const count = Math.floor(installments)
  const freeUntil = Math.max(0, Math.floor(rules.interestFreeByFrequency?.[frequency] ?? rules.interestFreeInstallments ?? 0))
  const exceeded = count > normalInstallmentMax(rules, frequency)
  const baseRate = count > freeUntil ? Math.max(0, rules.interestRateByFrequency?.[frequency] ?? rules.interestRate ?? 0) : 0
  const extraRate = exceeded ? Math.max(0, rules.extraInterestRate ?? 0) : 0
  const rate = roundMoney(baseRate + extraRate)
  return { rate, baseRate, extraRate, free: rate <= 0, exceeded }
}

export function resolveCreditTerms(rules: CreditRules, terms: CreditTerms): CreditTerms {
  const allowed = creditFrequencies(rules)
  const frequency = allowed.includes(terms.frequency) ? terms.frequency : allowed.includes(rules.terms.frequency) ? rules.terms.frequency : allowed[0]
  const installments = Math.floor(terms.installments)
  const interest = creditInterest(rules, frequency, installments)
  return { frequency, installments, interestRate: interest.rate }
}

export function creditTermsProblem(rules: CreditRules, terms: CreditTerms): string {
  if (!creditFrequencies(rules).includes(terms.frequency)) return 'Ese plazo de pago no está activo.'
  const max = allowedInstallmentMax(rules, terms.frequency)
  if (!(terms.installments >= 1 && terms.installments <= max)) {
    const [one, many] = CREDIT_UNIT[terms.frequency]
    return `El máximo para ${CREDIT_FREQUENCY_LABELS[terms.frequency].toLowerCase()} es de ${max} ${max === 1 ? one : many}.`
  }
  return ''
}

export function creditFrequencies(rules: Pick<CreditRules, 'frequencies'>): CreditFrequency[] {
  const list = CREDIT_FREQUENCIES.filter((frequency) => !rules.frequencies || rules.frequencies.includes(frequency))
  return list.length > 0 ? list : CREDIT_FREQUENCIES
}

export function customerCreditTerms(rules: CreditRules, customer?: Pick<Customer, 'creditTerms'> | null): CreditTerms {
  const resolved = resolveCreditTerms(rules, customer?.creditTerms ?? rules.terms)
  const max = allowedInstallmentMax(rules, resolved.frequency)
  const installments = Math.min(Math.max(1, resolved.installments), max)
  return resolveCreditTerms(rules, { ...resolved, installments })
}

export function creditLimitOf(rules: CreditRules, customer?: Pick<Customer, 'creditLimit'> | null): number | undefined {
  return customer?.creditLimit ?? rules.defaultLimit
}

export function creditLimitError(limit: number | undefined, balance: number, amount: number, money: (value: number) => string): string {
  if (limit == null) return ''
  const next = roundMoney(Math.max(0, balance) + amount)
  if (next <= limit) return ''
  const available = roundMoney(Math.max(0, limit - Math.max(0, balance)))
  return `Límite de crédito excedido. Límite ${money(limit)}, deuda actual ${money(Math.max(0, balance))}, disponible ${money(available)}. Esta venta suma ${money(amount)}.`
}

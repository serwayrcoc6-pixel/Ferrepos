import { assertSignedIn } from '../lib/access'
import { can } from '../lib/auth'
import { customerSchedule } from '../lib/credit'
import { fromDateInput, toDateInput } from '../lib/dates'
import { formatMoney } from '../lib/money'
import { adminEmail, duePayroll, paymentLines, payrollCode, payrollEmail, payrollSettings, rangeLabel } from '../lib/payroll'
import { EXPENSE_METHOD_LABELS, type AppSettings, type AppUser, type EmailSettings, type PayrollEmployee, type PayrollPayment } from '../types'
import { SMTP_SECRET_KEY } from './backupCodec'
import { db, getSettings } from './database'

export const SMTP_PORTS = [465, 587, 2525]
export const SMTP_PROVIDERS: { label: string; host: string; port: number; user?: string }[] = [
  { label: 'Gmail', host: 'smtp.gmail.com', port: 465 },
  { label: 'Outlook / Microsoft 365', host: 'smtp.office365.com', port: 587 },
  { label: 'Yahoo', host: 'smtp.mail.yahoo.com', port: 465 },
  { label: 'Zoho Mail', host: 'smtp.zoho.com', port: 465 },
  { label: 'Hostinger', host: 'smtp.hostinger.com', port: 465 },
  { label: 'Resend', host: 'smtp.resend.com', port: 465, user: 'resend' },
  { label: 'SendGrid', host: 'smtp.sendgrid.net', port: 587, user: 'apikey' },
  { label: 'Brevo', host: 'smtp-relay.brevo.com', port: 587 },
  { label: 'Mailgun', host: 'smtp.mailgun.org', port: 587 },
  { label: 'Amazon SES', host: 'email-smtp.us-east-1.amazonaws.com', port: 587 },
]

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[A-Za-z]{2,}$/
export const isEmail = (value?: string) => EMAIL.test((value ?? '').trim())

const QUEUE_KEY = 'mail-queue'
const SENT_KEY = 'mail-sent'
const LOG_KEY = 'mail-log'

export interface MailMessage {
  to: string
  subject: string
  text: string
  attachment?: { filename: string; data: string }
  html?: string
  images?: { cid: string; type: string; data: string }[]
}

export interface MailChallenge {
  nonce: string
  expires: number
  to: string
  signature: string
}

export interface MailLogEntry {
  at: number
  to: string
  subject: string
  ok: boolean
  error?: string
}

interface Smtp {
  host: string
  port: number
  user: string
  pass: string
  from: string
  name: string
}

export class MailError extends Error {
  unreachable: boolean
  constructor(message: string, unreachable = false) {
    super(message)
    this.unreachable = unreachable
  }
}

export const EMPTY_EMAILJS = { serviceId: '', templateId: '', publicKey: '' }

export function emailSettings(settings?: Pick<AppSettings, 'email' | 'storeName'> | null): EmailSettings {
  return {
    enabled: false,
    provider: settings?.email ? 'smtp' : 'emailjs',
    host: '',
    port: 465,
    user: '',
    senderName: settings?.storeName ?? '',
    payrollReceipts: true,
    paydayAlerts: true,
    criticalAlerts: true,
    ...settings?.email,
  }
}

export async function hasSmtpSecret(): Promise<boolean> {
  return Boolean((await db.meta.get(SMTP_SECRET_KEY))?.value)
}

async function smtpSecret(): Promise<string> {
  return (await db.meta.get(SMTP_SECRET_KEY))?.value ?? ''
}

function clean(input: EmailSettings): EmailSettings {
  if (input.provider === 'emailjs') {
    const raw = input.emailjs ?? EMPTY_EMAILJS
    const emailjs = { serviceId: raw.serviceId.trim(), templateId: raw.templateId.trim(), publicKey: raw.publicKey.trim() }
    if (!emailjs.serviceId) throw new Error('Escribe el Service ID de EmailJS.')
    if (!emailjs.templateId) throw new Error('Escribe el Template ID de EmailJS.')
    if (!emailjs.publicKey) throw new Error('Escribe la Public Key de EmailJS.')
    return { ...input, emailjs }
  }
  const host = input.host.trim().toLowerCase()
  const user = input.user.trim()
  const from = input.from?.trim() || undefined
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)) throw new Error('Escribe un servidor SMTP válido, por ejemplo smtp.gmail.com.')
  if (!SMTP_PORTS.includes(input.port)) throw new Error('El puerto SMTP debe ser 465, 587 o 2525.')
  if (!user) throw new Error('Escribe el usuario o correo remitente.')
  if (from ? !isEmail(from) : !isEmail(user)) throw new Error('Escribe el correo remitente que verán los destinatarios.')
  return { ...input, host, user, from: from && from !== user ? from : undefined, senderName: input.senderName.trim() }
}

function toSmtp(config: EmailSettings, pass: string): Smtp {
  if (!pass) throw new Error('Escribe la contraseña o clave API del correo.')
  return { host: config.host, port: config.port, user: config.user, pass, from: config.from || config.user, name: config.senderName }
}

function assertEmailSettingsAccess(): void {
  const actor = assertSignedIn()
  if (actor.role !== 'admin' && !can(actor, 'settings') && !can(actor, 'settingsCorreo')) throw new Error('No tienes permiso para esta acción.')
}

export async function saveEmailSettings(input: EmailSettings, password: string, admin: string): Promise<void> {
  assertEmailSettingsAccess()
  const settings = await getSettings()
  const config = clean(input)
  const recipient = admin.trim()
  if (recipient && !isEmail(recipient)) throw new Error('Escribe un correo válido para el administrador.')
  const pass = config.provider === 'emailjs' ? '' : password || (await smtpSecret())
  if (config.provider !== 'emailjs') toSmtp(config, pass)
  await db.transaction('rw', db.settings, db.meta, async () => {
    await db.settings.put({ ...settings, email: config, payroll: { ...payrollSettings(settings), adminEmail: recipient || undefined } })
    if (pass) await db.meta.put({ key: SMTP_SECRET_KEY, value: pass })
    else await db.meta.delete(SMTP_SECRET_KEY)
  })
}

export async function removeEmailSettings(): Promise<void> {
  assertEmailSettingsAccess()
  const settings = await getSettings()
  await db.transaction('rw', db.settings, db.meta, async () => {
    await db.settings.put({ ...settings, email: undefined })
    await db.meta.bulkDelete([SMTP_SECRET_KEY, QUEUE_KEY, LOG_KEY])
  })
}

async function relay<T>(smtp: Smtp, payload: Record<string, unknown>, timeout = 30_000): Promise<T> {
  if (!navigator.onLine) throw new MailError('No hay conexión a internet para enviar el correo.', true)
  let response: Response
  try {
    response = await fetch('/api/mail', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...payload, smtp }),
      signal: AbortSignal.timeout(timeout),
    })
  } catch {
    throw new MailError('No se pudo contactar el servicio de correo. Revisa tu conexión a internet.', true)
  }
  const data = (await response.json().catch(() => null)) as (T & { error?: string }) | null
  if (!data) throw new MailError('El servicio de correo no está disponible en este alojamiento. Publica FerrePOS con sus funciones de servidor.', true)
  if (!response.ok) throw new MailError(data.error ?? 'No se pudo enviar el correo.')
  return data
}

type EmailJs = NonNullable<EmailSettings['emailjs']>
type Transport = { kind: 'smtp'; smtp: Smtp } | { kind: 'emailjs'; emailjs: EmailJs }

let lastEmailJs = 0
let emailJsQueue: Promise<unknown> = Promise.resolve()

function emailJsError(status: number, text: string): string {
  if (status === 429) return 'EmailJS recibió demasiados envíos seguidos. Espera un momento e inténtalo de nuevo.'
  if (status === 426 || /limit|quota/i.test(text)) return 'Se alcanzó el límite de envíos de tu cuenta de EmailJS.'
  if (/public key|user_id|account/i.test(text)) return 'EmailJS no reconoció la Public Key.'
  if (/service/i.test(text)) return 'EmailJS no encontró ese Service ID.'
  if (/template/i.test(text)) return 'EmailJS no encontró ese Template ID.'
  if (/recipient/i.test(text)) return 'La plantilla de EmailJS no tiene destinatario. Escribe {{to_email}} en el campo To Email de la plantilla.'
  return `EmailJS rechazó el envío${text ? `: ${text}` : '.'}`
}

function sendEmailJs(config: EmailJs, message: MailMessage): Promise<void> {
  const run = async () => {
    if (!navigator.onLine) throw new MailError('No hay conexión a internet para enviar el correo.', true)
    const wait = lastEmailJs + 1100 - Date.now()
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
    lastEmailJs = Date.now()
    const { send, EmailJSResponseStatus } = await import('@emailjs/browser')
    let timer: number | undefined
    try {
      await Promise.race([
        send(config.serviceId, config.templateId, { to_email: message.to, subject: message.subject, message: message.text }, { publicKey: config.publicKey }),
        new Promise((_, reject) => { timer = window.setTimeout(() => reject(new MailError('EmailJS tardó demasiado en responder.', true)), 20_000) }),
      ])
    } catch (err) {
      if (err instanceof MailError) throw err
      if (err instanceof EmailJSResponseStatus) throw new MailError(emailJsError(err.status, err.text))
      if (typeof err === 'string') throw new MailError(`EmailJS rechazó el envío: ${err}`)
      throw new MailError('No se pudo contactar a EmailJS. Revisa tu conexión a internet.', true)
    } finally {
      window.clearTimeout(timer)
    }
  }
  const next = emailJsQueue.then(run, run)
  emailJsQueue = next.catch(() => undefined)
  return next
}

async function transportFor(config: EmailSettings, password = ''): Promise<Transport> {
  if (config.provider === 'emailjs') return { kind: 'emailjs', emailjs: config.emailjs ?? EMPTY_EMAILJS }
  return { kind: 'smtp', smtp: toSmtp(config, password || (await smtpSecret())) }
}

async function configuredTransport(settings: AppSettings, requireEnabled = true): Promise<Transport | null> {
  const config = emailSettings(settings)
  if (!settings.email || (requireEnabled && !config.enabled)) return null
  if (config.provider === 'emailjs') {
    const emailjs = config.emailjs
    return emailjs?.serviceId && emailjs.templateId && emailjs.publicKey ? { kind: 'emailjs', emailjs } : null
  }
  if (!config.host || !config.user) return null
  const pass = await smtpSecret()
  return pass ? { kind: 'smtp', smtp: toSmtp(config, pass) } : null
}

async function transmit(transport: Transport, message: MailMessage): Promise<void> {
  if (transport.kind === 'emailjs') await sendEmailJs(transport.emailjs, message)
  else await relay(transport.smtp, { action: 'send', message })
}

export async function sendTestEmail(input: EmailSettings, password: string, to: string): Promise<string> {
  assertEmailSettingsAccess()
  const settings = await getSettings()
  const transport = await transportFor(clean(input), password)
  const recipient = to.trim() || (transport.kind === 'smtp' ? transport.smtp.from : '')
  if (!isEmail(recipient)) throw new Error('Escribe un correo válido para recibir la prueba.')
  const detail = transport.kind === 'smtp' ? `Servidor: ${transport.smtp.host}:${transport.smtp.port}\nRemitente: ${transport.smtp.from}` : `Servicio: EmailJS (${transport.emailjs.serviceId})`
  await transmit(transport, {
    to: recipient,
    subject: `Correo de prueba · ${settings.storeName}`,
    text: `Hola,\n\nEste es un correo de prueba de ${settings.storeName}. La configuración de correo funciona correctamente.\n\n${detail}`,
  })
  return recipient
}

export async function sendCampaignBatch(message: Omit<MailMessage, 'to'>, recipients: string[]): Promise<{ sent: string[]; failed: string[]; error?: string }> {
  const transport = await configuredTransport(await getSettings(), false)
  if (!transport) throw new MailError('Configura el correo en Configuración → Correo y Notificaciones para enviar campañas.')
  if (transport.kind === 'smtp') return relay(transport.smtp, { action: 'campaign', message, recipients }, 50_000)
  const sent: string[] = []
  for (const to of recipients) {
    try {
      await sendEmailJs(transport.emailjs, { to, subject: message.subject, text: message.text })
      sent.push(to)
    } catch (err) {
      if (!sent.length) throw err
      return { sent, failed: [], error: err instanceof Error ? err.message : 'Se interrumpió el envío.' }
    }
  }
  return { sent, failed: [] }
}

export async function mailReady(): Promise<boolean> {
  return Boolean(await configuredTransport(await getSettings(), false))
}

const localChallenges = new Map<string, { hash: string; attempts: number }>()

async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function requestMailChallenge(to: string): Promise<MailChallenge> {
  const settings = await getSettings()
  const transport = await configuredTransport(settings, false)
  if (!transport) throw new MailError('Configura el correo en Configuración → Correo y Notificaciones.')
  if (transport.kind === 'smtp') {
    const result = await relay<{ challenge: MailChallenge }>(transport.smtp, { action: 'challenge', to, store: settings.storeName })
    return result.challenge
  }
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
  const nonce = crypto.randomUUID()
  const store = settings.storeName || 'FerrePOS'
  await sendEmailJs(transport.emailjs, {
    to,
    subject: `Código de seguridad para reiniciar ${store}`,
    text: `Se solicitó vaciar los datos y reiniciar ${store}.\n\nCódigo de verificación: ${code}\n\nEl código vence en 10 minutos. Si no solicitaste este reinicio, ignora este correo y cambia tu PIN de administrador.`,
  })
  localChallenges.clear()
  localChallenges.set(nonce, { hash: await digest(`${nonce}:${code}`), attempts: 0 })
  return { nonce, expires: Date.now() + 10 * 60_000, to, signature: '' }
}

export async function requestArchiveChallenge(to: string, year: number): Promise<MailChallenge> {
  const settings = await getSettings()
  const transport = await configuredTransport(settings, false)
  if (!transport || transport.kind !== 'emailjs') {
    throw new MailError('Configura EmailJS en Configuración → Correo y Notificaciones para enviar el código de autorización.')
  }
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
  const nonce = crypto.randomUUID()
  const store = settings.storeName || 'FerrePOS'
  await sendEmailJs(transport.emailjs, {
    to,
    subject: `Código para vaciar el historial de ventas ${year} · ${store}`,
    text: `Se solicitó vaciar el historial de ventas del año ${year} en ${store}.\n\nCódigo de autorización: ${code}\n\nEl código vence en 10 minutos. Si no pediste este vaciado, ignora este correo y cambia tu PIN de administrador.`,
  })
  localChallenges.clear()
  localChallenges.set(nonce, { hash: await digest(`${nonce}:${code}`), attempts: 0 })
  return { nonce, expires: Date.now() + 10 * 60_000, to, signature: '' }
}

export async function requestPasswordChallenge(to: string): Promise<MailChallenge> {
  const settings = await getSettings()
  const transport = await configuredTransport(settings, false)
  if (!transport || transport.kind !== 'emailjs') {
    throw new MailError('Configura EmailJS en Configuración → Correo y Notificaciones para enviar el código de recuperación.')
  }
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
  const nonce = crypto.randomUUID()
  const store = settings.storeName || 'FerrePOS'
  await sendEmailJs(transport.emailjs, {
    to,
    subject: `Código para recuperar tu contraseña · ${store}`,
    text: `Se solicitó restablecer la contraseña de FerrePOS en ${store}.\n\nCódigo de verificación: ${code}\n\nEl código vence en 10 minutos. Si no pediste este cambio, ignora este correo.`,
  })
  const { isSupabaseConfigured } = await import('../lib/supabase')
  if (isSupabaseConfigured()) {
    const { registerPasswordResetChallenge } = await import('../lib/cloudAuth')
    await registerPasswordResetChallenge(to, code)
  }
  localChallenges.set(nonce, { hash: await digest(`${nonce}:${code}`), attempts: 0 })
  return { nonce, expires: Date.now() + 10 * 60_000, to, signature: '' }
}

export async function sendTemporaryPassword(to: string, username: string, password: string): Promise<void> {
  const settings = await getSettings()
  const transport = await configuredTransport(settings, false)
  if (!transport) throw new MailError('Configura el correo en Configuración → Correo y Notificaciones para enviar la contraseña temporal.')
  const store = settings.storeName || 'FerrePOS'
  await transmit(transport, {
    to,
    subject: `Nueva contraseña temporal · ${store}`,
    text: `Tu acceso a ${store} fue restablecido.\n\nUsuario: ${username}\nContraseña: ${password}\n\nEntra con tu correo o usuario, esta contraseña y tu PIN. Si quieres, después puedes cambiarla en Mi cuenta.`,
  })
}

export async function verifyMailChallenge(challenge: MailChallenge, code: string): Promise<void> {
  const transport = await configuredTransport(await getSettings(), false)
  if (!transport) throw new MailError('La configuración de correo cambió. Vuelve a empezar.')
  if (transport.kind === 'smtp') {
    await relay(transport.smtp, { action: 'verify', challenge, code })
    return
  }
  const local = localChallenges.get(challenge.nonce)
  if (!local || challenge.expires <= Date.now()) throw new MailError('El código venció. Solicita uno nuevo.')
  if (local.attempts >= 5) throw new MailError('Demasiados intentos. Solicita un código nuevo.')
  local.attempts += 1
  if ((await digest(`${challenge.nonce}:${code}`)) !== local.hash) throw new MailError('El código es incorrecto.')
  localChallenges.delete(challenge.nonce)
}

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = (await db.meta.get(key))?.value
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

const writeJson = (key: string, value: unknown) => db.meta.put({ key, value: JSON.stringify(value) })

export const readMailLog = () => readJson<MailLogEntry[]>(LOG_KEY, [])
export const pendingMailCount = async () => (await readJson<MailMessage[]>(QUEUE_KEY, [])).length

async function log(message: MailMessage, error?: string) {
  const entries = await readMailLog()
  await writeJson(LOG_KEY, [{ at: Date.now(), to: message.to, subject: message.subject, ok: !error, error }, ...entries].slice(0, 8))
}

async function deliver(smtp: Transport, message: MailMessage): Promise<void> {
  try {
    await transmit(smtp, message)
    await log(message)
  } catch (err) {
    await log(message, err instanceof Error ? err.message : 'No se pudo enviar el correo.')
    throw err
  }
}

async function enqueue(message: MailMessage) {
  const queue = await readJson<MailMessage[]>(QUEUE_KEY, [])
  await writeJson(QUEUE_KEY, [...queue, message].slice(-20))
}

export function employeeEmail(employee: Pick<PayrollEmployee, 'email' | 'userId'>, users: AppUser[]): string {
  const own = employee.email?.trim()
  if (own) return own
  return employee.userId ? users.find((user) => user.id === employee.userId)?.email?.trim() ?? '' : ''
}

export async function sendPayrollReceipt(payment: PayrollPayment): Promise<{ ok: boolean; text: string } | null> {
  const settings = await getSettings()
  if (!emailSettings(settings).payrollReceipts) return null
  const smtp = await configuredTransport(settings)
  if (!smtp) return null
  const employee = payment.employeeId ? await db.payrollEmployees.get(payment.employeeId) : undefined
  const user = payment.userId ? await db.users.get(payment.userId) : undefined
  const to = employeeEmail(employee ?? { userId: payment.userId }, user ? [user] : [])
  if (!isEmail(to)) return null
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const code = payrollCode(payment.id)
  const text = [
    `Hola ${payment.name},`,
    '',
    `${settings.storeName} registró tu pago de nómina ${code}.`,
    `Periodo: ${rangeLabel(payment.periodFrom, payment.periodTo, settings.locale)}`,
    '',
    ...paymentLines(payment).map(([label, value]) => `${label}: ${money(value)}`),
    '',
    `Total pagado: ${money(payment.total)}`,
    `Forma de pago: ${EXPENSE_METHOD_LABELS[payment.method]}`,
    ...(payment.note ? [`Nota: ${payment.note}`] : []),
    '',
    'Adjuntamos tu comprobante en PDF.',
  ].join('\n')
  const message: MailMessage = { to, subject: `Comprobante de nómina ${code} · ${settings.storeName}`, text }
  if (smtp.kind === 'smtp') {
    try {
      const { buildPremiumPdf, payrollDocument } = await import('../lib/premiumPdf')
      const doc = await buildPremiumPdf(payrollDocument(payment, settings), settings)
      const data = doc.output('datauristring').split('base64,')[1]
      if (data && data.length < 2_500_000) message.attachment = { filename: `nomina-${code}.pdf`, data }
    } catch {
      // The receipt details are still included in the message body.
    }
  }
  if (!message.attachment) message.text = text.replace('\n\nAdjuntamos tu comprobante en PDF.', '')
  try {
    await deliver(smtp, message)
    return { ok: true, text: `Comprobante enviado a ${to}.` }
  } catch (err) {
    if (err instanceof MailError && err.unreachable) {
      await enqueue(message)
      return { ok: true, text: `El comprobante para ${to} se enviará cuando vuelva la conexión.` }
    }
    return { ok: false, text: `No se pudo enviar el comprobante a ${to}: ${err instanceof Error ? err.message : 'error de correo.'}` }
  }
}

interface Alert {
  keys: string[]
  subject: string
  text: string
}

async function collectAlerts(settings: AppSettings, users: AppUser[], sent: Record<string, number>): Promise<Alert[]> {
  const config = emailSettings(settings)
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const now = Date.now()
  const today = toDateInput(now)
  const fresh = (key: string) => !sent[key]
  const alerts: Alert[] = []
  const returns = await db.returns.toArray()

  if (config.paydayAlerts && settings.modules.payroll) {
    const employees = await db.payrollEmployees.toArray()
    if (employees.length) {
      const since = employees.reduce((min, item) => Math.min(min, fromDateInput(item.startDate)), now) - 63 * 86_400_000
      const sales = employees.some((item) => item.salesBonusEnabled) ? await db.sales.where('createdAt').aboveOrEqual(since).toArray() : []
      const payments = await db.payrollPayments.where('kind').equals('employee').toArray()
      const key = (item: { employee: PayrollEmployee; payDate: string }) => `pay:${item.employee.id}:${item.payDate}`
      const due = duePayroll(employees, payments, sales, returns, today).filter((item) => fresh(key(item)))
      if (due.length) {
        const mail = payrollEmail(due, settings, users, today)
        alerts.push({ keys: due.map(key), subject: mail.subject, text: mail.body })
      }
    }
  }

  if (config.criticalAlerts) {
    const keys: string[] = []
    const lines: string[] = []
    const add = (key: string, line: string) => {
      if (!fresh(key)) return
      keys.push(key)
      lines.push(`- ${line}`)
    }
    const recent = now - 3 * 86_400_000
    for (const shift of await db.shifts.where('openedAt').aboveOrEqual(recent).toArray()) {
      if ((shift.handoverShortage ?? 0) > 0 && !shift.handoverReviewedAt) add(`handover:${shift.id}`, `Faltante de ${money(shift.handoverShortage ?? 0)} en el relevo de caja de ${shift.openedBy || shift.cashier}. Motivo: ${shift.handoverReason || 'sin motivo registrado'}.`)
      if (shift.status === 'closed' && (shift.difference ?? 0) < 0) add(`close:${shift.id}`, `Faltante de ${money(Math.abs(shift.difference ?? 0))} al cerrar la caja de ${shift.closedBy || shift.cashier}.`)
    }
    const credits = await db.credits.filter((credit) => credit.balance > 0).toArray()
    if (credits.length) {
      const sales = await db.sales.where('paymentMethod').equals('credit').toArray()
      for (const credit of credits) {
        const overdue = customerSchedule(sales.filter((sale) => sale.customerName === credit.customerName), returns, credit.balance, now).filter((item) => item.status === 'overdue')
        if (overdue.length) add(`credit:${credit.id}:${today.slice(0, 7)}`, `${credit.customerName} tiene ${overdue.length} ${overdue.length === 1 ? 'cuota vencida' : 'cuotas vencidas'} (saldo ${money(credit.balance)}).`)
      }
    }
    if (settings.modules.expirations) {
      const expired = await db.products.filter((product) => Boolean(product.expiresAt) && product.stock > 0 && product.expiresAt! <= today).toArray()
      for (const product of expired.slice(0, 20)) add(`expired:${product.id}:${product.expiresAt}`, `${product.name} está vencido desde ${product.expiresAt}.`)
    }
    const syncErrors = await db.syncQueue.filter((item) => Boolean(item.lastError)).count()
    if (syncErrors) add(`sync:${today}`, `${syncErrors} cambios no se pudieron sincronizar con la nube.`)
    if (keys.length) alerts.push({ keys, subject: `Alertas críticas · ${settings.storeName}`, text: [`Se detectaron situaciones que requieren tu atención en ${settings.storeName}:`, '', ...lines].join('\n') })
  }
  return alerts
}

let running: Promise<void> | null = null
let retryAt = 0

export function runMailNotifications(): Promise<void> {
  if (running) return running
  if (!navigator.onLine || Date.now() < retryAt) return Promise.resolve()
  running = (async () => {
    const settings = await getSettings()
    const smtp = await configuredTransport(settings)
    if (!smtp) return
    const queue = await readJson<MailMessage[]>(QUEUE_KEY, [])
    while (queue.length) {
      const next = queue[0]
      try {
        await deliver(smtp, next)
      } catch (err) {
        if (err instanceof MailError && err.unreachable) throw err
      }
      queue.shift()
      const latest = await readJson<MailMessage[]>(QUEUE_KEY, [])
      await writeJson(QUEUE_KEY, latest.slice(1))
    }
    const users = await db.users.toArray()
    const primary = adminEmail(settings, users)
    const recipients = [...new Set([primary, ...users.filter((user) => user.active && user.role === 'admin' && user.emailNotifications).map((user) => user.email ?? '')].map((item) => item.trim().toLowerCase()).filter(isEmail))]
    if (!recipients.length) return
    const cutoff = Date.now() - 400 * 86_400_000
    const sent = Object.fromEntries(Object.entries(await readJson<Record<string, number>>(SENT_KEY, {})).filter(([, at]) => at > cutoff))
    for (const alert of await collectAlerts(settings, users, sent)) {
      await deliver(smtp, { to: recipients[0], subject: alert.subject, text: alert.text })
      for (const key of alert.keys) sent[key] = Date.now()
      await writeJson(SENT_KEY, sent)
      for (const to of recipients.slice(1)) await deliver(smtp, { to, subject: alert.subject, text: alert.text }).catch(() => undefined)
    }
  })()
    .catch(() => { retryAt = Date.now() + 10 * 60_000 })
    .finally(() => { running = null })
  return running
}

export function startMailNotifications(): () => void {
  const run = () => void runMailNotifications()
  const first = window.setTimeout(run, 4000)
  const timer = window.setInterval(run, 5 * 60_000)
  window.addEventListener('online', run)
  return () => {
    window.clearTimeout(first)
    window.clearInterval(timer)
    window.removeEventListener('online', run)
  }
}

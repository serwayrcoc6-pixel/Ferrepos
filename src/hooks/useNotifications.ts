import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState } from 'react'
import { canReviewLeave } from '../db/payroll'
import { duePayroll, payrollEmail, rangeLabel } from '../lib/payroll'
import { LEAVE_KIND_LABELS, type LeaveRequest } from '../types'
import { useSession } from '../context/SessionContext'
import { db, getSettings } from '../db/database'
import { customerSchedule } from '../lib/credit'
import { fromDateInput, startOfLocalDay, toDateInput } from '../lib/dates'
import { formatMoney } from '../lib/money'

export interface AppNotice {
  id: string
  kind: 'handover' | 'credit' | 'expiry' | 'warranty' | 'sync' | 'payroll' | 'leave'
  title: string
  detail: string
  to: string
  shiftId?: number
  leave?: LeaveRequest
  email?: string
}

export function useNotifications(): AppNotice[] {
  const session = useSession()
  const [today, setToday] = useState(() => toDateInput(Date.now()))
  useEffect(() => {
    const timer = window.setInterval(() => setToday(toDateInput(Date.now())), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const payroll = useLiveQuery(async () => {
    const settings = await getSettings()
    if (!settings.modules.payroll) return null
    const employees = await db.payrollEmployees.toArray()
    const since = employees.reduce((min, item) => Math.min(min, fromDateInput(item.startDate)), Date.now()) - 63 * 86_400_000
    return {
      employees,
      payments: await db.payrollPayments.where('kind').equals('employee').toArray(),
      requests: await db.leaveRequests.toArray(),
      sales: employees.some((item) => item.salesBonusEnabled) ? await db.sales.where('createdAt').aboveOrEqual(since).toArray() : [],
      users: await db.users.toArray(),
    }
  })
  const data = useLiveQuery(async () => ({
    settings: await getSettings(),
    shifts: await db.shifts.filter((shift) => (shift.handoverShortage ?? 0) > 0 && !shift.handoverReviewedAt).toArray(),
    credits: await db.credits.filter((credit) => credit.balance > 0).toArray(),
    sales: await db.sales.where('paymentMethod').equals('credit').toArray(),
    returns: await db.returns.toArray(),
    expiring: await db.products.filter((product) => Boolean(product.expiresAt) && product.stock > 0).toArray(),
    warranties: await db.warranties.filter((item) => item.status === 'open' || item.status === 'review').count(),
    syncErrors: await db.syncQueue.filter((item) => Boolean(item.lastError)).toArray(),
    now: Date.now(),
  }))

  return useMemo(() => {
    if (!data) return []
    const { settings, now } = data
    const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
    const notices: AppNotice[] = []
    if (session.admin) {
      for (const shift of data.shifts) {
        notices.push({
          id: `handover-${shift.id}`,
          kind: 'handover',
          title: `Relevo de caja: faltante de ${money(shift.handoverShortage ?? 0)}`,
          detail: `${shift.openedBy || shift.cashier} · ${shift.handoverReason || 'Sin motivo registrado'}`,
          to: '/turnos',
          shiftId: shift.id,
        })
      }
    }
    if (payroll) {
      if (canReviewLeave(session.user)) {
        for (const request of payroll.requests.filter((item) => item.status === 'pending' && (session.admin || item.userId !== session.user?.id))) {
          notices.push({ id: `leave-${request.id}`, kind: 'leave', title: `${request.userName} solicita ${LEAVE_KIND_LABELS[request.kind].toLowerCase()}`, detail: `${rangeLabel(request.from, request.to, settings.locale)} · ${request.reason}`, to: '/nomina?tab=solicitudes', leave: request })
        }
      }
      if (session.can('payroll')) {
        const due = duePayroll(payroll.employees, payroll.payments, payroll.sales, data.returns, today)
        if (due.length) {
          const mail = payrollEmail(due, settings, payroll.users, today)
          notices.push({ id: `payroll-${due.map((item) => `${item.employee.id}:${item.payDate}`).join('-')}`, kind: 'payroll', title: `Día de pago: ${due.length} ${due.length === 1 ? 'empleado' : 'empleados'} por pagar`, detail: `${due.slice(0, 3).map((item) => `${item.employee.userName} ${money(item.amount)}`).join(', ')}${due.length > 3 ? '…' : ''} · Total ${money(mail.total)}`, to: '/nomina', email: mail.href })
        }
      }
      for (const request of payroll.requests.filter((item) => item.userId === session.user?.id && (item.status === 'approved' || item.status === 'rejected') && !item.seen)) {
        notices.push({ id: `leave-done-${request.id}`, kind: 'leave', title: `Tu solicitud de ${LEAVE_KIND_LABELS[request.kind].toLowerCase()} fue ${request.status === 'approved' ? 'aprobada' : 'rechazada'}`, detail: rangeLabel(request.from, request.to, settings.locale), to: '/mi-cuenta?tab=descanso' })
      }
    }
    if (session.can('clients')) {
      const overdue = data.credits.filter((credit) => customerSchedule(data.sales.filter((sale) => sale.customerName === credit.customerName), data.returns, credit.balance, now).some((item) => item.status === 'overdue'))
      if (overdue.length) {
        notices.push({
          id: `credit-${overdue.map((item) => item.id).join('-')}`,
          kind: 'credit',
          title: `${overdue.length} ${overdue.length === 1 ? 'cliente con cuota vencida' : 'clientes con cuotas vencidas'}`,
          detail: overdue.slice(0, 3).map((item) => item.customerName).join(', '),
          to: '/clientes',
        })
      }
    }
    if (session.can('expirations') && settings.modules.expirations) {
      const limit = startOfLocalDay(new Date(now)) + 30 * 86_400_000
      const soon = data.expiring.filter((product) => fromDateInput(product.expiresAt!) <= limit)
      if (soon.length) {
        notices.push({
          id: `expiry-${soon.map((item) => item.id).join('-')}`,
          kind: 'expiry',
          title: `${soon.length} ${soon.length === 1 ? 'producto vencido o por vencer' : 'productos vencidos o por vencer'}`,
          detail: soon.slice(0, 3).map((item) => item.name).join(', '),
          to: '/vencimientos',
        })
      }
    }
    if (data.warranties && settings.modules.returns && session.can('salesWarranties')) {
      notices.push({ id: `warranty-${data.warranties}`, kind: 'warranty', title: `${data.warranties} ${data.warranties === 1 ? 'garantía pendiente' : 'garantías pendientes'}`, detail: 'Revisa los reclamos de clientes.', to: '/devoluciones' })
    }
    if (data.syncErrors.length && (session.admin || session.can('backups'))) {
      const reason = data.syncErrors.find((item) => item.lastError)?.lastError
      notices.push({ id: `sync-${data.syncErrors.length}`, kind: 'sync', title: 'Error de sincronización', detail: reason || `${data.syncErrors.length} cambios no se pudieron enviar a la nube.`, to: '/respaldos' })
    }
    return notices
  }, [data, payroll, today, session])
}

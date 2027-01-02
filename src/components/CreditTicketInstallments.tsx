import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import { customerSchedule } from '../lib/credit'
import { formatDate } from '../lib/dates'
import { formatMoney } from '../lib/money'
import type { AppSettings, CreditPayment } from '../types'

export function usePendingCreditInstallments(payment: CreditPayment) {
  return useLiveQuery(async () => {
    const balance = payment.balanceAfter ?? 0
    if (balance <= 0) return []
    const sales = payment.customerId
      ? await db.sales.where('customerId').equals(payment.customerId).toArray()
      : await db.sales.filter((sale) => sale.customerName === payment.customerName).toArray()
    const returns = await db.returns.toArray()
    return customerSchedule(sales, returns, balance).filter((item) => item.status !== 'paid')
  }, [payment.customerId, payment.customerName, payment.balanceAfter])
}

export function CreditTicketInstallments({ payment, settings }: { payment: CreditPayment; settings: AppSettings }) {
  const items = usePendingCreditInstallments(payment) ?? []
  if (!items.length) return null
  return (
    <div className="mt-1">
      {items.map((item) => (
        <p key={`${item.saleId}-${item.number}-${item.dueAt}`} className="ticket-cuota text-[11px] font-bold" style={{ fontWeight: 700 }}>
          {item.number}.ª cuota {formatDate(item.dueAt, settings.locale)} · {formatMoney(Math.max(0, item.amount - item.paid), settings.locale, settings.currency)}
        </p>
      ))}
    </div>
  )
}

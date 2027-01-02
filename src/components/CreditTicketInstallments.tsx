import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import { creditPaymentTicketSummary } from '../lib/creditTicket'
import type { AppSettings, CreditPayment } from '../types'

export function useCreditPaymentTicketSummary(payment: CreditPayment, settings: AppSettings) {
  return useLiveQuery(async () => {
    const sales = payment.customerId
      ? await db.sales.where('customerId').equals(payment.customerId).toArray()
      : await db.sales.filter((sale) => sale.customerName === payment.customerName).toArray()
    const returns = await db.returns.toArray()
    return creditPaymentTicketSummary(sales, returns, payment, settings)
  }, [payment.customerId, payment.customerName, payment.balanceAfter, payment.balanceBefore, payment.amount, settings.locale, settings.currency])
}

export function CreditTicketInstallments({ payment, settings }: { payment: CreditPayment; settings: AppSettings }) {
  const summary = useCreditPaymentTicketSummary(payment, settings)
  if (!summary) return null
  if (!summary.paid.length && !summary.next && !summary.settled) return null
  return (
    <div className="mt-1">
      {summary.paid.map((line) => (
        <p key={line} className="ticket-cuota text-[11px] font-bold line-through" style={{ fontWeight: 700, textDecoration: 'line-through' }}>
          {line}
        </p>
      ))}
      {summary.settled ? (
        <p className="ticket-cuota text-[11px] font-bold" style={{ fontWeight: 700 }}>CRÉDITO LIQUIDADO</p>
      ) : (
        <>
          {summary.next ? <p className="ticket-cuota text-[11px] font-bold" style={{ fontWeight: 700 }}>{summary.next}</p> : null}
          {summary.remain ? <p className="text-[11px]">{summary.remain}</p> : null}
        </>
      )}
    </div>
  )
}

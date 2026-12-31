import { Banknote, Truck } from 'lucide-react'

export function PendingBadge({ kind, amount }: { kind: 'cod' | 'delivery'; amount?: string }) {
  const Icon = kind === 'cod' ? Banknote : Truck
  return (
    <span className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide" style={kind === 'cod' ? { background: '#f97316', color: '#1c0a00' } : { background: '#fbbf24', color: '#1f1300' }}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      {kind === 'cod' ? `Pago contra entrega${amount ? ` · ${amount}` : ''}` : 'Pendiente de entrega'}
    </span>
  )
}

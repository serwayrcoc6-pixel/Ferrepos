import type { LucideIcon } from 'lucide-react'
import type { CSSProperties } from 'react'

export type ExecTone = 'cyan' | 'emerald' | 'violet' | 'amber' | 'rose' | 'sky'

const TONES: Record<ExecTone, string> = {
  cyan: '#22d3ee',
  emerald: '#34d399',
  violet: '#a78bfa',
  amber: '#fbbf24',
  rose: '#fb7185',
  sky: '#60a5fa',
}

export function ExecutiveCard({ icon: Icon, label, value, hint, tone = 'cyan', progress, badge }: {
  icon: LucideIcon
  label: string
  value: string
  hint?: string
  tone?: ExecTone
  progress?: number
  badge?: string
}) {
  return (
    <article className="glass exec-card relative min-w-0 overflow-hidden rounded-3xl p-3 sm:p-5" style={{ '--exec': TONES[tone] } as CSSProperties}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="exec-icon grid h-10 w-10 shrink-0 place-items-center rounded-2xl">
          <Icon className="h-5 w-5" />
        </span>
        {badge ? <span className="exec-badge rounded-full px-2 py-0.5 text-[11px] font-semibold">{badge}</span> : null}
      </div>
      <p className="mt-3 text-xs font-medium uppercase tracking-[0.14em] text-slate-400">{label}</p>
      <p className="mt-1 truncate text-lg font-semibold tracking-tight tabular-nums sm:text-2xl" title={value}>{value}</p>
      {progress != null ? (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
          <div className="exec-bar h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
        </div>
      ) : null}
      {hint ? <p className="mt-2 text-xs leading-snug text-slate-500">{hint}</p> : null}
    </article>
  )
}

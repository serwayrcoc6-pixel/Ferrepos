import { ChevronDown, ChevronUp } from 'lucide-react'
import { useState } from 'react'

export function useShowMore<T>(items: T[], size = 10, resetKey: unknown = '') {
  const [state, setState] = useState({ key: resetKey, limit: size })
  const limit = Object.is(state.key, resetKey) ? state.limit : size
  return {
    page: items.slice(0, limit),
    more: (
      <ShowMore
        shown={Math.min(limit, items.length)}
        total={items.length}
        size={size}
        onMore={() => setState({ key: resetKey, limit: limit + size })}
        onLess={() => setState({ key: resetKey, limit: size })}
      />
    ),
  }
}

export function ShowMore({ shown, total, size, onMore, onLess }: { shown: number; total: number; size: number; onMore: () => void; onLess: () => void }) {
  if (total <= size) return null
  const remaining = total - shown
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 px-3 py-3 text-xs text-slate-400">
      <span>Mostrando {shown} de {total}</span>
      {remaining > 0 ? (
        <button type="button" onClick={onMore} className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-400/15 px-4 py-2 text-sm font-semibold text-cyan-200">
          Ver más <span className="text-xs font-normal opacity-80">({Math.min(size, remaining)})</span>
          <ChevronDown className="h-4 w-4" />
        </button>
      ) : null}
      {shown > size ? (
        <button type="button" onClick={onLess} className="inline-flex items-center gap-1 rounded-xl bg-white/10 px-3 py-2 text-xs text-slate-200">
          Ver menos <ChevronUp className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  )
}

export function Switch({ label, help, checked, onChange, disabled = false }: { label: string; help?: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`flex items-start justify-between gap-3 rounded-2xl bg-white/5 px-3 py-2.5 text-sm ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <span>
        <span className="block">{label}</span>
        {help ? <span className="mt-0.5 block text-xs text-slate-400">{help}</span> : null}
      </span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span aria-hidden className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition peer-focus-visible:ring-2 peer-focus-visible:ring-cyan-300 ${checked ? 'bg-cyan-400' : 'bg-slate-500/60'}`}>
        <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition ${checked ? 'translate-x-5' : ''}`} />
      </span>
    </label>
  )
}

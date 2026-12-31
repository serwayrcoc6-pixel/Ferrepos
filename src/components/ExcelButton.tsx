import { FileSpreadsheet } from 'lucide-react'
import { useState } from 'react'

export function ExcelButton({ onExport, label = 'Exportar Excel', disabled = false }: { onExport: () => Promise<void>; label?: string; disabled?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run() {
    setBusy(true)
    setError('')
    try {
      await onExport()
    } catch (err) {
      setError(err instanceof Error ? `No se pudo generar el Excel: ${err.message}` : 'No se pudo generar el Excel.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <button type="button" disabled={disabled || busy} onClick={() => void run()} className="inline-flex items-center justify-center gap-2 rounded-2xl bg-white/10 px-4 py-2.5 text-sm font-medium disabled:opacity-50">
        <FileSpreadsheet className="h-4 w-4 text-emerald-400" />{busy ? 'Generando…' : label}
      </button>
      {error ? <span role="alert" className="text-xs text-orange-300">{error}</span> : null}
    </span>
  )
}

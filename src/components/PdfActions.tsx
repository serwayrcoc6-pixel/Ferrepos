import { FileDown, Send } from 'lucide-react'
import { useState } from 'react'
import { downloadPremiumPdf, sharePremiumPdf, type PremiumDocument } from '../lib/premiumPdf'
import type { AppSettings } from '../types'

export function PdfActions({ build, settings, compact = false }: { build: () => PremiumDocument; settings: AppSettings; compact?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const size = compact ? 'rounded-xl px-3 py-2 text-xs' : 'rounded-2xl px-4 py-3 text-sm font-medium'

  async function run(action: () => Promise<string | void>) {
    setBusy(true)
    setNotice('')
    try {
      setNotice((await action()) || '')
    } catch (err) {
      setNotice(err instanceof Error ? `No se pudo crear el PDF: ${err.message}` : 'No se pudo crear el PDF.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={compact ? 'contents' : 'grid gap-2 sm:grid-cols-2'}>
      <button type="button" disabled={busy} onClick={() => void run(() => downloadPremiumPdf(build(), settings))} className={`inline-flex items-center justify-center gap-1.5 bg-white/10 disabled:opacity-50 ${size}`}>
        <FileDown className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} /> Descargar PDF
      </button>
      <button type="button" disabled={busy} onClick={() => void run(() => sharePremiumPdf(build(), settings))} className={`inline-flex items-center justify-center gap-1.5 bg-white/10 disabled:opacity-50 ${size}`}>
        <Send className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} /> Enviar PDF
      </button>
      {notice ? <p role="status" className={`text-xs text-cyan-200 ${compact ? 'basis-full' : 'sm:col-span-2'}`}>{notice}</p> : null}
    </div>
  )
}

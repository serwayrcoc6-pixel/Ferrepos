import { X } from 'lucide-react'
import { CloudAuthForm } from './CloudAuthForm'

export function CloudAuthDialog({ onClose, onConnected }: { onClose: () => void; onConnected?: (email: string) => void }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-3" onClick={onClose}>
      <div
        role="dialog"
        aria-label="Conectar nube"
        onClick={(event) => event.stopPropagation()}
        className="panel-solid max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-3xl p-5"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-semibold">Conectar nube</h3>
          <button type="button" onClick={onClose} className="rounded-full bg-white/10 p-2" aria-label="Cerrar">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="mb-3 text-sm text-slate-400">La sincronización pide una sesión de Supabase. Inicia sesión para continuar.</p>
        <CloudAuthForm onConnected={onConnected} />
      </div>
    </div>
  )
}

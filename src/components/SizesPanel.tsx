import { useLiveQuery } from 'dexie-react-hooks'
import { Pencil, Shirt, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useSession } from '../context/SessionContext'
import { db, getSettings } from '../db/database'
import { deleteSizeGroup, saveSizeGroup } from '../db/logistics'
import { parseSizes, sizeGroups } from '../lib/sizes'
import type { SizeGroup } from '../types'
import { ConfirmDelete } from './RecordDialogs'
import { Switch } from './Switch'

const EMPTY = { name: '', sizes: '', active: true }

export function SizesPanel() {
  const session = useSession()
  const settings = useLiveQuery(() => getSettings())
  const products = useLiveQuery(() => db.products.toArray(), [], [])
  const [form, setForm] = useState(EMPTY)
  const [editing, setEditing] = useState<SizeGroup | null>(null)
  const [removing, setRemoving] = useState<SizeGroup | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const groups = sizeGroups(settings)
  const preview = parseSizes(form.sizes)
  const canEdit = session.can('adminEdit')
  const showForm = editing ? canEdit : session.can('adminCreate')

  function reset() {
    setEditing(null)
    setForm(EMPTY)
  }

  async function run(action: () => Promise<void>, message: string) {
    setError('')
    setNotice('')
    try {
      await action()
      setNotice(message)
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el grupo de tallas.')
      return false
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (await run(() => saveSizeGroup({ id: editing?.id, name: form.name, sizes: preview, active: form.active }), editing ? 'Grupo de tallas actualizado.' : 'Grupo de tallas creado.')) reset()
  }

  return (
    <div className="space-y-4">
      {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
      {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
      <div className={`grid gap-4 ${showForm ? 'lg:grid-cols-[minmax(0,1fr)_22rem]' : ''}`}>
        <section className="glass min-w-0 rounded-3xl p-4">
          {groups.length === 0 ? <p className="py-8 text-center text-sm text-slate-400">Todavía no hay grupos de tallas.</p> : null}
          <ul className="space-y-2" aria-label="Grupos de tallas">
            {groups.map((group) => {
              const count = (products ?? []).filter((product) => product.sizeGroup === group.id && product.size).length
              return (
                <li key={group.id} className={`flex flex-wrap items-center gap-3 rounded-2xl bg-white/5 p-3 ${group.active ? '' : 'opacity-60'}`}>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{group.name}{group.active ? '' : <span className="ml-2 text-xs text-slate-400">Inactivo</span>}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {group.sizes.map((size) => <span key={size} className="rounded-lg bg-cyan-400/10 px-2 py-0.5 text-xs text-cyan-200">{size}</span>)}
                    </div>
                    <p className="mt-1.5 text-xs text-slate-400">{count} {count === 1 ? 'producto' : 'productos'}</p>
                  </div>
                  {canEdit ? <>
                    <button type="button" onClick={() => { setEditing(group); setForm({ name: group.name, sizes: group.sizes.join(', '), active: group.active }); setError(''); setNotice('') }} aria-label={`Editar tallas ${group.name}`} className="rounded-xl bg-white/10 p-2"><Pencil className="h-4 w-4" /></button>
                    <button type="button" onClick={() => void run(() => saveSizeGroup({ ...group, active: !group.active }), group.active ? 'Grupo desactivado.' : 'Grupo activado.')} className={`rounded-xl px-3 py-2 text-xs ${group.active ? 'bg-white/10' : 'bg-cyan-400 font-semibold text-slate-950'}`}>{group.active ? 'Desactivar' : 'Activar'}</button>
                  </> : null}
                  {session.can('adminDelete') ? <button type="button" onClick={() => setRemoving(group)} aria-label={`Eliminar tallas ${group.name}`} className="rounded-xl bg-white/10 p-2 status-text-out"><Trash2 className="h-4 w-4" /></button> : null}
                </li>
              )
            })}
          </ul>
          <p className="mt-3 text-xs text-slate-400">Asigna una talla a cada producto desde Inventario. Útil para equipo de seguridad, botas, guantes y uniformes.</p>
        </section>
        {showForm ? (
          <form onSubmit={(event) => void submit(event)} className="glass h-fit space-y-3 rounded-3xl p-5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-lg font-semibold"><Shirt className="h-5 w-5 text-cyan-300" />{editing ? `Editar ${editing.name}` : 'Nuevo grupo de tallas'}</h3>
              {editing ? <button type="button" onClick={reset} className="rounded-full bg-white/10 px-3 py-1 text-xs">Cancelar</button> : null}
            </div>
            <label className="block text-xs text-slate-400">Nombre del grupo
              <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className="field mt-1" placeholder="Ej. Cascos" required />
            </label>
            <label className="block text-xs text-slate-400">Tallas
              <input value={form.sizes} onChange={(event) => setForm({ ...form, sizes: event.target.value })} className="field mt-1" placeholder="S, M, L, XL o 38-44" required />
              <span className="mt-1 block">Separa con comas o escribe un rango numérico como 38-44.</span>
            </label>
            {preview.length ? <div className="flex flex-wrap gap-1">{preview.map((size) => <span key={size} className="rounded-lg bg-white/10 px-2 py-0.5 text-xs">{size}</span>)}</div> : null}
            <Switch label="Grupo activo" checked={form.active} onChange={(active) => setForm({ ...form, active })} />
            <button type="submit" className="w-full rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950">{editing ? 'Guardar cambios' : 'Crear grupo de tallas'}</button>
          </form>
        ) : null}
      </div>
      {removing ? <ConfirmDelete title="Eliminar grupo de tallas" message={`Se eliminará ${removing.name}. Los productos que ya tienen una talla la conservan.`} onClose={() => setRemoving(null)} onConfirm={async () => { await deleteSizeGroup(removing.id); if (editing?.id === removing.id) reset(); setNotice('Grupo de tallas eliminado.') }} /> : null}
    </div>
  )
}

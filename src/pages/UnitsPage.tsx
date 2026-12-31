import { useLiveQuery } from 'dexie-react-hooks'
import { Pencil, Ruler, Shirt, Trash2 } from 'lucide-react'
import { ConfirmDelete } from '../components/RecordDialogs'
import { SizesPanel } from '../components/SizesPanel'
import { useSession } from '../context/SessionContext'
import { useState, type FormEvent } from 'react'
import { Switch } from '../components/Switch'
import { WeightUnitSetting } from '../components/WeightUnitSetting'
import { db, getSettings } from '../db/database'
import { deleteUnit, saveUnit, unitLocked } from '../db/logistics'
import { formatKg, measureUnits, systemWeightUnit, toKg, unitEquivalence, unitKg, WEIGHT_REFERENCE, weightInput, weightShort } from '../lib/logistics'
import type { UnitDefinition } from '../types'

const EMPTY = { name: '', abbreviation: '', factor: '1', base: 'Unidad', active: true }

export function UnitsPage() {
  const session = useSession()
  const [tab, setTab] = useState<'units' | 'sizes'>('units')
  const [removing, setRemoving] = useState<UnitDefinition | null>(null)
  const settings = useLiveQuery(() => getSettings())
  const products = useLiveQuery(() => db.products.toArray(), [], [])
  const [form, setForm] = useState(EMPTY)
  const [editing, setEditing] = useState<UnitDefinition | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const units = measureUnits(settings)
  const weight = systemWeightUnit(settings ?? null)
  const factorFor = (unit: UnitDefinition) => (unit.base === WEIGHT_REFERENCE ? weightInput(unit.factor, 'kg', weight) : String(unit.factor))
  const usage = new Map<string, number>()
  for (const product of products ?? []) usage.set(product.unit ?? 'Unidad', (usage.get(product.unit ?? 'Unidad') ?? 0) + 1)
  const locked = editing ? unitLocked(editing.name) : false

  function edit(unit: UnitDefinition) {
    setEditing(unit)
    setForm({ name: unit.name, abbreviation: unit.abbreviation, factor: factorFor(unit), base: unit.base === unit.name ? '' : unit.base, active: unit.active })
    setError('')
    setNotice('')
  }

  function reset() {
    setEditing(null)
    setForm(EMPTY)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setNotice('')
    try {
      const typed = Number(form.factor.replace(',', '.'))
      const factor = !form.base ? 1 : form.base !== WEIGHT_REFERENCE ? typed : editing?.base === WEIGHT_REFERENCE && form.factor === factorFor(editing) ? editing.factor : toKg(typed, weight)
      await saveUnit({ id: editing?.id, name: form.name, abbreviation: form.abbreviation, factor, base: form.base, active: form.active })
      setNotice(editing ? 'Unidad actualizada.' : 'Unidad creada.')
      reset()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la unidad.')
    }
  }

  async function toggle(unit: UnitDefinition) {
    setError('')
    setNotice('')
    try {
      await saveUnit({ ...unit, active: !unit.active })
      if (editing?.id === unit.id) reset()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar la unidad.')
    }
  }

  const references = units.filter((unit) => unit.id !== editing?.id)
  const sizesOn = settings?.modules.sizes !== false
  const showForm = session.can(editing ? 'adminEdit' : 'adminCreate')

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Administración</p>
        <h2 className="mt-1 text-3xl font-semibold">Unidades de Medida</h2>
        <p className="mt-1 text-sm text-slate-400">Crea, edita o desactiva las unidades con las que vendes y define su equivalencia.</p>
      </div>
      {sizesOn ? (
        <div className="flex w-fit rounded-full bg-white/5 p-1 text-sm" role="tablist" aria-label="Unidades y tallas">
          <button type="button" role="tab" aria-selected={tab === 'units'} onClick={() => setTab('units')} className={`inline-flex items-center gap-2 rounded-full px-4 py-2 ${tab === 'units' ? 'bg-cyan-400 text-slate-950' : ''}`}><Ruler className="h-4 w-4" />Unidades</button>
          <button type="button" role="tab" aria-selected={tab === 'sizes'} onClick={() => setTab('sizes')} className={`inline-flex items-center gap-2 rounded-full px-4 py-2 ${tab === 'sizes' ? 'bg-cyan-400 text-slate-950' : ''}`}><Shirt className="h-4 w-4" />Tallas</button>
        </div>
      ) : null}
      {sizesOn && tab === 'sizes' ? <SizesPanel /> : <>
      <section className="glass rounded-3xl p-4"><div className="max-w-md"><WeightUnitSetting /></div></section>
      {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
      {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}

      <div className={`grid gap-4 ${showForm ? 'lg:grid-cols-[minmax(0,1fr)_22rem]' : ''}`}>
        <section className="glass min-w-0 rounded-3xl p-4">
          <ul className="space-y-2" aria-label="Unidades de medida">
            {units.map((unit) => {
              const kg = unitKg(units, unit.name)
              const count = usage.get(unit.name) ?? 0
              return (
                <li key={unit.id} className={`flex flex-wrap items-center gap-3 rounded-2xl bg-white/5 p-3 ${unit.active ? '' : 'opacity-60'}`}>
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-cyan-400/10 text-xs font-semibold text-cyan-300">{unit.abbreviation}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{unit.name}{unit.active ? '' : <span className="ml-2 text-xs text-slate-400">Inactiva</span>}</p>
                    <p className="text-xs text-slate-400">
                      {unit.base === unit.name ? 'Unidad base' : `1 ${unit.name} = ${unitEquivalence(unit, weight)}`}
                      {kg && unit.base !== WEIGHT_REFERENCE ? ` · ${formatKg(kg, weight)}` : ''} · {count} {count === 1 ? 'producto' : 'productos'}
                    </p>
                  </div>
                  {session.can('adminEdit') ? <>
                  <button type="button" onClick={() => edit(unit)} aria-label={`Editar ${unit.name}`} className="rounded-xl bg-white/10 p-2"><Pencil className="h-4 w-4" /></button>
                  <button type="button" onClick={() => void toggle(unit)} aria-label={`${unit.active ? 'Desactivar' : 'Activar'} ${unit.name}`} className={`rounded-xl px-3 py-2 text-xs ${unit.active ? 'bg-white/10' : 'bg-cyan-400 font-semibold text-slate-950'}`}>{unit.active ? 'Desactivar' : 'Activar'}</button>
                  </> : null}
                  {session.can('adminDelete') && !unitLocked(unit.name) && count === 0 ? <button type="button" onClick={() => setRemoving(unit)} aria-label={`Eliminar ${unit.name}`} className="rounded-xl bg-white/10 p-2 status-text-out"><Trash2 className="h-4 w-4" /></button> : null}
                </li>
              )
            })}
          </ul>
          <p className="mt-3 text-xs text-slate-400">Las unidades inactivas dejan de aparecer al crear productos. Los productos que ya las usan las conservan.</p>
        </section>

        {showForm ? <form onSubmit={(event) => void submit(event)} className="glass h-fit space-y-3 rounded-3xl p-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-lg font-semibold"><Ruler className="h-5 w-5 text-cyan-300" />{editing ? `Editar ${editing.name}` : 'Nueva unidad'}</h3>
            {editing ? <button type="button" onClick={reset} className="rounded-full bg-white/10 px-3 py-1 text-xs">Cancelar</button> : null}
          </div>
          <label className="block text-xs text-slate-400">Nombre
            <input value={form.name} disabled={locked} onChange={(event) => setForm({ ...form, name: event.target.value })} className="field mt-1 disabled:opacity-60" placeholder="Ej. Cubeta" required />
          </label>
          <label className="block text-xs text-slate-400">Abreviatura
            <input value={form.abbreviation} maxLength={6} onChange={(event) => setForm({ ...form, abbreviation: event.target.value })} className="field mt-1" placeholder="Ej. cub" />
          </label>
          <label className="block text-xs text-slate-400">Unidad de referencia
            <select value={form.base} onChange={(event) => setForm({ ...form, base: event.target.value })} className="field mt-1">
              <option value="">Ninguna (unidad base)</option>
              <option value={WEIGHT_REFERENCE}>{weightShort(weight)} (peso)</option>
              {references.map((unit) => <option key={unit.id} value={unit.name}>{unit.name}</option>)}
            </select>
          </label>
          {form.base ? (
            <label className="block text-xs text-slate-400">Factor de equivalencia
              <input value={form.factor} onChange={(event) => setForm({ ...form, factor: event.target.value })} className="field mt-1" inputMode="decimal" required />
              <span className="mt-1 block">1 {form.name.trim() || 'unidad'} = {form.factor || '?'} {form.base === WEIGHT_REFERENCE ? weightShort(weight) : form.base}</span>
            </label>
          ) : null}
          <Switch label="Unidad activa" checked={form.active} onChange={(active) => setForm({ ...form, active })} />
          <button type="submit" className="w-full rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950">{editing ? 'Guardar cambios' : 'Crear unidad'}</button>
        </form> : null}
      </div>
      </>}
      {removing ? <ConfirmDelete title="Eliminar unidad" message={`Se eliminará la unidad ${removing.name}.`} onClose={() => setRemoving(null)} onConfirm={async () => { await deleteUnit(removing.id); if (editing?.id === removing.id) reset(); setNotice('Unidad eliminada.') }} /> : null}
    </div>
  )
}

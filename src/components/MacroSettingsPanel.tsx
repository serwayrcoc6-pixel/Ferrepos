import { useLiveQuery } from 'dexie-react-hooks'
import { Keyboard, Pencil, Plus, RotateCcw, Trash2, Zap } from 'lucide-react'
import { useState, type KeyboardEvent } from 'react'
import { db, getSettings } from '../db/database'
import { saveMacroSettings } from '../db/operations'
import { newId } from '../lib/logistics'
import { COMMANDS, commandForKey, describeStep, keyCombo, macroSettings, shortcutFor, STEP_LABELS } from '../lib/macros'
import { PAYMENT_LABELS, type CommandId, type DeliveryMode, type DiscountMode, type Macro, type MacroSettings, type MacroStep, type PaymentMethod } from '../types'
import { Switch } from './Switch'

const KINDS = Object.keys(STEP_LABELS) as MacroStep['kind'][]

export function MacroSettingsPanel({ enabled, onToggle }: { enabled: boolean; onToggle: (value: boolean) => void }) {
  const settings = useLiveQuery(() => getSettings())
  const products = useLiveQuery(() => db.products.orderBy('name').toArray(), [], [])
  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), [], [])
  const [draft, setDraft] = useState<Macro | null>(null)
  const [nextKind, setNextKind] = useState<MacroStep['kind']>('discount')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const config = macroSettings(settings)
  const names = {
    product: (id: number) => (products ?? []).find((item) => item.id === id)?.name ?? 'producto eliminado',
    customer: (id: number) => (customers ?? []).find((item) => item.id === id)?.name ?? 'cliente eliminado',
  }

  async function save(next: MacroSettings, text = 'Cambios aplicados en el Punto de Venta.') {
    try {
      await saveMacroSettings(next)
      setMessage({ ok: true, text })
      return true
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'No se pudo guardar.' })
      return false
    }
  }

  function setKey(id: CommandId, key: string) {
    const owner = commandForKey(config, key)
    if (owner && owner !== id) {
      setMessage({ ok: false, text: `${key} ya está asignado a ${COMMANDS.find((command) => command.id === owner)?.label}.` })
      return
    }
    void save({ ...config, shortcuts: { ...config.shortcuts, [id]: key } }, key ? `Atajo ${key} guardado.` : 'Atajo desactivado.')
  }

  function capture(id: CommandId, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Tab') return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') { event.currentTarget.blur(); return }
    if (event.key === 'Backspace' || event.key === 'Delete') { setKey(id, ''); return }
    const combo = keyCombo(event)
    if (combo) { setKey(id, combo); event.currentTarget.blur() }
    else if (!['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) setMessage({ ok: false, text: 'Usa una tecla de F1 a F12 o una combinación con Ctrl o Alt.' })
  }

  function newStep(kind: MacroStep['kind']): MacroStep {
    switch (kind) {
      case 'product': return { kind, productId: products?.[0]?.id ?? 0, qty: 1 }
      case 'customer': return { kind, customerId: customers?.[0]?.id ?? 0 }
      case 'discount': return { kind, mode: 'percent', value: 5 }
      case 'delivery': return { kind, mode: 'delivery' }
      case 'payment': return { kind, method: 'cash' }
      default: return { kind }
    }
  }

  function updateStep(index: number, step: MacroStep) {
    setDraft((current) => current && { ...current, steps: current.steps.map((item, i) => (i === index ? step : item)) })
  }

  async function saveDraft() {
    if (!draft) return
    const name = draft.name.trim()
    const fail = (text: string) => setMessage({ ok: false, text })
    if (!name) return fail('Escribe un nombre para la macro.')
    if (!draft.steps.length) return fail('Agrega al menos una acción.')
    for (const [index, step] of draft.steps.entries()) {
      if (step.kind === 'discount' && (!(step.value > 0) || (step.mode === 'percent' && step.value > 100))) return fail('Revisa el valor del descuento.')
      if (step.kind === 'product' && (!step.productId || !(step.qty > 0))) return fail('Elige un producto y una cantidad válida.')
      if (step.kind === 'customer' && !step.customerId) return fail('Elige un cliente.')
      if ((step.kind === 'checkout' || step.kind === 'hold') && index !== draft.steps.length - 1) return fail('Cobrar o poner en espera debe ser la última acción.')
    }
    const record = { ...draft, name }
    const exists = config.items.some((item) => item.id === record.id)
    const items = exists ? config.items.map((item) => (item.id === record.id ? record : item)) : [...config.items, record]
    if (await save({ ...config, items }, 'Macro guardada.')) setDraft(null)
  }

  const field = 'rounded-xl bg-black/30 px-2.5 py-2 text-sm outline-none ring-1 ring-white/10 focus:ring-cyan-400/60'

  return (
    <div className="grid gap-5">
      <div>
        <h3 className="font-semibold">Comandos y Macros Rápidos</h3>
        <p className="mt-1 text-xs text-slate-400">Atajos de teclado y acciones de un clic para cobrar más rápido. Cada cambio se aplica de inmediato.</p>
        <div className="mt-3"><Switch label="Activar Comandos y Macros Rápidos" help="Al desactivarlo, F1 abre el Punto de Venta y F2 el historial de ventas." checked={enabled} onChange={onToggle} /></div>
      </div>
      {message ? <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-cyan-200' : 'text-orange-300'}`}>{message.text}</p> : null}

      {enabled ? (
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h4 className="flex items-center gap-2 text-sm font-semibold"><Keyboard className="h-4 w-4 text-cyan-300" />Atajos de teclado</h4>
              <button type="button" onClick={() => void save({ ...config, shortcuts: Object.fromEntries(COMMANDS.map((command) => [command.id, command.key])) }, 'Atajos restablecidos.')} className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs"><RotateCcw className="h-3.5 w-3.5" />Restablecer</button>
            </div>
            <p className="mb-2 text-xs text-slate-400">Haz clic en un atajo y presiona la nueva tecla. Usa F1–F12 o una combinación con Ctrl o Alt. Retroceso lo desactiva.</p>
            <ul className="space-y-1.5" aria-label="Atajos de teclado">
              {COMMANDS.map((command) => {
                const key = shortcutFor(config, command.id)
                return (
                  <li key={command.id} className="flex items-center justify-between gap-3 rounded-2xl bg-white/5 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{command.label}</p>
                      <p className="text-xs text-slate-400">{command.hint}</p>
                    </div>
                    <input
                      readOnly
                      data-shortcut-capture=""
                      aria-label={`Atajo para ${command.label}`}
                      value={key}
                      placeholder="Sin atajo"
                      onKeyDown={(event) => capture(command.id, event)}
                      className={`${field} w-28 shrink-0 cursor-pointer text-center font-mono font-semibold text-cyan-200`}
                    />
                  </li>
                )
              })}
            </ul>
          </div>

          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h4 className="flex items-center gap-2 text-sm font-semibold"><Zap className="h-4 w-4 text-cyan-300" />Acciones automáticas de un clic</h4>
              <button type="button" onClick={() => { setDraft({ id: newId(), name: '', steps: [], active: true }); setMessage(null) }} className="flex items-center gap-1.5 rounded-xl bg-cyan-400 px-3 py-1.5 text-xs font-semibold text-slate-950"><Plus className="h-3.5 w-3.5" />Nueva macro</button>
            </div>
            <p className="mb-2 text-xs text-slate-400">Cada macro aparece como un botón en el Punto de Venta y ejecuta sus acciones en orden.</p>

            {draft ? (
              <div className="mb-3 grid grid-cols-1 gap-3 rounded-2xl border border-cyan-400/30 p-3" aria-label="Editor de macro">
                <label className="min-w-0 text-xs text-slate-400">Nombre de la macro
                  <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className="field mt-1" placeholder="Ej. Cliente frecuente 10%" maxLength={32} />
                </label>
                <ol className="min-w-0 space-y-2">
                  {draft.steps.map((step, index) => (
                    <li key={index} className="flex flex-wrap items-center gap-2 rounded-xl bg-white/5 p-2 text-sm">
                      <span className="grid h-6 w-6 place-items-center rounded-full bg-cyan-400/15 text-xs text-cyan-200">{index + 1}</span>
                      <span className="min-w-24 flex-1">{STEP_LABELS[step.kind]}</span>
                      {step.kind === 'discount' ? (
                        <>
                          <input aria-label={`Descuento del paso ${index + 1}`} type="number" min={0} value={step.value || ''} onChange={(event) => updateStep(index, { ...step, value: Number(event.target.value) })} className={`${field} w-20`} />
                          <select aria-label={`Tipo de descuento del paso ${index + 1}`} value={step.mode} onChange={(event) => updateStep(index, { ...step, mode: event.target.value as DiscountMode })} className={field}>
                            <option value="percent">%</option><option value="amount">Monto</option>
                          </select>
                        </>
                      ) : null}
                      {step.kind === 'payment' ? (
                        <select aria-label={`Método de pago del paso ${index + 1}`} value={step.method} onChange={(event) => updateStep(index, { ...step, method: event.target.value as PaymentMethod })} className={field}>
                          {(Object.entries(PAYMENT_LABELS) as [PaymentMethod, string][]).filter(([id]) => id !== 'cod' || settings?.modules.cod || step.method === 'cod').map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                        </select>
                      ) : null}
                      {step.kind === 'delivery' ? (
                        <select aria-label={`Entrega del paso ${index + 1}`} value={step.mode} onChange={(event) => updateStep(index, { ...step, mode: event.target.value as DeliveryMode })} className={field}>
                          <option value="pickup">Recogida</option><option value="delivery">Envío a domicilio</option>
                        </select>
                      ) : null}
                      {step.kind === 'customer' ? (
                        <select aria-label={`Cliente del paso ${index + 1}`} value={step.customerId} onChange={(event) => updateStep(index, { ...step, customerId: Number(event.target.value) })} className={`${field} max-w-48`}>
                          {(customers ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                        </select>
                      ) : null}
                      {step.kind === 'product' ? (
                        <>
                          <select aria-label={`Producto del paso ${index + 1}`} value={step.productId} onChange={(event) => updateStep(index, { ...step, productId: Number(event.target.value) })} className={`${field} max-w-48`}>
                            {(products ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                          </select>
                          <input aria-label={`Cantidad del paso ${index + 1}`} type="number" min={1} value={step.qty || ''} onChange={(event) => updateStep(index, { ...step, qty: Number(event.target.value) })} className={`${field} w-20`} />
                        </>
                      ) : null}
                      <button type="button" aria-label={`Quitar paso ${index + 1}`} onClick={() => setDraft({ ...draft, steps: draft.steps.filter((_, i) => i !== index) })} className="rounded-lg bg-white/10 p-2"><Trash2 className="h-3.5 w-3.5" /></button>
                    </li>
                  ))}
                </ol>
                <div className="flex min-w-0 gap-2">
                  <select aria-label="Acción a agregar" value={nextKind} onChange={(event) => setNextKind(event.target.value as MacroStep['kind'])} className={`${field} min-w-0 flex-1`}>
                    {KINDS.map((kind) => <option key={kind} value={kind}>{STEP_LABELS[kind]}</option>)}
                  </select>
                  <button type="button" onClick={() => setDraft({ ...draft, steps: [...draft.steps, newStep(nextKind)] })} className="shrink-0 rounded-xl bg-white/10 px-3 py-2 text-sm">Agregar acción</button>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => void saveDraft()} className="rounded-2xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950">Guardar macro</button>
                  <button type="button" onClick={() => setDraft(null)} className="rounded-2xl bg-white/10 px-4 py-2.5 text-sm">Cancelar</button>
                </div>
              </div>
            ) : null}

            {config.items.length === 0 ? <p className="rounded-2xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">Crea tu primera macro para tenerla a un clic en el Punto de Venta.</p> : (
              <ul className="space-y-2" aria-label="Macros configuradas">
                {config.items.map((macro) => (
                  <li key={macro.id} className={`flex flex-wrap items-center gap-2 rounded-2xl bg-white/5 p-3 ${macro.active ? '' : 'opacity-60'}`}>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{macro.name}</p>
                      <p className="text-xs text-slate-400">{macro.steps.map((step) => describeStep(step, names)).join(' → ')}</p>
                    </div>
                    <button type="button" aria-label={`${macro.active ? 'Desactivar' : 'Activar'} ${macro.name}`} onClick={() => void save({ ...config, items: config.items.map((item) => (item.id === macro.id ? { ...item, active: !item.active } : item)) })} className="rounded-xl bg-white/10 px-2.5 py-2 text-xs">{macro.active ? 'Desactivar' : 'Activar'}</button>
                    <button type="button" aria-label={`Editar ${macro.name}`} onClick={() => { setDraft(macro); setMessage(null) }} className="rounded-xl bg-white/10 p-2"><Pencil className="h-4 w-4" /></button>
                    <button type="button" aria-label={`Eliminar ${macro.name}`} onClick={() => window.confirm(`¿Eliminar la macro ${macro.name}?`) && void save({ ...config, items: config.items.filter((item) => item.id !== macro.id) }, 'Macro eliminada.')} className="rounded-xl bg-white/10 p-2 text-orange-200"><Trash2 className="h-4 w-4" /></button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}

import { PAYMENT_LABELS, type AppSettings, type CommandId, type Macro, type MacroSettings, type MacroStep } from '../types'

export const COMMANDS: { id: CommandId; label: string; hint: string; key: string }[] = [
  { id: 'newSale', label: 'Nueva Venta', hint: 'Abre el Punto de Venta o inicia una venta nueva.', key: 'F1' },
  { id: 'search', label: 'Buscar Producto', hint: 'Lleva el cursor al buscador de productos.', key: 'F2' },
  { id: 'discount', label: 'Aplicar Descuento', hint: 'Abre el descuento de la venta actual.', key: 'F4' },
  { id: 'calculator', label: 'Abrir Calculadora', hint: 'Muestra u oculta la calculadora rápida.', key: 'F8' },
  { id: 'hold', label: 'Poner Carrito en Espera', hint: 'Pausa la venta actual y libera la caja.', key: 'F9' },
  { id: 'checkout', label: 'Cobrar Rápido', hint: 'Cobra la venta; en efectivo usa el monto exacto si no se indicó otro.', key: 'F12' },
  { id: 'newCustomer', label: 'Nuevo Cliente', hint: 'Abre el alta rápida de cliente.', key: '' },
  { id: 'delivery', label: 'Envío a domicilio', hint: 'Alterna entre recogida y envío.', key: '' },
  { id: 'history', label: 'Historial de Ventas', hint: 'Abre el historial de ventas.', key: '' },
]

export const DEFAULT_MACROS: Macro[] = [
  { id: 'macro-efectivo', name: 'Efectivo exacto', active: true, steps: [{ kind: 'payment', method: 'cash' }, { kind: 'checkout' }] },
  { id: 'macro-tarjeta', name: 'Cobro con tarjeta', active: true, steps: [{ kind: 'payment', method: 'card' }, { kind: 'checkout' }] },
  { id: 'macro-mayoreo', name: 'Precio de mayoreo', active: true, steps: [{ kind: 'wholesale' }] },
  { id: 'macro-descuento', name: 'Descuento 5%', active: true, steps: [{ kind: 'discount', mode: 'percent', value: 5 }] },
]

export function macroSettings(settings?: Pick<AppSettings, 'macros'> | null): MacroSettings {
  return {
    shortcuts: settings?.macros?.shortcuts && typeof settings.macros.shortcuts === 'object' ? settings.macros.shortcuts : Object.fromEntries(COMMANDS.map((command) => [command.id, command.key])),
    items: Array.isArray(settings?.macros?.items) ? settings.macros.items : DEFAULT_MACROS,
  }
}

export function shortcutFor(config: MacroSettings, id: CommandId): string {
  return config.shortcuts[id] ?? ''
}

export function commandForKey(config: MacroSettings, key: string): CommandId | undefined {
  if (!key) return undefined
  return COMMANDS.find((command) => shortcutFor(config, command.id) === key)?.id
}

const MODIFIERS = new Set(['Control', 'Alt', 'Shift', 'Meta', 'AltGraph', 'CapsLock'])

export function keyCombo(event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>): string {
  if (MODIFIERS.has(event.key)) return ''
  const fn = /^F([1-9]|1[0-2])$/.test(event.key)
  let key = event.key
  if (event.code.startsWith('Key')) key = event.code.slice(3)
  else if (event.code.startsWith('Digit')) key = event.code.slice(5)
  else if (key.length === 1) key = key.toUpperCase()
  const parts = [event.ctrlKey ? 'Ctrl' : '', event.altKey ? 'Alt' : '', event.shiftKey ? 'Shift' : '', event.metaKey ? 'Meta' : ''].filter(Boolean)
  if (!fn && !(event.ctrlKey || event.altKey || event.metaKey)) return ''
  if (!fn && ['Escape', 'Enter', 'Tab', 'Backspace', 'Delete'].includes(key)) return ''
  return [...parts, key].join('+')
}

export const STEP_LABELS: Record<MacroStep['kind'], string> = {
  product: 'Agregar producto',
  customer: 'Elegir cliente',
  wholesale: 'Aplicar mayoreo al carrito',
  discount: 'Aplicar descuento',
  delivery: 'Tipo de entrega',
  payment: 'Método de pago',
  checkout: 'Cobrar',
  hold: 'Poner en espera',
}

export function describeStep(step: MacroStep, names: { product: (id: number) => string; customer: (id: number) => string }): string {
  switch (step.kind) {
    case 'product': return `Agregar ${step.qty} × ${names.product(step.productId)}`
    case 'customer': return `Cliente ${names.customer(step.customerId)}`
    case 'wholesale': return 'Mayoreo al carrito'
    case 'discount': return `Descuento ${step.mode === 'percent' ? `${step.value}%` : step.value}`
    case 'delivery': return step.mode === 'delivery' ? 'Envío a domicilio' : 'Recogida en tienda'
    case 'payment': return `Pago con ${PAYMENT_LABELS[step.method]}`
    case 'checkout': return 'Cobrar'
    case 'hold': return 'Poner en espera'
  }
}

export const COMMAND_EVENT = 'ferrepos-command'

let queued: CommandId | null = null

export function dispatchCommand(id: CommandId): void {
  window.dispatchEvent(new CustomEvent<CommandId>(COMMAND_EVENT, { detail: id }))
}

export function queueCommand(id: CommandId): void {
  queued = id
}

export function takeQueuedCommand(): CommandId | null {
  const id = queued
  queued = null
  return id
}

import type { AppSettings, PrintMode, PrintOperation } from '../types'
import { drawerReady, DRAWER_SETUP, openCashDrawer } from './printer'

export const PRINT_OPERATIONS: { id: PrintOperation; label: string }[] = [
  { id: 'sale', label: 'Ventas en POS' },
  { id: 'creditPayment', label: 'Abonos de crédito / deuda' },
  { id: 'purchase', label: 'Compras a proveedores' },
  { id: 'cashIn', label: 'Entradas / Añadir saldo a caja' },
  { id: 'cashOut', label: 'Salidas / Gastos de caja' },
  { id: 'shiftClose', label: 'Cierres de turno' },
]

export const PRINT_MODES: { id: PrintMode; label: string; help: string }[] = [
  { id: 'auto', label: 'Imprimir automáticamente', help: 'Sale directo al confirmar.' },
  { id: 'ask', label: 'Preguntar antes de imprimir', help: 'Muestra imprimir, PDF, envío o solo guardar.' },
  { id: 'off', label: 'No imprimir', help: 'Guarda el movimiento sin gastar papel.' },
]

export const DEFAULT_PRINT_RULES: Record<PrintOperation, PrintMode> = {
  sale: 'ask',
  creditPayment: 'ask',
  purchase: 'ask',
  cashIn: 'ask',
  cashOut: 'ask',
  shiftClose: 'ask',
}

export function printMode(settings: Pick<AppSettings, 'printRules'> | null | undefined, operation: PrintOperation): PrintMode {
  const mode = settings?.printRules?.[operation]
  return mode === 'auto' || mode === 'off' || mode === 'ask' ? mode : DEFAULT_PRINT_RULES[operation]
}

export async function pulseCashDrawer(settings: AppSettings): Promise<string> {
  if (!settings.cashDrawerAuto) return ''
  if (!drawerReady(settings)) return DRAWER_SETUP
  try {
    return await openCashDrawer(settings)
  } catch (err) {
    return err instanceof Error ? err.message : 'No se pudo abrir el cajón.'
  }
}

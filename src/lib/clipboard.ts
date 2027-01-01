import { getDesktop } from './desktop'

export async function copyText(value: string): Promise<void> {
  const text = value ?? ''
  if (!text) throw new Error('No hay texto para copiar.')
  const desktop = getDesktop()
  if (desktop?.copyText) {
    await desktop.copyText(text)
    return
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return
    }
  } catch {
    // Electron and some browsers block the async clipboard; the fallback below still copies.
  }
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.position = 'fixed'
  field.style.left = '-9999px'
  document.body.appendChild(field)
  field.select()
  const copied = document.execCommand('copy')
  document.body.removeChild(field)
  if (!copied) throw new Error('No se pudo copiar.')
}

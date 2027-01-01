import { DEFAULT_PRINTER, type AppSettings, type PrinterConnection, type PrinterSettings, type Sale, type TicketWidth } from '../types'
import { getDesktop } from './desktop'

interface UsbEndpoint { direction: 'in' | 'out'; type: string; endpointNumber: number }
interface UsbInterface { interfaceNumber: number; alternate: { interfaceClass: number; endpoints: UsbEndpoint[] } }
interface UsbDevice {
  vendorId: number
  productId: number
  productName?: string
  manufacturerName?: string
  opened: boolean
  configuration: { interfaces: UsbInterface[] } | null
  open(): Promise<void>
  close(): Promise<void>
  selectConfiguration(value: number): Promise<void>
  claimInterface(value: number): Promise<void>
  releaseInterface(value: number): Promise<void>
  transferOut(endpoint: number, data: BufferSource): Promise<{ status: string }>
}
interface SerialPort {
  getInfo(): { usbVendorId?: number; usbProductId?: number; bluetoothServiceClassId?: string | number }
  open(options: { baudRate: number }): Promise<void>
  close(): Promise<void>
  writable: WritableStream<Uint8Array> | null
}
interface BtCharacteristic {
  properties: { write: boolean; writeWithoutResponse: boolean }
  writeValueWithoutResponse(value: BufferSource): Promise<void>
  writeValueWithResponse(value: BufferSource): Promise<void>
}
interface BtDevice {
  name?: string
  gatt?: { connected: boolean; connect(): Promise<{ getPrimaryServices(): Promise<{ getCharacteristics(): Promise<BtCharacteristic[]> }[]> }> }
}
interface HardwareNavigator {
  usb?: EventTarget & { getDevices(): Promise<UsbDevice[]>; requestDevice(options: { filters: object[] }): Promise<UsbDevice> }
  serial?: EventTarget & { getPorts(): Promise<SerialPort[]>; requestPort(options?: object): Promise<SerialPort> }
  bluetooth?: { requestDevice(options: object): Promise<BtDevice>; getDevices?: () => Promise<BtDevice[]> }
}

const BT_SERVICES = [0x18f0, 0xff00, 0xffe0, 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', '49535343-fe7d-4ae5-8fa9-9fafd205e455']
const SERIAL_BT = '00001101-0000-1000-8000-00805f9b34fb'

const hardware = () => navigator as unknown as HardwareNavigator

export function printerSupport(): Record<PrinterConnection, boolean> {
  const nav = hardware()
  return { browser: true, usb: Boolean(nav.usb), serial: Boolean(nav.serial), bluetooth: Boolean(nav.bluetooth || nav.serial) }
}

export interface DetectedPrinter {
  key: string
  connection: Exclude<PrinterConnection, 'browser'>
  name: string
  vendorId?: number
  productId?: number
  device: UsbDevice | SerialPort | BtDevice
}

const hex = (value?: number) => (value ?? 0).toString(16).padStart(4, '0').toUpperCase()

function fromUsb(device: UsbDevice): DetectedPrinter {
  return {
    key: `usb-${device.vendorId}-${device.productId}`,
    connection: 'usb',
    name: [device.manufacturerName, device.productName].filter(Boolean).join(' ') || `USB ${hex(device.vendorId)}:${hex(device.productId)}`,
    vendorId: device.vendorId,
    productId: device.productId,
    device,
  }
}

function fromSerial(port: SerialPort, index: number): DetectedPrinter {
  const info = port.getInfo()
  const bluetooth = info.bluetoothServiceClassId != null
  return {
    key: `serial-${index}-${info.usbVendorId ?? 0}-${info.usbProductId ?? 0}`,
    connection: bluetooth ? 'bluetooth' : 'serial',
    name: bluetooth ? `Impresora Bluetooth (puerto serie ${index + 1})` : info.usbVendorId ? `Puerto USB serie ${hex(info.usbVendorId)}:${hex(info.usbProductId)}` : `Puerto serie ${index + 1}`,
    vendorId: info.usbVendorId,
    productId: info.usbProductId,
    device: port,
  }
}

let bluetoothDevice: BtDevice | null = null

export async function detectPrinters(): Promise<DetectedPrinter[]> {
  const nav = hardware()
  const found: DetectedPrinter[] = []
  if (nav.usb) found.push(...(await nav.usb.getDevices().catch(() => [])).map(fromUsb))
  if (nav.serial) found.push(...(await nav.serial.getPorts().catch(() => [])).map(fromSerial))
  const paired = nav.bluetooth?.getDevices ? await nav.bluetooth.getDevices().catch(() => []) : []
  for (const device of bluetoothDevice ? [bluetoothDevice, ...paired.filter((item) => item !== bluetoothDevice)] : paired) {
    found.push({ key: `bt-${device.name ?? 'printer'}`, connection: 'bluetooth', name: device.name || 'Impresora Bluetooth', device })
  }
  return found
}

export function watchPrinters(onChange: () => void): () => void {
  const nav = hardware()
  const targets = [nav.usb, nav.serial].filter((item): item is NonNullable<typeof item> => Boolean(item))
  for (const target of targets) {
    target.addEventListener('connect', onChange)
    target.addEventListener('disconnect', onChange)
  }
  return () => {
    for (const target of targets) {
      target.removeEventListener('connect', onChange)
      target.removeEventListener('disconnect', onChange)
    }
  }
}

export async function pairPrinter(connection: Exclude<PrinterConnection, 'browser'>): Promise<DetectedPrinter | null> {
  const nav = hardware()
  try {
    if (connection === 'usb' && nav.usb) return fromUsb(await nav.usb.requestDevice({ filters: [] }))
    if (connection === 'serial' && nav.serial) return fromSerial(await nav.serial.requestPort(), 0)
    if (connection === 'bluetooth') {
      if (nav.bluetooth) {
        bluetoothDevice = await nav.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BT_SERVICES })
        return { key: `bt-${bluetoothDevice.name ?? 'printer'}`, connection: 'bluetooth', name: bluetoothDevice.name || 'Impresora Bluetooth', device: bluetoothDevice }
      }
      if (nav.serial) return fromSerial(await nav.serial.requestPort({ allowedBluetoothServiceClassIds: [SERIAL_BT] }), 0)
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotFoundError') return null
    throw new Error('No se pudo conectar con la impresora. Revisa el cable o el Bluetooth e inténtalo de nuevo.')
  }
  throw new Error('Este navegador no admite esa conexión. Usa Chrome o Edge, o imprime desde el navegador.')
}

async function findConfigured(printer: PrinterSettings): Promise<DetectedPrinter | null> {
  const list = (await detectPrinters()).filter((item) => item.connection === printer.connection)
  const match = list.find((item) => printer.vendorId != null && item.vendorId === printer.vendorId && item.productId === printer.productId)
    ?? list.find((item) => item.name === printer.name)
    ?? (list.length === 1 ? list[0] : undefined)
  if (match) return match
  if (printer.connection === 'bluetooth') return pairPrinter('bluetooth')
  return null
}

async function send(target: DetectedPrinter, data: Uint8Array, baudRate: number): Promise<void> {
  if (target.connection === 'usb') {
    const device = target.device as UsbDevice
    if (!device.opened) await device.open()
    if (!device.configuration) await device.selectConfiguration(1)
    const interfaces = device.configuration?.interfaces ?? []
    const iface = interfaces.find((item) => item.alternate.interfaceClass === 7)
      ?? interfaces.find((item) => item.alternate.endpoints.some((ep) => ep.direction === 'out' && ep.type === 'bulk'))
    const endpoint = iface?.alternate.endpoints.find((ep) => ep.direction === 'out')
    if (!iface || !endpoint) throw new Error('La impresora USB no tiene un canal de impresión disponible.')
    await device.claimInterface(iface.interfaceNumber)
    try {
      for (let i = 0; i < data.length; i += 4096) {
        const result = await device.transferOut(endpoint.endpointNumber, data.slice(i, i + 4096))
        if (result.status !== 'ok') throw new Error('La impresora USB rechazó el ticket.')
      }
    } finally {
      await device.releaseInterface(iface.interfaceNumber).catch(() => undefined)
      await device.close().catch(() => undefined)
    }
    return
  }
  if ('writable' in target.device) {
    const port = target.device as SerialPort
    await port.open({ baudRate })
    const writer = port.writable!.getWriter()
    try {
      await writer.write(data)
    } finally {
      writer.releaseLock()
      await port.close().catch(() => undefined)
    }
    return
  }
  const device = target.device as BtDevice
  const server = await device.gatt?.connect()
  if (!server) throw new Error('No se pudo abrir la conexión Bluetooth.')
  for (const service of await server.getPrimaryServices()) {
    const channel = (await service.getCharacteristics()).find((item) => item.properties.writeWithoutResponse || item.properties.write)
    if (!channel) continue
    for (let i = 0; i < data.length; i += 100) {
      const chunk = data.slice(i, i + 100)
      if (channel.properties.writeWithoutResponse) await channel.writeValueWithoutResponse(chunk)
      else await channel.writeValueWithResponse(chunk)
    }
    return
  }
  throw new Error('La impresora Bluetooth no acepta impresión directa. Usa la impresión del navegador.')
}

function ascii(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u00a0\u202f]/g, ' ').replace(/[·•—–]/g, '-').replace(/×/g, 'x').replace(/ª/g, 'a').replace(/[^\x20-\x7e]/g, '')
}

class EscPos {
  private bytes: number[] = [0x1b, 0x40]
  readonly cols: number
  constructor(width: TicketWidth) {
    this.cols = width === 58 ? 32 : 48
  }
  raw(...values: number[]) { this.bytes.push(...values) }
  text(value: string) { for (const char of ascii(value)) this.bytes.push(char.charCodeAt(0)) }
  align(mode: 0 | 1 | 2) { this.raw(0x1b, 0x61, mode) }
  bold(on: boolean) { this.raw(0x1b, 0x45, on ? 1 : 0) }
  wrap(value: string, cols = this.cols): string[] {
    const words = ascii(value).trim().split(/\s+/)
    const lines: string[] = []
    let line = ''
    for (const word of words) {
      if (!line) line = word
      else if (line.length + word.length + 1 <= cols) line += ` ${word}`
      else { lines.push(line); line = word }
      while (line.length > cols) { lines.push(line.slice(0, cols)); line = line.slice(cols) }
    }
    if (line) lines.push(line)
    return lines
  }
  line(value: string) { for (const part of this.wrap(value)) { this.text(part); this.raw(0x0a) } }
  pair(left: string, right: string) {
    const r = ascii(right).trim()
    const parts = this.wrap(left, Math.max(8, this.cols - r.length - 1))
    parts.slice(0, -1).forEach((part) => this.line(part))
    const last = parts[parts.length - 1] ?? ''
    this.text(last + ' '.repeat(Math.max(1, this.cols - last.length - r.length)) + r)
    this.raw(0x0a)
  }
  rule() { this.text('-'.repeat(this.cols)); this.raw(0x0a) }
  box(lines: string[]) {
    const inner = this.cols - 4
    const edge = `+${'-'.repeat(this.cols - 2)}+`
    this.bold(true)
    this.text(edge); this.raw(0x0a)
    for (const line of lines.flatMap((value) => this.wrap(value.toUpperCase(), inner))) {
      const left = Math.floor((inner - line.length) / 2)
      this.text(`| ${' '.repeat(left)}${line}${' '.repeat(inner - left - line.length)} |`); this.raw(0x0a)
    }
    this.text(edge); this.raw(0x0a)
    this.bold(false)
  }
  barcode(value: string) {
    const code = `{B${ascii(value)}`
    this.raw(0x1d, 0x68, 60, 0x1d, 0x77, 2, 0x1d, 0x48, 2, 0x1d, 0x6b, 73, code.length)
    this.text(code)
    this.raw(0x0a)
  }
  async image(src: string) {
    const img = new Image()
    img.src = src
    await img.decode()
    const width = 384
    const height = Math.max(1, Math.round((img.naturalHeight / Math.max(1, img.naturalWidth)) * width))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = Math.min(height, 384)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    let min = 255
    let max = 0
    for (let i = 0; i < pixels.length; i += 4) {
      const gray = pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114
      min = Math.min(min, gray)
      max = Math.max(max, gray)
    }
    const span = Math.max(1, max - min)
    const rowBytes = width / 8
    this.raw(0x1d, 0x76, 0x30, 0, rowBytes & 0xff, rowBytes >> 8, canvas.height & 0xff, canvas.height >> 8)
    for (let y = 0; y < canvas.height; y += 1) {
      for (let x = 0; x < width; x += 8) {
        let byte = 0
        for (let bit = 0; bit < 8; bit += 1) {
          const i = (y * width + x + bit) * 4
          const gray = pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114
          const stretched = ((gray - min) / span) * 255
          if (stretched < 168) byte |= 0x80 >> bit
        }
        this.bytes.push(byte)
      }
    }
    this.raw(0x0a)
  }
  finish(cut: boolean): Uint8Array {
    this.raw(0x1b, 0x64, 4)
    if (cut) this.raw(0x1d, 0x56, 0x42, 0x00)
    return new Uint8Array(this.bytes)
  }
}

// ESC p m t1 t2: pulse pin 2 for 50 ms and wait 500 ms.
export const DRAWER_PULSE = [0x1b, 0x70, 0x00, 0x19, 0xfa]

export async function ticketToEscPos(root: HTMLElement, width: TicketWidth, cut: boolean, drawer = false): Promise<Uint8Array> {
  const out = new EscPos(width)
  if (drawer) out.raw(...DRAWER_PULSE)
  const walk = async (node: Element, centered: boolean): Promise<void> => {
    const style = getComputedStyle(node)
    const center = centered || style.textAlign === 'center'
    if (node instanceof HTMLImageElement) {
      out.align(1)
      await out.image(node.src).catch(() => undefined)
      out.align(0)
      return
    }
    if (node instanceof SVGSVGElement) {
      const code = node.getAttribute('aria-label')?.replace(/^Código /, '')
      if (code) { out.align(1); out.barcode(code); out.align(0) }
      return
    }
    const children = [...node.children]
    if (node instanceof HTMLElement && node.dataset.alert) {
      out.box(children.map((child) => child.textContent ?? ''))
      return
    }
    if (children.length === 0 && !node.textContent?.trim()) {
      if (parseFloat(style.borderTopWidth) > 0) out.rule()
      return
    }
    if (node.tagName === 'FOOTER') out.rule()
    const strong = Number(style.fontWeight) >= 600
    if (children.length === 2 && style.display === 'flex' && style.justifyContent === 'space-between') {
      out.bold(strong)
      out.pair(children[0].textContent ?? '', children[1].textContent ?? '')
      out.bold(false)
      return
    }
    if (children.length === 0 || [...node.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim())) {
      out.align(center ? 1 : 0)
      out.bold(strong)
      out.line(node.textContent ?? '')
      out.bold(false)
      out.align(0)
      return
    }
    for (const child of children) await walk(child, center)
  }
  for (const child of root.children) await walk(child, false)
  return out.finish(cut)
}

function clearPrintRoot() {
  document.getElementById('ticket-print-root')?.remove()
}

function preparePrintRoot(source?: HTMLElement | null) {
  clearPrintRoot()
  const ticket = source ?? document.getElementById('ticket-print')
  if (!ticket) return
  const holder = document.createElement('div')
  holder.id = 'ticket-print-root'
  const width = parseFloat(ticket.style.width) || 80
  const heightMm = Math.ceil((ticket.getBoundingClientRect().height / 96) * 25.4) + 12
  const style = document.createElement('style')
  style.textContent = `@media print { @page { size: ${width}mm ${heightMm}mm; margin: 0; } #root { display: none !important; } }`
  const clone = ticket.cloneNode(true) as HTMLElement
  clone.id = 'ticket-print'
  holder.append(style, clone)
  document.body.append(holder)
}

let pendingSource: HTMLElement | null = null

export function installPrintLayout(): () => void {
  const before = () => preparePrintRoot(pendingSource)
  window.addEventListener('beforeprint', before)
  window.addEventListener('afterprint', clearPrintRoot)
  return () => {
    window.removeEventListener('beforeprint', before)
    window.removeEventListener('afterprint', clearPrintRoot)
    clearPrintRoot()
  }
}

export async function browserPrint(source?: HTMLElement | null, deviceName?: string): Promise<void> {
  pendingSource = source ?? null
  preparePrintRoot(pendingSource)
  try {
    const desktop = getDesktop()
    if (desktop) {
      await desktop.printSilent({ deviceName })
      return
    }
    window.print()
  } finally {
    pendingSource = null
    if (getDesktop()) clearPrintRoot()
  }
}

export async function printTicket(settings: AppSettings, width: TicketWidth, source?: HTMLElement | null, printerOverride?: PrinterSettings, drawer = false): Promise<string> {
  const printer = { ...DEFAULT_PRINTER, ...settings.printer, ...printerOverride }
  const ticket = source ?? document.getElementById('ticket-print')
  if (printer.connection === 'browser' || !ticket) {
    const deviceName = printer.name && printer.name !== DEFAULT_PRINTER.name ? printer.name : undefined
    await browserPrint(ticket, deviceName)
    return getDesktop() ? 'Ticket enviado a la impresora.' : ''
  }
  const target = await findConfigured(printer)
  if (!target) throw new Error(`No se encontró ${printer.name}. Conéctala o vuelve a emparejarla en el asistente de impresora.`)
  const data = await ticketToEscPos(ticket, width, printer.cut, drawer)
  try {
    await send(target, data, printer.baudRate)
  } catch (err) {
    if (err instanceof Error && !(err instanceof DOMException)) throw err
    throw new Error('No se pudo enviar el ticket a la impresora. Si otro programa la está usando, ciérralo o usa la impresión del navegador.')
  }
  return drawer ? `Ticket enviado a ${target.name} y cajón abierto.` : `Ticket enviado a ${target.name}.`
}

export function drawerReady(settings?: Pick<AppSettings, 'printer'> | null): boolean {
  return (settings?.printer?.connection ?? DEFAULT_PRINTER.connection) !== 'browser'
}

export const DRAWER_SETUP = 'Para abrir el cajón, conecta la impresora de tickets por USB, puerto serie o Bluetooth en Configuración → Ticket / Caja.'

export function opensDrawer(sale: Sale, settings: AppSettings): boolean {
  if (!settings.cashDrawerAuto) return false
  return sale.paymentMethod === 'cash' || (sale.paymentMethod === 'credit' && (sale.creditPlan?.downPayment ?? 0) > 0 && sale.creditPlan?.downPaymentMethod === 'cash')
}

export async function openCashDrawer(settings: AppSettings): Promise<string> {
  const printer = { ...DEFAULT_PRINTER, ...settings.printer }
  if (printer.connection === 'browser') throw new Error(DRAWER_SETUP)
  const target = await findConfigured(printer)
  if (!target) throw new Error(`No se encontró ${printer.name}. Conéctala o vuelve a emparejarla en el asistente de impresora.`)
  try {
    await send(target, new Uint8Array(DRAWER_PULSE), printer.baudRate)
  } catch (err) {
    if (err instanceof Error && !(err instanceof DOMException)) throw err
    throw new Error('No se pudo abrir el cajón. Revisa que la impresora esté conectada.')
  }
  return 'Cajón de dinero abierto.'
}

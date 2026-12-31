import type { AppSettings } from '../types'
import { formatDateTime } from './dates'

export type ExcelKind = 'text' | 'code' | 'money' | 'number' | 'percent' | 'date' | 'day'
export type ExcelValue = string | number | null | undefined

export interface ExcelColumn {
  label: string
  kind?: ExcelKind
  width?: number
  wrap?: boolean
}

export interface ExcelSheet {
  name: string
  title?: string
  subtitle?: string
  columns: ExcelColumn[]
  rows: ExcelValue[][]
  totals?: ExcelValue[]
  summary?: { label: string; value: ExcelValue; kind?: ExcelKind }[]
  notes?: string[]
  blankRows?: number
  sections?: { title: string; columns: ExcelColumn[]; rows: ExcelValue[][] }[]
}

type Tone = 'plain' | 'title' | 'subtitle' | 'header' | 'body' | 'alt' | 'total' | 'label' | 'section' | 'note'

const FORMATS: Record<ExcelKind, [number, string?]> = {
  text: [0],
  code: [49],
  money: [164, '#,##0.00;[Red]-#,##0.00'],
  number: [0],
  percent: [166, '0.0%'],
  date: [167, 'dd/mm/yyyy hh:mm'],
  day: [168, 'dd/mm/yyyy'],
}

const TONES: Record<Tone, { font: number; fill: number; border: number }> = {
  plain: { font: 0, fill: 0, border: 0 },
  title: { font: 1, fill: 2, border: 0 },
  subtitle: { font: 2, fill: 2, border: 0 },
  header: { font: 3, fill: 3, border: 1 },
  body: { font: 0, fill: 0, border: 1 },
  alt: { font: 0, fill: 4, border: 1 },
  total: { font: 4, fill: 5, border: 1 },
  label: { font: 4, fill: 4, border: 1 },
  section: { font: 5, fill: 0, border: 0 },
  note: { font: 6, fill: 0, border: 0 },
}

class Styles {
  private keys = new Map<string, number>()
  private xfs: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']

  id(tone: Tone, kind: ExcelKind = 'text', wrap = false): number {
    const key = `${tone}|${kind}|${wrap}`
    const found = this.keys.get(key)
    if (found !== undefined) return found
    const { font, fill, border } = TONES[tone]
    const numeric = kind === 'money' || kind === 'number' || kind === 'percent'
    const align = `<alignment vertical="center"${numeric ? ' horizontal="right"' : kind === 'code' ? ' horizontal="left"' : ''}${wrap || tone === 'header' ? ' wrapText="1"' : ''}/>`
    const index = this.xfs.length
    this.xfs.push(`<xf numFmtId="${FORMATS[kind][0]}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align}</xf>`)
    this.keys.set(key, index)
    return index
  }

  xml(): string {
    const font = (size: number, color: string, extra = '') => `<font>${extra}<sz val="${size}"/><color rgb="FF${color}"/><name val="Calibri"/><family val="2"/></font>`
    const fill = (color: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`
    const side = (name: string) => `<${name} style="thin"><color rgb="FFD5DEE8"/></${name}>`
    const fonts = [font(11, '0F172A'), font(16, 'FFFFFF', '<b/>'), font(10, 'CBD5E1'), font(11, 'FFFFFF', '<b/>'), font(11, '0F172A', '<b/>'), font(13, '0E7490', '<b/>'), font(10, '475569', '<i/>')]
    const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', fill('0F172A'), fill('0E7490'), fill('F1F5F9'), fill('CFFAFE')]
    const fmts = Object.values(FORMATS).filter(([, code]) => code)
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + `<numFmts count="${fmts.length}">${fmts.map(([id, code]) => `<numFmt numFmtId="${id}" formatCode="${code}"/>`).join('')}</numFmts>`
      + `<fonts count="${fonts.length}">${fonts.join('')}</fonts>`
      + `<fills count="${fills.length}">${fills.join('')}</fills>`
      + `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${['left', 'right', 'top', 'bottom'].map(side).join('')}<diagonal/></border></borders>`
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>`
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
      + '<dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium9" defaultPivotStyle="PivotStyleMedium4"/></styleSheet>'
  }
}

function excelDate(stamp: number): number {
  const date = new Date(stamp)
  const local = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds())
  return local / 86_400_000 + 25569
}

function cellValue(value: ExcelValue, kind: ExcelKind): string | number {
  if (value === null || value === undefined || value === '') return ''
  if (kind === 'code') return String(value)
  if ((kind === 'date' || kind === 'day') && typeof value === 'number') return excelDate(value)
  return value
}

function textLength(value: ExcelValue, kind: ExcelKind): number {
  if (value === null || value === undefined) return 0
  if (kind === 'date') return 17
  if (kind === 'day') return 11
  if (kind === 'money' && typeof value === 'number') return value.toFixed(2).length + 3
  return Math.max(...String(value).split('\n').map((line) => line.length))
}

export async function downloadExcel(sheets: ExcelSheet[], settings: Pick<AppSettings, 'storeName' | 'locale' | 'currency'>, filename: string): Promise<void> {
  const XLSX = await import('xlsx')
  const styles = new Styles()
  const workbook = XLSX.utils.book_new()
  const layouts: { styles: Map<string, number>; freeze?: number; codeCols: number[] }[] = []

  for (const sheet of sheets) {
    const grid: (string | number)[][] = []
    const cellStyles = new Map<string, number>()
    const merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = []
    const heights: { hpt: number }[] = []
    const width = Math.max(sheet.columns.length, ...(sheet.sections ?? []).map((section) => section.columns.length), 2)
    const widths = Array.from({ length: width }, () => 10)

    const push = (values: (string | number)[], style: (col: number) => number, height = 20) => {
      const row = grid.length
      const filled = Array.from({ length: Math.max(values.length, 0) }, (_, col) => values[col] ?? '')
      filled.forEach((_, col) => cellStyles.set(XLSX.utils.encode_cell({ r: row, c: col }), style(col)))
      grid.push(filled)
      heights[row] = { hpt: height }
      return row
    }
    const banner = (text: string, tone: Tone, height: number) => {
      const row = push(Array.from({ length: width }, (_, col) => (col === 0 ? text : '')), () => styles.id(tone), height)
      merges.push({ s: { r: row, c: 0 }, e: { r: row, c: width - 1 } })
    }
    const gap = () => { heights[grid.length] = { hpt: 10 }; grid.push([]) }
    const table = (columns: ExcelColumn[], rows: ExcelValue[][], totals?: ExcelValue[]) => {
      const header = push(columns.map((column) => column.label), () => styles.id('header'), 28)
      columns.forEach((column, col) => {
        const kind = column.kind ?? 'text'
        const longest = Math.max(column.label.length + 3, ...rows.slice(0, 500).map((row) => textLength(row[col], kind)), totals ? textLength(totals[col], kind) : 0)
        widths[col] = Math.max(widths[col], column.width ?? Math.min(48, longest + 3))
      })
      const body = (values: ExcelValue[], tone: Tone) => {
        const kinds = columns.map((column, col) => {
          const kind = column.kind ?? 'text'
          return typeof values[col] === 'string' && kind !== 'code' ? 'text' : kind
        })
        const lines = Math.max(1, ...columns.map((column, col) => {
          if (!column.wrap) return 1
          const text = String(values[col] ?? '')
          return text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / Math.max(8, (column.width ?? widths[col]) - 2))), 0)
        }))
        push(columns.map((_, col) => cellValue(values[col], kinds[col])), (col) => styles.id(tone, kinds[col], Boolean(columns[col].wrap)), Math.max(20, lines * 15 + 5))
      }
      rows.forEach((row, index) => body(row, index % 2 ? 'alt' : 'body'))
      if (totals && rows.length) body(totals, 'total')
      return header
    }

    if (sheet.title) {
      banner(`${settings.storeName} · ${sheet.title}`, 'title', 32)
      banner([sheet.subtitle, `Moneda ${settings.currency}`, `Generado el ${formatDateTime(Date.now(), settings.locale)}`].filter(Boolean).join('  |  '), 'subtitle', 22)
      gap()
    }
    if (sheet.summary?.length) {
      for (const item of sheet.summary) {
        const kind = typeof item.value === 'number' ? item.kind ?? 'money' : 'text'
        push([item.label, cellValue(item.value, kind)], (col) => (col === 0 ? styles.id('label') : styles.id('body', kind)))
        widths[0] = Math.max(widths[0], Math.min(36, item.label.length + 3))
        widths[1] = Math.max(widths[1], Math.min(36, textLength(item.value, kind) + 3))
      }
      gap()
    }
    for (const note of sheet.notes ?? []) banner(note, 'note', 18)
    if (sheet.notes?.length) gap()

    const header = table(sheet.columns, sheet.rows, sheet.totals)
    for (let index = 0; index < (sheet.blankRows ?? 0); index += 1) {
      push(sheet.columns.map(() => ''), (col) => styles.id('body', sheet.columns[col].kind ?? 'text'))
    }
    for (const section of sheet.sections ?? []) {
      gap()
      banner(section.title, 'section', 24)
      table(section.columns, section.rows)
    }

    const ws = XLSX.utils.aoa_to_sheet(grid)
    ws['!cols'] = widths.map((wch) => ({ wch }))
    ws['!rows'] = heights
    if (merges.length) ws['!merges'] = merges
    if (sheet.rows.length && !sheet.sections?.length) {
      ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: header, c: 0 }, e: { r: header + sheet.rows.length, c: sheet.columns.length - 1 } }) }
    }
    XLSX.utils.book_append_sheet(workbook, ws, sheet.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31))
    layouts.push({
      styles: cellStyles,
      freeze: sheet.sections?.length ? undefined : header + 1,
      codeCols: sheet.columns.flatMap((column, col) => (column.kind === 'code' ? [col] : [])),
    })
  }

  const codeStyle = styles.id('plain', 'code')
  const raw = XLSX.write(workbook, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer
  const zip = XLSX.CFB.read(new Uint8Array(raw), { type: 'array' })
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  const rewrite = (path: string, change: (xml: string) => string) => {
    const entry = XLSX.CFB.find(zip, path)
    entry.content = encoder.encode(change(decoder.decode(entry.content)))
    entry.size = entry.content.length
  }
  rewrite('/xl/styles.xml', () => styles.xml())
  layouts.forEach((layout, index) => rewrite(`/xl/worksheets/sheet${index + 1}.xml`, (xml) => {
    let next = xml.replace(/<c r="([A-Z]+\d+)"/g, (match, ref: string) => {
      const style = layout.styles.get(ref)
      return style === undefined ? match : `<c r="${ref}" s="${style}"`
    })
    if (layout.freeze) {
      next = next.replace('<sheetView workbookViewId="0"/>', `<sheetView workbookViewId="0"><pane ySplit="${layout.freeze}" topLeftCell="A${layout.freeze + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${layout.freeze + 1}" sqref="A${layout.freeze + 1}"/></sheetView>`)
    }
    for (const col of layout.codeCols) {
      next = next.replace(new RegExp(`<col min="${col + 1}" max="${col + 1}"`), `<col min="${col + 1}" max="${col + 1}" style="${codeStyle}"`)
    }
    return next
  }))
  const output = XLSX.CFB.write(zip, { fileType: 'zip', type: 'array', compression: true }) as Uint8Array
  const blob = new Blob([new Uint8Array(output)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export interface ExcelReadSheet {
  name: string
  rows: (string | number)[][]
}

export async function readExcel(file: File): Promise<ExcelReadSheet[]> {
  const XLSX = await import('xlsx')
  let workbook
  try {
    workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' })
  } catch {
    throw new Error('No se pudo leer el archivo. Usa un libro de Excel (.xlsx).')
  }
  return workbook.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json<(string | number)[]>(workbook.Sheets[name], { header: 1, raw: true, defval: '', blankrows: true }),
  }))
}

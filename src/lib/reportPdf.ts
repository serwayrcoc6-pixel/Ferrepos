import { jsPDF } from 'jspdf'
import type { AppSettings } from '../types'
import { formatDateTime } from './dates'
import { hexToRgb, pdfDesign, storePhoneLabel } from './premiumPdf'

export interface ReportColumn {
  label: string
  align?: 'left' | 'right'
  weight?: number
}

export interface ReportDocument {
  title: string
  subtitle: string
  filters?: string[]
  summary: { label: string; value: string }[]
  columns: ReportColumn[]
  rows: string[][]
  totals?: string[]
  emptyText?: string
  sections?: ReportSection[]
  chart?: ReportChart
}

export interface ReportSection {
  title?: string
  columns: ReportColumn[]
  rows: string[][]
  totals?: string[]
  emptyText?: string
}

export interface ReportChart {
  title: string
  labels: string[]
  series: { label: string; values: number[]; color?: [number, number, number] }[]
  format: (value: number) => string
}

type Rgb = [number, number, number]
const INK: Rgb = [15, 23, 42]
const MUTED: Rgb = [100, 116, 139]
const SOFT: Rgb = [241, 245, 249]
const LINE: Rgb = [226, 232, 240]

function clean(value: string): string {
  return value
    .replace(/[\u00a0\u202f\u2009]/g, ' ')
    .replace(/[−–—]/g, '-')
    .replace(/₡/g, 'CRC ')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7e\u00a1-\u00ff€]/g, '')
}

export function downloadDocumentPdf(report: ReportDocument, settings: AppSettings, filename: string) {
  const landscape = report.columns.length > 6
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: landscape ? 'landscape' : 'portrait' })
  const ACCENT: Rgb = hexToRgb(pdfDesign(settings).color)
  const width = doc.internal.pageSize.getWidth()
  const height = doc.internal.pageSize.getHeight()
  const margin = 14
  const content = width - margin * 2

  const text = (value: string, x: number, y: number, options?: { align?: 'left' | 'right' | 'center' }) => doc.text(clean(value), x, y, options)
  const font = (size: number, style: 'normal' | 'bold' = 'normal', color: Rgb = INK) => {
    doc.setFont('helvetica', style)
    doc.setFontSize(size)
    doc.setTextColor(...color)
  }
  const fit = (value: string, max: number) => {
    let out = clean(value)
    if (doc.getTextWidth(out) <= max) return out
    while (out.length > 1 && doc.getTextWidth(`${out}...`) > max) out = out.slice(0, -1)
    return `${out.trimEnd()}...`
  }

  doc.setFillColor(...INK)
  doc.rect(0, 0, width, 34, 'F')
  doc.setFillColor(...ACCENT)
  doc.rect(0, 34, width, 1.6, 'F')
  font(9, 'bold', [103, 232, 249])
  text(fit(settings.storeName.toUpperCase(), content * 0.6), margin, 11)
  font(17, 'bold', [255, 255, 255])
  text(fit(report.title, content * 0.62), margin, 21)
  font(9, 'normal', [203, 213, 225])
  text(fit(report.subtitle, content * 0.62), margin, 28)
  font(8, 'normal', [203, 213, 225])
  const contact = [settings.storeAddress, storePhoneLabel(settings), settings.taxId].filter(Boolean)
  contact.forEach((line, index) => text(fit(line, content * 0.34), width - margin, 11 + index * 5, { align: 'right' }))

  let y = 44
  if (report.filters?.length) {
    font(8.5, 'normal', MUTED)
    const lines = doc.splitTextToSize(clean(`Filtros: ${report.filters.join('  |  ')}`), content) as string[]
    doc.text(lines, margin, y)
    y += lines.length * 4 + 2
  }

  if (report.summary.length) {
    const perRow = Math.min(report.summary.length, landscape ? 5 : 4)
    const gap = 3
    const cardWidth = (content - gap * (perRow - 1)) / perRow
    report.summary.forEach((card, index) => {
      const col = index % perRow
      const row = Math.floor(index / perRow)
      const x = margin + col * (cardWidth + gap)
      const top = y + row * 21
      doc.setFillColor(...SOFT)
      doc.roundedRect(x, top, cardWidth, 18, 2, 2, 'F')
      doc.setFillColor(...ACCENT)
      doc.rect(x, top + 3, 1, 12, 'F')
      font(7.5, 'normal', MUTED)
      text(fit(card.label.toUpperCase(), cardWidth - 6), x + 4, top + 6.5)
      font(12, 'bold')
      text(fit(card.value, cardWidth - 6), x + 4, top + 13.5)
    })
    y += Math.ceil(report.summary.length / perRow) * 21 + 3
  }

  const heading = (title: string) => {
    if (y + 30 > height - 16) {
      doc.addPage()
      y = 16
    }
    font(11, 'bold')
    text(title, margin, y + 4)
    y += 7
  }

  if (report.chart && report.chart.labels.length) {
    const chart = report.chart
    heading(chart.title)
    const chartHeight = 42
    const axis = 22
    const left = margin + axis
    const plot = content - axis
    const top = y + 4
    const max = Math.max(1, ...chart.series.flatMap((item) => item.values))
    font(7, 'normal', MUTED)
    doc.setDrawColor(...LINE)
    doc.setLineWidth(0.2)
    for (let step = 0; step <= 4; step += 1) {
      const lineY = top + chartHeight - (chartHeight * step) / 4
      doc.line(left, lineY, margin + content, lineY)
      text(fit(chart.format((max * step) / 4), axis - 2), left - 2, lineY + 1, { align: 'right' })
    }
    const slot = plot / chart.labels.length
    const barWidth = Math.min(8, (slot * 0.75) / chart.series.length)
    const every = Math.ceil(chart.labels.length / Math.max(1, Math.floor(plot / 12)))
    chart.labels.forEach((label, index) => {
      const center = left + slot * (index + 0.5)
      const start = center - (barWidth * chart.series.length) / 2
      chart.series.forEach((item, order) => {
        const value = item.values[index] ?? 0
        const barHeight = (Math.max(0, value) / max) * chartHeight
        doc.setFillColor(...(item.color ?? ACCENT))
        if (barHeight > 0) doc.rect(start + order * barWidth, top + chartHeight - barHeight, barWidth * 0.92, barHeight, 'F')
      })
      if (index % every === 0) text(label, center, top + chartHeight + 4, { align: 'center' })
    })
    let legendX = left
    chart.series.forEach((item) => {
      doc.setFillColor(...(item.color ?? ACCENT))
      doc.rect(legendX, y - 1.5, 3, 3, 'F')
      font(8, 'normal', INK)
      text(item.label, legendX + 4.5, y + 1)
      legendX += doc.getTextWidth(clean(item.label)) + 12
    })
    y = top + chartHeight + 10
  }

  const drawSection = (section: ReportSection) => {
    if (!section.columns.length) return
    if (section.title) heading(section.title)
    const weights = section.columns.map((column) => column.weight ?? 1)
    const totalWeight = weights.reduce((sum, value) => sum + value, 0)
    const widths = weights.map((value) => (value / totalWeight) * content)
    const starts = widths.map((_, index) => margin + widths.slice(0, index).reduce((sum, value) => sum + value, 0))

    const header = () => {
      doc.setFillColor(...ACCENT)
      doc.rect(margin, y, content, 8, 'F')
      font(8, 'bold', [255, 255, 255])
      section.columns.forEach((column, index) => {
        const right = column.align === 'right'
        text(fit(column.label, widths[index] - 4), right ? starts[index] + widths[index] - 2 : starts[index] + 2, y + 5.3, { align: right ? 'right' : 'left' })
      })
      y += 8
    }

    const drawRow = (cells: string[], index: number, bold = false) => {
      font(8, bold ? 'bold' : 'normal')
      const wrapped = section.columns.map((_, col) => (doc.splitTextToSize(clean(cells[col] ?? ''), widths[col] - 4) as string[]).slice(0, 3))
      const rowHeight = Math.max(1, ...wrapped.map((lines) => lines.length)) * 3.6 + 3.4
      if (y + rowHeight > height - 16) {
        doc.addPage()
        y = 16
        header()
        font(8, bold ? 'bold' : 'normal')
      }
      if (bold) {
        doc.setFillColor(...(ACCENT.map((c) => Math.round(c + (255 - c) * 0.85)) as Rgb))
        doc.rect(margin, y, content, rowHeight, 'F')
      } else if (index % 2 === 1) {
        doc.setFillColor(248, 250, 252)
        doc.rect(margin, y, content, rowHeight, 'F')
      }
      wrapped.forEach((lines, col) => {
        const right = section.columns[col].align === 'right'
        doc.text(lines, right ? starts[col] + widths[col] - 2 : starts[col] + 2, y + 4.6, { align: right ? 'right' : 'left', lineHeightFactor: 1.25 })
      })
      doc.setDrawColor(...LINE)
      doc.setLineWidth(0.2)
      doc.line(margin, y + rowHeight, margin + content, y + rowHeight)
      y += rowHeight
    }

    header()
    if (section.rows.length === 0) {
      font(9, 'normal', MUTED)
      text(section.emptyText ?? 'No hay movimientos para los filtros seleccionados.', width / 2, y + 10, { align: 'center' })
      y += 16
    } else {
      section.rows.forEach((row, index) => drawRow(row, index))
      if (section.totals) drawRow(section.totals, 0, true)
    }
    y += 6
  }

  drawSection(report)
  for (const section of report.sections ?? []) drawSection(section)

  const pages = doc.getNumberOfPages()
  const generated = formatDateTime(Date.now(), settings.locale)
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page)
    doc.setDrawColor(...LINE)
    doc.line(margin, height - 11, width - margin, height - 11)
    font(7.5, 'normal', MUTED)
    text(`${settings.storeName} · Generado el ${generated}`, margin, height - 6.5)
    text(`Página ${page} de ${pages}`, width - margin, height - 6.5, { align: 'right' })
  }

  doc.save(filename)
}

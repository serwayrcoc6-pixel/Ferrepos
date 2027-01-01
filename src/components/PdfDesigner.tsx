import { Copy, RotateCcw } from 'lucide-react'
import { compressLogo, toThermalLogo } from '../lib/image'
import { toStoredImage } from '../lib/storedImage'
import { PDF_FONTS, PDF_KINDS, PDF_TEMPLATES, pdfDesign, sampleFor, templateSecondary } from '../lib/premiumPdf'
import { DEFAULT_PDF, type AppSettings, type PdfDesign, type PdfFont, type PdfKind } from '../types'
import { PdfActions } from './PdfActions'
import { StoreLogo } from './StoreLogo'
import { Switch } from './Switch'

const PRESETS: { label: string; color: string; secondaryColor: string }[] = [
  { label: 'Petróleo', color: '#0e7490', secondaryColor: '#0f172a' },
  { label: 'Azul corporativo', color: '#1d4ed8', secondaryColor: '#1e293b' },
  { label: 'Esmeralda', color: '#047857', secondaryColor: '#134e4a' },
  { label: 'Industrial', color: '#c2410c', secondaryColor: '#27272a' },
  { label: 'Vino', color: '#9f1239', secondaryColor: '#3f3f46' },
  { label: 'Grafito', color: '#111827', secondaryColor: '#475569' },
]

const COLORS: { key: 'color' | 'secondaryColor' | 'textColor' | 'background'; label: string }[] = [
  { key: 'color', label: 'Color primario' },
  { key: 'secondaryColor', label: 'Color secundario' },
  { key: 'textColor', label: 'Color de texto' },
  { key: 'background', label: 'Color de fondo' },
]

export function PdfDesigner({ settings, kind, onKind, onChange, onError }: {
  settings: AppSettings
  kind: PdfKind
  onKind: (kind: PdfKind) => void
  onChange: (partial: Partial<AppSettings>) => void
  onError: (message: string) => void
}) {
  const pdf = pdfDesign(settings, kind)
  const all = () => Object.fromEntries(PDF_KINDS.map((item) => [item.id, pdfDesign(settings, item.id)])) as Record<PdfKind, PdfDesign>
  const update = (partial: Partial<PdfDesign>) => {
    const next = { ...all(), [kind]: { ...pdf, ...partial } }
    onChange({ pdf: next.sale, pdfByKind: next })
  }
  const label = PDF_KINDS.find((item) => item.id === kind)?.label

  async function handleLogo(file?: File) {
    if (!file) return
    try {
      onChange({ logo: await toStoredImage((await compressLogo(file)).blob) })
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo cargar el logotipo.')
    }
  }

  async function handleTicketLogo(file?: File) {
    if (!file) return
    try {
      onChange({ ticketLogo: await toStoredImage((await toThermalLogo(file)).blob) })
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo cargar el logotipo térmico.')
    }
  }

  return (
    <div className="grid gap-5">
      <div role="tablist" aria-label="Tipo de documento" className="flex rounded-2xl bg-white/5 p-1">
        {PDF_KINDS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={kind === item.id} onClick={() => onKind(item.id)} className={`flex-1 rounded-xl px-3 py-2 text-sm font-medium ${kind === item.id ? 'bg-cyan-400 text-slate-950' : 'text-slate-300'}`}>
            {item.label}
          </button>
        ))}
      </div>

      <div>
        <p className="mb-2 text-sm font-medium">Plantilla</p>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Plantilla de PDF">
          {PDF_TEMPLATES.map((template) => (
            <button key={template.id} type="button" role="radio" aria-checked={pdf.template === template.id} onClick={() => update({ template: template.id })} className={`rounded-2xl p-3 text-left ${pdf.template === template.id ? 'bg-cyan-400/15 ring-2 ring-cyan-400' : 'bg-white/5'}`}>
              <span aria-hidden className="relative mb-2 block h-16 overflow-hidden rounded-lg" style={{ background: pdf.background }}>
                {template.id === 'modern' ? <span className="block h-5" style={{ background: pdf.color }} /> : null}
                {template.id === 'classic' ? <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: pdf.color }} /> : null}
                {template.id === 'minimal' ? <span className="block h-1" style={{ background: pdf.color }} /> : null}
                {template.id === 'executive' ? <span className="flex h-5" style={{ background: templateSecondary({ ...pdf, template: 'executive' }) }}><span className="ml-auto w-1/3" style={{ background: pdf.color }} /></span> : null}
                {template.id === 'cards' ? <span className="mx-2 mt-2 flex h-5 items-center rounded-md px-1" style={{ background: `${pdf.color}22` }}><span className="ml-auto h-3 w-1/3 rounded" style={{ background: pdf.color }} /></span> : null}
                <span className="mx-3 mt-2 block h-1.5 w-1/2 rounded bg-slate-300" />
                <span className={`mx-3 mt-2 block h-2 ${template.id === 'cards' ? 'rounded-full' : 'rounded-sm'}`} style={{ background: template.id === 'minimal' ? '#e2e8f0' : template.id === 'cards' ? `${pdf.secondaryColor}33` : templateSecondary({ ...pdf, template: template.id }) }} />
              </span>
              <span className="block text-sm font-semibold">{template.label}</span>
              <span className="block text-xs text-slate-400">{template.hint}</span>
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-2 text-sm font-medium">Colores</p>
        <div className="mb-3 flex flex-wrap gap-2">
          {PRESETS.map((preset) => (
            <button key={preset.label} type="button" title={preset.label} aria-label={`Combinación ${preset.label}`} onClick={() => update({ color: preset.color, secondaryColor: preset.secondaryColor })} className="flex h-8 w-8 overflow-hidden rounded-full ring-1 ring-white/20">
              <span className="h-full w-1/2" style={{ background: preset.color }} />
              <span className="h-full w-1/2" style={{ background: preset.secondaryColor }} />
            </button>
          ))}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {COLORS.map((item) => (
            <label key={item.key} className="flex cursor-pointer items-center gap-3 rounded-2xl bg-white/5 px-3 py-2">
              <input type="color" value={pdf[item.key]} onChange={(event) => update({ [item.key]: event.target.value })} className="h-9 w-11 cursor-pointer rounded-lg bg-transparent" aria-label={item.label} />
              <span className="text-sm">
                <span className="block">{item.label}</span>
                <span className="block font-mono text-xs uppercase text-slate-400">{pdf[item.key]}</span>
              </span>
            </label>
          ))}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">Tipografía
          <select value={pdf.font} onChange={(event) => update({ font: event.target.value as PdfFont })} className="field mt-1">
            {PDF_FONTS.map((font) => <option key={font.id} value={font.id}>{font.label}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">
          <span className="flex justify-between"><span>Márgenes</span><span className="text-cyan-200">{pdf.margin} mm</span></span>
          <input type="range" min={8} max={30} step={1} value={pdf.margin} onChange={(event) => update({ margin: Number(event.target.value) })} className="mt-4 w-full accent-cyan-400" aria-label="Márgenes" />
        </label>
      </div>

      <div className="grid gap-2">
        <div className="flex items-center gap-3">
          <StoreLogo logo={settings.logo} name={settings.storeName} className="h-12 w-12" />
          <label className="cursor-pointer rounded-2xl bg-white/10 px-3 py-2 text-sm">
            Logotipo Principal del Negocio (A color)
            <input type="file" accept="image/*" className="hidden" onChange={(event) => { void handleLogo(event.target.files?.[0]); event.target.value = '' }} />
          </label>
        </div>
        <div className="flex items-center gap-3">
          <StoreLogo logo={settings.ticketLogo} name={settings.storeName} className="h-12 w-12 contrast-125 grayscale" fallback />
          <label className="cursor-pointer rounded-2xl bg-white/10 px-3 py-2 text-sm">
            Logotipo para Ticket Térmico (Blanco y Negro)
            <input type="file" accept="image/*" className="hidden" onChange={(event) => { void handleTicketLogo(event.target.files?.[0]); event.target.value = '' }} />
          </label>
        </div>
        <Switch label="Mostrar logo" help={settings.logo ? 'El PDF usa el logotipo principal a color. El ticket térmico usa el logotipo en blanco y negro.' : 'Sube un logotipo para que aparezca en el PDF.'} checked={pdf.showLogo} onChange={(showLogo) => update({ showLogo })} />
        <Switch label="Mostrar nombre del vendedor" help="Indica quién atendió la venta, cotización o compra." checked={pdf.showSeller} onChange={(showSeller) => update({ showSeller })} />
      </div>

      <label className="text-sm font-medium">Pie del PDF
        <input value={pdf.footer} onChange={(event) => update({ footer: event.target.value })} className="field mt-1" />
      </label>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => onChange({ pdf, pdfByKind: { sale: pdf, quote: pdf, purchase: pdf } })} className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs">
          <Copy className="h-3.5 w-3.5" /> Aplicar a los tres documentos
        </button>
        <button type="button" onClick={() => update({ ...DEFAULT_PDF })} className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs">
          <RotateCcw className="h-3.5 w-3.5" /> Restablecer {label}
        </button>
      </div>

      <div>
        <p className="mb-2 text-sm text-slate-300">Probar con un documento de ejemplo de {label?.toLowerCase()}</p>
        <PdfActions build={() => sampleFor(settings, kind)} settings={settings} />
      </div>
    </div>
  )
}

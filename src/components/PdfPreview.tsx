import { folioLabel } from '../lib/folio'
import { COD_ALERT } from '../lib/sales'
import { useObjectUrl } from '../hooks/useObjectUrl'
import { formatDateTime } from '../lib/dates'
import { formatMoney } from '../lib/money'
import { contrastOn, mix, PDF_FONTS, pdfDesign, rgbCss, storePhoneLabel, templateSecondary, type PremiumDocument } from '../lib/premiumPdf'
import type { AppSettings } from '../types'

export function PdfPreview({ data, settings }: { data: PremiumDocument; settings: AppSettings }) {
  const design = pdfDesign(settings, data.type)
  const logo = useObjectUrl(design.showLogo ? settings.logo : undefined)
  const color = design.color
  const second = templateSecondary(design)
  const on = contrastOn(color)
  const onSecond = contrastOn(second)
  const modern = design.template === 'modern'
  const classic = design.template === 'classic'
  const minimal = design.template === 'minimal'
  const executive = design.template === 'executive'
  const cards = design.template === 'cards'
  const softSecond = rgbCss(mix(second, design.background, 0.88))
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const details: [string, string][] = design.showSeller && data.seller ? [['Vendedor', data.seller], ...data.details] : data.details
  const muted = rgbCss(mix(design.textColor, design.background, 0.4))
  const line = rgbCss(mix(design.textColor, design.background, 0.88))
  const zebra = rgbCss(mix(design.textColor, design.background, 0.96))
  const soft = rgbCss(mix(color, design.background, 0.9))
  const side = `${(design.margin / 210) * 100}%`
  const edge = `${(design.margin / 210) * 100}%`
  const headMuted = modern || executive ? undefined : { color: muted }

  return (
    <article
      aria-label="Vista previa del PDF"
      className="mx-auto flex aspect-[210/297] w-full max-w-[640px] flex-col overflow-hidden text-[10px] leading-snug shadow-xl"
      style={{
        background: design.background,
        color: design.textColor,
        borderLeft: classic ? `10px solid ${color}` : undefined,
        borderTop: minimal ? `5px solid ${color}` : undefined,
        borderBottom: executive ? `8px solid ${second}` : undefined,
        fontFamily: PDF_FONTS.find((font) => font.id === design.font)?.css,
      }}
    >
      <header className="relative flex items-start justify-between gap-3 pb-5" style={{ paddingLeft: side, paddingRight: side, paddingTop: edge, ...(modern ? { background: color, color: on, borderBottom: `3px solid ${second}` } : executive ? { background: `linear-gradient(to right, ${second} 62%, ${color} 62%)`, color: onSecond } : cards ? { background: soft, margin: `${edge} ${side} 0`, paddingLeft: '4%', paddingRight: '4%', paddingTop: '4%', paddingBottom: '4%', borderRadius: 14 } : {}) }}>
        <div className="flex min-w-0 items-start gap-3">
          {logo ? <img src={logo} alt={settings.storeName} className="h-12 w-12 shrink-0 rounded bg-white object-contain p-0.5" /> : null}
          <div className="min-w-0">
            <p className="truncate text-base font-bold" style={classic || cards ? { color } : undefined}>{settings.storeName}</p>
            <div style={headMuted}>
              {settings.storeTagline ? <p className="truncate">{settings.storeTagline}</p> : null}
              {settings.storeAddress ? <p className="truncate">{settings.storeAddress}</p> : null}
            </div>
            <p className="font-bold">{storePhoneLabel(settings)}</p>
            {settings.taxId ? <p style={headMuted}>RUC / NIT / RFC: {settings.taxId}</p> : null}
          </div>
        </div>
        <div className={`shrink-0 text-right ${cards ? 'rounded-xl px-3 py-2' : ''}`} style={cards ? { background: color, color: on } : executive ? { color: on } : undefined}>
          <p className="text-sm font-bold uppercase" style={{ color: modern || executive || cards ? on : color }}>{data.kind}</p>
          <p className="font-bold">{settings.folio && folioLabel(settings) ? `${folioLabel(settings)} ${data.code}` : data.code}</p>
          <p style={executive || cards ? undefined : headMuted}>{formatDateTime(data.date, settings.locale)}</p>
        </div>
      </header>
      <div className="flex flex-1 flex-col" style={{ paddingLeft: side, paddingRight: side, paddingBottom: edge }}>
        {modern || executive || cards ? <div className="h-4" /> : <div className="mb-4" style={{ borderTop: classic ? `2px solid ${color}` : `1px solid ${line}` }} />}
        <div className={`flex justify-between gap-3 ${executive ? 'p-3' : cards ? '' : minimal ? 'rounded' : 'rounded p-3'}`} style={minimal || cards ? undefined : executive ? { border: `1px solid ${line}`, borderLeft: `3px solid ${color}` } : { background: modern ? soft : zebra }}>
          <div className={`min-w-0 ${cards ? 'flex-1 rounded-xl p-3' : ''}`} style={cards ? { background: zebra } : undefined}>
            <p className="text-[9px] font-bold uppercase" style={{ color: second }}>{data.partyLabel}</p>
            {data.party.map((value, index) => <p key={value} className={index === 0 ? 'text-[11px] font-bold' : ''} style={index === 0 ? undefined : { color: muted }}>{value}</p>)}
          </div>
          <dl className={`min-w-[40%] space-y-0.5 ${cards ? 'rounded-xl p-3' : ''}`} style={cards ? { background: softSecond } : undefined}>
            {details.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3"><dt style={{ color: muted }}>{label}</dt><dd className="font-bold">{value}</dd></div>
            ))}
          </dl>
        </div>
        {data.codAmount !== undefined ? (
          <div className="mt-4 rounded-lg border-2 px-3 py-2 text-center font-bold uppercase" style={{ borderColor: '#ea580c', background: '#ffedd5', color: '#7c2d12' }}>
            <p className="text-[11px]">{COD_ALERT}</p>
            <p className="mt-1 text-xs">MONTO A COBRAR: {formatMoney(data.codAmount, settings.locale, settings.currency)}</p>
          </div>
        ) : null}
        <table className={`mt-4 w-full ${cards ? 'overflow-hidden rounded-lg' : ''}`}>
          <thead>
            <tr className="text-[9px] uppercase" style={minimal ? { color: second, borderBottom: `2px solid ${second}` } : cards ? { background: softSecond, color: second } : { background: second, color: onSecond }}>
              <th className="px-2 py-1.5 text-left">Cant.</th>
              <th className="px-2 py-1.5 text-left">Descripción</th>
              <th className="px-2 py-1.5 text-right">Precio</th>
              <th className="px-2 py-1.5 text-right">Importe</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row, index) => (
              <tr key={row.name} style={{ borderBottom: `1px solid ${line}`, background: (modern || executive) && index % 2 ? zebra : undefined }}>
                <td className="px-2 py-1.5 align-top">{row.qty}</td>
                <td className="px-2 py-1.5">{row.name}{row.note ? <span className="block text-[9px]" style={{ color: muted }}>{row.note}</span> : null}</td>
                <td className="px-2 py-1.5 text-right align-top">{money(row.price)}</td>
                <td className="px-2 py-1.5 text-right align-top font-bold">{money(row.price * row.qty)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 flex items-start justify-between gap-4">
          <div className="space-y-1" style={{ color: muted }}>
            {data.notes.map((note) => <p key={note}>{note}</p>)}
          </div>
          <div className="w-[48%] shrink-0 space-y-1">
            {data.totals.map(([label, value]) => (
              <div key={label} className="flex justify-between px-2"><span style={{ color: muted }}>{label}</span><span>{money(value)}</span></div>
            ))}
            <div className={`flex justify-between px-2 py-1.5 text-xs font-bold ${executive ? '' : cards ? 'rounded-full px-3' : 'rounded'}`} style={minimal ? { color, borderTop: `2px solid ${color}` } : executive ? { background: second, color: onSecond, borderLeft: `4px solid ${color}` } : { background: color, color: on }}>
              <span>TOTAL</span><span>{money(data.total)}</span>
            </div>
            {data.secondary ? <div className="flex justify-between px-2" style={{ color: muted }}><span>{data.secondary[0]}</span><span>{data.secondary[1]}</span></div> : null}
          </div>
        </div>
        <div className="mb-4">
          {data.footerNotes.map((note, index) => <p key={index} className="mt-3">{note}</p>)}
        </div>
        <footer className="mt-auto flex justify-between pt-2" style={{ borderTop: `1px solid ${line}`, color: muted }}>
          <span>{design.footer}</span><span>1 / 1</span>
        </footer>
      </div>
    </article>
  )
}

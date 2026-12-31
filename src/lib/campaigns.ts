import type { AppSettings, Campaign, Customer } from '../types'
import { formatDate, fromDateInput, toDateInput } from './dates'
import { formatMoney } from './money'

export type CampaignStatus = 'active' | 'scheduled' | 'expired' | 'paused'

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  active: 'Vigente',
  scheduled: 'Programada',
  expired: 'Vencida',
  paused: 'Pausada',
}

export const normalizeCoupon = (code: string) => code.trim().toUpperCase().replace(/\s+/g, '')

export function campaignStatus(campaign: Pick<Campaign, 'active' | 'startsAt' | 'endsAt'>, today = toDateInput(Date.now())): CampaignStatus {
  if (!campaign.active) return 'paused'
  if (campaign.startsAt > today) return 'scheduled'
  if (campaign.endsAt < today) return 'expired'
  return 'active'
}

export function couponError(campaign: Campaign | undefined, settings: AppSettings, today = toDateInput(Date.now())): string {
  if (!settings.modules.campaigns) return 'El módulo de Publicidad y Campañas está desactivado.'
  if (!campaign?.couponCode) return 'Ese cupón no existe.'
  const day = (value: string) => formatDate(fromDateInput(value), settings.locale)
  switch (campaignStatus(campaign, today)) {
    case 'paused': return `El cupón ${campaign.couponCode} está pausado.`
    case 'scheduled': return `El cupón ${campaign.couponCode} será válido desde el ${day(campaign.startsAt)}.`
    case 'expired': return `El cupón ${campaign.couponCode} venció el ${day(campaign.endsAt)}.`
    default: return ''
  }
}

export function couponLabel(campaign: Pick<Campaign, 'discountMode' | 'discountValue'>, settings: Pick<AppSettings, 'locale' | 'currency'>): string {
  return campaign.discountMode === 'percent' ? `${campaign.discountValue}% de descuento` : `${formatMoney(campaign.discountValue, settings.locale, settings.currency)} de descuento`
}

export function validityLabel(campaign: Pick<Campaign, 'startsAt' | 'endsAt'>, locale: string): string {
  if (!campaign.startsAt || !campaign.endsAt) return 'Define las fechas de vigencia'
  return `Válido del ${formatDate(fromDateInput(campaign.startsAt), locale)} al ${formatDate(fromDateInput(campaign.endsAt), locale)}`
}

export function campaignRecipients(campaign: Pick<Campaign, 'audience' | 'customerIds'>, customers: Customer[]): Customer[] {
  const withEmail = customers.filter((customer) => /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[A-Za-z]{2,}$/.test(customer.email?.trim() ?? ''))
  return campaign.audience === 'all' ? withEmail : withEmail.filter((customer) => campaign.customerIds.includes(customer.id!))
}

const escape = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)

export function campaignText(campaign: Campaign, settings: AppSettings): string {
  return [
    campaign.storeName,
    '',
    campaign.title,
    '',
    campaign.body,
    ...(campaign.couponCode ? ['', `Cupón: ${campaign.couponCode} · ${couponLabel(campaign, settings)}`] : []),
    '',
    validityLabel(campaign, settings.locale),
    '',
    [settings.storeAddress, settings.storePhone].filter(Boolean).join(' · '),
  ].join('\n')
}

export function campaignHtml(campaign: Campaign, settings: AppSettings, images: { logo: boolean; promo: boolean }): string {
  const coupon = campaign.couponCode
    ? `<tr><td style="padding:8px 28px 8px"><div style="border:2px dashed #0e7490;border-radius:12px;background:#ecfeff;padding:18px;text-align:center">
<div style="font-size:14px;color:#155e75">${escape(couponLabel(campaign, settings))}</div>
<div style="font-family:'Courier New',monospace;font-size:28px;font-weight:bold;letter-spacing:3px;color:#0f172a;margin:6px 0">${escape(campaign.couponCode)}</div>
<div style="font-size:12px;color:#475569">Presenta este código en caja</div></div></td></tr>`
    : ''
  return `<!doctype html><html lang="es"><body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:20px 0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:#0f172a;padding:18px 28px;color:#ffffff;font-size:18px;font-weight:bold">${images.logo ? '<img src="cid:logo@ferrepos" width="44" height="44" alt="" style="vertical-align:middle;border-radius:8px;margin-right:12px">' : ''}${escape(campaign.storeName)}</td></tr>
${images.promo ? '<tr><td><img src="cid:promo@ferrepos" width="600" alt="" style="display:block;width:100%;height:auto"></td></tr>' : ''}
<tr><td style="padding:24px 28px 8px"><h1 style="margin:0 0 12px;font-size:24px;line-height:1.25">${escape(campaign.title)}</h1>
<p style="margin:0;font-size:15px;line-height:1.6;color:#334155">${escape(campaign.body).replace(/\r?\n/g, '<br>')}</p></td></tr>
${coupon}
<tr><td style="padding:12px 28px 24px;font-size:13px;color:#475569;text-align:center">${escape(validityLabel(campaign, settings.locale))}</td></tr>
<tr><td style="background:#f8fafc;padding:14px 28px;font-size:12px;color:#64748b;text-align:center">${escape([settings.storeAddress, settings.storePhone].filter(Boolean).join(' · '))}</td></tr>
</table></td></tr></table></body></html>`
}

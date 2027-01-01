import { assertPermission } from '../lib/access'
import { campaignHtml, campaignRecipients, campaignStatus, campaignText, normalizeCoupon } from '../lib/campaigns'
import { roundMoney } from '../lib/money'
import type { Campaign } from '../types'
import { storedImageToBlob, toStoredImage, type StoredImage } from '../lib/storedImage'
import { db, getSettings } from './database'
import { sendCampaignBatch } from './mail'

const DATE = /^\d{4}-\d{2}-\d{2}$/

export type CampaignInput = Omit<Campaign, 'createdAt' | 'updatedAt' | 'sentTo' | 'sentAt'>

async function manager() {
  assertPermission('campaigns')
  const settings = await getSettings()
  if (!settings.modules.campaigns) throw new Error('Activa el módulo de Publicidad y Campañas para continuar.')
  return settings
}

export async function setCampaignsEnabled(enabled: boolean): Promise<void> {
  assertPermission('campaigns')
  const settings = await getSettings()
  await db.settings.put({ ...settings, modules: { ...settings.modules, campaigns: enabled } })
}

export async function saveCampaign(input: CampaignInput): Promise<number> {
  const settings = await manager()
  const title = input.title.trim()
  const body = input.body.trim()
  const storeName = input.storeName.trim() || settings.storeName
  if (!title) throw new Error('Escribe el título de la campaña.')
  if (!body) throw new Error('Escribe el texto de la campaña.')
  if (!DATE.test(input.startsAt) || !DATE.test(input.endsAt)) throw new Error('Indica las fechas de inicio y fin.')
  if (input.endsAt < input.startsAt) throw new Error('La fecha de fin debe ser igual o posterior a la de inicio.')
  const couponCode = normalizeCoupon(input.couponCode ?? '') || undefined
  const discountValue = couponCode ? roundMoney(input.discountValue) : 0
  if (couponCode) {
    if (!/^[A-Z0-9_-]{3,20}$/.test(couponCode)) throw new Error('El código del cupón debe tener de 3 a 20 letras, números o guiones.')
    if (!(discountValue > 0)) throw new Error('Indica el descuento del cupón.')
    if (input.discountMode === 'percent' && discountValue > 100) throw new Error('El descuento no puede superar el 100%.')
    const duplicate = await db.campaigns.where('couponCode').equals(couponCode).first()
    if (duplicate && duplicate.id !== input.id) throw new Error(`El cupón ${couponCode} ya se usa en la campaña «${duplicate.title}».`)
  }
  const customerIds = input.audience === 'selected' ? [...new Set(input.customerIds)] : []
  if (input.audience === 'selected' && !customerIds.length) throw new Error('Selecciona al menos un cliente.')
  const current = input.id ? await db.campaigns.get(input.id) : undefined
  if (input.id && !current) throw new Error('Esta campaña ya no existe.')
  const now = Date.now()
  const record: Campaign = {
    ...input,
    storeName, title, body, couponCode, discountValue, customerIds,
    image: await toStoredImage(input.image),
    sentTo: current?.sentTo, sentAt: current?.sentAt,
    createdAt: current?.createdAt ?? now, updatedAt: now,
  }
  if (!current) delete record.id
  return db.campaigns.put(record)
}

export async function setCampaignActive(id: number, active: boolean): Promise<void> {
  await manager()
  await db.campaigns.update(id, { active, updatedAt: Date.now() })
}

export async function deleteCampaign(id: number): Promise<void> {
  await manager()
  await db.campaigns.delete(id)
}

async function emailImage(image: StoredImage, cid: string, max: number, type: 'image/jpeg' | 'image/png') {
  const blob = await storedImageToBlob(image)
  if (!blob) throw new Error('No se pudo leer la imagen.')
  const bitmap = await createImageBitmap(blob)
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const ctx = canvas.getContext('2d')!
  if (type === 'image/jpeg') {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return { cid, type, data: canvas.toDataURL(type, 0.82).split('base64,')[1] }
}

export async function sendCampaign(id: number, onProgress: (done: number, total: number) => void, resend = false): Promise<{ sent: number; failed: number; error?: string }> {
  const settings = await manager()
  const campaign = await db.campaigns.get(id)
  if (!campaign) throw new Error('Esta campaña ya no existe.')
  const status = campaignStatus(campaign)
  if (status === 'expired') throw new Error('Esta campaña ya venció. Actualiza sus fechas antes de enviarla.')
  if (status === 'paused') throw new Error('Activa la campaña antes de enviarla.')
  const already = new Set(resend ? [] : campaign.sentTo ?? [])
  const byEmail = new Map<string, number[]>()
  for (const customer of campaignRecipients(campaign, await db.customers.toArray())) {
    if (already.has(customer.id!)) continue
    const email = customer.email!.trim().toLowerCase()
    byEmail.set(email, [...(byEmail.get(email) ?? []), customer.id!])
  }
  const emails = [...byEmail.keys()]
  if (!emails.length) throw new Error(already.size ? 'Todos los destinatarios ya recibieron esta campaña.' : 'No hay clientes con correo registrado entre los destinatarios.')

  const images = []
  const logo = campaign.showLogo && settings.logo ? await emailImage(settings.logo, 'logo', 128, 'image/png').catch(() => null) : null
  const promo = campaign.image ? await emailImage(campaign.image, 'promo', 1000, 'image/jpeg').catch(() => null) : null
  if (logo) images.push(logo)
  if (promo) images.push(promo)
  const message = {
    subject: `${campaign.title} · ${campaign.storeName}`,
    text: campaignText(campaign, settings),
    html: campaignHtml(campaign, settings, { logo: Boolean(logo), promo: Boolean(promo) }),
    images,
  }
  const delivered = new Set(campaign.sentTo ?? [])
  let sent = 0
  let failed = 0
  let error: string | undefined
  onProgress(0, emails.length)
  for (let i = 0; i < emails.length; i += 10) {
    const batch = emails.slice(i, i + 10)
    try {
      const result = await sendCampaignBatch(message, batch)
      for (const email of result.sent) for (const customerId of byEmail.get(email) ?? []) delivered.add(customerId)
      sent += result.sent.length
      failed += result.failed.length
      if (result.sent.length) await db.campaigns.update(id, { sentTo: [...delivered], sentAt: Date.now() })
      onProgress(sent + failed, emails.length)
      if (result.error) { error = result.error; break }
    } catch (err) {
      if (!sent) throw err
      error = err instanceof Error ? err.message : 'Se interrumpió el envío.'
      break
    }
  }
  return { sent, failed, error }
}

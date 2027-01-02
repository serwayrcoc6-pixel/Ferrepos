import { toStoredImage } from '../lib/storedImage'
import { db } from './database'

export async function migrateStoredImages(): Promise<void> {
  const products = await db.products.toArray()
  for (const product of products) {
    if (!product.id || product.photo == null || typeof product.photo === 'string') continue
    await db.products.update(product.id, { photo: await toStoredImage(product.photo) })
  }

  const categories = await db.categories.toArray()
  for (const category of categories) {
    if (!category.id || category.image == null || typeof category.image === 'string') continue
    await db.categories.update(category.id, { image: await toStoredImage(category.image) })
  }

  const users = await db.users.toArray()
  for (const user of users) {
    if (!user.id || user.photo == null || typeof user.photo === 'string') continue
    await db.users.update(user.id, { photo: await toStoredImage(user.photo) })
  }

  const campaigns = await db.campaigns.toArray()
  for (const campaign of campaigns) {
    if (!campaign.id || campaign.image == null || typeof campaign.image === 'string') continue
    await db.campaigns.update(campaign.id, { image: await toStoredImage(campaign.image) })
  }

  const settings = await db.settings.get('main')
  if (settings?.logo != null && typeof settings.logo !== 'string') {
    await db.settings.update('main', { logo: await toStoredImage(settings.logo) })
  }
  if (settings?.ticketLogo != null && typeof settings.ticketLogo !== 'string') {
    await db.settings.update('main', { ticketLogo: await toStoredImage(settings.ticketLogo) })
  }
  if (settings?.logoLight != null && typeof settings.logoLight !== 'string') {
    await db.settings.update('main', { logoLight: await toStoredImage(settings.logoLight) })
  }
}

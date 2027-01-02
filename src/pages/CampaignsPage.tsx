import { useLiveQuery } from 'dexie-react-hooks'
import { ImagePlus, Megaphone, Pause, Pencil, Play, Plus, Send, TicketPercent, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ConfirmDelete } from '../components/RecordDialogs'
import { useShowMore } from '../components/ShowMore'
import { StoreLogo } from '../components/StoreLogo'
import { Switch } from '../components/Switch'
import { useSession } from '../context/SessionContext'
import { deleteCampaign, saveCampaign, sendCampaign, setCampaignActive, setCampaignsEnabled } from '../db/campaigns'
import { db, getSettings } from '../db/database'
import { mailReady } from '../db/mail'
import { useObjectUrl } from '../hooks/useObjectUrl'
import { useOnline } from '../hooks/useOnline'
import { CAMPAIGN_STATUS_LABELS, campaignRecipients, campaignStatus, couponLabel, normalizeCoupon, validityLabel, type CampaignStatus } from '../lib/campaigns'
import { formatDateTime, toDateInput } from '../lib/dates'
import { compressPromoImage, formatBytes } from '../lib/image'
import { storedImageBytes, toStoredImage, type StoredImage } from '../lib/storedImage'
import { parseMoney } from '../lib/money'
import type { AppSettings, Campaign, Customer, DiscountMode } from '../types'

interface Form {
  id?: number
  storeName: string
  showLogo: boolean
  title: string
  body: string
  image?: StoredImage
  withCoupon: boolean
  couponCode: string
  discountMode: DiscountMode
  discountValue: string
  startsAt: string
  endsAt: string
  active: boolean
  audience: 'all' | 'selected'
  customerIds: number[]
}

const STATUS_STYLE: Record<CampaignStatus, string> = {
  active: 'bg-cyan-400/15 text-cyan-200',
  scheduled: 'bg-white/10 text-slate-300',
  expired: 'bg-orange-500/15 text-orange-200',
  paused: 'bg-white/10 text-slate-400',
}

function blank(settings: AppSettings): Form {
  const now = Date.now()
  return {
    storeName: settings.storeName, showLogo: true, title: '', body: '', withCoupon: true, couponCode: '', discountMode: 'percent', discountValue: '10',
    startsAt: toDateInput(now), endsAt: toDateInput(now + 14 * 86_400_000), active: true, audience: 'all', customerIds: [],
  }
}

function toForm(item: Campaign): Form {
  return {
    id: item.id, storeName: item.storeName, showLogo: item.showLogo, title: item.title, body: item.body, image: item.image,
    withCoupon: Boolean(item.couponCode), couponCode: item.couponCode ?? '', discountMode: item.discountMode, discountValue: item.couponCode ? String(item.discountValue) : '10',
    startsAt: item.startsAt, endsAt: item.endsAt, active: item.active, audience: item.audience, customerIds: [...item.customerIds],
  }
}

export function CampaignsPage() {
  const settings = useLiveQuery(() => getSettings())
  const campaigns = useLiveQuery(() => db.campaigns.orderBy('updatedAt').reverse().toArray())
  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), [], [])
  const uses = useLiveQuery(async () => {
    const map = new Map<number, number>()
    await db.sales.filter((sale) => sale.couponId != null).each((sale) => map.set(sale.couponId!, (map.get(sale.couponId!) ?? 0) + 1))
    return map
  })
  const ready = useLiveQuery(() => mailReady(), [], false)
  const online = useOnline()
  const session = useSession()
  const [form, setForm] = useState<Form | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [sending, setSending] = useState<{ id: number; done: number; total: number } | null>(null)
  const [removing, setRemoving] = useState<Campaign | null>(null)
  const list = useShowMore(campaigns ?? [], 8)

  useEffect(() => {
    if (!sending) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [sending])

  if (!settings || !campaigns) return <p className="text-sm text-slate-400">Cargando campañas…</p>
  const enabled = settings.modules.campaigns
  const reachable = campaignRecipients({ audience: 'all', customerIds: [] }, customers ?? [])

  async function run(task: () => Promise<string | void>) {
    setMessage(null)
    try {
      const text = await task()
      if (text) setMessage({ ok: true, text })
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'No se pudo completar la acción.' })
    }
  }

  async function send(campaign: Campaign, resend: boolean) {
    const recipients = campaignRecipients(campaign, customers ?? [])
    const count = resend ? recipients.length : recipients.filter((item) => !campaign.sentTo?.includes(item.id!)).length
    if (!window.confirm(`¿Enviar «${campaign.title}» por correo a ${count} ${count === 1 ? 'cliente' : 'clientes'}?`)) return
    setSending({ id: campaign.id!, done: 0, total: count })
    await run(async () => {
      const result = await sendCampaign(campaign.id!, (done, total) => setSending({ id: campaign.id!, done, total }), resend)
      const summary = `Campaña enviada a ${result.sent} ${result.sent === 1 ? 'cliente' : 'clientes'}.`
      if (result.error) throw new Error(`${summary} El envío se detuvo: ${result.error}`)
      if (result.failed) throw new Error(`${summary} ${result.failed} ${result.failed === 1 ? 'correo fue rechazado' : 'correos fueron rechazados'} por el servidor.`)
      return summary
    })
    setSending(null)
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Administración</p>
          <h2 className="mt-1 text-3xl font-semibold">Publicidad y Campañas</h2>
          <p className="mt-1 text-sm text-slate-400">Diseña promociones con cupones y envíalas por correo a tus clientes. El Punto de Venta valida cada cupón según su vigencia.</p>
        </div>
        {enabled && !form ? (
          <button type="button" onClick={() => { setMessage(null); setForm(blank(settings)) }} className="inline-flex items-center gap-2 rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950"><Plus className="h-4 w-4" />Nueva campaña</button>
        ) : null}
      </div>

      <Switch
        label="Activar módulo de Publicidad y Campañas"
        help={enabled ? 'Puedes crear campañas, enviarlas por correo y canjear cupones en el Punto de Venta.' : 'El módulo está apagado. Los cupones no se aceptan en el Punto de Venta.'}
        checked={enabled}
        onChange={(value) => void run(async () => { await setCampaignsEnabled(value); if (!value) setForm(null) })}
      />

      {message ? <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-cyan-200' : 'text-orange-300'}`}>{message.text}</p> : null}

      {enabled ? (
        <>
          {!ready ? (
            <p className="rounded-2xl bg-orange-500/10 px-4 py-3 text-sm text-orange-200">
              Para enviar campañas por correo, configura el envío de correo.{' '}
              {session.can('settingsCorreo') ? <Link to="/configuracion?seccion=correo" className="underline">Ir a Correo y Notificaciones</Link> : 'Pide a un administrador que lo configure.'}
            </p>
          ) : settings?.email?.provider === 'emailjs' ? (
            <p className="rounded-2xl bg-white/5 px-4 py-3 text-sm text-slate-300">
              Con EmailJS las campañas se envían como texto, sin logotipo ni imagen, a un ritmo de un correo por segundo.
            </p>
          ) : null}
          {form ? (
            <CampaignEditor
              form={form}
              settings={settings}
              customers={reachable}
              onChange={setForm}
              onCancel={() => setForm(null)}
              onSaved={(text) => { setForm(null); setMessage({ ok: true, text }) }}
            />
          ) : campaigns.length === 0 ? (
            <section className="glass rounded-3xl px-5 py-14 text-center">
              <Megaphone className="mx-auto h-8 w-8 text-cyan-300" />
              <p className="mt-3 font-medium">Todavía no tienes campañas</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-slate-400">Crea una promoción con imagen y cupón de descuento para invitar a tus clientes a volver a la tienda.</p>
            </section>
          ) : (
            <section className="space-y-3" aria-label="Campañas">
              {list.page.map((campaign) => {
                const status = campaignStatus(campaign)
                const recipients = campaignRecipients(campaign, customers ?? [])
                const pending = recipients.filter((item) => !campaign.sentTo?.includes(item.id!)).length
                const progress = sending?.id === campaign.id ? sending : null
                const used = uses?.get(campaign.id!) ?? 0
                return (
                  <article key={campaign.id} className="glass rounded-3xl p-4">
                    <div className="flex flex-wrap items-start gap-4">
                      <Thumb image={campaign.image} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold">{campaign.title}</h3>
                          <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLE[status]}`}>{CAMPAIGN_STATUS_LABELS[status]}</span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-sm text-slate-400">{campaign.body}</p>
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-300">
                          {campaign.couponCode ? <span className="inline-flex items-center gap-1"><TicketPercent className="h-3.5 w-3.5 text-cyan-300" /><strong className="font-mono">{campaign.couponCode}</strong> · {couponLabel(campaign, settings)} · {used} {used === 1 ? 'uso' : 'usos'}</span> : <span>Sin cupón</span>}
                          <span>{validityLabel(campaign, settings.locale)}</span>
                          <span>{campaign.audience === 'all' ? 'Todos los clientes con correo' : 'Clientes seleccionados'} ({recipients.length})</span>
                          {campaign.sentAt ? <span>Enviada a {campaign.sentTo?.length ?? 0} · {formatDateTime(campaign.sentAt, settings.locale)}</span> : null}
                        </div>
                      </div>
                    </div>
                    {progress ? (
                      <div className="mt-3" role="status">
                        <p className="text-xs text-cyan-200">Enviando {progress.done} de {progress.total} correos. Mantén esta página abierta.</p>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full bg-cyan-400 transition-all" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} /></div>
                      </div>
                    ) : null}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {status === 'active' || status === 'scheduled' ? (
                        <button type="button" disabled={!ready || !online || Boolean(sending) || !recipients.length} onClick={() => void send(campaign, pending === 0)} className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-400 px-3 py-2 text-xs font-semibold text-slate-950 disabled:opacity-40">
                          <Send className="h-3.5 w-3.5" />{!campaign.sentAt ? 'Enviar por correo' : pending ? `Enviar a ${pending} pendientes` : 'Reenviar campaña'}
                        </button>
                      ) : null}
                      <button type="button" disabled={Boolean(progress)} onClick={() => { setMessage(null); setForm(toForm(campaign)) }} aria-label={`Editar ${campaign.title}`} className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs"><Pencil className="h-3.5 w-3.5" />Editar</button>
                      <button type="button" disabled={Boolean(progress)} onClick={() => void run(async () => { await setCampaignActive(campaign.id!, !campaign.active); return campaign.active ? 'Campaña pausada.' : 'Campaña activada.' })} className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs">
                        {campaign.active ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}{campaign.active ? 'Pausar' : 'Activar'}
                      </button>
                      <button type="button" disabled={Boolean(progress)} onClick={() => setRemoving(campaign)} aria-label={`Eliminar ${campaign.title}`} className="rounded-xl bg-white/10 p-2 status-text-out"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </article>
                )
              })}
              {list.more}
            </section>
          )}
        </>
      ) : null}

      {removing ? <ConfirmDelete title="Eliminar campaña" message={`Se eliminará «${removing.title}»${removing.couponCode ? ` y el cupón ${removing.couponCode} dejará de funcionar` : ''}. Las ventas que ya lo usaron se conservan.`} onClose={() => setRemoving(null)} onConfirm={async () => { await deleteCampaign(removing.id!); setRemoving(null); setMessage({ ok: true, text: 'Campaña eliminada.' }) }} /> : null}
    </div>
  )
}

function Thumb({ image }: { image?: StoredImage }) {
  const url = useObjectUrl(image)
  if (!url) return <span className="grid h-16 w-24 shrink-0 place-items-center rounded-2xl bg-white/5"><Megaphone className="h-6 w-6 text-slate-400" /></span>
  return <img src={url} alt="" className="h-16 w-24 shrink-0 rounded-2xl object-cover" />
}

function CampaignEditor({ form, settings, customers, onChange, onCancel, onSaved }: {
  form: Form; settings: AppSettings; customers: Customer[]; onChange: (form: Form) => void; onCancel: () => void; onSaved: (text: string) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [imageInfo, setImageInfo] = useState('')
  const [search, setSearch] = useState('')
  const set = (patch: Partial<Form>) => onChange({ ...form, ...patch })
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    return customers.filter((item) => !q || item.name.toLowerCase().includes(q) || item.email?.toLowerCase().includes(q))
  }, [customers, search])
  const shown = useShowMore(visible, 12, search)
  const count = form.audience === 'all' ? customers.length : customers.filter((item) => form.customerIds.includes(item.id!)).length

  async function upload(file?: File) {
    if (!file) return
    setError('')
    try {
      const compressed = await compressPromoImage(file)
      set({ image: await toStoredImage(compressed.blob) })
      setImageInfo(`WebP · ${formatBytes(compressed.bytes)}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar la imagen.')
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    if (form.withCoupon && !form.couponCode.trim()) return setError('Escribe el código del cupón o desactiva el cupón.')
    setBusy(true)
    try {
      const { withCoupon, ...rest } = form
      await saveCampaign({ ...rest, couponCode: withCoupon ? form.couponCode : undefined, discountValue: withCoupon ? parseMoney(form.discountValue) : 0 })
      onSaved(form.id ? 'Campaña actualizada.' : 'Campaña guardada. Ya puedes enviarla por correo.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la campaña.')
    } finally {
      setBusy(false)
    }
  }

  function generate() {
    const base = (form.title || 'PROMO').normalize('NFD').replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase() || 'PROMO'
    set({ couponCode: `${base}${Math.floor(100 + Math.random() * 900)}` })
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
      <form onSubmit={(event) => void submit(event)} className="glass grid min-w-0 content-start gap-3 rounded-3xl p-5" aria-label="Diseño de campaña">
        <h3 className="text-lg font-semibold">{form.id ? 'Editar campaña' : 'Nueva campaña'}</h3>
        <Switch label="Mostrar logo del negocio" help={settings.logo ? 'Usa el logotipo guardado en Configuración.' : 'Todavía no hay logotipo. Cárgalo en Configuración → Negocio / Unidades.'} checked={form.showLogo && Boolean(settings.logo)} disabled={!settings.logo} onChange={(showLogo) => set({ showLogo })} />
        <label className="text-xs text-slate-400">Nombre de la ferretería
          <input className="field mt-1" value={form.storeName} maxLength={80} onChange={(event) => set({ storeName: event.target.value })} />
        </label>
        <label className="text-xs text-slate-400">Título
          <input className="field mt-1" value={form.title} maxLength={90} required placeholder="Ej. Semana de herramientas" onChange={(event) => set({ title: event.target.value })} />
        </label>
        <label className="text-xs text-slate-400">Texto
          <textarea className="field mt-1" rows={5} value={form.body} maxLength={1500} required placeholder="Cuéntales a tus clientes qué incluye la promoción." onChange={(event) => set({ body: event.target.value })} />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-white/10 px-3 py-2 text-sm">
            <ImagePlus className="h-4 w-4" />{form.image ? 'Cambiar imagen promocional' : 'Cargar imagen promocional'}
            <input type="file" accept="image/*" className="sr-only" onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = '' }} />
          </label>
          {form.image ? <button type="button" onClick={() => { set({ image: undefined }); setImageInfo('') }} className="inline-flex items-center gap-1 text-xs text-slate-400"><X className="h-3.5 w-3.5" />Quitar</button> : null}
          <span className="text-xs text-slate-400">{imageInfo || (form.image ? `WebP · ${formatBytes(storedImageBytes(form.image))}` : 'Se comprime a WebP.')}</span>
        </div>

        <Switch label="Incluir cupón de descuento" checked={form.withCoupon} onChange={(withCoupon) => set({ withCoupon })} />
        {form.withCoupon ? (
          <div className="grid gap-3 rounded-2xl bg-white/5 p-3 sm:grid-cols-2">
            <div>
              <label className="text-xs text-slate-400">Código de cupón
                <input className="field mt-1 font-mono uppercase" value={form.couponCode} maxLength={20} placeholder="OBRA10" onChange={(event) => set({ couponCode: normalizeCoupon(event.target.value) })} />
              </label>
              <button type="button" onClick={generate} className="mt-1 text-xs text-cyan-200">Generar código</button>
            </div>
            <div>
              <span className="text-xs text-slate-400">Descuento</span>
              <div className="mt-1 flex gap-2">
                <div className="flex shrink-0 rounded-xl bg-white/5 p-1 text-xs" role="group" aria-label="Tipo de descuento">
                  {([['percent', '%'], ['amount', '$']] as [DiscountMode, string][]).map(([mode, label]) => (
                    <button key={mode} type="button" aria-pressed={form.discountMode === mode} aria-label={mode === 'percent' ? 'Porcentaje' : 'Monto fijo'} onClick={() => set({ discountMode: mode })} className={`rounded-lg px-3 ${form.discountMode === mode ? 'bg-cyan-400 text-slate-950' : ''}`}>{label}</button>
                  ))}
                </div>
                <input aria-label="Valor del descuento" className="field min-w-0" inputMode="decimal" value={form.discountValue} onChange={(event) => set({ discountValue: event.target.value })} />
              </div>
            </div>
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs text-slate-400">Inicio de vigencia
            <input type="date" className="field mt-1" required value={form.startsAt} onChange={(event) => set({ startsAt: event.target.value })} />
          </label>
          <label className="text-xs text-slate-400">Fin de vigencia
            <input type="date" className="field mt-1" required min={form.startsAt} value={form.endsAt} onChange={(event) => set({ endsAt: event.target.value })} />
          </label>
        </div>

        <fieldset className="grid gap-2 rounded-2xl bg-white/5 p-3">
          <legend className="sr-only">Destinatarios</legend>
          <p className="text-sm font-medium" aria-hidden="true">Destinatarios</p>
          {([['all', `Todos los clientes con correo registrado (${customers.length})`], ['selected', 'Clientes seleccionados']] as const).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2 text-sm">
              <input type="radio" name="audience" checked={form.audience === value} onChange={() => set({ audience: value })} />{label}
            </label>
          ))}
          {!customers.length ? <p className="text-xs text-slate-400">Ningún cliente tiene correo registrado. Agrégalo en <Link to="/clientes" className="underline">Clientes</Link>.</p> : null}
          {form.audience === 'selected' && customers.length ? (
            <div className="grid gap-2">
              <input aria-label="Buscar cliente" className="field" placeholder="Buscar por nombre o correo" value={search} onChange={(event) => setSearch(event.target.value)} />
              <ul className="max-h-64 space-y-1 overflow-auto">
                {shown.page.map((customer) => (
                  <li key={customer.id}>
                    <label className="flex items-center gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-white/5">
                      <input type="checkbox" checked={form.customerIds.includes(customer.id!)} onChange={(event) => set({ customerIds: event.target.checked ? [...form.customerIds, customer.id!] : form.customerIds.filter((id) => id !== customer.id) })} />
                      <span className="min-w-0 truncate">{customer.name} <span className="text-xs text-slate-400">{customer.email}</span></span>
                    </label>
                  </li>
                ))}
                {!visible.length ? <li className="px-2 text-xs text-slate-400">No hay clientes que coincidan.</li> : null}
              </ul>
              {shown.more}
            </div>
          ) : null}
          <p className="text-xs text-slate-400">{count} {count === 1 ? 'destinatario' : 'destinatarios'}.</p>
        </fieldset>

        {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy} className="rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-50">{busy ? 'Guardando…' : 'Guardar campaña'}</button>
          <button type="button" onClick={onCancel} className="rounded-2xl bg-white/10 px-4 py-3 text-sm">Cancelar</button>
        </div>
      </form>
      <section className="glass self-start rounded-3xl p-5 xl:sticky xl:top-28" aria-label="Vista previa del correo">
        <h3 className="mb-3 text-lg font-semibold">Vista previa del correo</h3>
        <CampaignPreview form={form} settings={settings} />
      </section>
    </div>
  )
}

function CampaignPreview({ form, settings }: { form: Form; settings: AppSettings }) {
  const image = useObjectUrl(form.image)
  const name = form.storeName.trim() || settings.storeName
  return (
    <div className="mx-auto max-w-md overflow-hidden rounded-2xl bg-[#ffffff] text-[#0f172a] shadow-lg">
      <div className="flex items-center gap-3 bg-[#0f172a] px-5 py-4 text-[#ffffff]">
        {form.showLogo ? <StoreLogo logo={settings.logo} name={name} className="h-10 w-10" /> : null}
        <span className="font-bold">{name}</span>
      </div>
      {image ? <img src={image} alt="Imagen promocional" className="block w-full" /> : null}
      <div className="space-y-3 px-5 py-5">
        <p className="text-xl font-bold leading-tight">{form.title || 'Título de la campaña'}</p>
        <p className="whitespace-pre-line break-words text-sm leading-relaxed text-[#334155]">{form.body || 'Aquí aparecerá el texto de tu promoción.'}</p>
        {form.withCoupon ? (
          <div className="rounded-xl border-2 border-dashed border-[#0e7490] bg-[#ecfeff] p-4 text-center">
            <p className="text-sm text-[#155e75]">{couponLabel({ discountMode: form.discountMode, discountValue: parseMoney(form.discountValue) }, settings)}</p>
            <p className="my-1 break-all font-mono text-2xl font-bold tracking-widest">{form.couponCode || 'CUPÓN'}</p>
            <p className="text-xs text-[#475569]">Presenta este código en caja</p>
          </div>
        ) : null}
        <p className="text-center text-xs text-[#475569]">{validityLabel(form, settings.locale)}</p>
      </div>
      <p className="bg-[#f8fafc] px-5 py-3 text-center text-xs text-[#64748b]">{[settings.storeAddress, settings.storePhone].filter(Boolean).join(' · ')}</p>
    </div>
  )
}

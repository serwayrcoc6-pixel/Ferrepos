import { useLiveQuery } from 'dexie-react-hooks'
import { Mail, Send } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { db, getSettings } from '../db/database'
import { emailSettings, EMPTY_EMAILJS, hasSmtpSecret, isEmail, pendingMailCount, readMailLog, removeEmailSettings, saveEmailSettings, sendTestEmail, SMTP_PORTS, SMTP_PROVIDERS } from '../db/mail'
import { useOnline } from '../hooks/useOnline'
import { adminEmail } from '../lib/payroll'
import type { EmailSettings } from '../types'
import { Switch } from './Switch'

export function EmailSettingsPanel() {
  const online = useOnline()
  const data = useLiveQuery(async () => ({
    settings: await getSettings(),
    users: await db.users.toArray(),
    secret: await hasSmtpSecret(),
    log: await readMailLog(),
    pending: await pendingMailCount(),
  }))
  const [form, setForm] = useState<EmailSettings>(() => ({ ...emailSettings(null), enabled: true }))
  const [password, setPassword] = useState('')
  const [admin, setAdmin] = useState('')
  const [testTo, setTestTo] = useState('')
  const [busy, setBusy] = useState<'' | 'save' | 'test' | 'remove'>('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const hydrated = useRef(false)

  useEffect(() => {
    if (!data || hydrated.current) return
    hydrated.current = true
    const config = emailSettings(data.settings)
    setForm(data.settings.email ? config : { ...config, enabled: true })
    setAdmin(adminEmail(data.settings, data.users))
  }, [data])

  const set = (patch: Partial<EmailSettings>) => {
    setForm((current) => ({ ...current, ...patch }))
    setMessage(null)
  }

  async function run(kind: 'save' | 'test' | 'remove', task: () => Promise<string>) {
    setBusy(kind)
    setMessage(null)
    try {
      setMessage({ ok: true, text: await task() })
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'No se pudo completar la acción.' })
    } finally {
      setBusy('')
    }
  }

  if (!data) return <p className="text-sm text-slate-400">Cargando configuración de correo…</p>
  const isEmailJs = form.provider === 'emailjs'
  const emailjs = form.emailjs ?? EMPTY_EMAILJS
  const setEmailJs = (patch: Partial<typeof EMPTY_EMAILJS>) => set({ emailjs: { ...emailjs, ...patch } })
  const provider = SMTP_PROVIDERS.find((item) => item.host === form.host.trim().toLowerCase())
  const needsFrom = Boolean(form.from) || (form.user.trim() !== '' && !form.user.includes('@'))
  const sender = isEmailJs ? '' : form.from?.trim() || (isEmail(form.user) ? form.user.trim() : '')

  return (
    <div className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
      <form className="grid content-start gap-3" onSubmit={(event) => {
        event.preventDefault()
        void run('save', async () => {
          await saveEmailSettings(form, password, admin)
          setPassword('')
          return 'Configuración de correo guardada.'
        })
      }}>
        <div>
          <h3 className="flex items-center gap-2 font-semibold"><Mail className="h-4 w-4 text-cyan-300" />Correo y Notificaciones</h3>
          <p className="mt-1 text-xs text-slate-400">Conecta el correo de tu negocio o un servicio de envío para mandar comprobantes y avisos automáticamente.</p>
        </div>
        <Field label="Proveedor de correo" help={isEmailJs ? 'Envía los correos directamente desde el navegador, sin depender de puertos SMTP.' : 'Elige tu proveedor para llenar el servidor y el puerto, o escríbelos a mano.'}>
          <select className="field" value={isEmailJs ? 'emailjs' : provider?.host ?? ''} onChange={(event) => {
            if (event.target.value === 'emailjs') return set({ provider: 'emailjs', emailjs })
            const next = SMTP_PROVIDERS.find((item) => item.host === event.target.value)
            if (next) set({ provider: 'smtp', host: next.host, port: next.port, user: next.user ?? (provider?.user && form.user === provider.user ? '' : form.user) })
            else set({ provider: 'smtp', host: '' })
          }}>
            <option value="emailjs">EmailJS (Compatible con navegador y Cloudflare Pages)</option>
            <optgroup label="Servidores SMTP">
              {SMTP_PROVIDERS.map((item) => <option key={item.host} value={item.host}>{item.label}</option>)}
              <option value="">Otro servidor SMTP</option>
            </optgroup>
          </select>
        </Field>
        {isEmailJs ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Service ID">
                <input className="field" value={emailjs.serviceId} onChange={(event) => setEmailJs({ serviceId: event.target.value })} placeholder="service_xxxxxxx" autoComplete="off" spellCheck={false} maxLength={100} required />
              </Field>
              <Field label="Template ID">
                <input className="field" value={emailjs.templateId} onChange={(event) => setEmailJs({ templateId: event.target.value })} placeholder="template_xxxxxxx" autoComplete="off" spellCheck={false} maxLength={100} required />
              </Field>
            </div>
            <Field label="Public Key" help="La encuentras en Account → API Keys de tu cuenta de EmailJS.">
              <input className="field" value={emailjs.publicKey} onChange={(event) => setEmailJs({ publicKey: event.target.value })} placeholder="Tu Public Key de EmailJS" autoComplete="off" spellCheck={false} maxLength={100} required />
            </Field>
            <div className="rounded-2xl bg-white/5 p-3 text-xs text-slate-300">
              <p className="font-medium text-slate-200">Configura tu plantilla en EmailJS</p>
              <ul className="mt-1.5 space-y-1">
                <li>To Email: <code className="text-cyan-300">{'{{to_email}}'}</code></li>
                <li>Subject: <code className="text-cyan-300">{'{{subject}}'}</code></li>
                <li>Contenido: <code className="text-cyan-300">{'{{message}}'}</code></li>
              </ul>
              <p className="mt-1.5 text-slate-400">El remitente es la cuenta conectada a tu servicio de EmailJS. Los comprobantes y las campañas se envían como texto.</p>
            </div>
          </>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
              <Field label="Servidor/Host SMTP">
                <input className="field" value={form.host} onChange={(event) => set({ host: event.target.value })} placeholder="smtp.gmail.com" autoComplete="off" spellCheck={false} required />
              </Field>
              <Field label="Puerto">
                <select className="field" value={form.port} onChange={(event) => set({ port: Number(event.target.value) })}>
                  {SMTP_PORTS.map((port) => <option key={port} value={port}>{port} · {port === 465 ? 'SSL' : 'STARTTLS'}</option>)}
                </select>
              </Field>
            </div>
            <Field label="Usuario/Correo remitente">
              <input className="field" value={form.user} onChange={(event) => set({ user: event.target.value })} placeholder="ventas@tuferreteria.com" autoComplete="off" spellCheck={false} required />
            </Field>
            {needsFrom ? (
              <Field label="Correo remitente" help="Tu usuario SMTP no es un correo. Indica la dirección verificada desde la que se enviarán los mensajes.">
                <input type="email" className="field" value={form.from ?? ''} onChange={(event) => set({ from: event.target.value })} placeholder="avisos@tuferreteria.com" required />
              </Field>
            ) : null}
            <Field label="Contraseña/Clave API" help={data.secret ? 'Ya hay una contraseña guardada en este dispositivo. Déjalo vacío para conservarla.' : 'En Gmail usa una contraseña de aplicación. En servicios como Resend o SendGrid pega tu clave API.'}>
              <input type="password" className="field" value={password} onChange={(event) => { setPassword(event.target.value); setMessage(null) }} placeholder={data.secret ? '•••••••• guardada' : 'Contraseña o clave API'} autoComplete="new-password" />
            </Field>
            <Field label="Nombre del remitente">
              <input className="field" value={form.senderName} onChange={(event) => set({ senderName: event.target.value })} placeholder={data.settings.storeName} maxLength={80} />
            </Field>
          </>
        )}
        <Field label="Correo del Administrador" help="Aquí llegan los avisos de día de pago, las alertas críticas y el código de seguridad para reiniciar el sistema.">
          <input type="email" className="field" value={admin} onChange={(event) => { setAdmin(event.target.value); setMessage(null) }} placeholder="admin@tuferreteria.com" />
        </Field>
        <div className="grid gap-2">
          <Switch label="Activar envío automático de correos" help="Apágalo para pausar todas las notificaciones sin borrar la configuración." checked={form.enabled} onChange={(enabled) => set({ enabled })} />
          <Switch label="Comprobantes de nómina a empleados" help={isEmailJs ? 'Envía el detalle del comprobante a cada empleado con correo registrado al pagar su nómina.' : 'Envía el comprobante en PDF a cada empleado con correo registrado al pagar su nómina.'} checked={form.payrollReceipts} disabled={!form.enabled} onChange={(payrollReceipts) => set({ payrollReceipts })} />
          <Switch label="Avisos de día de pago" help="Avisa al administrador cuando hay nóminas pendientes de pago." checked={form.paydayAlerts} disabled={!form.enabled} onChange={(paydayAlerts) => set({ paydayAlerts })} />
          <Switch label="Alertas críticas" help="Faltantes de caja, créditos vencidos, productos caducados y errores de sincronización." checked={form.criticalAlerts} disabled={!form.enabled} onChange={(criticalAlerts) => set({ criticalAlerts })} />
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={Boolean(busy)} className="rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-50">{busy === 'save' ? 'Guardando…' : 'Guardar correo'}</button>
          {data.settings.email ? (
            <button type="button" disabled={Boolean(busy)} className="rounded-2xl bg-white/10 px-4 py-3 text-sm text-orange-200 disabled:opacity-50" onClick={() => {
              if (!window.confirm((isEmailJs ? '¿Quitar la configuración de correo?' : '¿Quitar la configuración de correo y borrar la contraseña guardada?'))) return
              void run('remove', async () => {
                await removeEmailSettings()
                setForm({ ...emailSettings({ storeName: data.settings.storeName }), enabled: true })
                setPassword('')
                return 'Configuración de correo eliminada.'
              })
            }}>Quitar configuración</button>
          ) : null}
        </div>
      </form>

      <div className="grid content-start gap-3">
        <div className="grid gap-3 rounded-2xl bg-white/5 p-4">
          <p className="text-sm font-medium">Probar conexión</p>
          <Field label="Enviar prueba a">
            <input type="email" className="field" value={testTo} onChange={(event) => setTestTo(event.target.value)} placeholder={admin || sender || 'tu@correo.com'} />
          </Field>
          <button type="button" disabled={Boolean(busy) || !online} onClick={() => void run('test', async () => `Correo de prueba enviado a ${await sendTestEmail(form, password, testTo || admin || sender)}.`)} className="inline-flex items-center justify-center gap-2 rounded-2xl bg-white/10 px-4 py-3 text-sm font-medium disabled:opacity-50">
            <Send className="h-4 w-4" />{busy === 'test' ? 'Enviando…' : 'Enviar correo de prueba'}
          </button>
          <p className="text-xs text-slate-400">{online ? 'La prueba usa los datos escritos en el formulario, aunque todavía no los hayas guardado.' : 'Sin conexión a internet. Conéctate para enviar la prueba.'}</p>
        </div>
        {message ? <p role={message.ok ? 'status' : 'alert'} className={`rounded-2xl bg-white/5 px-3 py-2 text-sm ${message.ok ? 'text-cyan-200' : 'text-orange-300'}`}>{message.text}</p> : null}
        <div className="rounded-2xl bg-white/5 p-4">
          <p className="text-sm font-medium">Últimos envíos automáticos</p>
          {data.pending ? <p className="mt-1 text-xs text-orange-300">{data.pending} {data.pending === 1 ? 'correo pendiente' : 'correos pendientes'} de envío.</p> : null}
          {data.log.length ? (
            <ul className="mt-2 space-y-2 text-xs">
              {data.log.map((entry) => (
                <li key={`${entry.at}-${entry.to}`} className="min-w-0">
                  <p className={entry.ok ? 'text-slate-200' : 'text-orange-300'}>{entry.ok ? 'Enviado' : 'Falló'} · {entry.subject}</p>
                  <p className="break-all text-slate-400">{entry.to} · {new Date(entry.at).toLocaleString(data.settings.locale)}</p>
                  {entry.error ? <p className="text-slate-400">{entry.error}</p> : null}
                </li>
              ))}
            </ul>
          ) : <p className="mt-1 text-xs text-slate-400">Todavía no se han enviado notificaciones automáticas.</p>}
        </div>
        {isEmailJs ? null : <p className="text-xs text-slate-400">La contraseña se guarda solo en este dispositivo y no se incluye en los respaldos.</p>}
      </div>
    </div>
  )
}

function Field({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-slate-300">{label}</span>
      {children}
      {help ? <span className="mt-1 block text-xs text-slate-400">{help}</span> : null}
    </label>
  )
}

const PORTS = [465, 587, 2525]
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[A-Za-z]{2,}$/
const HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/
const MAX_BODY = 3_000_000
const TIMEOUT = 20_000
const CODE_TTL = 10 * 60_000

export const KNOWN_HOSTS = [
  'smtp.gmail.com', 'smtp-relay.gmail.com', 'smtp.office365.com', 'smtp-mail.outlook.com', 'smtp.mail.yahoo.com',
  'smtp.zoho.com', 'smtppro.zoho.com', 'smtp.zoho.eu', 'smtp.mail.me.com', 'smtp.aol.com', 'smtp.gmx.com', 'mail.gmx.com',
  'smtp.resend.com', 'smtp.sendgrid.net', 'smtp-relay.brevo.com', 'smtp-relay.sendinblue.com', 'smtp.mailgun.org',
  'smtp.eu.mailgun.org', 'smtp.mailjet.com', 'in-v3.mailjet.com', 'smtp.postmarkapp.com', 'smtp.mailersend.net',
  'smtp.hostinger.com', 'smtp.titan.email', 'smtpout.secureserver.net', 'smtp.ionos.com', 'smtp.ionos.mx', 'smtp.ionos.es',
  'mail.privateemail.com', 'smtp.fastmail.com', 'smtp.protonmail.ch', 'smtp.yandex.com', 'smtp.elasticemail.com',
  'smtp.sparkpostmail.com', 'smtp.mandrillapp.com', 'smtp-pulse.com',
]

class MailError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

const enc = new TextEncoder()
const dec = new TextDecoder()

function b64(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}
const b64text = (text) => b64(enc.encode(text))
const wrap = (text) => text.replace(/.{1,76}/g, '$&\r\n').trimEnd()
const hex = (buffer) => [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
const line = (value, max = 200) => String(value ?? '').replace(/[\r\n\0]+/g, ' ').trim().slice(0, max)

function email(value, label) {
  const clean = line(value, 254)
  if (!EMAIL.test(clean)) throw new MailError(`${label} no es un correo válido.`)
  return clean
}

function allowedHost(host, env) {
  const extra = String(env.SMTP_ALLOWED_HOSTS ?? '').toLowerCase().split(',').map((item) => item.trim()).filter(Boolean)
  if (KNOWN_HOSTS.includes(host) || extra.includes(host)) return true
  return /^email-smtp\.[a-z0-9-]+\.amazonaws\.com$/.test(host)
}

function readSmtp(raw, env) {
  const host = line(raw?.host, 253).toLowerCase()
  const port = Number(raw?.port)
  if (!HOST.test(host)) throw new MailError('Escribe un servidor SMTP válido, por ejemplo smtp.gmail.com.')
  if (!allowedHost(host, env)) throw new MailError(`El servidor ${host} no está habilitado. Usa un proveedor de la lista o agrega este servidor en la variable SMTP_ALLOWED_HOSTS del alojamiento.`)
  if (!PORTS.includes(port)) throw new MailError('El puerto SMTP debe ser 465, 587 o 2525.')
  const user = line(raw?.user, 254)
  const pass = String(raw?.pass ?? '')
  if (!user) throw new MailError('Escribe el usuario o correo remitente.')
  if (!pass || pass.length > 512 || /[\r\n\0]/.test(pass)) throw new MailError('Escribe la contraseña o clave API del correo.')
  const from = email(raw?.from || user, 'El correo remitente')
  const name = line(raw?.name, 80).replace(/["\\<>]/g, '')
  return { host, port, user, pass, from, name }
}

function readMessage(raw) {
  const to = email(raw?.to, 'El destinatario')
  const subject = line(raw?.subject, 180)
  const text = String(raw?.text ?? '').slice(0, 20_000)
  if (!subject || !text) throw new MailError('El correo no tiene asunto o contenido.')
  let attachment
  if (raw?.attachment) {
    const data = String(raw.attachment.data ?? '')
    const filename = line(raw.attachment.filename, 80).replace(/[^\w.-]/g, '_')
    if (!/^[A-Za-z0-9+/=]+$/.test(data) || !filename.toLowerCase().endsWith('.pdf')) throw new MailError('El archivo adjunto no es válido.')
    attachment = { filename, data }
  }
  const html = raw?.html ? String(raw.html).slice(0, 60_000) : ''
  const images = html && Array.isArray(raw.images) ? raw.images.slice(0, 3).map((image) => {
    const cid = String(image?.cid ?? '')
    const type = String(image?.type ?? '')
    const data = String(image?.data ?? '')
    if (!/^[a-z0-9-]{1,30}$/.test(cid) || !['image/jpeg', 'image/png', 'image/webp'].includes(type) || !/^[A-Za-z0-9+/=]+$/.test(data)) throw new MailError('Una imagen del correo no es válida.')
    return { cid, type, data }
  }) : []
  return { to, subject, text, attachment, html, images }
}

function header(text) {
  if (/^[\x20-\x7e]*$/.test(text)) return text
  const words = []
  let current = ''
  for (const char of text) {
    if (enc.encode(current + char).length > 42) { words.push(current); current = '' }
    current += char
  }
  words.push(current)
  return words.map((word) => `=?UTF-8?B?${b64text(word)}?=`).join('\r\n ')
}

function buildMime(smtp, message) {
  const domain = smtp.from.split('@')[1]
  const body = wrap(b64text(message.text.replace(/\r?\n/g, '\r\n')))
  const head = [
    `From: ${smtp.name ? `${/^[\x20-\x7e]*$/.test(smtp.name) ? `"${smtp.name}"` : header(smtp.name)} ` : ''}<${smtp.from}>`,
    `To: <${message.to}>`,
    `Subject: ${header(message.subject)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    'MIME-Version: 1.0',
  ]
  const textPart = ['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', body]
  if (message.html) {
    const alt = `alt_${crypto.randomUUID()}`
    const related = `rel_${crypto.randomUUID()}`
    const alternative = [
      `Content-Type: multipart/alternative; boundary="${alt}"`,
      '',
      `--${alt}`,
      ...textPart,
      `--${alt}`,
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      wrap(b64text(message.html)),
      `--${alt}--`,
    ]
    if (!message.images.length) return [...head, ...alternative].join('\r\n')
    return [
      ...head,
      `Content-Type: multipart/related; boundary="${related}"`,
      '',
      `--${related}`,
      ...alternative,
      ...message.images.flatMap((image) => [
        `--${related}`,
        `Content-Type: ${image.type}; name="${image.cid}.${image.type.split('/')[1]}"`,
        'Content-Transfer-Encoding: base64',
        `Content-ID: <${image.cid}@ferrepos>`,
        `Content-Disposition: inline; filename="${image.cid}.${image.type.split('/')[1]}"`,
        '',
        wrap(image.data),
      ]),
      `--${related}--`,
    ].join('\r\n')
  }
  if (!message.attachment) return [...head, ...textPart].join('\r\n')
  const boundary = `fp_${crypto.randomUUID()}`
  return [
    ...head,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    ...textPart,
    `--${boundary}`,
    `Content-Type: application/pdf; name="${message.attachment.filename}"`,
    'Content-Transfer-Encoding: base64',
    `Content-Disposition: attachment; filename="${message.attachment.filename}"`,
    '',
    wrap(message.attachment.data),
    `--${boundary}--`,
  ].join('\r\n')
}

export async function sendSmtp(smtp, message, connect, batch) {
  const socket = await connect(smtp.host, smtp.port, smtp.port === 465)
  let buffer = ''
  const reply = async () => {
    const lines = []
    for (;;) {
      let end = buffer.indexOf('\r\n')
      while (end < 0) {
        const chunk = await socket.read()
        if (!chunk) throw new MailError('El servidor SMTP cerró la conexión.', 502)
        buffer += dec.decode(chunk, { stream: true })
        if (buffer.length > 64_000) throw new MailError('Respuesta SMTP no válida.', 502)
        end = buffer.indexOf('\r\n')
      }
      const current = buffer.slice(0, end)
      buffer = buffer.slice(end + 2)
      lines.push(current.slice(4))
      if (current[3] !== '-') return { code: Number(current.slice(0, 3)), lines }
    }
  }
  const write = (text) => socket.write(enc.encode(`${text}\r\n`))
  const command = async (text, expected, failure) => {
    if (text !== null) await write(text)
    const result = await reply()
    if (!expected.includes(result.code)) throw new MailError(failure ?? `El servidor SMTP rechazó el envío (${result.code}).`, 502)
    return result
  }
  try {
    await command(null, [220], 'El servidor SMTP no respondió correctamente.')
    let hello = await command('EHLO ferrepos.local', [250])
    if (smtp.port !== 465) {
      if (!hello.lines.some((item) => item.toUpperCase().startsWith('STARTTLS'))) throw new MailError('El servidor SMTP no ofrece una conexión cifrada en ese puerto.', 502)
      await command('STARTTLS', [220])
      buffer = ''
      await socket.upgrade()
      hello = await command('EHLO ferrepos.local', [250])
    }
    const auth = hello.lines.find((item) => /^AUTH[ =]/i.test(item))?.toUpperCase() ?? 'AUTH PLAIN LOGIN'
    const denied = 'El servidor SMTP rechazó el usuario o la contraseña. Si usas Gmail, crea una contraseña de aplicación.'
    if (auth.includes('PLAIN')) {
      await command(`AUTH PLAIN ${b64text(`\0${smtp.user}\0${smtp.pass}`)}`, [235], denied)
    } else {
      await command('AUTH LOGIN', [334], denied)
      await command(b64text(smtp.user), [334], denied)
      await command(b64text(smtp.pass), [235], denied)
    }
    if (batch) {
      for (const to of batch.recipients) {
        await command(`MAIL FROM:<${smtp.from}>`, [250], 'El servidor SMTP no aceptó el correo remitente.')
        await write(`RCPT TO:<${to}>`)
        const accepted = await reply()
        if (accepted.code !== 250 && accepted.code !== 251) {
          batch.failed.push(to)
          await command('RSET', [250])
          continue
        }
        await command('DATA', [354])
        await command(`${buildMime(smtp, { ...message, to })}\r\n.`, [250])
        batch.sent.push(to)
      }
    } else {
      await command(`MAIL FROM:<${smtp.from}>`, [250], 'El servidor SMTP no aceptó el correo remitente.')
      await command(`RCPT TO:<${message.to}>`, [250, 251], 'El servidor SMTP no aceptó el correo del destinatario.')
      await command('DATA', [354])
      await command(`${buildMime(smtp, message)}\r\n.`, [250])
    }
    await write('QUIT').catch(() => undefined)
  } finally {
    socket.close()
  }
}

async function sign(secret, payload) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(payload)))
}

function same(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

const hits = new Map()
function limit(key, max, windowMs) {
  const now = Date.now()
  if (hits.size > 5000) for (const [id, item] of hits) if (item.until < now) hits.delete(id)
  const item = hits.get(key)
  if (!item || item.until < now) {
    hits.set(key, { count: 1, until: now + windowMs })
    return
  }
  item.count += 1
  if (item.count > max) throw new MailError('Demasiados intentos. Espera unos minutos e inténtalo de nuevo.', 429)
}

const json = (status, data) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })

export async function handleMail(request, { connect, env = {}, client = 'local' }) {
  try {
    if (request.method !== 'POST') return json(405, { error: 'Método no permitido.' })
    const site = request.headers.get('sec-fetch-site')
    if (site && site !== 'same-origin' && site !== 'none') return json(403, { error: 'Solicitud no permitida.' })
    if (!(request.headers.get('content-type') ?? '').includes('application/json')) return json(415, { error: 'Formato no válido.' })
    const raw = await request.text()
    if (raw.length > MAX_BODY) return json(413, { error: 'El correo es demasiado grande.' })
    let body
    try { body = JSON.parse(raw) } catch { throw new MailError('Solicitud no válida.') }
    const smtp = readSmtp(body?.smtp, env)
    const secret = env.MAIL_CHALLENGE_SECRET || `${smtp.host}:${smtp.user}:${smtp.pass}`
    const deliver = async (message, batch) => {
      let timer
      try {
        await Promise.race([
          sendSmtp(smtp, message, connect, batch),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new MailError('El servidor SMTP tardó demasiado en responder.', 504)), batch ? TIMEOUT * 2 : TIMEOUT) }),
        ])
      } catch (err) {
        if (err instanceof MailError) throw err
        throw new MailError(`No se pudo conectar con ${smtp.host}:${smtp.port}. Revisa el servidor y el puerto.`, 502)
      } finally {
        clearTimeout(timer)
      }
    }

    if (body.action === 'challenge') {
      limit(`challenge:${client}`, 5, 10 * 60_000)
      const to = email(body.to, 'El correo del administrador')
      const store = line(body.store, 80) || 'FerrePOS'
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
      const nonce = crypto.randomUUID()
      const expires = Date.now() + CODE_TTL
      await deliver({
        to,
        subject: `Código de seguridad para reiniciar ${store}`,
        text: `Se solicitó vaciar los datos y reiniciar ${store}.\n\nCódigo de verificación: ${code}\n\nEl código vence en 10 minutos. Si no solicitaste este reinicio, ignora este correo y cambia tu PIN de administrador.`,
      })
      return json(200, { ok: true, challenge: { nonce, expires, to, signature: await sign(secret, `${nonce}|${expires}|${to}|${code}`) } })
    }

    if (body.action === 'verify') {
      const challenge = body.challenge ?? {}
      const nonce = line(challenge.nonce, 64)
      const expires = Number(challenge.expires)
      const code = String(body.code ?? '')
      limit(`verify:${nonce}`, 5, CODE_TTL)
      if (!/^\d{6}$/.test(code)) throw new MailError('El código debe tener 6 dígitos.')
      if (!(expires > Date.now())) throw new MailError('El código venció. Solicita uno nuevo.')
      const expected = await sign(secret, `${nonce}|${expires}|${line(challenge.to, 254)}|${code}`)
      if (!same(expected, String(challenge.signature ?? ''))) throw new MailError('El código es incorrecto.')
      return json(200, { ok: true })
    }

    if (body.action === 'send') {
      limit(`send:${client}`, 60, 10 * 60_000)
      await deliver(readMessage(body.message))
      return json(200, { ok: true })
    }
    if (body.action === 'campaign') {
      limit(`campaign:${client}`, 120, 10 * 60_000)
      const recipients = [...new Set((Array.isArray(body.recipients) ? body.recipients : []).map((item) => email(item, 'Un destinatario')))]
      if (!recipients.length || recipients.length > 20) throw new MailError('Cada envío de campaña admite entre 1 y 20 destinatarios.')
      const message = readMessage({ ...body.message, to: recipients[0], attachment: undefined })
      const batch = { recipients, sent: [], failed: [] }
      try {
        await deliver(message, batch)
      } catch (err) {
        if (!batch.sent.length) throw err
        return json(200, { ok: true, sent: batch.sent, failed: batch.failed, error: err.message })
      }
      return json(200, { ok: true, sent: batch.sent, failed: batch.failed })
    }
    throw new MailError('Acción no válida.')
  } catch (err) {
    if (err instanceof MailError) return json(err.status, { error: err.message })
    return json(500, { error: 'No se pudo procesar el correo.' })
  }
}

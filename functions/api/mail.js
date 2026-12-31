import { connect } from 'cloudflare:sockets'
import { handleMail } from '../../server/mail.mjs'

async function connectWorker(host, port, secure) {
  let socket = connect({ hostname: host, port }, { secureTransport: secure ? 'on' : 'starttls', allowHalfOpen: false })
  await socket.opened
  let reader = socket.readable.getReader()
  let writer = socket.writable.getWriter()
  return {
    read: async () => {
      const { value, done } = await reader.read()
      return done ? null : value
    },
    write: (bytes) => writer.write(bytes),
    upgrade: async () => {
      reader.releaseLock()
      writer.releaseLock()
      socket = socket.startTls()
      await socket.opened
      reader = socket.readable.getReader()
      writer = socket.writable.getWriter()
    },
    close: () => { socket.close().catch(() => undefined) },
  }
}

export function onRequest({ request, env }) {
  return handleMail(request, { connect: connectWorker, env, client: request.headers.get('cf-connecting-ip') ?? 'worker' })
}

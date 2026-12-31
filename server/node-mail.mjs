import net from 'node:net'
import tls from 'node:tls'
import { handleMail } from './mail.mjs'

export function connectNode(host, port, secure) {
  return new Promise((resolve, reject) => {
    let socket = secure ? tls.connect({ host, port, servername: host }) : net.connect({ host, port })
    let queue = []
    let waiting = null
    let ended = false
    const flush = () => {
      if (!waiting) return
      if (queue.length) { const done = waiting; waiting = null; done(queue.shift()) }
      else if (ended) { const done = waiting; waiting = null; done(null) }
    }
    const onData = (chunk) => { queue.push(chunk); flush() }
    const onEnd = () => { ended = true; flush() }
    const attach = (target) => {
      target.on('data', onData)
      target.on('end', onEnd)
      target.on('close', onEnd)
      target.on('error', onEnd)
    }
    socket.setTimeout(25_000, () => socket.destroy())
    socket.once('error', reject)
    socket.once(secure ? 'secureConnect' : 'connect', () => {
      attach(socket)
      resolve({
        read: () => new Promise((done) => { waiting = done; flush() }),
        write: (bytes) => new Promise((done, fail) => socket.write(bytes, (err) => (err ? fail(err) : done()))),
        upgrade: () => new Promise((done, fail) => {
          socket.off('data', onData)
          socket.off('end', onEnd)
          socket.off('close', onEnd)
          queue = []
          const next = tls.connect({ socket, servername: host }, () => done())
          next.once('error', fail)
          attach(next)
          socket = next
        }),
        close: () => socket.destroy(),
      })
    })
  })
}

export async function nodeMailHandler(req, res) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 3_000_000) {
      res.statusCode = 413
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ error: 'El correo es demasiado grande.' }))
      return
    }
    chunks.push(chunk)
  }
  const headers = new Headers()
  for (const name of ['content-type', 'sec-fetch-site']) if (req.headers[name]) headers.set(name, String(req.headers[name]))
  const method = req.method ?? 'GET'
  const request = new Request('http://localhost/api/mail', { method, headers, body: method === 'POST' ? Buffer.concat(chunks) : undefined })
  const response = await handleMail(request, { connect: connectNode, env: process.env, client: req.socket?.remoteAddress ?? 'local' })
  res.statusCode = response.status
  response.headers.forEach((value, key) => res.setHeader(key, value))
  res.end(await response.text())
}

export function mailMiddleware(req, res, next) {
  if ((req.url ?? '').split('?')[0] !== '/api/mail') return next()
  nodeMailHandler(req, res).catch(() => {
    if (!res.headersSent) res.statusCode = 500
    res.end()
  })
}

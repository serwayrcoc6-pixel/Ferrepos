import { connectNode } from '../server/node-mail.mjs'
import { handleMail } from '../server/mail.mjs'

export function POST(request) {
  const client = (request.headers.get('x-forwarded-for') ?? 'serverless').split(',')[0].trim()
  return handleMail(request, { connect: connectNode, env: process.env, client })
}

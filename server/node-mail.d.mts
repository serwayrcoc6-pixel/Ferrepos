import type { IncomingMessage, ServerResponse } from 'node:http'

export function mailMiddleware(req: IncomingMessage, res: ServerResponse, next: () => void): void

import { getDeviceId } from '../lib/deviceId'
import { getNegocioId } from '../lib/negocio'
import { readEmployeeTicket } from '../lib/employeeCloud'
import { getSupabase } from '../lib/supabase'
import { missingCloudColumn, sanitizeCloudPayload, stripMissingCloudColumn } from './cloudColumns'

type CloudError = { code?: string; message?: string; details?: string; hint?: string; status?: number } | null

const unsupportedConflicts = new Map<string, Set<string>>()

function isSchemaMiss(error: CloudError): boolean {
  return Boolean(error && (error.code === 'PGRST204' || error.code === '42703' || missingCloudColumn(error)))
}

export function isOnConflictMiss(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const item = error as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown }
  const text = [item.code, item.message, item.details, item.hint].filter((part) => typeof part === 'string').join(' ')
  return item.code === '42P10' || /42P10|no unique or exclusion constraint matching the ON CONFLICT/i.test(text)
}

export function isCloudBackoffError(error: unknown): boolean {
  if (isOnConflictMiss(error)) return true
  if (!error || typeof error !== 'object') return false
  const item = error as { code?: unknown; message?: unknown; status?: unknown; details?: unknown }
  if (item.status === 400 || item.code === '400') return true
  const text = [item.code, item.message, item.details].filter((part) => typeof part === 'string').join(' ')
  return /\b400\b|Bad Request/i.test(text)
}

function conflictUnsupported(table: string, onConflict: string): boolean {
  return unsupportedConflicts.get(table)?.has(onConflict) ?? false
}

function rememberUnsupportedConflict(table: string, onConflict: string): void {
  const current = unsupportedConflicts.get(table) ?? new Set<string>()
  current.add(onConflict)
  unsupportedConflicts.set(table, current)
}

export async function stampTenant(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const negocioId = await getNegocioId()
  if (!negocioId) return payload
  const extra = payload.extra_data && typeof payload.extra_data === 'object' && !Array.isArray(payload.extra_data)
    ? { ...(payload.extra_data as Record<string, unknown>) }
    : {}
  extra.device_id = getDeviceId()
  return {
    ...payload,
    extra_data: extra,
    negocio_id: negocioId,
    pendiente_sincronizar: false,
    updated_at: payload.updated_at ?? new Date().toISOString(),
  }
}

export async function writeCloudRow(
  table: string,
  payload: Record<string, unknown>,
  options: { onConflict?: string[]; mode?: 'upsert' | 'update'; match?: Record<string, unknown> } = {},
): Promise<{ data: Record<string, unknown> | null; error: CloudError }> {
  const supabase = getSupabase()
  if (!supabase) return { data: null, error: { message: 'Supabase no está configurado.' } }

  const dropped = new Set<string>()
  let current = sanitizeCloudPayload(table, await stampTenant(payload))
  if (current.id == null || current.id === '') delete current.id
  const conflicts = options.onConflict ?? ['negocio_id,local_id', 'local_id']
  let lastError: CloudError = null
  const ticket = readEmployeeTicket()
  const session = await supabase.auth.getSession()
  const emailSession = Boolean(session.data.session?.user?.email) && !session.data.session?.user?.is_anonymous

  const withoutDropped = (row: Record<string, unknown>) => {
    const next = { ...row }
    for (const column of dropped) delete next[column]
    return next
  }

  const writeEmployeeRow = async () => {
    if (!ticket) return null
    const rpc = await supabase.rpc('push_negocio_row', {
      p_table: table,
      p_row: current,
      p_identifier: ticket.identifier,
      p_password: ticket.password,
      p_pin: ticket.pin,
    })
    if (!rpc.error) {
      const data = typeof rpc.data === 'string' ? JSON.parse(rpc.data) as Record<string, unknown> : rpc.data
      return { data: data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null, error: null }
    }
    return { data: null, error: rpc.error }
  }

  if (ticket && !emailSession) {
    for (let attempt = 0; attempt < 24; attempt += 1) {
      current = withoutDropped(current)
      const written = await writeEmployeeRow()
      if (written && !written.error) return written
      lastError = written?.error ?? { message: 'No se pudo enviar el cambio del empleado.' }
      if (!isSchemaMiss(lastError)) return { data: null, error: lastError }
      const column = missingCloudColumn(lastError)
      if (!column) return { data: null, error: lastError }
      dropped.add(column)
      const stripped = stripMissingCloudColumn(table, current, column)
      if (!stripped) return { data: null, error: lastError }
      current = withoutDropped(sanitizeCloudPayload(table, stripped))
      if (current.id == null || current.id === '') delete current.id
    }
    return { data: null, error: lastError }
  }

  for (let attempt = 0; attempt < 24; attempt += 1) {
    current = withoutDropped(current)
    if (options.mode === 'update' && options.match) {
      let query = supabase.from(table).update(current)
      for (const [key, value] of Object.entries(options.match)) query = query.eq(key, value as string)
      const result = await query.select('id').maybeSingle()
      if (!result.error) return { data: (result.data as Record<string, unknown> | null) ?? null, error: null }
      lastError = result.error
    } else {
      const usableConflicts = conflicts.filter((onConflict) => !conflictUnsupported(table, onConflict))
      for (const onConflict of usableConflicts.length ? usableConflicts : conflicts) {
        const result = await supabase.from(table).upsert(current, { onConflict }).select('id').maybeSingle()
        if (!result.error) return { data: (result.data as Record<string, unknown> | null) ?? null, error: null }
        lastError = result.error
        if (isOnConflictMiss(result.error)) {
          rememberUnsupportedConflict(table, onConflict)
          continue
        }
        if (isSchemaMiss(result.error)) break
      }
    }

    if (!isSchemaMiss(lastError)) {
      if (ticket && (lastError?.code === '42501' || /row-level security|permission denied|JWT/i.test(`${lastError?.message ?? ''} ${lastError?.details ?? ''}`))) {
        const written = await writeEmployeeRow()
        if (written) return written
      }
      return { data: null, error: lastError }
    }
    const column = missingCloudColumn(lastError)
    if (!column) return { data: null, error: lastError }
    dropped.add(column)
    const stripped = stripMissingCloudColumn(table, current, column)
    if (!stripped) return { data: null, error: lastError }
    current = withoutDropped(sanitizeCloudPayload(table, stripped))
    if (current.id == null || current.id === '') delete current.id
    if (column !== 'extra_data' && !dropped.has('extra_data')) {
      const extra = current.extra_data && typeof current.extra_data === 'object' ? { ...(current.extra_data as Record<string, unknown>) } : {}
      extra[column] = payload[column] ?? extra[column]
      current = { ...current, extra_data: extra }
    }
  }

  return { data: null, error: lastError }
}

function isDuplicateKey(error: CloudError): boolean {
  return Boolean(error && (error.code === '23505' || /duplicate key|sales_negocio_local_uidx/i.test(`${error.message ?? ''} ${error.details ?? ''}`)))
}

export async function writeSaleCloud(payload: Record<string, unknown>): Promise<{ data: Record<string, unknown> | null; error: CloudError }> {
  const supabase = getSupabase()
  if (!supabase) return { data: null, error: { message: 'Supabase no está configurado.' } }
  const stamped = await stampTenant(payload)
  const negocioId = typeof stamped.negocio_id === 'string' ? stamped.negocio_id : ''
  const localId = stamped.local_id
  const upserted = await writeCloudRow('sales', stamped, { onConflict: ['negocio_id,local_id'] })
  if (!upserted.error) return upserted
  const ticket = readEmployeeTicket()
  const session = await supabase.auth.getSession()
  const emailSession = Boolean(session.data.session?.user?.email) && !session.data.session?.user?.is_anonymous
  if (ticket && !emailSession) return upserted
  if (!isDuplicateKey(upserted.error) || localId == null) return upserted
  let query = supabase.from('sales').select('id').eq('local_id', localId as number)
  if (negocioId) query = query.eq('negocio_id', negocioId)
  const existing = await query.maybeSingle()
  const remoteId = existing.data && typeof existing.data.id === 'string' ? existing.data.id : ''
  if (!remoteId) return upserted
  return writeCloudRow('sales', stamped, { mode: 'update', match: { id: remoteId } })
}

export async function employeeCloudWritesActive(): Promise<boolean> {
  const ticket = readEmployeeTicket()
  if (!ticket) return false
  const supabase = getSupabase()
  if (!supabase) return true
  const session = await supabase.auth.getSession()
  return !(session.data.session?.user?.email && !session.data.session.user.is_anonymous)
}

export async function deleteCloudRow(table: string, localId: number): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('Supabase no está configurado.')
  if (await employeeCloudWritesActive()) {
    const ticket = readEmployeeTicket()
    if (!ticket) throw new Error('Falta la sesión del empleado para sincronizar.')
    const rpc = await supabase.rpc('delete_negocio_row', {
      p_table: table,
      p_local_id: localId,
      p_identifier: ticket.identifier,
      p_password: ticket.password,
      p_pin: ticket.pin,
    })
    if (rpc.error) throw rpc.error
    return
  }
  const negocioId = await getNegocioId()
  let query = supabase.from(table).delete().eq('local_id', localId)
  if (negocioId) query = query.eq('negocio_id', negocioId)
  const { error } = await query
  if (error) throw error
}

export async function patchCloudRow(table: string, match: Record<string, unknown>, patch: Record<string, unknown>): Promise<void> {
  const result = await writeCloudRow(table, patch, { mode: 'update', match })
  if (result.error && !isSchemaMiss(result.error)) {
    throw result.error
  }
}

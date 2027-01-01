import { getNegocioId } from '../lib/negocio'
import { getSupabase } from '../lib/supabase'
import { missingCloudColumn, sanitizeCloudPayload, stripMissingCloudColumn } from './cloudColumns'

type CloudError = { code?: string; message?: string; details?: string; hint?: string } | null

function isSchemaMiss(error: CloudError): boolean {
  return Boolean(error && (error.code === 'PGRST204' || error.code === '42703' || missingCloudColumn(error)))
}

export async function stampTenant(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const negocioId = await getNegocioId()
  if (!negocioId) return payload
  return {
    ...payload,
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
  const conflicts = options.onConflict ?? ['negocio_id,local_id', 'local_id']
  let lastError: CloudError = null

  const withoutDropped = (row: Record<string, unknown>) => {
    const next = { ...row }
    for (const column of dropped) delete next[column]
    return next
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
      for (const onConflict of conflicts) {
        const result = await supabase.from(table).upsert(current, { onConflict }).select('id').maybeSingle()
        if (!result.error) return { data: (result.data as Record<string, unknown> | null) ?? null, error: null }
        lastError = result.error
        if (isSchemaMiss(result.error)) break
      }
    }

    if (!isSchemaMiss(lastError)) return { data: null, error: lastError }
    const column = missingCloudColumn(lastError)
    if (!column) return { data: null, error: lastError }
    dropped.add(column)
    const stripped = stripMissingCloudColumn(table, current, column)
    if (!stripped) return { data: null, error: lastError }
    current = withoutDropped(sanitizeCloudPayload(table, stripped))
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
  if (!isDuplicateKey(upserted.error) || localId == null) return upserted
  let query = supabase.from('sales').select('id').eq('local_id', localId as number)
  if (negocioId) query = query.eq('negocio_id', negocioId)
  const existing = await query.maybeSingle()
  const remoteId = existing.data && typeof existing.data.id === 'string' ? existing.data.id : ''
  if (!remoteId) return upserted
  return writeCloudRow('sales', stamped, { mode: 'update', match: { id: remoteId } })
}

export async function patchCloudRow(table: string, match: Record<string, unknown>, patch: Record<string, unknown>): Promise<void> {
  const result = await writeCloudRow(table, patch, { mode: 'update', match })
  if (result.error && !isSchemaMiss(result.error)) {
    throw result.error
  }
}

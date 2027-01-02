type CatalogRecord = {
  id?: string
  local_id?: string | number
  updatedAt?: number
  pendingSync?: boolean
}

export function catalogRecordId(item: CatalogRecord | null | undefined): string {
  if (!item) return ''
  if (item.id) return String(item.id)
  if (item.local_id != null && item.local_id !== '') return String(item.local_id)
  return ''
}

function stampOf(item: CatalogRecord | undefined): number {
  const value = Number(item?.updatedAt)
  return Number.isFinite(value) ? value : 0
}

export function mergeCatalogRecords<T extends CatalogRecord>(
  local: T[] | undefined,
  remote: T[] | undefined,
  tombstones?: Record<string, number>,
  keepLocalOnly = false,
): T[] {
  const localList = Array.isArray(local) ? local : []
  const remoteList = Array.isArray(remote) ? remote : []
  if (!Array.isArray(remote) || remoteList.length === 0) {
    return localList.filter((item) => {
      const id = catalogRecordId(item)
      if (!id) return false
      const tomb = tombstones?.[id]
      return !(tomb && tomb >= stampOf(item) && !item.pendingSync)
    })
  }

  const merged = new Map<string, T>()
  for (const item of remoteList) {
    const id = catalogRecordId(item)
    if (!id) continue
    const tomb = tombstones?.[id]
    if (tomb && tomb >= stampOf(item)) continue
    merged.set(id, item)
  }

  for (const item of localList) {
    const id = catalogRecordId(item)
    if (!id) continue
    const tomb = tombstones?.[id]
    if (tomb && !item.pendingSync && tomb >= stampOf(item)) {
      merged.delete(id)
      continue
    }
    const remoteItem = merged.get(id)
    if (!remoteItem) {
      const newestRemote = Math.max(0, ...remoteList.map((row) => stampOf(row)))
      if (item.pendingSync || keepLocalOnly || stampOf(item) > newestRemote) merged.set(id, item)
      continue
    }
    if (item.pendingSync || stampOf(item) > stampOf(remoteItem)) merged.set(id, item)
  }

  return [...merged.values()]
}

export function clearCatalogPending<T extends CatalogRecord>(rows: T[] | undefined): T[] | undefined {
  if (!Array.isArray(rows)) return rows
  return rows.map((row) => ({ ...row, pendingSync: false }))
}

import { encodeBackup } from './backupCodec'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('ferrepos')
    request.onupgradeneeded = () => request.transaction?.abort()
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function readAll(db: IDBDatabase, name: string): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const request = db.transaction(name, 'readonly').objectStore(name).getAll()
    request.onsuccess = () => resolve(request.result as unknown[])
    request.onerror = () => reject(request.error)
  })
}

self.onmessage = async (event: MessageEvent<{ id: number }>) => {
  const { id } = event.data
  let db: IDBDatabase | undefined
  try {
    db = await open()
    const connection = db
    connection.onversionchange = () => connection.close()
    const payload = await encodeBackup((name) => readAll(connection, name), false)
    self.postMessage({ id, payload })
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : 'backup failed' })
  } finally {
    db?.close()
  }
}

/**
 * IndexedDB persistence: the workspace snapshot plus a queue of pending
 * sync operations. Kept separate from React so it can be reasoned about
 * (and tested) on its own.
 */
import { makeId, normalizeData } from './workspace.js'

const DB_NAME = 'gudzzos-local-v1'

export function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'key' })
      if (!db.objectStoreNames.contains('operations')) db.createObjectStore('operations', { keyPath: 'operationId' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function readData() {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const req = db.transaction('records').objectStore('records').get('workspace')
    req.onsuccess = () => resolve(normalizeData(req.result?.value))
    req.onerror = () => reject(req.error)
  })
}

export async function writeData(value) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('records', 'readwrite')
    tx.objectStore('records').put({ key: 'workspace', value: normalizeData(value) })
    tx.oncomplete = resolve
    tx.onerror = () => reject(tx.error)
  })
}

/**
 * Diff previous -> next and collapse the result into the pending-operation
 * queue. Repeated edits to one record keep the original baseUpdatedAt, so
 * the server can still detect a genuine conflict. A record created and
 * deleted before ever syncing leaves no operation behind.
 */
export async function queueDiff(previous, next) {
  const db = await openDb()
  const tx = db.transaction('operations', 'readwrite')
  const store = tx.objectStore('operations')
  const request = store.getAll()
  request.onsuccess = () => {
    const byRecord = new Map()
    for (const operation of request.result) {
      const key = `${operation.kind}:${operation.id}`
      byRecord.set(key, [...(byRecord.get(key) || []), operation])
    }
    const put = (kind, id, action, record, old) => {
      const pending = byRecord.get(`${kind}:${id}`) || []
      const baseUpdatedAt = pending.length ? pending[0].baseUpdatedAt : (old?.updatedAt ?? null)
      pending.forEach(op => store.delete(op.operationId))
      if (action === 'delete' && pending.some(op => op.action === 'upsert' && op.baseUpdatedAt === null)) return
      store.put({ operationId: makeId(), action, kind, id, baseUpdatedAt, record })
    }
    for (const kind of Object.keys(next)) {
      const before = new Map((previous[kind] || []).map(row => [row.id, row]))
      const after = new Map((next[kind] || []).map(row => [row.id, row]))
      for (const [id, row] of after) {
        const old = before.get(id)
        if (!old || JSON.stringify(old) !== JSON.stringify(row)) put(kind, id, 'upsert', row, old)
      }
      for (const [id, row] of before) if (!after.has(id)) put(kind, id, 'delete', undefined, row)
    }
  }
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error || new Error('Operation queue update was aborted'))
  })
}

export async function getQueuedOperations() {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const req = db.transaction('operations').objectStore('operations').getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function clearQueuedOperations(ids) {
  if (!ids.length) return
  const db = await openDb()
  const tx = db.transaction('operations', 'readwrite')
  const store = tx.objectStore('operations')
  ids.forEach(id => store.delete(id))
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve
    tx.onerror = () => reject(tx.error)
  })
}

/** Queue an upsert for every local record the server is missing or behind on. */
export async function queueLocalImport(data, serverById) {
  const db = await openDb()
  const tx = db.transaction('operations', 'readwrite')
  const store = tx.objectStore('operations')
  for (const kind of Object.keys(data)) {
    for (const row of data[kind]) {
      const saved = serverById.get(row.id)
      if (!saved || Number(row.updatedAt || 0) > Number(saved.updatedAt || 0)) {
        store.put({ operationId: makeId(), action: 'upsert', kind, id: row.id, baseUpdatedAt: saved?.updatedAt ?? null, record: row })
      }
    }
  }
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve
    tx.onerror = () => reject(tx.error)
  })
}

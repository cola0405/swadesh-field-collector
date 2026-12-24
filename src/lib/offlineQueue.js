const DB_NAME = 'swadesh_offline_queue_v1'
const STORE_NAME = 'pending_items'

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'clientId' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function enqueuePending(item) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).put({
      ...item,
      queuedAt: new Date().toISOString()
    })
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function listPending() {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly')
    const req = tx.objectStore(STORE_NAME).getAll()
    req.onsuccess = () => resolve(req.result || [])
    req.onerror = () => reject(req.error)
  })
}

export async function removePending(clientId) {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).delete(clientId)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function flushPendingQueue() {
  const items = await listPending()
  if (!items.length) return { uploaded: 0, remaining: 0, reconciled: 0 }

  let reconciled = 0
  let uploaded = 0

  // 1) Reconcile with server first to drop items already committed
  try {
    const res = await fetch('/api/collect/reconcile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientIds: items.map((i) => i.clientId) })
    })
    if (res.ok) {
      const data = await res.json()
      const committedIds = new Set((data.committed || []).map((c) => c.client_id))
      for (const item of items) {
        if (committedIds.has(item.clientId)) {
          await removePending(item.clientId)
          reconciled++
        }
      }
    }
  } catch {
    return { uploaded: 0, remaining: items.length, reconciled: 0 }
  }

  // 2) Upload remaining items sequentially
  const remainingItems = await listPending()
  for (const item of remainingItems) {
    try {
      if (item.kind === 'upload') {
        const fd = new FormData()
        fd.append('audio', item.audioBlob, item.fileName || 'recording.wav')
        fd.append('clientId', item.clientId)
        fd.append('batchId', String(item.batchId))
        fd.append('speakerId', String(item.speakerId))
        fd.append('wordId', String(item.wordId))
        fd.append('itemType', item.itemType || 'word')
        fd.append('takeType', item.takeType || 'primary')
        if (item.replacesClientId) fd.append('replacesClientId', item.replacesClientId)
        if (item.note) fd.append('note', item.note)
        fd.append('durationMs', String(item.durationMs || 0))
        fd.append('deviceId', item.deviceId || '')
        if (item.recordedAt) fd.append('recordedAt', item.recordedAt)

        const res = await fetch('/api/collect/upload', { method: 'POST', body: fd })
        if (!res.ok) throw new Error('upload failed')
        await removePending(item.clientId)
        uploaded++
      } else if (item.kind === 'skip') {
        const res = await fetch('/api/collect/skip', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientId: item.clientId,
            batchId: item.batchId,
            speakerId: item.speakerId,
            wordId: item.wordId,
            itemType: item.itemType || 'word',
            skipReason: item.skipReason,
            note: item.note || '',
            deviceId: item.deviceId || '',
            recordedAt: item.recordedAt
          })
        })
        if (!res.ok) throw new Error('skip failed')
        await removePending(item.clientId)
        uploaded++
      }
    } catch {
      // Stop on first network failure; will retry later
      break
    }
  }

  const finalPending = await listPending()
  return { uploaded, reconciled, remaining: finalPending.length }
}

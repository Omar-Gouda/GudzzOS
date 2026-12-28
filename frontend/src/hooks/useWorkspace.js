import { useCallback, useEffect, useRef, useState } from 'react'
import {
  clearQueuedOperations, getQueuedOperations, queueDiff, queueLocalImport,
  readData, writeData,
} from '../lib/db.js'
import { emptyWorkspace, formatDate, initialData, makeId, todayKey } from '../lib/workspace.js'
import { completeRecurringTask, isActive, isTrashed, parseQuickCapture } from '../lib/planning.js'
import { appendProgressHistory, derivedProgress, toggleHabitCheckIn } from '../lib/growth.js'
import { clearPendingMirror, deleteRecordFromGoogle, queuePendingMirror, recordGcalResult, syncRecordToGoogle, trySilentReconnect } from '../lib/googleCalendar.js'

const apiBase = import.meta.env.VITE_API_URL || ''
const SYNC_BATCH = 500

async function postOperations(operations) {
  // Records created before this fix (and any restored from backup) may not
  // carry their own `kind`; the server schema requires it on the record.
  operations = operations.map(op =>
    op.record ? { ...op, record: { ...op.record, kind: op.kind } } : op)
  const response = await fetch(`${apiBase}/api/sync`, {
    method: 'POST', credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operations }),
  })
  if (!response.ok) throw new Error(`Sync request failed (${response.status})`)
  return response.json()
}

async function downloadRemote() {
  const response = await fetch(`${apiBase}/api/sync`, { credentials: 'include' })
  if (!response.ok) throw new Error(`Sync download failed (${response.status})`)
  return response.json()
}

/**
 * Owns the workspace: local IndexedDB state, the pending-operation queue,
 * server sync (server wins conflicts), auth, and record CRUD.
 * App.jsx only composes pages from what this returns.
 */
export function useWorkspace() {
  const [data, setData] = useState(initialData)
  const [ready, setReady] = useState(false)
  const [sync, setSync] = useState('Local changes saved')
  const [online, setOnline] = useState(navigator.onLine)
  const [user, setUser] = useState(null)
  const [authReady, setAuthReady] = useState(false)
  const [pendingCount, setPendingCount] = useState(0)
  const [toast, setToastState] = useState(null)
  const setToast = value => setToastState(typeof value === 'string' ? { message: value } : value)
  const lastDataRef = useRef(null)
  const latestDataRef = useRef(initialData)
  const persistChainRef = useRef(Promise.resolve())
  const syncingRef = useRef(false)

  const syncWithServer = useCallback(async () => {
    if (syncingRef.current || !navigator.onLine || !user) return
    syncingRef.current = true
    setSync('Synchronizing…')
    try {
      // 1. Push queued operations; remember records the server overruled.
      const queued = await getQueuedOperations()
      const serverWins = new Set()
      for (let offset = 0; offset < queued.length; offset += SYNC_BATCH) {
        const result = await postOperations(queued.slice(offset, offset + SYNC_BATCH))
        result.conflicts.forEach(conflict => serverWins.add(conflict.id))
        await clearQueuedOperations([
          ...result.applied, ...result.duplicates,
          ...result.conflicts.map(conflict => conflict.operationId),
        ])
      }
      // 2. Upload local records the server has never seen (first sign-in merge).
      let remote = await downloadRemote()
      const remoteVersions = new Map(remote.records.map(row => [row.id, row]))
      const toUpload = []
      for (const [kind, rows] of Object.entries(latestDataRef.current || initialData)) {
        for (const record of rows || []) {
          if (serverWins.has(record.id)) continue
          const serverRecord = remoteVersions.get(record.id)
          if (!serverRecord) {
            toUpload.push({ operationId: makeId(), action: 'upsert', kind, id: record.id, baseUpdatedAt: null, record })
          } else if (Number(record.updatedAt || 0) > Number(serverRecord.updatedAt || 0)) {
            toUpload.push({ operationId: makeId(), action: 'upsert', kind, id: record.id, baseUpdatedAt: serverRecord.updatedAt, record })
          }
        }
      }
      if (toUpload.length) {
        for (let offset = 0; offset < toUpload.length; offset += SYNC_BATCH) {
          const uploadResult = await postOperations(toUpload.slice(offset, offset + SYNC_BATCH))
          if (uploadResult.conflicts.length) {
            setToast(`${uploadResult.conflicts.length} record conflict(s); server copy kept`)
          }
        }
        remote = await downloadRemote()
      }
      // 3. Server state becomes local state, with still-queued edits on top.
      const remoteData = emptyWorkspace()
      for (const row of remote.records) {
        if (row.deletedAt) continue
        const { kind, ...record } = row
        if (remoteData[kind]) remoteData[kind].push({ ...record, time: record.details?.time || '' })
      }
      const left = await getQueuedOperations()
      for (const operation of left) {
        remoteData[operation.kind] = remoteData[operation.kind].filter(row => row.id !== operation.id)
        if (operation.action !== 'delete') remoteData[operation.kind].unshift(operation.record)
      }
      lastDataRef.current = remoteData
      latestDataRef.current = remoteData
      setData(remoteData)
      await writeData(remoteData)
      setPendingCount(left.length)
      const serverIds = new Set(remote.records.filter(row => !row.deletedAt).map(row => row.id))
      const localIds = new Set(Object.values(remoteData).flat().map(row => row.id))
      const countsMatch = serverIds.size === localIds.size && [...serverIds].every(id => localIds.has(id))
      if (left.length) setSync('Pending changes')
      else if (countsMatch) setSync(`Synced · ${serverIds.size} record${serverIds.size === 1 ? '' : 's'} verified`)
      else {
        setSync('Sync verification failed')
        setToast('Server and local record counts differ; check the workspace before relying on sync')
      }
    } catch (error) {
      setSync(navigator.onLine ? 'Sync failed · local data is safe' : 'Offline · changes saved locally')
      setToast(error.message === 'Failed to fetch' ? 'Server unavailable; saved locally' : error.message)
    } finally {
      syncingRef.current = false
    }
  }, [user])

  // Google Calendar: silently refresh an expired token when possible.
  useEffect(() => { trySilentReconnect() }, [])

  // Initial local load.
  useEffect(() => {
    readData()
      .then(value => { lastDataRef.current = value; setData(value) })
      .catch(() => setToast('Could not open local database'))
      .finally(() => setReady(true))
  }, [])
  useEffect(() => { latestDataRef.current = data }, [data])

  // Connectivity.
  useEffect(() => {
    if (!ready) return
    const onOnline = () => setOnline(true)
    const onOffline = () => setOnline(false)
    addEventListener('online', onOnline)
    addEventListener('offline', onOffline)
    return () => { removeEventListener('online', onOnline); removeEventListener('offline', onOffline) }
  }, [ready])

  // Sync when we come online / sign in.
  useEffect(() => {
    if (!ready) return
    getQueuedOperations().then(rows => setPendingCount(rows.length)).catch(() => {})
    if (!online) { queueMicrotask(() => setSync('Offline · changes saved locally')); return }
    if (user) queueMicrotask(() => syncWithServer())
  }, [ready, online, user, syncWithServer])

  // Persist every change locally, queue it for sync, then sync if signed in.
  useEffect(() => {
    if (!ready) return
    persistChainRef.current = persistChainRef.current.catch(() => {}).then(async () => {
      const previous = lastDataRef.current
      if (previous && previous !== data) await queueDiff(previous, data)
      await writeData(data)
      lastDataRef.current = data
      const operations = await getQueuedOperations()
      setPendingCount(operations.length)
      if (user && online) await syncWithServer()
      else setSync(online ? 'Local changes saved' : 'Offline · changes saved locally')
    }).catch(() => setSync('Local save failed'))
  }, [data, ready, online, user, syncWithServer])

  // Restore an existing server session.
  useEffect(() => {
    if (!ready) return
    fetch(`${apiBase}/api/auth/me`, { credentials: 'include' })
      .then(response => (response.ok ? response.json() : null))
      .then(result => { if (result?.user) setUser(result.user) })
      .catch(() => {})
      .finally(() => setAuthReady(true))
  }, [ready])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToastState(null), toast?.onUndo ? 9000 : 3200)
    return () => clearTimeout(t)
  }, [toast])

  async function signIn(email, password, create = false) {
    const response = await fetch(`${apiBase}/api/auth/${create ? 'register' : 'login'}`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || 'Sign-in failed')
    setUser(result.user)
    setToast(create ? 'Account created' : 'Signed in')
    return result.user
  }

  async function signOut() {
    await fetch(`${apiBase}/api/auth/logout`, { method: 'POST', credentials: 'include' })
    setUser(null)
    setSync(online ? 'Local changes saved' : 'Offline · changes saved locally')
  }

  /** "Sync now": queue anything local the server lacks, then run a sync. */
  async function mergeLocalToServer() {
    if (!user) return
    setSync('Preparing local import…')
    const remote = await downloadRemote().catch(() => { throw new Error('Could not read server workspace') })
    const serverById = new Map(remote.records.filter(row => !row.deletedAt).map(row => [row.id, row]))
    await queueLocalImport(data, serverById)
    await syncWithServer()
  }

  // Record CRUD -------------------------------------------------------------
  // Google Calendar mirror: fire-and-forget after local save; the returned
  // event id is persisted quietly so later edits patch the same event.
  const mirrorToGoogle = record => {
    syncRecordToGoogle(record)
      .then(googleEventId => {
        if (googleEventId !== undefined) { clearPendingMirror(record.kind, record.id); recordGcalResult(true, `Mirrored “${record.title}” to Google Calendar`) }
        if (googleEventId === undefined || googleEventId === record.details?.googleEventId) return
        setData(prev => ({
          ...prev,
          [record.kind]: prev[record.kind].map(row => row.id === record.id
            ? { ...row, details: { ...(row.details || {}), googleEventId: googleEventId || undefined } }
            : row),
        }))
      })
      .catch(error => {
        // Local save already succeeded; surface the mirror failure instead of hiding it.
        queuePendingMirror(record.kind, record.id)
        recordGcalResult(false, error.message)
        setToast(`Saved locally, but Google Calendar sync failed: ${error.message}`)
      })
  }
  const saveItem = (kind, item, id, options = {}) => {
    const existing = id ? data[kind].find(row => row.id === id) : null
    const details = { ...(item.details || {}) }
    let progress = item.progress
    if (['goals', 'projects', 'courses'].includes(kind)) {
      progress = derivedProgress({ ...item, details })
      if (!existing || derivedProgress(existing) !== progress) {
        details.progressHistory = appendProgressHistory(existing || { details }, progress, todayKey())
      }
    }
    const prepared = { ...item, details, ...(progress === undefined ? {} : { progress }) }
    const record = existing
      ? { ...existing, ...prepared, kind, updatedAt: Date.now() }
      : { ...prepared, kind, id: makeId(), createdAt: Date.now(), updatedAt: Date.now() }
    setData(prev => ({
      ...prev,
      [kind]: id
        ? prev[kind].map(row => (row.id === id ? record : row))
        : [record, ...prev[kind]],
    }))
    setToast(options.toastMessage || (id ? 'Changes saved' : 'Added to your space'))
    mirrorToGoogle(record)
    return record
  }
  const snapshot = () => JSON.parse(JSON.stringify(latestDataRef.current || data))
  const undoToast = (message, before, records = []) => setToast({
    message,
    onUndo: () => {
      setData(before)
      records.forEach(record => mirrorToGoogle(record))
      setToast('Undone')
    },
  })
  const updateRecord = (kind, id, updater) => {
    const existing = data[kind]?.find(row => row.id === id)
    if (!existing) return null
    const record = updater(existing)
    setData(prev => ({
      ...prev,
      [kind]: prev[kind].map(row => (row.id === id ? record : row)),
    }))
    return record
  }
  const archiveItem = (kind, id) => {
    const before = snapshot()
    const existing = data[kind]?.find(row => row.id === id)
    const record = updateRecord(kind, id, row => ({
      ...row, kind, updatedAt: Date.now(),
      details: { ...(row.details || {}), archivedAt: Date.now() },
    }))
    if (!record) return
    deleteRecordFromGoogle(existing).catch(() => {})
    undoToast('Archived', before, existing ? [{ ...existing, kind }] : [])
  }
  const restoreItem = (kind, id) => {
    const before = snapshot()
    const record = updateRecord(kind, id, row => {
      const details = { ...(row.details || {}) }
      delete details.archivedAt
      delete details.trashedAt
      return { ...row, kind, updatedAt: Date.now(), details }
    })
    if (!record) return
    mirrorToGoogle(record)
    undoToast('Restored', before)
  }
  const removeItem = (kind, id) => {
    const before = snapshot()
    const existing = data[kind]?.find(row => row.id === id)
    if (!existing) return
    if (isTrashed(existing)) {
      setData(prev => ({ ...prev, [kind]: prev[kind].filter(row => row.id !== id) }))
      deleteRecordFromGoogle(existing).catch(() => {})
      undoToast('Permanently deleted', before, [{ ...existing, kind, details: { ...(existing.details || {}), trashedAt: undefined } }])
      return
    }
    const record = updateRecord(kind, id, row => ({
      ...row, kind, updatedAt: Date.now(),
      details: { ...(row.details || {}), trashedAt: Date.now() },
    }))
    deleteRecordFromGoogle(existing).catch(() => {})
    undoToast('Moved to trash', before, [{ ...existing, kind }])
    return record
  }
  const rescheduleItem = (item, kind, date) => {
    const record = { ...item, kind, date, updatedAt: Date.now() }
    setData(prev => ({
      ...prev,
      [kind]: prev[kind].map(row => (row.id === item.id ? record : row)),
    }))
    setToast(`Moved to ${formatDate(date)}`)
    mirrorToGoogle(record)
  }
  const toggleTask = id => {
    const existing = data.tasks.find(t => t.id === id)
    if (!existing) return
    const before = snapshot()
    const recurring = completeRecurringTask(existing, todayKey())
    if (recurring) {
      setData(prev => ({
        ...prev,
        tasks: prev.tasks.map(t => (t.id === id ? recurring : t)),
      }))
      mirrorToGoogle(recurring)
      undoToast(`Done — next occurrence ${formatDate(recurring.date)}`, before, [{ ...existing, kind: 'tasks' }])
      return
    }
    const record = { ...existing, kind: 'tasks', done: !existing.done, updatedAt: Date.now() }
    setData(prev => ({
      ...prev,
      tasks: prev.tasks.map(t => (t.id === id ? record : t)),
    }))
    mirrorToGoogle(record)
    undoToast(record.done ? 'Task completed' : 'Task reopened', before, [{ ...existing, kind: 'tasks' }])
  }
  const toggleTop3 = id => {
    const existing = data.tasks.find(t => t.id === id)
    if (!existing || !isActive(existing)) return
    const today = todayKey()
    const isTop = existing.details?.top3Date === today
    if (!isTop) {
      const count = data.tasks.filter(t => isActive(t) && !t.done && t.details?.top3Date === today).length
      if (count >= 3) {
        setToast('Top 3 is full — remove one priority first')
        return
      }
    }
    const before = snapshot()
    const details = { ...(existing.details || {}) }
    if (isTop) delete details.top3Date
    else details.top3Date = today
    const record = {
      ...existing, kind: 'tasks', updatedAt: Date.now(), details,
      date: isTop ? existing.date : today,
    }
    setData(prev => ({ ...prev, tasks: prev.tasks.map(t => (t.id === id ? record : t)) }))
    mirrorToGoogle(record)
    undoToast(isTop ? 'Removed from Top 3' : 'Added to Top 3', before, [{ ...existing, kind: 'tasks' }])
  }
  const rolloverOverdue = () => {
    const today = todayKey()
    const overdue = data.tasks.filter(t => isActive(t) && !t.done && t.date && t.date < today)
    if (!overdue.length) {
      setToast('No overdue tasks to roll over')
      return
    }
    const before = snapshot()
    const moved = overdue.map(task => {
      const details = { ...(task.details || {}) }
      if (Number(details.notificationAt) && Number(details.notificationAt) <= Date.now()) {
        const notify = new Date()
        notify.setHours(9, 0, 0, 0)
        if (notify.getTime() <= Date.now()) delete details.notificationAt
        else details.notificationAt = notify.getTime()
      }
      return { ...task, kind: 'tasks', date: today, updatedAt: Date.now(), details }
    })
    const movedById = new Map(moved.map(task => [task.id, task]))
    setData(prev => ({
      ...prev,
      tasks: prev.tasks.map(task => movedById.get(task.id) || task),
    }))
    moved.forEach(mirrorToGoogle)
    undoToast(`${moved.length} overdue task${moved.length === 1 ? '' : 's'} moved to today`, before, overdue.map(task => ({ ...task, kind: 'tasks' })))
  }
  const toggleHabit = (id, date = todayKey()) => {
    const existing = data.habits.find(row => row.id === id)
    if (!existing) return
    const before = snapshot()
    const record = toggleHabitCheckIn(existing, date)
    setData(prev => ({ ...prev, habits: prev.habits.map(row => (row.id === id ? record : row)) }))
    const done = record.details.checkIns.includes(date)
    undoToast(done ? 'Habit checked in' : 'Habit check-in removed', before)
  }
  const togglePin = (kind, id) => {
    const existing = data[kind]?.find(row => row.id === id)
    if (!existing) return
    const before = snapshot()
    const record = updateRecord(kind, id, row => ({
      ...row, kind, updatedAt: Date.now(),
      details: { ...(row.details || {}), pinned: !row.details?.pinned },
    }))
    if (record) undoToast(record.details.pinned ? 'Pinned' : 'Unpinned', before)
  }
  const logStudy = (id, minutes) => {
    const existing = data.courses.find(row => row.id === id)
    const amount = Number(minutes || 0)
    if (!existing || !amount) return
    const before = snapshot()
    const record = updateRecord('courses', id, row => ({
      ...row, kind: 'courses', updatedAt: Date.now(),
      details: {
        ...(row.details || {}),
        studySessions: [...(row.details?.studySessions || []), { date: todayKey(), minutes: amount }],
      },
    }))
    if (record) undoToast(`Logged ${amount} study minutes`, before)
  }
  const importFinance = rows => {
    const valid = rows.filter(row => ['income', 'debts', 'expenses', 'budgets', 'savings'].includes(row.kind))
    if (!valid.length) {
      setToast('No finance rows found in that CSV')
      return 0
    }
    const before = snapshot()
    const grouped = {}
    for (const row of valid) {
      const { kind, ...item } = row
      const record = {
        ...item, kind, id: makeId(), createdAt: Date.now(), updatedAt: Date.now(),
        status: item.status || (kind === 'income' ? 'expected' : kind === 'debts' ? 'unpaid' : ''),
        details: {},
      }
      grouped[kind] = [record, ...(grouped[kind] || [])]
    }
    setData(prev => ({
      ...prev,
      ...Object.fromEntries(Object.entries(grouped).map(([kind, records]) => [kind, [...records, ...prev[kind]]])),
    }))
    undoToast(`Imported ${valid.length} finance record${valid.length === 1 ? '' : 's'}`, before)
    return valid.length
  }
  const quickCapture = text => {
    const parsed = parseQuickCapture(text)
    if (!parsed.title) {
      setToast('Write a task first')
      return null
    }
    if (parsed.details.top3Date) {
      const count = data.tasks.filter(t => isActive(t) && !t.done && t.details?.top3Date === parsed.details.top3Date).length
      if (count >= 3) delete parsed.details.top3Date
    }
    return saveItem('tasks', parsed, null, { toastMessage: `Added “${parsed.title}”` })
  }
  /** Persist a Google event id from Settings "Sync all" without a toast. */
  const setGoogleEventId = (kind, id, googleEventId) =>
    setData(prev => ({
      ...prev,
      [kind]: prev[kind].map(row => row.id === id
        ? { ...row, details: { ...(row.details || {}), googleEventId: googleEventId || undefined } }
        : row),
    }))

  return {
    data, ready, sync, online, user, authReady, pendingCount, toast, setToast,
    signIn, signOut, mergeLocalToServer,
    saveItem, removeItem, archiveItem, restoreItem, rescheduleItem, toggleTask,
    toggleTop3, rolloverOverdue, quickCapture, toggleHabit, togglePin, logStudy, importFinance, setGoogleEventId,
  }
}

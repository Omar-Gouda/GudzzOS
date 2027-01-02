import { useCallback, useEffect, useRef, useState } from 'react'
import {
  clearQueuedOperations, getQueuedOperations, queueDiff, queueLocalImport,
  readData, writeData,
} from '../lib/db.js'
import { emptyWorkspace, formatDate, initialData, makeId, todayKey } from '../lib/workspace.js'
import { completeRecurringTask, isActive, isTrashed, parseQuickCapture } from '../lib/planning.js'
import { appendProgressHistory, derivedProgress, toggleHabitCheckIn } from '../lib/growth.js'
import { clearPendingMirror, deleteRecordFromGoogle, getGcalConfig, mirrorDiff, mirrorableRecords, pendingMirrors, queuePendingMirror, recordGcalResult, syncRecordToGoogle, trySilentReconnect } from '../lib/googleCalendar.js'
import { applyBankEnrichments, assignBankRecordCard, assignBankRecordsCard, bankTransactionToFinanceRecord, matchCardByLastFour, moveSuspectBankRecordsToReview, partitionBankTransactions, readBankCardMappings, readBankReviewQueue, writeBankCardMapping, writeBankReviewQueue } from '../lib/bankMessages.js'
import { listVaultCards } from '../lib/cardVault.js'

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

  // Google Calendar automatic sync -----------------------------------------
  // One capture point: every mutation changes `data`, so diffing `data`
  // (mirrorDiff) catches create/edit/delete/complete/archive/trash/restore/
  // reschedule/recurring-advance/quick-capture/rollover/import/server-sync
  // with no per-handler mirror call to forget. Finance never mirrors.
  const mirrorSnapshotRef = useRef(null)
  const mirrorChainRef = useRef(Promise.resolve())
  const runMirrorWork = (upserts, deletes, { quiet = false } = {}) => {
    if (!getGcalConfig().enabled || (!upserts.length && !deletes.length)) return Promise.resolve()
    mirrorChainRef.current = mirrorChainRef.current.catch(() => {}).then(async () => {
      for (const record of upserts) {
        try {
          const googleEventId = await syncRecordToGoogle(record)
          if (googleEventId === undefined) continue
          clearPendingMirror(record.kind, record.id)
          recordGcalResult(true, `Mirrored “${record.title}” to Google Calendar`)
          if (googleEventId !== record.details?.googleEventId) {
            setData(prev => ({
              ...prev,
              [record.kind]: prev[record.kind].map(row => row.id === record.id
                ? { ...row, details: { ...(row.details || {}), googleEventId: googleEventId || undefined } }
                : row),
            }))
          }
        } catch (error) {
          queuePendingMirror(record.kind, record.id, record.details?.googleEventId)
          recordGcalResult(false, error.message)
          if (!quiet) setToast(`Saved locally, but Google Calendar sync failed: ${error.message}`)
        }
      }
      for (const entry of deletes) {
        try {
          await deleteRecordFromGoogle({ kind: entry.kind, id: entry.id, details: { googleEventId: entry.googleEventId } })
          clearPendingMirror(entry.kind, entry.id)
          recordGcalResult(true, `Removed “${entry.title || 'item'}” from Google Calendar`)
        } catch (error) {
          queuePendingMirror(entry.kind, entry.id, entry.googleEventId)
          recordGcalResult(false, error.message)
          if (!quiet) setToast(`Saved locally, but Google Calendar sync failed: ${error.message}`)
        }
      }
    })
    return mirrorChainRef.current
  }
  const syncAllToGoogle = () => {
    const current = latestDataRef.current || data
    const deletes = ['tasks', 'events', 'reminders'].flatMap(kind =>
      (current[kind] || [])
        .filter(row => row.details?.googleEventId && (row.details.archivedAt || row.details.trashedAt || (!row.date && !row.details.notificationAt)))
        .map(row => ({ kind, id: row.id, googleEventId: row.details.googleEventId, title: row.title })))
    return runMirrorWork(mirrorableRecords(current), deletes, { quiet: true })
  }
  const retryPendingMirrors = () => {
    const pending = pendingMirrors()
    if (!pending.length || !getGcalConfig().enabled) return Promise.resolve()
    const current = latestDataRef.current || data
    const upserts = []
    const deletes = []
    for (const entry of pending) {
      const row = (current[entry.kind] || []).find(item => item.id === entry.id)
      const googleEventId = row?.details?.googleEventId || entry.googleEventId
      if (row && (row.date || row.details?.notificationAt) && !row.details?.archivedAt && !row.details?.trashedAt) {
        upserts.push({ ...row, kind: entry.kind })
      } else if (googleEventId) {
        deletes.push({ kind: entry.kind, id: entry.id, googleEventId, title: row?.title })
      } else clearPendingMirror(entry.kind, entry.id)
    }
    return runMirrorWork(upserts, deletes, { quiet: true })
  }

  // Diff every data change once local data is loaded; the first run mirrors
  // everything already existing (app load / backup restore reload).
  useEffect(() => {
    if (!ready) return
    const { upserts, deletes } = mirrorDiff(mirrorSnapshotRef.current, data)
    mirrorSnapshotRef.current = data
    if (upserts.length || deletes.length) {
      runMirrorWork(upserts, deletes, { quiet: upserts.length + deletes.length > 1 })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, ready])

  // Automatic triggers: just connected, back online, window focus/visible,
  // and a periodic retry while anything is waiting. No manual sync button.
  useEffect(() => {
    if (!ready) return undefined
    const onConnected = () => { syncAllToGoogle() }
    const onWake = () => { if (document.visibilityState === 'visible') retryPendingMirrors() }
    addEventListener('gudzzos-gcal-connected', onConnected)
    addEventListener('online', onWake)
    addEventListener('focus', onWake)
    document.addEventListener('visibilitychange', onWake)
    const timer = setInterval(() => { if (pendingMirrors().length) retryPendingMirrors() }, 60_000)
    retryPendingMirrors()
    return () => {
      removeEventListener('gudzzos-gcal-connected', onConnected)
      removeEventListener('online', onWake)
      removeEventListener('focus', onWake)
      document.removeEventListener('visibilitychange', onWake)
      clearInterval(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  // Record CRUD -------------------------------------------------------------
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
    return record
  }
  const snapshot = () => JSON.parse(JSON.stringify(latestDataRef.current || data))
  // Undo restores the snapshot; the data diff re-mirrors whatever changed.
  const undoToast = (message, before) => setToast({
    message,
    onUndo: () => { setData(before); setToast('Undone') },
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
    undoToast('Restored', before)
  }
  const removeItem = (kind, id) => {
    const before = snapshot()
    const existing = data[kind]?.find(row => row.id === id)
    if (!existing) return
    if (isTrashed(existing)) {
      setData(prev => ({ ...prev, [kind]: prev[kind].filter(row => row.id !== id) }))
      undoToast('Permanently deleted', before, [{ ...existing, kind, details: { ...(existing.details || {}), trashedAt: undefined } }])
      return
    }
    const record = updateRecord(kind, id, row => ({
      ...row, kind, updatedAt: Date.now(),
      details: { ...(row.details || {}), trashedAt: Date.now() },
    }))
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
      undoToast(`Done — next occurrence ${formatDate(recurring.date)}`, before, [{ ...existing, kind: 'tasks' }])
      return
    }
    const record = { ...existing, kind: 'tasks', done: !existing.done, updatedAt: Date.now() }
    setData(prev => ({
      ...prev,
      tasks: prev.tasks.map(t => (t.id === id ? record : t)),
    }))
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
  const importBankTransactions = (transactions, { force = false, silent = false } = {}) => {
    const base = latestDataRef.current?.income ? latestDataRef.current : data
    const result = partitionBankTransactions(base, transactions, readBankReviewQueue(), {
      force, cardMappings: readBankCardMappings(),
    })
    const queue = writeBankReviewQueue({
      ...result.queue,
      lastImportAt: Date.now(),
      lastImportCount: result.accepted.length + result.queued.length,
    })
    if (result.accepted.length || result.enrichments?.length) {
      const cards = listVaultCards()
      const grouped = { income: [], expenses: [] }
      const now = Date.now()
      for (const transaction of result.accepted) {
        const card = matchCardByLastFour(transaction.lastFour, cards)
        const item = bankTransactionToFinanceRecord(transaction, {
          cardLabel: transaction.cardLabel || card?.label || card?.title || '',
        })
        grouped[item.kind].push({
          ...item, id: makeId(), createdAt: now, updatedAt: now,
        })
      }
      // Enrichment merge first: re-synced transactions fill in merchant /
      // card / reference on records imported before the parser caught them.
      const enrichedBase = applyBankEnrichments(base, result.enrichments || [])
      const next = {
        ...enrichedBase,
        income: [...grouped.income, ...(enrichedBase.income || [])],
        expenses: [...grouped.expenses, ...(enrichedBase.expenses || [])],
      }
      latestDataRef.current = next
      setData(next)
    }
    const parts = []
    if (result.accepted.length) parts.push(`${result.accepted.length} bank transaction${result.accepted.length === 1 ? '' : 's'} imported`)
    if (result.enrichments?.length) parts.push(`${result.enrichments.length} updated with merchant/card details`)
    if (result.queued.length) parts.push(`${result.queued.length} waiting for review`)
    if (!silent && result.duplicates) parts.push(`${result.duplicates} duplicate${result.duplicates === 1 ? '' : 's'} skipped`)
    // Auto-sync polling is silent unless something actually landed.
    if (parts.length) setToast(parts.join(' · '))
    else if (!silent) setToast('No new bank transactions found')
    return { ...result, queue }
  }
  /** Omar picks the card for an Unidentified bank record; the choice is
   * remembered per sender+merchant so future matches assign themselves. */
  const assignBankCard = (recordId, card) => {
    const base = latestDataRef.current?.income ? latestDataRef.current : data
    const assigned = assignBankRecordCard(base, recordId, card)
    if (!assigned) return false
    writeBankCardMapping(assigned.record.details.sender, assigned.record.details.merchant, card)
    latestDataRef.current = assigned.data
    setData(assigned.data)
    setToast(`Assigned to ${card.cardLabel || card.label || `card ending ${card.lastFour}`}`)
    return true
  }
  /** Bulk version: one selector assigns a whole merchant group at once. */
  const assignBankCardGroup = (recordIds, card) => {
    const base = latestDataRef.current?.income ? latestDataRef.current : data
    const assigned = assignBankRecordsCard(base, recordIds, card)
    if (!assigned) return false
    for (const record of assigned.records) {
      writeBankCardMapping(record.details.sender, record.details.merchant, card)
    }
    latestDataRef.current = assigned.data
    setData(assigned.data)
    setToast(`${assigned.records.length} transaction${assigned.records.length === 1 ? '' : 's'} assigned to ${card.cardLabel || card.label || `card ending ${card.lastFour}`}`)
    return true
  }
  /** One-tap cleanup: suspect imports move to review, totals exclude them. */
  const cleanupSuspectBankImports = () => {
    const base = latestDataRef.current?.income ? latestDataRef.current : data
    const result = moveSuspectBankRecordsToReview(base, readBankReviewQueue())
    if (!result.moved) return 0
    writeBankReviewQueue(result.queue)
    latestDataRef.current = result.data
    setData(result.data)
    setToast(`${result.moved} suspect import${result.moved === 1 ? '' : 's'} moved to review`)
    return result.moved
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
  /** Persist a Google event id without a toast (legacy Settings path). */
  const setGoogleEventId = (kind, id, googleEventId) =>
    setData(prev => ({
      ...prev,
      [kind]: prev[kind].map(row => row.id === id
        ? { ...row, details: { ...(row.details || {}), googleEventId: googleEventId || undefined } }
        : row),
    }))

  // Note folders live on each note (category + details.folder); renaming or
  // deleting a folder rewrites its notes, deleting keeps them unfiled.
  const renameNoteFolder = (from, to) => {
    const clean = String(to || '').trim()
    if (!clean || clean === from) return
    setData(prev => ({ ...prev, notes: prev.notes.map(row =>
      String(row.details?.folder || row.category || '').trim().toLowerCase() === String(from).toLowerCase()
        ? { ...row, category: clean, updatedAt: Date.now(), details: { ...(row.details || {}), folder: clean } }
        : row) }))
    setToast(`Folder renamed to ${clean}`)
  }
  const deleteNoteFolder = name => {
    setData(prev => ({ ...prev, notes: prev.notes.map(row => {
      if (String(row.details?.folder || row.category || '').trim().toLowerCase() !== String(name).toLowerCase()) return row
      const details = { ...(row.details || {}) }
      delete details.folder
      return { ...row, category: '', updatedAt: Date.now(), details }
    }) }))
    setToast(`Folder deleted — its notes are now unfiled`)
  }

  return {
    data, ready, sync, online, user, authReady, pendingCount, toast, setToast,
    signIn, signOut, mergeLocalToServer,
    saveItem, removeItem, archiveItem, restoreItem, rescheduleItem, toggleTask, renameNoteFolder, deleteNoteFolder,
    toggleTop3, rolloverOverdue, quickCapture, toggleHabit, togglePin, logStudy, importFinance, importBankTransactions, assignBankCard, assignBankCardGroup, cleanupSuspectBankImports, setGoogleEventId,
  }
}

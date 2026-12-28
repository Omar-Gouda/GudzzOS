// Google Calendar mirror sync (browser-only, no backend required).
//
// Dated tasks/events/reminders are mirrored to the user's Google Calendar
// with a popup reminder, so Google pushes the deadline alert even when
// GudzzOS's own Web Push cannot (laptop asleep / frontend-only hosting).
// Auth uses Google Identity Services token flow with the calendar.events
// scope; the access token lives in localStorage (~1h expiry, silently
// refreshed on load when Google allows), never on any server. The OAuth Client ID is a public identifier
// the user creates in Google Cloud Console and pastes in Settings.

export const GCAL_KINDS = ['tasks', 'events', 'reminders']
const CONFIG_KEY = 'gudzzos-gcal-config'
const TOKEN_KEY = 'gudzzos-gcal-token'
const SCOPE = 'https://www.googleapis.com/auth/calendar.events'

export function getGcalConfig() {
  try {
    return { clientId: '', enabled: false, calendarId: 'primary', ...JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}') }
  } catch {
    return { clientId: '', enabled: false, calendarId: 'primary' }
  }
}

export function setGcalConfig(patch) {
  const next = { ...getGcalConfig(), ...patch }
  localStorage.setItem(CONFIG_KEY, JSON.stringify(next))
  return next
}

function cachedToken() {
  try {
    const token = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null')
    if (token?.accessToken && token.expiresAt > Date.now() + 30_000) return token.accessToken
  } catch { /* fall through */ }
  return null
}

const RESULT_KEY = 'gudzzos-gcal-last-result'
export function recordGcalResult(ok, message) {
  try { localStorage.setItem(RESULT_KEY, JSON.stringify({ ok, message, at: Date.now() })) } catch { /* ignore */ }
}
export function lastGcalResult() {
  try { return JSON.parse(localStorage.getItem(RESULT_KEY) || 'null') } catch { return null }
}

export function gcalConnected() {
  return Boolean(getGcalConfig().enabled && cachedToken())
}

let gisPromise = null
function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  gisPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = resolve
    script.onerror = () => { gisPromise = null; reject(new Error('Could not load Google sign-in')) }
    document.head.appendChild(script)
  })
  return gisPromise
}

let tokenPromise = null
/** Request an access token. interactive=true shows the Google consent popup. */
export async function requestGcalToken({ interactive = false, force = false, timeoutMs } = {}) {
  const { clientId } = getGcalConfig()
  if (!clientId) throw new Error('Add your Google OAuth Client ID first')
  const existing = force ? null : cachedToken()
  if (existing) return existing
  if (tokenPromise && !interactive) return tokenPromise
  const request = (async () => {
    await loadGis()
    return new Promise((resolve, reject) => {
      // A blocked popup may never invoke either callback; without a timeout
      // the mirror hangs forever and fails silently.
      const timer = setTimeout(
        () => reject(new Error('Google sign-in timed out — tap Connect in Settings to reconnect')),
        timeoutMs ?? (interactive ? 120_000 : 15_000),
      )
      const settle = fn => value => { clearTimeout(timer); fn(value) }
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: SCOPE,
        callback: response => {
          if (response.error) return settle(reject)(new Error(
            response.error === 'interaction_required' || response.error === 'access_denied'
              ? 'Google Calendar needs reconnecting — tap Connect in Settings'
              : response.error))
          localStorage.setItem(TOKEN_KEY, JSON.stringify({
            accessToken: response.access_token,
            expiresAt: Date.now() + (Number(response.expires_in || 3600) * 1000),
          }))
          settle(resolve)(response.access_token)
        },
        error_callback: error => settle(reject)(new Error(
          error?.type === 'popup_failed_to_open' || error?.type === 'popup_closed'
            ? 'Google sign-in popup was blocked or closed — tap Connect in Settings to reconnect'
            : error?.type || 'Google sign-in was cancelled')),
      })
      client.requestAccessToken({ prompt: interactive ? 'consent' : '' })
    })
  })()
  if (!interactive) {
    tokenPromise = request
    request.catch(() => {}).finally(() => { if (tokenPromise === request) tokenPromise = null })
  }
  return request
}

export function disconnectGcal() {
  const token = cachedToken()
  localStorage.removeItem(TOKEN_KEY)
  setGcalConfig({ enabled: false })
  if (token && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(token, () => {})
}

/**
 * Pure event-body builder (unit-tested). Timed when the record has a time,
 * all-day otherwise. The popup reminder fires at details.notificationAt
 * when set, else at the start (timed) / 09:00 on the day (all-day).
 */
export function buildCalendarEvent(record) {
  const rawTime = record.details?.time || record.time || ''
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(rawTime) ? rawTime : ''
  const notifyAt = Number(record.details?.notificationAt)
  const hasNotify = Number.isFinite(notifyAt) && notifyAt > 0
  const duration = Math.min(1440, Math.max(5, Number(record.details?.durationMinutes || record.details?.estimateMinutes || 60) || 60))
  let start, end, startMs
  if (time || hasNotify) {
    const clock = time || '09:00'
    startMs = new Date(`${record.date}T${clock}:00`).getTime()
    // Popup must fire at notify time: Google only allows minutes >= 0 before
    // start, so a notify time after the start moves the event to the notify time.
    if (hasNotify && notifyAt > startMs) startMs = notifyAt
    start = { dateTime: new Date(startMs).toISOString() }
    end = { dateTime: new Date(startMs + duration * 60_000).toISOString() }
  } else {
    startMs = new Date(`${record.date}T09:00:00`).getTime()
    const nextDay = new Date(`${record.date}T00:00:00`)
    nextDay.setDate(nextDay.getDate() + 1)
    const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    start = { date: record.date }
    end = { date: key(nextDay) }
  }
  const minutes = hasNotify
    ? Math.min(40320, Math.max(0, Math.round((startMs - notifyAt) / 60_000)))
    : 0
  const label = { tasks: 'Task', events: 'Event', reminders: 'Reminder' }[record.kind] || 'Item'
  const frequency = { daily: 'DAILY', weekly: 'WEEKLY', monthly: 'MONTHLY', yearly: 'YEARLY' }[record.recurrence]
  return {
    summary: `${record.done ? '✓ ' : ''}${record.title || 'Untitled'}`,
    description: [record.description, `— ${label} from GudzzOS`].filter(Boolean).join('\n\n'),
    start,
    end,
    // Recurring tasks advance locally when completed, so only events and
    // reminders use a Google recurrence series.
    ...(frequency && record.kind !== 'tasks' ? { recurrence: [`RRULE:FREQ=${frequency}`] } : {}),
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes }] },
    extendedProperties: { private: { gudzzosId: record.id, gudzzosKind: record.kind } },
  }
}

async function calendarFetch(path, { method = 'GET', body } = {}, retried = false) {
  const token = await requestGcalToken()
  const response = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (response.status === 401 && !retried) {
    // Token expired/revoked mid-flight: drop it, silently get a fresh one
    // and retry once instead of failing the mirror outright.
    localStorage.removeItem(TOKEN_KEY)
    await requestGcalToken({ force: true })
    return calendarFetch(path, { method, body }, true)
  }
  if (response.status === 401) localStorage.removeItem(TOKEN_KEY)
  if (!response.ok && response.status !== 404 && response.status !== 410) {
    let detail = ''
    try { detail = (await response.clone().json())?.error?.message || '' } catch { /* non-JSON */ }
    throw new Error(`Google Calendar ${method} failed (${response.status})${detail ? `: ${detail}` : ''}`)
  }
  return response
}

/**
 * Mirror one record. Returns the Google event id to persist on the record,
 * or null when sync is off / the record has no date / it was removed.
 * Never throws for the fire-and-forget save path: callers decide.
 */
export async function syncRecordToGoogle(record) {
  const config = getGcalConfig()
  if (!config.enabled || !GCAL_KINDS.includes(record.kind)) return undefined
  const calendar = encodeURIComponent(config.calendarId || 'primary')
  const existingId = record.details?.googleEventId
  if (!record.date && Number(record.details?.notificationAt)) {
    const d = new Date(Number(record.details.notificationAt))
    record = { ...record, date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  }
  if (!record.date || record.details?.archivedAt || record.details?.trashedAt) {
    if (existingId) await calendarFetch(`/calendars/${calendar}/events/${encodeURIComponent(existingId)}`, { method: 'DELETE' })
    return null
  }
  const body = buildCalendarEvent(record)
  if (existingId) {
    // PUT (events.update, full replace), never PATCH: PATCH merges fields,
    // so an all-day event gaining a notify time would keep start.date AND
    // gain start.dateTime, which Google rejects (400 Invalid start time).
    // Full replace also clears stale recurrence when it is removed.
    const response = await calendarFetch(`/calendars/${calendar}/events/${encodeURIComponent(existingId)}`, { method: 'PUT', body })
    if (response.ok) return existingId
    // 404/410: event was deleted in Google; recreate below.
  }
  const response = await calendarFetch(`/calendars/${calendar}/events`, { method: 'POST', body })
  const created = await response.json()
  return created.id
}

export async function deleteRecordFromGoogle(record) {
  const config = getGcalConfig()
  const existingId = record?.details?.googleEventId
  if (!config.enabled || !existingId) return
  const calendar = encodeURIComponent(config.calendarId || 'primary')
  await calendarFetch(`/calendars/${calendar}/events/${encodeURIComponent(existingId)}`, { method: 'DELETE' })
}



let silentAttemptedAt = 0
/**
 * Best-effort silent reconnect on app load: if sync is enabled but the
 * token expired, ask Google for a fresh one without a consent popup.
 * Succeeds when the browser still has a Google session and consent was
 * already granted; otherwise the user reconnects from Settings.
 */
export async function trySilentReconnect() {
  if (!getGcalConfig().enabled || cachedToken()) return gcalConnected()
  if (Date.now() - silentAttemptedAt < 60_000) return false
  silentAttemptedAt = Date.now()
  try {
    await requestGcalToken()
    recordGcalResult(true, 'Reconnected to Google Calendar automatically')
    return true
  } catch (error) {
    recordGcalResult(false, `Reconnect needed: ${error.message}`)
    return false
  }
}

// Failed mirrors are queued (record ids only) and retried after reconnect,
// so a task saved while the token was expired is not lost forever.
const PENDING_KEY = 'gudzzos-gcal-pending'
export function queuePendingMirror(kind, id, googleEventId) {
  try {
    const pending = pendingMirrors().filter(entry => !(entry.kind === kind && entry.id === id))
    localStorage.setItem(PENDING_KEY, JSON.stringify([
      ...pending, { kind, id, ...(googleEventId ? { googleEventId } : {}) },
    ]))
  } catch { /* ignore */ }
}
export function pendingMirrors() {
  try { return JSON.parse(localStorage.getItem(PENDING_KEY) || '[]') } catch { return [] }
}
export function clearPendingMirror(kind, id) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(
      pendingMirrors().filter(entry => !(entry.kind === kind && entry.id === id))))
  } catch { /* ignore */ }
}

/** A record mirrors when it is a dated (or notify-timed) task/event/reminder
 *  that is not archived/trashed. Finance and everything else never mirror. */
export function isMirrorable(record) {
  return Boolean(record && GCAL_KINDS.includes(record.kind)
    && (record.date || Number(record.details?.notificationAt))
    && !record.details?.archivedAt && !record.details?.trashedAt)
}

export function mirrorableRecords(data) {
  return GCAL_KINDS.flatMap(kind => (data?.[kind] || []).map(row => ({ ...row, kind })))
    .filter(isMirrorable)
}

function mirrorFingerprint(record) {
  const details = { ...(record.details || {}) }
  delete details.googleEventId
  return JSON.stringify({ ...record, details })
}

/**
 * Diff two workspace snapshots into the Google Calendar work they imply.
 * This is the single capture point for automatic sync: every mutation path
 * (create/edit/delete/complete/archive/trash/restore/reschedule/quick
 * capture/rollover/import/server sync) changes `data`, so diffing `data`
 * cannot be bypassed the way per-handler mirror calls could.
 * Returns { upserts, deletes } — deletes carry the Google event id to remove.
 * A change that only writes back googleEventId produces no work.
 */
export function mirrorDiff(previous, next) {
  const upserts = []
  const deletes = []
  for (const kind of GCAL_KINDS) {
    const before = new Map((previous?.[kind] || []).map(row => [row.id, row]))
    const after = new Map((next?.[kind] || []).map(row => [row.id, row]))
    for (const [id, row] of after) {
      const record = { ...row, kind }
      const old = before.get(id)
      if (isMirrorable(record)) {
        if (!old || mirrorFingerprint({ ...old, kind }) !== mirrorFingerprint(record)) upserts.push(record)
      } else if (record.details?.googleEventId
        && (!old || mirrorFingerprint({ ...old, kind }) !== mirrorFingerprint(record))) {
        deletes.push({ kind, id, googleEventId: record.details.googleEventId, title: record.title })
      }
    }
    for (const [id, row] of before) {
      if (!after.has(id) && row.details?.googleEventId) {
        deletes.push({ kind, id, googleEventId: row.details.googleEventId, title: row.title })
      }
    }
  }
  return { upserts, deletes }
}

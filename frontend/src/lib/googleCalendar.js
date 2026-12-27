// Google Calendar mirror sync (browser-only, no backend required).
//
// Dated tasks/events/reminders are mirrored to the user's Google Calendar
// with a popup reminder, so Google pushes the deadline alert even when
// GudzzOS's own Web Push cannot (laptop asleep / frontend-only hosting).
// Auth uses Google Identity Services token flow with the calendar.events
// scope; the access token lives in sessionStorage only (~1h), never in
// IndexedDB or on any server. The OAuth Client ID is a public identifier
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
    const token = JSON.parse(sessionStorage.getItem(TOKEN_KEY) || 'null')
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
    script.onerror = () => reject(new Error('Could not load Google sign-in'))
    document.head.appendChild(script)
  })
  return gisPromise
}

/** Request an access token. interactive=true shows the Google consent popup. */
export async function requestGcalToken({ interactive = false } = {}) {
  const { clientId } = getGcalConfig()
  if (!clientId) throw new Error('Add your Google OAuth Client ID first')
  const existing = cachedToken()
  if (existing) return existing
  await loadGis()
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: response => {
        if (response.error) return reject(new Error(response.error))
        sessionStorage.setItem(TOKEN_KEY, JSON.stringify({
          accessToken: response.access_token,
          expiresAt: Date.now() + (Number(response.expires_in || 3600) * 1000),
        }))
        resolve(response.access_token)
      },
      error_callback: error => reject(new Error(error?.type || 'Google sign-in was cancelled')),
    })
    client.requestAccessToken({ prompt: interactive ? 'consent' : '' })
  })
}

export function disconnectGcal() {
  const token = cachedToken()
  sessionStorage.removeItem(TOKEN_KEY)
  setGcalConfig({ enabled: false })
  if (token && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(token, () => {})
}

/**
 * Pure event-body builder (unit-tested). Timed when the record has a time,
 * all-day otherwise. The popup reminder fires at details.notificationAt
 * when set, else at the start (timed) / 09:00 on the day (all-day).
 */
export function buildCalendarEvent(record) {
  const time = record.details?.time || record.time || ''
  const duration = Number(record.details?.durationMinutes || 60)
  let start, end, startMs
  if (time) {
    startMs = new Date(`${record.date}T${time}:00`).getTime()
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
  const notifyAt = Number(record.details?.notificationAt)
  const minutes = Number.isFinite(notifyAt)
    ? Math.min(40320, Math.max(0, Math.round((startMs - notifyAt) / 60_000)))
    : 0
  const label = { tasks: 'Task', events: 'Event', reminders: 'Reminder' }[record.kind] || 'Item'
  return {
    summary: `${record.done ? '✓ ' : ''}${record.title}`,
    description: [record.description, `— ${label} from GudzzOS`].filter(Boolean).join('\n\n'),
    start,
    end,
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes }] },
    extendedProperties: { private: { gudzzosId: record.id, gudzzosKind: record.kind } },
  }
}

async function calendarFetch(path, { method = 'GET', body } = {}) {
  const token = await requestGcalToken()
  const response = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (response.status === 401) sessionStorage.removeItem(TOKEN_KEY)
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
  if (!record.date) {
    if (existingId) await calendarFetch(`/calendars/${calendar}/events/${existingId}`, { method: 'DELETE' })
    return null
  }
  const body = buildCalendarEvent(record)
  if (existingId) {
    const response = await calendarFetch(`/calendars/${calendar}/events/${existingId}`, { method: 'PATCH', body })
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
  await calendarFetch(`/calendars/${calendar}/events/${existingId}`, { method: 'DELETE' })
}

/** Fetch one mirrored event back from Google (diagnostics / verify). */
export async function fetchGoogleEvent(eventId) {
  const config = getGcalConfig()
  const calendar = encodeURIComponent(config.calendarId || 'primary')
  const response = await calendarFetch(`/calendars/${calendar}/events/${eventId}`)
  if (!response.ok) return null
  return response.json()
}

/** List today's primary-calendar events via API (diagnostics). */
export async function listTodayGoogleEvents() {
  const config = getGcalConfig()
  const calendar = encodeURIComponent(config.calendarId || 'primary')
  const start = new Date(); start.setHours(0, 0, 0, 0)
  const end = new Date(start); end.setDate(end.getDate() + 2)
  const params = new URLSearchParams({
    timeMin: start.toISOString(), timeMax: end.toISOString(),
    singleEvents: 'true', orderBy: 'startTime', maxResults: '50',
  })
  const response = await calendarFetch(`/calendars/${calendar}/events?${params}`)
  const data = await response.json()
  return (data.items || []).map(item => `${item.summary} @ ${item.start?.dateTime || item.start?.date}`)
}

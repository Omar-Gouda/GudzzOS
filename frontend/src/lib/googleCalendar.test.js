import assert from 'node:assert/strict'
import test from 'node:test'
import { buildCalendarEvent } from './googleCalendar.js'

test('timed event mirrors start, duration and notify offset', () => {
  const notifyAt = new Date('2026-12-28T08:30:00').getTime()
  const event = buildCalendarEvent({
    id: 'r1', kind: 'events', title: 'Dentist', date: '2026-12-28',
    details: { time: '10:00', durationMinutes: 45, notificationAt: notifyAt },
  })
  assert.equal(event.summary, 'Dentist')
  assert.equal(new Date(event.end.dateTime) - new Date(event.start.dateTime), 45 * 60_000)
  assert.deepEqual(event.reminders.overrides, [{ method: 'popup', minutes: 90 }])
  assert.equal(event.extendedProperties.private.gudzzosId, 'r1')
})

test('all-day task without notify time reminds at 09:00 (0 minutes before)', () => {
  const event = buildCalendarEvent({ id: 'r2', kind: 'tasks', title: 'Pay rent', date: '2026-12-31', details: {} })
  assert.deepEqual(event.start, { date: '2026-12-31' })
  assert.deepEqual(event.end, { date: '2027-01-01' })
  assert.equal(event.reminders.overrides[0].minutes, 0)
  assert.match(event.description, /Task from GudzzOS/)
})

test('done records are marked and notify offset is clamped to Google limits', () => {
  const event = buildCalendarEvent({
    id: 'r3', kind: 'reminders', title: 'Call', date: '2026-12-28', done: true,
    details: { time: '09:00', notificationAt: new Date('2026-11-01T09:00:00').getTime() },
  })
  assert.equal(event.summary, '✓ Call')
  assert.equal(event.reminders.overrides[0].minutes, 40320)
})


test('recurring events mirror as a Google series; recurring tasks do not', () => {
  const event = buildCalendarEvent({ id: 'e1', kind: 'events', title: 'Standup', date: '2026-12-28', recurrence: 'weekly', details: { time: '09:00' } })
  assert.deepEqual(event.recurrence, ['RRULE:FREQ=WEEKLY'])
  const task = buildCalendarEvent({ id: 't1', kind: 'tasks', title: 'Review', date: '2026-12-28', recurrence: 'weekly', details: { time: '09:00', estimateMinutes: 30 } })
  assert.equal(task.recurrence, undefined)
  assert.equal(new Date(task.end.dateTime) - new Date(task.start.dateTime), 30 * 60_000)
})

// --- Regression tests: token expiry / blocked popup / exact popup (2026-12-28) ---
import {
  clearPendingMirror, pendingMirrors, queuePendingMirror,
  requestGcalToken, setGcalConfig, syncRecordToGoogle,
} from './googleCalendar.js'

function stubBrowser({ gis, fetchImpl }) {
  const store = new Map()
  globalThis.localStorage = {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  }
  globalThis.window = { google: gis ? { accounts: { oauth2: gis } } : undefined }
  globalThis.fetch = fetchImpl
  setGcalConfig({ clientId: 'test-client', enabled: true })
  return store
}
const gisGranting = token => ({
  initTokenClient: ({ callback }) => ({
    requestAccessToken: () => callback({ access_token: token, expires_in: 3600 }),
  }),
})

test('all-day task with notify time becomes timed so popup fires at notify, not midnight', () => {
  const notifyAt = new Date('2026-12-29T08:00:00').getTime()
  const event = buildCalendarEvent({
    id: 't9', kind: 'tasks', title: 'Grant calls', date: '2026-12-29',
    details: { notificationAt: notifyAt },
  })
  assert.ok(event.start.dateTime, 'timed start')
  const popupAt = new Date(event.start.dateTime).getTime() - event.reminders.overrides[0].minutes * 60_000
  assert.equal(popupAt, notifyAt)
})

test('401 from Google clears token, silently refreshes and retries once', async () => {
  const calls = []
  const store = stubBrowser({
    gis: gisGranting('fresh-token'),
    fetchImpl: async (url, options) => {
      calls.push(options.headers.Authorization)
      if (calls.length === 1) return { ok: false, status: 401, clone: () => ({ json: async () => ({}) }) }
      return { ok: true, status: 200, json: async () => ({ id: 'evt1' }) }
    },
  })
  store.set('gudzzos-gcal-token', JSON.stringify({ accessToken: 'stale', expiresAt: Date.now() + 600_000 }))
  const id = await syncRecordToGoogle({ id: 't1', kind: 'tasks', title: 'X', date: '2026-12-29', details: { time: '10:00' } })
  assert.equal(id, 'evt1')
  assert.deepEqual(calls, ['Bearer stale', 'Bearer fresh-token'])
})

test('blocked Google popup rejects with reconnect guidance instead of hanging', async () => {
  stubBrowser({
    gis: { initTokenClient: () => ({ requestAccessToken: () => {} }) }, // never calls back
    fetchImpl: async () => { throw new Error('unused') },
  })
  await assert.rejects(requestGcalToken({ timeoutMs: 30 }), /timed out.*Connect in Settings/)
})

test('failed mirrors queue once and clear after success', () => {
  stubBrowser({ gis: gisGranting('t'), fetchImpl: async () => ({ ok: true, status: 200 }) })
  queuePendingMirror('tasks', 'a'); queuePendingMirror('tasks', 'a'); queuePendingMirror('reminders', 'b')
  assert.equal(pendingMirrors().length, 2)
  clearPendingMirror('tasks', 'a')
  assert.deepEqual(pendingMirrors(), [{ kind: 'reminders', id: 'b' }])
})

// --- Regression: PATCH merged date+dateTime -> 400 Invalid start time (2026-12-28) ---
test('existing all-day event gaining a notify time updates via PUT with only dateTime', async () => {
  const calls = []
  stubBrowser({
    gis: gisGranting('t'),
    fetchImpl: async (url, options) => {
      calls.push({ url, method: options.method, body: JSON.parse(options.body) })
      return { ok: true, status: 200, json: async () => ({ id: 'evt-allday' }) }
    },
  })
  const notifyAt = new Date('2026-12-29T08:00:00').getTime()
  const id = await syncRecordToGoogle({
    id: 't10', kind: 'tasks', title: 'Grant calls', date: '2026-12-29',
    details: { googleEventId: 'evt-allday', notificationAt: notifyAt },
  })
  assert.equal(id, 'evt-allday')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].method, 'PUT', 'full replace, not PATCH merge')
  assert.ok(calls[0].body.start.dateTime && !('date' in calls[0].body.start))
  assert.ok(calls[0].body.end.dateTime && !('date' in calls[0].body.end))
})

test('existing timed event losing its time updates via PUT with only date', async () => {
  const calls = []
  stubBrowser({
    gis: gisGranting('t'),
    fetchImpl: async (url, options) => {
      calls.push({ method: options.method, body: JSON.parse(options.body) })
      return { ok: true, status: 200, json: async () => ({ id: 'evt-timed' }) }
    },
  })
  const id = await syncRecordToGoogle({
    id: 't11', kind: 'tasks', title: 'Pay rent', date: '2026-12-31',
    details: { googleEventId: 'evt-timed' },
  })
  assert.equal(id, 'evt-timed')
  assert.equal(calls[0].method, 'PUT')
  assert.deepEqual(calls[0].body.start, { date: '2026-12-31' })
  assert.deepEqual(calls[0].body.end, { date: '2027-01-01' })
  assert.equal(calls[0].body.recurrence, undefined, 'stale recurrence cleared by full replace')
})

test('PUT 404 (deleted in Google) recreates via POST and returns new id', async () => {
  const calls = []
  stubBrowser({
    gis: gisGranting('t'),
    fetchImpl: async (url, options) => {
      calls.push(options.method)
      if (options.method === 'PUT') return { ok: false, status: 404, clone: () => ({ json: async () => ({}) }) }
      return { ok: true, status: 200, json: async () => ({ id: 'evt-new' }) }
    },
  })
  const id = await syncRecordToGoogle({
    id: 't12', kind: 'reminders', title: 'Call', date: '2026-12-29',
    details: { googleEventId: 'evt-gone', time: '09:00' },
  })
  assert.equal(id, 'evt-new')
  assert.deepEqual(calls, ['PUT', 'POST'])
})

// --- Automatic sync diff: every mutation path captured (2026-12-28) ---
import { mirrorDiff, mirrorableRecords } from './googleCalendar.js'

const task = (id, patch = {}) => ({ id, kind: 'tasks', title: id, date: '2026-12-29', details: {}, ...patch })

test('mirrorDiff captures create, edit, complete and reschedule as upserts', () => {
  const before = { tasks: [task('a'), task('b')], events: [], reminders: [] }
  const after = { tasks: [task('a', { date: '2026-12-30' }), task('b', { done: true }), task('c')], events: [], reminders: [] }
  assert.deepEqual(mirrorDiff(before, after).upserts.map(r => r.id).sort(), ['a', 'b', 'c'])
})

test('mirrorDiff deletes on archive, trash, undating and permanent delete', () => {
  const withEvent = id => task(id, { details: { googleEventId: `evt-${id}` } })
  const before = { tasks: [withEvent('a'), withEvent('b'), withEvent('c'), withEvent('d')], events: [], reminders: [] }
  const after = { tasks: [
    task('a', { details: { googleEventId: 'evt-a', archivedAt: 1 } }),
    task('b', { details: { googleEventId: 'evt-b', trashedAt: 1 } }),
    task('c', { date: '', details: { googleEventId: 'evt-c' } }),
  ], events: [], reminders: [] }
  const { upserts, deletes } = mirrorDiff(before, after)
  assert.deepEqual(upserts, [])
  assert.deepEqual(deletes.map(d => d.googleEventId).sort(), ['evt-a', 'evt-b', 'evt-c', 'evt-d'])
})

test('mirrorDiff ignores googleEventId writeback, finance and undated records', () => {
  const before = { tasks: [task('a')], expenses: [{ id: 'x', kind: 'expenses', date: '2026-12-29' }] }
  const after = { tasks: [task('a', { details: { googleEventId: 'evt-a' } })], expenses: [{ id: 'x', kind: 'expenses', date: '2026-12-30', amount: 5 }] }
  assert.deepEqual(mirrorDiff(before, after), { upserts: [], deletes: [] })
  assert.deepEqual(mirrorableRecords({ tasks: [task('a'), task('b', { date: '' })], income: [{ id: 'i', date: '2026-12-29' }] }).map(r => r.id), ['a'])
})

test('mirrorDiff from empty mirrors everything existing (connect / restore / load)', () => {
  const data = { tasks: [task('a')], reminders: [{ id: 'r', kind: 'reminders', title: 'R', details: { notificationAt: 123 } }] }
  assert.deepEqual(mirrorDiff(null, data).upserts.map(r => r.id).sort(), ['a', 'r'])
})

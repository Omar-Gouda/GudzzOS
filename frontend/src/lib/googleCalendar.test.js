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

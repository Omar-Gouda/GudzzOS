import test from 'node:test'
import assert from 'node:assert/strict'
import { localDateKey, mondayOf, monthGrid, recursOn } from './calendar.js'
import { adaptCalendarRecords } from './calendar-adapter.js'

test('month grid begins Monday and includes every date in the month', () => {
  const days = monthGrid(2026, 11)
  assert.equal(days.length, 42)
  assert.equal(days[0].getDay(), 1)
  assert.ok(days.some(day => localDateKey(day) === '2026-12-01'))
})

test('week start is Monday and date keys stay local', () => {
  const sunday = new Date(2026, 11, 27, 23, 30)
  assert.equal(localDateKey(mondayOf(sunday)), '2026-12-21')
  assert.equal(localDateKey(sunday), '2026-12-27')
})

test('calendar recurrence expands daily, weekly, monthly, and yearly events', () => {
  const date = new Date(2026, 11, 27)
  assert.equal(recursOn({ date: '2026-12-25', recurrence: 'daily' }, date), true)
  assert.equal(recursOn({ date: '2026-12-20', recurrence: 'weekly' }, date), true)
  assert.equal(recursOn({ date: '2026-11-27', recurrence: 'monthly' }, date), true)
  assert.equal(recursOn({ date: '2025-12-27', recurrence: 'yearly' }, date), true)
  assert.equal(recursOn({ date: '2026-12-28', recurrence: 'daily' }, date), false)
})

test('calendar adapter unifies events, tasks, reminders, and projects without changing source IDs', () => {
  const days = [new Date(2026, 11, 28)]
  const data = {
    events: [{ id: 'event-1', title: 'Review', date: '2026-12-28', details: { time: '14:15', durationMinutes: 45 } }],
    tasks: [{ id: 'task-1', title: 'Ship', date: '2026-12-28', done: true }],
    reminders: [{ id: 'reminder-1', title: 'Call', date: '2026-12-28' }],
    projects: [{ id: 'project-1', title: 'Milestone', deadline: '2026-12-28' }],
  }
  const rows = adaptCalendarRecords(data, days)
  assert.equal(rows.length, 4)
  assert.deepEqual(rows.map(row => row.sourceType).sort(), ['events', 'projects', 'reminders', 'tasks'])
  assert.ok(rows.some(row => row.sourceId === 'task-1' && row.status === 'completed' && row.allDay))
  assert.ok(rows.some(row => row.sourceId === 'event-1' && row.startAt === '2026-12-28T14:15:00' && row.endAt === '2026-12-28T15:00:00'))
  assert.equal(data.tasks[0].date, '2026-12-28')
})

test('calendar adapter excludes finance records, which have their own tracker', () => {
  const days = [new Date(2026, 11, 28)]
  const data = {
    tasks: [{ id: 'task-1', title: 'Ship', date: '2026-12-28' }],
    income: [{ id: 'income-1', title: 'Salary', date: '2026-12-28', amount: 1000 }],
    debts: [{ id: 'debt-1', title: 'Card payment', date: '2026-12-28', amount: 200 }],
    expenses: [{ id: 'expense-1', title: 'Groceries', date: '2026-12-28', amount: 50 }],
  }
  const rows = adaptCalendarRecords(data, days)
  assert.deepEqual(rows.map(row => row.sourceType), ['tasks'])
})

test('calendar adapter excludes archived and trashed records', () => {
  const days = [new Date(2026, 11, 28)]
  const rows = adaptCalendarRecords({
    tasks: [
      { id: 'active', title: 'Active', date: '2026-12-28' },
      { id: 'archived', title: 'Archived', date: '2026-12-28', details: { archivedAt: 1 } },
      { id: 'trashed', title: 'Trashed', date: '2026-12-28', details: { trashedAt: 1 } },
    ],
  }, days)
  assert.deepEqual(rows.map(row => row.sourceId), ['active'])
})

test('calendar adapter removes deleted source rows on the next projection and uses local wall time', () => {
  const day = new Date(2026, 11, 28)
  const record = { id: 'task-local', title: 'Deadline', date: '2026-12-28', time: '09:30' }
  const projection = adaptCalendarRecords({ tasks: [record] }, [day])
  assert.equal(projection[0].startAt, '2026-12-28T09:30:00')
  assert.equal(projection[0].sourceId, record.id)
  assert.equal(adaptCalendarRecords({ tasks: [] }, [day]).length, 0)
})

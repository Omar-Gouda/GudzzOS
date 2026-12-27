import test from 'node:test'
import assert from 'node:assert/strict'
import {
  completeRecurringTask, nextRecurrenceDate, parseQuickCapture,
  parseTags, taskMatchesSmartList,
} from './planning.js'

test('quick capture parses date, time, priority, tag and estimate', () => {
  const now = new Date(2026, 11, 27, 10, 0) // Sunday
  const task = parseQuickCapture('Call Ahmed tomorrow at 6pm high priority #work 30m', now)
  assert.equal(task.title, 'Call Ahmed')
  assert.equal(task.date, '2026-12-28')
  assert.equal(task.priority, 'High')
  assert.deepEqual(task.details.tags, ['work'])
  assert.equal(task.details.estimateMinutes, 30)
  assert.equal(task.details.time, '18:00')
  assert.equal(new Date(task.details.notificationAt).getHours(), 18)
})

test('quick capture parses weekly recurrence and weekday', () => {
  const now = new Date(2026, 11, 27, 10, 0)
  const task = parseQuickCapture('Review notes every Monday at 09:30 #learning 1h', now)
  assert.equal(task.title, 'Review notes')
  assert.equal(task.date, '2026-12-28')
  assert.equal(task.recurrence, 'weekly')
  assert.equal(task.details.estimateMinutes, 60)
  assert.deepEqual(task.details.tags, ['learning'])
})

test('quick capture supports Top 3 without treating plain numbers as times', () => {
  const now = new Date(2026, 11, 27, 10, 0)
  const task = parseQuickCapture('Buy 2 tickets top 3 #home', now)
  assert.equal(task.title, 'Buy 2 tickets')
  assert.equal(task.date, '2026-12-27')
  assert.equal(task.details.top3Date, '2026-12-27')
  assert.equal(task.details.time, undefined)
})

test('recurring completion advances, resets subtasks and skips missed cycles', () => {
  assert.equal(nextRecurrenceDate('2026-12-20', 'weekly', '2026-12-27'), '2027-01-03')
  const next = completeRecurringTask({
    id: 'task-1', title: 'Water plants', date: '2026-12-26', recurrence: 'daily', done: false,
    details: {
      top3Date: '2026-12-27',
      subtasks: [{ id: 'a', title: 'Balcony', done: true }],
      notificationAt: new Date(2026, 11, 26, 9, 0).getTime(),
    },
  }, '2026-12-27')
  assert.equal(next.date, '2026-12-28')
  assert.equal(next.done, false)
  assert.equal(next.details.subtasks[0].done, false)
  assert.equal(next.details.top3Date, undefined)
  assert.equal(new Date(next.details.notificationAt).getDate(), 28)
  assert.equal(next.details.completionCount, 1)
})

test('smart lists separate today, top 3, archive and trash', () => {
  const today = '2026-12-27'
  assert.equal(taskMatchesSmartList({ date: today, done: false, details: {} }, 'Today', today), true)
  assert.equal(taskMatchesSmartList({ date: today, done: false, details: { top3Date: today } }, 'Top 3', today), true)
  assert.equal(taskMatchesSmartList({ date: '2026-12-26', done: false, details: {} }, 'Overdue', today), true)
  assert.equal(taskMatchesSmartList({ details: { archivedAt: 1 } }, 'Archived', today), true)
  assert.equal(taskMatchesSmartList({ details: { archivedAt: 1 } }, 'All', today), false)
  assert.equal(taskMatchesSmartList({ details: { trashedAt: 1 } }, 'Trash', today), true)
})

test('tags are normalized and deduplicated', () => {
  assert.deepEqual(parseTags('#Work, home work #Home'), ['work', 'home'])
})

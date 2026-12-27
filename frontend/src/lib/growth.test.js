import test from 'node:test'
import assert from 'node:assert/strict'
import {
  appendProgressHistory, backlinksFor, derivedProgress, habitCompletionRate,
  habitStreak, isHabitDue, linkedNotes, noteLinkTitles, studyMinutes,
  toggleHabitCheckIn,
} from './growth.js'

test('daily habit streak skips unscheduled days', () => {
  const habit = {
    details: {
      schedule: { type: 'daily', days: [1, 2, 3, 4, 5] },
      checkIns: ['2026-12-24', '2026-12-25', '2026-12-28'],
    },
  }
  assert.equal(isHabitDue(habit, '2026-12-28'), true) // Monday
  assert.equal(isHabitDue(habit, '2026-12-27'), false) // Sunday
  assert.equal(habitStreak(habit, '2026-12-28'), 3)
})

test('weekly habit target, streak and completion rate', () => {
  const habit = {
    details: {
      schedule: { type: 'weekly', targetPerWeek: 2 },
      checkIns: ['2026-12-15', '2026-12-17', '2026-12-22', '2026-12-24'],
    },
  }
  assert.equal(isHabitDue(habit, '2026-12-28'), true)
  assert.equal(habitStreak(habit, '2026-12-28'), 2)
  assert.ok(habitCompletionRate(habit, '2026-12-28', 14) >= 90)
})

test('habit check-in toggles without duplicates', () => {
  const once = toggleHabitCheckIn({ id: 'h1', details: {} }, '2026-12-27')
  assert.deepEqual(once.details.checkIns, ['2026-12-27'])
  const twice = toggleHabitCheckIn(once, '2026-12-27')
  assert.deepEqual(twice.details.checkIns, [])
})

test('progress derives from milestones and history is dated', () => {
  const goal = { progress: 10, details: { subtasks: [{ done: true }, { done: false }, { done: true }, { done: false }] } }
  assert.equal(derivedProgress(goal), 50)
  const history = appendProgressHistory({ details: { progressHistory: [{ date: '2026-12-27', progress: 20 }] } }, 50, '2026-12-27')
  assert.deepEqual(history, [{ date: '2026-12-27', progress: 50 }])
})

test('study sessions total minutes', () => {
  assert.equal(studyMinutes({ details: { studySessions: [{ minutes: 25 }, { minutes: 35 }] } }), 60)
})

test('notes support wiki links, explicit links and backlinks', () => {
  const notes = [
    { id: 'a', title: 'Ideas', description: 'See [[Roadmap]]', details: {} },
    { id: 'b', title: 'Roadmap', description: '', details: { linkedNoteIds: ['a'] } },
  ]
  assert.deepEqual(noteLinkTitles(notes[0]), ['Roadmap'])
  assert.deepEqual(linkedNotes(notes[0], notes).map(note => note.id), ['b'])
  assert.deepEqual(backlinksFor(notes[0], notes).map(note => note.id), ['b'])
})

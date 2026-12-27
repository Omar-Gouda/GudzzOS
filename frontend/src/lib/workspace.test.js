import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeData, RECORD_KINDS, todayKey } from './workspace.js'
import { countLabel, sections, singular } from './sections.js'
import { formatCurrency, getCurrency } from './currency.js'

test('normalizeData fills every record kind and drops malformed values', () => {
  const data = normalizeData({ tasks: [{ id: '1' }], notes: 'oops', bogus: [1] })
  for (const kind of RECORD_KINDS) assert.ok(Array.isArray(data[kind]), kind)
  assert.equal(data.tasks.length, 1)
  assert.deepEqual(data.notes, [])
  assert.deepEqual(normalizeData(null).tasks, [])
  assert.deepEqual(normalizeData('nope').events, [])
})

test('todayKey is a local YYYY-MM-DD date', () => {
  assert.match(todayKey(), /^\d{4}-\d{2}-\d{2}$/)
  const now = new Date()
  assert.equal(Number(todayKey().slice(8)), now.getDate())
})

test('every section has a distinct icon and a record kind', () => {
  const icons = Object.values(sections).map(s => s.icon)
  assert.equal(new Set(icons).size, icons.length, 'dock icons must not repeat')
  for (const [name, section] of Object.entries(sections)) {
    assert.ok(section.kind, name)
    assert.ok(section.eyebrow, name)
  }
})

test('countLabel pluralizes correctly', () => {
  assert.equal(countLabel(1, 'Tasks'), '1 task')
  assert.equal(countLabel(0, 'Tasks'), '0 tasks')
  assert.equal(countLabel(3, 'Notes'), '3 notes')
  assert.equal(singular('Finance'), 'entry')
})

test('currency falls back to USD without storage and formats amounts', () => {
  assert.equal(getCurrency(), 'USD')
  assert.match(formatCurrency(0), /\$0/)
  assert.match(formatCurrency('not-a-number'), /\$0/)
})

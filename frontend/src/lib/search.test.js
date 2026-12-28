import test from 'node:test'
import assert from 'node:assert/strict'
import { editDistance, scoreText, searchWorkspace } from './search.js'

const data = {
  tasks: [
    { id: 't1', title: 'Pay rent', date: '2026-12-30', details: { tags: ['home'] } },
    { id: 't2', title: 'Finance review', description: 'Check the budget', details: {} },
  ],
  expenses: [
    { id: 'e1', title: 'Groceries', amount: 450, category: 'Food', details: {} },
    { id: 'e2', title: 'Netflix', amount: 200, details: { subscription: true } },
  ],
  notes: [{ id: 'n1', title: 'Rent ideas', description: 'Split with Ahmed', details: {} }],
  habits: [{ id: 'h1', title: 'Morning run', details: {} }],
  goals: [{ id: 'g1', title: 'Save for a laptop', details: { status: 'Active' } }],
}
const commands = [
  { id: 'go-finance', label: 'Go to Finance', hint: 'Open Finance', keywords: 'open go navigate finance' },
  { id: 'new-task', label: 'New task', hint: 'Create a task', keywords: 'add create task todo' },
]

test('edit distance and scoring tiers rank exact above fuzzy', () => {
  assert.equal(editDistance('finanse', 'finance'), 1)
  assert.ok(scoreText('rent', 'Rent') > scoreText('rent', 'Pay rent'))
  assert.ok(scoreText('rent', 'Pay rent') > scoreText('rnt', 'Pay rent'))
  assert.equal(scoreText('zzz', 'Pay rent'), 0)
})

test('search groups results by section across kinds', () => {
  const { groups, flat } = searchWorkspace(data, 'rent', commands)
  const labels = groups.map(group => group.label)
  assert.ok(labels.includes('Tasks'))
  assert.ok(labels.includes('Notes'))
  assert.equal(groups[0].label, 'Tasks') // groups in section order
  const rentIdeas = flat.find(entry => entry.label === 'Rent ideas')
  const payRent = flat.find(entry => entry.label === 'Pay rent')
  assert.ok(rentIdeas.score > payRent.score) // title prefix beats word match
  assert.ok(flat.some(entry => entry.id === 't1'))
})

test('search matches category, amount meta and subscription keyword', () => {
  assert.ok(searchWorkspace(data, 'food', commands).flat.some(e => e.id === 'e1'))
  assert.ok(searchWorkspace(data, 'subscription', commands).flat.some(e => e.id === 'e2'))
  const groceries = searchWorkspace(data, 'groceries', commands).flat[0]
  assert.match(groceries.hint, /450/)
})

test('did you mean fixes typos like finanse -> Finance', () => {
  const result = searchWorkspace(data, 'finanse', commands)
  assert.ok(result.didYouMean.some(term => /finance/i.test(term)),
    `expected Finance suggestion, got ${JSON.stringify(result.didYouMean)}`)
})

test('subsequence query tsk still finds task command/records', () => {
  const result = searchWorkspace(data, 'tsk', commands)
  assert.ok(result.flat.length > 0)
  assert.ok(result.flat.some(entry => /task/i.test(entry.label)))
})

test('empty query returns nothing and archived records are hidden', () => {
  assert.deepEqual(searchWorkspace(data, '  ', commands).flat, [])
  const withArchived = { tasks: [{ id: 'x', title: 'Rent old', details: { archivedAt: 1 } }] }
  assert.equal(searchWorkspace(withArchived, 'rent', []).flat.length, 0)
})

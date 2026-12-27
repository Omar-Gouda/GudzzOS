import test from 'node:test'
import assert from 'node:assert/strict'
import { expenseDistribution, monthSummary, percentChange, yearSummary } from './finance.js'

const data = {
  income: [
    { amount: 4000, date: '2025-12-01', status: 'received' },
    { amount: 5000, date: '2026-01-01', status: 'received' },
    { amount: 6000, date: '2026-02-01', status: 'expected' },
    { amount: 2000, date: '2026-02-15', status: 'received' },
  ],
  debts: [
    { amount: 500, date: '2026-01-03', status: 'paid' },
    { amount: 700, date: '2026-02-03', status: 'unpaid' },
  ],
  expenses: [
    { amount: 1000, date: '2026-01-04', category: 'Food' },
    { amount: 500, date: '2026-02-04', category: 'Food' },
    { amount: 300, date: '2026-02-05', category: 'Travel' },
  ],
}

test('month summary separates expected and received income and paid debt', () => {
  assert.deepEqual(monthSummary(data, '2026-02'), {
    expectedIncome: 8000, receivedIncome: 2000, monthlyDebts: 700, paidDebts: 0,
    dailyExpenses: 800, available: 1200, remainingBudget: 6500, savings: 1200,
  })
})

test('year summary reports all twelve months, totals, averages, and extrema', () => {
  const result = yearSummary(data, 2026)
  assert.equal(result.months.length, 12)
  assert.equal(result.totals.income, 13000)
  assert.equal(result.totals.received, 7000)
  assert.equal(result.totals.expenses, 1800)
  assert.equal(result.totals.debts, 1200)
  assert.equal(result.totals.paidDebts, 500)
  assert.equal(result.avgIncome, 13000 / 12)
  assert.equal(result.highestSpend.month, '2026-01')
  assert.equal(result.bestMonth.month, '2026-01')
})

test('percent changes handle zero baselines and spending direction is handled by the UI', () => {
  assert.equal(percentChange(0, 0), 0)
  assert.equal(percentChange(500, 0), null)
  assert.equal(percentChange(900, 1000), -10)
})

test('expense distribution uses actual categories and keeps uncategorized entries', () => {
  const result = expenseDistribution([...data.expenses, { amount: 20, date: '2026-02-08' }], '2026-02')
  assert.deepEqual(result, [{ name: 'Food', value: 500 }, { name: 'Travel', value: 300 }, { name: 'Uncategorized', value: 20 }])
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { budgetStatus, cashFlowForecast, debtPayoff, expenseDistribution, financeOccurrences, financeToCsv, monthSummary, parseFinanceCsv, percentChange, savingsProgress, subscriptionSummary, yearSummary } from './finance.js'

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


test('recurring finance records expand into later months', () => {
  const salary = { amount: 5000, date: '2026-01-01', recurrence: 'monthly', status: 'expected' }
  const rent = { amount: 1500, date: '2026-01-05', recurrence: 'monthly', category: 'Housing' }
  assert.deepEqual(financeOccurrences(salary, '2026-03'), ['2026-03-01'])
  const summary = monthSummary({ income: [salary], debts: [], expenses: [rent] }, '2026-03')
  assert.equal(summary.expectedIncome, 5000)
  assert.equal(summary.dailyExpenses, 1500)
})

test('budgets warn and report overspend by category', () => {
  const result = budgetStatus({
    budgets: [{ id: 'b1', title: 'Food budget', category: 'Food', amount: 1000 }],
    expenses: [{ amount: 1200, date: '2026-02-04', category: 'Food' }],
  }, '2026-02')
  assert.equal(result[0].spent, 1200)
  assert.equal(result[0].remaining, -200)
  assert.equal(result[0].over, true)
})

test('savings and debt payoff progress', () => {
  assert.deepEqual(savingsProgress({ amount: 2500, details: { targetAmount: 10000 } }), {
    saved: 2500, target: 10000, remaining: 7500, percent: 25,
  })
  assert.equal(debtPayoff({ amount: 500, details: { totalAmount: 5000, paidAmount: 2000 } }).percent, 40)
})

test('subscriptions and cash-flow forecast use recurring records', () => {
  const finance = {
    income: [{ amount: 5000, date: '2026-01-01', recurrence: 'monthly' }],
    debts: [],
    expenses: [{ amount: 250, date: '2026-01-10', recurrence: 'monthly', details: { subscription: true } }],
  }
  assert.equal(subscriptionSummary(finance, '2026-02').monthlyCost, 250)
  assert.deepEqual(cashFlowForecast(finance, '2026-02', 2).map(row => row.net), [4750, 4750])
})

test('finance CSV round-trips quoted values', () => {
  const csv = financeToCsv({ expenses: [{ title: 'Coffee, beans', amount: 120, date: '2026-02-01', category: 'Food' }] })
  const rows = parseFinanceCsv(csv)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].title, 'Coffee, beans')
  assert.equal(rows[0].amount, 120)
})

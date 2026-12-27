export const monthKey = (date) => (date || '').slice(0, 7)
export const money = (value) => Number.isFinite(Number(value)) ? Number(value) : 0
export const inMonth = (records, month) => records.filter(row => monthKey(row.date) === month)
export const sum = (records) => records.reduce((total, row) => total + money(row.amount), 0)

export function monthSummary(data, month) {
  const income = inMonth(data.income || [], month)
  const debts = inMonth(data.debts || [], month)
  const expenses = inMonth(data.expenses || [], month)
  const expectedIncome = sum(income)
  const receivedIncome = sum(income.filter(row => row.status === 'received'))
  const monthlyDebts = sum(debts)
  const paidDebts = sum(debts.filter(row => row.status === 'paid'))
  const dailyExpenses = sum(expenses)
  return { expectedIncome, receivedIncome, monthlyDebts, paidDebts, dailyExpenses,
    available: receivedIncome - paidDebts - dailyExpenses,
    remainingBudget: expectedIncome - monthlyDebts - dailyExpenses,
    savings: receivedIncome - paidDebts - dailyExpenses }
}

export function yearSummary(data, year) {
  const months = Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`
    const summary = monthSummary(data, month)
    return { month, label: new Date(Number(year), i, 1).toLocaleDateString(undefined, { month: 'short' }),
      income: summary.expectedIncome, received: summary.receivedIncome,
      expenses: summary.dailyExpenses, debts: summary.monthlyDebts,
      paidDebts: summary.paidDebts, savings: summary.savings }
  })
  const totals = months.reduce((acc, row) => ({ income: acc.income + row.income, received: acc.received + row.received,
    expenses: acc.expenses + row.expenses, debts: acc.debts + row.debts, paidDebts: acc.paidDebts + row.paidDebts,
    savings: acc.savings + row.savings }), { income: 0, received: 0, expenses: 0, debts: 0, paidDebts: 0, savings: 0 })
  return { months, totals, avgIncome: totals.income / 12, avgExpenses: totals.expenses / 12,
    bestMonth: months.reduce((best, row) => row.savings > best.savings ? row : best, months[0]),
    highestSpend: months.reduce((best, row) => row.expenses > best.expenses ? row : best, months[0]) }
}

export function percentChange(current, previous) {
  if (previous === 0) return current === 0 ? 0 : null
  return ((current - previous) / Math.abs(previous)) * 100
}

export function expenseDistribution(expenses, month) {
  const entries = inMonth(expenses || [], month)
  const byCategory = entries.reduce((map, row) => {
    const key = row.category?.trim() || 'Uncategorized'
    map.set(key, (map.get(key) || 0) + money(row.amount))
    return map
  }, new Map())
  return [...byCategory].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
}

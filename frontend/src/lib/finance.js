export const monthKey = (date) => (date || '').slice(0, 7)
export const money = (value) => Number.isFinite(Number(value)) ? Number(value) : 0
export const inMonth = (records, month) => records.filter(row => monthKey(row.date) === month)
export const sum = (records) => records.reduce((total, row) => total + money(row.amount), 0)

export function monthSummary(data, month) {
  const income = expandedFinanceRecords(data.income || [], month)
  const debts = expandedFinanceRecords(data.debts || [], month)
  const expenses = expandedFinanceRecords(data.expenses || [], month)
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
  const entries = expandedFinanceRecords(expenses || [], month)
  const byCategory = entries.reduce((map, row) => {
    const key = row.category?.trim() || 'Uncategorized'
    map.set(key, (map.get(key) || 0) + money(row.amount))
    return map
  }, new Map())
  return [...byCategory].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
}

const dateFromKey = key => {
  const [year, month, day] = String(key).split('-').map(Number)
  return new Date(year, month - 1, day)
}
const keyFromDate = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

/** Occurrence dates for a finance record inside one YYYY-MM month. */
export function financeOccurrences(record, month) {
  if (!record?.date) return []
  if (!record.recurrence) return monthKey(record.date) === month ? [record.date] : []
  const [year, monthNumber] = month.split('-').map(Number)
  const last = new Date(year, monthNumber, 0)
  const original = dateFromKey(record.date)
  if (original > last) return []
  const dates = []
  for (let day = 1; day <= last.getDate(); day += 1) {
    const target = new Date(year, monthNumber - 1, day)
    if (target < original) continue
    const delta = Math.round((target - original) / 86_400_000)
    const occurs = record.recurrence === 'daily'
      || (record.recurrence === 'weekly' && delta % 7 === 0)
      || (record.recurrence === 'monthly' && target.getDate() === Math.min(original.getDate(), last.getDate()))
      || (record.recurrence === 'yearly' && target.getMonth() === original.getMonth() && target.getDate() === original.getDate())
    if (occurs) dates.push(keyFromDate(target))
  }
  return dates
}

export function expandedFinanceRecords(records, month) {
  return (records || []).flatMap(record => financeOccurrences(record, month)
    .map(date => ({ ...record, date, occurrenceDate: date })))
}

export function budgetStatus(data, month) {
  const spent = expenseDistribution(data.expenses, month)
  const spentByCategory = new Map(spent.map(row => [row.name.toLowerCase(), row.value]))
  return (data.budgets || []).map(budget => {
    const category = budget.category?.trim() || budget.title
    const used = spentByCategory.get(category.toLowerCase()) || 0
    const limit = money(budget.amount)
    return {
      ...budget,
      category,
      limit,
      spent: used,
      remaining: limit - used,
      percent: limit ? Math.round(used / limit * 100) : 0,
      over: limit > 0 && used > limit,
      warning: limit > 0 && used >= limit * 0.8 && used <= limit,
    }
  }).sort((a, b) => b.percent - a.percent)
}

export function savingsProgress(record) {
  const saved = money(record?.amount)
  const target = money(record?.details?.targetAmount)
  return {
    saved,
    target,
    remaining: Math.max(0, target - saved),
    percent: target ? Math.min(100, Math.round(saved / target * 100)) : 0,
  }
}

export function debtPayoff(record) {
  const total = money(record?.details?.totalAmount) || money(record?.amount)
  const paid = record?.status === 'paid' && !record?.details?.paidAmount
    ? total
    : money(record?.details?.paidAmount)
  return {
    total,
    paid: Math.min(total, paid),
    remaining: Math.max(0, total - paid),
    percent: total ? Math.min(100, Math.round(paid / total * 100)) : 0,
  }
}

export function subscriptionSummary(data, month) {
  const subscriptions = (data.expenses || []).filter(row => row.details?.subscription)
  const monthlyCost = subscriptions.reduce((total, row) => {
    const occurrences = financeOccurrences(row, month).length
    return total + money(row.amount) * occurrences
  }, 0)
  return { subscriptions, monthlyCost, yearlyCost: monthlyCost * 12 }
}

export function cashFlowForecast(data, startMonth, months = 3) {
  const [year, month] = startMonth.split('-').map(Number)
  return Array.from({ length: months }, (_, index) => {
    const date = new Date(year, month - 1 + index, 1)
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    const summary = monthSummary(data, key)
    return {
      month: key,
      label: date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' }),
      income: summary.expectedIncome,
      outflow: summary.monthlyDebts + summary.dailyExpenses,
      net: summary.expectedIncome - summary.monthlyDebts - summary.dailyExpenses,
    }
  })
}

const csvCell = value => `"${String(value ?? '').replaceAll('"', '""')}"`

export function financeToCsv(data) {
  const rows = [['kind', 'title', 'amount', 'date', 'category', 'status', 'recurrence', 'description']]
  for (const kind of ['income', 'debts', 'expenses', 'budgets', 'savings']) {
    for (const row of data[kind] || []) {
      rows.push([kind, row.title, row.amount || 0, row.date || '', row.category || '', row.status || '', row.recurrence || '', row.description || ''])
    }
  }
  return rows.map(row => row.map(csvCell).join(',')).join('\n')
}

export function parseFinanceCsv(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  const source = String(text || '').replace(/^\uFEFF/, '')
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') { cell += '"'; index += 1 }
      else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === ',') { row.push(cell); cell = '' }
    else if (char === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else if (char !== '\r') cell += char
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  const [header, ...body] = rows.filter(values => values.some(value => value.trim()))
  if (!header) return []
  const indexOf = name => header.findIndex(value => value.trim().toLowerCase() === name)
  const kindIndex = indexOf('kind')
  const titleIndex = indexOf('title')
  const amountIndex = indexOf('amount')
  if (kindIndex < 0 || titleIndex < 0 || amountIndex < 0) {
    throw new Error('CSV needs kind, title and amount columns')
  }
  return body.map(values => ({
    kind: values[kindIndex]?.trim().toLowerCase(),
    title: values[titleIndex]?.trim(),
    amount: Number(values[amountIndex] || 0),
    date: values[indexOf('date')]?.trim() || '',
    category: values[indexOf('category')]?.trim() || '',
    status: values[indexOf('status')]?.trim() || '',
    recurrence: values[indexOf('recurrence')]?.trim() || '',
    description: values[indexOf('description')]?.trim() || '',
  })).filter(row => ['income', 'debts', 'expenses', 'budgets', 'savings'].includes(row.kind)
    && row.title && Number.isFinite(row.amount) && row.amount >= 0)
}

/** Shared workspace shape and small date/id helpers. */

export const RECORD_KINDS = [
  'tasks', 'events', 'notes', 'reminders', 'income', 'debts',
  'expenses', 'budgets', 'savings', 'courses', 'goals', 'habits', 'projects', 'wallet',
]

export const emptyWorkspace = () =>
  Object.fromEntries(RECORD_KINDS.map(kind => [kind, []]))

export const initialData = emptyWorkspace()

/** Coerce anything read from storage/backup into a complete workspace. */
export function normalizeData(value) {
  const data = { ...emptyWorkspace(), ...(value && typeof value === 'object' ? value : {}) }
  for (const kind of RECORD_KINDS) if (!Array.isArray(data[kind])) data[kind] = []
  return data
}

export const makeId = () =>
  crypto.randomUUID?.() ||
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
    const value = (Math.random() * 16) | 0
    return (char === 'x' ? value : (value & 0x3) | 0x8).toString(16)
  })

/** Local YYYY-MM-DD for today (never UTC-shifted). */
export const todayKey = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export const formatDate = date =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

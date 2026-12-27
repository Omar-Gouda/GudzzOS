/** Returns a local date-only string without UTC conversion or timezone drift. */
export const localDateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

/** Returns the Monday starting the local week containing date. */
export function mondayOf(date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  return start
}

/** Builds a six-week, Monday-first month grid so weekdays never shift by locale. */
export function monthGrid(year, month) {
  const first = new Date(year, month, 1)
  const offset = (first.getDay() + 6) % 7
  return Array.from({ length: 42 }, (_, index) => new Date(year, month, index - offset + 1))
}

/** Checks whether a dated record occurs on date for its supported simple recurrence. */
export function recursOn(record, date) {
  if (!record.date) return false
  const [year, month, day] = record.date.split('-').map(Number)
  const original = new Date(year, month - 1, day)
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  if (localDateKey(original) === localDateKey(target)) return true
  if (!record.recurrence || target < original) return false
  const delta = Math.round((target - original) / 86_400_000)
  if (record.recurrence === 'daily') return true
  if (record.recurrence === 'weekly') return delta % 7 === 0
  if (record.recurrence === 'monthly') return target.getDate() === original.getDate()
  if (record.recurrence === 'yearly') return target.getMonth() === original.getMonth() && target.getDate() === original.getDate()
  return false
}

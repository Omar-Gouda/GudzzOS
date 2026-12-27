import { localDateKey, recursOn } from './calendar.js'
import { isActive } from './planning.js'

// Finance records (income, debts, expenses) are intentionally excluded:
// they have their own tracker and must not appear on the calendar.
const CALENDAR_SOURCES = ['events', 'tasks', 'reminders', 'projects', 'goals', 'courses']
const localStamp = (date, time = '') => `${date}T${time || '00:00'}:00`

/**
 * Projects dated records from their source collections into a visible calendar range.
 * Items retain their source ID and source type; the returned occurrence is a view model only.
 */
export function adaptCalendarRecords(data, visibleDays) {
  const result = []
  for (const sourceType of CALENDAR_SOURCES) {
    for (const record of data[sourceType] || []) {
      if (!isActive(record)) continue
      const date = record.date || record.deadline || record.dueDate || ''
      if (!date) continue
      const source = { ...record, date }
      for (const day of visibleDays) {
        if (!recursOn(source, day)) continue
        const occurrenceDate = localDateKey(day)
        const time = record.details?.time || record.time || ''
        const duration = Number(record.details?.durationMinutes || record.durationMinutes || 0)
        const startAt = localStamp(occurrenceDate, time)
        const end = time && duration ? new Date(day.getFullYear(), day.getMonth(), day.getDate(), Number(time.slice(0, 2)), Number(time.slice(3, 5)) + duration) : null
        const endAt = end ? localStamp(localDateKey(end), `${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}`) : null
        result.push({
          id: `${sourceType}:${record.id}:${occurrenceDate}`,
          sourceId: record.id,
          sourceType,
          title: record.title,
          startAt,
          endAt,
          allDay: !time,
          status: sourceType === 'tasks' ? (record.done ? 'completed' : 'pending') : record.status || 'scheduled',
          date: occurrenceDate,
          time,
          record,
        })
      }
    }
  }
  return result.sort((left, right) => left.startAt.localeCompare(right.startAt) || left.title.localeCompare(right.title))
}

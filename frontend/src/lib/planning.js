import { localDateKey } from './calendar.js'

export const isArchived = record => Boolean(record?.details?.archivedAt)
export const isTrashed = record => Boolean(record?.details?.trashedAt)
export const isActive = record => !isArchived(record) && !isTrashed(record)

export function activeWorkspace(data) {
  return Object.fromEntries(
    Object.entries(data || {}).map(([kind, rows]) => [kind, (rows || []).filter(isActive)]),
  )
}

export function parseTags(value) {
  const values = Array.isArray(value) ? value : String(value || '').split(/[,\s]+/)
  return [...new Set(values
    .map(tag => String(tag).trim().replace(/^#+/, '').toLowerCase())
    .filter(Boolean))]
    .slice(0, 12)
}

export const recordTags = record => parseTags(record?.details?.tags || [])

export function subtaskProgress(record) {
  const subtasks = Array.isArray(record?.details?.subtasks) ? record.details.subtasks : []
  return {
    total: subtasks.length,
    done: subtasks.filter(item => item?.done).length,
  }
}

export function formatEstimate(minutes) {
  const value = Number(minutes || 0)
  if (!value) return ''
  if (value < 60) return `${value}m`
  const hours = Math.floor(value / 60)
  const rest = value % 60
  return rest ? `${hours}h ${rest}m` : `${hours}h`
}

const dateFromKey = key => {
  const [year, month, day] = String(key).split('-').map(Number)
  return new Date(year, month - 1, day)
}

function advance(date, recurrence) {
  const next = new Date(date)
  if (recurrence === 'daily') next.setDate(next.getDate() + 1)
  else if (recurrence === 'weekly') next.setDate(next.getDate() + 7)
  else if (recurrence === 'monthly') {
    const day = next.getDate()
    next.setDate(1)
    next.setMonth(next.getMonth() + 1)
    const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()
    next.setDate(Math.min(day, lastDay))
  } else if (recurrence === 'yearly') {
    const month = next.getMonth()
    const day = next.getDate()
    next.setDate(1)
    next.setFullYear(next.getFullYear() + 1)
    next.setMonth(month)
    const lastDay = new Date(next.getFullYear(), month + 1, 0).getDate()
    next.setDate(Math.min(day, lastDay))
  }
  return next
}

/** Next occurrence strictly after the completed date, skipping missed cycles. */
export function nextRecurrenceDate(dateKey, recurrence, today = localDateKey(new Date())) {
  if (!dateKey || !recurrence) return dateKey || ''
  let next = advance(dateFromKey(dateKey), recurrence)
  const floor = dateFromKey(today)
  let guard = 0
  while (next <= floor && guard < 1000) {
    next = advance(next, recurrence)
    guard += 1
  }
  return localDateKey(next)
}

/**
 * Completing a recurring task advances it instead of closing the series.
 * Returns null for ordinary tasks so callers can use the normal toggle.
 */
export function completeRecurringTask(record, today = localDateKey(new Date())) {
  if (!record || record.done || !record.date || !record.recurrence) return null
  const nextDate = nextRecurrenceDate(record.date, record.recurrence, today)
  const details = { ...(record.details || {}) }
  if (Number(details.notificationAt)) {
    const oldNotify = new Date(Number(details.notificationAt))
    const nextNotify = dateFromKey(nextDate)
    nextNotify.setHours(oldNotify.getHours(), oldNotify.getMinutes(), 0, 0)
    details.notificationAt = nextNotify.getTime()
  }
  if (Array.isArray(details.subtasks)) {
    details.subtasks = details.subtasks.map(item => ({ ...item, done: false }))
  }
  delete details.top3Date
  details.lastCompletedAt = Date.now()
  details.completionCount = Number(details.completionCount || 0) + 1
  return {
    ...record,
    kind: 'tasks',
    date: nextDate,
    done: false,
    details,
    updatedAt: Date.now(),
  }
}

export function taskMatchesSmartList(task, filter, today = localDateKey(new Date())) {
  if (filter === 'Archived') return isArchived(task) && !isTrashed(task)
  if (filter === 'Trash') return isTrashed(task)
  if (!isActive(task)) return false
  if (filter === 'All') return true
  if (filter === 'Today') return !task.done && (!task.date || task.date <= today)
  if (filter === 'Top 3') return !task.done && task.details?.top3Date === today
  if (filter === 'Overdue') return !task.done && Boolean(task.date && task.date < today)
  if (filter === 'Open') return !task.done
  if (filter === 'Completed') return Boolean(task.done)
  return true
}

const WEEKDAYS = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6,
}

function cleanTitle(value) {
  return value
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/^(?:please\s+)?(?:add|create|remind me to)\s+/i, '')
    .trim()
    .replace(/^[-–—:,]\s*/, '')
}

/**
 * Small, deterministic natural-language parser for quick task capture.
 * Examples: "Call Ahmed tomorrow at 6pm high priority #work 30m",
 * "Review notes every Monday at 09:30 #learning 1h".
 */
export function parseQuickCapture(input, now = new Date()) {
  let text = ` ${String(input || '').trim()} `
  const details = {}
  let date = ''
  let priority = 'Normal'
  let recurrence = ''

  const tags = []
  text = text.replace(/#([\p{L}\p{N}_-]+)/gu, (_match, tag) => {
    tags.push(tag)
    return ' '
  })
  if (tags.length) details.tags = parseTags(tags)

  if (/\b(top\s*3|top priority)\b/i.test(text)) {
    details.top3Date = localDateKey(now)
    text = text.replace(/\b(top\s*3|top priority)\b/gi, ' ')
    priority = 'High'
  }
  if (/\b(urgent|high priority|important)\b/i.test(text)) {
    priority = 'High'
    text = text.replace(/\b(urgent|high priority|important)\b/gi, ' ')
  } else if (/\blow priority\b/i.test(text)) {
    priority = 'Low'
    text = text.replace(/\blow priority\b/gi, ' ')
  }

  const recurrencePatterns = [
    ['daily', /\b(?:every day|daily)\b/i],
    ['weekly', /\b(?:every week|weekly)\b/i],
    ['monthly', /\b(?:every month|monthly)\b/i],
    ['yearly', /\b(?:every year|yearly|annually)\b/i],
  ]
  for (const [value, pattern] of recurrencePatterns) {
    if (pattern.test(text)) {
      recurrence = value
      text = text.replace(pattern, ' ')
      break
    }
  }

  const estimate = text.match(/\b(?:for\s+)?(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/i)
  if (estimate) {
    const amount = Number(estimate[1])
    details.estimateMinutes = Math.max(5, Math.round(
      estimate[2].toLowerCase().startsWith('h') ? amount * 60 : amount,
    ))
    text = text.replace(estimate[0], ' ')
  }

  const addDays = days => {
    const value = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    value.setDate(value.getDate() + days)
    return localDateKey(value)
  }
  if (/\btomorrow\b/i.test(text)) {
    date = addDays(1)
    text = text.replace(/\btomorrow\b/gi, ' ')
  } else if (/\btoday\b/i.test(text)) {
    date = addDays(0)
    text = text.replace(/\btoday\b/gi, ' ')
  } else if (/\bnext week\b/i.test(text)) {
    date = addDays(7)
    text = text.replace(/\bnext week\b/gi, ' ')
  } else {
    const weekday = text.match(/\b(next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i)
    if (weekday) {
      const target = WEEKDAYS[weekday[2].toLowerCase()]
      let delta = (target - now.getDay() + 7) % 7
      if (weekday[1] && delta === 0) delta = 7
      date = addDays(delta)
      text = text.replace(weekday[0], ' ')
      if (!recurrence && /\bevery\b/i.test(text)) {
        recurrence = 'weekly'
        text = text.replace(/\bevery\b/i, ' ')
      }
    }
  }
  if (recurrence && !date) date = addDays(0)
  if (details.top3Date && !date) date = details.top3Date

  let time = ''
  if (/\bnoon\b/i.test(text)) {
    time = '12:00'
    text = text.replace(/\b(?:at\s+)?noon\b/gi, ' ')
  } else if (/\bmidnight\b/i.test(text)) {
    time = '00:00'
    text = text.replace(/\b(?:at\s+)?midnight\b/gi, ' ')
  } else {
    const match = text.match(/\b(?:at\s+)?([01]?\d|2[0-3])(?::([0-5]\d))?\s*(am|pm)?\b/i)
    // Only treat a bare number as a time when it has minutes, am/pm, or "at".
    if (match && (match[2] || match[3] || /^at\s/i.test(match[0].trim()))) {
      let hour = Number(match[1])
      const minute = Number(match[2] || 0)
      const meridiem = match[3]?.toLowerCase()
      if (meridiem === 'pm' && hour < 12) hour += 12
      if (meridiem === 'am' && hour === 12) hour = 0
      if (hour <= 23) {
        time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
        text = text.replace(match[0], ' ')
      }
    }
  }
  if (time) {
    details.time = time
    if (!date) date = addDays(0)
    const notify = dateFromKey(date)
    const [hour, minute] = time.split(':').map(Number)
    notify.setHours(hour, minute, 0, 0)
    if (notify.getTime() > now.getTime()) details.notificationAt = notify.getTime()
  }

  const title = cleanTitle(text)
  return {
    title,
    description: '',
    date,
    category: '',
    priority,
    recurrence,
    done: false,
    details,
  }
}

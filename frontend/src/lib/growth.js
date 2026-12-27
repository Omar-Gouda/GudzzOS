import { localDateKey } from './calendar.js'
import { subtaskProgress } from './planning.js'

const dateFromKey = key => {
  const [year, month, day] = String(key).split('-').map(Number)
  return new Date(year, month - 1, day)
}
const addDays = (key, days) => {
  const date = dateFromKey(key)
  date.setDate(date.getDate() + days)
  return localDateKey(date)
}

export function habitSchedule(record) {
  const schedule = record?.details?.schedule || {}
  return {
    type: schedule.type === 'weekly' ? 'weekly' : 'daily',
    days: Array.isArray(schedule.days) && schedule.days.length
      ? [...new Set(schedule.days.map(Number).filter(day => day >= 0 && day <= 6))]
      : [0, 1, 2, 3, 4, 5, 6],
    targetPerWeek: Math.min(7, Math.max(1, Number(schedule.targetPerWeek || 3))),
  }
}

export function habitCheckIns(record) {
  const value = record?.details?.checkIns
  if (Array.isArray(value)) return [...new Set(value.filter(Boolean))].sort()
  if (value && typeof value === 'object') {
    return Object.entries(value).filter(([, done]) => done).map(([date]) => date).sort()
  }
  return []
}

export function isHabitDue(record, dateKey = localDateKey(new Date())) {
  const schedule = habitSchedule(record)
  if (schedule.type === 'daily') return schedule.days.includes(dateFromKey(dateKey).getDay())
  // Weekly habits are due until the weekly target is reached.
  const date = dateFromKey(dateKey)
  const monday = addDays(dateKey, -((date.getDay() + 6) % 7))
  const sunday = addDays(monday, 6)
  const doneThisWeek = habitCheckIns(record).filter(day => day >= monday && day <= sunday).length
  return doneThisWeek < schedule.targetPerWeek || habitCheckIns(record).includes(dateKey)
}

export function habitStreak(record, today = localDateKey(new Date())) {
  const checkIns = new Set(habitCheckIns(record))
  const schedule = habitSchedule(record)
  if (schedule.type === 'weekly') {
    // Count consecutive weeks, ending this week or last week, that met target.
    const mondayOf = key => addDays(key, -((dateFromKey(key).getDay() + 6) % 7))
    let monday = mondayOf(today)
    const met = start => {
      const end = addDays(start, 6)
      return [...checkIns].filter(day => day >= start && day <= end).length >= schedule.targetPerWeek
    }
    if (!met(monday)) monday = addDays(monday, -7)
    let streak = 0
    while (met(monday) && streak < 520) {
      streak += 1
      monday = addDays(monday, -7)
    }
    return streak
  }
  let cursor = today
  if (!checkIns.has(cursor)) cursor = addDays(cursor, -1)
  let streak = 0
  while (streak < 3650) {
    if (schedule.days.includes(dateFromKey(cursor).getDay())) {
      if (!checkIns.has(cursor)) break
      streak += 1
    }
    cursor = addDays(cursor, -1)
  }
  return streak
}

export function habitCompletionRate(record, today = localDateKey(new Date()), days = 30) {
  const checkIns = new Set(habitCheckIns(record))
  const schedule = habitSchedule(record)
  if (schedule.type === 'weekly') {
    const start = addDays(today, -(days - 1))
    const done = [...checkIns].filter(day => day >= start && day <= today).length
    const expected = schedule.targetPerWeek * (days / 7)
    return Math.min(100, Math.round(done / expected * 100))
  }
  let due = 0
  let done = 0
  for (let offset = 0; offset < days; offset += 1) {
    const key = addDays(today, -offset)
    if (!schedule.days.includes(dateFromKey(key).getDay())) continue
    due += 1
    if (checkIns.has(key)) done += 1
  }
  return due ? Math.round(done / due * 100) : 0
}

export function toggleHabitCheckIn(record, dateKey = localDateKey(new Date())) {
  const checkIns = new Set(habitCheckIns(record))
  if (checkIns.has(dateKey)) checkIns.delete(dateKey)
  else checkIns.add(dateKey)
  return {
    ...record,
    kind: 'habits',
    updatedAt: Date.now(),
    details: { ...(record.details || {}), checkIns: [...checkIns].sort() },
  }
}

export function derivedProgress(record) {
  const subtasks = subtaskProgress(record)
  if (subtasks.total) return Math.round(subtasks.done / subtasks.total * 100)
  return Math.min(100, Math.max(0, Number(record?.progress || 0)))
}

export function appendProgressHistory(record, progress, dateKey = localDateKey(new Date())) {
  const history = Array.isArray(record?.details?.progressHistory)
    ? record.details.progressHistory.filter(entry => entry?.date !== dateKey)
    : []
  return [...history, { date: dateKey, progress: Number(progress || 0) }]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-90)
}

export function studyMinutes(record) {
  const sessions = Array.isArray(record?.details?.studySessions) ? record.details.studySessions : []
  return sessions.reduce((sum, session) => sum + Number(session?.minutes || 0), 0)
}

export function noteLinkTitles(note) {
  const titles = []
  const pattern = /\[\[([^\]]+)\]\]/g
  let match
  while ((match = pattern.exec(note?.description || ''))) titles.push(match[1].trim())
  return [...new Set(titles.filter(Boolean))]
}

export function linkedNotes(note, notes = []) {
  const ids = new Set(note?.details?.linkedNoteIds || [])
  const titles = new Set(noteLinkTitles(note).map(title => title.toLowerCase()))
  return notes.filter(other => other.id !== note.id
    && (ids.has(other.id) || titles.has(String(other.title || '').toLowerCase())))
}

export function backlinksFor(note, notes = []) {
  return notes.filter(other => other.id !== note.id
    && linkedNotes(other, notes).some(linked => linked.id === note.id))
}

export function recordStatus(record, kind) {
  if (derivedProgress(record) >= 100 && record?.details?.status !== 'Paused') return 'Completed'
  if (record?.details?.status) return record.details.status
  return kind === 'goals' ? 'Active' : kind === 'courses' ? 'Learning' : 'Active'
}

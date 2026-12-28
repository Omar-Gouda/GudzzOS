import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, Bell, CalendarDays, CheckCircle2, CornerDownLeft, FolderKanban,
  Goal, GraduationCap, Search, Settings, StickyNote, Wallet, X, Zap,
} from 'lucide-react'
import { searchWorkspace } from '../lib/search.js'
import { todayKey } from '../lib/workspace.js'

const GROUP_ICONS = {
  Tasks: CheckCircle2, Calendar: CalendarDays, Notes: StickyNote,
  Reminders: Bell, Finance: Wallet, Learning: GraduationCap, Goals: Goal,
  Habits: Activity, Projects: FolderKanban, Commands: Zap, Settings,
}

const COMMANDS = [
  { id: 'new-task', label: 'New task', hint: 'Create a task', keywords: 'add create task todo', action: { type: 'add', kind: 'tasks' } },
  { id: 'new-event', label: 'New event', hint: 'Create a calendar event', keywords: 'add create event calendar schedule', action: { type: 'add', kind: 'events' } },
  { id: 'new-note', label: 'New note', hint: 'Create a note', keywords: 'add create note write', action: { type: 'add', kind: 'notes' } },
  { id: 'new-reminder', label: 'New reminder', hint: 'Create a reminder', keywords: 'add create reminder alert', action: { type: 'add', kind: 'reminders' } },
  { id: 'new-expense', label: 'New expense', hint: 'Add a finance expense', keywords: 'add create expense money finance', action: { type: 'add', kind: 'expenses' } },
  { id: 'rollover', label: 'Roll overdue tasks to today', hint: 'Move every overdue task to today', keywords: 'overdue rollover reschedule today tasks', action: { type: 'rollover' } },
  ...['Home', 'Tasks', 'Calendar', 'Notes', 'Reminders', 'Finance', 'Learning', 'Goals', 'Habits', 'Projects', 'Settings']
    .map(page => ({
      id: `go-${page.toLowerCase()}`,
      label: `Go to ${page}`,
      hint: `Open ${page}`,
      keywords: `open go navigate ${page.toLowerCase()}`,
      action: { type: 'navigate', page },
    })),
]

/** Spotlight-style global search: grouped records, commands, did-you-mean. */
export default function SearchOverlay({ data, query, setQuery, onClose, onSelect, onAction }) {
  const input = useRef(null)
  const listRef = useRef(null)
  const [active, setActive] = useState(0)

  useEffect(() => {
    input.current?.focus()
    const escape = event => { if (event.key === 'Escape') onClose() }
    addEventListener('keydown', escape)
    return () => removeEventListener('keydown', escape)
  }, [onClose])

  const { groups, flat, didYouMean } = useMemo(
    () => searchWorkspace(data, query, COMMANDS),
    [data, query],
  )

  // Empty query: today's Top 3 + a few commands, never a command wall.
  const suggestions = useMemo(() => {
    if (query.trim()) return []
    const today = todayKey()
    const top3 = (data.tasks || [])
      .filter(task => !task.done && task.details?.top3Date === today)
      .slice(0, 3)
      .map(task => ({
        ...task, kind: 'tasks', page: 'Tasks', entryType: 'record',
        label: task.title, hint: 'Top 3 today',
      }))
    const commands = COMMANDS.slice(0, 4)
      .map(command => ({ ...command, page: 'Commands', entryType: 'command' }))
    return [
      ...(top3.length ? [{ label: 'Today', entries: top3 }] : []),
      { label: 'Commands', entries: commands },
    ]
  }, [data, query])

  const shownGroups = query.trim() ? groups : suggestions
  // Keyboard order: did-you-mean rows first, then grouped results.
  const navEntries = useMemo(() => [
    ...didYouMean.map(term => ({ entryType: 'did-you-mean', id: `dym-${term}`, label: term })),
    ...shownGroups.flatMap(group => group.entries),
  ], [didYouMean, shownGroups])

  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-nav-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const choose = entry => {
    if (!entry) return
    if (entry.entryType === 'did-you-mean') {
      setQuery(entry.label)
      input.current?.focus()
    } else if (entry.entryType === 'command') onAction(entry.action)
    else onSelect(entry)
  }
  const onKeyDown = event => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive(value => Math.min(navEntries.length - 1, value + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive(value => Math.max(0, value - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      choose(navEntries[active])
    }
  }

  const row = (entry, index) => {
    const Icon = GROUP_ICONS[entry.page] || Search
    return (
      <button
        key={`${entry.entryType}-${entry.id}`}
        type="button"
        data-nav-index={index}
        className={`spotlight-row${index === active ? ' active' : ''}`}
        onMouseEnter={() => setActive(index)}
        onClick={() => choose(entry)}
      >
        <span className="spotlight-row-icon"><Icon size={16} /></span>
        <span className="spotlight-row-text">
          <b>{entry.label}</b>
          {entry.hint && <small>{entry.hint}</small>}
        </span>
        {index === active && <CornerDownLeft size={14} className="spotlight-enter" />}
      </button>
    )
  }

  return (
    <div
      className="spotlight-backdrop"
      onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}
    >
      <section className="spotlight" role="dialog" aria-modal="true" aria-label="Search">
        <div className="spotlight-field">
          <Search size={22} className="spotlight-field-icon" />
          <input
            ref={input}
            className="spotlight-input"
            placeholder="Search GudzzOS"
            value={query}
            onChange={event => { setQuery(event.target.value); setActive(0) }}
            onKeyDown={onKeyDown}
            aria-label="Search GudzzOS"
          />
          {query
            ? (
              <button type="button" className="spotlight-clear" aria-label="Clear search"
                onClick={() => { setQuery(''); input.current?.focus() }}>
                <X size={15} />
              </button>
            )
            : <kbd className="spotlight-kbd">esc</kbd>}
        </div>

        <div className="spotlight-results" ref={listRef}>
          {didYouMean.length > 0 && (
            <div className="spotlight-group">
              <div className="spotlight-group-label">Did you mean</div>
              {didYouMean.map((term, index) => {
                return (
                  <button
                    key={`dym-${term}`}
                    type="button"
                    data-nav-index={index}
                    className={`spotlight-row spotlight-dym${index === active ? ' active' : ''}`}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => choose({ entryType: 'did-you-mean', label: term })}
                  >
                    <span className="spotlight-row-icon"><Search size={15} /></span>
                    <span className="spotlight-row-text">
                      <b>{term}</b>
                      <small>Search for “{term}”</small>
                    </span>
                  </button>
                )
              })}
            </div>
          )}

          {shownGroups.map((group, groupIndex) => {
            const offset = didYouMean.length
              + shownGroups.slice(0, groupIndex)
                .reduce((sum, earlier) => sum + earlier.entries.length, 0)
            return (
              <div className="spotlight-group" key={group.label}>
                <div className="spotlight-group-label">{group.label}</div>
                {group.entries.map((entry, entryIndex) => row(entry, offset + entryIndex))}
              </div>
            )
          })}

          {query.trim() && !flat.length && !didYouMean.length && (
            <div className="spotlight-empty">
              No results for “{query.trim()}”
            </div>
          )}
        </div>

        <div className="spotlight-foot">↑↓ navigate · ↵ open · esc close</div>
      </section>
    </div>
  )
}

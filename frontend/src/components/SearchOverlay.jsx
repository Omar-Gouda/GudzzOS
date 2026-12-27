import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { recordTags } from '../lib/planning.js'

const destinations = { tasks: 'Tasks', events: 'Calendar', notes: 'Notes', reminders: 'Reminders', income: 'Finance', debts: 'Finance', expenses: 'Finance', budgets: 'Finance', savings: 'Finance', wallet: 'Finance', courses: 'Learning', goals: 'Goals', habits: 'Habits', projects: 'Projects' }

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

/** Global command search across records and app actions. */
export default function SearchOverlay({ data, query, setQuery, onClose, onSelect, onAction }) {
  const input = useRef(null)
  const [active, setActive] = useState(0)
  useEffect(() => {
    input.current?.focus()
    const escape = event => { if (event.key === 'Escape') onClose() }
    addEventListener('keydown', escape)
    return () => removeEventListener('keydown', escape)
  }, [onClose])

  const entries = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const commands = COMMANDS
      .filter(command => !needle || `${command.label} ${command.keywords}`.toLowerCase().includes(needle))
      .slice(0, needle ? 5 : 8)
      .map(command => ({ ...command, entryType: 'command' }))
    const records = Object.entries(data)
      .flatMap(([kind, rows]) => rows.map(item => ({ ...item, kind, page: destinations[kind], entryType: 'record' })))
      .filter(item => item.page && `${item.title} ${item.description || ''} ${item.category || ''} ${recordTags(item).join(' ')} ${item.details?.status || ''} ${(item.details?.subtasks || []).map(entry => entry.title).join(' ')}`
        .toLowerCase().includes(needle))
      .slice(0, 12)
    return needle ? [...records, ...commands] : commands
  }, [data, query])

  const choose = entry => {
    if (!entry) return
    if (entry.entryType === 'command') onAction(entry.action)
    else onSelect(entry)
  }
  const onKeyDown = event => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive(value => Math.min(entries.length - 1, value + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive(value => Math.max(0, value - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      choose(entries[active])
    }
  }

  return <div className="search-overlay-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="search-overlay glass-panel" role="dialog" aria-modal="true" aria-label="Search and commands">
      <div className="search-overlay-input">
        <Search size={17}/>
        <input
          ref={input}
          placeholder="Search records or type a command…"
          value={query}
          onChange={event => { setQuery(event.target.value); setActive(0) }}
          onKeyDown={onKeyDown}
        />
        <button className="picker-icon" aria-label="Close search" onClick={onClose}><X size={15}/></button>
      </div>
      <div className="search-results">
        {entries.length ? entries.map((entry, index) => (
          <button
            key={`${entry.entryType}-${entry.id}`}
            className={index === active ? 'active' : ''}
            onMouseEnter={() => setActive(index)}
            onClick={() => choose(entry)}
          >
            <span>{entry.entryType === 'command' ? 'Command' : entry.page}</span>
            <b>{entry.entryType === 'command' ? entry.label : entry.title}</b>
            <small>{entry.entryType === 'command' ? entry.hint : recordTags(entry).map(tag => `#${tag}`).join(' ') || entry.category || entry.description || 'Open record'}</small>
          </button>
        )) : <div className="search-empty">No matching records or commands.</div>}
      </div>
      <div className="search-overlay-foot">↑↓ to choose · Enter to open · Esc to close</div>
    </section>
  </div>
}

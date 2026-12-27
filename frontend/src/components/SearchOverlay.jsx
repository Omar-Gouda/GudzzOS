import { useEffect, useMemo, useRef } from 'react'
import { Search, X } from 'lucide-react'

const destinations = { tasks: 'Tasks', events: 'Calendar', notes: 'Notes', reminders: 'Reminders', income: 'Finance', debts: 'Finance', expenses: 'Finance', wallet: 'Finance', courses: 'Learning', goals: 'Goals', habits: 'Habits', projects: 'Projects' }

/** Global glass command search across all locally available records. */
export default function SearchOverlay({ data, query, setQuery, onClose, onSelect }) {
  const input = useRef(null)
  useEffect(() => { input.current?.focus(); const escape = event => { if (event.key === 'Escape') onClose() }; addEventListener('keydown', escape); return () => removeEventListener('keydown', escape) }, [onClose])
  const results = useMemo(() => Object.entries(data).flatMap(([kind, rows]) => rows.map(item => ({ ...item, kind, page: destinations[kind] }))).filter(item => item.page && `${item.title} ${item.description || ''} ${item.category || ''}`.toLowerCase().includes(query.toLowerCase())).slice(0, 12), [data, query])
  return <div className="search-overlay-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}><section className="search-overlay glass-panel" role="dialog" aria-modal="true" aria-label="Search your workspace"><div className="search-overlay-input"><Search size={17}/><input ref={input} placeholder="Search your workspace…" value={query} onChange={event => setQuery(event.target.value)}/><button className="picker-icon" aria-label="Close search" onClick={onClose}><X size={15}/></button></div><div className="search-results">{results.length ? results.map(item => <button key={`${item.kind}-${item.id}`} onClick={() => onSelect(item)}><span>{item.page}</span><b>{item.title}</b><small>{item.category || item.description || 'Open record'}</small></button>) : <div className="search-empty">{query ? 'No matching records.' : 'Start typing to search tasks, events, notes, and more.'}</div>}</div><div className="search-overlay-foot">Search includes records available on this device</div></section></div>
}

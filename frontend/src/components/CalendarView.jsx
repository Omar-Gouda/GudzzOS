import { useState } from 'react'
import { CheckCircle2, ChevronLeft, ChevronRight, Circle, Pencil, Plus, Trash2 } from 'lucide-react'
import { adaptCalendarRecords } from '../lib/calendar-adapter.js'
import { localDateKey, mondayOf, monthGrid } from '../lib/calendar.js'
import ConfirmationDialog from './ui/ConfirmationDialog.jsx'

const keyFor = localDateKey

/** Unified calendar projection. Every action resolves to its original feature record. */
export default function CalendarView({ data, add, editItem, removeItem, toggleTask, reschedule }) {
  const [mode, setMode] = useState('Month')
  const [anchor, setAnchor] = useState(() => new Date())
  const [deleteTarget, setDeleteTarget] = useState(null)
  const today = keyFor(new Date())
  const start = mode === 'Week' ? mondayOf(anchor) : mode === 'Agenda' ? new Date() : new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate())
  const days = mode === 'Month' ? monthGrid(anchor.getFullYear(), anchor.getMonth()) : Array.from({ length: mode === 'Week' ? 7 : mode === 'Agenda' ? 14 : 1 }, (_, index) => { const date = new Date(start); date.setDate(start.getDate() + index); return date })
  const entries = adaptCalendarRecords(data, days)
  const heading = mode === 'Agenda' ? 'Next 14 days' : mode === 'Day'
    ? anchor.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
    : mode === 'Week'
      ? `${days[0].toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${days[6].toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`
      : anchor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  const move = direction => { const next = new Date(anchor); if (mode === 'Month') next.setMonth(next.getMonth() + direction); else next.setDate(next.getDate() + direction * (mode === 'Week' ? 7 : 1)); setAnchor(next) }
  const itemsAt = date => entries.filter(item => item.date === keyFor(date))
  const openItem = item => editItem(item.record, item.sourceType)
  const dragStart = (event, item) => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', JSON.stringify({ sourceId: item.sourceId, sourceType: item.sourceType })) }
  const dropItem = (event, date) => {
    event.preventDefault()
    try {
      const source = JSON.parse(event.dataTransfer.getData('text/plain'))
      const item = (data[source.sourceType] || []).find(record => record.id === source.sourceId)
      if (item) reschedule(item, source.sourceType, date)
    } catch { /* Ignore payloads not created by a GudzzOS calendar item. */ }
  }
  const askDelete = item => setDeleteTarget(item)
  const confirmDelete = () => { if (deleteTarget) removeItem(deleteTarget.sourceType, deleteTarget.sourceId); setDeleteTarget(null) }

  return <>
    <section className={`card calendar-view calendar-${mode.toLowerCase()}`}>
      <div className="calendar-toolbar"><div className="calendar-nav"><button className="picker-icon" aria-label="Previous" onClick={() => move(-1)}><ChevronLeft size={17}/></button><button className="picker-icon" aria-label="Next" onClick={() => move(1)}><ChevronRight size={17}/></button><h2>{heading}</h2><button className="secondary-btn" onClick={() => setAnchor(new Date())}>Today</button></div><div className="calendar-modes">{['Month', 'Week', 'Day', 'Agenda'].map(value => <button key={value} className={mode === value ? 'selected' : ''} aria-pressed={mode === value} onClick={() => setMode(value)}>{value}</button>)}</div></div>
      {mode === 'Month' && <div className="calendar-weekdays">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => <span key={day}>{day}</span>)}</div>}
      {mode === 'Agenda' ? <div className="calendar-agenda">
        {days.map(date => {
          const key = keyFor(date)
          const items = itemsAt(date)
          return <section key={key} className={`agenda-day ${key === today ? 'is-today' : ''}`}>
            <div><h3>{date.toLocaleDateString(undefined, { weekday: 'short' })}</h3><small>{date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}{key === today ? ' · Today' : ''}</small></div>
            <div className="agenda-items">
              {items.length ? items.map(item => <CalendarEntry key={item.id} item={item} onOpen={openItem} onDelete={askDelete} onToggleTask={toggleTask} onDragStart={dragStart}/>) : <span className="agenda-empty">Nothing scheduled</span>}
              <button className="add-line" onClick={() => add('events', { date: key })}><Plus size={14}/> Add on this day</button>
            </div>
          </section>
        })}
      </div> : <div className={`calendar-board ${mode.toLowerCase()}`}>
        {days.map(date => {
          const key = keyFor(date)
          const items = itemsAt(date)
          const allDay = items.filter(item => item.allDay)
          const timed = positionTimedItems(items.filter(item => !item.allDay))
          return <div key={key} className={`calendar-day ${key === today ? 'is-today' : ''} ${mode === 'Month' && date.getMonth() !== anchor.getMonth() ? 'outside-month' : ''}`} onDragOver={event => event.preventDefault()} onDrop={event => dropItem(event, key)}>
            <button className="calendar-day-number" aria-label={`Add on ${key}`} onClick={() => add('events', { date: key })}>{mode !== 'Month' && <span>{date.toLocaleDateString(undefined, { weekday: 'short' })} </span>}{date.getDate()}<Plus size={12}/></button>
            {mode === 'Month'
              ? <div className="calendar-day-items">{items.map(item => <CalendarEntry key={item.id} item={item} onOpen={openItem} onDelete={askDelete} onToggleTask={toggleTask} onDragStart={dragStart}/>)}</div>
              : <>
                <div className="calendar-all-day-items">{allDay.map(item => <CalendarEntry key={item.id} item={item} onOpen={openItem} onDelete={askDelete} onToggleTask={toggleTask} onDragStart={dragStart}/>)}</div>
                <div className="calendar-time-grid">
                  {Array.from({ length: 24 }, (_, hour) => <div className="calendar-hour" key={hour}><span>{String(hour).padStart(2, '0')}:00</span></div>)}
                  {key === today && <i className="calendar-now" style={{ top: `${(new Date().getHours() * 60 + new Date().getMinutes()) / 60 * 52}px` }} />}
                  {timed.map(item => <CalendarEntry key={item.id} item={item} timed onOpen={openItem} onDelete={askDelete} onToggleTask={toggleTask} onDragStart={dragStart}/>) }
                </div>
              </>}
          </div>
        })}
      </div>}
    </section>
    {deleteTarget && <ConfirmationDialog title={`Move “${deleteTarget.title}” to trash?`} message="It will disappear from the calendar and can be restored from Trash." confirmLabel="Move to trash" onCancel={() => setDeleteTarget(null)} onConfirm={confirmDelete}/>}
  </>
}

/** Greedy interval coloring places concurrent events into separate visible columns. */
function positionTimedItems(items) {
  const intervals = items.map(item => {
    const [hour = 0, minute = 0] = (item.time || '00:00').split(':').map(Number)
    const start = hour * 60 + minute
    const duration = Math.max(30, Math.min(1440, Number(item.record.details?.durationMinutes || item.record.durationMinutes || 60)))
    return { item, start, end: start + duration }
  }).sort((left, right) => left.start - right.start || left.end - right.end)
  const active = []
  let cluster = []
  let clusterEnd = -1
  const output = []
  const placeCluster = () => {
    if (!cluster.length) return
    const columns = Math.max(...cluster.map(value => value.column)) + 1
    cluster.forEach(value => output.push({ ...value.item, style: { top: `${value.start / 60 * 52}px`, height: `${Math.max(30, (value.end - value.start) / 60 * 52 - 3)}px`, left: `calc(${value.column * 100 / columns}% + 2px)`, width: `calc(${100 / columns}% - 4px)` } }))
    cluster = []; active.length = 0; clusterEnd = -1
  }
  for (const interval of intervals) {
    if (cluster.length && interval.start >= clusterEnd) placeCluster()
    for (let index = active.length - 1; index >= 0; index--) if (active[index].end <= interval.start) active.splice(index, 1)
    let column = 0
    while (active.some(value => value.column === column)) column++
    const positioned = { ...interval, column }
    active.push(positioned); cluster.push(positioned); clusterEnd = Math.max(clusterEnd, interval.end)
  }
  placeCluster()
  return output
}

function CalendarEntry({ item, timed = false, onOpen, onDelete, onToggleTask, onDragStart }) {
  const completed = item.sourceType === 'tasks' && item.status === 'completed'
  return <article className={`calendar-entry ${item.sourceType} ${completed ? 'completed' : ''} ${timed ? 'timed' : ''}`} style={item.style} draggable onDragStart={event => onDragStart(event, item)}>
    {item.sourceType === 'tasks' && <button className="calendar-task-toggle" aria-label={completed ? `Reopen ${item.title}` : `Complete ${item.title}`} onClick={() => onToggleTask(item.sourceId)}>{completed ? <CheckCircle2 size={13}/> : <Circle size={13}/>}</button>}
    <button className="calendar-entry-main" title={item.title} onClick={() => onOpen(item)}><b>{item.time && `${item.time} · `}{item.title}</b></button>
    <button className="calendar-entry-action" aria-label={`Edit ${item.title}`} title="Edit or reschedule" onClick={() => onOpen(item)}><Pencil size={11}/></button>
    <button className="calendar-entry-action delete" aria-label={`Delete ${item.title}`} title="Move original record to trash" onClick={() => onDelete(item)}><Trash2 size={11}/></button>
  </article>
}

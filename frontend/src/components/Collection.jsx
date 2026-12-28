import { useMemo, useState } from 'react'
import {
  Archive, Check, CheckCircle2, Circle, Ellipsis, FileText, Folder, FolderPlus, Pencil, Pin, Plus, RotateCcw,
  Star, Tag, Trash2,
} from 'lucide-react'
import { motion } from 'motion/react'
import OverflowTabs from './ui/OverflowTabs.jsx'
import CustomSelect from './ui/CustomSelect.jsx'
import { countLabel, sections, singular } from '../lib/sections.js'
import { folderCounts, noteExcerpt, NOTE_FOLDERS_KEY, notesInFolder } from '../lib/notes.js'
import { formatCurrency } from '../lib/currency.js'
import { formatDate, todayKey } from '../lib/workspace.js'
import {
  formatEstimate, isActive, isArchived, isTrashed, recordTags,
  subtaskProgress, taskMatchesSmartList,
} from '../lib/planning.js'
import {
  backlinksFor, derivedProgress, habitCheckIns, habitCompletionRate,
  habitSchedule, habitStreak, isHabitDue, linkedNotes, recordStatus, studyMinutes,
} from '../lib/growth.js'

// Only these kinds carry money / progress. Older records may have stray
// amount: 0 / progress: 0 fields from the modal — never display those.
const AMOUNT_KINDS = ['income', 'debts', 'expenses']
const PROGRESS_KINDS = ['goals', 'courses', 'projects']

export default function Collection({
  page, data, query, filter, setFilter, add, remove, archive, restore,
  editItem, toggleTask, toggleTop3, toggleHabit, togglePin, renameNoteFolder, deleteNoteFolder,
}) {
  const kind = sections[page].kind
  const list = useMemo(() => data[kind] || [], [data, kind])
  const today = todayKey()
  const [tag, setTag] = useState('')
  const [sort, setSort] = useState(() => localStorage.getItem(`gudzzos-sort-${page}`) || 'smart')
  const [bulkMode, setBulkMode] = useState(false)
  const [noteFolder, setNoteFolder] = useState('All')
  const [storedFolders, setStoredFolders] = useState(() => {
    try { return JSON.parse(localStorage.getItem(NOTE_FOLDERS_KEY) || '[]') } catch { return [] }
  })
  const [folderDraft, setFolderDraft] = useState(null) // { mode: 'new'|'rename', value }
  const saveStoredFolders = next => {
    setStoredFolders(next)
    try { localStorage.setItem(NOTE_FOLDERS_KEY, JSON.stringify(next)) } catch { /* ignore */ }
  }
  const [selected, setSelected] = useState(() => new Set())
  const tags = useMemo(
    () => [...new Set(list.filter(isActive).flatMap(recordTags))].sort(),
    [list],
  )
  const matchesFilter = item => {
    if (page === 'Tasks') return taskMatchesSmartList(item, filter, today)
    if (filter === 'Archived') return isArchived(item) && !isTrashed(item)
    if (filter === 'Trash') return isTrashed(item)
    if (!isActive(item)) return false
    if (page === 'Habits' && filter === 'Today') return isHabitDue(item, today)
    if (page === 'Notes' && filter === 'Pinned') return Boolean(item.details?.pinned)
    if (['Goals', 'Projects', 'Learning'].includes(page) && filter === 'Active') return recordStatus(item, kind) !== 'Completed'
    if (['Goals', 'Projects', 'Learning'].includes(page) && filter === 'Completed') return recordStatus(item, kind) === 'Completed'
    return true
  }
  const filteredBase = list
    .filter(item => {
      const subtasks = (item.details?.subtasks || []).map(entry => entry.title).join(' ')
      return `${item.title} ${item.description || ''} ${item.category || ''} ${recordTags(item).join(' ')} ${subtasks}`
        .toLowerCase().includes(query.toLowerCase())
    })
    .filter(matchesFilter)
    .filter(item => page !== 'Notes' || filter === 'Archived' || filter === 'Trash'
      || notesInFolder([item], noteFolder).length > 0)
    .filter(item => !tag || recordTags(item).includes(tag))
    .sort((a, b) => {
      if (page === 'Notes') return Number(Boolean(b.details?.pinned)) - Number(Boolean(a.details?.pinned))
      if (page === 'Habits') return Number(isHabitDue(b, today)) - Number(isHabitDue(a, today))
      if (['Goals', 'Projects', 'Learning'].includes(page)) {
        return String(a.date || '9999').localeCompare(String(b.date || '9999'))
      }
      if (page !== 'Tasks') return 0
      const top = Number(b.details?.top3Date === today) - Number(a.details?.top3Date === today)
      if (top) return top
      const priority = { High: 0, Normal: 1, Low: 2 }
      const byPriority = (priority[a.priority] ?? 1) - (priority[b.priority] ?? 1)
      if (byPriority) return byPriority
      return String(a.date || '9999').localeCompare(String(b.date || '9999'))
        || String(a.details?.time || '').localeCompare(String(b.details?.time || ''))
    })
  const filtered = [...filteredBase].sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title)
    if (sort === 'date') return String(a.date || '9999').localeCompare(String(b.date || '9999'))
    if (sort === 'newest') return (b.createdAt || 0) - (a.createdAt || 0)
    if (sort === 'oldest') return (a.createdAt || 0) - (b.createdAt || 0)
    return 0
  })
  const toggleSelected = id => setSelected(prev => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const bulkArchive = () => { selected.forEach(id => archive(kind, id)); setSelected(new Set()); setBulkMode(false) }
  const bulkTrash = () => { selected.forEach(id => remove(kind, id)); setSelected(new Set()); setBulkMode(false) }
  const primaryFilters = page === 'Tasks'
    ? ['All', 'Today', 'Open']
    : page === 'Habits'
      ? ['All', 'Today']
      : page === 'Notes'
        ? ['All', 'Pinned']
        : ['Goals', 'Projects', 'Learning'].includes(page)
          ? ['All', 'Active']
          : ['All']
  const overflowFilters = page === 'Tasks'
    ? ['Top 3', 'Overdue', 'Completed', 'Archived', 'Trash']
    : ['Goals', 'Projects', 'Learning'].includes(page)
      ? ['Completed', 'Archived', 'Trash']
      : ['Archived', 'Trash']
  const Icon = sections[page]?.icon || Tag

  const subtitleFor = item => {
    const subtasks = subtaskProgress(item)
    if (page === 'Habits') {
      const schedule = habitSchedule(item)
      const streak = habitStreak(item, today)
      return [
        isHabitDue(item, today) ? 'Due today' : 'Not due today',
        schedule.type === 'weekly' ? `${schedule.targetPerWeek}× per week` : `${schedule.days.length} days/week`,
        `${streak} ${schedule.type === 'weekly' ? 'week' : 'day'} streak`,
        `${habitCompletionRate(item, today)}% last 30 days`,
      ].join(' · ')
    }
    if (['Goals', 'Projects', 'Learning'].includes(page)) {
      const linkedTasks = item.details?.linkedTaskIds?.length || 0
      const linkedProjects = item.details?.linkedProjectIds?.length || 0
      const linkedNoteCount = item.details?.linkedNoteIds?.length || 0
      return [
        recordStatus(item, kind),
        item.date ? `${page === 'Goals' ? 'target' : 'deadline'} ${formatDate(item.date)}` : '',
        subtasks.total ? `${subtasks.done}/${subtasks.total} ${page === 'Goals' ? 'milestones' : page === 'Learning' ? 'lessons' : 'project tasks'}` : '',
        page === 'Learning' && studyMinutes(item) ? `${studyMinutes(item)} study minutes` : '',
        linkedTasks ? `${linkedTasks} linked task${linkedTasks === 1 ? '' : 's'}` : '',
        linkedProjects ? `${linkedProjects} linked project${linkedProjects === 1 ? '' : 's'}` : '',
        linkedNoteCount ? `${linkedNoteCount} linked note${linkedNoteCount === 1 ? '' : 's'}` : '',
        item.category || '',
      ].filter(Boolean).join(' · ') || item.description || 'Tap to add details'
    }
    if (page === 'Notes') {
      const links = linkedNotes(item, data.notes || []).length
      const backs = backlinksFor(item, data.notes || []).length
      return [
        item.details?.pinned ? 'Pinned' : '',
        item.category ? `Folder: ${item.category}` : '',
        links ? `${links} link${links === 1 ? '' : 's'}` : '',
        backs ? `${backs} backlink${backs === 1 ? '' : 's'}` : '',
        noteExcerpt(item, 140),
      ].filter(Boolean).join(' · ') || 'Tap to write'
    }
    const parts = [
      item.date ? formatDate(item.date) : '',
      item.details?.time || '',
      item.recurrence ? `repeats ${item.recurrence}` : '',
      item.details?.estimateMinutes ? formatEstimate(item.details.estimateMinutes) : '',
      subtasks.total ? `${subtasks.done}/${subtasks.total} subtasks` : '',
      page === 'Tasks' && item.priority && item.priority !== 'Normal' ? `${item.priority} priority` : '',
      item.category || '',
    ].filter(Boolean)
    return parts.join(' · ') || item.description || 'Tap to add details'
  }

  return (
    <>
      <div className="collection-toolbar">
        <OverflowTabs
          label={`${page} lists`}
          primary={primaryFilters}
          overflow={overflowFilters}
          value={filter}
          onChange={setFilter}
          counts={{ All: list.filter(isActive).length }}
        />
        <span className="result-count">{countLabel(filtered.length, page)}</span>
      </div>

      <div className="collection-controls">
        <CustomSelect
          ariaLabel="Sort records"
          value={sort}
          options={[
            { value: 'smart', label: 'Smart sort' }, { value: 'date', label: 'Date' },
            { value: 'title', label: 'Title' }, { value: 'newest', label: 'Newest' },
            { value: 'oldest', label: 'Oldest' },
          ]}
          onChange={value => { setSort(value); localStorage.setItem(`gudzzos-sort-${page}`, value) }}
        />
        <button className={`bulk-toggle ${bulkMode ? 'selected' : ''}`} aria-pressed={bulkMode} onClick={() => { setBulkMode(!bulkMode); setSelected(new Set()) }}>Select</button>
      </div>
      {bulkMode && <div className="bulk-bar"><b>{selected.size} selected</b>
        <button className="secondary-btn" disabled={!selected.size} onClick={bulkArchive}>Archive selected</button>
        <button className="secondary-btn" disabled={!selected.size} onClick={bulkTrash}>Move selected to trash</button>
        <button className="secondary-btn" onClick={() => { setBulkMode(false); setSelected(new Set()) }}>Cancel</button>
      </div>}

      {page === 'Notes' && filter !== 'Archived' && filter !== 'Trash' && (() => {
        const activeNotes = list.filter(isActive)
        const { counts, unfiled, total } = folderCounts(activeNotes, storedFolders)
        const chip = (value, label, count) => (
          <button key={value} type="button" className={noteFolder === value ? 'selected' : ''}
            aria-pressed={noteFolder === value} onClick={() => setNoteFolder(value)}>
            <Folder size={13} />{label}<span className="folder-count">{count}</span>
          </button>
        )
        return (
          <div className="note-folders" aria-label="Note folders">
            {chip('All', 'All notes', total)}
            {[...counts.entries()].map(([name, count]) => chip(name, name, count))}
            {unfiled > 0 && chip('Unfiled', 'Unfiled', unfiled)}
            <button type="button" className="note-folder-new" onClick={() => setFolderDraft({ mode: 'new', value: '' })}>
              <FolderPlus size={13} />New folder
            </button>
            {noteFolder !== 'All' && noteFolder !== 'Unfiled' && (
              <>
                <button type="button" aria-label={`Rename folder ${noteFolder}`}
                  onClick={() => setFolderDraft({ mode: 'rename', value: noteFolder })}>
                  <Pencil size={13} />Rename
                </button>
                <button type="button" aria-label={`Delete folder ${noteFolder}`}
                  onClick={() => {
                    deleteNoteFolder?.(noteFolder)
                    saveStoredFolders(storedFolders.filter(name => name.toLowerCase() !== noteFolder.toLowerCase()))
                    setNoteFolder('All')
                  }}>
                  <Trash2 size={13} />Delete folder
                </button>
              </>
            )}
            {folderDraft && (
              <form className="note-folder-form" onSubmit={event => {
                event.preventDefault()
                const name = folderDraft.value.trim()
                if (!name) return
                if (folderDraft.mode === 'rename') {
                  renameNoteFolder?.(noteFolder, name)
                  saveStoredFolders([...new Set(storedFolders.map(folder =>
                    folder.toLowerCase() === noteFolder.toLowerCase() ? name : folder))])
                  setNoteFolder(name)
                } else {
                  saveStoredFolders([...new Set([...storedFolders, name])])
                  setNoteFolder(name)
                }
                setFolderDraft(null)
              }}>
                <input autoFocus aria-label="Folder name" placeholder="Folder name" maxLength={60}
                  value={folderDraft.value} onChange={event => setFolderDraft({ ...folderDraft, value: event.target.value })} />
                <button type="submit" className="secondary-btn">{folderDraft.mode === 'rename' ? 'Rename' : 'Create folder'}</button>
                <button type="button" className="secondary-btn" onClick={() => setFolderDraft(null)}>Cancel</button>
              </form>
            )}
          </div>
        )
      })()}

      {tags.length > 0 && (
        <div className="tag-filter" aria-label="Filter by tag">
          <button className={!tag ? 'selected' : ''} onClick={() => setTag('')}>All tags</button>
          {tags.map(value => (
            <button key={value} className={tag === value ? 'selected' : ''} onClick={() => setTag(tag === value ? '' : value)}>
              #{value}
            </button>
          ))}
        </div>
      )}

      {filtered.length ? (
        <div className={page === 'Notes' ? 'notes-collection' : 'collection-list comfortable'}>
          {filtered.map(item => {
            const archived = isArchived(item) && !isTrashed(item)
            const trashed = isTrashed(item)
            const top3 = page === 'Tasks' && item.details?.top3Date === today
            return (
              <motion.article layout key={item.id} className={`record-card ${item.done ? 'is-done' : ''}`}>
                {bulkMode && <input className="record-select" type="checkbox" aria-label={`Select ${item.title}`} checked={selected.has(item.id)} onChange={() => toggleSelected(item.id)}/>}
                <div className="record-leading">
                  {page === 'Tasks' ? (
                    <button
                      className="check-btn"
                      aria-label={item.done ? `Reopen ${item.title}` : `Complete ${item.title}`}
                      onClick={() => toggleTask(item.id)}
                    >
                      {item.done ? <CheckCircle2 size={20} /> : <Circle size={20} />}
                    </button>
                  ) : page === 'Habits' && isActive(item) ? (
                    <button
                      className={`habit-check ${habitCheckIns(item).includes(today) ? 'done' : ''}`}
                      aria-label={habitCheckIns(item).includes(today) ? `Remove today's check-in for ${item.title}` : `Check in ${item.title} today`}
                      onClick={() => toggleHabit(item.id)}
                    >
                      {habitCheckIns(item).includes(today) ? <Check size={16} /> : <Circle size={20} />}
                    </button>
                  ) : (
                    <span className="record-icon"><Icon size={17} /></span>
                  )}
                </div>
                <button className="record-main" onClick={() => editItem(item)}>
                  <b title={item.title}>{item.title}</b>
                  <span>{subtitleFor(item)}</span>
                  {recordTags(item).length > 0 && (
                    <span className="record-tags">
                      {recordTags(item).map(value => <i key={value}>#{value}</i>)}
                    </span>
                  )}
                  {page === 'Habits' && (
                    <span className="habit-history" aria-label="Last seven days">
                      {Array.from({ length: 7 }, (_, index) => {
                        const date = new Date(`${today}T12:00:00`)
                        date.setDate(date.getDate() - (6 - index))
                        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
                        return <i key={key} className={habitCheckIns(item).includes(key) ? 'done' : ''} title={key}/>
                      })}
                    </span>
                  )}
                  {['Goals', 'Projects', 'Learning'].includes(page) && (
                    <span className="growth-progress">
                      <span className="progress-track"><span style={{ width: `${derivedProgress(item)}%` }}/></span>
                      <small>{derivedProgress(item)}%</small>
                    </span>
                  )}
                </button>
                {AMOUNT_KINDS.includes(kind) && item.amount !== undefined && (
                  <strong className="record-amount">{formatCurrency(item.amount)}</strong>
                )}
                {PROGRESS_KINDS.includes(kind) && (
                  <span className="record-progress">{derivedProgress(item)}%</span>
                )}
                <div className="record-actions">
                  {page === 'Tasks' && isActive(item) && !item.done && (
                    <button
                      className={top3 ? 'top3-active' : ''}
                      title={top3 ? 'Remove from Top 3' : 'Add to Top 3'}
                      aria-label={top3 ? `Remove ${item.title} from Top 3` : `Add ${item.title} to Top 3`}
                      onClick={() => toggleTop3(item.id)}
                    >
                      <Star size={15} fill={top3 ? 'currentColor' : 'none'} />
                    </button>
                  )}
                  {page === 'Notes' && isActive(item) && (
                    <button
                      className={item.details?.pinned ? 'top3-active' : ''}
                      title={item.details?.pinned ? 'Unpin note' : 'Pin note'}
                      aria-label={item.details?.pinned ? `Unpin ${item.title}` : `Pin ${item.title}`}
                      onClick={() => togglePin(kind, item.id)}
                    ><Pin size={15} fill={item.details?.pinned ? 'currentColor' : 'none'}/></button>
                  )}
                  {(archived || trashed) ? (
                    <button title="Restore" aria-label={`Restore ${item.title}`} onClick={() => restore(kind, item.id)}>
                      <RotateCcw size={15} />
                    </button>
                  ) : (
                    <button title="Archive" aria-label={`Archive ${item.title}`} onClick={() => archive(kind, item.id)}>
                      <Archive size={15} />
                    </button>
                  )}
                  <button title="Edit" aria-label={`Edit ${item.title}`} onClick={() => editItem(item)}>
                    <Ellipsis size={17} />
                  </button>
                  <button
                    title={trashed ? 'Delete permanently' : 'Move to trash'}
                    aria-label={trashed ? `Permanently delete ${item.title}` : `Move ${item.title} to trash`}
                    onClick={() => remove(kind, item.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </motion.article>
            )
          })}
        </div>
      ) : (
        <div className="empty large-empty">
          <span className="empty-mark"><FileText size={17} /></span>
          <b>{query || tag ? 'No matches found' : `Your ${page.toLowerCase()} space is ready.`}</b>
          <span>{query || tag ? 'Try a different search or tag.' : 'Add your first one and it will live here.'}</span>
          {!query && !tag && filter !== 'Archived' && filter !== 'Trash' && (
            <button className="primary-btn" onClick={() => add(kind, page === 'Notes' && noteFolder !== 'All' && noteFolder !== 'Unfiled' ? { folder: noteFolder } : {})}>
              <Plus size={15} />Create {singular(page)}
            </button>
          )}
        </div>
      )}
    </>
  )
}

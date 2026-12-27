import { useMemo, useState } from 'react'
import {
  Archive, CheckCircle2, Circle, Ellipsis, FileText, Plus, RotateCcw,
  Star, Tag, Trash2,
} from 'lucide-react'
import { motion } from 'motion/react'
import { countLabel, sections, singular } from '../lib/sections.js'
import { formatCurrency } from '../lib/currency.js'
import { formatDate, todayKey } from '../lib/workspace.js'
import {
  formatEstimate, isActive, isArchived, isTrashed, recordTags,
  subtaskProgress, taskMatchesSmartList,
} from '../lib/planning.js'

// Only these kinds carry money / progress. Older records may have stray
// amount: 0 / progress: 0 fields from the modal — never display those.
const AMOUNT_KINDS = ['income', 'debts', 'expenses']
const PROGRESS_KINDS = ['goals', 'courses', 'projects']

export default function Collection({
  page, data, query, filter, setFilter, add, remove, archive, restore,
  editItem, toggleTask, toggleTop3,
}) {
  const kind = sections[page].kind
  const list = useMemo(() => data[kind] || [], [data, kind])
  const today = todayKey()
  const [tag, setTag] = useState('')
  const tags = useMemo(
    () => [...new Set(list.filter(isActive).flatMap(recordTags))].sort(),
    [list],
  )
  const matchesFilter = item => {
    if (page === 'Tasks') return taskMatchesSmartList(item, filter, today)
    if (filter === 'Archived') return isArchived(item) && !isTrashed(item)
    if (filter === 'Trash') return isTrashed(item)
    return isActive(item)
  }
  const filtered = list
    .filter(item => {
      const subtasks = (item.details?.subtasks || []).map(entry => entry.title).join(' ')
      return `${item.title} ${item.description || ''} ${item.category || ''} ${recordTags(item).join(' ')} ${subtasks}`
        .toLowerCase().includes(query.toLowerCase())
    })
    .filter(matchesFilter)
    .filter(item => !tag || recordTags(item).includes(tag))
    .sort((a, b) => {
      if (page !== 'Tasks') return 0
      const top = Number(b.details?.top3Date === today) - Number(a.details?.top3Date === today)
      if (top) return top
      const priority = { High: 0, Normal: 1, Low: 2 }
      const byPriority = (priority[a.priority] ?? 1) - (priority[b.priority] ?? 1)
      if (byPriority) return byPriority
      return String(a.date || '9999').localeCompare(String(b.date || '9999'))
        || String(a.details?.time || '').localeCompare(String(b.details?.time || ''))
    })
  const filters = page === 'Tasks'
    ? ['Today', 'Top 3', 'Overdue', 'Open', 'All', 'Completed', 'Archived', 'Trash']
    : ['All', 'Archived', 'Trash']
  const Icon = sections[page]?.icon || Tag

  const subtitleFor = item => {
    const subtasks = subtaskProgress(item)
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
        <div className="filter-tabs" aria-label={`${page} smart lists`}>
          {filters.map(f => (
            <button key={f} className={filter === f ? 'selected' : ''} onClick={() => setFilter(f)}>
              {f}{f === 'All' && <small>{list.filter(isActive).length}</small>}
            </button>
          ))}
        </div>
        <span className="result-count">{countLabel(filtered.length, page)}</span>
      </div>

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
        <div className={page === 'Notes' ? 'notes-collection' : 'collection-list'}>
          {filtered.map(item => {
            const archived = isArchived(item) && !isTrashed(item)
            const trashed = isTrashed(item)
            const top3 = page === 'Tasks' && item.details?.top3Date === today
            return (
              <motion.article layout key={item.id} className={`record-card ${item.done ? 'is-done' : ''}`}>
                <div className="record-leading">
                  {page === 'Tasks' ? (
                    <button
                      className="check-btn"
                      aria-label={item.done ? `Reopen ${item.title}` : `Complete ${item.title}`}
                      onClick={() => toggleTask(item.id)}
                    >
                      {item.done ? <CheckCircle2 size={20} /> : <Circle size={20} />}
                    </button>
                  ) : (
                    <span className="record-icon"><Icon size={17} /></span>
                  )}
                </div>
                <button className="record-main" onClick={() => editItem(item)}>
                  <b>{item.title}</b>
                  <span>{subtitleFor(item)}</span>
                  {recordTags(item).length > 0 && (
                    <span className="record-tags">
                      {recordTags(item).map(value => <i key={value}>#{value}</i>)}
                    </span>
                  )}
                </button>
                {AMOUNT_KINDS.includes(kind) && item.amount !== undefined && (
                  <strong className="record-amount">{formatCurrency(item.amount)}</strong>
                )}
                {PROGRESS_KINDS.includes(kind) && item.progress !== undefined && (
                  <span className="record-progress">{item.progress}%</span>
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
            <button className="primary-btn" onClick={() => add(kind)}>
              <Plus size={15} />Create {singular(page)}
            </button>
          )}
        </div>
      )}
    </>
  )
}

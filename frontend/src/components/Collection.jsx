import { CheckCircle2, Circle, Ellipsis, FileText, Plus, Tag, Trash2 } from 'lucide-react'
import { motion } from 'motion/react'
import { countLabel, sections, singular } from '../lib/sections.js'
import { formatCurrency } from '../lib/currency.js'
import { formatDate, todayKey } from '../lib/workspace.js'

// Only these kinds carry money / progress. Older records may have stray
// amount: 0 / progress: 0 fields from the modal — never display those.
const AMOUNT_KINDS = ['income', 'debts', 'expenses']
const PROGRESS_KINDS = ['goals', 'courses', 'projects']

export default function Collection({ page, data, query, filter, setFilter, add, remove, editItem, toggleTask }) {
  const kind = sections[page].kind
  const list = data[kind] || []
  const today = todayKey()
  const filtered = list
    .filter(item => `${item.title} ${item.description || ''} ${item.category || ''}`
      .toLowerCase().includes(query.toLowerCase()))
    .filter(item => page !== 'Tasks' || filter === 'All'
      || (filter === 'Completed' ? item.done
        : filter === 'Open' ? !item.done
        : filter === 'Overdue' ? !item.done && item.date && item.date < today
        : !item.done && (!item.date || item.date === today)))
  const filters = page === 'Tasks' ? ['All', 'Today', 'Open', 'Completed', 'Overdue'] : ['All']
  const Icon = sections[page]?.icon || Tag

  const subtitleFor = item =>
    item.description || item.category
    || (page === 'Tasks' ? (item.date ? formatDate(item.date) : 'Personal') : 'Tap to add details')

  return (
    <>
      <div className="collection-toolbar">
        <div className="filter-tabs">
          {filters.map(f => (
            <button key={f} className={filter === f ? 'selected' : ''} onClick={() => setFilter(f)}>
              {f}{f === 'All' && <small>{list.length}</small>}
            </button>
          ))}
        </div>
        <span className="result-count">{countLabel(filtered.length, page)}</span>
      </div>

      {filtered.length ? (
        <div className={page === 'Notes' ? 'notes-collection' : 'collection-list'}>
          {filtered.map(item => (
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
              </button>
              {AMOUNT_KINDS.includes(kind) && item.amount !== undefined && (
                <strong className="record-amount">{formatCurrency(item.amount)}</strong>
              )}
              {PROGRESS_KINDS.includes(kind) && item.progress !== undefined && (
                <span className="record-progress">{item.progress}%</span>
              )}
              <div className="record-actions">
                <button title="Edit" aria-label={`Edit ${item.title}`} onClick={() => editItem(item)}>
                  <Ellipsis size={17} />
                </button>
                <button title="Delete" aria-label={`Delete ${item.title}`} onClick={() => remove(kind, item.id)}>
                  <Trash2 size={15} />
                </button>
              </div>
            </motion.article>
          ))}
        </div>
      ) : (
        <div className="empty large-empty">
          <span className="empty-mark"><FileText size={17} /></span>
          <b>{query ? 'No matches found' : `Your ${page.toLowerCase()} space is ready.`}</b>
          <span>{query ? 'Try a different search.' : 'Add your first one and it will live here.'}</span>
          {!query && (
            <button className="primary-btn" onClick={() => add(kind)}>
              <Plus size={15} />Create {singular(page)}
            </button>
          )}
        </div>
      )}
    </>
  )
}

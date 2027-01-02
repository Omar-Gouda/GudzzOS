import { Suspense, lazy, startTransition, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, Plus, X } from 'lucide-react'
import './App.css'
import './styles/refinements.css'
import './styles/ui-primitives.css'
import './styles/glass.css'
import './styles/planning.css'
import './styles/growth.css'
import './styles/finance-bundle.css'
import './styles/ui-ux.css'
import { useWorkspace } from './hooks/useWorkspace.js'
import { sections, singular, subtitle } from './lib/sections.js'
import { getCurrency } from './lib/currency.js'
import { getUsername, setUsername as saveUsername } from './lib/greeting.js'
import { todayKey } from './lib/workspace.js'
import { monthSummary } from './lib/finance.js'
import { activeWorkspace, isTrashed } from './lib/planning.js'
import SideDock from './components/navigations/SideDock.jsx'
import TopBar from './components/layout/TopBar.jsx'
import MobileNav from './components/layout/MobileNav.jsx'
import Dashboard from './components/Dashboard.jsx'
import Collection from './components/Collection.jsx'
import CalendarView from './components/CalendarView.jsx'
import SearchOverlay from './components/SearchOverlay.jsx'
import SettingsPage from './pages/SettingsPage.jsx'
import ItemModal from './components/ui/ItemModal.jsx'
import NoteReader from './components/NoteReader.jsx'
import { NOTE_FOLDERS_KEY, noteFolders } from './lib/notes.js'
import { BANK_IMPORT_FRAGMENT_PREFIX, decodeBankImportFragment } from './lib/bankMessages.js'
import { useBankAutoSync } from './hooks/useBankAutoSync.js'
import ConfirmationDialog from './components/ui/ConfirmationDialog.jsx'
import { InitialLoader, InlineLoader } from './components/ui/Loader.jsx'

const FinanceAnalytics = lazy(() => import('./components/FinanceAnalytics.jsx'))

/**
 * Composition only: page routing, modal/search state, and layout.
 * Data, persistence, sync, and auth live in hooks/useWorkspace.js;
 * pages live in components/ and pages/.
 */
export default function App() {
  const workspace = useWorkspace()
  const { data, ready, toast } = workspace

  const [page, setPage] = useState(() => {
    if (location.hash.startsWith(BANK_IMPORT_FRAGMENT_PREFIX)) return 'Finance'
    const requested = new URLSearchParams(location.search).get('page')
    return sections[requested] ? requested : 'Home'
  })
  const [modal, setModal] = useState(false)
  const [edit, setEdit] = useState(null)
  const [pendingDelete, setPendingDelete] = useState(null)
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [filter, setFilter] = useState('All')
  const [dark, setDark] = useState(() => localStorage.getItem('gudzzos-dark') === '1')
  const [dialOpen, setDialOpen] = useState(false)
  const [dialIdle, setDialIdle] = useState(false)
  const [currency, setCurrencyState] = useState(getCurrency)
  const [username, setUsernameState] = useState(getUsername)
  const [noteView, setNoteView] = useState(null) // { note|null, folder }
  const bankImportHandledRef = useRef(false)
  const bankAutoSync = useBankAutoSync({ ready, importBankTransactions: workspace.importBankTransactions })
  const changeUsername = value => setUsernameState(saveUsername(value))

  useEffect(() => {
    localStorage.setItem('gudzzos-dark', dark ? '1' : '0')
    document.documentElement.classList.toggle('gudzzos-dark', dark)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#171717' : '#f5f5f5')
  }, [dark])

  const config = sections[page]
  const navigate = name => {
    setPage(name)
    const remembered = localStorage.getItem(`gudzzos-filter-${name}`)
    setFilter(remembered || 'All')
    setDialOpen(false)
  }
  const changeFilter = value => {
    setFilter(value)
    localStorage.setItem(`gudzzos-filter-${page}`, value)
  }
  const startAdd = (kind = config.kind, initialValues = {}) => {
    if (kind === 'notes') { setNoteView({ note: null, folder: initialValues.folder || '' }); return }
    setEdit({ kind, initialValues })
    setModal(true)
  }
  const startEdit = (kind, item) => {
    if (kind === 'notes') { setNoteView({ note: item }); return }
    setEdit({ kind, item }); setModal(true)
  }

  // Keyboard shortcuts: Ctrl/Cmd+K search, Alt+N new task, Alt+E event,
  // Alt+H/T/C/F navigate. Plain N also creates a task when not typing.
  useEffect(() => {
    const shortcut = event => {
      const target = event.target
      const typing = target instanceof HTMLElement
        && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setSearchOpen(true)
        return
      }
      if (typing || modal || searchOpen) return
      const key = event.key.toLowerCase()
      if (event.altKey && key === 'n') { event.preventDefault(); startAdd('tasks') }
      else if (event.altKey && key === 'e') { event.preventDefault(); startAdd('events') }
      else if (event.altKey && key === 'h') { event.preventDefault(); navigate('Home') }
      else if (event.altKey && key === 't') { event.preventDefault(); navigate('Tasks') }
      else if (event.altKey && key === 'c') { event.preventDefault(); navigate('Calendar') }
      else if (event.altKey && key === 'f') { event.preventDefault(); navigate('Finance') }
      else if (!event.altKey && !event.ctrlKey && !event.metaKey && key === 'n') {
        event.preventDefault()
        startAdd('tasks')
      }
    }
    addEventListener('keydown', shortcut)
    return () => removeEventListener('keydown', shortcut)
  })

  // The + dial tucks into the corner when unused.
  useEffect(() => {
    if (dialOpen) return undefined
    const timer = setTimeout(() => setDialIdle(true), 4000)
    return () => clearTimeout(timer)
  }, [dialOpen, page])

  // Reveal the scrollbar only while scrolling.
  useEffect(() => {
    let timer
    const reveal = () => {
      document.documentElement.classList.add('scrolling')
      clearTimeout(timer)
      timer = setTimeout(() => document.documentElement.classList.remove('scrolling'), 750)
    }
    addEventListener('scroll', reveal, { passive: true, capture: true })
    return () => {
      removeEventListener('scroll', reveal, true)
      clearTimeout(timer)
      document.documentElement.classList.remove('scrolling')
    }
  }, [])

  // Bank SMS bridge handoff: the native side sends parsed transactions only
  // in the URL fragment. Clear it before importing so financial details do
  // not linger in the address bar/history, then land in Finance.
  useEffect(() => {
    if (!ready || bankImportHandledRef.current) return
    if (!location.hash.startsWith(BANK_IMPORT_FRAGMENT_PREFIX)) return
    bankImportHandledRef.current = true
    const hash = location.hash
    history.replaceState(null, '', `${location.pathname}${location.search}`)
    try {
      workspace.importBankTransactions(decodeBankImportFragment(hash) || [])
    } catch (error) {
      workspace.setToast(error.message || 'Bank import could not be read')
    }
    // Import is stable enough for this one-shot handoff; the ref
    // prevents duplicate handling if effects re-run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready])

  // Translate notification deep links (?recordId=…) once records are loaded.
  useEffect(() => {
    if (!ready) return
    const params = new URLSearchParams(location.search)
    const recordId = params.get('recordId')
    if (!recordId) return
    for (const [kind, rows] of Object.entries(data)) {
      const item = rows.find(row => row.id === recordId)
      if (!item) continue
      const destination = { events: 'Calendar', reminders: 'Reminders', tasks: 'Tasks' }[kind]
      if (destination) {
        startTransition(() => { setPage(destination); setEdit({ kind, item }); setModal(true) })
      }
      params.delete('recordId')
      const queryString = params.toString()
      history.replaceState(null, '', `${location.pathname}${queryString ? `?${queryString}` : ''}${location.hash}`)
      break
    }
  }, [data, ready])

  // Dashboard derivations.
  const activeData = useMemo(() => activeWorkspace(data), [data])
  const allTasks = activeData.tasks || []
  const doneCount = allTasks.filter(t => t.done).length
  const summary = monthSummary(activeData, todayKey().slice(0, 7))
  const priorityRank = { High: 0, Normal: 1, Low: 2 }
  const todayTasks = allTasks
    .filter(t => !t.done && (!t.date || t.date <= todayKey()))
    .sort((a, b) =>
      Number(b.details?.top3Date === todayKey()) - Number(a.details?.top3Date === todayKey())
      || (priorityRank[a.priority] ?? 1) - (priorityRank[b.priority] ?? 1)
      || String(a.date || '9999').localeCompare(String(b.date || '9999'))
      || String(a.details?.time || '').localeCompare(String(b.details?.time || '')))
    .slice(0, 8)
  const upcoming = [...activeData.events, ...activeData.reminders]
    .filter(x => x.date >= todayKey())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 4)
  const chartData = useMemo(() => {
    const keys = [...Array(6)].map((_, i) => {
      const d = new Date()
      d.setMonth(d.getMonth() - 5 + i)
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    })
    const totalFor = (rows, key) =>
      rows.filter(x => (x.date || '').startsWith(key)).reduce((s, x) => s + Number(x.amount || 0), 0)
    return keys.map(k => ({
      month: new Date(`${k}-02`).toLocaleDateString(undefined, { month: 'short' }),
      income: totalFor(activeData.income, k),
      expenses: totalFor(activeData.expenses, k),
    }))
  }, [activeData.income, activeData.expenses])

  if (!ready) {
    return <div className={`shell ${dark ? 'dark' : ''}`}><InitialLoader /></div>
  }

  return (
    <div className={`shell ${dark ? 'dark' : ''}`}>
      <SideDock page={page} onNavigate={navigate} taskCount={allTasks.filter(t => !t.done).length} />
      <main className="main">
        <TopBar
          username={username} sync={workspace.sync} online={workspace.online} dark={dark}
          onToggleDark={() => setDark(!dark)} onSearch={() => setSearchOpen(true)}
        />
        <div className="page-wrap">
          <AnimatePresence mode="wait">
            <motion.div
              key={`${page}-${currency}`}
              initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -5 }} transition={{ duration: 0.18 }}
            >
              <div className="page-heading">
                <div>
                  <div className="eyebrow">{config.eyebrow}</div>
                  <h1>{page === 'Home'
                    ? <span className="hand-headline">A good day starts here.</span>
                    : config.title}</h1>
                  <p>{page === 'Home'
                    ? new Date().toLocaleDateString(undefined, {
                        weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
                      })
                    : subtitle(page)}</p>
                </div>
                {page !== 'Settings' && page !== 'Finance' && (
                  <button className="primary-btn page-new-btn" onClick={() => startAdd(page === 'Home' ? 'tasks' : config.kind)}>
                    <Plus size={16} />{page === 'Home' ? 'Quick add' : `New ${singular(page)}`}
                  </button>
                )}
              </div>

              {page === 'Home' ? (
                <Dashboard
                  data={activeData} todayTasks={todayTasks} doneCount={doneCount} upcoming={upcoming}
                  income={summary.expectedIncome} debts={summary.monthlyDebts}
                  expenses={summary.dailyExpenses} available={summary.available}
                  chartData={chartData} add={startAdd} toggleTask={workspace.toggleTask}
                  toggleTop3={workspace.toggleTop3} rolloverOverdue={workspace.rolloverOverdue}
                  quickCapture={workspace.quickCapture} editTask={task => startEdit('tasks', task)}
                  toggleHabit={workspace.toggleHabit} editItem={startEdit}
                  navigate={navigate}
                />
              ) : page === 'Calendar' ? (
                <CalendarView
                  data={activeData} add={startAdd}
                  editItem={(item, kind) => startEdit(kind, item)}
                  removeItem={workspace.removeItem} toggleTask={workspace.toggleTask}
                  reschedule={workspace.rescheduleItem}
                />
              ) : page === 'Finance' ? (
                <Suspense fallback={<InlineLoader label="Loading finance" />}>
                  <FinanceAnalytics
                    data={activeData} add={startAdd} remove={workspace.removeItem}
                    editItem={item => startEdit(item.kind, item)} setToast={workspace.setToast}
                    importFinance={workspace.importFinance} importBankTransactions={workspace.importBankTransactions}
                    assignBankCard={workspace.assignBankCard} assignBankCardGroup={workspace.assignBankCardGroup}
                    cleanupSuspectBankImports={workspace.cleanupSuspectBankImports} bankAutoSync={bankAutoSync}
                  />
                </Suspense>
              ) : page === 'Settings' ? (
                <SettingsPage
                  dark={dark} setDark={setDark} data={data} setToast={workspace.setToast}
                  currency={currency} onCurrencyChange={setCurrencyState}
                  username={username} onUsernameChange={changeUsername}
                  user={workspace.user} authReady={workspace.authReady} online={workspace.online}
                  sync={workspace.sync} pendingCount={workspace.pendingCount}
                  onSignIn={workspace.signIn} onSignOut={workspace.signOut}
                  onMerge={workspace.mergeLocalToServer}
                />
              ) : (
                <Collection
                  page={page} data={data} query={query} filter={filter} setFilter={changeFilter}
                  add={startAdd} remove={workspace.removeItem}
                  archive={workspace.archiveItem} restore={workspace.restoreItem}
                  editItem={item => startEdit(config.kind, item)}
                  toggleTask={workspace.toggleTask} toggleTop3={workspace.toggleTop3}
                  toggleHabit={workspace.toggleHabit} togglePin={workspace.togglePin}
                  renameNoteFolder={workspace.renameNoteFolder} deleteNoteFolder={workspace.deleteNoteFolder}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      {!modal && !searchOpen && !noteView && (
        <>
          {dialOpen && <button className="speed-dial-backdrop" aria-label="Close quick actions" onClick={() => setDialOpen(false)} />}
          <div className={`speed-dial ${dialOpen ? 'open' : ''} ${dialIdle && !dialOpen ? 'idle' : ''}`}>
            {dialOpen && (
              <div className="orbit-ring" aria-hidden="true">
                <span className="orbit-circle inner" />
                <span className="orbit-circle outer" />
              </div>
            )}
            {dialOpen && [['tasks', 'Task'], ['events', 'Event'], ['reminders', 'Reminder'], ['notes', 'Note']].map(([kind, label], index) => {
              const Icon = sections[{ tasks: 'Tasks', events: 'Calendar', reminders: 'Reminders', notes: 'Notes' }[kind]].icon
              return (
                <button
                  key={kind}
                  className="orbit-btn inner"
                  style={{ '--angle': `${index * 90}deg`, '--delay': `${index * 45}ms` }}
                  onClick={() => { setDialOpen(false); startAdd(kind) }}
                >
                  <Icon size={15} />{label}
                </button>
              )
            })}
            {dialOpen && ['Finance', 'Learning', 'Goals', 'Habits', 'Projects', 'Settings'].map((name, index) => {
              const Icon = sections[name].icon
              return (
                <button
                  key={name}
                  className={`orbit-btn outer ${page === name ? 'active' : ''}`}
                  style={{ '--angle': `${index * 60}deg`, '--delay': `${120 + index * 45}ms` }}
                  onClick={() => navigate(name)}
                >
                  <Icon size={15} />{name}
                </button>
              )
            })}
            <button
              className="mobile-quick-add"
              aria-label={dialOpen ? 'Close quick actions' : 'Open quick actions'}
              aria-expanded={dialOpen}
              onClick={() => { setDialIdle(false); setDialOpen(value => !value) }}
            >
              {dialOpen ? <X size={22} /> : <Plus size={22} />}
            </button>
          </div>
        </>
      )}
      <MobileNav page={page} onNavigate={navigate} />

      {searchOpen && (
        <SearchOverlay
          data={activeData} query={query} setQuery={setQuery}
          onClose={() => setSearchOpen(false)}
          onSelect={item => {
            setPage(item.page)
            startEdit(item.kind, item)
            setSearchOpen(false)
            setQuery('')
          }}
          onAction={action => {
            setSearchOpen(false)
            setQuery('')
            if (action.type === 'add') startAdd(action.kind)
            else if (action.type === 'navigate') navigate(action.page)
            else if (action.type === 'rollover') workspace.rolloverOverdue()
          }}
        />
      )}

      <AnimatePresence>
        {modal && (
          <ItemModal
            key={`${edit?.kind}-${edit?.item?.id || 'new'}`}
            kind={edit?.kind || config.kind}
            item={edit?.item}
            initialValues={edit?.initialValues}
            data={activeData}
            onClose={() => { setModal(false); setEdit(null) }}
            onDelete={(kind, item) => setPendingDelete({ kind, item })}
            onSave={item => {
              workspace.saveItem(edit?.kind || config.kind, item, edit?.item?.id)
              setModal(false)
              setEdit(null)
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {noteView && (
          <NoteReader
            key={noteView.note?.id || 'new-note'}
            note={noteView.note ? (data.notes.find(row => row.id === noteView.note.id) || noteView.note) : null}
            folders={noteFolders(data.notes, JSON.parse(localStorage.getItem(NOTE_FOLDERS_KEY) || '[]'))}
            allNotes={data.notes}
            initialFolder={noteView.folder || ''}
            onClose={() => setNoteView(null)}
            onOpenNote={linked => setNoteView({ note: linked })}
            onDelete={item => setPendingDelete({ kind: 'notes', item })}
            onSave={(fields, id) => {
              const record = workspace.saveItem('notes', fields, id)
              if (!id && record) setNoteView({ note: record })
            }}
          />
        )}
      </AnimatePresence>

      {pendingDelete && (
        <ConfirmationDialog
          title={isTrashed(pendingDelete.item) ? `Permanently delete “${pendingDelete.item.title}”?` : `Move “${pendingDelete.item.title}” to trash?`}
          message={isTrashed(pendingDelete.item) ? 'This permanently deletes the record. You can undo immediately after.' : 'It can be restored later from Trash.'}
          confirmLabel={isTrashed(pendingDelete.item) ? 'Delete permanently' : 'Move to trash'}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            workspace.removeItem(pendingDelete.kind, pendingDelete.item.id)
            setPendingDelete(null)
            setModal(false)
            setEdit(null)
            setNoteView(null)
          }}
        />
      )}

      <AnimatePresence>
        {toast && (
          <motion.div
            className="toast" role="status"
            initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}
          >
            <Check size={15} /><span>{toast.message}</span>{toast.onUndo && <button className="toast-undo" onClick={toast.onUndo}>Undo</button>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

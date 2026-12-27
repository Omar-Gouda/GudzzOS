import { Suspense, lazy, startTransition, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Check, Plus } from 'lucide-react'
import './App.css'
import './styles/refinements.css'
import './styles/ui-primitives.css'
import './styles/glass.css'
import { useWorkspace } from './hooks/useWorkspace.js'
import { sections, singular, subtitle } from './lib/sections.js'
import { getCurrency } from './lib/currency.js'
import { todayKey } from './lib/workspace.js'
import { monthSummary } from './lib/finance.js'
import SideDock from './components/navigations/SideDock.jsx'
import TopBar from './components/layout/TopBar.jsx'
import MobileNav from './components/layout/MobileNav.jsx'
import Dashboard from './components/Dashboard.jsx'
import Collection from './components/Collection.jsx'
import CalendarView from './components/CalendarView.jsx'
import SearchOverlay from './components/SearchOverlay.jsx'
import SettingsPage from './pages/SettingsPage.jsx'
import ItemModal from './components/ui/ItemModal.jsx'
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
    const requested = new URLSearchParams(location.search).get('page')
    return sections[requested] ? requested : 'Home'
  })
  const [modal, setModal] = useState(false)
  const [edit, setEdit] = useState(null)
  const [pendingDelete, setPendingDelete] = useState(null)
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [filter, setFilter] = useState('All')
  const [dark, setDark] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [currency, setCurrencyState] = useState(getCurrency)

  const config = sections[page]
  const navigate = name => { setPage(name); setFilter('All'); setMoreOpen(false) }
  const startAdd = (kind = config.kind, initialValues = {}) => {
    setEdit({ kind, initialValues })
    setModal(true)
  }
  const startEdit = (kind, item) => { setEdit({ kind, item }); setModal(true) }

  // Ctrl/Cmd+K opens search.
  useEffect(() => {
    const shortcut = event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setSearchOpen(true)
      }
    }
    addEventListener('keydown', shortcut)
    return () => removeEventListener('keydown', shortcut)
  }, [])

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
  const allTasks = data.tasks || []
  const doneCount = allTasks.filter(t => t.done).length
  const summary = monthSummary(data, todayKey().slice(0, 7))
  const todayTasks = allTasks.filter(t => !t.done && (!t.date || t.date <= todayKey())).slice(0, 5)
  const upcoming = [...data.events, ...data.reminders]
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
      income: totalFor(data.income, k),
      expenses: totalFor(data.expenses, k),
    }))
  }, [data.income, data.expenses])

  if (!ready) {
    return <div className={`shell ${dark ? 'dark' : ''}`}><InitialLoader /></div>
  }

  return (
    <div className={`shell ${dark ? 'dark' : ''}`}>
      <SideDock page={page} onNavigate={navigate} taskCount={allTasks.filter(t => !t.done).length} />
      <main className="main">
        <TopBar
          page={page} sync={workspace.sync} online={workspace.online} dark={dark}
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
                {page !== 'Settings' && (
                  <button className="primary-btn" onClick={() => startAdd(page === 'Home' ? 'tasks' : config.kind)}>
                    <Plus size={16} />{page === 'Home' ? 'Quick add' : `New ${singular(page)}`}
                  </button>
                )}
              </div>

              {page === 'Home' ? (
                <Dashboard
                  data={data} todayTasks={todayTasks} doneCount={doneCount} upcoming={upcoming}
                  income={summary.expectedIncome} debts={summary.monthlyDebts}
                  expenses={summary.dailyExpenses} available={summary.available}
                  chartData={chartData} add={startAdd} toggleTask={workspace.toggleTask}
                  navigate={navigate}
                />
              ) : page === 'Calendar' ? (
                <CalendarView
                  data={data} add={startAdd}
                  editItem={(item, kind) => startEdit(kind, item)}
                  removeItem={workspace.removeItem} toggleTask={workspace.toggleTask}
                  reschedule={workspace.rescheduleItem}
                />
              ) : page === 'Finance' ? (
                <Suspense fallback={<InlineLoader label="Loading finance" />}>
                  <FinanceAnalytics
                    data={data} add={startAdd} remove={workspace.removeItem}
                    editItem={item => startEdit(item.kind, item)} setToast={workspace.setToast}
                  />
                </Suspense>
              ) : page === 'Settings' ? (
                <SettingsPage
                  dark={dark} setDark={setDark} data={data} setToast={workspace.setToast}
                  currency={currency} onCurrencyChange={setCurrencyState}
                  user={workspace.user} authReady={workspace.authReady} online={workspace.online}
                  sync={workspace.sync} pendingCount={workspace.pendingCount}
                  onSignIn={workspace.signIn} onSignOut={workspace.signOut}
                  onMerge={workspace.mergeLocalToServer} onGoogleEventId={workspace.setGoogleEventId}
                />
              ) : (
                <Collection
                  page={page} data={data} query={query} filter={filter} setFilter={setFilter}
                  add={startAdd} remove={workspace.removeItem}
                  editItem={item => startEdit(config.kind, item)}
                  toggleTask={workspace.toggleTask}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      <MobileNav
        page={page} moreOpen={moreOpen}
        onNavigate={navigate} onToggleMore={() => setMoreOpen(v => !v)}
      />

      {searchOpen && (
        <SearchOverlay
          data={data} query={query} setQuery={setQuery}
          onClose={() => setSearchOpen(false)}
          onSelect={item => {
            setPage(item.page)
            startEdit(item.kind, item)
            setSearchOpen(false)
            setQuery('')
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

      {pendingDelete && (
        <ConfirmationDialog
          title={`Delete “${pendingDelete.item.title}”?`}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            workspace.removeItem(pendingDelete.kind, pendingDelete.item.id)
            setPendingDelete(null)
            setModal(false)
            setEdit(null)
          }}
        />
      )}

      <AnimatePresence>
        {toast && (
          <motion.div
            className="toast" role="status"
            initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}
          >
            <Check size={15} />{toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

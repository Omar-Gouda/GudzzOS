import { Suspense, lazy, useState } from 'react'
import { formatCurrency } from '../lib/currency.js'
import {
  ArrowUpRight, CalendarDays, Check, Circle, BookOpen, CreditCard,
  Plus, RotateCcw, Star,
} from 'lucide-react'
const DashboardTrend = lazy(() => import('./DashboardTrend.jsx'))
import { Empty } from './Empty.jsx'
import { formatEstimate, isActive, recordTags, subtaskProgress } from '../lib/planning.js'
import { derivedProgress, habitCheckIns, habitStreak, isHabitDue, recordStatus } from '../lib/growth.js'
import { todayKey } from '../lib/workspace.js'

const formatDate = date => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export default function Dashboard({
  data, todayTasks, doneCount, upcoming, income, debts, expenses, available,
  chartData, add, toggleTask, toggleTop3, rolloverOverdue, quickCapture,
  editTask, navigate, toggleHabit, editItem,
}) {
  const [capture, setCapture] = useState('')
  const [captureOpen, setCaptureOpen] = useState(false)
  const [widgetsCollapsed, setWidgetsCollapsed] = useState(() => localStorage.getItem('gudzzos-home-widgets') === 'collapsed')
  const today = todayKey()
  const activeTasks = (data.tasks || []).filter(isActive)
  const top3 = activeTasks.filter(task => !task.done && task.details?.top3Date === today)
  const overdue = activeTasks.filter(task => !task.done && task.date && task.date < today)
  const plannedMinutes = todayTasks.reduce(
    (sum, task) => sum + Number(task.details?.estimateMinutes || 0), 0,
  )
  const timeBlocks = todayTasks
    .filter(task => task.details?.time)
    .sort((a, b) => a.details.time.localeCompare(b.details.time))

  const submitCapture = event => {
    event.preventDefault()
    if (!capture.trim()) return
    quickCapture(capture)
    setCapture('')
  }

  return <div className={`dashboard-grid ${widgetsCollapsed ? 'widgets-collapsed' : ''}`}>
    <section className="card focus-card">
      <div className="card-top">
        <div><div className="eyebrow">TODAY AT A GLANCE</div><h2>Make today count.</h2><p className="workspace-quote">your life, in one place</p></div>
        <span className="date-pill"><CalendarDays size={14}/>{new Date().toLocaleDateString(undefined,{month:'short',day:'numeric'})}</span>
      </div>
      <div className="focus-stats">
        <div><strong>{todayTasks.length}</strong><span>up next</span></div>
        <div className="stat-divider"/>
        <div><strong>{doneCount}</strong><span>completed</span></div>
        <div className="stat-progress">
          <div className="progress-track"><span style={{ width: `${activeTasks.length ? doneCount / activeTasks.length * 100 : 0}%` }}/></div>
          <small>{activeTasks.length ? Math.round(doneCount / activeTasks.length * 100) : 0}% of tasks done</small>
        </div>
      </div>

      {!captureOpen && (
        <button type="button" className="quick-capture-toggle" onClick={() => setCaptureOpen(true)}>
          <Plus size={14} /> Quick capture
        </button>
      )}
      <form className={`quick-capture ${captureOpen ? 'open' : ''}`} onSubmit={submitCapture}>
        <input
          aria-label="Quick capture a task"
          placeholder="Quick capture: Call Ahmed tomorrow at 6pm #work 30m"
          value={capture}
          onChange={event => setCapture(event.target.value)}
        />
        <button className="primary-btn" type="submit"><Plus size={14}/> Add</button>
      </form>

      <div className="planning-strip">
        <div>
          <span>Top 3</span>
          <b>{top3.length}/3 chosen</b>
          <small>{top3.length ? top3.map(task => task.title).join(' · ') : 'Star up to three tasks for today.'}</small>
        </div>
        <div>
          <span>Planned time</span>
          <b>{plannedMinutes ? formatEstimate(plannedMinutes) : 'Not estimated'}</b>
          <small>{timeBlocks.length ? `${timeBlocks.length} time block${timeBlocks.length === 1 ? '' : 's'} scheduled` : 'Add a time and estimate to time-block.'}</small>
        </div>
        <div>
          <span>Overdue</span>
          <b>{overdue.length}</b>
          {overdue.length
            ? <button className="planning-link" onClick={rolloverOverdue}><RotateCcw size={12}/> Roll to today</button>
            : <small>Nothing overdue.</small>}
        </div>
      </div>

      {timeBlocks.length > 0 && (
        <div className="time-blocks" aria-label="Today's time blocks">
          {timeBlocks.map(task => (
            <button key={task.id} onClick={() => editTask(task)}>
              <b>{task.details.time}</b>
              <span>{task.title}</span>
              {task.details.estimateMinutes && <small>{formatEstimate(task.details.estimateMinutes)}</small>}
            </button>
          ))}
        </div>
      )}

      <div className="quick-actions">
        <button onClick={() => add('tasks')}><Plus size={15}/> Task</button>
        <button onClick={() => add('events')}><CalendarDays size={15}/> Event</button>
        <button onClick={() => add('notes')}><BookOpen size={15}/> Note</button>
        <button onClick={() => add('expenses')}><CreditCard size={15}/> Expense</button>
      </div>
      <button className="secondary-btn home-widget-toggle" aria-expanded={!widgetsCollapsed} onClick={() => {
        const next = !widgetsCollapsed
        setWidgetsCollapsed(next)
        localStorage.setItem('gudzzos-home-widgets', next ? 'collapsed' : 'expanded')
      }}>{widgetsCollapsed ? 'Show goals, habits and projects' : 'Hide lower widgets'}</button>
    </section>

    <section className="card task-widget">
      <div className="section-title"><div><div className="eyebrow">KEEP YOUR MOMENTUM</div><h3>Tasks for today</h3></div><button className="link-btn" onClick={() => navigate('Tasks')}>View all <ArrowUpRight size={14}/></button></div>
      {todayTasks.length ? <div className="task-list">{todayTasks.map(task => {
        const subtasks = subtaskProgress(task)
        const isTop = task.details?.top3Date === today
        return <div className="task-row" key={task.id}>
          <button className="task-check" aria-label={`Complete ${task.title}`} onClick={() => toggleTask(task.id)}><Circle size={18}/></button>
          <button className="task-main" onClick={() => editTask(task)}>
            <b>{task.title}</b>
            <small>{[
              task.details?.time,
              task.date && task.date < today ? `overdue · ${formatDate(task.date)}` : task.date ? formatDate(task.date) : '',
              task.details?.estimateMinutes ? formatEstimate(task.details.estimateMinutes) : '',
              subtasks.total ? `${subtasks.done}/${subtasks.total} subtasks` : '',
              recordTags(task).map(tag => `#${tag}`).join(' '),
              task.category || 'Personal',
            ].filter(Boolean).join(' · ')}</small>
          </button>
          <button
            className={`task-star ${isTop ? 'top3-active' : ''}`}
            aria-label={isTop ? `Remove ${task.title} from Top 3` : `Add ${task.title} to Top 3`}
            onClick={() => toggleTop3(task.id)}
          ><Star size={15} fill={isTop ? 'currentColor' : 'none'}/></button>
        </div>
      })}</div> : <Empty text="Nothing due right now. Add a task to get started."/>}
      <button className="add-line" onClick={() => add('tasks')}><Plus size={15}/> Add a task</button>
    </section>

    <section className="card upcoming-widget"><div className="section-title"><div><div className="eyebrow">COMING UP</div><h3>On your calendar</h3></div><button className="icon-soft" onClick={() => navigate('Calendar')}><ArrowUpRight size={16}/></button></div>{upcoming.length ? upcoming.map(e => <div className="event-row" key={e.id}><div className="event-date"><b>{new Date(`${e.date}T12:00:00`).getDate()}</b><span>{new Date(`${e.date}T12:00:00`).toLocaleDateString(undefined,{month:'short'})}</span></div><div className="event-info"><b>{e.title}</b><span>{e.time || e.details?.time || 'All day'} · {e.category || 'Personal'}</span></div><span className="event-dot"/></div>) : <Empty text="Your calendar is clear. Add an event or reminder."/>}<button className="add-line" onClick={() => add('events')}><Plus size={15}/> Schedule something</button></section>
    <section className="card money-widget"><div className="section-title"><div><div className="eyebrow">YOUR MONEY, SIMPLIFIED</div><h3>Monthly overview</h3></div><button className="link-btn" onClick={() => navigate('Finance')}>Details <ArrowUpRight size={14}/></button></div><div className="money-total"><span>Received − paid − expenses</span><b>{formatCurrency(available)}</b></div><div className="money-bars"><div><span><i className="bar-dot income-dot"/>Expected</span><b>{formatCurrency(income)}</b></div><div><span><i className="bar-dot debt-dot"/>Debts</span><b>{formatCurrency(debts)}</b></div><div><span><i className="bar-dot expense-dot"/>Expenses</span><b>{formatCurrency(expenses)}</b></div></div><div className="mini-chart"><Suspense fallback={<div className="chart-loading"/>}><DashboardTrend data={chartData}/></Suspense></div></section>
    <section className="card lower-widget"><div className="section-title"><div><div className="eyebrow">LITTLE BY LITTLE</div><h3>Goals in motion</h3></div><button className="link-btn" onClick={() => navigate('Goals')}>All goals <ArrowUpRight size={14}/></button></div>{data.goals.filter(goal => isActive(goal) && recordStatus(goal, 'goals') !== 'Completed').slice(0,3).length ? data.goals.filter(goal => isActive(goal) && recordStatus(goal, 'goals') !== 'Completed').slice(0,3).map(g => <button className="goal-row growth-row-button" key={g.id} onClick={() => editItem('goals', g)}><div><b>{g.title}</b><span>{derivedProgress(g)}%{g.date ? ` · target ${formatDate(g.date)}` : ''}</span></div><div className="progress-track"><span style={{width:`${derivedProgress(g)}%`}}/></div></button>) : <Empty text="Add a goal to keep your bigger picture close."/>}<button className="add-line" onClick={() => add('goals')}><Plus size={15}/> Add a goal</button></section>
    <section className="card lower-widget"><div className="section-title"><div><div className="eyebrow">SHOWING UP</div><h3>Today’s habits</h3></div><button className="link-btn" onClick={() => navigate('Habits')}>Track habits <ArrowUpRight size={14}/></button></div>{data.habits.filter(habit => isActive(habit) && isHabitDue(habit, today)).slice(0,4).length ? data.habits.filter(habit => isActive(habit) && isHabitDue(habit, today)).slice(0,4).map(h => {
      const done = habitCheckIns(h).includes(today)
      return <div className="habit-row" key={h.id}><button className={`habit-check ${done ? 'done' : ''}`} aria-label={done ? `Remove today's check-in for ${h.title}` : `Check in ${h.title} today`} onClick={() => toggleHabit(h.id)}>{done ? <Check size={14}/> : <Circle size={17}/>}</button><button className="habit-main" onClick={() => editItem('habits', h)}><b>{h.title}</b></button><span className="habit-streak">{habitStreak(h, today)} streak</span></div>
    }) : <Empty text="No habits due today. Create one and start your streak."/>}<button className="add-line" onClick={() => add('habits')}><Plus size={15}/> Add a habit</button></section>
    <section className="card lower-widget projects-widget"><div className="section-title"><div><div className="eyebrow">THINGS IN MOTION</div><h3>Active projects</h3></div><button className="link-btn" onClick={() => navigate('Projects')}>All projects <ArrowUpRight size={14}/></button></div>{data.projects.filter(project => isActive(project) && recordStatus(project, 'projects') !== 'Completed').slice(0,3).length ? data.projects.filter(project => isActive(project) && recordStatus(project, 'projects') !== 'Completed').slice(0,3).map(project => <button className="goal-row growth-row-button" key={project.id} onClick={() => editItem('projects', project)}><div><b>{project.title}</b><span>{recordStatus(project, 'projects')} · {derivedProgress(project)}%{project.date ? ` · deadline ${formatDate(project.date)}` : ''}</span></div><div className="progress-track"><span style={{width:`${derivedProgress(project)}%`}}/></div></button>) : <Empty text="Add a project to keep its tasks and notes together."/>}<button className="add-line" onClick={() => add('projects')}><Plus size={15}/> Add a project</button></section>
  </div>
}

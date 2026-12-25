import { useState } from 'react'
import './App.css'

function App() {
  const [darkMode, setDarkMode] = useState(false)
  const [notifications, setNotifications] = useState(true)
  const [focusMode, setFocusMode] = useState(false)
  const [completedTasks, setCompletedTasks] = useState([true, false, false])

  const tasks = [
    { title: 'Morning stretch', time: '8:00 AM', category: 'Personal' },
    { title: 'Pick up groceries', time: '12:30 PM', category: 'Errands' },
    { title: 'Work on GudzzOS', time: '5:00 PM', category: 'Projects' },
  ]

  const toggleTask = (index) => {
    setCompletedTasks((previous) =>
      previous.map((value, i) => i === index ? !value : value)
    )
  }

  return (
    <div className={`app ${darkMode ? 'dark' : ''}`}>

      {/* Header */}

      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">✳</div>

          <div>
            <h1>GudzzOS</h1>
            <span>Your personal space</span>
          </div>
        </div>

        <button
          className="theme-button"
          onClick={() => setDarkMode(!darkMode)}
          aria-label="Toggle theme"
        >
          {darkMode ? '☀' : '☾'}
        </button>
      </header>

      <main className="dashboard">

        {/* Welcome */}

        <section className="welcome-section">
          <span className="eyebrow">WEDNESDAY, MAY 20</span>

          <h2>
            Your day,<br />
            <span className="decorative-hand">in focus.</span>
          </h2>

          <p>A little structure goes a long way.</p>

          <button className="button button-primary">
            + New item
          </button>
        </section>

        {/* Calendar */}

        <section className="glass-section calendar-section">
          <div className="section-heading">
            <h3>Calendar</h3>
            <span>May 18 – 24, 2026</span>
          </div>

          <div className="calendar-days">
            {[
              ['Mon', '18'],
              ['Tue', '19'],
              ['Wed', '20'],
              ['Thu', '21'],
              ['Fri', '22'],
              ['Sat', '23'],
              ['Sun', '24'],
            ].map(([day, date], index) => (
              <button
                key={day}
                className={`calendar-day ${index === 2 ? 'selected' : ''}`}
              >
                <span>{day}</span>
                <strong>{date}</strong>
              </button>
            ))}
          </div>
        </section>

        {/* Reminders */}

        <section className="glass-section">
          <div className="section-heading">
            <h3>Reminders</h3>
            <span className="status-badge">Today</span>
          </div>

          <div className="task-list">
            {tasks.map((task, index) => (
              <label className="task-card" key={task.title}>
                <input
                  type="checkbox"
                  checked={completedTasks[index]}
                  onChange={() => toggleTask(index)}
                />

                <span className="task-info">
                  <strong className={completedTasks[index] ? 'completed' : ''}>
                    {task.title}
                  </strong>

                  <small>{task.category}</small>
                </span>

                <span className="task-time">{task.time}</span>
              </label>
            ))}
          </div>
        </section>

        {/* Notes */}

        <section className="glass-section">
          <div className="section-heading">
            <h3>Notes</h3>
            <button className="text-button">New note +</button>
          </div>

          <div className="notes-grid">
            <article className="note-card">
              <h4>Small wins</h4>
              <p>A walk before work and a proper lunch break.</p>
            </article>

            <article className="note-card">
              <h4>Weekend ideas</h4>
              <p>Bookshop, farmers market, and a slow Sunday.</p>
            </article>
          </div>
        </section>

        {/* Typography Preview */}

        <section className="glass-section">
          <div className="section-heading">
            <h3>Typography</h3>
            <span>Font playground</span>
          </div>

          <div className="font-preview-grid">
            <article className="font-card">
              <span>INTER</span>
              <h4 className="font-inter">Your everyday space.</h4>
              <p>Clean, modern and readable.</p>
            </article>

            <article className="font-card">
              <span>EDU VIC WA NT HAND</span>
              <h4 className="font-hand">Your everyday space.</h4>
              <p className="font-hand">A little personal touch.</p>
            </article>

            <article className="font-card">
              <span>PLAYWRITE ENGLAND JOINED</span>
              <h4 className="font-script">Your everyday space.</h4>
              <p className="font-script">Make today count.</p>
            </article>
          </div>
        </section>

        {/* Buttons */}

        <section className="glass-section">
          <div className="section-heading">
            <h3>Buttons</h3>
            <span>Component preview</span>
          </div>

          <div className="button-preview">
            <button className="button button-primary">Primary</button>
            <button className="button button-secondary">Secondary</button>
            <button className="button button-outline">Outline</button>
            <button className="button button-danger">Delete</button>
          </div>
        </section>

        {/* Settings */}

        <section className="glass-section">
          <div className="section-heading">
            <h3>Preferences</h3>
            <span>Interactive controls</span>
          </div>

          <div className="settings-list">
            <label className="setting-row">
              <span>
                <strong>Notifications</strong>
                <small>Receive daily reminders</small>
              </span>

              <input
                className="toggle-switch"
                type="checkbox"
                checked={notifications}
                onChange={() => setNotifications(!notifications)}
              />
            </label>

            <label className="setting-row">
              <span>
                <strong>Focus mode</strong>
                <small>Reduce distractions</small>
              </span>

              <input
                className="toggle-switch"
                type="checkbox"
                checked={focusMode}
                onChange={() => setFocusMode(!focusMode)}
              />
            </label>
          </div>
        </section>

      </main>

      {/* Navigation */}

      <nav className="floating-nav">
        <button className="nav-link active">⌂ <span>Home</span></button>
        <button className="nav-link">✓ <span>Tasks</span></button>
        <button className="nav-link">▦ <span>Calendar</span></button>
        <button className="nav-link">▤ <span>Notes</span></button>
        <button className="nav-link">◷ <span>Finance</span></button>
      </nav>

    </div>
  )
}

export default App
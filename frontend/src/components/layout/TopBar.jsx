import { useEffect, useState } from 'react'
import { Moon, Search, Sun } from 'lucide-react'
import GudzzOSLogo from '../brand/GudzzOSLogo.jsx'
import { greetingText } from '../../lib/greeting.js'

export default function TopBar({ username = '', sync, online, dark, onToggleDark, onSearch }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(timer)
  }, [])
  const greeting = greetingText(now, username)
  return (
    <header className="topbar">
      <div className="topbar-greeting" title={greeting}>{greeting}</div>
      <div className="top-actions">
        <span className={`top-sync ${online ? 'online' : 'offline'}`} title={sync}><i /><span className="top-sync-text">{sync}</span></span>
        <button
          className="icon-btn search-action" aria-label="Search workspace"
          title="Search workspace · Ctrl+K" onClick={onSearch}
        >
          <Search size={16} /><span className="search-hint">Search</span><kbd>Ctrl K</kbd>
        </button>
        <button className="icon-btn" title="Theme" aria-label="Toggle theme" onClick={onToggleDark}>
          {dark ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <GudzzOSLogo compact animated className="header-logo" />
      </div>
    </header>
  )
}

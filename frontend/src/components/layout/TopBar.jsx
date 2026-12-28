import { useEffect, useRef, useState } from 'react'
import { Moon, Search, Sun } from 'lucide-react'
import GudzzOSLogo from '../brand/GudzzOSLogo.jsx'
import { greetingText } from '../../lib/greeting.js'

export default function TopBar({ username = '', sync, online, dark, onToggleDark, onSearch }) {
  const [now, setNow] = useState(() => new Date())
  const [scrolled, setScrolled] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const collapseTimer = useRef(null)

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    let frame = 0
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => { const y = window.scrollY; setScrolled(y > 24); if (y <= 24) setExpanded(false) })
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame) }
  }, [])

  const mini = scrolled && !expanded
  const greeting = greetingText(now, username)

  const holdOpen = () => { clearTimeout(collapseTimer.current); setExpanded(true) }
  const releaseSoon = () => {
    clearTimeout(collapseTimer.current)
    collapseTimer.current = setTimeout(() => setExpanded(false), 600)
  }
  useEffect(() => () => clearTimeout(collapseTimer.current), [])

  return (
    <header
      className={`topbar${mini ? ' is-mini' : ''}${scrolled ? ' is-scrolled' : ''}`}
      onMouseEnter={() => { if (window.matchMedia('(hover: hover)').matches) holdOpen() }}
      onMouseLeave={() => { if (window.matchMedia('(hover: hover)').matches) releaseSoon() }}
      onFocus={holdOpen}
      onBlur={releaseSoon}
    >
      <div className="topbar-greeting" title={greeting} aria-hidden={mini}>{greeting}</div>
      <div className="top-actions" aria-hidden={mini}>
        <span className={`top-sync ${online ? 'online' : 'offline'}`} title={sync}><i /><span className="top-sync-text">{sync}</span></span>
        <button
          className="icon-btn search-action" aria-label="Search workspace" tabIndex={mini ? -1 : 0}
          title="Search workspace · Ctrl+K" onClick={onSearch}
        >
          <Search size={16} /><span className="search-hint">Search</span><kbd>Ctrl K</kbd>
        </button>
        <button className="icon-btn" title="Theme" aria-label="Toggle theme" tabIndex={mini ? -1 : 0} onClick={onToggleDark}>
          {dark ? <Sun size={17} /> : <Moon size={17} />}
        </button>
      </div>
      <button
        type="button" className="topbar-logo-btn"
        aria-label={mini ? 'Expand top bar' : 'GudzzOS'}
        aria-expanded={!mini}
        title={mini ? 'Expand' : 'GudzzOS'}
        onClick={() => { if (mini) { holdOpen(); clearTimeout(collapseTimer.current); collapseTimer.current = setTimeout(() => setExpanded(false), 4000) } }}
      >
        <GudzzOSLogo compact animated className="header-logo" />
      </button>
    </header>
  )
}

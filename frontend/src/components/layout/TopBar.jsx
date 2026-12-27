import { Moon, Search, Sun } from 'lucide-react'
import GudzzOSLogo from '../brand/GudzzOSLogo.jsx'

export default function TopBar({ page, sync, online, dark, onToggleDark, onSearch }) {
  return (
    <header className="topbar">
      <div className="breadcrumb">
        <span>Workspace</span><span className="crumb-slash">/</span><b>{page}</b>
      </div>
      <div className="top-actions">
        <span className={`top-sync ${online ? 'online' : 'offline'}`} title={sync}><i />{sync}</span>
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

import { MoreHorizontal } from 'lucide-react'
import { sections } from '../../lib/sections.js'

const PRIMARY = ['Home', 'Tasks', 'Calendar', 'Notes']
const MORE = ['Reminders', 'Finance', 'Learning', 'Goals', 'Habits', 'Projects', 'Settings']

export default function MobileNav({ page, moreOpen, onNavigate, onToggleMore }) {
  return (
    <>
      {moreOpen && (
        <div className="mobile-more">
          {MORE.map(name => {
            const Icon = sections[name].icon
            return (
              <button key={name} onClick={() => onNavigate(name)}>
                <Icon size={16} />{name}
              </button>
            )
          })}
        </div>
      )}
      <nav className="mobile-nav" aria-label="Main navigation">
        {[...PRIMARY, 'More'].map(name => {
          const Icon = name === 'More' ? MoreHorizontal : sections[name].icon
          const active = page === name || (name === 'More' && !PRIMARY.includes(page))
          return (
            <button
              key={name}
              className={active ? 'active' : ''}
              aria-current={active ? 'page' : undefined}
              onClick={() => (name === 'More' ? onToggleMore() : onNavigate(name))}
            >
              <Icon size={19} /><span>{name}</span>
            </button>
          )
        })}
      </nav>
    </>
  )
}

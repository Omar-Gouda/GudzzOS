import { sections } from '../../lib/sections.js'

const PRIMARY = ['Home', 'Tasks', 'Calendar', 'Notes', 'Reminders']

/** Bottom dock: primary pages only. Everything else lives in the + dial. */
export default function MobileNav({ page, onNavigate }) {
  return (
    <nav className="mobile-nav" aria-label="Main navigation">
      {PRIMARY.map(name => {
        const Icon = sections[name].icon
        return (
          <button
            key={name}
            className={page === name ? 'active' : ''}
            aria-current={page === name ? 'page' : undefined}
            onClick={() => onNavigate(name)}
          >
            <Icon size={19} /><span>{name}</span>
          </button>
        )
      })}
    </nav>
  )
}

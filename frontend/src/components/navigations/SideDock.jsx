import { motion } from 'motion/react'
import GudzzOSLogo from '../brand/GudzzOSLogo.jsx'
import { sections } from '../../lib/sections.js'

export default function SideDock({ page, onNavigate, taskCount = 0 }) {
  return (
    <nav className="side-dock" aria-label="Main navigation">
      <div className="dock-brand" title="GudzzOS"><GudzzOSLogo compact animated /></div>
      <div className="dock-rule" />
      {Object.entries(sections).map(([name, { icon: Icon }]) => (
        <motion.button
          key={name}
          className={`dock-item ${page === name ? 'active' : ''}`}
          title={name}
          aria-label={name}
          aria-current={page === name ? 'page' : undefined}
          whileHover={{ scale: 1.16, x: 3 }}
          whileTap={{ scale: 0.92 }}
          onClick={() => onNavigate(name)}
        >
          <Icon size={18} />
          {name === 'Tasks' && taskCount > 0 && <span className="dock-count">{taskCount}</span>}
          <span className="dock-tooltip">{name}</span>
        </motion.button>
      ))}
      <div className="dock-status" title="Local save status"><span /></div>
    </nav>
  )
}

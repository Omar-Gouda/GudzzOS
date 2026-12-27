import { motion } from 'motion/react'
import { Activity, Bell, BookOpen, CalendarDays, CheckCircle2, FolderKanban, Goal, LayoutDashboard, Settings, Wallet } from 'lucide-react'
import GudzzOSLogo from '../brand/GudzzOSLogo.jsx'

const items = [
  ['Home',LayoutDashboard],['Tasks',CheckCircle2],['Calendar',CalendarDays],['Notes',BookOpen],
  ['Reminders',Bell],['Finance',Wallet],['Learning',BookOpen],['Goals',Goal],['Habits',Activity],['Projects',FolderKanban],['Settings',Settings],
]

export default function SideDock({ page, onNavigate, taskCount = 0 }) {
  return <nav className="side-dock" aria-label="Main navigation">
    <div className="dock-brand" title="GudzzOS"><GudzzOSLogo compact animated/></div>
    <div className="dock-rule"/>
    {items.map(([name,Icon])=><motion.button key={name} className={`dock-item ${page===name?'active':''}`} title={name} aria-label={name} aria-current={page===name?'page':undefined} whileHover={{scale:1.16,x:3}} whileTap={{scale:.92}} onClick={()=>onNavigate(name)}>
      <Icon size={18}/>{name==='Tasks'&&taskCount>0&&<span className="dock-count">{taskCount}</span>}<span className="dock-tooltip">{name}</span>
    </motion.button>)}
    <div className="dock-status" title="Local save status"><span/></div>
  </nav>
}

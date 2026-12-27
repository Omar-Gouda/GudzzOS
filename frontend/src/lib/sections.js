import {
  Activity, Bell, CalendarDays, CheckCircle2, FolderKanban, Goal,
  GraduationCap, LayoutDashboard, Settings, StickyNote, Wallet,
} from 'lucide-react'

/** Single source of truth for pages: nav, headings, and record kind. */
export const sections = {
  Home: { icon: LayoutDashboard, kind: 'home', title: 'Your space', eyebrow: 'OVERVIEW' },
  Tasks: { icon: CheckCircle2, kind: 'tasks', title: 'Tasks', eyebrow: 'MAKE IT HAPPEN' },
  Calendar: { icon: CalendarDays, kind: 'events', title: 'Calendar', eyebrow: 'YOUR SCHEDULE' },
  Notes: { icon: StickyNote, kind: 'notes', title: 'Notes', eyebrow: 'THOUGHTS & IDEAS' },
  Reminders: { icon: Bell, kind: 'reminders', title: 'Reminders', eyebrow: 'DON’T FORGET' },
  Finance: { icon: Wallet, kind: 'finance', title: 'Finances', eyebrow: 'MONEY, IN PERSPECTIVE' },
  Learning: { icon: GraduationCap, kind: 'courses', title: 'Learning', eyebrow: 'KEEP GROWING' },
  Goals: { icon: Goal, kind: 'goals', title: 'Goals', eyebrow: 'A LITTLE FURTHER' },
  Habits: { icon: Activity, kind: 'habits', title: 'Habits', eyebrow: 'SHOW UP DAILY' },
  Projects: { icon: FolderKanban, kind: 'projects', title: 'Projects', eyebrow: 'THINGS IN MOTION' },
  Settings: { icon: Settings, kind: 'settings', title: 'Settings', eyebrow: 'MAKE IT YOURS' },
}

export const subtitle = page => ({
  Tasks: 'One thing at a time.',
  Calendar: 'Make room for what matters.',
  Notes: 'A home for your thoughts.',
  Reminders: 'The little things, remembered.',
  Finance: 'A clearer view of your money.',
  Learning: 'Curiosity looks good on you.',
  Goals: 'Progress over perfection.',
  Habits: 'Small steps, repeated.',
  Projects: 'Keep the moving parts together.',
})[page]

export const singular = page => ({
  Tasks: 'task', Calendar: 'event', Notes: 'note', Reminders: 'reminder',
  Finance: 'entry', Learning: 'course', Goals: 'goal', Habits: 'habit', Projects: 'project',
})[page] || 'item'

/** "1 task" / "3 tasks" — never "1 tasks". */
export const countLabel = (count, page) =>
  `${count} ${count === 1 ? singular(page) : page.toLowerCase()}`

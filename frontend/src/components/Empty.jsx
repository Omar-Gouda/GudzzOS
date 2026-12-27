import { Inbox } from 'lucide-react'

/** Small feature-neutral empty state with a meaningful icon supplied by its page. */
export function Empty({ text, icon: Icon = Inbox }) {
  return <div className="empty"><span className="empty-mark"><Icon size={15}/></span><span>{text}</span></div>
}

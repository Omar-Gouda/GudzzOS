import { useState } from 'react'
import { Check, CreditCard, Plus, Trash2, X } from 'lucide-react'
import { motion } from 'motion/react'
import { DatePicker } from './DatePicker.jsx'
import TimePicker from './TimePicker.jsx'
import CustomSelect from './CustomSelect.jsx'
import { isActive, parseTags, recordTags } from '../../lib/planning.js'
import { habitSchedule, studyMinutes } from '../../lib/growth.js'
import { todayKey } from '../../lib/workspace.js'

const today = () => { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` }
const types = { tasks: 'task', events: 'event', notes: 'note', reminders: 'reminder', income: 'income source', debts: 'debt', expenses: 'expense', budgets: 'budget', savings: 'savings goal', courses: 'course', goals: 'goal', habits: 'habit', projects: 'project', wallet: 'card reference' }
const localDate = timestamp => { const date = new Date(timestamp); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` }

/** Shared CRUD dialog. Card records deliberately have no PAN or CVV inputs. */
export default function ItemModal({ kind, item, initialValues = {}, data = {}, onClose, onSave, onDelete }) {
  const oldNotification = item?.details?.notificationAt
  const [form, setForm] = useState(() => ({
    title: item?.title || initialValues.title || '', description: item?.description || '', date: item?.date || initialValues.date || (['income', 'debts', 'expenses', 'budgets', 'savings'].includes(kind) ? today() : ''),
    time: item?.details?.time || item?.time || initialValues.time || initialValues.details?.time || '', durationMinutes: item?.details?.durationMinutes || 60, category: item?.category || '', amount: item?.amount || '', recurrence: item?.recurrence || initialValues.recurrence || '',
    status: item?.status || (kind === 'debts' ? 'unpaid' : 'expected'), progress: item?.progress || 0, priority: item?.priority || initialValues.priority || 'Normal', done: item?.done || false,
    tags: recordTags(item || { details: initialValues.details }).join(', '), estimateMinutes: item?.details?.estimateMinutes || initialValues.details?.estimateMinutes || '', top3: item?.details?.top3Date === todayKey() || initialValues.details?.top3Date === todayKey(),
    subtasks: item?.details?.subtasks || initialValues.details?.subtasks || [],
    growthStatus: item?.details?.status || (kind === 'courses' ? 'Learning' : 'Active'),
    scheduleType: habitSchedule(item).type, scheduleDays: habitSchedule(item).days,
    targetPerWeek: habitSchedule(item).targetPerWeek,
    linkedTaskIds: item?.details?.linkedTaskIds || [], linkedProjectIds: item?.details?.linkedProjectIds || [],
    linkedNoteIds: item?.details?.linkedNoteIds || [], pinned: Boolean(item?.details?.pinned),
    studyMinutes: '',
    subscription: Boolean(item?.details?.subscription), targetAmount: item?.details?.targetAmount || '',
    totalAmount: item?.details?.totalAmount || '', paidAmount: item?.details?.paidAmount || '',
    receipt: item?.details?.receipt || null,
    holderName: item?.details?.holderName || '', lastFour: item?.details?.lastFour || '', expiryMonth: item?.details?.expiryMonth || '', expiryYear: item?.details?.expiryYear || '', billingLabel: item?.details?.billingLabel || '',
    notificationEnabled: Boolean(oldNotification) || (['tasks', 'events', 'reminders'].includes(kind) && Boolean(item?.date || initialValues.date)), notificationDate: oldNotification ? localDate(oldNotification) : item?.date || initialValues.date || today(), notificationTime: oldNotification ? `${String(new Date(oldNotification).getHours()).padStart(2, '0')}:${String(new Date(oldNotification).getMinutes()).padStart(2, '0')}` : item?.details?.time || item?.time || initialValues.time || '09:00',
  }))
  const [validationError, setValidationError] = useState('')
  const update = (key, value) => setForm(current => ({ ...current, [key]: value }))
  const title = types[kind] || 'item'
  const hasAmount = ['income', 'debts', 'expenses', 'budgets', 'savings'].includes(kind)
  const hasProgress = ['goals', 'courses', 'projects'].includes(kind)
  const hasSubtasks = ['tasks', 'goals', 'courses', 'projects'].includes(kind)
  const canNotify = ['tasks', 'events', 'reminders'].includes(kind)

  function save(event) {
    event.preventDefault()
    setValidationError('')
    if (!form.title.trim()) return
    if (['events', 'reminders'].includes(kind) && !form.date) { setValidationError('Choose a date for this scheduled record.'); return }
    if (kind === 'wallet') {
      if (!/^\d{4}$/.test(form.lastFour) || !form.holderName.trim() || !form.expiryMonth || !form.expiryYear) return
      onSave({ title: form.title.trim(), category: form.category, details: { holderName: form.holderName.trim(), lastFour: form.lastFour, expiryMonth: form.expiryMonth, expiryYear: form.expiryYear, billingLabel: form.billingLabel.trim() } })
      return
    }
    const details = { ...(item?.details || {}), time: form.time, durationMinutes: Number(form.durationMinutes || 60) }
    const tags = parseTags(form.tags)
    if (tags.length) details.tags = tags
    else delete details.tags
    if (kind === 'tasks' && Number(form.estimateMinutes)) details.estimateMinutes = Number(form.estimateMinutes)
    else if (kind === 'tasks') delete details.estimateMinutes
    if (kind === 'tasks' && form.top3) details.top3Date = todayKey()
    else if (kind === 'tasks') delete details.top3Date
    if (hasSubtasks) {
      const subtasks = form.subtasks
        .map(entry => ({ id: entry.id || crypto.randomUUID?.() || String(Date.now() + Math.random()), title: entry.title.trim(), done: Boolean(entry.done) }))
        .filter(entry => entry.title)
      if (subtasks.length) details.subtasks = subtasks
      else delete details.subtasks
    }
    if (['goals', 'projects', 'courses'].includes(kind)) details.status = form.growthStatus
    if (kind === 'habits') details.schedule = { type: form.scheduleType, days: form.scheduleDays, targetPerWeek: Number(form.targetPerWeek || 3) }
    if (['goals', 'projects'].includes(kind)) details.linkedTaskIds = form.linkedTaskIds
    if (kind === 'goals') details.linkedProjectIds = form.linkedProjectIds
    if (kind === 'projects' || kind === 'notes') details.linkedNoteIds = form.linkedNoteIds
    if (kind === 'notes') details.pinned = form.pinned
    if (kind === 'courses' && Number(form.studyMinutes)) {
      details.studySessions = [...(details.studySessions || []), { date: todayKey(), minutes: Number(form.studyMinutes) }]
    }
    if (kind === 'expenses') details.subscription = form.subscription
    if (kind === 'savings') details.targetAmount = Number(form.targetAmount || 0)
    if (kind === 'debts') {
      details.totalAmount = Number(form.totalAmount || form.amount || 0)
      details.paidAmount = Number(form.paidAmount || 0)
    }
    if (['income', 'debts', 'expenses'].includes(kind)) {
      if (form.receipt) details.receipt = form.receipt
      else delete details.receipt
    }
    if (form.notificationEnabled && form.notificationDate && form.notificationTime) {
      const [year, month, day] = form.notificationDate.split('-').map(Number)
      const [hour, minute] = form.notificationTime.split(':').map(Number)
      details.notificationAt = new Date(year, month - 1, day, hour, minute).getTime()
      if (details.notificationAt <= Date.now()) { setValidationError('Choose a notification time in the future.'); return }
    } else delete details.notificationAt
    const record = { ...form }
    delete record.notificationEnabled
    delete record.notificationDate
    delete record.notificationTime
    // Wallet-only fields never belong on other records, and amount/progress
    // are only set (as numbers) for the kinds that use them below. Leaving
    // amount: '' here made the sync API reject the whole batch with 400.
    delete record.holderName
    delete record.lastFour
    delete record.expiryMonth
    delete record.expiryYear
    delete record.billingLabel
    delete record.amount
    delete record.progress
    delete record.tags
    delete record.estimateMinutes
    delete record.top3
    delete record.subtasks
    delete record.growthStatus
    delete record.scheduleType
    delete record.scheduleDays
    delete record.targetPerWeek
    delete record.linkedTaskIds
    delete record.linkedProjectIds
    delete record.linkedNoteIds
    delete record.pinned
    delete record.studyMinutes
    delete record.subscription
    delete record.targetAmount
    delete record.totalAmount
    delete record.paidAmount
    delete record.receipt
    onSave({ ...record, title: form.title.trim(), ...(hasAmount ? { amount: Number(form.amount || 0) } : {}), ...(hasProgress ? { progress: Number(form.progress || 0) } : {}), details })
  }

  return <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
    <motion.form className="item-modal" initial={{ opacity: 0, y: 14, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: .98 }} onClick={event => event.stopPropagation()} onSubmit={save}>
      <div className="modal-header"><div><div className="eyebrow">YOUR WORKSPACE</div><h2>{item ? 'Edit' : 'Add'} {title}</h2></div><button type="button" className="icon-btn" aria-label="Close dialog" onClick={onClose}><X size={17}/></button></div>
      {kind === 'wallet' ? <>
        <div className="notice-box wallet-safety"><CreditCard size={16}/><p><b>Metadata only.</b> Stored fields are the nickname, network, cardholder, last four digits, expiry, and billing label. No full number or verification code is collected.</p></div>
        <label className="form-field"><span>Card nickname</span><input autoFocus required maxLength={48} placeholder="Everyday card" value={form.title} onChange={event => update('title', event.target.value)}/></label>
        <div className="form-grid"><label className="form-field"><span>Card network</span><CustomSelect ariaLabel="Card network" placeholder="Choose network" value={form.category} options={['Visa', 'Mastercard', 'Meeza', 'Telda Mastercard', 'Other'].map(network => ({ value: network, label: network }))} onChange={value => update('category', value)} /></label><label className="form-field"><span>Cardholder name</span><input required maxLength={100} autoComplete="cc-name" value={form.holderName} onChange={event => update('holderName', event.target.value)}/></label><label className="form-field"><span>Last four digits</span><input required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" value={form.lastFour} onChange={event => update('lastFour', event.target.value.replace(/\D/g, '').slice(0, 4))}/></label><label className="form-field"><span>Billing label</span><input maxLength={48} placeholder="Personal" value={form.billingLabel} onChange={event => update('billingLabel', event.target.value)}/></label><label className="form-field"><span>Expiry month</span><CustomSelect ariaLabel="Expiry month" placeholder="MM" value={form.expiryMonth} options={Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0')).map(month => ({ value: month, label: month }))} onChange={value => update('expiryMonth', value)} /></label><label className="form-field"><span>Expiry year</span><CustomSelect ariaLabel="Expiry year" placeholder="YYYY" value={form.expiryYear} options={Array.from({ length: 20 }, (_, index) => String(new Date().getFullYear() + index)).map(year => ({ value: year, label: year }))} onChange={value => update('expiryYear', value)} /></label></div>
      </> : <>
        <div className="modal-section-title">Details</div>
        <label className="form-field"><span>Name</span><input autoFocus required maxLength={240} value={form.title} onChange={event => update('title', event.target.value)}/></label>
        {kind === 'notes' && <div className="format-toolbar" aria-label="Note formatting">
          <button type="button" onClick={() => update('description', `${form.description}\n## Heading\n`)}>Heading</button>
          <button type="button" onClick={() => update('description', `${form.description}**bold**`)}><b>B</b></button>
          <button type="button" onClick={() => update('description', `${form.description}*italic*`)}><i>I</i></button>
          <button type="button" onClick={() => update('description', `${form.description}\n- List item`)}>List</button>
          <button type="button" onClick={() => update('description', `${form.description}\n- [ ] Checklist item`)}>Checklist</button>
          <button type="button" onClick={() => update('description', `${form.description} [[Note title]]`)}>Link note</button>
        </div>}
        <label className="form-field"><span>{kind === 'notes' ? 'Note (Markdown supported; link notes with [[Title]])' : 'Description'}</span><textarea rows={kind === 'notes' ? 7 : 3} maxLength={20000} value={form.description} onChange={event => update('description', event.target.value)}/></label>
        <div className="modal-section-title">Schedule &amp; fields</div>
        <div className="form-grid">
          {kind !== 'notes' && <label className="form-field"><span>Date{['events', 'reminders'].includes(kind) ? '' : ' (optional)'}</span><DatePicker label={`Choose ${title} date`} value={form.date} onChange={date => { update('date', date); if (canNotify && date) { update('notificationDate', date); update('notificationEnabled', true) } else if (canNotify) update('notificationEnabled', false) }} clearable={!['events', 'reminders'].includes(kind)}/></label>}
          {['tasks', 'events', 'reminders'].includes(kind) && <label className="form-field"><span>Time (optional)</span><TimePicker label="Choose time" value={form.time} onChange={time => { update('time', time); if (time) update('notificationTime', time) }}/></label>}
          {kind === 'events' && <label className="form-field"><span>Duration (minutes)</span><input type="number" min="15" max="1440" step="15" value={form.durationMinutes} onChange={event => update('durationMinutes', event.target.value)}/></label>}
          {hasAmount && <label className="form-field"><span>{{ budgets: 'Monthly limit', savings: 'Saved so far', debts: 'Payment amount' }[kind] || 'Amount'}</span><input type="number" min="0" step="0.01" required value={form.amount} onChange={event => update('amount', event.target.value)}/></label>}
          <label className="form-field"><span>{kind === 'notes' ? 'Folder' : 'Category'}</span><input maxLength={120} value={form.category} onChange={event => update('category', event.target.value)}/></label>
          {['tasks', 'income', 'debts', 'expenses', 'events', 'reminders'].includes(kind) && <label className="form-field"><span>Recurrence</span><CustomSelect ariaLabel="Recurrence" value={form.recurrence} options={[{ value: '', label: 'One time' }, ...['daily', 'weekly', 'monthly', 'yearly'].map(value => ({ value, label: value }))]} onChange={value => update('recurrence', value)} /></label>}
          {['income', 'debts'].includes(kind) && <label className="form-field"><span>{kind === 'income' ? 'Receipt status' : 'Payment status'}</span><CustomSelect ariaLabel="Status" value={form.status} options={kind === 'income' ? [{ value: 'expected', label: 'Expected' }, { value: 'received', label: 'Received' }] : [{ value: 'unpaid', label: 'Unpaid' }, { value: 'paid', label: 'Paid' }]} onChange={value => update('status', value)} /></label>}
          {kind === 'tasks' && <label className="form-field"><span>Priority</span><CustomSelect ariaLabel="Priority" value={form.priority} options={['Low', 'Normal', 'High'].map(value => ({ value, label: value }))} onChange={value => update('priority', value)} /></label>}
          {hasProgress && <label className="form-field"><span>Progress · {form.progress}%</span><input type="range" min="0" max="100" value={form.progress} onChange={event => update('progress', event.target.value)}/></label>}
          {kind === 'tasks' && <label className="form-field"><span>Estimate (minutes)</span><input type="number" min="5" max="1440" step="5" placeholder="30" value={form.estimateMinutes} onChange={event => update('estimateMinutes', event.target.value)}/></label>}
          <label className="form-field"><span>Tags</span><input placeholder="work, home, waiting" value={form.tags} onChange={event => update('tags', event.target.value)}/></label>
          {['goals', 'projects', 'courses'].includes(kind) && <label className="form-field"><span>Status</span><CustomSelect ariaLabel="Status" value={form.growthStatus} options={(kind === 'courses' ? ['Learning', 'Paused', 'Completed'] : ['Active', 'Paused', 'Completed']).map(value => ({ value, label: value }))} onChange={value => update('growthStatus', value)} /></label>}
          {kind === 'habits' && <label className="form-field"><span>Schedule</span><CustomSelect ariaLabel="Schedule" value={form.scheduleType} options={[{ value: 'daily', label: 'Specific days' }, { value: 'weekly', label: 'Times per week' }]} onChange={value => update('scheduleType', value)} /></label>}
          {kind === 'habits' && form.scheduleType === 'weekly' && <label className="form-field"><span>Target per week</span><input type="number" min="1" max="7" value={form.targetPerWeek} onChange={event => update('targetPerWeek', event.target.value)}/></label>}
          {kind === 'savings' && <label className="form-field"><span>Target amount</span><input type="number" min="0" step="0.01" value={form.targetAmount} onChange={event => update('targetAmount', event.target.value)}/></label>}
          {kind === 'debts' && <label className="form-field"><span>Total debt balance</span><input type="number" min="0" step="0.01" placeholder="Total owed" value={form.totalAmount} onChange={event => update('totalAmount', event.target.value)}/></label>}
          {kind === 'debts' && <label className="form-field"><span>Paid so far</span><input type="number" min="0" step="0.01" value={form.paidAmount} onChange={event => update('paidAmount', event.target.value)}/></label>}
          {kind === 'courses' && <label className="form-field"><span>Log study minutes today · {studyMinutes(item)} total</span><input type="number" min="1" max="1440" placeholder="25" value={form.studyMinutes} onChange={event => update('studyMinutes', event.target.value)}/></label>}
        </div>
        {kind === 'expenses' && <label className="setting-line planning-toggle"><div><b>Subscription</b><span>Track this recurring expense in the subscriptions summary.</span></div><input type="checkbox" checked={form.subscription} onChange={event => update('subscription', event.target.checked)}/></label>}
        {['income', 'debts', 'expenses'].includes(kind) && <section className="growth-editor receipt-editor" aria-label="Receipt attachment">
          <div className="subtask-heading"><b>Receipt</b><span>{form.receipt ? form.receipt.name : 'Image or PDF, up to 1.5 MB'}</span></div>
          <div className="receipt-actions">
            <label className="secondary-btn file-btn">Attach receipt<input type="file" accept="image/*,.pdf" onChange={event => {
              const file = event.target.files?.[0]
              if (!file) return
              if (file.size > 1_500_000) { setValidationError('Receipt must be 1.5 MB or smaller.'); return }
              const reader = new FileReader()
              reader.onload = () => update('receipt', { name: file.name, type: file.type, dataUrl: reader.result })
              reader.readAsDataURL(file)
            }}/></label>
            {form.receipt && <a className="secondary-btn" href={form.receipt.dataUrl} target="_blank" rel="noreferrer">View</a>}
            {form.receipt && <button type="button" className="secondary-btn" onClick={() => update('receipt', null)}>Remove</button>}
          </div>
        </section>}
        {kind === 'tasks' && <label className="setting-line planning-toggle"><div><b>Top 3 today</b><span>Pin this as one of today’s three priorities.</span></div><input type="checkbox" checked={form.top3} onChange={event => update('top3', event.target.checked)}/></label>}
        {kind === 'habits' && form.scheduleType === 'daily' && <section className="growth-editor" aria-label="Habit days">
          <div className="subtask-heading"><b>Due on</b><span>{form.scheduleDays.length} day{form.scheduleDays.length === 1 ? '' : 's'} a week</span></div>
          <div className="weekday-picker">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, index) => <button type="button" key={day} className={form.scheduleDays.includes(index) ? 'selected' : ''} aria-pressed={form.scheduleDays.includes(index)} onClick={() => update('scheduleDays', form.scheduleDays.includes(index) ? form.scheduleDays.filter(value => value !== index) : [...form.scheduleDays, index].sort())}>{day}</button>)}</div>
        </section>}
        {kind === 'notes' && <label className="setting-line planning-toggle"><div><b>Pin note</b><span>Keep it at the top of Notes.</span></div><input type="checkbox" checked={form.pinned} onChange={event => update('pinned', event.target.checked)}/></label>}
        {['goals', 'projects'].includes(kind) && <LinkPicker title="Linked tasks" rows={(data.tasks || []).filter(isActive)} selected={form.linkedTaskIds} onChange={value => update('linkedTaskIds', value)}/>}
        {kind === 'goals' && <LinkPicker title="Linked projects" rows={(data.projects || []).filter(isActive)} selected={form.linkedProjectIds} onChange={value => update('linkedProjectIds', value)}/>}
        {['projects', 'notes'].includes(kind) && <LinkPicker title="Linked notes" rows={(data.notes || []).filter(row => isActive(row) && row.id !== item?.id)} selected={form.linkedNoteIds} onChange={value => update('linkedNoteIds', value)}/>}
        {hasSubtasks && <section className="subtask-editor" aria-label="Subtasks">
          <div className="subtask-heading"><b>{{ goals: 'Milestones', projects: 'Project tasks', courses: 'Lessons / modules' }[kind] || 'Subtasks'}</b><span>{form.subtasks.filter(entry => entry.done).length}/{form.subtasks.length} done</span></div>
          {form.subtasks.map((entry, index) => <div className="subtask-row" key={entry.id || index}>
            <input type="checkbox" aria-label={`Complete subtask ${entry.title || index + 1}`} checked={Boolean(entry.done)} onChange={event => update('subtasks', form.subtasks.map((row, rowIndex) => rowIndex === index ? { ...row, done: event.target.checked } : row))}/>
            <input aria-label={`Subtask ${index + 1}`} placeholder="Subtask" value={entry.title} onChange={event => update('subtasks', form.subtasks.map((row, rowIndex) => rowIndex === index ? { ...row, title: event.target.value } : row))}/>
            <button type="button" className="quiet-icon" aria-label="Remove subtask" onClick={() => update('subtasks', form.subtasks.filter((_row, rowIndex) => rowIndex !== index))}><Trash2 size={14}/></button>
          </div>)}
          <button type="button" className="add-line" onClick={() => update('subtasks', [...form.subtasks, { id: crypto.randomUUID?.() || String(Date.now()), title: '', done: false }])}><Plus size={14}/> Add {{ goals: 'milestone', projects: 'project task', courses: 'lesson' }[kind] || 'subtask'}</button>
        </section>}
        {canNotify && <div className="notification-editor"><label className="setting-line"><div><b>Send a push notification</b><span>This device must be subscribed in Settings.</span></div><input type="checkbox" checked={form.notificationEnabled} onChange={event => { const enabled = event.target.checked; update('notificationEnabled', enabled); if (enabled && !form.notificationDate) update('notificationDate', form.date || today()) }}/></label>{form.notificationEnabled && <div className="form-grid"><label className="form-field"><span>Notify date</span><DatePicker label="Choose notification date" value={form.notificationDate} onChange={date => update('notificationDate', date)} minDate={today()}/></label><label className="form-field"><span>Notify time</span><TimePicker label="Choose notification time" value={form.notificationTime} onChange={time => update('notificationTime', time)}/></label></div>}</div>}
        {validationError && <p className="account-error" role="alert">{validationError}</p>}
      </>}
      <div className="modal-footer">{item && onDelete && <button type="button" className="danger-btn modal-delete" onClick={() => onDelete(kind, item)}>Delete {title}</button>}<button type="button" className="secondary-btn" onClick={onClose}>Cancel</button><button className="primary-btn" type="submit"><Check size={15}/>{item ? 'Save changes' : `Add ${title}`}</button></div>
    </motion.form>
  </motion.div>
}


function LinkPicker({ title, rows, selected, onChange }) {
  if (!rows.length) return null
  const toggle = id => onChange(selected.includes(id) ? selected.filter(value => value !== id) : [...selected, id])
  return <section className="growth-editor link-picker" aria-label={title}>
    <div className="subtask-heading"><b>{title}</b><span>{selected.length} linked</span></div>
    <div className="link-options">
      {rows.slice(0, 30).map(row => <label key={row.id}>
        <input type="checkbox" checked={selected.includes(row.id)} onChange={() => toggle(row.id)}/>
        <span>{row.title}</span>
      </label>)}
    </div>
  </section>
}

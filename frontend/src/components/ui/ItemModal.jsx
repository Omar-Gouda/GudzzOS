import { useState } from 'react'
import { Check, CreditCard, X } from 'lucide-react'
import { motion } from 'motion/react'
import { DatePicker } from './DatePicker.jsx'
import TimePicker from './TimePicker.jsx'

const today = () => { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` }
const types = { tasks: 'task', events: 'event', notes: 'note', reminders: 'reminder', income: 'income source', debts: 'debt', expenses: 'expense', courses: 'course', goals: 'goal', habits: 'habit', projects: 'project', wallet: 'card reference' }
const localDate = timestamp => { const date = new Date(timestamp); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` }

/** Shared CRUD dialog. Card records deliberately have no PAN or CVV inputs. */
export default function ItemModal({ kind, item, initialValues = {}, onClose, onSave, onDelete }) {
  const oldNotification = item?.details?.notificationAt
  const [form, setForm] = useState(() => ({
    title: item?.title || initialValues.title || '', description: item?.description || '', date: item?.date || initialValues.date || (['income', 'debts', 'expenses'].includes(kind) ? today() : ''),
    time: item?.details?.time || item?.time || initialValues.time || '', durationMinutes: item?.details?.durationMinutes || 60, category: item?.category || '', amount: item?.amount || '', recurrence: item?.recurrence || '',
    status: item?.status || (kind === 'debts' ? 'unpaid' : 'expected'), progress: item?.progress || 0, priority: item?.priority || 'Normal', done: item?.done || false,
    holderName: item?.details?.holderName || '', lastFour: item?.details?.lastFour || '', expiryMonth: item?.details?.expiryMonth || '', expiryYear: item?.details?.expiryYear || '', billingLabel: item?.details?.billingLabel || '',
    notificationEnabled: Boolean(oldNotification) || (['tasks', 'events', 'reminders'].includes(kind) && Boolean(item?.date || initialValues.date)), notificationDate: oldNotification ? localDate(oldNotification) : item?.date || initialValues.date || today(), notificationTime: oldNotification ? `${String(new Date(oldNotification).getHours()).padStart(2, '0')}:${String(new Date(oldNotification).getMinutes()).padStart(2, '0')}` : item?.details?.time || item?.time || initialValues.time || '09:00',
  }))
  const [validationError, setValidationError] = useState('')
  const update = (key, value) => setForm(current => ({ ...current, [key]: value }))
  const title = types[kind] || 'item'
  const hasAmount = ['income', 'debts', 'expenses'].includes(kind)
  const hasProgress = ['goals', 'courses', 'projects'].includes(kind)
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
    onSave({ ...record, title: form.title.trim(), ...(hasAmount ? { amount: Number(form.amount || 0) } : {}), ...(hasProgress ? { progress: Number(form.progress || 0) } : {}), details })
  }

  return <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
    <motion.form className="item-modal" initial={{ opacity: 0, y: 14, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: .98 }} onClick={event => event.stopPropagation()} onSubmit={save}>
      <div className="modal-header"><div><div className="eyebrow">YOUR WORKSPACE</div><h2>{item ? 'Edit' : 'Add'} {title}</h2></div><button type="button" className="icon-btn" aria-label="Close dialog" onClick={onClose}><X size={17}/></button></div>
      {kind === 'wallet' ? <>
        <div className="notice-box wallet-safety"><CreditCard size={16}/><p><b>Metadata only.</b> Stored fields are the nickname, network, cardholder, last four digits, expiry, and billing label. No full number or verification code is collected.</p></div>
        <label className="form-field"><span>Card nickname</span><input autoFocus required maxLength={48} placeholder="Everyday card" value={form.title} onChange={event => update('title', event.target.value)}/></label>
        <div className="form-grid"><label className="form-field"><span>Card network</span><select required value={form.category} onChange={event => update('category', event.target.value)}><option value="">Choose network</option>{['Visa', 'Mastercard', 'Meeza', 'Telda Mastercard', 'Other'].map(network => <option key={network}>{network}</option>)}</select></label><label className="form-field"><span>Cardholder name</span><input required maxLength={100} autoComplete="cc-name" value={form.holderName} onChange={event => update('holderName', event.target.value)}/></label><label className="form-field"><span>Last four digits</span><input required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off" value={form.lastFour} onChange={event => update('lastFour', event.target.value.replace(/\D/g, '').slice(0, 4))}/></label><label className="form-field"><span>Billing label</span><input maxLength={48} placeholder="Personal" value={form.billingLabel} onChange={event => update('billingLabel', event.target.value)}/></label><label className="form-field"><span>Expiry month</span><select required value={form.expiryMonth} onChange={event => update('expiryMonth', event.target.value)}><option value="">MM</option>{Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0')).map(month => <option key={month}>{month}</option>)}</select></label><label className="form-field"><span>Expiry year</span><select required value={form.expiryYear} onChange={event => update('expiryYear', event.target.value)}><option value="">YYYY</option>{Array.from({ length: 20 }, (_, index) => String(new Date().getFullYear() + index)).map(year => <option key={year}>{year}</option>)}</select></label></div>
      </> : <>
        <label className="form-field"><span>Name</span><input autoFocus required maxLength={240} value={form.title} onChange={event => update('title', event.target.value)}/></label>
        <label className="form-field"><span>Description</span><textarea rows="3" maxLength={20000} value={form.description} onChange={event => update('description', event.target.value)}/></label>
        <div className="form-grid">
          {kind !== 'notes' && <label className="form-field"><span>Date{['events', 'reminders'].includes(kind) ? '' : ' (optional)'}</span><DatePicker label={`Choose ${title} date`} value={form.date} onChange={date => { update('date', date); if (canNotify && date) { update('notificationDate', date); update('notificationEnabled', true) } else if (canNotify) update('notificationEnabled', false) }} clearable={!['events', 'reminders'].includes(kind)}/></label>}
          {['events', 'reminders'].includes(kind) && <label className="form-field"><span>Time (optional)</span><TimePicker label="Choose time" value={form.time} onChange={time => { update('time', time); if (time) update('notificationTime', time) }}/></label>}
          {kind === 'events' && <label className="form-field"><span>Duration (minutes)</span><input type="number" min="15" max="1440" step="15" value={form.durationMinutes} onChange={event => update('durationMinutes', event.target.value)}/></label>}
          {hasAmount && <label className="form-field"><span>Amount</span><input type="number" min="0" step="0.01" required value={form.amount} onChange={event => update('amount', event.target.value)}/></label>}
          {kind !== 'notes' && <label className="form-field"><span>Category</span><input maxLength={120} value={form.category} onChange={event => update('category', event.target.value)}/></label>}
          {['income', 'debts', 'events', 'reminders'].includes(kind) && <label className="form-field"><span>Recurrence</span><select value={form.recurrence} onChange={event => update('recurrence', event.target.value)}><option value="">One time</option>{['daily', 'weekly', 'monthly', 'yearly'].map(value => <option key={value} value={value}>{value}</option>)}</select></label>}
          {['income', 'debts'].includes(kind) && <label className="form-field"><span>{kind === 'income' ? 'Receipt status' : 'Payment status'}</span><select value={form.status} onChange={event => update('status', event.target.value)}>{kind === 'income' ? <><option value="expected">Expected</option><option value="received">Received</option></> : <><option value="unpaid">Unpaid</option><option value="paid">Paid</option></>}</select></label>}
          {kind === 'tasks' && <label className="form-field"><span>Priority</span><select value={form.priority} onChange={event => update('priority', event.target.value)}><option>Low</option><option>Normal</option><option>High</option></select></label>}
          {hasProgress && <label className="form-field"><span>Progress · {form.progress}%</span><input type="range" min="0" max="100" value={form.progress} onChange={event => update('progress', event.target.value)}/></label>}
        </div>
        {canNotify && <div className="notification-editor"><label className="setting-line"><div><b>Send a push notification</b><span>This device must be subscribed in Settings.</span></div><input type="checkbox" checked={form.notificationEnabled} onChange={event => { const enabled = event.target.checked; update('notificationEnabled', enabled); if (enabled && !form.notificationDate) update('notificationDate', form.date || today()) }}/></label>{form.notificationEnabled && <div className="form-grid"><label className="form-field"><span>Notify date</span><DatePicker label="Choose notification date" value={form.notificationDate} onChange={date => update('notificationDate', date)} minDate={today()}/></label><label className="form-field"><span>Notify time</span><TimePicker label="Choose notification time" value={form.notificationTime} onChange={time => update('notificationTime', time)}/></label></div>}</div>}
        {validationError && <p className="account-error" role="alert">{validationError}</p>}
      </>}
      <div className="modal-footer">{item && onDelete && <button type="button" className="danger-btn modal-delete" onClick={() => onDelete(kind, item)}>Delete {title}</button>}<button type="button" className="secondary-btn" onClick={onClose}>Cancel</button><button className="primary-btn" type="submit"><Check size={15}/>{item ? 'Save changes' : `Add ${title}`}</button></div>
    </motion.form>
  </motion.div>
}

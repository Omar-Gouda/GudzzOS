import { useEffect, useState } from 'react'
import { Bell, BellOff } from 'lucide-react'

const decodeKey = value => { const normalized = value.replace(/-/g, '+').replace(/_/g, '/'); const padded = normalized.padEnd(normalized.length + (4 - normalized.length % 4) % 4, '='); return Uint8Array.from(atob(padded), character => character.charCodeAt(0)) }

/** User-initiated browser permission, push subscription, and server-side category preferences. */
export default function NotificationsSettings({ user }) {
  const apiBase = import.meta.env.VITE_API_URL || ''
  const [preferences, setPreferences] = useState({ tasks: true, events: true, reminders: true })
  const [state, setState] = useState('Loading notification settings…')
  const [busy, setBusy] = useState(false)
  const [testBusy, setTestBusy] = useState(false)
  useEffect(() => { if (!user) return; fetch(`${apiBase}/api/notifications/preferences`, { credentials: 'include' }).then(response => response.ok ? response.json() : null).then(value => { if (value) setPreferences(value) }).catch(() => {}).finally(() => setState('Notifications are off until you enable them here.')) }, [apiBase, user])
  async function enable() {
    setBusy(true); setState('')
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) throw new Error('This browser does not support Web Push.')
      if (Notification.permission === 'denied') throw new Error('Notifications are blocked in browser settings; GudzzOS will not ask again automatically.')
      const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
      if (permission !== 'granted') throw new Error('Notification permission was not granted.')
      await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      const registration = await navigator.serviceWorker.ready
      const configResponse = await fetch(`${apiBase}/api/notifications/config`, { credentials: 'include' })
      const config = await configResponse.json()
      if (!configResponse.ok || !config.publicKey) throw new Error('Web Push is not configured on the GudzzOS server yet.')
      let subscription = await registration.pushManager.getSubscription()
      if (!subscription) subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(config.publicKey) })
      const response = await fetch(`${apiBase}/api/notifications/subscriptions`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(subscription) })
      if (!response.ok) throw new Error('Could not save this device subscription.')
      setState('This device is subscribed to GudzzOS Web Push.')
    } catch (error) { setState(error.message) } finally { setBusy(false) }
  }
  async function toggle(key) {
    const next = { ...preferences, [key]: !preferences[key] }; setPreferences(next)
    try { const response = await fetch(`${apiBase}/api/notifications/preferences`, { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) }); if (!response.ok) throw Error(); setState('Notification preferences saved.') } catch { setPreferences(preferences); setState('Could not save notification preferences.') }
  }
  async function disable() {
    setBusy(true)
    try { const registration = await navigator.serviceWorker.getRegistration('/sw.js'); const subscription = await registration?.pushManager.getSubscription(); if (subscription) { await fetch(`${apiBase}/api/notifications/subscriptions`, { method: 'DELETE', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: subscription.endpoint }) }); await subscription.unsubscribe() } setState('This device was unsubscribed.') } catch { setState('Could not remove this device subscription.') } finally { setBusy(false) }
  }
  async function sendTest() {
    setTestBusy(true)
    try {
      const response = await fetch(`${apiBase}/api/notifications/test`, { method: 'POST', credentials: 'include' })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error === 'no_subscriptions' ? 'Enable notifications on this device first.' : `Push test failed for ${result.rejected ?? 'the'} device(s).`)
      setState(`Push service accepted ${result.accepted} of ${result.attempted} device request(s). Check the notification tray.`)
    } catch (error) { setState(error.message) } finally { setTestBusy(false) }
  }
  if (!user) return <section className="card settings-card"><div className="settings-section-title"><span className="settings-icon"><Bell size={17}/></span><div><h3>Device notifications</h3><p>Web Push reminders for tasks, events, and reminders.</p></div></div><div className="notice-box"><p><b>Sign in to enable notifications.</b> Push is scheduled by your GudzzOS server, so this device needs an account session first — sign in under Self-hosted sync &amp; account below, then come back here.</p></div></section>
  return <section className="card settings-card"><div className="settings-section-title"><span className="settings-icon"><Bell size={17}/></span><div><h3>Device notifications</h3><p>Web Push is scheduled by your GudzzOS server and may be delayed while the laptop is off.</p></div></div><div className="notification-actions"><button className="primary-btn" disabled={busy} onClick={enable}><Bell size={15}/>{busy ? 'Working…' : 'Enable on this device'}</button><button className="secondary-btn" disabled={busy} onClick={disable}><BellOff size={15}/>Unsubscribe</button><button className="secondary-btn" disabled={testBusy} onClick={sendTest}>{testBusy ? 'Sending…' : 'Send test notification'}</button></div><div className="notification-preferences">{[['tasks','Task deadlines'],['events','Calendar events'],['reminders','Reminders']].map(([key,label])=><label className="setting-line" key={key}><div><b>{label}</b><span>Allow this notification category.</span></div><input type="checkbox" checked={preferences[key]} onChange={() => toggle(key)}/></label>)}</div><p className="notification-state" role="status">{state}</p></section>
}

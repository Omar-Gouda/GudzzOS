import { useEffect, useState } from 'react'
import { CalendarSync } from 'lucide-react'
import {
  disconnectGcal, gcalConnected, getGcalConfig, lastGcalResult,
  pendingMirrors, requestGcalToken, setGcalConfig, trySilentReconnect,
} from '../lib/googleCalendar.js'

/**
 * Google Calendar mirror: dated tasks/events/reminders are copied to the
 * user's Google Calendar with a popup reminder, so Google delivers the
 * deadline alert even when GudzzOS push cannot (laptop asleep, or the
 * frontend-only deployment). One-way: GudzzOS -> Google.
 */
export default function GoogleCalendarSettings({ setToast }) {
  const [config, setConfig] = useState(getGcalConfig)
  const [clientId, setClientId] = useState(config.clientId)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [, setTick] = useState(0)
  const connected = gcalConnected()
  useEffect(() => { trySilentReconnect().then(() => setTick(t => t + 1)) }, [])

  const saveClientId = value => {
    setClientId(value)
    setConfig(setGcalConfig({ clientId: value.trim() }))
  }

  const connect = async () => {
    setBusy(true); setStatus('Opening Google sign-in…')
    try {
      setGcalConfig({ clientId: clientId.trim(), enabled: true })
      await requestGcalToken({ interactive: true })
      setConfig(getGcalConfig())
      setStatus('Connected. Syncing automatically — existing items and every future change mirror on their own.')
      setToast('Google Calendar connected')
      // Workspace listens and mirrors everything existing; after that the
      // data diff captures every update with no manual action.
      dispatchEvent(new Event('gudzzos-gcal-connected'))
    } catch (error) {
      setGcalConfig({ enabled: false })
      setConfig(getGcalConfig())
      setStatus(`Could not connect: ${error.message}. Check the Client ID and that this site's origin is authorized in Google Cloud Console.`)
    } finally { setBusy(false) }
  }

  const disconnect = () => {
    disconnectGcal()
    setConfig(getGcalConfig())
    setStatus('Disconnected. Events already in Google Calendar stay there.')
  }

  return (
    <section className="card settings-card">
      <div className="settings-section-title">
        <span className="settings-icon"><CalendarSync size={17} /></span>
        <div>
          <h3>Google Calendar reminders</h3>
          <p>Dated tasks, events and reminders mirror to your Google Calendar with a popup reminder, so Google alerts you even when GudzzOS push can't.</p>
        </div>
      </div>
      <label className="form-field">
        <span>Google OAuth Client ID</span>
        <input
          value={clientId}
          onChange={event => saveClientId(event.target.value)}
          placeholder="1234567890-abc…apps.googleusercontent.com"
          autoComplete="off"
          spellCheck="false"
        />
      </label>
      <p className="settings-note">
        One-time setup in Google Cloud Console: create a project, enable the Google Calendar API,
        create an OAuth client (Web application), and add this site's origin
        (<code>{location.origin}</code>) under Authorized JavaScript origins. Paste the Client ID above — it is a public identifier, not a secret.
      </p>
      <div className="settings-actions">
        {!connected
          ? <button className="primary-btn" disabled={busy || !clientId.trim()} onClick={connect}>{config.enabled ? 'Reconnect Google Calendar' : 'Connect Google Calendar'}</button>
          : <button className="secondary-btn" disabled={busy} onClick={disconnect}>Disconnect</button>}
      </div>
      {connected && (
        <p className="settings-note">Syncing automatically — every create, edit, delete and reschedule mirrors to Google Calendar on its own{pendingMirrors().length ? ` (${pendingMirrors().length} item${pendingMirrors().length === 1 ? '' : 's'} waiting, retrying automatically)` : ''}.</p>
      )}
      {config.enabled && !connected && (
        <p className="settings-note">Sync is on. GudzzOS reconnects automatically when Google allows; if this stays, tap Reconnect once to resume mirroring{pendingMirrors().length ? ` (${pendingMirrors().length} item${pendingMirrors().length === 1 ? '' : 's'} waiting to sync)` : ''}.</p>
      )}
      {status && <p className="settings-note" role="status">{status}</p>}
      {lastGcalResult() && (
        <p className="settings-note">
          Last mirror: {lastGcalResult().ok ? '✓' : '✗'} {lastGcalResult().message}
          {' · '}{new Date(lastGcalResult().at).toLocaleTimeString()}
        </p>
      )}
    </section>
  )
}

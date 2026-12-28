import { useEffect, useState } from 'react'
import { CalendarSync, ChevronDown } from 'lucide-react'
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
  const [setupOpen, setSetupOpen] = useState(!config.clientId)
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
      setStatus('Connected — everything syncs automatically.')
      setToast('Google Calendar connected')
      // Workspace listens and mirrors everything existing; after that the
      // data diff captures every update with no manual action.
      dispatchEvent(new Event('gudzzos-gcal-connected'))
    } catch (error) {
      setGcalConfig({ enabled: false })
      setConfig(getGcalConfig())
      setStatus(`Could not connect: ${error.message}`); setSetupOpen(true)
    } finally { setBusy(false) }
  }

  const disconnect = () => {
    disconnectGcal()
    setConfig(getGcalConfig())
    setStatus('Disconnected. Events already in Google Calendar stay there.')
  }

  const waiting = pendingMirrors().length
  const last = lastGcalResult()
  return (
    <section className="card settings-card">
      <div className="settings-section-title">
        <span className="settings-icon"><CalendarSync size={17} /></span>
        <div>
          <h3>Google Calendar</h3>
          <p>Your dated tasks and reminders appear in Google Calendar with a popup.</p>
        </div>
      </div>
      <p className="settings-status" role="status">
        {connected
          ? <>Connected · syncing automatically{waiting ? ` · ${waiting} waiting` : ''}</>
          : config.enabled
            ? <>Reconnect needed{waiting ? ` · ${waiting} waiting` : ''}</>
            : 'Not connected'}
        {last && <> · Last sync {last.ok ? '✓' : '✗'} {new Date(last.at).toLocaleTimeString()}</>}
      </p>
      {status && <p className="settings-note" role="status">{status}</p>}
      <div className="settings-actions">
        {!connected
          ? <button className="primary-btn" disabled={busy || !clientId.trim()} onClick={connect}>{config.enabled ? 'Reconnect' : 'Connect Google Calendar'}</button>
          : <button className="secondary-btn" disabled={busy} onClick={disconnect}>Disconnect</button>}
        <button type="button" className="disclosure-btn" aria-expanded={setupOpen} onClick={() => setSetupOpen(o => !o)}>
          Setup details <ChevronDown size={14} className={setupOpen ? 'open' : ''} />
        </button>
      </div>
      {setupOpen && (
        <div className="settings-disclosure">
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
            One-time setup in Google Cloud Console: enable the Google Calendar API, create an
            OAuth client (Web application), add <code>{location.origin}</code> under Authorized
            JavaScript origins, then paste the Client ID here.
          </p>
        </div>
      )}
    </section>
  )
}

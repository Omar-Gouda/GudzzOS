import { useState } from 'react'
import { CalendarSync } from 'lucide-react'
import {
  GCAL_KINDS, disconnectGcal, gcalConnected, getGcalConfig, lastGcalResult,
  fetchGoogleEvent, listTodayGoogleEvents, recordGcalResult, requestGcalToken, setGcalConfig, syncRecordToGoogle,
} from '../lib/googleCalendar.js'

/**
 * Google Calendar mirror: dated tasks/events/reminders are copied to the
 * user's Google Calendar with a popup reminder, so Google delivers the
 * deadline alert even when GudzzOS push cannot (laptop asleep, or the
 * frontend-only deployment). One-way: GudzzOS -> Google.
 */
export default function GoogleCalendarSettings({ data, setToast, onGoogleEventId }) {
  const [config, setConfig] = useState(getGcalConfig)
  const [clientId, setClientId] = useState(config.clientId)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const connected = gcalConnected()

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
      setStatus('Connected. New dated tasks, events and reminders will mirror to Google Calendar.')
      setToast('Google Calendar connected')
    } catch (error) {
      setGcalConfig({ enabled: false })
      setConfig(getGcalConfig())
      setStatus(`Could not connect: ${error.message}. Check the Client ID and that this site's origin is authorized in Google Cloud Console.`)
    } finally { setBusy(false) }
  }

  const sendTest = async () => {
    setBusy(true); setStatus('Creating a test event in Google Calendar…')
    try {
      const when = new Date(Date.now() + 5 * 60_000)
      const key = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`
      const time = `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`
      const id = await syncRecordToGoogle({
        id: `gudzzos-test-${Date.now()}`, kind: 'reminders', title: 'GudzzOS test reminder',
        date: key, details: { time, notificationAt: when.getTime() },
      })
      localStorage.setItem('gudzzos-gcal-test-event', id)
      recordGcalResult(true, 'Test event created in Google Calendar')
      setStatus(`Test event created (id ${id}). Check Google Calendar in 5 minutes for “GudzzOS test reminder” and its popup.`)
    } catch (error) {
      recordGcalResult(false, error.message)
      setStatus(`Test failed: ${error.message}`)
    } finally { setBusy(false) }
  }

  const verifyTest = async () => {
    const id = localStorage.getItem('gudzzos-gcal-test-event')
    if (!id) { setStatus('No test event yet — send one first.'); return }
    setBusy(true); setStatus('Asking Google for the test event…')
    try {
      const event = await fetchGoogleEvent(id)
      if (!event) setStatus(`Google says event ${id} does not exist on your primary calendar.`)
      else setStatus(`Google has it: “${event.summary}” · status ${event.status} · starts ${event.start?.dateTime || event.start?.date} · organizer ${event.organizer?.email || 'unknown'} · open: ${event.htmlLink}`)
    } catch (error) {
      setStatus(`Verify failed: ${error.message}`)
    } finally { setBusy(false) }
  }

  const listToday = async () => {
    setBusy(true); setStatus('Listing today’s events from Google…')
    try {
      const items = await listTodayGoogleEvents()
      setStatus(items.length ? `Google API sees today: ${items.join(' · ')}` : 'Google API sees no events today on your primary calendar.')
    } catch (error) {
      setStatus(`List failed: ${error.message}`)
    } finally { setBusy(false) }
  }

  const disconnect = () => {
    disconnectGcal()
    setConfig(getGcalConfig())
    setStatus('Disconnected. Events already in Google Calendar stay there.')
  }

  const syncAll = async () => {
    setBusy(true); setStatus('Syncing existing dated items…')
    let synced = 0, failed = 0
    for (const kind of GCAL_KINDS) {
      for (const record of data[kind] || []) {
        if (!record.date) continue
        try {
          const googleEventId = await syncRecordToGoogle({ ...record, kind })
          if (googleEventId !== undefined) {
            onGoogleEventId(kind, record.id, googleEventId)
            synced += 1
          }
        } catch { failed += 1 }
      }
    }
    setBusy(false)
    setStatus(`Synced ${synced} item${synced === 1 ? '' : 's'} to Google Calendar${failed ? `, ${failed} failed (reconnect and retry)` : ''}.`)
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
          ? <button className="primary-btn" disabled={busy || !clientId.trim()} onClick={connect}>Connect Google Calendar</button>
          : <>
              <button className="primary-btn" disabled={busy} onClick={syncAll}>Sync existing items now</button>
              <button className="secondary-btn" disabled={busy} onClick={sendTest}>Send test event</button>
              <button className="secondary-btn" disabled={busy} onClick={verifyTest}>Verify test event</button>
              <button className="secondary-btn" disabled={busy} onClick={listToday}>List today from Google</button>
              <button className="secondary-btn" disabled={busy} onClick={disconnect}>Disconnect</button>
            </>}
      </div>
      {config.enabled && !connected && (
        <p className="settings-note">Sync is on, but the Google session expired (tokens last about an hour). Reconnect to resume mirroring; items saved meanwhile sync on the next edit or via “Sync existing items”.</p>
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

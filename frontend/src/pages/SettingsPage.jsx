import { useState } from 'react'
import { Activity, ChevronDown, Clock3, Download, Sun, UserRound, Wallet } from 'lucide-react'
import NotificationsSettings from '../components/NotificationsSettings.jsx'
import GoogleCalendarSettings from '../components/GoogleCalendarSettings.jsx'
import { CURRENCIES, getCurrency, setCurrency } from '../lib/currency.js'
import CustomSelect from '../components/ui/CustomSelect.jsx'
import { normalizeData, RECORD_KINDS, todayKey } from '../lib/workspace.js'
import { writeData } from '../lib/db.js'
import { cleanUsername, USERNAME_MAX } from '../lib/greeting.js'
import { NOTE_FOLDERS_KEY } from '../lib/notes.js'

export default function SettingsPage({
  dark, setDark, data, setToast, currency, onCurrencyChange, username = '', onUsernameChange,
  user, authReady, online, sync, pendingCount, onSignIn, onSignOut, onMerge,
}) {
  const [backupStatus, setBackupStatus] = useState('')
  const [nameDraft, setNameDraft] = useState(username)
  const [editingName, setEditingName] = useState(!username)

  const exportData = async () => {
    setBackupStatus('Preparing backup…')
    await new Promise(resolve => requestAnimationFrame(resolve))
    const noteFolders = (() => {
      try { return JSON.parse(localStorage.getItem(NOTE_FOLDERS_KEY) || '[]') } catch { return [] }
    })()
    const blob = new Blob([JSON.stringify({ ...data, settings: { username, noteFolders } }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `gudzzos-backup-${todayKey()}.json`
    a.click()
    URL.revokeObjectURL(url)
    setBackupStatus('Backup downloaded.')
    setToast('Backup downloaded')
  }

  const importData = event => {
    const file = event.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onprogress = e => {
      if (e.lengthComputable) setBackupStatus(`Reading backup · ${Math.round((e.loaded / e.total) * 100)}%`)
    }
    reader.onload = async () => {
      setBackupStatus('Validating and restoring backup…')
      try {
        const parsed = JSON.parse(reader.result)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error()
        for (const key of RECORD_KINDS) {
          if (parsed[key] !== undefined && !Array.isArray(parsed[key])) throw Error()
        }
        const { settings, ...records } = parsed
        await writeData(normalizeData(records))
        if (typeof settings?.username === 'string') onUsernameChange?.(settings.username)
        if (Array.isArray(settings?.noteFolders)) {
          try { localStorage.setItem(NOTE_FOLDERS_KEY, JSON.stringify(settings.noteFolders.filter(name => typeof name === 'string'))) } catch { /* ignore */ }
        }
        setBackupStatus('Restore complete. Reloading…')
        location.reload()
      } catch {
        setBackupStatus('Restore failed. Current data was kept.')
        setToast('That backup file could not be read')
      }
    }
    reader.readAsText(file)
  }

  const recordCount = Object.values(data).reduce((sum, arr) => sum + (arr?.length || 0), 0)

  return (
    <div className="settings-layout">
      <section className="card settings-card" key={username}>
        <div className="settings-section-title">
          <span className="settings-icon"><UserRound size={17} /></span>
          <div><h3>Profile</h3><p>Your name appears in the greeting at the top.</p></div>
        </div>
        {username && !editingName ? (
          <div className="setting-line username-line">
            <div><b>Hello, {username}</b><span>Shown in the greeting at the top.</span></div>
            <span className="username-controls">
              <button type="button" className="secondary-btn" onClick={() => { setNameDraft(username); setEditingName(true) }}>Update</button>
            </span>
          </div>
        ) : (
          <form
            className="setting-line username-line"
            onSubmit={e => {
              e.preventDefault()
              const name = cleanUsername(nameDraft)
              setNameDraft(name)
              onUsernameChange?.(name)
              setEditingName(!name)
              setToast(name ? `Saved — hello, ${name}` : 'Name cleared')
            }}
          >
            <div><b>Your name</b><span>Shown as “Good evening, {nameDraft.trim() || '…'}”.</span></div>
            <span className="username-controls">
              <input
                aria-label="Your name" value={nameDraft} maxLength={USERNAME_MAX}
                placeholder="Your name" autoComplete="name" autoFocus={Boolean(username)}
                onChange={e => setNameDraft(e.target.value)}
              />
              <button type="submit" className="secondary-btn">Save</button>
            </span>
          </form>
        )}
      </section>

      <section className="card settings-card">
        <div className="settings-section-title">
          <span className="settings-icon"><Sun size={17} /></span>
          <div><h3>Appearance</h3><p>Choose a comfortable look for your workspace.</p></div>
        </div>
        <label className="setting-line">
          <div><b>Dark mode</b><span>Use a darker palette in low light.</span></div>
          <input type="checkbox" checked={dark} onChange={e => setDark(e.target.checked)} />
        </label>
        <div className="setting-line">
          <div><b>Motion</b><span>Your system’s reduced motion preference is respected.</span></div>
          <span className="setting-value">Automatic</span>
        </div>
      </section>

      <section className="card settings-card">
        <div className="settings-section-title">
          <span className="settings-icon"><Wallet size={17} /></span>
          <div><h3>Money</h3><p>Currency label used across Finance and the dashboard.</p></div>
        </div>
        <label className="setting-line">
          <div><b>Display currency</b><span>Amounts stay the same; only the label changes.</span></div>
          <CustomSelect
            ariaLabel="Display currency"
            value={currency}
            options={CURRENCIES.map(code => ({ value: code, label: code }))}
            onChange={value => { setCurrency(value); onCurrencyChange(getCurrency()) }}
          />
        </label>
      </section>

      <section className="card settings-card">
        <div className="settings-section-title">
          <span className="settings-icon"><Download size={17} /></span>
          <div><h3>Your data</h3><p>Everything is stored on this device in IndexedDB.</p></div>
        </div>
        <div className="setting-line">
          <div><b>Export backup</b><span>Download a JSON copy of your GudzzOS data.</span></div>
          <button className="secondary-btn" onClick={exportData}><Download size={15} />Export</button>
        </div>
        <div className="setting-line">
          <div><b>Restore backup</b><span>Replace this device’s data with a backup file.</span></div>
          <label className="secondary-btn file-btn">
            Choose file
            <input type="file" accept="application/json" onChange={importData} />
          </label>
        </div>
        <div className="setting-line">
          <div><b>Workspace records</b><span>Tasks, events, money and more.</span></div>
          <span className="setting-value">{recordCount} items</span>
        </div>
        <p className="backup-state" role="status">{backupStatus}</p>
      </section>

      <NotificationsSettings user={user} />
      <GoogleCalendarSettings setToast={setToast} />
      <ServerAccount
        user={user} authReady={authReady} online={online} sync={sync}
        pendingCount={pendingCount} onSignIn={onSignIn} onSignOut={onSignOut} onMerge={onMerge}
      />
    </div>
  )
}

function ServerAccount({ user, authReady, online, sync, pendingCount, onSignIn, onSignOut, onMerge }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [create, setCreate] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [syncBusy, setSyncBusy] = useState(false)
  const [openOverride, setOpenOverride] = useState(null)
  const open = openOverride ?? Boolean(user)
  const setOpen = value => setOpenOverride(typeof value === 'function' ? value(open) : value)

  async function syncNow() {
    setSyncBusy(true); setError('')
    try { await onMerge() } catch (err) { setError(err.message) } finally { setSyncBusy(false) }
  }
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError('')
    try { await onSignIn(email, password, create); setPassword('') }
    catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <section className="card settings-card">
      <button type="button" className="settings-collapse-head" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span className="settings-icon"><Activity size={17} /></span>
        <span className="settings-collapse-text">
          <b>Self-hosted sync &amp; account</b>
          <span>{user ? `Signed in as ${user.email}` : 'Optional — only if you run your own GudzzOS server.'}</span>
        </span>
        <ChevronDown size={16} className={open ? 'open' : ''} />
      </button>
      {open && (<>
      {!online ? (
        <div className="notice-box">
          <span className="notice-mark"><Clock3 size={16} /></span>
          <p><b>Offline.</b> Local changes remain in IndexedDB and wait for the connection to return.</p>
        </div>
      ) : !authReady ? (
        <div className="notice-box">
          <span className="notice-mark"><Clock3 size={16} /></span>
          <p>Checking your local GudzzOS server session…</p>
        </div>
      ) : user ? (
        <>
          <div className="account-row">
            <div><b>{user.email}</b><span>Signed in · {pendingCount} pending local changes</span></div>
            <span className="server-sync-label">{sync}</span>
          </div>
          <div className="account-actions">
            <button className="secondary-btn" disabled={syncBusy || !online} onClick={syncNow}>
              {syncBusy ? 'Synchronizing…' : 'Sync now'}
            </button>
            <button className="secondary-btn" onClick={onSignOut}>Sign out</button>
          </div>
        </>
      ) : (
        <>
          <div className="notice-box">
            <span className="notice-mark"><Clock3 size={16} /></span>
            <p>
              <b>Local data remains available.</b> Sign in to a running self-hosted GudzzOS API.
              On first sync, local records are uploaded additively; the server version wins if
              the same record was changed on another device.
            </p>
          </div>
          <form className="account-form" onSubmit={submit}>
            <label className="form-field">
              <span>Email</span>
              <input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} />
            </label>
            <label className="form-field">
              <span>Password · at least 12 characters</span>
              <input
                type="password" minLength="12" required
                autoComplete={create ? 'new-password' : 'current-password'}
                value={password} onChange={e => setPassword(e.target.value)}
              />
            </label>
            {error && <p className="account-error">{error}</p>}
            <div className="account-actions">
              <button className="primary-btn" disabled={busy || !online}>
                {busy ? 'Connecting…' : create ? 'Create account' : 'Sign in'}
              </button>
              <button type="button" className="link-btn" onClick={() => { setCreate(!create); setError('') }}>
                {create ? 'I already have an account' : 'Create an account'}
              </button>
            </div>
          </form>
        </>
      )}
      </>)}
    </section>
  )
}

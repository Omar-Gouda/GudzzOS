import { useEffect, useState } from 'react'
import { Camera, Copy, Eye, EyeOff, Lock, Plus, ShieldCheck, Trash2, Unlock } from 'lucide-react'
import {
  addVaultCard, formatCardNumber, listVaultCards, lockVault, removeVaultCard,
  revealVaultCard, setupVault, unlockVault, vaultExists, vaultUnlocked,
} from '../lib/cardVault.js'
import { parseScannedCard } from '../lib/cardScan.js'

/**
 * Encrypted card vault UI. Numbers are encrypted on this device under a
 * passphrase; CVV is never collected. See lib/cardVault.js.
 */
export default function CardVault({ setToast }) {
  const [exists, setExists] = useState(vaultExists)
  const [unlocked, setUnlocked] = useState(vaultUnlocked)
  const [cards, setCards] = useState(listVaultCards)
  const [passphrase, setPassphrase] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ label: '', holderName: '', number: '', expiryMonth: '', expiryYear: '' })
  const [revealed, setRevealed] = useState({})
  const [scanning, setScanning] = useState(false)
  const [scanStatus, setScanStatus] = useState('')

  // Reflect auto-lock in the UI.
  useEffect(() => {
    const timer = setInterval(() => {
      if (!vaultUnlocked()) { setUnlocked(false); setRevealed({}) }
    }, 5000)
    return () => clearInterval(timer)
  }, [])

  const refresh = () => { setExists(vaultExists()); setUnlocked(vaultUnlocked()); setCards(listVaultCards()) }

  const run = async action => {
    setError('')
    try { await action(); refresh() } catch (err) { setError(err.message) }
  }

  const setup = () => run(async () => {
    if (passphrase !== confirm) throw new Error('Passphrases do not match')
    await setupVault(passphrase)
    setPassphrase(''); setConfirm('')
    setToast('Vault created on this device')
  })

  const unlock = () => run(async () => {
    await unlockVault(passphrase)
    setPassphrase('')
  })

  const lock = () => { lockVault(); setRevealed({}); refresh() }

  const add = () => run(async () => {
    await addVaultCard(form)
    setForm({ label: '', holderName: '', number: '', expiryMonth: '', expiryYear: '' })
    setAdding(false)
    setToast('Card encrypted and saved on this device')
  })

  const scanCard = async file => {
    if (!file) return
    setError(''); setScanning(true); setScanStatus('Preparing photo on this device…')
    let worker
    try {
      const bitmap = await createImageBitmap(file)
      const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(bitmap.width * scale)
      canvas.height = Math.round(bitmap.height * scale)
      const context = canvas.getContext('2d')
      context.filter = 'grayscale(1) contrast(1.25)'
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      bitmap.close?.()
      const { createWorker } = await import('tesseract.js')
      worker = await createWorker('eng', 1, {
        workerPath: '/ocr/worker.min.js',
        corePath: '/ocr',
        langPath: '/ocr',
        logger: message => {
          if (message.status === 'recognizing text') setScanStatus(`Reading card… ${Math.round(message.progress * 100)}%`)
          else if (message.status) setScanStatus('Loading on-device reader…')
        },
      })
      await worker.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/ -' })
      const { data } = await worker.recognize(canvas)
      const parsed = parseScannedCard(data.text)
      if (!parsed.number && !parsed.expiryMonth) throw new Error('Could not read that card. Try brighter light, fill the frame, and keep the number flat.')
      setForm(current => ({
        ...current,
        number: parsed.number || current.number,
        expiryMonth: parsed.expiryMonth || current.expiryMonth,
        expiryYear: parsed.expiryYear || current.expiryYear,
        holderName: current.holderName || parsed.holderName,
      }))
      setScanStatus('Scan filled in. Check every digit before saving — the photo was not uploaded or stored.')
      setToast('Card scan filled in — please check it')
    } catch (err) {
      setError(err.message || 'Card scan failed. You can still enter the card manually.')
      setScanStatus('')
    } finally {
      await worker?.terminate().catch(() => {})
      setScanning(false)
    }
  }

  const toggleReveal = async card => {
    if (revealed[card.id]) {
      setRevealed(current => ({ ...current, [card.id]: undefined }))
      return
    }
    try {
      const number = await revealVaultCard(card.id)
      setRevealed(current => ({ ...current, [card.id]: number }))
    } catch (err) { setError(err.message); refresh() }
  }

  const copy = async card => {
    const number = revealed[card.id] || await revealVaultCard(card.id)
    await navigator.clipboard.writeText(number)
    setToast('Card number copied')
  }

  return (
    <section className="wallet-section">
      <div className="wallet-heading">
        <div>
          <div className="eyebrow">ENCRYPTED VAULT</div>
          <h3>Full card numbers, encrypted</h3>
          <p>Encrypted on this device with your passphrase. Never synced, never in backups. No CVV is collected — keep that memorized.</p>
        </div>
        {unlocked && (
          <div className="settings-actions" style={{ paddingTop: 0 }}>
            <button className="secondary-btn" onClick={lock}><Lock size={14} /> Lock</button>
            <button className="primary-btn" onClick={() => setAdding(value => !value)}><Plus size={15} /> Add card</button>
          </div>
        )}
      </div>

      {!exists && (
        <div className="card settings-card">
          <p className="settings-note" style={{ marginTop: 0 }}>
            <ShieldCheck size={13} /> Create a vault passphrase (8+ characters). It encrypts your card numbers
            on this device only. <b>There is no recovery</b> — if you forget it, the vault cannot be opened.
          </p>
          <div className="form-grid">
            <label className="form-field"><span>Vault passphrase</span>
              <input type="password" value={passphrase} onChange={e => setPassphrase(e.target.value)} autoComplete="new-password" /></label>
            <label className="form-field"><span>Confirm passphrase</span>
              <input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="new-password" /></label>
          </div>
          <button className="primary-btn" onClick={setup}>Create encrypted vault</button>
        </div>
      )}

      {exists && !unlocked && (
        <div className="card settings-card">
          <label className="form-field"><span>Vault passphrase</span>
            <input type="password" value={passphrase} onChange={e => setPassphrase(e.target.value)}
              autoComplete="current-password"
              onKeyDown={e => { if (e.key === 'Enter') unlock() }} /></label>
          <button className="primary-btn" onClick={unlock}><Unlock size={14} /> Unlock vault</button>
          {cards.length > 0 && <p className="settings-note">{cards.length} encrypted card{cards.length === 1 ? '' : 's'} on this device.</p>}
        </div>
      )}

      {unlocked && adding && (
        <div className="card settings-card">
          <div className="settings-actions" style={{ paddingTop: 0, marginBottom: 12 }}>
            <label className="secondary-btn file-btn">
              <Camera size={15} /> {scanning ? 'Scanning…' : 'Scan card with camera'}
              <input type="file" accept="image/*" capture="environment" disabled={scanning}
                onChange={event => { scanCard(event.target.files?.[0]); event.target.value = '' }} />
            </label>
          </div>
          <p className="settings-note" style={{ marginTop: 0 }}>
            The photo is read on this device and is not uploaded or stored. First scan loads the reader from GudzzOS itself.
          </p>
          {scanStatus && <p className="settings-note" role="status">{scanStatus}</p>}
          <div className="form-grid">
            <label className="form-field"><span>Label</span>
              <input value={form.label} onChange={e => setForm({ ...form, label: e.target.value })} placeholder="Main Visa" /></label>
            <label className="form-field"><span>Cardholder</span>
              <input value={form.holderName} onChange={e => setForm({ ...form, holderName: e.target.value })} autoComplete="cc-name" /></label>
          </div>
          <label className="form-field"><span>Card number</span>
            <input value={form.number} inputMode="numeric" autoComplete="cc-number"
              onChange={e => setForm({ ...form, number: e.target.value })} placeholder="4242 4242 4242 4242" /></label>
          <div className="form-grid">
            <label className="form-field"><span>Expiry month</span>
              <input value={form.expiryMonth} inputMode="numeric" maxLength={2} placeholder="MM"
                onChange={e => setForm({ ...form, expiryMonth: e.target.value })} /></label>
            <label className="form-field"><span>Expiry year</span>
              <input value={form.expiryYear} inputMode="numeric" maxLength={4} placeholder="YYYY"
                onChange={e => setForm({ ...form, expiryYear: e.target.value })} /></label>
          </div>
          <p className="settings-note">No CVV field, on purpose: security codes must never be stored.</p>
          <div className="settings-actions">
            <button className="primary-btn" onClick={add}>Encrypt &amp; save</button>
            <button className="secondary-btn" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </div>
      )}

      {cards.length > 0 && (
        <div className="wallet-grid" style={{ marginTop: 13 }}>
          {cards.map(card => (
            <article className="wallet-card card" key={card.id}>
              <div className="wallet-card-top"><span>{card.network}</span><span>{card.label}</span></div>
              <div className="wallet-card-number">
                {revealed[card.id] ? formatCardNumber(revealed[card.id]) : `•••• •••• •••• ${card.lastFour}`}
              </div>
              <div className="wallet-card-bottom">
                <span><small>CARDHOLDER</small><b>{card.holderName || '—'}</b></span>
                <span><small>EXPIRES</small><b>{card.expiryMonth || 'MM'}/{card.expiryYear || 'YYYY'}</b></span>
              </div>
              {unlocked && (
                <div className="wallet-card-actions">
                  <button className="quiet-icon" aria-label={revealed[card.id] ? 'Hide number' : 'Reveal number'} onClick={() => toggleReveal(card)}>
                    {revealed[card.id] ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                  <button className="quiet-icon" aria-label="Copy number" onClick={() => copy(card)}><Copy size={14} /></button>
                  <button className="quiet-icon" aria-label="Delete card" onClick={() => run(async () => removeVaultCard(card.id))}><Trash2 size={14} /></button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {error && <p className="settings-note" role="alert">{error}</p>}
    </section>
  )
}

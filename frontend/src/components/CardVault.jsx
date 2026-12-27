import { useEffect, useRef, useState } from 'react'
import { Camera, Check, Copy, Eye, EyeOff, Flashlight, Lock, Plus, ShieldCheck, Trash2, Unlock, X } from 'lucide-react'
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
  const [liveOpen, setLiveOpen] = useState(false)
  const [liveState, setLiveState] = useState('idle') // idle | scanning | found
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const workerRef = useRef(null)
  const liveStopRef = useRef(false)
  const captureNowRef = useRef(false)
  const [torchOn, setTorchOn] = useState(false)
  const [torchSupported, setTorchSupported] = useState(false)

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

  const applyParsed = parsed => {
    setForm(current => ({
      ...current,
      number: parsed.number || current.number,
      expiryMonth: parsed.expiryMonth || current.expiryMonth,
      expiryYear: parsed.expiryYear || current.expiryYear,
      holderName: current.holderName || parsed.holderName,
    }))
    setScanStatus('Scan filled in. Check every digit before saving — nothing was uploaded or stored.')
    setToast('Card scan filled in — please check it')
  }

  const stopLiveScan = async () => {
    liveStopRef.current = true
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
    await workerRef.current?.terminate().catch(() => {})
    workerRef.current = null
    setLiveOpen(false)
    setLiveState('idle')
    setTorchOn(false)
    setScanning(false)
  }

  // Crop to the card frame, upscale, and render one OCR-friendly variant.
  // Real cards fail in different ways (shiny, embossed, light-on-dark), so
  // attempts cycle through normal / inverted / threshold renderings.
  const frameCanvas = (source, sourceWidth, sourceHeight, variant, rotate = 0) => {
    const cropWidth = sourceWidth * 0.94
    const cropHeight = Math.min(sourceHeight * 0.92, cropWidth / 1.586)
    const cropX = (sourceWidth - cropWidth) / 2
    const cropY = (sourceHeight - cropHeight) / 2
    const canvas = document.createElement('canvas')
    const outWidth = 1280
    const outHeight = Math.round(outWidth * cropHeight / cropWidth)
    canvas.width = rotate ? outHeight : outWidth
    canvas.height = rotate ? outWidth : outHeight
    const context = canvas.getContext('2d')
    if (rotate) {
      context.translate(canvas.width / 2, canvas.height / 2)
      context.rotate(rotate * Math.PI / 180)
      context.translate(-outWidth / 2, -outHeight / 2)
    }
    context.filter = variant === 'invert'
      ? 'grayscale(1) invert(1) contrast(1.3)'
      : 'grayscale(1) contrast(1.35) brightness(1.05)'
    context.drawImage(source, cropX, cropY, cropWidth, cropHeight, 0, 0, outWidth, outHeight)
    if (variant === 'threshold') {
      const image = context.getImageData(0, 0, canvas.width, canvas.height)
      const data = image.data
      for (let i = 0; i < data.length; i += 4) {
        const value = data[i] > 150 ? 255 : 0
        data[i] = value; data[i + 1] = value; data[i + 2] = value
      }
      context.putImageData(image, 0, 0)
    }
    return canvas
  }

  const recognizeVariant = async (worker, canvas, psm) => {
    await worker.setParameters({
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789/ -',
      tessedit_pageseg_mode: String(psm),
    })
    const { data } = await worker.recognize(canvas)
    return parseScannedCard(data.text)
  }

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0]
    if (!track) return
    try {
      await track.applyConstraints({ advanced: [{ torch: !torchOn }] })
      setTorchOn(value => !value)
    } catch { setTorchSupported(false) }
  }

  // Live scanner: hold the card inside the frame. Frames are OCR-read on
  // this device until a checksum-valid number is found, then the frame
  // lights green and the form is filled for confirmation.
  const startLiveScan = async () => {
    setError(''); setLiveOpen(true); setLiveState('scanning'); setScanning(true)
    setScanStatus('Hold the card inside the frame, flat and well lit…')
    liveStopRef.current = false
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      })
      if (liveStopRef.current) { stream.getTracks().forEach(track => track.stop()); return }
      streamRef.current = stream
      const track = stream.getVideoTracks()[0]
      setTorchSupported(Boolean(track?.getCapabilities?.().torch))
      track?.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {})
      const { createWorker } = await import('tesseract.js')
      const worker = await createWorker('eng', 1, {
        workerPath: '/ocr/worker.min.js', corePath: '/ocr', langPath: '/ocr',
      })
      workerRef.current = worker
      // Wait for the video element + first frame.
      for (let i = 0; i < 50 && !liveStopRef.current; i += 1) {
        const video = videoRef.current
        if (video && video.readyState >= 2) break
        if (video && video.srcObject !== stream) { video.srcObject = stream; video.play().catch(() => {}) }
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      const variants = ['normal', 'invert', 'threshold', 'normal', 'normal']
      const psms = [6, 6, 11, 11, 6]
      const rotations = [0, 0, 0, 0, 90]
      const textDetector = 'TextDetector' in window ? new window.TextDetector() : null
      let attempt = 0
      let best = { number: '', expiryMonth: '', expiryYear: '', holderName: '' }
      const startedAt = Date.now()
      while (!liveStopRef.current) {
        const video = videoRef.current
        if (!video || video.readyState < 2) { await new Promise(r => setTimeout(r, 200)); continue }
        const deepPass = captureNowRef.current
        captureNowRef.current = false
        if (textDetector) {
          try {
            const blocks = await textDetector.detect(video)
            const parsed = parseScannedCard(blocks.map(block => block.rawValue).join('\n'))
            best = {
              number: parsed.number || best.number,
              expiryMonth: parsed.expiryMonth || best.expiryMonth,
              expiryYear: parsed.expiryYear || best.expiryYear,
              holderName: parsed.holderName || best.holderName,
            }
          } catch { /* fall through to OCR */ }
        }
        const passes = best.number ? 0 : (deepPass ? variants.length : 1)
        for (let pass = 0; pass < passes && !liveStopRef.current; pass += 1) {
          const index = (attempt + pass) % variants.length
          const canvas = frameCanvas(video, video.videoWidth, video.videoHeight, variants[index], rotations[index])
          const parsed = await recognizeVariant(worker, canvas, psms[index])
          best = {
            number: parsed.number || best.number,
            expiryMonth: parsed.expiryMonth || best.expiryMonth,
            expiryYear: parsed.expiryYear || best.expiryYear,
            holderName: parsed.holderName || best.holderName,
          }
          if (best.number) break
        }
        attempt += passes
        if (liveStopRef.current) break
        if (best.number) {
          setLiveState('found')
          setScanStatus('Card picked up — filling the form…')
          navigator.vibrate?.(80)
          applyParsed(best)
          await new Promise(r => setTimeout(r, 900))
          await stopLiveScan()
          return
        }
        const elapsed = Date.now() - startedAt
        setScanStatus(elapsed > 25000
          ? 'Still reading… fill the whole frame, avoid glare, or tap Capture now. If the number is on the back, flip the card.'
          : elapsed > 12000
            ? 'Still reading… move a little closer and tilt the card to kill reflections.'
            : 'Hold the card inside the frame, flat and well lit…')
        await new Promise(r => setTimeout(r, 250))
      }
    } catch (err) {
      if (!liveStopRef.current) {
        setError(err.name === 'NotAllowedError'
          ? 'Camera permission was blocked. Allow camera access, or use a photo instead below.'
          : (err.message || 'Live scan failed. You can use a photo or enter the card manually.'))
      }
      await stopLiveScan()
    }
  }

  useEffect(() => () => {
    liveStopRef.current = true
    streamRef.current?.getTracks().forEach(track => track.stop())
    workerRef.current?.terminate().catch(() => {})
  }, [])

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
      applyParsed(parsed)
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
          {!liveOpen && (
            <div className="settings-actions" style={{ paddingTop: 0, marginBottom: 12 }}>
              <button className="primary-btn" disabled={scanning} onClick={startLiveScan}>
                <Camera size={15} /> Scan card
              </button>
              <label className="secondary-btn file-btn">
                Use a photo
                <input type="file" accept="image/*" capture="environment" disabled={scanning}
                  onChange={event => { scanCard(event.target.files?.[0]); event.target.value = '' }} />
              </label>
            </div>
          )}
          {liveOpen && (
            <div className={`live-scanner ${liveState === 'found' ? 'found' : ''}`}>
              <video ref={videoRef} autoPlay playsInline muted />
              <div className="live-scanner-frame" aria-hidden="true">
                <span className="live-scanner-line" />
              </div>
              <div className="live-scanner-status">
                {liveState === 'found'
                  ? <><Check size={14} /> Card picked up</>
                  : 'Align card in frame'}
              </div>
              <div className="live-scanner-bar">
                <span className="live-scanner-actions">
                  {torchSupported && (
                    <button className="secondary-btn" aria-pressed={torchOn} onClick={toggleTorch}>
                      <Flashlight size={14} /> {torchOn ? 'Torch off' : 'Torch'}
                    </button>
                  )}
                  <button className="secondary-btn" onClick={() => { captureNowRef.current = true; setScanStatus('Capturing a deeper read…') }}>
                    Capture now
                  </button>
                  <button className="secondary-btn" onClick={stopLiveScan}><X size={14} /> Cancel</button>
                </span>
              </div>
            </div>
          )}
          <p className="settings-note" style={{ marginTop: 0 }}>
            Scanning happens on this device; frames are not uploaded or stored. The frame lights green when the card details are picked up.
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

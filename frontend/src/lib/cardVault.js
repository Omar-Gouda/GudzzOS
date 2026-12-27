// Encrypted card vault (device-local only).
//
// Full card numbers are encrypted with AES-GCM under a key derived from a
// user passphrase (PBKDF2-SHA256, 310k iterations, per-vault salt). Only
// ciphertext is stored, in localStorage under its own key: it is never
// synced to the GudzzOS server, never included in backup exports, and the
// decrypted number exists only in memory while unlocked (auto-lock 2 min).
// CVV/security codes are never collected or stored (PCI DSS prohibits it).
// There is no passphrase recovery: forgetting it makes the vault unreadable.

const STORAGE_KEY = 'gudzzos-card-vault'
const VERIFIER_PLAINTEXT = 'gudzzos-vault-v1'
const ITERATIONS = 310_000
const AUTO_LOCK_MS = 120_000

let unlockedKey = null
let lockTimer = null

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const toBase64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const fromBase64 = value => Uint8Array.from(atob(value), char => char.charCodeAt(0))

function readVault() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null') } catch { return null }
}
function writeVault(vault) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(vault))
}

export function vaultExists() {
  return Boolean(readVault()?.verifier)
}
export function vaultUnlocked() {
  return Boolean(unlockedKey)
}
export function lockVault() {
  unlockedKey = null
  if (lockTimer) clearTimeout(lockTimer)
  lockTimer = null
}
function armAutoLock() {
  if (lockTimer) clearTimeout(lockTimer)
  lockTimer = setTimeout(lockVault, AUTO_LOCK_MS)
}

async function deriveKey(passphrase, salt) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

async function encryptText(key, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(text))
  return { iv: toBase64(iv), data: toBase64(data) }
}

async function decryptText(key, { iv, data }) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv) }, key, fromBase64(data))
  return decoder.decode(plain)
}

// Add-only keypair: the public key (stored plain) lets anyone holding the
// phone ADD a card while locked; the private key is encrypted under the
// passphrase, so reading/deleting still requires unlocking. Pending adds
// are converted to normal vault cards on the next unlock.
async function ensureAddKey(vault, key) {
  if (vault.addPublicKey && vault.addPrivateKey) return vault
  const pair = await crypto.subtle.generateKey(
    { name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['encrypt', 'decrypt'],
  )
  vault.addPublicKey = await crypto.subtle.exportKey('jwk', pair.publicKey)
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  vault.addPrivateKey = await encryptText(key, JSON.stringify(privateJwk))
  writeVault(vault)
  return vault
}

async function convertPendingAdds(vault, key) {
  const pending = (vault.cards || []).filter(card => card.pendingAdd)
  if (!pending.length || !vault.addPrivateKey) return
  const privateJwk = JSON.parse(await decryptText(key, vault.addPrivateKey))
  const privateKey = await crypto.subtle.importKey(
    'jwk', privateJwk, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt'],
  )
  for (const card of pending) {
    const rawKey = await crypto.subtle.decrypt(
      { name: 'RSA-OAEP' }, privateKey, fromBase64(card.wrappedKey),
    )
    const aesKey = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt'])
    const digits = await decryptText(aesKey, card.secret)
    card.secret = await encryptText(key, digits)
    delete card.pendingAdd
    delete card.wrappedKey
  }
  writeVault(vault)
}

export async function setupVault(passphrase) {
  if (vaultExists()) throw new Error('Vault already exists')
  if (!passphrase || passphrase.length < 8) throw new Error('Use a passphrase of at least 8 characters')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await deriveKey(passphrase, salt)
  writeVault({
    version: 1,
    salt: toBase64(salt),
    iterations: ITERATIONS,
    verifier: await encryptText(key, VERIFIER_PLAINTEXT),
    cards: [],
  })
  unlockedKey = key
  await ensureAddKey(readVault(), key)
  armAutoLock()
}

export async function unlockVault(passphrase) {
  const vault = readVault()
  if (!vault) throw new Error('No vault on this device yet')
  const key = await deriveKey(passphrase, fromBase64(vault.salt))
  let check
  try {
    check = await decryptText(key, vault.verifier)
  } catch {
    throw new Error('Wrong passphrase')
  }
  if (check !== VERIFIER_PLAINTEXT) throw new Error('Wrong passphrase')
  unlockedKey = key
  await ensureAddKey(vault, key)
  await convertPendingAdds(readVault(), key)
  armAutoLock()
}

/** Luhn check + length, so typos are caught before encrypting. */
export function validCardNumber(number) {
  const digits = String(number).replace(/[\s-]/g, '')
  if (!/^\d{13,19}$/.test(digits)) return false
  let sum = 0
  for (let i = 0; i < digits.length; i += 1) {
    let digit = Number(digits[digits.length - 1 - i])
    if (i % 2 === 1) {
      digit *= 2
      if (digit > 9) digit -= 9
    }
    sum += digit
  }
  return sum % 10 === 0
}

export function cardNetwork(number) {
  const digits = String(number).replace(/[\s-]/g, '')
  if (/^4/.test(digits)) return 'Visa'
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard'
  if (/^3[47]/.test(digits)) return 'Amex'
  if (/^6/.test(digits)) return 'Discover'
  return 'Card'
}

export async function addVaultCard({ label, holderName, number, expiryMonth, expiryYear }) {
  const existing = readVault()
  if (!unlockedKey && !existing?.addPublicKey) {
    throw new Error('Unlock the vault once so password-free adding can be set up')
  }
  const digits = String(number).replace(/[\s-]/g, '')
  if (!validCardNumber(digits)) throw new Error('That card number does not pass the checksum — check for typos')
  const vault = readVault()
  const card = {
    id: crypto.randomUUID(),
    label: label?.trim() || cardNetwork(digits),
    holderName: holderName?.trim() || '',
    network: cardNetwork(digits),
    lastFour: digits.slice(-4),
    expiryMonth: expiryMonth || '',
    expiryYear: expiryYear || '',
    createdAt: Date.now(),
    secret: null,
    pendingAdd: !unlockedKey,
  }
  if (unlockedKey) {
    card.secret = await encryptText(unlockedKey, digits)
    delete card.pendingAdd
  } else {
    const publicKey = await crypto.subtle.importKey(
      'jwk', vault.addPublicKey, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt'],
    )
    const aesKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt'])
    card.secret = await encryptText(aesKey, digits)
    const rawKey = await crypto.subtle.exportKey('raw', aesKey)
    card.wrappedKey = toBase64(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, publicKey, rawKey))
  }
  vault.cards = [card, ...(vault.cards || [])]
  writeVault(vault)
  armAutoLock()
  return card
}

/** Metadata only — safe to render while locked. */
export function listVaultCards() {
  return (readVault()?.cards || []).map(card => { const meta = { ...card }; delete meta.secret; delete meta.wrappedKey; return meta })
}

export async function revealVaultCard(id) {
  if (!unlockedKey) throw new Error('Unlock the vault first')
  const card = (readVault()?.cards || []).find(row => row.id === id)
  if (!card) throw new Error('Card not found')
  armAutoLock()
  return decryptText(unlockedKey, card.secret)
}

export function removeVaultCard(id) {
  if (!unlockedKey) throw new Error('Unlock the vault first')
  const vault = readVault()
  vault.cards = (vault.cards || []).filter(row => row.id !== id)
  writeVault(vault)
}

export const formatCardNumber = digits => String(digits).replace(/(\d{4})(?=\d)/g, '$1 ')

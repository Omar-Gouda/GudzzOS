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
  if (!unlockedKey) throw new Error('Unlock the vault first')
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
    secret: await encryptText(unlockedKey, digits),
  }
  vault.cards = [card, ...(vault.cards || [])]
  writeVault(vault)
  armAutoLock()
  return card
}

/** Metadata only — safe to render while locked. */
export function listVaultCards() {
  return (readVault()?.cards || []).map(card => { const meta = { ...card }; delete meta.secret; return meta })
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

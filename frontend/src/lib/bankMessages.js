// Bank-message parsing for GudzzOS Finance.
//
// A browser/PWA cannot read the phone SMS inbox. This module is the shared
// receiving end for a trusted on-device bridge (notification listener or SMS
// permission in a native app): it parses one message locally, extracts only
// transaction fields, and deliberately does not retain the raw message.

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩'
const EASTERN_ARABIC_DIGITS = '۰۱۲۳۴۵۶۷۸۹'

export function normalizeBankText(value) {
  return String(value || '')
    .replace(/[٠-٩]/g, digit => String(ARABIC_DIGITS.indexOf(digit)))
    .replace(/[۰-۹]/g, digit => String(EASTERN_ARABIC_DIGITS.indexOf(digit)))
    .replace(/[٬،]/g, ',')
    .replace(/٫/g, '.')
    .replace(/\s+/g, ' ')
    .trim()
}

const amountPattern = String.raw`(?:EGP|LE|L\.E\.|ج\.?م\.?|جنيه(?:اً|ا)?|USD|\$|EUR|€|SAR|AED)?\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)\s*(?:EGP|LE|L\.E\.|ج\.?م\.?|جنيه(?:اً|ا)?|USD|EUR|SAR|AED)?`

function parseAmount(value) {
  const amount = Number(String(value || '').replaceAll(',', ''))
  return Number.isFinite(amount) && amount > 0 ? amount : null
}

function detectCurrency(text) {
  if (/\bUSD\b|\$/i.test(text)) return 'USD'
  if (/\bEUR\b|€/i.test(text)) return 'EUR'
  if (/\bSAR\b/i.test(text)) return 'SAR'
  if (/\bAED\b/i.test(text)) return 'AED'
  return 'EGP'
}

function extractLastFour(text) {
  const patterns = [
    /(?:card|account|acct|بطاقة|حساب)[^\d]{0,35}(?:ending(?:\s+in)?|last\s*4|ينتهي(?:\s+ب)?)?[^\d]{0,12}(?:\*+|x+|•+)?\s*(\d{4})\b/i,
    /(?:\*+|x{2,}|•{2,})\s*(\d{4})\b/i,
    /\b(\d{4})\s*(?:card|بطاقة)\b/i,
  ]
  for (const pattern of patterns) {
    const match = text.match(pattern)
    if (match) return match[1]
  }
  return ''
}

function extractBalance(text) {
  const patterns = [
    new RegExp(String.raw`(?:available\s+balance|current\s+balance|balance(?:\s+is)?|الرصيد(?:\s+المتاح|\s+الحالي)?)[^\d]{0,20}${amountPattern}`, 'i'),
    new RegExp(String.raw`${amountPattern}\s*(?:available\s+balance|الرصيد(?:\s+المتاح)?)`, 'i'),
  ]
  for (const pattern of patterns) {
    const match = text.match(pattern)
    const amount = parseAmount(match?.[1])
    if (amount) return amount
  }
  return null
}

function extractTransactionAmount(text, balanceAfter) {
  const labelled = [
    new RegExp(String.raw`(?:amount|debited|credited|purchase|payment|withdrawal|deposit|transfer|خصم|شراء|سحب|إضافة|ايداع|إيداع|تحويل)[^\d]{0,35}${amountPattern}`, 'i'),
    new RegExp(String.raw`${amountPattern}\s*(?:was\s+)?(?:debited|credited|withdrawn|deposited|خصم|تم\s+خصم|تمت\s+إضافة)`, 'i'),
  ]
  for (const pattern of labelled) {
    const amount = parseAmount(text.match(pattern)?.[1])
    if (amount && amount !== balanceAfter) return amount
  }

  const amounts = [...text.matchAll(new RegExp(amountPattern, 'gi'))]
    .map(match => parseAmount(match[1]))
    .filter(Boolean)
    .filter(amount => amount !== balanceAfter)
  // Years and last-four fragments can look like amounts; prefer a value that
  // carries a currency marker or decimal places when several numbers exist.
  return amounts.find(amount => amount < 1900 || amount > 2100) || amounts[0] || null
}

function detectDirection(text) {
  const debit = /\b(?:debited|debit|purchase|purchased|payment|paid|withdrawal|withdrawn|spent|charged)\b|خصم|شراء|سحب|مدفوع|دفع/i
  const credit = /\b(?:credited|credit|deposit|deposited|received|salary|refund|added|incoming)\b|إضافة|اضافة|ايداع|إيداع|استلام|راتب|استرداد|وارد/i
  const hasDebit = debit.test(text)
  const hasCredit = credit.test(text)
  if (hasDebit === hasCredit) return ''
  return hasDebit ? 'debit' : 'credit'
}

function extractMerchant(text) {
  const patterns = [
    /\b(?:at|from|to)\s+([A-Za-z0-9][A-Za-z0-9 .&'/-]{1,48}?)(?=\s+(?:on|at|for|using|with|card|balance|available)\b|[.,;]|$)/i,
    /(?:لدى|من|إلى|الى)\s+([^\d.,;]{2,48}?)(?=\s+(?:بتاريخ|في|على|بطاقة|الرصيد)|[.,;]|$)/i,
  ]
  for (const pattern of patterns) {
    const merchant = text.match(pattern)?.[1]?.trim()
    if (merchant && !/^(your|the|card|account)$/i.test(merchant)) return merchant
  }
  return ''
}

function parseOccurredAt(text, receivedAt) {
  const iso = text.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?\b/)
  const local = text.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})(?:\s+(?:at\s+)?(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?\b/i)
  const timeOnly = text.match(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?\b/i)

  let date = null
  if (iso) {
    date = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]),
      Number(iso[4] || 0), Number(iso[5] || 0), Number(iso[6] || 0))
  } else if (local) {
    let hour = Number(local[4] || 0)
    if (/pm/i.test(local[7] || '') && hour < 12) hour += 12
    if (/am/i.test(local[7] || '') && hour === 12) hour = 0
    date = new Date(Number(local[3]), Number(local[2]) - 1, Number(local[1]),
      hour, Number(local[5] || 0), Number(local[6] || 0))
  } else if (receivedAt) {
    date = new Date(receivedAt)
    if (timeOnly) {
      let hour = Number(timeOnly[1])
      if (/pm/i.test(timeOnly[4] || '') && hour < 12) hour += 12
      if (/am/i.test(timeOnly[4] || '') && hour === 12) hour = 0
      date.setHours(hour, Number(timeOnly[2]), Number(timeOnly[3] || 0), 0)
    }
  }
  return date && !Number.isNaN(date.getTime()) ? date : null
}

function fingerprint(parts) {
  let hash = 0x811c9dc5
  const source = parts.join('|')
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return `bank-${(hash >>> 0).toString(16).padStart(8, '0')}`
}

/**
 * Parse one bank SMS/notification. Returns null for OTPs, declined/failed
 * transactions and messages without a clear amount + direction. Ambiguous
 * but plausible transactions are returned with needsReview=true rather than
 * being silently treated as certain.
 */
export function parseBankMessage(message, { sender = '', receivedAt = Date.now() } = {}) {
  const text = normalizeBankText(message)
  if (!text) return null
  if (/\b(?:otp|one[- ]time|verification code|رمز التحقق|كود التحقق)\b/i.test(text)) return null
  if (/\b(?:declined|failed|rejected|unsuccessful)\b|مرفوض|فشلت|لم تتم/i.test(text)) return null

  const direction = detectDirection(text)
  const balanceAfter = extractBalance(text)
  const amount = extractTransactionAmount(text, balanceAfter)
  if (!direction || !amount) return null

  const lastFour = extractLastFour(text)
  const occurred = parseOccurredAt(text, receivedAt)
  const merchant = extractMerchant(text)
  const currency = detectCurrency(text)
  const confidence = Math.min(1,
    0.45
    + (lastFour ? 0.2 : 0)
    + (balanceAfter ? 0.15 : 0)
    + (merchant ? 0.1 : 0)
    + (occurred ? 0.1 : 0))

  return {
    direction,
    amount,
    currency,
    balanceAfter,
    lastFour,
    merchant,
    sender: String(sender || '').trim(),
    occurredAt: occurred?.getTime() || null,
    date: occurred
      ? `${occurred.getFullYear()}-${String(occurred.getMonth() + 1).padStart(2, '0')}-${String(occurred.getDate()).padStart(2, '0')}`
      : '',
    confidence,
    needsReview: confidence < 0.75 || !lastFour,
    fingerprint: fingerprint([
      String(sender || '').toLowerCase(), direction, amount, currency, lastFour,
      occurred ? Math.floor(occurred.getTime() / 60000) : '', merchant.toLowerCase(),
    ]),
  }
}

export function bankTransactionToFinanceRecord(transaction, { cardLabel = '' } = {}) {
  const isExpense = transaction.direction === 'debit'
  const place = transaction.merchant || transaction.sender || 'Bank transaction'
  return {
    kind: isExpense ? 'expenses' : 'income',
    title: place,
    amount: transaction.amount,
    date: transaction.date,
    category: isExpense ? 'Bank import' : 'Bank credit',
    status: isExpense ? '' : 'received',
    recurrence: '',
    description: [
      cardLabel ? `Card ${cardLabel}` : transaction.lastFour ? `Card ending ${transaction.lastFour}` : '',
      transaction.balanceAfter ? `Balance after: ${transaction.balanceAfter} ${transaction.currency}` : '',
    ].filter(Boolean).join(' · '),
    details: {
      source: 'bank-message',
      fingerprint: transaction.fingerprint,
      lastFour: transaction.lastFour,
      occurredAt: transaction.occurredAt,
      balanceAfter: transaction.balanceAfter,
      currency: transaction.currency,
      merchant: transaction.merchant,
      sender: transaction.sender,
      confidence: transaction.confidence,
      needsReview: Boolean(transaction.needsReview),
      ...(cardLabel ? { cardLabel } : {}),
    },
  }
}

export function dedupeBankTransactions(existingData, transactions) {
  const seen = new Set()
  for (const kind of ['income', 'expenses']) {
    for (const row of existingData?.[kind] || []) {
      if (row.details?.fingerprint) seen.add(row.details.fingerprint)
    }
  }
  return (transactions || []).filter(transaction => {
    if (!transaction?.fingerprint || seen.has(transaction.fingerprint)) return false
    seen.add(transaction.fingerprint)
    return true
  })
}

export function matchCardByLastFour(lastFour, cards) {
  if (!lastFour) return null
  const matches = (cards || []).filter(card =>
    String(card.lastFour || card.details?.lastFour || '') === String(lastFour))
  return matches.length === 1 ? matches[0] : null
}

export const BANK_REVIEW_STORAGE_KEY = 'gudzzos-bank-review-queue'
export const BANK_IMPORT_FRAGMENT_PREFIX = '#bank-import='

const cleanString = (value, max = 120) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max)
const validDateKey = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return ''
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? value : ''
}
const dateKeyFromEpoch = epoch => {
  const date = new Date(epoch)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** Whitelist and validate one transaction crossing the native/web boundary. */
export function sanitizeBankTransaction(value) {
  if (!value || typeof value !== 'object') return null
  const direction = value.direction === 'debit' || value.direction === 'credit' ? value.direction : ''
  const amount = Number(value.amount)
  if (!direction || !Number.isFinite(amount) || amount <= 0) return null

  const occurredAtNumber = Number(value.occurredAt)
  const occurredAt = Number.isFinite(occurredAtNumber) && occurredAtNumber > 0
    ? Math.trunc(occurredAtNumber) : null
  const date = validDateKey(value.date) || (occurredAt ? dateKeyFromEpoch(occurredAt) : '')
  if (!date) return null

  const balanceNumber = value.balanceAfter === null || value.balanceAfter === undefined
    ? null : Number(value.balanceAfter)
  const balanceAfter = Number.isFinite(balanceNumber) && balanceNumber >= 0 ? balanceNumber : null
  const lastFour = /^\d{4}$/.test(String(value.lastFour || '')) ? String(value.lastFour) : ''
  const currency = /^[A-Za-z]{3}$/.test(String(value.currency || ''))
    ? String(value.currency).toUpperCase() : 'EGP'
  const merchant = cleanString(value.merchant)
  const sender = cleanString(value.sender, 80)
  const confidenceNumber = Number(value.confidence)
  const confidence = Number.isFinite(confidenceNumber)
    ? Math.max(0, Math.min(1, confidenceNumber)) : 0
  const suppliedFingerprint = cleanString(value.fingerprint, 160)

  return {
    direction,
    amount,
    currency,
    balanceAfter,
    lastFour,
    merchant,
    sender,
    occurredAt,
    date,
    confidence,
    needsReview: Boolean(value.needsReview) || confidence < 0.75 || !lastFour,
    fingerprint: suppliedFingerprint || fingerprint([
      sender.toLowerCase(), direction, amount, currency, lastFour,
      occurredAt ? Math.floor(occurredAt / 60000) : date, merchant.toLowerCase(),
    ]),
  }
}

function base64UrlToText(value) {
  const normalized = String(value || '').replaceAll('-', '+').replaceAll('_', '/')
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  const binary = atob(padded)
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

export function encodeBankImportPayload(transactions) {
  const bytes = new TextEncoder().encode(JSON.stringify({ version: 1, transactions }))
  let binary = ''
  bytes.forEach(byte => { binary += String.fromCharCode(byte) })
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

/** Decode `#bank-import=<base64url JSON>`; returns sanitized transactions. */
export function decodeBankImportFragment(hash) {
  const value = String(hash || '')
  if (!value.startsWith(BANK_IMPORT_FRAGMENT_PREFIX)) return null
  const encoded = value.slice(BANK_IMPORT_FRAGMENT_PREFIX.length)
  if (!encoded || encoded.length > 1_000_000) throw new Error('Bank import payload is empty or too large')
  let payload
  try {
    payload = JSON.parse(base64UrlToText(encoded))
  } catch {
    throw new Error('Bank import payload could not be read')
  }
  if (payload?.version !== 1 || !Array.isArray(payload.transactions)) {
    throw new Error('Unsupported bank import payload')
  }
  if (payload.transactions.length > 1000) throw new Error('Bank import payload has too many transactions')
  return payload.transactions.map(sanitizeBankTransaction).filter(Boolean)
}

export function emptyBankReviewQueue() {
  return { pending: [], dismissed: [], lastImportAt: null, lastImportCount: 0 }
}

export function normalizeBankReviewQueue(value) {
  const queue = value && typeof value === 'object' ? value : {}
  const pending = []
  const seen = new Set()
  for (const item of Array.isArray(queue.pending) ? queue.pending : []) {
    const transaction = sanitizeBankTransaction(item)
    if (!transaction || seen.has(transaction.fingerprint)) continue
    seen.add(transaction.fingerprint)
    pending.push({ ...transaction, needsReview: true })
  }
  const dismissed = [...new Set((Array.isArray(queue.dismissed) ? queue.dismissed : [])
    .map(item => cleanString(item, 160)).filter(Boolean))].slice(-1000)
  const lastImportAt = Number(queue.lastImportAt)
  return {
    pending,
    dismissed,
    lastImportAt: Number.isFinite(lastImportAt) && lastImportAt > 0 ? lastImportAt : null,
    lastImportCount: Math.max(0, Math.trunc(Number(queue.lastImportCount) || 0)),
  }
}

export function readBankReviewQueue(storage = globalThis.localStorage) {
  try {
    return normalizeBankReviewQueue(JSON.parse(storage?.getItem(BANK_REVIEW_STORAGE_KEY) || 'null'))
  } catch {
    return emptyBankReviewQueue()
  }
}

export function writeBankReviewQueue(queue, storage = globalThis.localStorage) {
  const normalized = normalizeBankReviewQueue(queue)
  try { storage?.setItem(BANK_REVIEW_STORAGE_KEY, JSON.stringify(normalized)) } catch { /* local-only fallback */ }
  return normalized
}

/**
 * Split incoming transactions into auto-import, review queue and duplicates.
 * Existing finance records, pending items and dismissed fingerprints all
 * suppress re-import. `force` is only for an explicit review approval.
 */
export function partitionBankTransactions(existingData, transactions, queueValue, { force = false } = {}) {
  const queue = normalizeBankReviewQueue(queueValue)
  const seen = new Set(queue.dismissed)
  for (const transaction of queue.pending) seen.add(transaction.fingerprint)
  for (const kind of ['income', 'expenses']) {
    for (const row of existingData?.[kind] || []) {
      if (row.details?.fingerprint) seen.add(row.details.fingerprint)
    }
  }

  const accepted = []
  const queued = []
  let duplicates = 0
  for (const value of transactions || []) {
    const transaction = sanitizeBankTransaction(value)
    if (!transaction) continue
    if (seen.has(transaction.fingerprint) && !(force && queue.pending.some(
      item => item.fingerprint === transaction.fingerprint))) {
      duplicates += 1
      continue
    }
    seen.add(transaction.fingerprint)
    if (transaction.needsReview && !force) queued.push(transaction)
    else accepted.push({ ...transaction, needsReview: false })
  }

  const acceptedFingerprints = new Set(accepted.map(item => item.fingerprint))
  return {
    accepted,
    queued,
    duplicates,
    queue: {
      ...queue,
      pending: [
        ...queue.pending.filter(item => !acceptedFingerprints.has(item.fingerprint)),
        ...queued.map(item => ({ ...item, needsReview: true })),
      ],
    },
  }
}

export function dismissBankReviewTransaction(queueValue, fingerprintValue) {
  const queue = normalizeBankReviewQueue(queueValue)
  return {
    ...queue,
    pending: queue.pending.filter(item => item.fingerprint !== fingerprintValue),
    dismissed: [...new Set([...queue.dismissed, fingerprintValue])].slice(-1000),
  }
}

/** Newest bank-reported balance for each card last-four/currency pair. */
export function latestBankBalances(data, cards = []) {
  const latest = new Map()
  for (const kind of ['income', 'expenses']) {
    for (const row of data?.[kind] || []) {
      const details = row.details || {}
      const balanceAfter = Number(details.balanceAfter)
      const lastFour = /^\d{4}$/.test(String(details.lastFour || '')) ? String(details.lastFour) : ''
      if (details.source !== 'bank-message' || !lastFour || !Number.isFinite(balanceAfter)) continue
      const currency = /^[A-Za-z]{3}$/.test(String(details.currency || ''))
        ? String(details.currency).toUpperCase() : 'EGP'
      const occurredAt = Number(details.occurredAt)
        || (row.date ? new Date(`${row.date}T00:00:00`).getTime() : 0)
        || Number(row.createdAt || 0)
      const key = `${lastFour}:${currency}`
      const previous = latest.get(key)
      if (!previous || occurredAt >= previous.occurredAt) {
        latest.set(key, { lastFour, currency, balanceAfter, occurredAt })
      }
    }
  }
  return [...latest.values()]
    .map(balance => ({
      ...balance,
      cardLabel: matchCardByLastFour(balance.lastFour, cards)?.label
        || matchCardByLastFour(balance.lastFour, cards)?.title || '',
    }))
    .sort((a, b) => b.occurredAt - a.occurredAt)
}

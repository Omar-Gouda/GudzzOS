// Bank-message parsing and import logic for GudzzOS Finance.
//
// A browser/PWA cannot read the phone SMS inbox. The trusted on-device
// companion parses bank SMS locally and hands GudzzOS only transaction
// fields (localhost auto-sync, or the URL-fragment fallback). Raw SMS text
// is never stored here.
//
// Identity rules (Omar, 2027-01-01): every transaction carries its own
// reference number and date/time, so equal amounts must never collapse
// into one record. A present reference is the strong identity
// (sender|reference); without one, the composite of
// direction|amount|currency|occurredAt|merchant|lastFour is used. Two
// transactions with different references are always distinct, even when
// every other field matches.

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

const CURRENCY_TOKEN = String.raw`(?:EGP|LE|L\.E\.|ج\.?م\.?|جنيه(?:اً|ا)?|USD|\$|EUR|€|SAR|AED)`
const amountPattern = String.raw`${CURRENCY_TOKEN}?\s*([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)\s*(?:(?:EGP|LE|L\.E\.|ج\.?م\.?|جنيه(?:اً|ا)?|USD|EUR|SAR|AED)(?!\s*[0-9]))?`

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
    /(?:card|account|acct|بطاقة|حساب)[^\d]{0,35}(?:ending(?:\s+in)?|last\s*4|ينتهي(?:\s+ب)?|المنتهي(?:\s+ب)?)?[^\d]{0,12}(?:\*+|x+|•+)?\s*(\d{4})\b/i,
    /(?:\*+|x{2,}|•{2,})\s*(\d{4})\b/i,
    /\b(\d{4})\s*(?:card|بطاقة)\b/i,
  ]
  for (const pattern of patterns) {
    const match = text.match(pattern)
    if (match) return match[1]
  }
  return ''
}

/**
 * Reference / transaction id. Auth codes are deliberately NOT used: they
 * identify an authorization, not necessarily the settled transaction, and
 * Omar's dedupe rule keys on the transaction reference.
 */
export function extractBankReference(text) {
  const patterns = [
    /(?:transaction\s*(?:id|no\.?|number|ref(?:erence)?)|trans\.?\s*(?:id|no\.?|ref)|ref(?:erence)?\s*(?:no\.?|number|id)?|reference)\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9-]{3,})/i,
    /(?:رقم\s*(?:العملية|المرجع|المعاملة)|المرجع|مرجع\s*(?:رقم)?)\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9-]{3,})/,
  ]
  for (const pattern of patterns) {
    const match = text.match(pattern)
    if (match) return match[1].replace(/-+$/, '')
  }
  return ''
}

// Amounts that are labelled as something other than the transaction itself.
// Their spans are masked out before the transaction amount is chosen, so a
// balance/limit/fee/tax figure can never be picked as the amount.
const NON_TRANSACTION_LABELS = [
  { key: 'balanceAfter', label: String.raw`(?:available\s+balance|current\s+balance|balance(?:\s+is)?|الرصيد(?:\s+المتاح|\s+الحالي)?)` },
  { key: 'fee', label: String.raw`(?:fee|fees|charge|charges|commission|رسوم|عمولة)` },
  { key: 'tax', label: String.raw`(?:tax|vat|ضريبة(?:\s+القيمة\s+المضافة)?)` },
  { key: 'limit', label: String.raw`(?:credit\s+limit|available\s+limit|limit|الحد\s+الائتماني|حد\s+الائتمان)` },
]

function extractLabelledAmounts(text) {
  const found = {}
  const spans = []
  for (const { key, label } of NON_TRANSACTION_LABELS) {
    const patterns = [
      new RegExp(String.raw`${label}[^\d]{0,20}${amountPattern}`, 'i'),
      new RegExp(String.raw`${amountPattern}\s*(?:${label})`, 'i'),
    ]
    for (const pattern of patterns) {
      const match = text.match(pattern)
      const amount = parseAmount(match?.[1])
      if (amount) {
        if (found[key] === undefined) found[key] = amount
        spans.push([match.index, match.index + match[0].length])
        break
      }
    }
  }
  return { found, spans }
}

function maskSpans(text, spans) {
  const chars = [...text]
  for (const [start, end] of spans) {
    for (let index = start; index < Math.min(end, chars.length); index += 1) chars[index] = ' '
  }
  return chars.join('')
}

const DIRECTION_WORDS = /\b(?:debited|debit|purchase|purchased|payment|paid|withdrawal|withdrawn|spent|charged|credited|credit|deposit|deposited|received|salary|refund|added|incoming|amount)\b|خصم|شراء|سحب|مدفوع|دفع|إضافة|اضافة|ايداع|إيداع|استلام|راتب|استرداد|وارد|مبلغ/gi

/**
 * Choose the transaction amount from the remaining (unmasked) numbers.
 * Candidates score on currency markers and proximity to direction/amount
 * keywords. When two different values score too closely to call, the
 * result is flagged ambiguous so the transaction goes to review instead
 * of being guessed.
 */
function extractTransactionAmount(text, masked) {
  const keywordAt = [...text.matchAll(DIRECTION_WORDS)].map(match => match.index)
  const candidates = []
  for (const match of masked.matchAll(new RegExp(amountPattern, 'gi'))) {
    const amount = parseAmount(match[1])
    if (!amount) continue
    // Bare 4-digit years and card fragments are not amounts.
    const bare = !new RegExp(CURRENCY_TOKEN, 'i').test(match[0])
    if (bare && Number.isInteger(amount) && amount >= 1900 && amount <= 2100) continue
    if (bare && /^\d{4}$/.test(match[1]) && !match[1].includes('.')) continue
    let score = 0
    if (!bare) score += 3
    if (match[1].includes('.')) score += 1
    const nearest = keywordAt.length
      ? Math.min(...keywordAt.map(index => Math.abs(index - match.index)))
      : Infinity
    if (nearest <= 12) score += 5
    else if (nearest <= 40) score += 3
    else if (nearest <= 90) score += 1
    candidates.push({ amount, score, index: match.index })
  }
  if (!candidates.length) return { amount: null, ambiguous: false }
  candidates.sort((a, b) => b.score - a.score || a.index - b.index)
  const [best, second] = candidates
  const ambiguous = Boolean(second && second.amount !== best.amount
    && second.score >= 6 && second.score >= best.score - 2)
  return { amount: best.amount, ambiguous }
}

function detectDirection(text) {
  // "Credit limit" / "credit card" describe the card, not the direction.
  const cleaned = text.replace(/\b(?:credit|debit)\s+(?:limit|card)\b/gi, ' ')
  const debit = /\b(?:debited|debit|purchase|purchased|payment|paid|withdrawal|withdrawn|spent|charged)\b|خصم|شراء|سحب|مدفوع|دفع/i
  const credit = /\b(?:credited|credit|deposit|deposited|received|salary|refund|added|incoming)\b|إضافة|اضافة|ايداع|إيداع|استلام|راتب|استرداد|وارد/i
  const hasDebit = debit.test(cleaned)
  const hasCredit = credit.test(cleaned)
  if (hasDebit === hasCredit) return ''
  return hasDebit ? 'debit' : 'credit'
}

function extractMerchant(text) {
  const patterns = [
    /\b(?:at|from|to)\s+([A-Za-z0-9][A-Za-z0-9 .&'/-]{1,48}?)(?=\s+(?:on|at|for|using|with|card|balance|available|ref|reference)\b|[.,;]|$)/i,
    /(?:لدى|من|إلى|الى)\s+([^\d.,;]{2,48}?)(?=\s+(?:بتاريخ|في|على|بطاقة|الرصيد|رقم)|[.,;]|$)/i,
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

function hashFingerprint(source, prefix) {
  let hash = 0x811c9dc5
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return `${prefix}${(hash >>> 0).toString(16).padStart(8, '0')}`
}

const normText = value => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase()
const moneyKey = value => Number(value || 0).toFixed(2)

/** Strong identity when a reference exists; composite identity otherwise. */
export function bankIdentityKey(transaction) {
  const reference = String(transaction?.reference || '').trim()
  if (reference) return `ref|${normText(transaction.sender)}|${reference.toLowerCase()}`
  return [
    'cmp', transaction?.direction || '', moneyKey(transaction?.amount),
    String(transaction?.currency || 'EGP').toUpperCase(),
    Number(transaction?.occurredAt) || transaction?.date || '',
    normText(transaction?.merchant), String(transaction?.lastFour || ''),
  ].join('|')
}

export function bankTransactionFingerprint(transaction) {
  return hashFingerprint(bankIdentityKey(transaction), 'bank2-')
}

// Pre-upgrade fingerprint formula, kept only so records imported before
// references existed still suppress re-import of the same transaction.
function legacyFingerprint(transaction) {
  return hashFingerprint([
    normText(transaction.sender), transaction.direction, transaction.amount,
    transaction.currency, transaction.lastFour || '',
    transaction.occurredAt ? Math.floor(transaction.occurredAt / 60000) : transaction.date || '',
    normText(transaction.merchant),
  ].join('|'), 'bank-')
}

/**
 * Identity view of anything that can represent a bank transaction: an
 * incoming transaction, a review-queue item, or a stored finance record
 * (legacy records have no reference in details).
 */
function identityOf(value, kindHint = '') {
  const details = value?.details || {}
  const isRecord = Boolean(value?.details)
  const transaction = {
    direction: value?.direction || (kindHint === 'income' ? 'credit' : kindHint === 'expenses' ? 'debit' : ''),
    amount: Number(value?.amount) || 0,
    currency: details.currency || value?.currency || 'EGP',
    occurredAt: Number(details.occurredAt ?? value?.occurredAt) || null,
    date: value?.date || '',
    merchant: details.merchant ?? value?.merchant ?? (isRecord ? value?.title : '') ?? '',
    sender: details.sender ?? value?.sender ?? '',
    lastFour: details.lastFour ?? value?.lastFour ?? '',
    reference: details.reference ?? value?.reference ?? '',
  }
  return {
    ...transaction,
    fingerprint: details.fingerprint || value?.fingerprint || '',
    identityKey: bankIdentityKey(transaction),
    compositeKey: bankIdentityKey({ ...transaction, reference: '' }),
    referenceKey: transaction.reference
      ? `ref|${normText(transaction.sender)}|${String(transaction.reference).trim().toLowerCase()}` : '',
  }
}

/**
 * Same transaction? Different references are always distinct. When at
 * least one side has no reference (legacy records), an exact composite
 * match or a legacy/v2 fingerprint match identifies the duplicate.
 */
export function sameBankTransaction(a, b) {
  const left = a?.identityKey ? a : identityOf(a)
  const right = b?.identityKey ? b : identityOf(b)
  if (left.referenceKey && right.referenceKey) return left.referenceKey === right.referenceKey
  if (left.compositeKey === right.compositeKey) return true
  if (left.fingerprint && right.fingerprint && left.fingerprint === right.fingerprint) return true
  return false
}

function incomingIdentity(transaction) {
  const identity = identityOf(transaction)
  // A companion-supplied fingerprint is preserved for ack, but identity
  // also recognises our own v2/legacy hashes of the same transaction.
  identity.aliasFingerprints = new Set([
    identity.fingerprint,
    bankTransactionFingerprint(transaction),
    legacyFingerprint(transaction),
  ].filter(Boolean))
  return identity
}

function matchesAnyIdentity(identity, identities) {
  return identities.some(other => {
    if (identity.referenceKey && other.referenceKey) {
      return identity.referenceKey === other.referenceKey
    }
    if (identity.compositeKey === other.compositeKey) return true
    const otherFingerprints = other.aliasFingerprints || new Set([other.fingerprint].filter(Boolean))
    return [...identity.aliasFingerprints].some(fp => otherFingerprints.has(fp))
  })
}

/**
 * Parse one bank SMS/notification. Returns null for OTPs, declined/failed
 * transactions and messages without a clear amount + direction. Ambiguous
 * amounts return needsReview=true. A confident transaction whose card
 * last-four cannot be located is NOT review: it imports as Unidentified
 * for Omar to assign a card in GudzzOS.
 */
export function parseBankMessage(message, { sender = '', receivedAt = Date.now() } = {}) {
  const text = normalizeBankText(message)
  if (!text) return null
  if (/\b(?:otp|one[- ]time|verification code|رمز التحقق|كود التحقق)\b/i.test(text)) return null
  if (/\b(?:declined|failed|rejected|unsuccessful)\b|مرفوض|فشلت|لم تتم/i.test(text)) return null

  const direction = detectDirection(text)
  const { found, spans } = extractLabelledAmounts(text)
  const reference = extractBankReference(text)
  // Mask labelled non-transaction amounts and the reference digits so
  // neither can be mistaken for the transaction amount.
  const refSpan = reference ? text.indexOf(reference) : -1
  const masked = maskSpans(text, [
    ...spans,
    ...(refSpan >= 0 ? [[refSpan, refSpan + reference.length]] : []),
  ])
  const { amount, ambiguous } = extractTransactionAmount(text, masked)
  if (!direction || !amount) return null

  const balanceAfter = found.balanceAfter ?? null
  const fee = found.fee ?? null
  const lastFour = extractLastFour(text)
  const occurred = parseOccurredAt(text, receivedAt)
  const merchant = extractMerchant(text)
  const currency = detectCurrency(text)
  const confidence = ambiguous ? 0.55 : Math.min(0.98,
    0.78
    + (lastFour ? 0.07 : 0)
    + (balanceAfter ? 0.05 : 0)
    + (merchant ? 0.05 : 0)
    + (reference ? 0.05 : 0))

  const transaction = {
    direction,
    amount,
    currency,
    balanceAfter,
    fee,
    lastFour,
    merchant,
    sender: String(sender || '').trim(),
    reference,
    occurredAt: occurred?.getTime() || null,
    date: occurred
      ? `${occurred.getFullYear()}-${String(occurred.getMonth() + 1).padStart(2, '0')}-${String(occurred.getDate()).padStart(2, '0')}`
      : '',
    confidence,
    needsReview: ambiguous,
    unidentified: !lastFour,
  }
  transaction.fingerprint = bankTransactionFingerprint(transaction)
  return transaction
}

export function bankTransactionToFinanceRecord(transaction, { cardLabel = '' } = {}) {
  const isExpense = transaction.direction === 'debit'
  const place = transaction.merchant || transaction.sender || 'Bank transaction'
  const unidentified = !transaction.lastFour
  return {
    kind: isExpense ? 'expenses' : 'income',
    title: place,
    amount: transaction.amount,
    date: transaction.date,
    category: isExpense ? 'Bank import' : 'Bank credit',
    status: isExpense ? '' : 'received',
    recurrence: '',
    description: [
      cardLabel ? `Card ${cardLabel}`
        : transaction.lastFour ? `Card ending ${transaction.lastFour}` : 'Unidentified card',
      transaction.reference ? `Ref ${transaction.reference}` : '',
      transaction.balanceAfter ? `Balance after: ${transaction.balanceAfter} ${transaction.currency}` : '',
    ].filter(Boolean).join(' · '),
    details: {
      source: 'bank-message',
      fingerprint: transaction.fingerprint,
      reference: transaction.reference || '',
      lastFour: transaction.lastFour || '',
      unidentified,
      occurredAt: transaction.occurredAt,
      balanceAfter: transaction.balanceAfter,
      fee: transaction.fee ?? null,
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
  const identities = []
  for (const kind of ['income', 'expenses']) {
    for (const row of existingData?.[kind] || []) identities.push(identityOf(row, kind))
  }
  return (transactions || []).filter(value => {
    const transaction = sanitizeBankTransaction(value)
    if (!transaction) return false
    const identity = incomingIdentity(transaction)
    if (matchesAnyIdentity(identity, identities)) return false
    identities.push(identity)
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
export const BANK_CARD_MAPPINGS_KEY = 'gudzzos-bank-card-mappings'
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
  const feeNumber = value.fee === null || value.fee === undefined ? null : Number(value.fee)
  const fee = Number.isFinite(feeNumber) && feeNumber >= 0 ? feeNumber : null
  const lastFour = /^\d{4}$/.test(String(value.lastFour || '')) ? String(value.lastFour) : ''
  const currency = /^[A-Za-z]{3}$/.test(String(value.currency || ''))
    ? String(value.currency).toUpperCase() : 'EGP'
  const merchant = cleanString(value.merchant)
  const sender = cleanString(value.sender, 80)
  const reference = cleanString(value.reference, 80).replace(/\s/g, '')
  const confidenceNumber = Number(value.confidence)
  const confidence = Number.isFinite(confidenceNumber)
    ? Math.max(0, Math.min(1, confidenceNumber)) : 0
  const suppliedFingerprint = cleanString(value.fingerprint, 160)

  const transaction = {
    direction,
    amount,
    currency,
    balanceAfter,
    fee,
    lastFour,
    merchant,
    sender,
    reference,
    occurredAt,
    date,
    confidence,
    // Missing last-four alone never forces review: confident transactions
    // import as Unidentified. A companion needsReview flag with a known
    // card (or low confidence) still goes to review.
    needsReview: confidence < 0.75 || (Boolean(value.needsReview) && Boolean(lastFour)),
    unidentified: !lastFour,
  }
  // Preserve a companion-supplied fingerprint: auto-sync acks by it.
  transaction.fingerprint = suppliedFingerprint || bankTransactionFingerprint(transaction)
  return transaction
}

function base64UrlToText(value) {
  const normalized = String(value || '').replaceAll('-', '+').replaceAll('_', '/')
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  const binary = atob(padded)
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

export function encodeBankImportPayload(transactions) {
  const bytes = new TextEncoder().encode(JSON.stringify({ version: 2, transactions }))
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
  if (![1, 2].includes(payload?.version) || !Array.isArray(payload.transactions)) {
    throw new Error('Unsupported bank import payload')
  }
  if (payload.transactions.length > 1000) throw new Error('Bank import payload has too many transactions')
  return payload.transactions.map(sanitizeBankTransaction).filter(Boolean)
}

export function emptyBankReviewQueue() {
  return { pending: [], dismissed: [], dismissedKeys: [], lastImportAt: null, lastImportCount: 0 }
}

export function normalizeBankReviewQueue(value) {
  const queue = value && typeof value === 'object' ? value : {}
  const pending = []
  const seen = []
  for (const item of Array.isArray(queue.pending) ? queue.pending : []) {
    const transaction = sanitizeBankTransaction(item)
    if (!transaction) continue
    const identity = incomingIdentity(transaction)
    if (matchesAnyIdentity(identity, seen)) continue
    seen.push(identity)
    pending.push({ ...transaction, needsReview: true })
  }
  const dismissed = [...new Set((Array.isArray(queue.dismissed) ? queue.dismissed : [])
    .map(item => cleanString(item, 160)).filter(Boolean))].slice(-1000)
  const dismissedKeys = [...new Set((Array.isArray(queue.dismissedKeys) ? queue.dismissedKeys : [])
    .map(item => cleanString(item, 300)).filter(Boolean))].slice(-1000)
  const lastImportAt = Number(queue.lastImportAt)
  return {
    pending,
    dismissed,
    dismissedKeys,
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

/** Sender+merchant -> card mapping learned from Omar's assignments. */
export function bankCardMappingKey(sender, merchant) {
  return `${normText(sender)}|${normText(merchant)}`
}

export function readBankCardMappings(storage = globalThis.localStorage) {
  try {
    const value = JSON.parse(storage?.getItem(BANK_CARD_MAPPINGS_KEY) || 'null')
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
    const mappings = {}
    for (const [key, entry] of Object.entries(value)) {
      const lastFour = /^\d{4}$/.test(String(entry?.lastFour || '')) ? String(entry.lastFour) : ''
      if (lastFour) mappings[key] = { lastFour, cardLabel: cleanString(entry.cardLabel, 80) }
    }
    return mappings
  } catch {
    return {}
  }
}

export function writeBankCardMapping(sender, merchant, card, storage = globalThis.localStorage) {
  const mappings = readBankCardMappings(storage)
  const lastFour = /^\d{4}$/.test(String(card?.lastFour || '')) ? String(card.lastFour) : ''
  if (!lastFour) return mappings
  mappings[bankCardMappingKey(sender, merchant)] = {
    lastFour, cardLabel: cleanString(card.cardLabel || card.label || card.title, 80),
  }
  try { storage?.setItem(BANK_CARD_MAPPINGS_KEY, JSON.stringify(mappings)) } catch { /* local-only */ }
  return mappings
}

/** Fill a missing last-four from a learned sender+merchant mapping. */
export function applyBankCardMapping(transaction, mappings = {}) {
  if (!transaction || transaction.lastFour) return transaction
  const mapping = mappings[bankCardMappingKey(transaction.sender, transaction.merchant)]
  if (!mapping?.lastFour) return transaction
  return {
    ...transaction,
    lastFour: mapping.lastFour,
    cardLabel: mapping.cardLabel || '',
    unidentified: false,
  }
}

/**
 * Balance-delta verification: when the bank reports the balance after a
 * transaction and we know the previous balance for the same card/currency,
 * the movement must equal the amount (plus any stated fee). A mismatch
 * means a misread amount or a missing intervening transaction, so the
 * transaction goes to review rather than corrupting totals.
 */
export function balanceDeltaMatches(transaction, previousBalance) {
  if (transaction.balanceAfter === null || transaction.balanceAfter === undefined) return true
  if (previousBalance === null || previousBalance === undefined) return true
  const fee = Number(transaction.fee) || 0
  const expected = transaction.direction === 'credit'
    ? previousBalance + transaction.amount - fee
    : previousBalance - transaction.amount - fee
  return Math.abs(expected - transaction.balanceAfter) <= 0.01
}

function balanceTimeline(existingData) {
  const timeline = []
  for (const kind of ['income', 'expenses']) {
    for (const row of existingData?.[kind] || []) {
      const details = row.details || {}
      const balanceAfter = Number(details.balanceAfter)
      const lastFour = /^\d{4}$/.test(String(details.lastFour || '')) ? String(details.lastFour) : ''
      if (details.source !== 'bank-message' || !lastFour || details.unidentified) continue
      if (!Number.isFinite(balanceAfter)) continue
      timeline.push({
        lastFour,
        currency: String(details.currency || 'EGP').toUpperCase(),
        balanceAfter,
        occurredAt: Number(details.occurredAt)
          || (row.date ? new Date(`${row.date}T00:00:00`).getTime() : 0),
      })
    }
  }
  return timeline
}

function previousBalanceFor(timeline, transaction) {
  if (!transaction.lastFour || !transaction.occurredAt) return null
  let best = null
  for (const entry of timeline) {
    if (entry.lastFour !== transaction.lastFour) continue
    if (entry.currency !== transaction.currency) continue
    if (!entry.occurredAt || entry.occurredAt >= transaction.occurredAt) continue
    if (!best || entry.occurredAt > best.occurredAt) best = entry
  }
  return best ? best.balanceAfter : null
}

/**
 * Split incoming transactions into auto-import, review queue and
 * duplicates. Existing finance records (including legacy records without
 * references), pending items and dismissed identities all suppress
 * re-import. `force` is only for an explicit review approval and bypasses
 * review routing and the balance-delta check.
 *
 * Returns ackFingerprints: every processed incoming fingerprint
 * (accepted + queued + duplicates) for the companion auto-sync ack.
 */
export function partitionBankTransactions(existingData, transactions, queueValue, { force = false, cardMappings = {} } = {}) {
  const queue = normalizeBankReviewQueue(queueValue)
  const identities = []
  for (const kind of ['income', 'expenses']) {
    for (const row of existingData?.[kind] || []) identities.push(identityOf(row, kind))
  }
  const pendingIdentities = queue.pending.map(item => incomingIdentity(item))
  const dismissedFingerprints = new Set(queue.dismissed)
  const dismissedKeys = new Set(queue.dismissedKeys)
  const timeline = balanceTimeline(existingData)

  const sanitized = (transactions || [])
    .map(value => sanitizeBankTransaction(value))
    .filter(Boolean)
    .map(transaction => applyBankCardMapping(transaction, cardMappings))
    // Chronological order so balance-delta checks chain correctly across
    // a historical batch regardless of companion ordering.
    .sort((a, b) => (a.occurredAt || 0) - (b.occurredAt || 0))

  const accepted = []
  const queued = []
  const ackFingerprints = []
  let duplicates = 0

  for (const transaction of sanitized) {
    ackFingerprints.push(transaction.fingerprint)
    const identity = incomingIdentity(transaction)
    const isPending = matchesAnyIdentity(identity, pendingIdentities)
    const isDismissed = dismissedFingerprints.has(transaction.fingerprint)
      || dismissedKeys.has(identity.identityKey)
      || dismissedKeys.has(identity.compositeKey)
      || (identity.referenceKey && dismissedKeys.has(identity.referenceKey))
    if (matchesAnyIdentity(identity, identities) || isDismissed || (isPending && !force)) {
      duplicates += 1
      continue
    }
    identities.push(identity)

    let needsReview = transaction.needsReview
    if (!force && !needsReview && transaction.lastFour
      && !balanceDeltaMatches(transaction, previousBalanceFor(timeline, transaction))) {
      needsReview = true
    }

    if (needsReview && !force) {
      queued.push({ ...transaction, needsReview: true })
      pendingIdentities.push(identity)
    } else {
      const record = { ...transaction, needsReview: false, unidentified: !transaction.lastFour }
      accepted.push(record)
      if (record.lastFour && Number.isFinite(record.balanceAfter) && record.occurredAt) {
        timeline.push({
          lastFour: record.lastFour, currency: record.currency,
          balanceAfter: record.balanceAfter, occurredAt: record.occurredAt,
        })
      }
    }
  }

  const acceptedIdentities = accepted.map(item => incomingIdentity(item))
  return {
    accepted,
    queued,
    duplicates,
    ackFingerprints,
    queue: {
      ...queue,
      pending: [
        ...queue.pending.filter(item => !matchesAnyIdentity(incomingIdentity(item), acceptedIdentities)),
        ...queued,
      ],
    },
  }
}

export function dismissBankReviewTransaction(queueValue, transactionOrFingerprint) {
  const queue = normalizeBankReviewQueue(queueValue)
  const transaction = typeof transactionOrFingerprint === 'object' && transactionOrFingerprint
    ? sanitizeBankTransaction(transactionOrFingerprint) : null
  const fingerprintValue = transaction?.fingerprint || String(transactionOrFingerprint || '')
  const identity = transaction ? incomingIdentity(transaction) : null
  const keys = identity
    ? [identity.identityKey, identity.compositeKey, identity.referenceKey].filter(Boolean) : []
  return {
    ...queue,
    pending: queue.pending.filter(item => {
      if (item.fingerprint === fingerprintValue) return false
      return !(identity && matchesAnyIdentity(incomingIdentity(item), [identity]))
    }),
    dismissed: [...new Set([...queue.dismissed, fingerprintValue])].slice(-1000),
    dismissedKeys: [...new Set([...queue.dismissedKeys, ...keys])].slice(-1000),
  }
}

/** Newest bank-reported balance for each identified card last-four/currency. */
export function latestBankBalances(data, cards = []) {
  const latest = new Map()
  for (const kind of ['income', 'expenses']) {
    for (const row of data?.[kind] || []) {
      const details = row.details || {}
      const balanceAfter = Number(details.balanceAfter)
      const lastFour = /^\d{4}$/.test(String(details.lastFour || '')) ? String(details.lastFour) : ''
      // Unidentified transactions never contribute to a card balance
      // until Omar assigns them a card.
      if (details.source !== 'bank-message' || !lastFour || details.unidentified) continue
      if (!Number.isFinite(balanceAfter)) continue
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

/** Imported bank records still waiting for Omar to pick their card. */
export function unidentifiedBankRecords(data) {
  const rows = []
  for (const kind of ['income', 'expenses']) {
    for (const row of data?.[kind] || []) {
      const details = row.details || {}
      if (details.source !== 'bank-message') continue
      if (details.unidentified || !details.lastFour) rows.push({ ...row, kind })
    }
  }
  return rows.sort((a, b) =>
    (Number(b.details?.occurredAt) || 0) - (Number(a.details?.occurredAt) || 0))
}

/**
 * Card choices for assignment: vault cards (label + last-four metadata)
 * plus any last-four already seen in bank balances/records.
 */
export function bankCardOptions(data, cards = []) {
  const options = new Map()
  for (const card of cards || []) {
    const lastFour = /^\d{4}$/.test(String(card.lastFour || '')) ? String(card.lastFour) : ''
    if (!lastFour) continue
    const label = card.label || card.title || `Card ending ${lastFour}`
    options.set(`${lastFour}|${label}`, { lastFour, cardLabel: label, label: `${label} · •••• ${lastFour}` })
  }
  for (const balance of latestBankBalances(data, cards)) {
    const label = balance.cardLabel || `Card ending ${balance.lastFour}`
    const key = `${balance.lastFour}|${label}`
    if (![...options.keys()].some(existing => existing.startsWith(`${balance.lastFour}|`))) {
      options.set(key, { lastFour: balance.lastFour, cardLabel: balance.cardLabel || '', label: `${label} · •••• ${balance.lastFour}` })
    }
  }
  return [...options.values()]
}

/**
 * Assign an Unidentified bank record to a card. Returns the next data
 * object (input untouched) or null when the record/card is invalid.
 */
export function assignBankRecordCard(data, recordId, card) {
  const lastFour = /^\d{4}$/.test(String(card?.lastFour || '')) ? String(card.lastFour) : ''
  if (!lastFour || !recordId) return null
  const cardLabel = cleanString(card.cardLabel || card.label || card.title, 80)
  let found = null
  const next = { ...data }
  for (const kind of ['income', 'expenses']) {
    next[kind] = (data?.[kind] || []).map(row => {
      if (row.id !== recordId || row.details?.source !== 'bank-message') return row
      found = row
      return {
        ...row,
        updatedAt: Date.now(),
        description: [
          cardLabel ? `Card ${cardLabel}` : `Card ending ${lastFour}`,
          row.details.reference ? `Ref ${row.details.reference}` : '',
          row.details.balanceAfter
            ? `Balance after: ${row.details.balanceAfter} ${row.details.currency || 'EGP'}` : '',
        ].filter(Boolean).join(' · '),
        details: {
          ...row.details,
          lastFour,
          cardLabel,
          unidentified: false,
        },
      }
    })
  }
  return found ? { data: next, record: found } : null
}

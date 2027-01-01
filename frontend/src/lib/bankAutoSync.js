// Automatic bank sync client for the GudzzOS Bank Sync companion.
//
// The companion app on Omar's phone serves parsed transactions on
// loopback only: GET http://127.0.0.1:47821/v1/pending and
// POST /v1/ack, both gated by the pairing code in X-Gudzz-Token.
// GudzzOS polls while open and visible; failures are silent apart from
// the Bank sync status line. Raw SMS never crosses this boundary.

export const BANK_COMPANION_ORIGIN = 'http://127.0.0.1:47821'
export const BANK_PAIRING_STORAGE_KEY = 'gudzzos-bank-pairing-code'
export const BANK_AUTO_SYNC_INTERVAL_MS = 20_000

export function readBankPairingCode(storage = globalThis.localStorage) {
  try { return String(storage?.getItem(BANK_PAIRING_STORAGE_KEY) || '').trim() } catch { return '' }
}

export function writeBankPairingCode(code, storage = globalThis.localStorage) {
  const clean = String(code || '').trim()
  try {
    if (clean) storage?.setItem(BANK_PAIRING_STORAGE_KEY, clean)
    else storage?.removeItem(BANK_PAIRING_STORAGE_KEY)
  } catch { /* local-only fallback */ }
  return clean
}

function companionFetch(fetchImpl, path, code, init = {}) {
  return fetchImpl(`${BANK_COMPANION_ORIGIN}${path}`, {
    ...init,
    headers: { 'X-Gudzz-Token': code, ...(init.headers || {}) },
    // Public page -> loopback is a Private Network Access request;
    // declaring the target address space lets Chrome apply the
    // companion's PNA preflight response instead of blocking outright.
    targetAddressSpace: 'loopback',
  })
}

export async function fetchPendingBankTransactions(code, fetchImpl = globalThis.fetch) {
  const response = await companionFetch(fetchImpl, '/v1/pending', code)
  if (!response.ok) throw new Error(`Companion responded ${response.status}`)
  const payload = await response.json()
  if (![1, 2].includes(payload?.version) || !Array.isArray(payload.transactions)) {
    throw new Error('Unsupported companion payload')
  }
  return payload.transactions
}

export async function ackBankTransactions(code, fingerprints, fetchImpl = globalThis.fetch) {
  if (!fingerprints?.length) return
  const response = await companionFetch(fetchImpl, '/v1/ack', code, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fingerprints }),
  })
  if (!response.ok) throw new Error(`Companion ack responded ${response.status}`)
}

/**
 * One auto-sync pass: fetch pending, run them through the normal import
 * pipeline, then ack everything processed (imported + review + already
 * known duplicates/dismissed) so the companion can clear its queue.
 * Throws on companion/network failure; the caller stays silent.
 */
export async function syncBankTransactionsOnce({ code, importTransactions, fetchImpl = globalThis.fetch }) {
  const transactions = await fetchPendingBankTransactions(code, fetchImpl)
  if (!transactions.length) return { fetched: 0, accepted: 0, queued: 0, duplicates: 0 }
  const result = importTransactions(transactions, { silent: true })
  const ackFingerprints = result?.ackFingerprints?.length
    ? result.ackFingerprints
    : transactions.map(item => item?.fingerprint).filter(Boolean)
  await ackBankTransactions(code, ackFingerprints, fetchImpl)
  return {
    fetched: transactions.length,
    accepted: result?.accepted?.length || 0,
    queued: result?.queued?.length || 0,
    duplicates: result?.duplicates || 0,
  }
}

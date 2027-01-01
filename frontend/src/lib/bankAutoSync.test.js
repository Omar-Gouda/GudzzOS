import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BANK_COMPANION_ORIGIN,
  readBankPairingCode,
  syncBankTransactionsOnce,
  writeBankPairingCode,
} from './bankAutoSync.js'

const memoryStorage = () => {
  const values = new Map()
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  }
}

test('pairing code round-trips through storage and clears on unpair', () => {
  const storage = memoryStorage()
  assert.equal(readBankPairingCode(storage), '')
  writeBankPairingCode(' 123456 ', storage)
  assert.equal(readBankPairingCode(storage), '123456')
  writeBankPairingCode('', storage)
  assert.equal(readBankPairingCode(storage), '')
})

test('auto-sync fetches pending with pairing header, imports, then acks processed fingerprints', async () => {
  const calls = []
  const transactions = [
    { fingerprint: 'fp-1', reference: 'REF-1' },
    { fingerprint: 'fp-2', reference: 'REF-2' },
  ]
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    if (url.endsWith('/v1/pending')) {
      return { ok: true, json: async () => ({ version: 2, transactions }) }
    }
    return { ok: true, json: async () => ({}) }
  }
  const result = await syncBankTransactionsOnce({
    code: 'pair-code',
    fetchImpl,
    importTransactions: (incoming, options) => {
      assert.deepEqual(incoming, transactions)
      assert.equal(options.silent, true)
      return {
        accepted: [incoming[0]], queued: [], duplicates: 1,
        ackFingerprints: ['fp-1', 'fp-2'],
      }
    },
  })
  assert.deepEqual(result, { fetched: 2, accepted: 1, queued: 0, duplicates: 1 })
  assert.equal(calls[0].url, `${BANK_COMPANION_ORIGIN}/v1/pending`)
  assert.equal(calls[0].init.headers['X-Gudzz-Token'], 'pair-code')
  assert.equal(calls[1].url, `${BANK_COMPANION_ORIGIN}/v1/ack`)
  assert.equal(calls[1].init.method, 'POST')
  assert.equal(calls[1].init.headers['X-Gudzz-Token'], 'pair-code')
  assert.deepEqual(JSON.parse(calls[1].init.body), { fingerprints: ['fp-1', 'fp-2'] })
})

test('auto-sync with nothing pending does not ack, and companion failure throws for silent handling', async () => {
  let acked = false
  const empty = await syncBankTransactionsOnce({
    code: 'pair-code',
    fetchImpl: async url => {
      if (url.endsWith('/v1/ack')) acked = true
      return { ok: true, json: async () => ({ version: 2, transactions: [] }) }
    },
    importTransactions: () => { throw new Error('must not import') },
  })
  assert.equal(empty.fetched, 0)
  assert.equal(acked, false)

  await assert.rejects(
    syncBankTransactionsOnce({
      code: 'pair-code',
      fetchImpl: async () => { throw new TypeError('Failed to fetch') },
      importTransactions: () => ({}),
    }),
    /Failed to fetch/,
  )
})

import assert from 'node:assert/strict'
import test from 'node:test'
import {
  bankTransactionToFinanceRecord,
  decodeBankImportFragment,
  dedupeBankTransactions,
  dismissBankReviewTransaction,
  encodeBankImportPayload,
  latestBankBalances,
  matchCardByLastFour,
  parseBankMessage,
  partitionBankTransactions,
} from './bankMessages.js'

const receivedAt = new Date(2027, 0, 1, 20, 15).getTime()

test('parses an English debit with merchant, card, time and balance', () => {
  const parsed = parseBankMessage(
    'Purchase of EGP 1,250.50 at Example Store using card ending 1234 on 01/01/2027 at 7:42 PM. Available balance EGP 8,400.25',
    { sender: 'ExampleBank', receivedAt },
  )
  assert.equal(parsed.direction, 'debit')
  assert.equal(parsed.amount, 1250.5)
  assert.equal(parsed.balanceAfter, 8400.25)
  assert.equal(parsed.lastFour, '1234')
  assert.equal(parsed.merchant, 'Example Store')
  assert.equal(parsed.date, '2027-01-01')
  assert.equal(parsed.needsReview, false)
  const record = bankTransactionToFinanceRecord(parsed, { cardLabel: 'Main card' })
  assert.equal(record.kind, 'expenses')
  assert.equal(record.details.lastFour, '1234')
  assert.equal(record.details.source, 'bank-message')
})

test('parses an Arabic credit and Arabic-Indic digits', () => {
  const parsed = parseBankMessage(
    'تمت إضافة ٥٠٠٠ جنيه إلى حسابك المنتهي 9876. الرصيد المتاح ١٢٣٤٥٫٦٧ جنيه',
    { sender: 'Bank', receivedAt },
  )
  assert.equal(parsed.direction, 'credit')
  assert.equal(parsed.amount, 5000)
  assert.equal(parsed.balanceAfter, 12345.67)
  assert.equal(parsed.lastFour, '9876')
  assert.equal(bankTransactionToFinanceRecord(parsed).status, 'received')
})

test('ignores OTP and declined messages', () => {
  assert.equal(parseBankMessage('Your OTP verification code is 123456 for EGP 500 purchase', { receivedAt }), null)
  assert.equal(parseBankMessage('Purchase of EGP 500 with card ending 1234 was declined', { receivedAt }), null)
})

test('deduplicates by fingerprint and matches a unique card', () => {
  const parsed = parseBankMessage(
    'EGP 300 was debited from card ****1234 at Cafe. Available balance EGP 900',
    { sender: 'Bank', receivedAt },
  )
  const existing = { expenses: [{ details: { fingerprint: parsed.fingerprint } }], income: [] }
  assert.deepEqual(dedupeBankTransactions(existing, [parsed, parsed]), [])
  assert.equal(matchCardByLastFour('1234', [{ id: 'a', lastFour: '1234' }]).id, 'a')
  assert.equal(matchCardByLastFour('1234', [
    { id: 'a', lastFour: '1234' }, { id: 'b', lastFour: '1234' },
  ]), null)
})


const bridgeTransaction = (overrides = {}) => ({
  direction: 'debit', amount: 250, currency: 'EGP', balanceAfter: 1750,
  lastFour: '1234', merchant: 'Synthetic Cafe', sender: 'SyntheticBank',
  occurredAt: receivedAt, date: '2027-01-01', confidence: 0.95,
  needsReview: false, fingerprint: 'synthetic-1', ...overrides,
})

test('decodes a versioned base64url bank-import fragment and strips raw fields', () => {
  const encoded = encodeBankImportPayload([
    { ...bridgeTransaction(), rawSms: 'must not survive' },
    { direction: 'debit', amount: -1 },
  ])
  const decoded = decodeBankImportFragment(`#bank-import=${encoded}`)
  assert.equal(decoded.length, 1)
  assert.equal(decoded[0].fingerprint, 'synthetic-1')
  assert.equal('rawSms' in decoded[0], false)
  assert.equal(decodeBankImportFragment('#other'), null)
  assert.throws(() => decodeBankImportFragment('#bank-import=not-json'), /could not be read/)
})

test('partitions confident, review, pending and dismissed transactions', () => {
  const confident = bridgeTransaction()
  const review = bridgeTransaction({
    fingerprint: 'synthetic-review', confidence: 0.5, needsReview: true,
  })
  const first = partitionBankTransactions(
    { income: [], expenses: [] }, [confident, review, confident], null,
  )
  assert.deepEqual(first.accepted.map(item => item.fingerprint), ['synthetic-1'])
  assert.deepEqual(first.queued.map(item => item.fingerprint), ['synthetic-review'])
  assert.equal(first.duplicates, 1)

  const dismissedQueue = dismissBankReviewTransaction(first.queue, 'synthetic-review')
  const second = partitionBankTransactions(
    { income: [], expenses: [{ details: { fingerprint: 'synthetic-1' } }] },
    [confident, review],
    dismissedQueue,
  )
  assert.equal(second.accepted.length, 0)
  assert.equal(second.queued.length, 0)
  assert.equal(second.duplicates, 2)
})

test('explicit approval accepts a pending review transaction once', () => {
  const review = bridgeTransaction({ confidence: 0.5, needsReview: true })
  const queued = partitionBankTransactions({ income: [], expenses: [] }, [review], null)
  const approved = partitionBankTransactions(
    { income: [], expenses: [] }, [review], queued.queue, { force: true },
  )
  assert.equal(approved.accepted.length, 1)
  assert.equal(approved.accepted[0].needsReview, false)
  assert.equal(approved.queue.pending.length, 0)
})

test('latest balance is newest per card and uses a unique vault label', () => {
  const row = (balanceAfter, occurredAt, lastFour = '1234') => ({
    date: '2027-01-01',
    details: {
      source: 'bank-message', balanceAfter, occurredAt, lastFour, currency: 'EGP',
    },
  })
  const balances = latestBankBalances({
    income: [row(2000, receivedAt + 1000)],
    expenses: [row(1750, receivedAt), row(900, receivedAt + 2000, '9876')],
  }, [{ label: 'Main synthetic card', lastFour: '1234' }])
  assert.equal(balances[0].lastFour, '9876')
  assert.equal(balances[1].balanceAfter, 2000)
  assert.equal(balances[1].cardLabel, 'Main synthetic card')
})

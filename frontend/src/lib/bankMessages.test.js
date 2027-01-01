import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assignBankRecordCard,
  bankCardMappingKey,
  bankCardOptions,
  bankTransactionToFinanceRecord,
  decodeBankImportFragment,
  dedupeBankTransactions,
  dismissBankReviewTransaction,
  encodeBankImportPayload,
  latestBankBalances,
  matchCardByLastFour,
  parseBankMessage,
  partitionBankTransactions,
  unidentifiedBankRecords,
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
    amount: 260, balanceAfter: 1490, occurredAt: receivedAt + 60_000,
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

test('picks the transaction amount over fee, tax, limit and balance, with reference', () => {
  const parsed = parseBankMessage(
    'Purchase EGP 250.00 at Synthetic Cafe using card ending 1234 on 01/01/2027 at 7:42 PM. '
    + 'Fee EGP 5.00. VAT EGP 0.70. Credit limit EGP 50,000. Available balance EGP 1,744.30. '
    + 'Ref: TXN-9001. Auth code 445566',
    { sender: 'SyntheticBank', receivedAt },
  )
  assert.equal(parsed.amount, 250)
  assert.equal(parsed.fee, 5)
  assert.equal(parsed.balanceAfter, 1744.3)
  assert.equal(parsed.reference, 'TXN-9001')
  assert.equal(parsed.needsReview, false)
})

test('extracts an Arabic reference number', () => {
  const parsed = parseBankMessage(
    'تم خصم 300 جنيه لدى متجر من بطاقة تنتهي 1234. رقم العملية: ARB778899. الرصيد المتاح 700 جنيه',
    { sender: 'SyntheticBank', receivedAt },
  )
  assert.equal(parsed.direction, 'debit')
  assert.equal(parsed.amount, 300)
  assert.equal(parsed.reference, 'ARB778899')
})

test('ambiguous candidate amounts go to review instead of being guessed', () => {
  const parsed = parseBankMessage(
    'Debit EGP 100 EGP 200 card ending 1234',
    { sender: 'SyntheticBank', receivedAt },
  )
  assert.equal(parsed.needsReview, true)
  assert.ok(parsed.confidence < 0.75)
})

test('equal amounts with different references both import; same reference dedupes', () => {
  const first = bridgeTransaction({ fingerprint: 'fp-a', reference: 'REF-A' })
  const second = bridgeTransaction({ fingerprint: 'fp-b', reference: 'REF-B' })
  const result = partitionBankTransactions({ income: [], expenses: [] }, [first, second, first], null)
  assert.equal(result.accepted.length, 2)
  assert.equal(result.duplicates, 1)
  assert.deepEqual(result.ackFingerprints, ['fp-a', 'fp-b', 'fp-a'])

  const existing = {
    income: [],
    expenses: [{
      amount: 250, date: '2027-01-01', title: 'Synthetic Cafe',
      details: {
        source: 'bank-message', fingerprint: 'fp-a', reference: 'REF-A',
        sender: 'SyntheticBank', merchant: 'Synthetic Cafe', lastFour: '1234',
        occurredAt: receivedAt, currency: 'EGP',
      },
    }],
  }
  const again = partitionBankTransactions(existing, [first, second], null)
  assert.deepEqual(again.accepted.map(item => item.reference), ['REF-B'])
  assert.equal(again.duplicates, 1)
})

test('equal amounts at different times without references are distinct', () => {
  const first = bridgeTransaction({ fingerprint: 'fp-1' })
  const second = bridgeTransaction({
    fingerprint: 'fp-2', occurredAt: receivedAt + 3_600_000, balanceAfter: 1500,
  })
  const result = partitionBankTransactions({ income: [], expenses: [] }, [first, second], null)
  assert.equal(result.accepted.length, 2)
})

test('legacy record without a reference suppresses re-import by composite fields', () => {
  const incoming = bridgeTransaction({ fingerprint: 'fp-new', reference: 'REF-NEW' })
  const existing = {
    income: [],
    expenses: [{
      amount: 250, date: '2027-01-01', title: 'Synthetic Cafe',
      details: {
        source: 'bank-message', fingerprint: 'bank-legacy00',
        sender: 'SyntheticBank', merchant: 'Synthetic Cafe', lastFour: '1234',
        occurredAt: receivedAt, currency: 'EGP', balanceAfter: 1750,
      },
    }],
  }
  const result = partitionBankTransactions(existing, [incoming], null)
  assert.equal(result.accepted.length, 0)
  assert.equal(result.duplicates, 1)
})

test('balance-delta mismatch routes to review; matching delta with fee imports', () => {
  const existing = {
    income: [],
    expenses: [{
      amount: 100, date: '2027-01-01', title: 'Earlier',
      details: {
        source: 'bank-message', fingerprint: 'fp-earlier', reference: 'REF-EARLIER',
        sender: 'SyntheticBank', merchant: 'Earlier', lastFour: '1234',
        occurredAt: receivedAt - 3_600_000, currency: 'EGP', balanceAfter: 2000,
      },
    }],
  }
  const mismatch = bridgeTransaction({
    fingerprint: 'fp-mismatch', reference: 'REF-MISMATCH', amount: 250, balanceAfter: 1600,
  })
  const checked = partitionBankTransactions(existing, [mismatch], null)
  assert.equal(checked.accepted.length, 0)
  assert.equal(checked.queued.length, 1)

  const withFee = bridgeTransaction({
    fingerprint: 'fp-fee', reference: 'REF-FEE', amount: 250, fee: 5, balanceAfter: 1745,
  })
  const ok = partitionBankTransactions(existing, [withFee], null)
  assert.equal(ok.accepted.length, 1)
  assert.equal(ok.queued.length, 0)
})

test('confident transaction without last-four imports as Unidentified and can be assigned', () => {
  const incoming = bridgeTransaction({
    fingerprint: 'fp-unidentified', reference: 'REF-U1', lastFour: '',
    needsReview: true, confidence: 0.95, balanceAfter: 1750,
  })
  const result = partitionBankTransactions({ income: [], expenses: [] }, [incoming], null)
  assert.equal(result.accepted.length, 1)
  assert.equal(result.queued.length, 0)
  assert.equal(result.accepted[0].unidentified, true)

  const record = {
    ...bankTransactionToFinanceRecord(result.accepted[0]),
    id: 'row-u1', createdAt: receivedAt, updatedAt: receivedAt,
  }
  assert.equal(record.details.unidentified, true)
  const data = { income: [], expenses: [record] }
  assert.equal(unidentifiedBankRecords(data).length, 1)
  // Balance stays out of card balances until assigned.
  assert.equal(latestBankBalances(data, []).length, 0)

  const assigned = assignBankRecordCard(data, 'row-u1', { lastFour: '1234', cardLabel: 'Main card' })
  assert.equal(assigned.data.expenses[0].details.lastFour, '1234')
  assert.equal(assigned.data.expenses[0].details.cardLabel, 'Main card')
  assert.equal(assigned.data.expenses[0].details.unidentified, false)
  assert.equal(unidentifiedBankRecords(assigned.data).length, 0)
  assert.equal(latestBankBalances(assigned.data, [])[0].balanceAfter, 1750)
  assert.equal(data.expenses[0].details.unidentified, true)
})

test('learned sender+merchant mapping auto-assigns future unidentified transactions', () => {
  const mappings = {
    [bankCardMappingKey('SyntheticBank', 'Synthetic Cafe')]: { lastFour: '1234', cardLabel: 'Main card' },
  }
  const incoming = bridgeTransaction({
    fingerprint: 'fp-mapped', reference: 'REF-M1', lastFour: '',
  })
  const result = partitionBankTransactions(
    { income: [], expenses: [] }, [incoming], null, { cardMappings: mappings },
  )
  assert.equal(result.accepted[0].lastFour, '1234')
  assert.equal(result.accepted[0].unidentified, false)
  assert.equal(result.accepted[0].cardLabel, 'Main card')
})

test('card options merge vault cards with known balance last-fours', () => {
  const data = {
    income: [],
    expenses: [{
      amount: 10, date: '2027-01-01',
      details: {
        source: 'bank-message', lastFour: '9876', balanceAfter: 500,
        occurredAt: receivedAt, currency: 'EGP',
      },
    }],
  }
  const options = bankCardOptions(data, [{ label: 'Main card', lastFour: '1234' }])
  assert.deepEqual(options.map(option => option.lastFour).sort(), ['1234', '9876'])
})

test('fragment fallback carries reference and unidentified state', () => {
  const encoded = encodeBankImportPayload([
    bridgeTransaction({ fingerprint: 'fp-frag', reference: 'REF-FRAG', lastFour: '' }),
  ])
  const decoded = decodeBankImportFragment(`#bank-import=${encoded}`)
  assert.equal(decoded[0].reference, 'REF-FRAG')
  assert.equal(decoded[0].unidentified, true)
  assert.equal(decoded[0].needsReview, false)
})

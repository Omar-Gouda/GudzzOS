import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyBankEnrichments,
  assignBankRecordCard,
  assignBankRecordsCard,
  bankCardMappingKey,
  bankCardOptions,
  bankTransactionToFinanceRecord,
  decodeBankImportFragment,
  dedupeBankTransactions,
  dismissBankReviewTransaction,
  encodeBankImportPayload,
  groupUnidentifiedBankRecords,
  moveSuspectBankRecordsToReview,
  latestBankBalances,
  matchCardByLastFour,
  parseBankMessage,
  partitionBankTransactions,
  suspectBankRecords,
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
    'Debited EGP 100 EGP 200 card ending 1234',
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

test('rejects non-transaction bank SMS even from an allowlisted sender', () => {
  const rejected = [
    'Your available balance is EGP 12,340.55. Thank you for banking with us.',
    'Reminder: minimum payment due EGP 450 by 05/01/2027. Please pay on time.',
    'Your credit card statement is ready. Total due EGP 3,200. Minimum due EGP 160.',
    'You earned 250 points. Points balance: 4,800 points.',
    'Special offer: get 20% off at partner stores. Cashback up to EGP 100.',
    'Your credit limit increased to EGP 80,000. Enjoy!',
    'تم خصم 20% على مشترياتك في عروض نهاية الأسبوع',
    'الحد الأدنى للسداد 450 جنيه. يرجى السداد قبل 05/01/2027',
    'رصيد النقاط الخاص بك 4800 نقطة',
    'Payment of EGP 99 is due soon',
    'EGP 50 added points to your rewards',
  ]
  for (const message of rejected) {
    assert.equal(parseBankMessage(message, { sender: 'SyntheticBank', receivedAt }), null, message)
  }
})

test('strong direction phrases place spending in expenses and funds in income', () => {
  const cases = [
    ['Payment received EGP 2,000 from Synthetic Employer. Card ending 1234', 'credit', 'income'],
    ['Incoming transfer EGP 750 from Synthetic Person to account ending 9876', 'credit', 'income'],
    ['Transfer to Synthetic Person EGP 750 from card ending 1234', 'debit', 'expenses'],
    ['Payment made EGP 320 to Synthetic Utility using card ending 1234', 'debit', 'expenses'],
    ['ATM withdrawal EGP 1,000 card ending 1234. Balance EGP 4,000', 'debit', 'expenses'],
    ['Salary credited EGP 15,000 to account ending 9876', 'credit', 'income'],
    ['تم تحويل مبلغ 600 جنيه إلى شخص من حسابك المنتهي 1234', 'debit', 'expenses'],
    ['تحويل وارد بمبلغ 600 جنيه إلى حسابك المنتهي 1234', 'credit', 'income'],
  ]
  for (const [message, direction, kind] of cases) {
    const parsed = parseBankMessage(message, { sender: 'SyntheticBank', receivedAt })
    assert.equal(parsed?.direction, direction, message)
    assert.equal(bankTransactionToFinanceRecord(parsed).kind, kind, message)
  }
})

test('extracts last-four from every common masked/labelled format', () => {
  const formats = [
    'Purchase of EGP 100 at Cafe card 5*** **** **** 1234',
    'Purchase of EGP 100 at Cafe card xxxx-xxxx-xxxx-1234',
    'Purchase of EGP 100 at Cafe card 1234****',
    'Purchase of EGP 100 at Cafe using card ending with 1234',
    'Purchase of EGP 100 at Cafe card no. 1234',
    'Purchase of EGP 100 at Cafe A/C 1234',
    'Purchase of EGP 100 at Cafe. Last 4 digits 1234',
    'تم خصم 100 جنيه لدى مقهى من بطاقتك المنتهية بـ 1234',
    'تم خصم 100 جنيه لدى مقهى من حسابك رقم 1234',
    'تم خصم 100 جنيه لدى مقهى من البطاقة التي ينتهي بـ 1234',
  ]
  for (const message of formats) {
    assert.equal(parseBankMessage(message, { sender: 'SyntheticBank', receivedAt })?.lastFour, '1234', message)
  }
})

test('extracts merchant from labels, POS and Arabic forms, rejecting generics', () => {
  const cases = [
    ['Purchase of EGP 100. Merchant: Synthetic Grocery. Card ending 1234', 'Synthetic Grocery'],
    ['Debited EGP 100. Description: Synthetic Pharmacy. Card ending 1234', 'Synthetic Pharmacy'],
    ['POS purchase at Synthetic Bakery EGP 85 card ending 1234', 'Synthetic Bakery'],
    ['تم خصم 100 جنيه لدى متجر النور من بطاقة تنتهي 1234', 'متجر النور'],
    ['تم خصم 100 جنيه عند صيدلية الشفاء من بطاقة تنتهي 1234', 'صيدلية الشفاء'],
    ['Purchase of EGP 100 at 7:42 PM using card ending 1234', ''],
    ['EGP 100 debited from your account ending 1234', ''],
  ]
  for (const [message, merchant] of cases) {
    assert.equal(parseBankMessage(message, { sender: 'SyntheticBank', receivedAt })?.merchant, merchant, message)
  }
})

test('fee/tax/balance traps in both orders and Arabic never become the amount', () => {
  const cases = [
    'Charged to your card EGP 500 at Synthetic Store ending 1234. EGP 15 fee. Balance EGP 9,000',
    'Purchase of EGP 500 at Synthetic Store card ending 1234. Fee: EGP 15. Available: EGP 9,000',
    'تم خصم 500 جنيه لدى متجر من بطاقة تنتهي 1234. رسوم 15 جنيه. الرصيد المتاح 9000 جنيه',
    'تم خصم 500 جنيه لدى متجر من بطاقة تنتهي 1234. 15 جنيه رسوم. 9000 جنيه الرصيد',
    'Purchase of USD 20 at Synthetic Store card ending 1234. Exchange rate 48.50. Balance EGP 9,000',
    'Purchase of EGP 500 at Synthetic Store card ending 1234. You earned 50 points.',
  ]
  const amounts = [500, 500, 500, 500, 20, 500]
  cases.forEach((message, index) => {
    assert.equal(parseBankMessage(message, { sender: 'SyntheticBank', receivedAt })?.amount, amounts[index], message)
  })
})

test('anchorless small amounts go to review, never straight to records', () => {
  const parsed = parseBankMessage('Debited EGP 12.50', { sender: 'SyntheticBank', receivedAt })
  assert.equal(parsed.needsReview, true)
  const incoming = bridgeTransaction({
    fingerprint: 'fp-anchorless', amount: 12.5, lastFour: '', merchant: '',
    reference: '', balanceAfter: null, confidence: 0.97,
  })
  const result = partitionBankTransactions({ income: [], expenses: [] }, [incoming], null)
  assert.equal(result.accepted.length, 0)
  assert.equal(result.queued.length, 1)
})

test('enrichment merge fills merchant/card on an existing Unidentified record', () => {
  const existing = {
    income: [],
    expenses: [{
      id: 'row-1', amount: 250, date: '2027-01-01', title: 'SyntheticBank',
      details: {
        source: 'bank-message', fingerprint: 'fp-old', reference: 'REF-E1',
        sender: 'SyntheticBank', merchant: '', lastFour: '', unidentified: true,
        occurredAt: receivedAt, currency: 'EGP', balanceAfter: null, confidence: 0.9,
      },
    }],
  }
  const resynced = bridgeTransaction({
    fingerprint: 'fp-new', reference: 'REF-E1', merchant: 'Synthetic Cafe',
    lastFour: '1234', balanceAfter: 1750,
  })
  const result = partitionBankTransactions(existing, [resynced], null)
  assert.equal(result.accepted.length, 0)
  assert.equal(result.duplicates, 1)
  assert.equal(result.enrichments.length, 1)
  const next = applyBankEnrichments(existing, result.enrichments)
  assert.equal(next.expenses[0].details.merchant, 'Synthetic Cafe')
  assert.equal(next.expenses[0].details.lastFour, '1234')
  assert.equal(next.expenses[0].details.unidentified, false)
  assert.equal(next.expenses[0].title, 'Synthetic Cafe')
  assert.equal(unidentifiedBankRecords(next).length, 0)
  assert.equal(existing.expenses[0].details.unidentified, true)
})

test('same reference with a corrected amount updates the record amount', () => {
  const existing = {
    income: [],
    expenses: [{
      id: 'row-2', amount: 15, date: '2027-01-01', title: 'Synthetic Store',
      details: {
        source: 'bank-message', fingerprint: 'fp-old2', reference: 'REF-E2',
        sender: 'SyntheticBank', merchant: 'Synthetic Store', lastFour: '1234',
        occurredAt: receivedAt, currency: 'EGP', confidence: 0.9,
      },
    }],
  }
  const corrected = bridgeTransaction({
    fingerprint: 'fp-new2', reference: 'REF-E2', amount: 500, merchant: 'Synthetic Store',
  })
  const result = partitionBankTransactions(existing, [corrected], null)
  assert.equal(result.enrichments[0].patch.amount, 500)
  assert.equal(applyBankEnrichments(existing, result.enrichments).expenses[0].amount, 500)
})

test('cleanup moves suspect imports to review and approval restores them', () => {
  const suspect = {
    id: 'row-suspect', amount: 12.5, date: '2027-01-01', title: 'SyntheticBank',
    details: {
      source: 'bank-message', fingerprint: 'fp-suspect', sender: 'SyntheticBank',
      merchant: '', lastFour: '', reference: '', unidentified: true,
      occurredAt: receivedAt, currency: 'EGP', confidence: 0.95,
    },
  }
  const good = {
    id: 'row-good', amount: 250, date: '2027-01-01', title: 'Synthetic Cafe',
    details: {
      source: 'bank-message', fingerprint: 'fp-good', sender: 'SyntheticBank',
      merchant: 'Synthetic Cafe', lastFour: '1234', reference: 'REF-G1',
      occurredAt: receivedAt, currency: 'EGP', confidence: 0.95,
    },
  }
  const data = { income: [], expenses: [suspect, good] }
  assert.deepEqual(suspectBankRecords(data).map(row => row.id), ['row-suspect'])
  const cleaned = moveSuspectBankRecordsToReview(data, null)
  assert.equal(cleaned.moved, 1)
  assert.deepEqual(cleaned.data.expenses.map(row => row.id), ['row-good'])
  assert.equal(cleaned.queue.pending.length, 1)
  assert.equal(data.expenses.length, 2)
  const approved = partitionBankTransactions(
    cleaned.data, cleaned.queue.pending, cleaned.queue, { force: true },
  )
  assert.equal(approved.accepted.length, 1)
  assert.equal(approved.accepted[0].amount, 12.5)
  assert.equal(approved.queue.pending.length, 0)
})

test('unidentified records group by merchant and bulk-assign in one pass', () => {
  const row = (id, merchant, amount, occurredAt) => ({
    id, amount, date: '2027-01-01', title: merchant,
    details: {
      source: 'bank-message', merchant, sender: 'SyntheticBank', lastFour: '',
      unidentified: true, occurredAt, currency: 'EGP', confidence: 0.9,
    },
  })
  const data = {
    income: [],
    expenses: [
      row('a', 'Synthetic Cafe', 100, receivedAt),
      row('b', 'Synthetic Cafe', 150, receivedAt + 1000),
      row('c', 'Synthetic Market', 200, receivedAt + 2000),
    ],
  }
  const groups = groupUnidentifiedBankRecords(data)
  assert.equal(groups.length, 2)
  assert.equal(groups[0].label, 'Synthetic Cafe')
  assert.equal(groups[0].records.length, 2)
  assert.equal(groups[0].total, -250)
  const assigned = assignBankRecordsCard(
    data, groups[0].records.map(record => record.id),
    { lastFour: '1234', cardLabel: 'Main card' },
  )
  assert.equal(assigned.records.length, 2)
  assert.equal(unidentifiedBankRecords(assigned.data).length, 1)
  assert.equal(data.expenses[0].details.unidentified, true)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { isSafeWalletMetadata } from './wallet-metadata.js'

const valid = { holderName: 'GudzzOS User', lastFour: '1234', expiryMonth: '09', expiryYear: '2030', billingLabel: 'Personal' }

test('wallet allowlist accepts metadata only', () => assert.equal(isSafeWalletMetadata(valid), true))
test('wallet allowlist rejects CVV and full card number properties', () => {
  assert.equal(isSafeWalletMetadata({ ...valid, cvv: '123' }), false)
  assert.equal(isSafeWalletMetadata({ ...valid, cardNumber: '4111111111111111' }), false)
})
test('wallet allowlist requires exactly four digits and a valid expiry month', () => {
  assert.equal(isSafeWalletMetadata({ ...valid, lastFour: '12' }), false)
  assert.equal(isSafeWalletMetadata({ ...valid, expiryMonth: '13' }), false)
})

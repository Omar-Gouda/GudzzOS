import assert from 'node:assert/strict'
import test from 'node:test'
import { cardNetwork, formatCardNumber, validCardNumber } from './cardVault.js'

test('Luhn validation accepts real-format numbers and rejects typos', () => {
  assert.equal(validCardNumber('4242 4242 4242 4242'), true) // Visa test number
  assert.equal(validCardNumber('378282246310005'), true) // Amex test number
  assert.equal(validCardNumber('4242 4242 4242 4241'), false)
  assert.equal(validCardNumber('1234'), false)
  assert.equal(validCardNumber('abcd efgh ijkl mnop'), false)
})

test('network detection and formatting', () => {
  assert.equal(cardNetwork('4242424242424242'), 'Visa')
  assert.equal(cardNetwork('5555555555554444'), 'Mastercard')
  assert.equal(cardNetwork('378282246310005'), 'Amex')
  assert.equal(formatCardNumber('4242424242424242'), '4242 4242 4242 4242')
})

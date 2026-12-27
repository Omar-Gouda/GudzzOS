import test from 'node:test'
import assert from 'node:assert/strict'
import { parseScannedCard } from './cardScan.js'

test('camera scan parser extracts a Luhn-valid number, future expiry and holder', () => {
  const parsed = parseScannedCard('VISA\n4242 4242 4242 4242\nVALID THRU 08/29\nOMAR GOUDA', new Date('2026-12-27T12:00:00'))
  assert.deepEqual(parsed, {
    number: '4242424242424242',
    expiryMonth: '08',
    expiryYear: '2029',
    holderName: 'OMAR GOUDA',
  })
})

test('camera scan parser rejects invalid numbers and expired dates', () => {
  const parsed = parseScannedCard('1234 5678 9012 3456\n01/20', new Date('2026-12-27T12:00:00'))
  assert.equal(parsed.number, '')
  assert.equal(parsed.expiryMonth, '')
})

test('camera scan parser finds the number inside noisy OCR digits', () => {
  const parsed = parseScannedCard('1234 4242 4242 4242 4242 08 29', new Date('2026-12-27T12:00:00'))
  assert.equal(parsed.number, '4242424242424242')
})

test('camera scan parser rejects implausible expiry and holder garbage', () => {
  const parsed = parseScannedCard('IRENE RR\n09/51', new Date('2026-12-27T12:00:00'))
  assert.equal(parsed.holderName, '')
  assert.equal(parsed.expiryMonth, '')
})

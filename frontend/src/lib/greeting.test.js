import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanUsername, greetingForHour, greetingText } from './greeting.js'

test('greeting boundaries follow device time', () => {
  assert.equal(greetingForHour(4), 'Good night')
  assert.equal(greetingForHour(5), 'Good morning')
  assert.equal(greetingForHour(11), 'Good morning')
  assert.equal(greetingForHour(12), 'Good afternoon')
  assert.equal(greetingForHour(16), 'Good afternoon')
  assert.equal(greetingForHour(17), 'Good evening')
  assert.equal(greetingForHour(21), 'Good evening')
  assert.equal(greetingForHour(22), 'Good night')
  assert.equal(greetingForHour(0), 'Good night')
})

test('greeting includes username only when set', () => {
  const evening = new Date(2026, 11, 28, 21, 44)
  assert.equal(greetingText(evening, 'Omar'), 'Good evening, Omar')
  assert.equal(greetingText(evening, '  '), 'Good evening')
  assert.equal(greetingText(evening), 'Good evening')
})

test('username is trimmed, collapsed and capped', () => {
  assert.equal(cleanUsername('  Omar   Gouda '), 'Omar Gouda')
  assert.equal(cleanUsername('x'.repeat(60)).length, 40)
  assert.equal(cleanUsername(null), '')
})

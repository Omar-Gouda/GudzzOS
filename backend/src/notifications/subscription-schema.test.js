import test from 'node:test'
import assert from 'node:assert/strict'
import { pushSubscriptionSchema } from './subscription-schema.js'

test('accepts the exact PushSubscription.toJSON payload with nullable expirationTime', () => {
  const parsed = pushSubscriptionSchema.safeParse({
    endpoint: 'https://push.example.test/subscriptions/device',
    expirationTime: null,
    keys: { p256dh: 'A'.repeat(40), auth: 'B'.repeat(16) },
  })
  assert.equal(parsed.success, true)
})

test('requires HTTPS and rejects unrelated subscription fields', () => {
  const keys = { p256dh: 'A'.repeat(40), auth: 'B'.repeat(16) }
  assert.equal(pushSubscriptionSchema.safeParse({ endpoint: 'http://localhost/push', expirationTime: null, keys }).success, false)
  assert.equal(pushSubscriptionSchema.safeParse({ endpoint: 'https://push.example.test/x', expirationTime: null, keys, extra: true }).success, false)
})

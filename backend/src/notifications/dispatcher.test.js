import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyPushFailure, dispatchDueNotifications } from './dispatcher.js'

test('push failure classification distinguishes retry, exhaustion, and expired subscriptions', () => {
  assert.deepEqual(classifyPushFailure({ statusCode: 503 }, 2), { outcome: 'retry', statusCode: 503 })
  assert.deepEqual(classifyPushFailure({ statusCode: 410 }, 2), { outcome: 'expired', statusCode: 410 })
  assert.deepEqual(classifyPushFailure({ statusCode: 503 }, 8), { outcome: 'exhausted', statusCode: 503 })
})

test('scheduler sends separately per device and keeps a failed device retryable', async () => {
  const queries = []
  const delivered = []
  const logged = []
  const pool = { async query(sql, params = []) {
    queries.push({ sql, params })
    if (sql.includes('SELECT id,user_id,record_id,kind,title FROM notification_jobs')) return { rows: [{ id: 41, user_id: 'u', record_id: 'r', kind: 'tasks', title: 'Deadline' }], rowCount: 1 }
    if (sql.includes('SELECT tasks,events,reminders')) return { rows: [{ tasks: true }], rowCount: 1 }
    if (sql.includes('SELECT id FROM push_subscriptions')) return { rows: [{ id: 5 }, { id: 6 }], rowCount: 2 }
    if (sql.includes('INSERT INTO notification_deliveries')) return { rows: [], rowCount: 2 }
    if (sql.includes('WITH due AS')) return { rows: [{ id: 70 }, { id: 71 }], rowCount: 2 }
    if (sql.includes('JOIN push_subscriptions')) return { rows: [
      { id: 70, job_id: 41, attempts: 1, subscription: { endpoint: 'device-one' }, record_id: 'r', kind: 'tasks', title: 'Deadline' },
      { id: 71, job_id: 41, attempts: 1, subscription: { endpoint: 'device-two' }, record_id: 'r', kind: 'tasks', title: 'Deadline' },
    ], rowCount: 2 }
    return { rows: [], rowCount: 1 }
  } }
  const sent = await dispatchDueNotifications({ pool, sendPush: async (subscription, payload) => { delivered.push({ subscription, payload: JSON.parse(payload) }); if (subscription.endpoint === 'device-two') throw { statusCode: 503 } }, logger: entry => logged.push(entry) })
  assert.equal(sent, 2)
  assert.equal(delivered.length, 2)
  assert.equal(delivered[0].payload.url, '/?page=Tasks&recordId=r')
  assert.ok(queries.some(query => query.sql.includes('SET sent_at=now(),claimed_at=NULL')))
  assert.ok(queries.some(query => query.sql.includes('SET claimed_at=NULL,last_status_code=$2')))
  assert.ok(logged.some(entry => entry.event === 'web_push_retry_scheduled'))
})

test('scheduler removes an expired endpoint without retaining its delivery row', async () => {
  const statements = []
  const pool = { async query(sql) {
    statements.push(sql)
    if (sql.includes('SELECT id,user_id,record_id,kind,title FROM notification_jobs')) return { rows: [], rowCount: 0 }
    if (sql.includes('WITH due AS')) return { rows: [{ id: 81 }], rowCount: 1 }
    if (sql.includes('JOIN push_subscriptions')) return { rows: [{ id: 81, job_id: 41, attempts: 1, subscription: { endpoint: 'expired-device' }, record_id: 'r', kind: 'reminders', title: 'Reminder' }], rowCount: 1 }
    return { rows: [], rowCount: 1 }
  } }
  await dispatchDueNotifications({ pool, sendPush: async () => { throw { statusCode: 410 } } })
  assert.ok(statements.some(sql => sql.startsWith('DELETE FROM push_subscriptions')))
})

test('scheduler stops retrying after the configured attempt limit', async () => {
  const statements = []
  const pool = { async query(sql) {
    statements.push(sql)
    if (sql.includes('SELECT id,user_id,record_id,kind,title FROM notification_jobs')) return { rows: [], rowCount: 0 }
    if (sql.includes('WITH due AS')) return { rows: [{ id: 82 }], rowCount: 1 }
    if (sql.includes('JOIN push_subscriptions')) return { rows: [{ id: 82, job_id: 42, attempts: 8, subscription: { endpoint: 'offline-device' }, record_id: 'r', kind: 'tasks', title: 'Task' }], rowCount: 1 }
    return { rows: [], rowCount: 1 }
  } }
  await dispatchDueNotifications({ pool, sendPush: async () => { throw { statusCode: 503 } } })
  assert.ok(statements.some(sql => sql.includes('SET failed_at=now(),claimed_at=NULL')))
})

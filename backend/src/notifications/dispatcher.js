const MAX_ATTEMPTS = 8
const PAGE_SIZE = 50

/** Keeps transport errors useful without logging endpoints, payloads, titles, or user IDs. */
export function classifyPushFailure(error, attempt) {
  const statusCode = Number(error?.statusCode) || null
  if (statusCode === 404 || statusCode === 410) return { outcome: 'expired', statusCode }
  if (attempt >= MAX_ATTEMPTS) return { outcome: 'exhausted', statusCode }
  return { outcome: 'retry', statusCode }
}

/**
 * Creates one idempotent delivery per device and sends due Web Push notifications.
 * Claims are per subscription, so one device's transient failure cannot suppress another device's retry.
 */
export async function dispatchDueNotifications({ pool, sendPush, logger = () => {} }) {
  const jobs = await pool.query(`SELECT id,user_id,record_id,kind,title FROM notification_jobs
    WHERE sent_at IS NULL AND scheduled_at<=now() ORDER BY scheduled_at LIMIT $1`, [PAGE_SIZE])
  for (const job of jobs.rows) {
    const preference = await pool.query('SELECT tasks,events,reminders FROM notification_preferences WHERE user_id=$1', [job.user_id])
    if (preference.rows[0]?.[job.kind] === false) {
      await pool.query('UPDATE notification_jobs SET sent_at=now(),claimed_at=NULL WHERE id=$1', [job.id])
      continue
    }
    const subscriptions = await pool.query('SELECT id FROM push_subscriptions WHERE user_id=$1', [job.user_id])
    if (!subscriptions.rowCount) continue
    await pool.query(`INSERT INTO notification_deliveries(job_id,subscription_id)
      SELECT $1, unnest($2::bigint[]) ON CONFLICT(job_id,subscription_id) DO NOTHING`, [job.id, subscriptions.rows.map(row => row.id)])
  }

  const claimed = await pool.query(`WITH due AS (
      SELECT id FROM notification_deliveries WHERE sent_at IS NULL AND failed_at IS NULL
        AND (claimed_at IS NULL OR claimed_at<now()-interval '2 minutes')
      ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED
    ) UPDATE notification_deliveries delivery SET claimed_at=now(),attempts=attempts+1
      FROM due WHERE delivery.id=due.id RETURNING delivery.id`, [PAGE_SIZE])
  if (claimed.rowCount) {
    const ids = claimed.rows.map(row => row.id)
    const deliveries = await pool.query(`SELECT delivery.id,delivery.job_id,delivery.attempts,subscription.subscription,
        job.record_id,job.kind,job.title
      FROM notification_deliveries delivery
      JOIN push_subscriptions subscription ON subscription.id=delivery.subscription_id
      JOIN notification_jobs job ON job.id=delivery.job_id
      WHERE delivery.id=ANY($1::bigint[])`, [ids])
    for (const delivery of deliveries.rows) {
      const page = delivery.kind === 'events' ? 'Calendar' : delivery.kind === 'tasks' ? 'Tasks' : 'Reminders'
      const payload = JSON.stringify({
        title: delivery.title,
        body: delivery.kind === 'tasks' ? 'Task deadline reached' : delivery.kind === 'events' ? 'Calendar event is starting' : 'Reminder due',
        url: `/?page=${encodeURIComponent(page)}&recordId=${encodeURIComponent(delivery.record_id)}`,
        tag: `gudzzos-job-${delivery.job_id}`,
      })
      try {
        await sendPush(delivery.subscription, payload)
        await pool.query('UPDATE notification_deliveries SET sent_at=now(),claimed_at=NULL,last_status_code=201 WHERE id=$1', [delivery.id])
        logger({ event: 'web_push_delivered', jobId: delivery.job_id, deliveryId: delivery.id, kind: delivery.kind, attempt: delivery.attempts })
      } catch (error) {
        const failure = classifyPushFailure(error, delivery.attempts)
        if (failure.outcome === 'expired') {
          await pool.query('DELETE FROM push_subscriptions WHERE id=(SELECT subscription_id FROM notification_deliveries WHERE id=$1)', [delivery.id])
          logger({ event: 'web_push_subscription_expired', jobId: delivery.job_id, deliveryId: delivery.id, kind: delivery.kind, statusCode: failure.statusCode })
        } else if (failure.outcome === 'exhausted') {
          await pool.query('UPDATE notification_deliveries SET failed_at=now(),claimed_at=NULL,last_status_code=$2 WHERE id=$1', [delivery.id, failure.statusCode])
          logger({ event: 'web_push_retries_exhausted', jobId: delivery.job_id, deliveryId: delivery.id, kind: delivery.kind, statusCode: failure.statusCode, attempt: delivery.attempts })
        } else {
          await pool.query('UPDATE notification_deliveries SET claimed_at=NULL,last_status_code=$2 WHERE id=$1', [delivery.id, failure.statusCode])
          logger({ event: 'web_push_retry_scheduled', jobId: delivery.job_id, deliveryId: delivery.id, kind: delivery.kind, statusCode: failure.statusCode, attempt: delivery.attempts })
        }
      }
    }
  }
  await pool.query(`UPDATE notification_jobs job SET sent_at=now(),claimed_at=NULL
    WHERE job.sent_at IS NULL AND job.scheduled_at<=now()
      AND EXISTS (SELECT 1 FROM notification_deliveries delivery WHERE delivery.job_id=job.id)
      AND NOT EXISTS (SELECT 1 FROM notification_deliveries delivery WHERE delivery.job_id=job.id AND delivery.sent_at IS NULL AND delivery.failed_at IS NULL)`)
  return claimed.rowCount
}

CREATE TABLE IF NOT EXISTS notification_deliveries (
  id bigserial PRIMARY KEY,
  job_id bigint NOT NULL REFERENCES notification_jobs(id) ON DELETE CASCADE,
  subscription_id bigint NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,
  attempts smallint NOT NULL DEFAULT 0,
  claimed_at timestamptz,
  sent_at timestamptz,
  failed_at timestamptz,
  last_status_code integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(job_id, subscription_id)
);
CREATE INDEX IF NOT EXISTS notification_deliveries_due_idx
  ON notification_deliveries(id) WHERE sent_at IS NULL AND failed_at IS NULL;

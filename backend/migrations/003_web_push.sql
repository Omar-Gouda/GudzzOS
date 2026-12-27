CREATE TABLE IF NOT EXISTS push_subscriptions (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint text NOT NULL,
  subscription jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, endpoint)
);
CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  tasks boolean NOT NULL DEFAULT true,
  events boolean NOT NULL DEFAULT true,
  reminders boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS notification_jobs (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  record_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('tasks','events','reminders')),
  title text NOT NULL,
  scheduled_at timestamptz NOT NULL,
  sent_at timestamptz,
  claimed_at timestamptz,
  attempts smallint NOT NULL DEFAULT 0,
  UNIQUE(user_id, record_id, scheduled_at)
);
CREATE INDEX IF NOT EXISTS notification_jobs_due_idx ON notification_jobs(scheduled_at) WHERE sent_at IS NULL;

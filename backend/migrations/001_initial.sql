CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workspace_records (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('tasks','events','notes','reminders','income','debts','expenses','courses','goals','habits','projects')),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 240),
  description text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT '',
  amount numeric(14,2) CHECK (amount IS NULL OR amount >= 0),
  record_date date,
  recurrence text,
  status text NOT NULL DEFAULT '',
  progress smallint CHECK (progress IS NULL OR progress BETWEEN 0 AND 100),
  priority text,
  is_done boolean NOT NULL DEFAULT false,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  client_updated_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS workspace_records_user_kind_date_idx ON workspace_records(user_id,kind,record_date) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS workspace_records_user_updated_idx ON workspace_records(user_id,updated_at);

CREATE TABLE IF NOT EXISTS applied_sync_operations (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  operation_id uuid NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id, operation_id)
);
CREATE INDEX IF NOT EXISTS applied_sync_operations_age_idx ON applied_sync_operations(applied_at);

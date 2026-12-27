ALTER TABLE workspace_records DROP CONSTRAINT IF EXISTS workspace_records_kind_check;
ALTER TABLE workspace_records ADD CONSTRAINT workspace_records_kind_check
  CHECK (kind IN ('tasks','events','notes','reminders','income','debts','expenses','courses','goals','habits','projects','wallet'));

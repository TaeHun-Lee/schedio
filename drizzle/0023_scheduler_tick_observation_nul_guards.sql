-- Forward-only companion to 0022. SQLite length/substr/GLOB semantics stop at
-- U+0000, so every bounded TEXT field must reject an embedded NUL before the
-- existing canonical, alphabet, equality, and timestamp/order checks run.
CREATE TRIGGER scheduler_tick_observations_reject_nul_insert_v3
BEFORE INSERT ON scheduler_tick_observations
FOR EACH ROW
WHEN
  instr(NEW.id, char(0)) > 0
  OR instr(NEW.scheduled_at, char(0)) > 0
  OR instr(NEW.started_at, char(0)) > 0
  OR instr(NEW.completed_at, char(0)) > 0
  OR instr(NEW.runtime, char(0)) > 0
  OR instr(NEW.driver_id, char(0)) > 0
  OR instr(NEW.outcome, char(0)) > 0
  OR (NEW.error_code IS NOT NULL AND instr(NEW.error_code, char(0)) > 0)
BEGIN
  SELECT RAISE(ABORT, 'scheduler tick observation insert is invalid');
END;

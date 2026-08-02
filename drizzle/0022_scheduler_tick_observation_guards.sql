-- Forward-only fail-closed validation for the server-owned scheduler heartbeat
-- log. 0021 remains byte-for-byte historical; DELETE is intentionally left
-- available to the bounded retention sweep and UPDATE remains rejected by
-- scheduler_tick_observations_no_update.
CREATE TRIGGER scheduler_tick_observations_validate_insert_v2
BEFORE INSERT ON scheduler_tick_observations
FOR EACH ROW
WHEN
  length(NEW.id) NOT BETWEEN 16 AND 115
  OR substr(NEW.id, 1, 15) <> 'scheduler-tick-'
  OR substr(NEW.id, 16) = ''
  OR substr(NEW.id, 16) GLOB '*[^a-z0-9-]*'
  OR NEW.runtime NOT IN ('cloudflare_scheduled', 'self_host_internal')
  OR length(NEW.driver_id) NOT BETWEEN 1 AND 64
  OR substr(NEW.driver_id, 1, 1) NOT GLOB '[a-z0-9]'
  OR NEW.driver_id GLOB '*[^a-z0-9._:-]*'
  OR NEW.outcome NOT IN ('success', 'failure')
  OR typeof(NEW.dispatched) <> 'integer'
  OR typeof(NEW.reconciled) <> 'integer'
  OR typeof(NEW.retried_deliveries) <> 'integer'
  OR typeof(NEW.consumed) <> 'integer'
  OR NEW.dispatched NOT BETWEEN 0 AND 1000000
  OR NEW.reconciled NOT BETWEEN 0 AND 1000000
  OR NEW.retried_deliveries NOT BETWEEN 0 AND 1000000
  OR NEW.consumed NOT BETWEEN 0 AND 1000000
  OR (NEW.outcome = 'success' AND NEW.error_code IS NOT NULL)
  OR (NEW.outcome = 'failure' AND (
    NEW.error_code IS NULL
    OR length(NEW.error_code) NOT BETWEEN 1 AND 64
    OR substr(NEW.error_code, 1, 1) NOT GLOB '[A-Z]'
    OR NEW.error_code GLOB '*[^A-Z0-9_]*'
  ))
  OR length(NEW.scheduled_at) <> 24
  OR length(NEW.started_at) <> 24
  OR length(NEW.completed_at) <> 24
  OR COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', NEW.scheduled_at), '') <> NEW.scheduled_at
  OR COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', NEW.started_at), '') <> NEW.started_at
  OR COALESCE(strftime('%Y-%m-%dT%H:%M:%fZ', NEW.completed_at), '') <> NEW.completed_at
  OR julianday(NEW.started_at) > julianday(NEW.completed_at)
  OR julianday(NEW.completed_at) > julianday(NEW.started_at) + (3600.0 / 86400.0)
  OR ABS(julianday(NEW.started_at) - julianday('now')) > (600.0 / 86400.0)
  OR ABS(julianday(NEW.completed_at) - julianday('now')) > (600.0 / 86400.0)
  OR (NEW.runtime = 'cloudflare_scheduled'
    AND julianday(NEW.scheduled_at) > julianday(NEW.completed_at))
  OR (NEW.runtime = 'self_host_internal' AND (
    julianday(NEW.scheduled_at) < julianday(NEW.started_at) - (120.0 / 86400.0)
    OR julianday(NEW.scheduled_at) > julianday(NEW.started_at) + (30.0 / 86400.0)
  ))
BEGIN
  SELECT RAISE(ABORT, 'scheduler tick observation insert is invalid');
END;

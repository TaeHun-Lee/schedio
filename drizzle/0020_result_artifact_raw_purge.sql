CREATE TRIGGER `result_artifact_raw_output_monotonic`
BEFORE UPDATE OF `raw_output`, `raw_output_ref`, `raw_output_bytes`
ON `result_artifacts`
WHEN NOT (
  (
    NEW.`raw_output` IS OLD.`raw_output`
    AND NEW.`raw_output_ref` IS OLD.`raw_output_ref`
    AND NEW.`raw_output_bytes` IS OLD.`raw_output_bytes`
  )
  OR (
    NEW.`raw_output` IS NULL
    AND NEW.`raw_output_ref` IS NULL
    AND NEW.`raw_output_bytes` = 0
  )
)
BEGIN
  SELECT RAISE(ABORT, 'result artifact raw output is purge-only');
END;

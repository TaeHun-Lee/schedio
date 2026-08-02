CREATE TRIGGER `result_artifact_content_immutable`
BEFORE UPDATE OF
  `id`, `run_id`, `structured_result_json`, `normalization_status`,
  `renderer_version`, `validation_summary_json`, `created_at`
ON `result_artifacts`
WHEN NEW.`id` IS NOT OLD.`id`
  OR NEW.`run_id` IS NOT OLD.`run_id`
  OR NEW.`structured_result_json` IS NOT OLD.`structured_result_json`
  OR NEW.`normalization_status` IS NOT OLD.`normalization_status`
  OR NEW.`renderer_version` IS NOT OLD.`renderer_version`
  OR NEW.`validation_summary_json` IS NOT OLD.`validation_summary_json`
  OR NEW.`created_at` IS NOT OLD.`created_at`
BEGIN
  SELECT RAISE(ABORT, 'result artifact content is immutable');
END;--> statement-breakpoint
CREATE TRIGGER `evidence_snapshot_immutable`
BEFORE UPDATE ON `evidence_snapshots`
BEGIN
  SELECT RAISE(ABORT, 'evidence snapshots are immutable');
END;

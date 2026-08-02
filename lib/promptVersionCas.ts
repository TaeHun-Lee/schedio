export const INSERT_PROMPT_VERSION_IF_CURRENT_SQL = `INSERT INTO prompt_versions (
  id, automation_id, version, instruction, output_instruction,
  change_reason, previous_version_id, created_by, created_by_id, created_at
)
SELECT ?, automation.id, ?, ?, ?, ?, prior.id, ?, ?, ?
FROM automations AS automation
JOIN prompt_versions AS prior
  ON prior.automation_id = automation.id
 AND prior.version = automation.prompt_version
WHERE automation.id = ?
  AND automation.owner_id = ?
  AND automation.workspace_id = ?
  AND automation.revision = ?
  AND automation.prompt_version = ?
  AND prior.id = ?`;

export const ACTIVATE_INSERTED_PROMPT_VERSION_SQL = `UPDATE automations
SET prompt_version = ?, revision = revision + 1, updated_at = ?
WHERE id = ?
  AND owner_id = ?
  AND workspace_id = ?
  AND revision = ?
  AND prompt_version = ?
  AND EXISTS (
    SELECT 1
    FROM prompt_versions AS inserted
    WHERE inserted.id = ?
      AND inserted.automation_id = automations.id
      AND inserted.version = ?
      AND inserted.previous_version_id = ?
  )`;

export const INSERT_PROMPT_CHANGE_AUDIT_IF_ACTIVATED_SQL = `INSERT INTO user_updates (
  id, automation_id, run_id, result_item_id, action, value_json,
  memory_event_id, actor_id, created_at
)
SELECT ?, automation.id, NULL, NULL, ?, ?, NULL, ?, ?
FROM automations AS automation
JOIN prompt_versions AS inserted
  ON inserted.id = ?
 AND inserted.automation_id = automation.id
 AND inserted.version = ?
 AND inserted.previous_version_id = ?
WHERE automation.id = ?
  AND automation.owner_id = ?
  AND automation.workspace_id = ?
  AND automation.prompt_version = ?
  AND automation.revision = ?`;

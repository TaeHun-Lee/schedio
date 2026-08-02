ALTER TABLE `execution_checkpoints` ADD `run_intent_id` text REFERENCES run_intents(id);--> statement-breakpoint
ALTER TABLE `execution_checkpoints` ADD `trigger_id` text REFERENCES automation_triggers(id);--> statement-breakpoint
ALTER TABLE `execution_checkpoints` ADD `trigger_version_id` text REFERENCES schedule_trigger_definition_versions(id);--> statement-breakpoint
ALTER TABLE `execution_checkpoints` ADD `scheduled_for` text;--> statement-breakpoint
ALTER TABLE `execution_checkpoints` ADD `context_variables_json` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `execution_checkpoints` ADD `evidence_requirements_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `execution_checkpoints` ADD `evidence_adapter_refs_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `execution_checkpoints` ADD `model_profile_json` text;--> statement-breakpoint
ALTER TABLE `execution_checkpoints` ADD `result_schema_ref_json` text;--> statement-breakpoint
ALTER TABLE `execution_checkpoints` ADD `quality_policy_ref_json` text;--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `trigger_definition_id` text REFERENCES automation_triggers(id);--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `trigger_version_id` text REFERENCES schedule_trigger_definition_versions(id);--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `context_variables_json` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `model_profile_json` text;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `trigger_version_id` text REFERENCES schedule_trigger_definition_versions(id);--> statement-breakpoint
ALTER TABLE `run_intents` ADD `context_variables_json` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `prompt_version_id` text REFERENCES prompt_versions(id);--> statement-breakpoint
ALTER TABLE `run_intents` ADD `prompt_compiler_version` text;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `memory_snapshot_id` text REFERENCES memory_snapshots(id);--> statement-breakpoint
ALTER TABLE `run_intents` ADD `memory_schema_version_id` text REFERENCES memory_schema_versions(id);--> statement-breakpoint
ALTER TABLE `run_intents` ADD `memory_schema_version` integer;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `domain_definition_version_id` text REFERENCES domain_definition_versions(id);--> statement-breakpoint
ALTER TABLE `run_intents` ADD `domain_definition_version` integer;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `pack_ref_json` text;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `evidence_requirements_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `evidence_adapter_refs_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `model_profile_json` text;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `result_schema_ref_json` text;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `result_validator_version` text;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `quality_policy_ref_json` text;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `execution_input_json` text;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `evidence_items_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `evidence_coverage_json` text;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `compiled_prompt` text;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `input_hash` text;--> statement-breakpoint
CREATE TRIGGER `run_intents_schedule_pins_required`
BEFORE INSERT ON `run_intents`
WHEN NEW.`trigger_type` = 'schedule' AND (
	NEW.`trigger_definition_id` IS NULL OR NEW.`trigger_version_id` IS NULL
	OR NEW.`scheduled_for` IS NULL OR NEW.`prompt_version_id` IS NULL
	OR NEW.`prompt_compiler_version` IS NULL OR NEW.`memory_snapshot_id` IS NULL
	OR NEW.`memory_schema_version_id` IS NULL OR NEW.`memory_schema_version` IS NULL
	OR NEW.`domain_definition_version_id` IS NULL OR NEW.`domain_definition_version` IS NULL
	OR NEW.`pack_ref_json` IS NULL OR NEW.`model_profile_json` IS NULL
	OR NEW.`result_schema_ref_json` IS NULL OR NEW.`result_validator_version` IS NULL
	OR NEW.`quality_policy_ref_json` IS NULL OR NEW.`execution_input_json` IS NULL
	OR NEW.`evidence_coverage_json` IS NULL OR NEW.`compiled_prompt` IS NULL
	OR NEW.`input_hash` IS NULL
)
BEGIN
	SELECT RAISE(ABORT, 'schedule run intent pinned inputs are required');
END;--> statement-breakpoint
CREATE TRIGGER `run_intents_schedule_lineage_valid`
BEFORE INSERT ON `run_intents`
WHEN NEW.`trigger_type` = 'schedule' AND NOT EXISTS (
	SELECT 1
	FROM `automation_triggers` AS trigger
	JOIN `schedule_trigger_definition_versions` AS version
		ON version.`id` = NEW.`trigger_version_id`
		AND version.`trigger_id` = trigger.`id`
	JOIN `prompt_versions` AS prompt
		ON prompt.`id` = NEW.`prompt_version_id`
		AND prompt.`automation_id` = NEW.`automation_id`
	JOIN `memory_snapshots` AS snapshot
		ON snapshot.`id` = NEW.`memory_snapshot_id`
		AND snapshot.`automation_id` = NEW.`automation_id`
	JOIN `memory_schema_versions` AS schema_version
		ON schema_version.`id` = NEW.`memory_schema_version_id`
		AND schema_version.`automation_id` = NEW.`automation_id`
		AND schema_version.`version` = NEW.`memory_schema_version`
		AND schema_version.`version` = snapshot.`schema_version`
	JOIN `domain_definition_versions` AS domain_version
		ON domain_version.`id` = NEW.`domain_definition_version_id`
		AND domain_version.`automation_id` = NEW.`automation_id`
		AND domain_version.`version` = NEW.`domain_definition_version`
		AND domain_version.`version` = snapshot.`domain_definition_version`
		AND domain_version.`memory_schema_version` = schema_version.`version`
	WHERE trigger.`id` = NEW.`trigger_definition_id`
		AND trigger.`automation_id` = NEW.`automation_id`
		AND trigger.`trigger_type` = 'schedule'
)
BEGIN
	SELECT RAISE(ABORT, 'schedule run intent pinned lineage is invalid');
END;--> statement-breakpoint
CREATE TRIGGER `run_intents_schedule_idempotency_valid`
BEFORE INSERT ON `run_intents`
WHEN NEW.`trigger_type` = 'schedule' AND NEW.`idempotency_key` <>
	'schedule:' || NEW.`trigger_version_id` || ':' || NEW.`scheduled_for`
BEGIN
	SELECT RAISE(ABORT, 'schedule run intent idempotency key is invalid');
END;--> statement-breakpoint
CREATE TRIGGER `run_intents_pinned_inputs_immutable`
BEFORE UPDATE ON `run_intents`
WHEN NEW.`id` IS NOT OLD.`id`
	OR NEW.`automation_id` IS NOT OLD.`automation_id`
	OR NEW.`trigger_definition_id` IS NOT OLD.`trigger_definition_id`
	OR NEW.`trigger_version_id` IS NOT OLD.`trigger_version_id`
	OR NEW.`trigger_type` IS NOT OLD.`trigger_type`
	OR NEW.`scheduled_for` IS NOT OLD.`scheduled_for`
	OR NEW.`idempotency_key` IS NOT OLD.`idempotency_key`
	OR NEW.`missed_run_policy` IS NOT OLD.`missed_run_policy`
	OR NEW.`payload_json` IS NOT OLD.`payload_json`
	OR NEW.`context_variables_json` IS NOT OLD.`context_variables_json`
	OR NEW.`prompt_version_id` IS NOT OLD.`prompt_version_id`
	OR NEW.`prompt_compiler_version` IS NOT OLD.`prompt_compiler_version`
	OR NEW.`memory_snapshot_id` IS NOT OLD.`memory_snapshot_id`
	OR NEW.`memory_schema_version_id` IS NOT OLD.`memory_schema_version_id`
	OR NEW.`memory_schema_version` IS NOT OLD.`memory_schema_version`
	OR NEW.`domain_definition_version_id` IS NOT OLD.`domain_definition_version_id`
	OR NEW.`domain_definition_version` IS NOT OLD.`domain_definition_version`
	OR NEW.`pack_ref_json` IS NOT OLD.`pack_ref_json`
	OR NEW.`evidence_requirements_json` IS NOT OLD.`evidence_requirements_json`
	OR NEW.`evidence_adapter_refs_json` IS NOT OLD.`evidence_adapter_refs_json`
	OR NEW.`model_profile_json` IS NOT OLD.`model_profile_json`
	OR NEW.`result_schema_ref_json` IS NOT OLD.`result_schema_ref_json`
	OR NEW.`result_validator_version` IS NOT OLD.`result_validator_version`
	OR NEW.`quality_policy_ref_json` IS NOT OLD.`quality_policy_ref_json`
	OR NEW.`execution_input_json` IS NOT OLD.`execution_input_json`
	OR NEW.`evidence_items_json` IS NOT OLD.`evidence_items_json`
	OR NEW.`evidence_coverage_json` IS NOT OLD.`evidence_coverage_json`
	OR NEW.`compiled_prompt` IS NOT OLD.`compiled_prompt`
	OR NEW.`input_hash` IS NOT OLD.`input_hash`
	OR NEW.`created_at` IS NOT OLD.`created_at`
BEGIN
	SELECT RAISE(ABORT, 'run intent pinned inputs are immutable');
END;--> statement-breakpoint
CREATE TRIGGER `scheduled_execution_run_requires_intent_lineage`
BEFORE INSERT ON `execution_runs`
WHEN NEW.`trigger` = 'scheduled' AND NOT EXISTS (
	SELECT 1 FROM `run_intents` AS intent
	WHERE intent.`id` = NEW.`run_intent_id`
		AND intent.`automation_id` = NEW.`automation_id`
		AND intent.`trigger_type` = 'schedule'
		AND intent.`trigger_definition_id` = NEW.`trigger_definition_id`
		AND intent.`trigger_version_id` = NEW.`trigger_version_id`
		AND intent.`scheduled_for` = NEW.`scheduled_for`
		AND intent.`idempotency_key` = NEW.`idempotency_key`
		AND intent.`prompt_version_id` = NEW.`prompt_version_id`
		AND intent.`memory_snapshot_id` = NEW.`memory_snapshot_id`
		AND intent.`memory_schema_version` = NEW.`memory_schema_version`
		AND intent.`domain_definition_version` = NEW.`domain_definition_version`
		AND intent.`context_variables_json` = NEW.`context_variables_json`
		AND intent.`model_profile_json` = NEW.`model_profile_json`
		AND intent.`execution_input_json` = NEW.`input_json`
		AND intent.`compiled_prompt` = NEW.`compiled_prompt`
		AND intent.`input_hash` = NEW.`input_hash`
)
BEGIN
	SELECT RAISE(ABORT, 'scheduled execution run intent lineage is invalid');
END;--> statement-breakpoint
CREATE TRIGGER `scheduled_checkpoint_requires_intent_lineage`
BEFORE INSERT ON `execution_checkpoints`
WHEN NEW.`trigger_version_id` IS NOT NULL AND NOT EXISTS (
	SELECT 1
	FROM `run_intents` AS intent
	JOIN `execution_runs` AS run ON run.`id` = NEW.`run_id`
	WHERE intent.`id` = NEW.`run_intent_id`
		AND intent.`automation_id` = NEW.`automation_id`
		AND intent.`trigger_definition_id` = NEW.`trigger_id`
		AND intent.`trigger_version_id` = NEW.`trigger_version_id`
		AND intent.`scheduled_for` = NEW.`scheduled_for`
		AND intent.`context_variables_json` = NEW.`context_variables_json`
		AND intent.`prompt_version_id` = NEW.`prompt_version_id`
		AND intent.`prompt_compiler_version` = NEW.`prompt_compiler_version`
		AND intent.`memory_snapshot_id` = NEW.`memory_snapshot_id`
		AND intent.`memory_schema_version` = NEW.`memory_schema_version`
		AND intent.`domain_definition_version` = NEW.`domain_definition_version`
		AND intent.`pack_ref_json` = NEW.`pack_ref_json`
		AND intent.`evidence_requirements_json` = NEW.`evidence_requirements_json`
		AND intent.`evidence_adapter_refs_json` = NEW.`evidence_adapter_refs_json`
		AND intent.`result_validator_version` = NEW.`result_validator_version`
		AND intent.`model_profile_json` = NEW.`model_profile_json`
		AND intent.`result_schema_ref_json` = NEW.`result_schema_ref_json`
		AND intent.`quality_policy_ref_json` = NEW.`quality_policy_ref_json`
		AND run.`run_intent_id` = intent.`id`
)
BEGIN
	SELECT RAISE(ABORT, 'scheduled checkpoint intent lineage is invalid');
END;--> statement-breakpoint
CREATE TRIGGER `execution_checkpoints_no_update`
BEFORE UPDATE ON `execution_checkpoints`
BEGIN
	SELECT RAISE(ABORT, 'execution checkpoints are immutable');
END;--> statement-breakpoint
CREATE TRIGGER `execution_runs_pinned_inputs_immutable`
BEFORE UPDATE ON `execution_runs`
WHEN NEW.`id` IS NOT OLD.`id`
	OR NEW.`automation_id` IS NOT OLD.`automation_id`
	OR NEW.`trigger` IS NOT OLD.`trigger`
	OR NEW.`prompt_version` IS NOT OLD.`prompt_version`
	OR NEW.`prompt_version_id` IS NOT OLD.`prompt_version_id`
	OR NEW.`memory_version` IS NOT OLD.`memory_version`
	OR NEW.`memory_snapshot_id` IS NOT OLD.`memory_snapshot_id`
	OR NEW.`memory_schema_version` IS NOT OLD.`memory_schema_version`
	OR NEW.`domain_definition_version` IS NOT OLD.`domain_definition_version`
	OR NEW.`evidence_snapshot_id` IS NOT OLD.`evidence_snapshot_id`
	OR NEW.`checkpoint_id` IS NOT OLD.`checkpoint_id`
	OR NEW.`run_intent_id` IS NOT OLD.`run_intent_id`
	OR NEW.`trigger_definition_id` IS NOT OLD.`trigger_definition_id`
	OR NEW.`trigger_version_id` IS NOT OLD.`trigger_version_id`
	OR NEW.`context_variables_json` IS NOT OLD.`context_variables_json`
	OR NEW.`model_profile_json` IS NOT OLD.`model_profile_json`
	OR NEW.`pack_id` IS NOT OLD.`pack_id`
	OR NEW.`pack_version` IS NOT OLD.`pack_version`
	OR NEW.`pack_contract_version` IS NOT OLD.`pack_contract_version`
	OR NEW.`pack_implementation_digest` IS NOT OLD.`pack_implementation_digest`
	OR NEW.`parent_run_id` IS NOT OLD.`parent_run_id`
	OR NEW.`idempotency_key` IS NOT OLD.`idempotency_key`
	OR NEW.`input_json` IS NOT OLD.`input_json`
	OR NEW.`input_hash` IS NOT OLD.`input_hash`
	OR NEW.`compiled_prompt` IS NOT OLD.`compiled_prompt`
	OR NEW.`scheduled_for` IS NOT OLD.`scheduled_for`
	OR NEW.`created_at` IS NOT OLD.`created_at`
BEGIN
	SELECT RAISE(ABORT, 'execution run pinned inputs are immutable');
END;

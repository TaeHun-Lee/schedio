DROP TRIGGER `run_intents_schedule_lineage_valid`;--> statement-breakpoint
CREATE TRIGGER `run_intents_schedule_lineage_valid`
BEFORE INSERT ON `run_intents`
WHEN NEW.`trigger_type` = 'schedule' AND (
	NEW.`trigger_definition_id` IS NULL
	OR NEW.`trigger_version_id` IS NULL
	OR NEW.`scheduled_for` IS NULL
	OR NEW.`prompt_version_id` IS NULL
	OR NEW.`prompt_compiler_version` IS NULL
	OR NEW.`memory_snapshot_id` IS NULL
	OR NEW.`memory_schema_version_id` IS NULL
	OR NEW.`memory_schema_version` IS NULL
	OR NEW.`domain_definition_version_id` IS NULL
	OR NEW.`domain_definition_version` IS NULL
	OR NEW.`pack_ref_json` IS NULL
	OR json_type(NEW.`pack_ref_json`) <> 'object'
	OR json_type(NEW.`context_variables_json`) <> 'object'
	OR json_type(NEW.`evidence_requirements_json`) <> 'array'
	OR json_type(NEW.`evidence_adapter_refs_json`) <> 'array'
	OR NEW.`model_profile_json` IS NULL
	OR json_type(NEW.`model_profile_json`) <> 'object'
	OR NEW.`result_schema_ref_json` IS NULL
	OR json_type(NEW.`result_schema_ref_json`) <> 'object'
	OR NEW.`result_validator_version` IS NULL
	OR NEW.`quality_policy_ref_json` IS NULL
	OR json_type(NEW.`quality_policy_ref_json`) <> 'object'
	OR NEW.`execution_input_json` IS NULL
	OR json_type(NEW.`execution_input_json`) <> 'object'
	OR json_type(NEW.`evidence_items_json`) <> 'array'
	OR NEW.`evidence_coverage_json` IS NULL
	OR json_type(NEW.`evidence_coverage_json`) <> 'object'
	OR NEW.`compiled_prompt` IS NULL
	OR NEW.`input_hash` IS NULL
	OR NOT EXISTS (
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
			AND trigger.`active_version_id` = NEW.`trigger_version_id`
	)
)
BEGIN
	SELECT RAISE(ABORT, 'schedule run intent active pinned lineage is invalid');
END;--> statement-breakpoint
DROP TRIGGER `scheduled_execution_run_requires_intent_lineage`;--> statement-breakpoint
CREATE TRIGGER `scheduled_execution_run_requires_intent_lineage`
BEFORE INSERT ON `execution_runs`
WHEN NEW.`trigger` = 'scheduled' AND (
	NEW.`run_intent_id` IS NULL
	OR NEW.`trigger_definition_id` IS NULL
	OR NEW.`trigger_version_id` IS NULL
	OR NEW.`scheduled_for` IS NULL
	OR NEW.`evidence_snapshot_id` IS NULL
	OR NEW.`checkpoint_id` IS NULL
	OR NEW.`provider` IS NULL
	OR NEW.`model` IS NULL
	OR NEW.`model_profile_json` IS NULL
	OR json_type(NEW.`model_profile_json`) <> 'object'
	OR json_type(NEW.`context_variables_json`) <> 'object'
	OR json_type(NEW.`input_json`) <> 'object'
	OR NOT EXISTS (
		SELECT 1
		FROM `run_intents` AS intent
		JOIN `prompt_versions` AS prompt
			ON prompt.`id` = intent.`prompt_version_id`
			AND prompt.`automation_id` = intent.`automation_id`
		JOIN `memory_snapshots` AS snapshot
			ON snapshot.`id` = intent.`memory_snapshot_id`
			AND snapshot.`automation_id` = intent.`automation_id`
		WHERE intent.`id` = NEW.`run_intent_id`
			AND intent.`automation_id` = NEW.`automation_id`
			AND intent.`trigger_type` = 'schedule'
			AND intent.`trigger_definition_id` = NEW.`trigger_definition_id`
			AND intent.`trigger_version_id` = NEW.`trigger_version_id`
			AND intent.`scheduled_for` = NEW.`scheduled_for`
			AND intent.`idempotency_key` = NEW.`idempotency_key`
			AND intent.`prompt_version_id` = NEW.`prompt_version_id`
			AND prompt.`version` = NEW.`prompt_version`
			AND intent.`memory_snapshot_id` = NEW.`memory_snapshot_id`
			AND snapshot.`version` = NEW.`memory_version`
			AND intent.`memory_schema_version` = NEW.`memory_schema_version`
			AND intent.`domain_definition_version` = NEW.`domain_definition_version`
			AND json_extract(intent.`pack_ref_json`, '$.id') = NEW.`pack_id`
			AND json_extract(intent.`pack_ref_json`, '$.version') = NEW.`pack_version`
			AND json_extract(intent.`pack_ref_json`, '$.contractVersion') = NEW.`pack_contract_version`
			AND json_extract(intent.`pack_ref_json`, '$.implementationDigest') = NEW.`pack_implementation_digest`
			AND intent.`context_variables_json` = NEW.`context_variables_json`
			AND json_extract(intent.`model_profile_json`, '$.provider') = NEW.`provider`
			AND json_extract(intent.`model_profile_json`, '$.model') = NEW.`model`
			AND intent.`model_profile_json` = NEW.`model_profile_json`
			AND intent.`execution_input_json` = NEW.`input_json`
			AND intent.`compiled_prompt` = NEW.`compiled_prompt`
			AND intent.`input_hash` = NEW.`input_hash`
	)
)
BEGIN
	SELECT RAISE(ABORT, 'scheduled execution run intent lineage is invalid');
END;--> statement-breakpoint
DROP TRIGGER `execution_runs_pinned_inputs_immutable`;--> statement-breakpoint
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
	OR NEW.`provider` IS NOT OLD.`provider`
	OR NEW.`model` IS NOT OLD.`model`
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
END;--> statement-breakpoint
DROP TRIGGER `scheduled_checkpoint_requires_intent_lineage`;--> statement-breakpoint
CREATE TRIGGER `scheduled_checkpoint_requires_intent_lineage`
BEFORE INSERT ON `execution_checkpoints`
WHEN EXISTS (
	SELECT 1 FROM `execution_runs` AS scheduled_run
	WHERE scheduled_run.`id` = NEW.`run_id` AND scheduled_run.`trigger` = 'scheduled'
) AND (
	NEW.`run_intent_id` IS NULL
	OR NEW.`trigger_id` IS NULL
	OR NEW.`trigger_version_id` IS NULL
	OR NEW.`scheduled_for` IS NULL
	OR json_type(NEW.`context_variables_json`) <> 'object'
	OR NEW.`prompt_version_id` IS NULL
	OR NEW.`prompt_compiler_version` IS NULL
	OR NEW.`memory_snapshot_id` IS NULL
	OR NEW.`memory_schema_version` IS NULL
	OR NEW.`domain_definition_version` IS NULL
	OR NEW.`pack_ref_json` IS NULL
	OR json_type(NEW.`pack_ref_json`) <> 'object'
	OR json_type(NEW.`evidence_requirements_json`) <> 'array'
	OR json_type(NEW.`evidence_adapter_refs_json`) <> 'array'
	OR NEW.`evidence_snapshot_id` IS NULL
	OR NEW.`result_validator_version` IS NULL
	OR NEW.`model` IS NULL
	OR NEW.`model_profile_json` IS NULL
	OR json_type(NEW.`model_profile_json`) <> 'object'
	OR NEW.`result_schema_ref_json` IS NULL
	OR json_type(NEW.`result_schema_ref_json`) <> 'object'
	OR NEW.`quality_policy_ref_json` IS NULL
	OR json_type(NEW.`quality_policy_ref_json`) <> 'object'
	OR NOT EXISTS (
		SELECT 1
		FROM `run_intents` AS intent
		JOIN `execution_runs` AS run
			ON run.`id` = NEW.`run_id`
			AND run.`trigger` = 'scheduled'
		JOIN `evidence_snapshots` AS evidence
			ON evidence.`id` = NEW.`evidence_snapshot_id`
			AND evidence.`run_id` = run.`id`
			AND evidence.`automation_id` = NEW.`automation_id`
		WHERE intent.`id` = NEW.`run_intent_id`
			AND intent.`automation_id` = NEW.`automation_id`
			AND intent.`trigger_type` = 'schedule'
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
			AND json_extract(intent.`model_profile_json`, '$.model') = NEW.`model`
			AND intent.`result_schema_ref_json` = NEW.`result_schema_ref_json`
			AND intent.`quality_policy_ref_json` = NEW.`quality_policy_ref_json`
			AND run.`automation_id` = NEW.`automation_id`
			AND run.`run_intent_id` = intent.`id`
			AND run.`trigger_definition_id` = NEW.`trigger_id`
			AND run.`trigger_version_id` = NEW.`trigger_version_id`
			AND run.`scheduled_for` = NEW.`scheduled_for`
			AND run.`context_variables_json` = NEW.`context_variables_json`
			AND run.`prompt_version_id` = NEW.`prompt_version_id`
			AND run.`memory_snapshot_id` = NEW.`memory_snapshot_id`
			AND run.`memory_schema_version` = NEW.`memory_schema_version`
			AND run.`domain_definition_version` = NEW.`domain_definition_version`
			AND run.`evidence_snapshot_id` = NEW.`evidence_snapshot_id`
			AND run.`checkpoint_id` = NEW.`id`
			AND run.`model` = NEW.`model`
			AND run.`model_profile_json` = NEW.`model_profile_json`
			AND evidence.`domain_definition_version` = NEW.`domain_definition_version`
			AND evidence.`pack_ref_json` = NEW.`pack_ref_json`
			AND evidence.`items_json` = intent.`evidence_items_json`
			AND evidence.`coverage_json` = intent.`evidence_coverage_json`
			AND evidence.`captured_at` = json_extract(intent.`execution_input_json`, '$.capturedAt')
	)
)
BEGIN
	SELECT RAISE(ABORT, 'scheduled checkpoint intent lineage is invalid');
END;

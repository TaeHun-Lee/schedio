ALTER TABLE `domain_definition_versions` ADD `evidence_quality_policy_json` text DEFAULT '{"contractVersion":"1.0","policyVersion":"safe-default-v1","actions":{"missingRequired":"data_insufficient","failedRequired":"data_insufficient","staleRequired":"data_insufficient","unknownFreshness":"data_insufficient","adapterRefMismatch":"fail"}}' NOT NULL;--> statement-breakpoint
ALTER TABLE `evidence_snapshots` ADD `evidence_quality_decision_json` text;--> statement-breakpoint
ALTER TABLE `execution_checkpoints` ADD `evidence_quality_decision_json` text;--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `quality_policy_ref_json` text;--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `evidence_quality_decision_json` text;--> statement-breakpoint
ALTER TABLE `run_intents` ADD `evidence_quality_decision_json` text;
--> statement-breakpoint
CREATE TRIGGER `domain_definition_quality_policy_immutable`
BEFORE UPDATE OF `evidence_quality_policy_json` ON `domain_definition_versions`
WHEN NEW.`evidence_quality_policy_json` IS NOT OLD.`evidence_quality_policy_json`
BEGIN
	SELECT RAISE(ABORT, 'domain definition quality policy is immutable');
END;
--> statement-breakpoint
CREATE TRIGGER `run_intents_quality_lineage_valid`
BEFORE INSERT ON `run_intents`
WHEN NEW.`quality_policy_ref_json` IS NULL
	OR json_type(NEW.`quality_policy_ref_json`) <> 'object'
	OR NEW.`evidence_quality_decision_json` IS NULL
	OR json_type(NEW.`evidence_quality_decision_json`) <> 'object'
	OR json_extract(NEW.`evidence_quality_decision_json`, '$.outcome') NOT IN ('pass', 'fail', 'data_insufficient')
	OR json_extract(NEW.`evidence_quality_decision_json`, '$.policyRef') <> json(NEW.`quality_policy_ref_json`)
	OR NOT EXISTS (
		SELECT 1 FROM `domain_definition_versions` AS domain_version
		WHERE domain_version.`id` = NEW.`domain_definition_version_id`
			AND domain_version.`automation_id` = NEW.`automation_id`
			AND domain_version.`version` = NEW.`domain_definition_version`
			AND json_extract(NEW.`quality_policy_ref_json`, '$.domainDefinitionVersionId') = domain_version.`id`
			AND json_extract(NEW.`quality_policy_ref_json`, '$.domainDefinitionVersion') = domain_version.`version`
			AND json_extract(NEW.`quality_policy_ref_json`, '$.contractVersion') = json_extract(domain_version.`evidence_quality_policy_json`, '$.contractVersion')
			AND json_extract(NEW.`quality_policy_ref_json`, '$.policyVersion') = json_extract(domain_version.`evidence_quality_policy_json`, '$.policyVersion')
	)
BEGIN
	SELECT RAISE(ABORT, 'run intent evidence quality lineage is invalid');
END;
--> statement-breakpoint
CREATE TRIGGER `run_intents_quality_inputs_immutable`
BEFORE UPDATE OF `quality_policy_ref_json`, `evidence_quality_decision_json` ON `run_intents`
WHEN NEW.`quality_policy_ref_json` IS NOT OLD.`quality_policy_ref_json`
	OR NEW.`evidence_quality_decision_json` IS NOT OLD.`evidence_quality_decision_json`
BEGIN
	SELECT RAISE(ABORT, 'run intent evidence quality inputs are immutable');
END;
--> statement-breakpoint
DROP TRIGGER `scheduled_execution_run_requires_intent_lineage`;
--> statement-breakpoint
CREATE TRIGGER `scheduled_execution_run_requires_intent_lineage`
BEFORE INSERT ON `execution_runs`
WHEN NEW.`trigger` = 'scheduled' AND (
	NEW.`run_intent_id` IS NULL
	OR NEW.`trigger_definition_id` IS NULL
	OR NEW.`trigger_version_id` IS NULL
	OR NEW.`scheduled_for` IS NULL
	OR NEW.`evidence_snapshot_id` IS NULL
	OR NEW.`checkpoint_id` IS NULL
	OR NEW.`model_profile_json` IS NULL
	OR json_type(NEW.`model_profile_json`) <> 'object'
	OR NEW.`quality_policy_ref_json` IS NULL
	OR NEW.`evidence_quality_decision_json` IS NULL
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
			AND intent.`model_profile_json` = NEW.`model_profile_json`
			AND intent.`quality_policy_ref_json` = NEW.`quality_policy_ref_json`
			AND intent.`evidence_quality_decision_json` = NEW.`evidence_quality_decision_json`
			AND intent.`execution_input_json` = NEW.`input_json`
			AND intent.`compiled_prompt` = NEW.`compiled_prompt`
			AND intent.`input_hash` = NEW.`input_hash`
	)
)
BEGIN
	SELECT RAISE(ABORT, 'scheduled execution run intent lineage is invalid');
END;
--> statement-breakpoint
DROP TRIGGER `execution_runs_pinned_inputs_immutable`;
--> statement-breakpoint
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
	OR NEW.`quality_policy_ref_json` IS NOT OLD.`quality_policy_ref_json`
	OR NEW.`evidence_quality_decision_json` IS NOT OLD.`evidence_quality_decision_json`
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
	OR (NEW.`provider` IS NOT OLD.`provider` AND NOT (
		OLD.`provider` IS NULL
		AND NEW.`provider` = json_extract(OLD.`model_profile_json`, '$.provider')
	))
	OR (NEW.`model` IS NOT OLD.`model` AND NOT (
		OLD.`model` IS NULL
		AND NEW.`model` = json_extract(OLD.`model_profile_json`, '$.model')
	))
BEGIN
	SELECT RAISE(ABORT, 'execution run pinned inputs are immutable');
END;
--> statement-breakpoint
CREATE TRIGGER `evidence_snapshots_quality_lineage_valid`
BEFORE INSERT ON `evidence_snapshots`
WHEN NEW.`evidence_quality_decision_json` IS NULL
	OR NOT EXISTS (
		SELECT 1 FROM `execution_runs` AS run
		WHERE run.`id` = NEW.`run_id`
			AND run.`automation_id` = NEW.`automation_id`
			AND run.`domain_definition_version` = NEW.`domain_definition_version`
			AND run.`evidence_quality_decision_json` = NEW.`evidence_quality_decision_json`
	)
BEGIN
	SELECT RAISE(ABORT, 'evidence snapshot quality lineage is invalid');
END;
--> statement-breakpoint
CREATE TRIGGER `evidence_snapshots_quality_immutable`
BEFORE UPDATE OF `evidence_quality_decision_json` ON `evidence_snapshots`
WHEN NEW.`evidence_quality_decision_json` IS NOT OLD.`evidence_quality_decision_json`
BEGIN
	SELECT RAISE(ABORT, 'evidence snapshot quality decision is immutable');
END;
--> statement-breakpoint
DROP TRIGGER `scheduled_checkpoint_requires_intent_lineage`;
--> statement-breakpoint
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
	OR NEW.`quality_policy_ref_json` IS NULL
	OR NEW.`evidence_quality_decision_json` IS NULL
	OR NOT EXISTS (
		SELECT 1
		FROM `run_intents` AS intent
		JOIN `execution_runs` AS run ON run.`id` = NEW.`run_id` AND run.`trigger` = 'scheduled'
		JOIN `evidence_snapshots` AS evidence ON evidence.`id` = NEW.`evidence_snapshot_id`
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
			AND json_extract(intent.`model_profile_json`, '$.model') = NEW.`model`
			AND intent.`result_schema_ref_json` = NEW.`result_schema_ref_json`
			AND intent.`quality_policy_ref_json` = NEW.`quality_policy_ref_json`
			AND intent.`evidence_quality_decision_json` = NEW.`evidence_quality_decision_json`
			AND run.`automation_id` = NEW.`automation_id`
			AND run.`run_intent_id` = intent.`id`
			AND run.`model_profile_json` = NEW.`model_profile_json`
			AND run.`quality_policy_ref_json` = NEW.`quality_policy_ref_json`
			AND run.`evidence_quality_decision_json` = NEW.`evidence_quality_decision_json`
			AND evidence.`run_id` = run.`id`
			AND evidence.`evidence_quality_decision_json` = NEW.`evidence_quality_decision_json`
	)
)
BEGIN
	SELECT RAISE(ABORT, 'scheduled checkpoint intent lineage is invalid');
END;
--> statement-breakpoint
CREATE TRIGGER `execution_checkpoints_quality_lineage_valid`
BEFORE INSERT ON `execution_checkpoints`
WHEN NEW.`quality_policy_ref_json` IS NULL
	OR NEW.`evidence_quality_decision_json` IS NULL
	OR NOT EXISTS (
		SELECT 1 FROM `execution_runs` AS run
		JOIN `evidence_snapshots` AS evidence ON evidence.`id` = NEW.`evidence_snapshot_id`
		WHERE run.`id` = NEW.`run_id`
			AND run.`automation_id` = NEW.`automation_id`
			AND run.`quality_policy_ref_json` = NEW.`quality_policy_ref_json`
			AND run.`evidence_quality_decision_json` = NEW.`evidence_quality_decision_json`
			AND evidence.`run_id` = run.`id`
			AND evidence.`evidence_quality_decision_json` = NEW.`evidence_quality_decision_json`
	)
BEGIN
	SELECT RAISE(ABORT, 'execution checkpoint quality lineage is invalid');
END;

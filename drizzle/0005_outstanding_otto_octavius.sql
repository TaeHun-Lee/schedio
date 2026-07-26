CREATE TABLE `automation_triggers` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`trigger_type` text NOT NULL,
	`name` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`missed_run_policy` text DEFAULT 'run_once' NOT NULL,
	`config_json` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `automation_triggers_automation_enabled_idx` ON `automation_triggers` (`automation_id`,`enabled`);--> statement-breakpoint
INSERT INTO `automation_triggers` (
	`id`, `automation_id`, `trigger_type`, `name`, `enabled`,
	`missed_run_policy`, `config_json`, `created_at`, `updated_at`
)
SELECT
	'schedule-' || `id`, `id`, 'schedule', '기본 일정', 1,
	'run_once', '{}', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM `automations`;--> statement-breakpoint
CREATE TABLE `delivery_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`target_id` text NOT NULL,
	`run_id` text NOT NULL,
	`status` text NOT NULL,
	`attempt` integer DEFAULT 1 NOT NULL,
	`idempotency_key` text NOT NULL,
	`response_code` integer,
	`error_code` text,
	`next_attempt_at` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`completed_at` text,
	FOREIGN KEY (`target_id`) REFERENCES `delivery_targets`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`run_id`) REFERENCES `execution_runs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `delivery_attempts_idempotency_idx` ON `delivery_attempts` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `delivery_attempts_retry_idx` ON `delivery_attempts` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE TABLE `delivery_targets` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`channel` text NOT NULL,
	`name` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`config_json` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `delivery_targets_automation_enabled_idx` ON `delivery_targets` (`automation_id`,`enabled`);--> statement-breakpoint
CREATE TABLE `evaluation_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`suite_id` text NOT NULL,
	`status` text NOT NULL,
	`evaluator_version` text NOT NULL,
	`model` text NOT NULL,
	`prompt_version` integer NOT NULL,
	`results_json` text NOT NULL,
	`regression_count` integer DEFAULT 0 NOT NULL,
	`started_at` text NOT NULL,
	`completed_at` text,
	FOREIGN KEY (`suite_id`) REFERENCES `evaluation_suites`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `evaluation_runs_suite_time_idx` ON `evaluation_runs` (`suite_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `evaluation_suites` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`name` text NOT NULL,
	`version` integer NOT NULL,
	`fixtures_json` text NOT NULL,
	`created_by_id` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `evaluation_suites_automation_name_version_idx` ON `evaluation_suites` (`automation_id`,`name`,`version`);--> statement-breakpoint
CREATE TABLE `execution_checkpoints` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`automation_id` text NOT NULL,
	`prompt_version_id` text NOT NULL,
	`prompt_compiler_version` text NOT NULL,
	`memory_snapshot_id` text NOT NULL,
	`memory_schema_version` integer NOT NULL,
	`domain_definition_version` integer NOT NULL,
	`pack_ref_json` text NOT NULL,
	`evidence_snapshot_id` text NOT NULL,
	`result_validator_version` text NOT NULL,
	`model` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `execution_runs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `execution_checkpoints_run_idx` ON `execution_checkpoints` (`run_id`);--> statement-breakpoint
CREATE INDEX `execution_checkpoints_automation_time_idx` ON `execution_checkpoints` (`automation_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `replay_scenarios` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`source_run_id` text NOT NULL,
	`result_run_id` text,
	`mode` text NOT NULL,
	`name` text NOT NULL,
	`variable_overrides_json` text NOT NULL,
	`status` text NOT NULL,
	`comparison_json` text,
	`created_by_id` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`completed_at` text,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`source_run_id`) REFERENCES `execution_runs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`result_run_id`) REFERENCES `execution_runs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `replay_scenarios_automation_time_idx` ON `replay_scenarios` (`automation_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `run_intents` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`trigger_definition_id` text,
	`trigger_type` text NOT NULL,
	`scheduled_for` text,
	`idempotency_key` text NOT NULL,
	`status` text NOT NULL,
	`missed_run_policy` text DEFAULT 'run_once' NOT NULL,
	`payload_json` text NOT NULL,
	`run_id` text,
	`error_code` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`materialized_at` text,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`trigger_definition_id`) REFERENCES `automation_triggers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `run_intents_idempotency_idx` ON `run_intents` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `run_intents_status_time_idx` ON `run_intents` (`status`,`created_at`);--> statement-breakpoint
DROP INDEX `memory_records_identity_idx`;--> statement-breakpoint
ALTER TABLE `memory_records` ADD `management_note` text;--> statement-breakpoint
CREATE UNIQUE INDEX `memory_records_identity_idx` ON `memory_records` (`automation_id`,`namespace`,`record_type`,`record_key`) WHERE "memory_records"."record_key" IS NOT NULL;--> statement-breakpoint
ALTER TABLE `domain_definition_versions` ADD `pack_version` text DEFAULT '1.0.0' NOT NULL;--> statement-breakpoint
ALTER TABLE `domain_definition_versions` ADD `pack_contract_version` text DEFAULT '1.0' NOT NULL;--> statement-breakpoint
ALTER TABLE `domain_definition_versions` ADD `pack_implementation_digest` text DEFAULT 'sha256:legacy' NOT NULL;--> statement-breakpoint
ALTER TABLE `domain_definition_versions` ADD `evidence_requirements_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `evidence_snapshots` ADD `pack_ref_json` text;--> statement-breakpoint
ALTER TABLE `evidence_snapshots` ADD `coverage_json` text;--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `checkpoint_id` text;--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `run_intent_id` text;--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `pack_id` text DEFAULT 'generic' NOT NULL;--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `pack_version` text DEFAULT '1.0.0' NOT NULL;--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `pack_contract_version` text DEFAULT '1.0' NOT NULL;--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `pack_implementation_digest` text DEFAULT 'sha256:legacy' NOT NULL;--> statement-breakpoint
ALTER TABLE `memory_mutation_proposals` ADD `expires_at` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `memory_mutation_proposals` ADD `conflict_reason` text;--> statement-breakpoint
ALTER TABLE `memory_mutation_proposals` ADD `superseded_by` text;--> statement-breakpoint
CREATE UNIQUE INDEX `memory_mutation_proposals_one_applying_idx` ON `memory_mutation_proposals` (`automation_id`) WHERE "memory_mutation_proposals"."status" = 'applying';--> statement-breakpoint
ALTER TABLE `result_artifacts` ADD `validation_summary_json` text;--> statement-breakpoint
CREATE INDEX `attention_items_automation_status_idx` ON `attention_items` (`automation_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `user_updates_automation_time_idx` ON `user_updates` (`automation_id`,`created_at`);

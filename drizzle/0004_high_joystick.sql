CREATE TABLE `domain_definition_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`version` integer NOT NULL,
	`kind` text NOT NULL,
	`pack_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`memory_schema_version` integer NOT NULL,
	`report_schema_json` text,
	`prompt_fragment` text,
	`data_requirements_json` text NOT NULL,
	`validation_rules_json` text NOT NULL,
	`previous_version_id` text,
	`created_by_id` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `domain_definition_versions_automation_version_idx` ON `domain_definition_versions` (`automation_id`,`version`);--> statement-breakpoint
CREATE INDEX `domain_definition_versions_pack_idx` ON `domain_definition_versions` (`pack_id`);--> statement-breakpoint
CREATE TABLE `evidence_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`run_id` text NOT NULL,
	`domain_definition_version` integer NOT NULL,
	`items_json` text NOT NULL,
	`captured_at` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`run_id`) REFERENCES `execution_runs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `evidence_snapshots_run_idx` ON `evidence_snapshots` (`run_id`);--> statement-breakpoint
CREATE INDEX `evidence_snapshots_automation_time_idx` ON `evidence_snapshots` (`automation_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `memory_mutation_proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`proposal_type` text NOT NULL,
	`status` text NOT NULL,
	`expected_revision` integer NOT NULL,
	`expected_memory_version` integer NOT NULL,
	`expected_schema_version` integer NOT NULL,
	`operations_json` text NOT NULL,
	`preview_json` text NOT NULL,
	`proposed_domain_json` text,
	`source` text NOT NULL,
	`run_id` text,
	`result_item_id` text,
	`proposed_by_id` text NOT NULL,
	`resolved_by_id` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`resolved_at` text,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `memory_mutation_proposals_automation_status_idx` ON `memory_mutation_proposals` (`automation_id`,`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `memory_record_events` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`memory_record_id` text,
	`proposal_id` text,
	`event_type` text NOT NULL,
	`before_json` text,
	`after_json` text,
	`schema_version` integer NOT NULL,
	`source` text NOT NULL,
	`actor_id` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`proposal_id`) REFERENCES `memory_mutation_proposals`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `memory_record_events_automation_time_idx` ON `memory_record_events` (`automation_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `memory_records` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`namespace` text NOT NULL,
	`record_type` text NOT NULL,
	`record_key` text,
	`label` text NOT NULL,
	`value_json` text NOT NULL,
	`management_state` text NOT NULL,
	`priority` integer DEFAULT 50 NOT NULL,
	`tags_json` text NOT NULL,
	`schema_version` integer NOT NULL,
	`provenance_json` text NOT NULL,
	`effective_at` text,
	`source_run_id` text,
	`updated_by` text NOT NULL,
	`updated_by_id` text NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `memory_records_automation_priority_idx` ON `memory_records` (`automation_id`,`management_state`,`priority`);--> statement-breakpoint
CREATE INDEX `memory_records_identity_idx` ON `memory_records` (`automation_id`,`namespace`,`record_type`,`record_key`);--> statement-breakpoint
CREATE TABLE `memory_schema_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`version` integer NOT NULL,
	`mode` text NOT NULL,
	`schema_json` text,
	`change_reason` text,
	`previous_version_id` text,
	`created_by_id` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `memory_schema_versions_automation_version_idx` ON `memory_schema_versions` (`automation_id`,`version`);--> statement-breakpoint
ALTER TABLE `automations` ADD `domain_pack_id` text DEFAULT 'generic' NOT NULL;--> statement-breakpoint
ALTER TABLE `automations` ADD `domain_definition_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `automations` ADD `memory_schema_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `memory_schema_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `domain_definition_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `evidence_snapshot_id` text;--> statement-breakpoint
ALTER TABLE `memory_snapshots` ADD `records_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `memory_snapshots` ADD `schema_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `memory_snapshots` ADD `domain_definition_version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
INSERT INTO `memory_schema_versions` (
	`id`, `automation_id`, `version`, `mode`, `schema_json`, `change_reason`,
	`previous_version_id`, `created_by_id`, `created_at`
)
SELECT
	'memory-schema-' || `id` || '-1', `id`, 1, 'schemaless', NULL,
	'기존 범용 메모리 마이그레이션', NULL, `owner_id`, `created_at`
FROM `automations`;--> statement-breakpoint
INSERT INTO `domain_definition_versions` (
	`id`, `automation_id`, `version`, `kind`, `pack_id`, `name`, `description`,
	`memory_schema_version`, `report_schema_json`, `prompt_fragment`,
	`data_requirements_json`, `validation_rules_json`, `previous_version_id`,
	`created_by_id`, `created_at`
)
SELECT
	'domain-definition-' || `id` || '-1', `id`, 1, 'generic', 'generic',
	'범용 자유형', '기존 자동화를 범용 도메인 계약으로 마이그레이션했습니다.',
	1, NULL, NULL, '[]', '[]', NULL, `owner_id`, `created_at`
FROM `automations`;--> statement-breakpoint
INSERT INTO `memory_records` (
	`id`, `automation_id`, `namespace`, `record_type`, `record_key`, `label`,
	`value_json`, `management_state`, `priority`, `tags_json`, `schema_version`,
	`provenance_json`, `effective_at`, `source_run_id`, `updated_by`,
	`updated_by_id`, `updated_at`
)
SELECT
	`id`, `automation_id`, 'general', 'note', `subject`, `subject`,
	json_quote(COALESCE(`note`, `subject`)), `status`, `priority`, '[]', 1,
	json_object(
		'source', CASE WHEN `updated_by` = 'system' THEN 'system' ELSE 'user' END,
		'actorId', `updated_by_id`,
		'sourceRunId', `source_run_id`
	), NULL, `source_run_id`, `updated_by`, `updated_by_id`, `updated_at`
FROM `memory_items`;--> statement-breakpoint
UPDATE `memory_snapshots`
SET `records_json` = COALESCE((
	SELECT json_group_array(json_object(
		'id', json_extract(item.value, '$.id'),
		'automationId', `memory_snapshots`.`automation_id`,
		'namespace', 'general',
		'recordType', 'note',
		'key', json_extract(item.value, '$.subject'),
		'label', json_extract(item.value, '$.subject'),
		'value', COALESCE(
			json_extract(item.value, '$.note'),
			json_extract(item.value, '$.subject')
		),
		'managementState', json_extract(item.value, '$.status'),
		'priority', json_extract(item.value, '$.priority'),
		'tags', json('[]'),
		'schemaVersion', 1,
		'provenance', json_object(
			'source', CASE
				WHEN json_extract(item.value, '$.updatedBy') = 'system' THEN 'system'
				ELSE 'user'
			END,
			'actorId', COALESCE(
				json_extract(item.value, '$.updatedById'),
				`memory_snapshots`.`created_by_id`
			),
			'sourceRunId', json_extract(item.value, '$.sourceRunId')
		),
		'updatedBy', COALESCE(json_extract(item.value, '$.updatedBy'), 'user'),
		'updatedById', COALESCE(
			json_extract(item.value, '$.updatedById'),
			`memory_snapshots`.`created_by_id`
		),
		'updatedAt', COALESCE(
			json_extract(item.value, '$.updatedAt'),
			`memory_snapshots`.`created_at`
		)
	))
	FROM json_each(`memory_snapshots`.`items_json`) AS item
), '[]');

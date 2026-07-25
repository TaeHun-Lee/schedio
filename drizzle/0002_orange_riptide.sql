CREATE TABLE `operation_events` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`automation_id` text,
	`run_id` text,
	`event_type` text NOT NULL,
	`outcome` text NOT NULL,
	`duration_ms` integer,
	`metadata_json` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX `operation_events_workspace_time_idx` ON `operation_events` (`workspace_id`,`created_at`);
--> statement-breakpoint
PRAGMA foreign_keys=OFF;
--> statement-breakpoint
CREATE TABLE `__new_memory_events` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`memory_item_id` text,
	`event_type` text NOT NULL,
	`before_json` text,
	`after_json` text NOT NULL,
	`source` text NOT NULL,
	`actor_id` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`memory_item_id`) REFERENCES `memory_items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_memory_events`
	("id","automation_id","memory_item_id","event_type","before_json","after_json","source","actor_id","created_at")
SELECT
	"id","automation_id","memory_item_id","event_type","before_json","after_json","source",'legacy',"created_at"
FROM `memory_events`;
--> statement-breakpoint
DROP TABLE `memory_events`;
--> statement-breakpoint
ALTER TABLE `__new_memory_events` RENAME TO `memory_events`;
--> statement-breakpoint
CREATE TABLE `__new_result_artifacts` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`raw_output` text,
	`raw_output_ref` text,
	`raw_output_bytes` integer DEFAULT 0 NOT NULL,
	`structured_result_json` text NOT NULL,
	`renderer_version` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `execution_runs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_result_artifacts`
	("id","run_id","raw_output","raw_output_ref","raw_output_bytes","structured_result_json","renderer_version","created_at")
SELECT
	"id","run_id","raw_output",NULL,length(CAST("raw_output" AS blob)),"structured_result_json","renderer_version","created_at"
FROM `result_artifacts`;
--> statement-breakpoint
DROP TABLE `result_artifacts`;
--> statement-breakpoint
ALTER TABLE `__new_result_artifacts` RENAME TO `result_artifacts`;
--> statement-breakpoint
CREATE UNIQUE INDEX `result_artifacts_run_idx` ON `result_artifacts` (`run_id`);
--> statement-breakpoint
CREATE TABLE `__new_user_updates` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`run_id` text,
	`result_item_id` text,
	`action` text NOT NULL,
	`value_json` text,
	`memory_event_id` text,
	`actor_id` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`run_id`) REFERENCES `execution_runs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`memory_event_id`) REFERENCES `memory_events`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `__new_user_updates`
	("id","automation_id","run_id","result_item_id","action","value_json","memory_event_id","actor_id","created_at")
SELECT
	"id","automation_id","run_id","result_item_id","action",NULL,"memory_event_id",'legacy',"created_at"
FROM `user_updates`;
--> statement-breakpoint
DROP TABLE `user_updates`;
--> statement-breakpoint
ALTER TABLE `__new_user_updates` RENAME TO `user_updates`;
--> statement-breakpoint
ALTER TABLE `attention_items` ADD `error_stage` text;
--> statement-breakpoint
ALTER TABLE `attention_items` ADD `error_code` text;
--> statement-breakpoint
ALTER TABLE `attention_items` ADD `retryable` integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `attention_items` ADD `recovery_action` text NOT NULL DEFAULT 'review';
--> statement-breakpoint
ALTER TABLE `attention_items` ADD `dedupe_key` text NOT NULL DEFAULT 'legacy';
--> statement-breakpoint
ALTER TABLE `attention_items` ADD `last_success_at` text;
--> statement-breakpoint
CREATE INDEX `attention_items_status_idx` ON `attention_items` (`status`,`created_at`);
--> statement-breakpoint
CREATE INDEX `attention_items_dedupe_idx` ON `attention_items` (`dedupe_key`,`status`);
--> statement-breakpoint
ALTER TABLE `automations` ADD `workspace_id` text NOT NULL DEFAULT 'legacy';
--> statement-breakpoint
ALTER TABLE `automations` ADD `owner_id` text NOT NULL DEFAULT 'legacy';
--> statement-breakpoint
ALTER TABLE `automations` ADD `schedule_kind` text NOT NULL DEFAULT 'daily';
--> statement-breakpoint
ALTER TABLE `automations` ADD `weekdays_json` text NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE `automations` ADD `holiday_policy` text NOT NULL DEFAULT 'run';
--> statement-breakpoint
ALTER TABLE `automations` ADD `holidays_json` text NOT NULL DEFAULT '[]';
--> statement-breakpoint
ALTER TABLE `automations` ADD `output_template` text NOT NULL DEFAULT 'briefing';
--> statement-breakpoint
ALTER TABLE `automations` ADD `revision` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
CREATE INDEX `automations_owner_workspace_status_idx` ON `automations` (`owner_id`,`workspace_id`,`status`);
--> statement-breakpoint
CREATE INDEX `automations_due_idx` ON `automations` (`status`,`next_run_at`);
--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `prompt_version_id` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `memory_snapshot_id` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `input_json` text NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `input_hash` text NOT NULL DEFAULT 'legacy';
--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `available_at` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `usage_json` text;
--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `attempt` integer DEFAULT 1 NOT NULL;
--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `max_attempts` integer DEFAULT 3 NOT NULL;
--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `lease_token` text;
--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `lease_until` text;
--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `heartbeat_at` text;
--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `cancel_requested_at` text;
--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `error_stage` text;
--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `retryable` integer;
--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `recovery_action` text;
--> statement-breakpoint
ALTER TABLE `execution_runs` ADD `created_at` text NOT NULL DEFAULT '';
--> statement-breakpoint
UPDATE `execution_runs`
SET
	`prompt_version_id` = COALESCE((
		SELECT `id` FROM `prompt_versions`
		WHERE `prompt_versions`.`automation_id` = `execution_runs`.`automation_id`
		  AND `prompt_versions`.`version` = `execution_runs`.`prompt_version`
		LIMIT 1
	), ''),
	`memory_snapshot_id` = COALESCE((
		SELECT `id` FROM `memory_snapshots`
		WHERE `memory_snapshots`.`automation_id` = `execution_runs`.`automation_id`
		  AND `memory_snapshots`.`version` = `execution_runs`.`memory_version`
		LIMIT 1
	), ''),
	`input_json` = json_object(
		'capturedAt', COALESCE(`scheduled_for`,`started_at`,CURRENT_TIMESTAMP),
		'source', `trigger`,
		'variables', json('{}')
	),
	`available_at` = COALESCE(`scheduled_for`,`started_at`,CURRENT_TIMESTAMP),
	`created_at` = COALESCE(`started_at`,`scheduled_for`,CURRENT_TIMESTAMP);
--> statement-breakpoint
CREATE INDEX `execution_runs_queue_idx` ON `execution_runs` (`status`,`available_at`,`lease_until`);
--> statement-breakpoint
CREATE INDEX `execution_runs_automation_created_idx` ON `execution_runs` (`automation_id`,`created_at`);
--> statement-breakpoint
ALTER TABLE `memory_items` ADD `updated_by_id` text NOT NULL DEFAULT 'legacy';
--> statement-breakpoint
ALTER TABLE `memory_snapshots` ADD `created_by_id` text NOT NULL DEFAULT 'legacy';
--> statement-breakpoint
ALTER TABLE `prompt_versions` ADD `created_by_id` text NOT NULL DEFAULT 'legacy';
--> statement-breakpoint
PRAGMA foreign_keys=ON;

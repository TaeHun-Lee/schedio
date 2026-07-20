CREATE TABLE `attention_items` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text,
	`run_id` text,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`resolved_at` text,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`run_id`) REFERENCES `execution_runs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `automations` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`schedule_label` text NOT NULL,
	`time` text NOT NULL,
	`timezone` text NOT NULL,
	`owner` text NOT NULL,
	`model` text NOT NULL,
	`status` text NOT NULL,
	`prompt_version` integer NOT NULL,
	`memory_version` integer NOT NULL,
	`next_run_at` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE `execution_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`trigger` text NOT NULL,
	`status` text NOT NULL,
	`prompt_version` integer NOT NULL,
	`memory_version` integer NOT NULL,
	`parent_run_id` text,
	`idempotency_key` text NOT NULL,
	`compiled_prompt` text NOT NULL,
	`scheduled_for` text,
	`started_at` text,
	`completed_at` text,
	`duration_ms` integer,
	`error_code` text,
	`error_message` text,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `execution_runs_idempotency_idx` ON `execution_runs` (`idempotency_key`);--> statement-breakpoint
CREATE TABLE `memory_events` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`memory_item_id` text NOT NULL,
	`event_type` text NOT NULL,
	`before_json` text,
	`after_json` text NOT NULL,
	`source` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`memory_item_id`) REFERENCES `memory_items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `memory_items` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`subject` text NOT NULL,
	`status` text NOT NULL,
	`note` text,
	`priority` integer DEFAULT 50 NOT NULL,
	`source_run_id` text,
	`updated_by` text NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `memory_items_automation_subject_idx` ON `memory_items` (`automation_id`,`subject`);--> statement-breakpoint
CREATE TABLE `memory_snapshots` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`version` integer NOT NULL,
	`items_json` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `memory_snapshots_automation_version_idx` ON `memory_snapshots` (`automation_id`,`version`);--> statement-breakpoint
CREATE TABLE `prompt_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`version` integer NOT NULL,
	`instruction` text NOT NULL,
	`output_instruction` text NOT NULL,
	`change_reason` text,
	`previous_version_id` text,
	`created_by` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `prompt_versions_automation_version_idx` ON `prompt_versions` (`automation_id`,`version`);--> statement-breakpoint
CREATE TABLE `result_artifacts` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`raw_output` text NOT NULL,
	`structured_result_json` text NOT NULL,
	`renderer_version` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `execution_runs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `result_artifacts_run_idx` ON `result_artifacts` (`run_id`);--> statement-breakpoint
CREATE TABLE `user_updates` (
	`id` text PRIMARY KEY NOT NULL,
	`automation_id` text NOT NULL,
	`run_id` text NOT NULL,
	`result_item_id` text NOT NULL,
	`action` text NOT NULL,
	`memory_event_id` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`automation_id`) REFERENCES `automations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`run_id`) REFERENCES `execution_runs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`memory_event_id`) REFERENCES `memory_events`(`id`) ON UPDATE no action ON DELETE no action
);

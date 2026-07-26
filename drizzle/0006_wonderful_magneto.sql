CREATE TABLE `data_lifecycle_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`automation_id` text,
	`job_type` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`status` text NOT NULL,
	`payload_json` text NOT NULL,
	`result_ref` text,
	`content_hash` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`available_at` text NOT NULL,
	`error_code` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`started_at` text,
	`completed_at` text
);
--> statement-breakpoint
CREATE INDEX `data_lifecycle_jobs_owner_time_idx` ON `data_lifecycle_jobs` (`owner_id`,`workspace_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `data_lifecycle_jobs_queue_idx` ON `data_lifecycle_jobs` (`status`,`available_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `data_lifecycle_jobs_idempotency_idx` ON `data_lifecycle_jobs` (`idempotency_key`);
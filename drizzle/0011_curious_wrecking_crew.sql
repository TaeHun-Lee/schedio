DROP INDEX `automations_due_idx`;--> statement-breakpoint
ALTER TABLE `automations` RENAME COLUMN `next_run_at` TO `legacy_next_run_at`;--> statement-breakpoint
ALTER TABLE `automations` ADD `next_run_at` text;--> statement-breakpoint
UPDATE `automations` SET `next_run_at` = `legacy_next_run_at`;--> statement-breakpoint
CREATE INDEX `automations_due_idx` ON `automations` (`status`,`next_run_at`);

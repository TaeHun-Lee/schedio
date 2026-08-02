CREATE TABLE `schedule_trigger_definition_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`trigger_id` text NOT NULL,
	`version` integer NOT NULL,
	`previous_version_id` text,
	`created_by_id` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`change_reason` text NOT NULL,
	`label` text NOT NULL,
	`schedule_kind` text NOT NULL,
	`time` text NOT NULL,
	`timezone` text NOT NULL,
	`weekdays_json` text NOT NULL,
	`holiday_policy` text NOT NULL,
	`holidays_json` text NOT NULL,
	`missed_run_policy` text NOT NULL,
	`context_variables_json` text NOT NULL,
	`calendar_ref` text,
	FOREIGN KEY (`trigger_id`) REFERENCES `automation_triggers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`previous_version_id`) REFERENCES `schedule_trigger_definition_versions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `schedule_trigger_versions_trigger_version_idx` ON `schedule_trigger_definition_versions` (`trigger_id`,`version`);--> statement-breakpoint
CREATE INDEX `schedule_trigger_versions_trigger_created_idx` ON `schedule_trigger_definition_versions` (`trigger_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `automation_triggers` ADD `is_compatibility_primary` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `automation_triggers` ADD `active_version_id` text REFERENCES schedule_trigger_definition_versions(id) DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE `automation_triggers` ADD `next_run_at` text;--> statement-breakpoint
ALTER TABLE `automation_triggers` ADD `revision` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
INSERT INTO `schedule_trigger_definition_versions` (
	`id`, `trigger_id`, `version`, `previous_version_id`, `created_by_id`,
	`created_at`, `change_reason`, `label`, `schedule_kind`, `time`,
	`timezone`, `weekdays_json`, `holiday_policy`, `holidays_json`,
	`missed_run_policy`, `context_variables_json`, `calendar_ref`
)
SELECT
	'schedule-version-v1-' || trigger.`id`, trigger.`id`, 1, NULL,
	automation.`owner_id`, trigger.`created_at`, '기존 단일 일정 backfill',
	trigger.`name`, automation.`schedule_kind`, automation.`time`,
	automation.`timezone`, automation.`weekdays_json`, automation.`holiday_policy`,
	automation.`holidays_json`, trigger.`missed_run_policy`, '{}', NULL
FROM `automation_triggers` AS trigger
INNER JOIN `automations` AS automation ON automation.`id` = trigger.`automation_id`
WHERE trigger.`trigger_type` = 'schedule';--> statement-breakpoint
UPDATE `automation_triggers`
SET
	`is_compatibility_primary` = CASE
		WHEN `id` = 'schedule-' || `automation_id` THEN 1
		ELSE 0
	END,
	`active_version_id` = 'schedule-version-v1-' || `id`,
	`next_run_at` = (
		SELECT automation.`next_run_at`
		FROM `automations` AS automation
		WHERE automation.`id` = `automation_triggers`.`automation_id`
	),
	`config_json` = (
		SELECT json_object(
			'scheduleKind', automation.`schedule_kind`,
			'weekdays', json(automation.`weekdays_json`),
			'time', automation.`time`,
			'timezone', automation.`timezone`,
			'holidayPolicy', automation.`holiday_policy`,
			'holidays', json(automation.`holidays_json`),
			'contextVariables', json('{}')
		)
		FROM `automations` AS automation
		WHERE automation.`id` = `automation_triggers`.`automation_id`
	),
	`revision` = 1
WHERE `trigger_type` = 'schedule';--> statement-breakpoint
CREATE INDEX `automation_triggers_due_idx` ON `automation_triggers` (`trigger_type`,`enabled`,`next_run_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `automation_triggers_compatibility_primary_idx` ON `automation_triggers` (`automation_id`) WHERE `is_compatibility_primary` = 1;--> statement-breakpoint
CREATE TRIGGER `schedule_trigger_versions_no_update`
BEFORE UPDATE ON `schedule_trigger_definition_versions`
BEGIN
	SELECT RAISE(ABORT, 'schedule trigger definition versions are immutable');
END;--> statement-breakpoint
CREATE TRIGGER `schedule_trigger_identity_requires_active_version_insert`
BEFORE INSERT ON `automation_triggers`
WHEN NEW.`trigger_type` = 'schedule' AND NEW.`active_version_id` IS NULL
BEGIN
	SELECT RAISE(ABORT, 'schedule trigger active version is required');
END;--> statement-breakpoint
CREATE TRIGGER `schedule_trigger_identity_requires_active_version_update`
BEFORE UPDATE OF `active_version_id`, `trigger_type` ON `automation_triggers`
WHEN NEW.`trigger_type` = 'schedule' AND NEW.`active_version_id` IS NULL
BEGIN
	SELECT RAISE(ABORT, 'schedule trigger active version is required');
END;--> statement-breakpoint
CREATE TRIGGER `schedule_trigger_identity_rejects_cross_trigger_insert`
BEFORE INSERT ON `automation_triggers`
WHEN NEW.`active_version_id` IS NOT NULL AND EXISTS (
	SELECT 1 FROM `schedule_trigger_definition_versions` AS version
	WHERE version.`id` = NEW.`active_version_id` AND version.`trigger_id` <> NEW.`id`
)
BEGIN
	SELECT RAISE(ABORT, 'schedule trigger active version belongs to another trigger');
END;--> statement-breakpoint
CREATE TRIGGER `schedule_trigger_identity_rejects_cross_trigger_update`
BEFORE UPDATE OF `active_version_id`, `id` ON `automation_triggers`
WHEN NEW.`active_version_id` IS NOT NULL AND EXISTS (
	SELECT 1 FROM `schedule_trigger_definition_versions` AS version
	WHERE version.`id` = NEW.`active_version_id` AND version.`trigger_id` <> NEW.`id`
)
BEGIN
	SELECT RAISE(ABORT, 'schedule trigger active version belongs to another trigger');
END;--> statement-breakpoint
CREATE TRIGGER `schedule_trigger_version_rejects_cross_trigger_pointer`
BEFORE INSERT ON `schedule_trigger_definition_versions`
WHEN EXISTS (
	SELECT 1 FROM `automation_triggers` AS trigger
	WHERE trigger.`active_version_id` = NEW.`id` AND trigger.`id` <> NEW.`trigger_id`
)
BEGIN
	SELECT RAISE(ABORT, 'schedule trigger active version belongs to another trigger');
END;--> statement-breakpoint
CREATE TRIGGER `schedule_trigger_compatibility_primary_type_insert`
BEFORE INSERT ON `automation_triggers`
WHEN NEW.`is_compatibility_primary` = 1 AND NEW.`trigger_type` <> 'schedule'
BEGIN
	SELECT RAISE(ABORT, 'compatibility primary trigger must be a schedule');
END;--> statement-breakpoint
CREATE TRIGGER `schedule_trigger_compatibility_primary_immutable`
BEFORE UPDATE OF `is_compatibility_primary` ON `automation_triggers`
WHEN NEW.`is_compatibility_primary` <> OLD.`is_compatibility_primary`
BEGIN
	SELECT RAISE(ABORT, 'compatibility primary trigger identity is immutable');
END;

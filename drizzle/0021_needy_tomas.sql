CREATE TABLE `scheduler_tick_observations` (
	`id` text PRIMARY KEY NOT NULL,
	`scheduled_at` text NOT NULL,
	`started_at` text NOT NULL,
	`completed_at` text NOT NULL,
	`runtime` text NOT NULL,
	`driver_id` text NOT NULL,
	`outcome` text NOT NULL,
	`dispatched` integer DEFAULT 0 NOT NULL,
	`reconciled` integer DEFAULT 0 NOT NULL,
	`retried_deliveries` integer DEFAULT 0 NOT NULL,
	`consumed` integer DEFAULT 0 NOT NULL,
	`error_code` text,
	CONSTRAINT "scheduler_tick_observations_runtime_check" CHECK("scheduler_tick_observations"."runtime" IN ('cloudflare_scheduled', 'self_host_internal')),
	CONSTRAINT "scheduler_tick_observations_outcome_check" CHECK("scheduler_tick_observations"."outcome" IN ('success', 'failure')),
	CONSTRAINT "scheduler_tick_observations_counts_check" CHECK("scheduler_tick_observations"."dispatched" >= 0 AND "scheduler_tick_observations"."reconciled" >= 0 AND "scheduler_tick_observations"."retried_deliveries" >= 0 AND "scheduler_tick_observations"."consumed" >= 0),
	CONSTRAINT "scheduler_tick_observations_driver_check" CHECK(length("scheduler_tick_observations"."driver_id") BETWEEN 1 AND 64),
	CONSTRAINT "scheduler_tick_observations_error_check" CHECK("scheduler_tick_observations"."error_code" IS NULL OR length("scheduler_tick_observations"."error_code") BETWEEN 1 AND 64)
);
--> statement-breakpoint
CREATE INDEX `scheduler_tick_observations_latest_idx` ON `scheduler_tick_observations` (`completed_at`,`id`);
--> statement-breakpoint
CREATE TRIGGER `scheduler_tick_observations_immutable`
BEFORE UPDATE ON `scheduler_tick_observations`
BEGIN
	SELECT RAISE(ABORT, 'scheduler tick observations are immutable');
END;

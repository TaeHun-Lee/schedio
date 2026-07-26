CREATE TABLE `user_update_memory_record_events` (
	`user_update_id` text NOT NULL,
	`memory_record_event_id` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_update_id`) REFERENCES `user_updates`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`memory_record_event_id`) REFERENCES `memory_record_events`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_update_memory_record_events_identity_idx` ON `user_update_memory_record_events` (`user_update_id`,`memory_record_event_id`);--> statement-breakpoint
CREATE INDEX `user_update_memory_record_events_event_idx` ON `user_update_memory_record_events` (`memory_record_event_id`);--> statement-breakpoint
ALTER TABLE `domain_definition_versions` ADD `feedback_mappings_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `memory_mutation_proposals` ADD `feedback_json` text;--> statement-breakpoint
ALTER TABLE `memory_mutation_proposals` ADD `evidence_ids_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `memory_mutation_proposals_result_candidate_idx` ON `memory_mutation_proposals` (`run_id`,`result_item_id`,`source`) WHERE "memory_mutation_proposals"."source" = 'result_suggestion' AND "memory_mutation_proposals"."run_id" IS NOT NULL AND "memory_mutation_proposals"."result_item_id" IS NOT NULL;
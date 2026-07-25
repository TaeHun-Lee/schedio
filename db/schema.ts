import { sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type {
  ErrorStage,
  ExecutionInput,
  MemoryItem,
  MemoryStatus,
  ModelUsage,
  StructuredResult,
} from "@/types/automation";

export const automations = sqliteTable("automations", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  ownerId: text("owner_id").notNull(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  scheduleLabel: text("schedule_label").notNull(),
  scheduleKind: text("schedule_kind", {
    enum: ["daily", "weekdays", "weekly", "monthly_last_day"],
  }).notNull(),
  weekdaysJson: text("weekdays_json", { mode: "json" })
    .$type<number[]>()
    .notNull(),
  time: text("time").notNull(),
  timezone: text("timezone").notNull(),
  holidayPolicy: text("holiday_policy", { enum: ["run", "skip"] }).notNull(),
  holidaysJson: text("holidays_json", { mode: "json" })
    .$type<string[]>()
    .notNull(),
  owner: text("owner").notNull(),
  model: text("model").notNull(),
  outputTemplate: text("output_template", {
    enum: ["briefing", "report", "checklist"],
  }).notNull(),
  status: text("status", {
    enum: ["active", "paused", "archived"],
  }).notNull(),
  promptVersion: integer("prompt_version").notNull(),
  memoryVersion: integer("memory_version").notNull(),
  revision: integer("revision").notNull().default(1),
  nextRunAt: text("next_run_at").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("automations_owner_workspace_status_idx").on(
    table.ownerId,
    table.workspaceId,
    table.status,
  ),
  index("automations_due_idx").on(table.status, table.nextRunAt),
]);

export const promptVersions = sqliteTable("prompt_versions", {
  id: text("id").primaryKey(),
  automationId: text("automation_id")
    .notNull()
    .references(() => automations.id),
  version: integer("version").notNull(),
  instruction: text("instruction").notNull(),
  outputInstruction: text("output_instruction").notNull(),
  changeReason: text("change_reason"),
  previousVersionId: text("previous_version_id"),
  createdBy: text("created_by", {
    enum: ["user", "system_proposal"],
  }).notNull(),
  createdById: text("created_by_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("prompt_versions_automation_version_idx").on(
    table.automationId,
    table.version,
  ),
]);

export const memoryItems = sqliteTable("memory_items", {
  id: text("id").primaryKey(),
  automationId: text("automation_id")
    .notNull()
    .references(() => automations.id),
  subject: text("subject").notNull(),
  status: text("status").$type<MemoryStatus>().notNull(),
  note: text("note"),
  priority: integer("priority").notNull().default(50),
  sourceRunId: text("source_run_id"),
  updatedBy: text("updated_by", { enum: ["user", "system"] }).notNull(),
  updatedById: text("updated_by_id").notNull(),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("memory_items_automation_subject_idx").on(
    table.automationId,
    table.subject,
  ),
]);

export const memoryEvents = sqliteTable("memory_events", {
  id: text("id").primaryKey(),
  automationId: text("automation_id")
    .notNull()
    .references(() => automations.id),
  memoryItemId: text("memory_item_id").references(() => memoryItems.id),
  eventType: text("event_type", {
    enum: ["create", "status_change", "note", "priority", "remove", "restore"],
  }).notNull(),
  beforeJson: text("before_json", { mode: "json" })
    .$type<Partial<MemoryItem>>(),
  afterJson: text("after_json", { mode: "json" })
    .$type<Partial<MemoryItem>>()
    .notNull(),
  source: text("source", {
    enum: ["user", "result_suggestion", "system"],
  }).notNull(),
  actorId: text("actor_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const memorySnapshots = sqliteTable("memory_snapshots", {
  id: text("id").primaryKey(),
  automationId: text("automation_id")
    .notNull()
    .references(() => automations.id),
  version: integer("version").notNull(),
  itemsJson: text("items_json", { mode: "json" }).$type<MemoryItem[]>().notNull(),
  createdById: text("created_by_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("memory_snapshots_automation_version_idx").on(
    table.automationId,
    table.version,
  ),
]);

export const executionRuns = sqliteTable("execution_runs", {
  id: text("id").primaryKey(),
  automationId: text("automation_id")
    .notNull()
    .references(() => automations.id),
  trigger: text("trigger", {
    enum: ["scheduled", "manual", "retry"],
  }).notNull(),
  status: text("status", {
    enum: [
      "queued",
      "running",
      "succeeded",
      "failed",
      "review_required",
      "canceled",
    ],
  }).notNull(),
  promptVersion: integer("prompt_version").notNull(),
  promptVersionId: text("prompt_version_id").notNull(),
  memoryVersion: integer("memory_version").notNull(),
  memorySnapshotId: text("memory_snapshot_id").notNull(),
  parentRunId: text("parent_run_id"),
  idempotencyKey: text("idempotency_key").notNull(),
  inputJson: text("input_json", { mode: "json" })
    .$type<ExecutionInput>()
    .notNull(),
  inputHash: text("input_hash").notNull(),
  compiledPrompt: text("compiled_prompt").notNull(),
  scheduledFor: text("scheduled_for"),
  availableAt: text("available_at").notNull(),
  startedAt: text("started_at"),
  completedAt: text("completed_at"),
  durationMs: integer("duration_ms"),
  provider: text("provider", { enum: ["openai", "simulator"] }),
  model: text("model"),
  usageJson: text("usage_json", { mode: "json" }).$type<ModelUsage>(),
  attempt: integer("attempt").notNull().default(1),
  maxAttempts: integer("max_attempts").notNull().default(3),
  leaseToken: text("lease_token"),
  leaseUntil: text("lease_until"),
  heartbeatAt: text("heartbeat_at"),
  cancelRequestedAt: text("cancel_requested_at"),
  errorStage: text("error_stage").$type<ErrorStage>(),
  errorCode: text("error_code"),
  errorMessage: text("error_message"),
  retryable: integer("retryable", { mode: "boolean" }),
  recoveryAction: text("recovery_action"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("execution_runs_idempotency_idx").on(table.idempotencyKey),
  index("execution_runs_queue_idx").on(
    table.status,
    table.availableAt,
    table.leaseUntil,
  ),
  index("execution_runs_automation_created_idx").on(
    table.automationId,
    table.createdAt,
  ),
]);

export const resultArtifacts = sqliteTable("result_artifacts", {
  id: text("id").primaryKey(),
  runId: text("run_id")
    .notNull()
    .references(() => executionRuns.id),
  rawOutput: text("raw_output"),
  rawOutputRef: text("raw_output_ref"),
  rawOutputBytes: integer("raw_output_bytes").notNull().default(0),
  structuredResultJson: text("structured_result_json", { mode: "json" })
    .$type<StructuredResult>()
    .notNull(),
  normalizationStatus: text("normalization_status", {
    enum: ["strict", "repaired", "review_required"],
  }).notNull().default("strict"),
  rendererVersion: text("renderer_version").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("result_artifacts_run_idx").on(table.runId),
]);

export const userUpdates = sqliteTable("user_updates", {
  id: text("id").primaryKey(),
  automationId: text("automation_id")
    .notNull()
    .references(() => automations.id),
  runId: text("run_id").references(() => executionRuns.id),
  resultItemId: text("result_item_id"),
  action: text("action", {
    enum: [
      "track",
      "prioritize",
      "resolve",
      "block",
      "ignore",
      "note",
      "prompt_change",
    ],
  }).notNull(),
  valueJson: text("value_json", { mode: "json" }).$type<unknown>(),
  memoryEventId: text("memory_event_id").references(() => memoryEvents.id),
  actorId: text("actor_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const attentionItems = sqliteTable("attention_items", {
  id: text("id").primaryKey(),
  automationId: text("automation_id").references(() => automations.id),
  runId: text("run_id").references(() => executionRuns.id),
  type: text("type", {
    enum: [
      "execution_failed",
      "connection_expired",
      "review_required",
      "worker_orphaned",
    ],
  }).notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  status: text("status", {
    enum: ["open", "processing", "resolved", "ignored"],
  }).notNull(),
  errorStage: text("error_stage").$type<ErrorStage>(),
  errorCode: text("error_code"),
  retryable: integer("retryable", { mode: "boolean" }).notNull(),
  recoveryAction: text("recovery_action", {
    enum: ["retry", "reconnect", "review", "ignore"],
  }).notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  lastSuccessAt: text("last_success_at"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  resolvedAt: text("resolved_at"),
}, (table) => [
  index("attention_items_status_idx").on(table.status, table.createdAt),
  index("attention_items_dedupe_idx").on(table.dedupeKey, table.status),
]);

export const operationEvents = sqliteTable("operation_events", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  ownerId: text("owner_id").notNull(),
  automationId: text("automation_id"),
  runId: text("run_id"),
  eventType: text("event_type").notNull(),
  outcome: text("outcome", { enum: ["success", "failure", "info"] }).notNull(),
  durationMs: integer("duration_ms"),
  metadataJson: text("metadata_json", { mode: "json" })
    .$type<Record<string, string | number | boolean | null>>()
    .notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("operation_events_workspace_time_idx").on(
    table.workspaceId,
    table.createdAt,
  ),
]);

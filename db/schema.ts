import { sql } from "drizzle-orm";
import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type {
  MemoryItem,
  MemoryStatus,
  StructuredResult,
} from "@/types/automation";

export const automations = sqliteTable("automations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  scheduleLabel: text("schedule_label").notNull(),
  time: text("time").notNull(),
  timezone: text("timezone").notNull(),
  owner: text("owner").notNull(),
  model: text("model").notNull(),
  status: text("status", { enum: ["active", "paused", "archived"] }).notNull(),
  promptVersion: integer("prompt_version").notNull(),
  memoryVersion: integer("memory_version").notNull(),
  nextRunAt: text("next_run_at").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const promptVersions = sqliteTable("prompt_versions", {
  id: text("id").primaryKey(),
  automationId: text("automation_id").notNull().references(() => automations.id),
  version: integer("version").notNull(),
  instruction: text("instruction").notNull(),
  outputInstruction: text("output_instruction").notNull(),
  changeReason: text("change_reason"),
  previousVersionId: text("previous_version_id"),
  createdBy: text("created_by", { enum: ["user", "system_proposal"] }).notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("prompt_versions_automation_version_idx").on(table.automationId, table.version),
]);

export const memoryItems = sqliteTable("memory_items", {
  id: text("id").primaryKey(),
  automationId: text("automation_id").notNull().references(() => automations.id),
  subject: text("subject").notNull(),
  status: text("status").$type<MemoryStatus>().notNull(),
  note: text("note"),
  priority: integer("priority").notNull().default(50),
  sourceRunId: text("source_run_id"),
  updatedBy: text("updated_by", { enum: ["user", "system"] }).notNull(),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("memory_items_automation_subject_idx").on(table.automationId, table.subject),
]);

export const memoryEvents = sqliteTable("memory_events", {
  id: text("id").primaryKey(),
  automationId: text("automation_id").notNull().references(() => automations.id),
  memoryItemId: text("memory_item_id").notNull().references(() => memoryItems.id),
  eventType: text("event_type", {
    enum: ["create", "status_change", "note", "priority", "remove", "restore"],
  }).notNull(),
  beforeJson: text("before_json", { mode: "json" }).$type<Partial<MemoryItem>>(),
  afterJson: text("after_json", { mode: "json" }).$type<Partial<MemoryItem>>().notNull(),
  source: text("source", { enum: ["user", "result_suggestion", "system"] }).notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const memorySnapshots = sqliteTable("memory_snapshots", {
  id: text("id").primaryKey(),
  automationId: text("automation_id").notNull().references(() => automations.id),
  version: integer("version").notNull(),
  itemsJson: text("items_json", { mode: "json" }).$type<MemoryItem[]>().notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("memory_snapshots_automation_version_idx").on(table.automationId, table.version),
]);

export const executionRuns = sqliteTable("execution_runs", {
  id: text("id").primaryKey(),
  automationId: text("automation_id").notNull().references(() => automations.id),
  trigger: text("trigger", { enum: ["scheduled", "manual", "retry"] }).notNull(),
  status: text("status", {
    enum: ["queued", "running", "succeeded", "failed", "review_required", "canceled"],
  }).notNull(),
  promptVersion: integer("prompt_version").notNull(),
  memoryVersion: integer("memory_version").notNull(),
  parentRunId: text("parent_run_id"),
  idempotencyKey: text("idempotency_key").notNull(),
  compiledPrompt: text("compiled_prompt").notNull(),
  scheduledFor: text("scheduled_for"),
  startedAt: text("started_at"),
  completedAt: text("completed_at"),
  durationMs: integer("duration_ms"),
  provider: text("provider", { enum: ["openai", "simulator"] }),
  model: text("model"),
  errorCode: text("error_code"),
  errorMessage: text("error_message"),
}, (table) => [
  uniqueIndex("execution_runs_idempotency_idx").on(table.idempotencyKey),
]);

export const resultArtifacts = sqliteTable("result_artifacts", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull().references(() => executionRuns.id),
  rawOutput: text("raw_output").notNull(),
  structuredResultJson: text("structured_result_json", { mode: "json" }).$type<StructuredResult>().notNull(),
  rendererVersion: text("renderer_version").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("result_artifacts_run_idx").on(table.runId),
]);

export const userUpdates = sqliteTable("user_updates", {
  id: text("id").primaryKey(),
  automationId: text("automation_id").notNull().references(() => automations.id),
  runId: text("run_id").notNull().references(() => executionRuns.id),
  resultItemId: text("result_item_id").notNull(),
  action: text("action", {
    enum: ["track", "prioritize", "resolve", "block", "ignore", "note"],
  }).notNull(),
  memoryEventId: text("memory_event_id").notNull().references(() => memoryEvents.id),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const attentionItems = sqliteTable("attention_items", {
  id: text("id").primaryKey(),
  automationId: text("automation_id").references(() => automations.id),
  runId: text("run_id").references(() => executionRuns.id),
  type: text("type", { enum: ["execution_failed", "connection_expired", "review_required"] }).notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  status: text("status", { enum: ["open", "processing", "resolved"] }).notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  resolvedAt: text("resolved_at"),
});

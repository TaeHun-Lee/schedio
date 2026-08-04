import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  check,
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
import type {
  DeclarativeFeedbackMapping,
  DeclarativePublicationPolicy,
  DeclarativeValidationRule,
  DomainPublicationEvaluatorAuthority,
  EvidenceCollectionCoverage,
  EvidenceItem,
  EvidenceQualityDecision,
  EvidenceQualityPolicy,
  EvidenceRequirement,
  ExactPublicationPolicyRef,
  ExecutionCheckpoint,
  JsonSchema,
  JsonValue,
  MemoryMutationOperation,
  MemoryMutationProposal,
  MemoryMutationPreview,
  MemoryProvenance,
  MemoryRecord,
  MemoryUiSchema,
  PublicationPipelineRef,
} from "@/types/domain";
import type {
  DeliveryTarget,
  EvidenceAdapterRef,
  EvaluationFixture,
  ModelProfileRef,
  QualityPolicyRef,
  ReportValidationSummary,
  ResultSchemaRef,
  ScheduleTriggerDefinitionVersion,
  SchedulerTickRuntime,
} from "@/types/platform";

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
  domainPackId: text("domain_pack_id").notNull().default("generic"),
  domainDefinitionVersion: integer("domain_definition_version").notNull().default(1),
  memorySchemaVersion: integer("memory_schema_version").notNull().default(1),
  revision: integer("revision").notNull().default(1),
  legacyNextRunAt: text("legacy_next_run_at").notNull(),
  nextRunAt: text("next_run_at"),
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

export const automationErasureAuthorizations = sqliteTable("automation_erasure_authorizations", {
  id: text("id").primaryKey(),
  automationId: text("automation_id").notNull(),
  ownerId: text("owner_id").notNull(),
  workspaceId: text("workspace_id").notNull(),
  automationRevision: integer("automation_revision").notNull(),
  confirmationNameDigest: text("confirmation_name_digest").notNull(),
  state: text("state", { enum: ["approved", "consumed"] }).notNull(),
  approvedById: text("approved_by_id").notNull(),
  approvedAt: text("approved_at").notNull(),
  consumedById: text("consumed_by_id"),
  consumedAt: text("consumed_at"),
}, (table) => [
  uniqueIndex("automation_erasure_authorizations_automation_revision_idx").on(
    table.automationId,
    table.automationRevision,
  ),
  index("automation_erasure_authorizations_lookup_idx").on(
    table.automationId,
    table.state,
    table.ownerId,
    table.workspaceId,
    table.automationRevision,
  ),
  check(
    "automation_erasure_authorizations_revision_check",
    sql`${table.automationRevision} >= 1`,
  ),
  check(
    "automation_erasure_authorizations_digest_check",
    sql`length(${table.confirmationNameDigest}) = 71
      AND substr(${table.confirmationNameDigest}, 1, 7) = 'sha256:'
      AND substr(${table.confirmationNameDigest}, 8) NOT GLOB '*[^0-9a-f]*'`,
  ),
  check(
    "automation_erasure_authorizations_state_check",
    sql`(${table.state} = 'approved' AND ${table.consumedById} IS NULL AND ${table.consumedAt} IS NULL)
      OR (${table.state} = 'consumed' AND ${table.consumedById} IS NOT NULL AND ${table.consumedAt} IS NOT NULL)`,
  ),
]);

export const memorySchemaVersions = sqliteTable("memory_schema_versions", {
  id: text("id").primaryKey(),
  automationId: text("automation_id")
    .notNull()
    .references(() => automations.id),
  version: integer("version").notNull(),
  mode: text("mode", { enum: ["schemaless", "json_schema"] }).notNull(),
  schemaJson: text("schema_json", { mode: "json" }).$type<JsonSchema>(),
  changeReason: text("change_reason"),
  previousVersionId: text("previous_version_id"),
  createdById: text("created_by_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("memory_schema_versions_automation_version_idx").on(
    table.automationId,
    table.version,
  ),
]);

export const domainDefinitionVersions = sqliteTable("domain_definition_versions", {
  id: text("id").primaryKey(),
  automationId: text("automation_id")
    .notNull()
    .references(() => automations.id),
  version: integer("version").notNull(),
  kind: text("kind", {
    enum: ["generic", "user_defined", "predefined"],
  }).notNull(),
  packId: text("pack_id").notNull(),
  packVersion: text("pack_version").notNull().default("1.0.0"),
  packContractVersion: text("pack_contract_version").notNull().default("1.0"),
  packImplementationDigest: text("pack_implementation_digest").notNull().default("sha256:legacy"),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  memorySchemaVersion: integer("memory_schema_version").notNull(),
  reportSchemaJson: text("report_schema_json", { mode: "json" }).$type<JsonSchema>(),
  memoryUiSchemaJson: text("memory_ui_schema_json", { mode: "json" }).$type<MemoryUiSchema>(),
  promptFragment: text("prompt_fragment"),
  dataRequirementsJson: text("data_requirements_json", { mode: "json" })
    .$type<string[]>()
    .notNull(),
  evidenceRequirementsJson: text("evidence_requirements_json", { mode: "json" })
    .$type<EvidenceRequirement[]>()
    .notNull()
    .default(sql`'[]'`),
  evidenceQualityPolicyJson: text("evidence_quality_policy_json", { mode: "json" })
    .$type<EvidenceQualityPolicy>()
    .notNull()
    .default(sql`'{"contractVersion":"1.0","policyVersion":"safe-default-v1","actions":{"missingRequired":"data_insufficient","failedRequired":"data_insufficient","staleRequired":"data_insufficient","unknownFreshness":"data_insufficient","adapterRefMismatch":"fail"}}'`),
  evidenceQualityPolicyDigest: text("evidence_quality_policy_digest"),
  evidenceQualityEvaluatorVersion: text("evidence_quality_evaluator_version"),
  declarativePublicationPolicyJson: text("declarative_publication_policy_json", { mode: "json" })
    .$type<DeclarativePublicationPolicy>(),
  declarativePublicationPolicyDigest: text("declarative_publication_policy_digest"),
  declarativePublicationEvaluatorVersion: text("declarative_publication_evaluator_version"),
  publicationEvaluatorAuthorityJson: text("publication_evaluator_authority_json", { mode: "json" })
    .$type<DomainPublicationEvaluatorAuthority>(),
  validationRulesJson: text("validation_rules_json", { mode: "json" })
    .$type<DeclarativeValidationRule[]>()
    .notNull(),
  feedbackMappingsJson: text("feedback_mappings_json", { mode: "json" })
    .$type<DeclarativeFeedbackMapping[]>()
    .notNull()
    .default(sql`'[]'`),
  previousVersionId: text("previous_version_id"),
  createdById: text("created_by_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("domain_definition_versions_automation_version_idx").on(
    table.automationId,
    table.version,
  ),
  index("domain_definition_versions_pack_idx").on(table.packId),
]);

export const memoryRecords = sqliteTable("memory_records", {
  id: text("id").primaryKey(),
  automationId: text("automation_id")
    .notNull()
    .references(() => automations.id),
  namespace: text("namespace").notNull(),
  recordType: text("record_type").notNull(),
  recordKey: text("record_key"),
  label: text("label").notNull(),
  valueJson: text("value_json", { mode: "json" }).$type<JsonValue>().notNull(),
  managementState: text("management_state", {
    enum: [
      "tracking",
      "important",
      "in_progress",
      "blocked",
      "resolved",
      "ignored",
    ],
  }).notNull(),
  managementNote: text("management_note"),
  priority: integer("priority").notNull().default(50),
  tagsJson: text("tags_json", { mode: "json" }).$type<string[]>().notNull(),
  schemaVersion: integer("schema_version").notNull(),
  provenanceJson: text("provenance_json", { mode: "json" })
    .$type<MemoryProvenance>()
    .notNull(),
  effectiveAt: text("effective_at"),
  sourceRunId: text("source_run_id"),
  updatedBy: text("updated_by", { enum: ["user", "system"] }).notNull(),
  updatedById: text("updated_by_id").notNull(),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("memory_records_automation_priority_idx").on(
    table.automationId,
    table.managementState,
    table.priority,
  ),
  uniqueIndex("memory_records_identity_idx").on(
    table.automationId,
    table.namespace,
    table.recordType,
    table.recordKey,
  ).where(sql`${table.recordKey} IS NOT NULL`),
]);

export const memoryMutationProposals = sqliteTable("memory_mutation_proposals", {
  id: text("id").primaryKey(),
  automationId: text("automation_id")
    .notNull()
    .references(() => automations.id),
  proposalType: text("proposal_type", {
    enum: ["records", "schema_migration", "domain_change"],
  }).notNull(),
  status: text("status", {
    enum: ["pending", "applying", "approved", "rejected", "expired", "conflicted", "superseded"],
  }).notNull(),
  expectedRevision: integer("expected_revision").notNull(),
  expectedMemoryVersion: integer("expected_memory_version").notNull(),
  expectedSchemaVersion: integer("expected_schema_version").notNull(),
  operationsJson: text("operations_json", { mode: "json" })
    .$type<MemoryMutationOperation[]>()
    .notNull(),
  previewJson: text("preview_json", { mode: "json" })
    .$type<MemoryMutationPreview>()
    .notNull(),
  proposedDomainJson: text("proposed_domain_json", { mode: "json" })
    .$type<NonNullable<MemoryMutationProposal["proposedDomainDefinition"]>>(),
  source: text("source", {
    enum: ["user", "result_suggestion", "system"],
  }).notNull(),
  runId: text("run_id"),
  resultItemId: text("result_item_id"),
  feedbackJson: text("feedback_json", { mode: "json" }).$type<JsonValue>(),
  evidenceIdsJson: text("evidence_ids_json", { mode: "json" })
    .$type<string[]>()
    .notNull()
    .default(sql`'[]'`),
  proposedById: text("proposed_by_id").notNull(),
  resolvedById: text("resolved_by_id"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  resolvedAt: text("resolved_at"),
  expiresAt: text("expires_at").notNull().default(""),
  conflictReason: text("conflict_reason"),
  supersededBy: text("superseded_by"),
}, (table) => [
  index("memory_mutation_proposals_automation_status_idx").on(
    table.automationId,
    table.status,
    table.createdAt,
  ),
  uniqueIndex("memory_mutation_proposals_one_applying_idx")
    .on(table.automationId)
    .where(sql`${table.status} = 'applying'`),
  uniqueIndex("memory_mutation_proposals_result_candidate_idx")
    .on(table.runId, table.resultItemId, table.source)
    .where(sql`${table.source} = 'result_suggestion' AND ${table.runId} IS NOT NULL AND ${table.resultItemId} IS NOT NULL`),
]);

export const memoryRecordEvents = sqliteTable("memory_record_events", {
  id: text("id").primaryKey(),
  automationId: text("automation_id")
    .notNull()
    .references(() => automations.id),
  memoryRecordId: text("memory_record_id"),
  proposalId: text("proposal_id").references(() => memoryMutationProposals.id),
  eventType: text("event_type", {
    enum: [
      "create",
      "patch",
      "replace",
      "remove",
      "restore",
      "schema_migration",
      "domain_change",
    ],
  }).notNull(),
  beforeJson: text("before_json", { mode: "json" }).$type<MemoryRecord>(),
  afterJson: text("after_json", { mode: "json" }).$type<MemoryRecord>(),
  schemaVersion: integer("schema_version").notNull(),
  source: text("source", {
    enum: ["user", "result_suggestion", "system"],
  }).notNull(),
  actorId: text("actor_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("memory_record_events_automation_time_idx").on(
    table.automationId,
    table.createdAt,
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
  recordsJson: text("records_json", { mode: "json" }).$type<MemoryRecord[]>()
    .notNull()
    .default(sql`'[]'`),
  schemaVersion: integer("schema_version").notNull().default(1),
  domainDefinitionVersion: integer("domain_definition_version").notNull().default(1),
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
    enum: ["scheduled", "manual", "retry", "event", "webhook", "replay", "evaluation"],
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
  memorySchemaVersion: integer("memory_schema_version").notNull().default(1),
  domainDefinitionVersion: integer("domain_definition_version").notNull().default(1),
  evidenceSnapshotId: text("evidence_snapshot_id"),
  checkpointId: text("checkpoint_id"),
  runIntentId: text("run_intent_id"),
  triggerDefinitionId: text("trigger_definition_id").references(
    (): AnySQLiteColumn => automationTriggers.id,
  ),
  triggerVersionId: text("trigger_version_id").references(
    (): AnySQLiteColumn => scheduleTriggerDefinitionVersions.id,
  ),
  contextVariablesJson: text("context_variables_json", { mode: "json" })
    .$type<Record<string, JsonValue>>()
    .notNull()
    .default(sql`'{}'`),
  modelProfileJson: text("model_profile_json", { mode: "json" }).$type<ModelProfileRef>(),
  qualityPolicyRefJson: text("quality_policy_ref_json", { mode: "json" }).$type<QualityPolicyRef>(),
  publicationPolicyRefJson: text("publication_policy_ref_json", { mode: "json" }).$type<ExactPublicationPolicyRef>(),
  publicationPipelineRefJson: text("publication_pipeline_ref_json", { mode: "json" }).$type<PublicationPipelineRef>(),
  evidenceQualityDecisionJson: text("evidence_quality_decision_json", { mode: "json" }).$type<EvidenceQualityDecision>(),
  packId: text("pack_id").notNull().default("generic"),
  packVersion: text("pack_version").notNull().default("1.0.0"),
  packContractVersion: text("pack_contract_version").notNull().default("1.0"),
  packImplementationDigest: text("pack_implementation_digest").notNull().default("sha256:legacy"),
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
  provider: text("provider", { enum: ["openai", "codex_cli", "simulator"] }),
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

export const evidenceSnapshots = sqliteTable("evidence_snapshots", {
  id: text("id").primaryKey(),
  automationId: text("automation_id")
    .notNull()
    .references(() => automations.id),
  runId: text("run_id")
    .notNull()
    .references(() => executionRuns.id),
  domainDefinitionVersion: integer("domain_definition_version").notNull(),
  itemsJson: text("items_json", { mode: "json" }).$type<EvidenceItem[]>().notNull(),
  packRefJson: text("pack_ref_json", { mode: "json" }).$type<ExecutionCheckpoint["packRef"]>(),
  coverageJson: text("coverage_json", { mode: "json" }).$type<EvidenceCollectionCoverage>(),
  evidenceQualityDecisionJson: text("evidence_quality_decision_json", { mode: "json" }).$type<EvidenceQualityDecision>(),
  publicationPolicyRefJson: text("publication_policy_ref_json", { mode: "json" }).$type<ExactPublicationPolicyRef>(),
  publicationPipelineRefJson: text("publication_pipeline_ref_json", { mode: "json" }).$type<PublicationPipelineRef>(),
  capturedAt: text("captured_at").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("evidence_snapshots_run_idx").on(table.runId),
  index("evidence_snapshots_automation_time_idx").on(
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
  validationSummaryJson: text("validation_summary_json", { mode: "json" }).$type<ReportValidationSummary>(),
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
      "progress",
      "resolve",
      "block",
      "ignore",
      "note",
      "prompt_change",
      "feedback",
      "create",
      "patch",
      "remove",
      "approve_proposal",
    ],
  }).notNull(),
  valueJson: text("value_json", { mode: "json" }).$type<unknown>(),
  memoryEventId: text("memory_event_id").references(() => memoryEvents.id),
  actorId: text("actor_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("user_updates_automation_time_idx").on(table.automationId, table.createdAt),
]);

export const userUpdateMemoryRecordEvents = sqliteTable("user_update_memory_record_events", {
  userUpdateId: text("user_update_id")
    .notNull()
    .references(() => userUpdates.id),
  memoryRecordEventId: text("memory_record_event_id")
    .notNull()
    .references(() => memoryRecordEvents.id),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("user_update_memory_record_events_identity_idx").on(
    table.userUpdateId,
    table.memoryRecordEventId,
  ),
  index("user_update_memory_record_events_event_idx").on(table.memoryRecordEventId),
]);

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
  index("attention_items_automation_status_idx").on(table.automationId, table.status, table.createdAt),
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

export const schedulerTickObservations = sqliteTable("scheduler_tick_observations", {
  id: text("id").primaryKey(),
  scheduledAt: text("scheduled_at").notNull(),
  startedAt: text("started_at").notNull(),
  completedAt: text("completed_at").notNull(),
  runtime: text("runtime").$type<SchedulerTickRuntime>().notNull(),
  driverId: text("driver_id").notNull(),
  outcome: text("outcome", { enum: ["success", "failure"] }).notNull(),
  dispatched: integer("dispatched").notNull().default(0),
  reconciled: integer("reconciled").notNull().default(0),
  retriedDeliveries: integer("retried_deliveries").notNull().default(0),
  consumed: integer("consumed").notNull().default(0),
  errorCode: text("error_code"),
}, (table) => [
  index("scheduler_tick_observations_latest_idx").on(table.completedAt, table.id),
  check("scheduler_tick_observations_runtime_check", sql`${table.runtime} IN ('cloudflare_scheduled', 'self_host_internal')`),
  check("scheduler_tick_observations_outcome_check", sql`${table.outcome} IN ('success', 'failure')`),
  check("scheduler_tick_observations_counts_check", sql`${table.dispatched} >= 0 AND ${table.reconciled} >= 0 AND ${table.retriedDeliveries} >= 0 AND ${table.consumed} >= 0`),
  check("scheduler_tick_observations_driver_check", sql`length(${table.driverId}) BETWEEN 1 AND 64`),
  check("scheduler_tick_observations_error_check", sql`${table.errorCode} IS NULL OR length(${table.errorCode}) BETWEEN 1 AND 64`),
]);

export const automationTriggers = sqliteTable("automation_triggers", {
  id: text("id").primaryKey(),
  automationId: text("automation_id").notNull().references(() => automations.id),
  triggerType: text("trigger_type", { enum: ["schedule", "event", "webhook"] }).notNull(),
  name: text("name").notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  isCompatibilityPrimary: integer("is_compatibility_primary", { mode: "boolean" }).notNull().default(false),
  activeVersionId: text("active_version_id").references(
    (): AnySQLiteColumn => scheduleTriggerDefinitionVersions.id,
  ),
  nextRunAt: text("next_run_at"),
  revision: integer("revision").notNull().default(1),
  missedRunPolicy: text("missed_run_policy", { enum: ["skip", "run_once", "catch_up"] }).notNull().default("run_once"),
  configJson: text("config_json", { mode: "json" }).$type<Record<string, JsonValue>>().notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("automation_triggers_automation_enabled_idx").on(table.automationId, table.enabled),
  index("automation_triggers_due_idx").on(table.triggerType, table.enabled, table.nextRunAt),
  uniqueIndex("automation_triggers_compatibility_primary_idx")
    .on(table.automationId)
    .where(sql`${table.isCompatibilityPrimary} = 1`),
]);

export const scheduleTriggerDefinitionVersions = sqliteTable("schedule_trigger_definition_versions", {
  id: text("id").primaryKey(),
  triggerId: text("trigger_id").notNull().references(
    (): AnySQLiteColumn => automationTriggers.id,
  ),
  version: integer("version").notNull(),
  previousVersionId: text("previous_version_id").references(
    (): AnySQLiteColumn => scheduleTriggerDefinitionVersions.id,
  ),
  createdById: text("created_by_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  changeReason: text("change_reason").notNull(),
  label: text("label").notNull(),
  scheduleKind: text("schedule_kind", {
    enum: ["daily", "weekdays", "weekly", "monthly_last_day"],
  }).notNull(),
  time: text("time").notNull(),
  timezone: text("timezone").notNull(),
  weekdaysJson: text("weekdays_json", { mode: "json" }).$type<number[]>().notNull(),
  holidayPolicy: text("holiday_policy", { enum: ["run", "skip"] }).notNull(),
  holidaysJson: text("holidays_json", { mode: "json" }).$type<string[]>().notNull(),
  missedRunPolicy: text("missed_run_policy", { enum: ["skip", "run_once", "catch_up"] }).notNull(),
  contextVariablesJson: text("context_variables_json", { mode: "json" })
    .$type<ScheduleTriggerDefinitionVersion["contextVariables"]>()
    .notNull(),
  calendarRef: text("calendar_ref"),
  promptCompilerVersion: text("prompt_compiler_version")
    .notNull()
    .default("schedio-prompt-compiler-v3"),
  compilerBaseContractJson: text("compiler_base_contract_json", { mode: "json" })
    .$type<NonNullable<ExecutionInput["compilerBaseContract"]>>(),
  compilerBaseFingerprint: text("compiler_base_fingerprint"),
}, (table) => [
  uniqueIndex("schedule_trigger_versions_trigger_version_idx").on(table.triggerId, table.version),
  index("schedule_trigger_versions_trigger_created_idx").on(table.triggerId, table.createdAt),
]);

export const runIntents = sqliteTable("run_intents", {
  id: text("id").primaryKey(),
  automationId: text("automation_id").notNull().references(() => automations.id),
  triggerDefinitionId: text("trigger_definition_id").references(() => automationTriggers.id),
  triggerVersionId: text("trigger_version_id").references(() => scheduleTriggerDefinitionVersions.id),
  triggerType: text("trigger_type", { enum: ["schedule", "event", "webhook", "manual", "replay", "evaluation"] }).notNull(),
  scheduledFor: text("scheduled_for"),
  idempotencyKey: text("idempotency_key").notNull(),
  status: text("status", { enum: ["pending", "materialized", "failed", "superseded"] }).notNull(),
  missedRunPolicy: text("missed_run_policy", { enum: ["skip", "run_once", "catch_up"] }).notNull().default("run_once"),
  payloadJson: text("payload_json", { mode: "json" }).$type<Record<string, string>>().notNull(),
  contextVariablesJson: text("context_variables_json", { mode: "json" })
    .$type<Record<string, JsonValue>>()
    .notNull()
    .default(sql`'{}'`),
  promptVersionId: text("prompt_version_id").references(() => promptVersions.id),
  promptCompilerVersion: text("prompt_compiler_version"),
  memorySnapshotId: text("memory_snapshot_id").references(() => memorySnapshots.id),
  memorySchemaVersionId: text("memory_schema_version_id").references(() => memorySchemaVersions.id),
  memorySchemaVersion: integer("memory_schema_version"),
  domainDefinitionVersionId: text("domain_definition_version_id").references(() => domainDefinitionVersions.id),
  domainDefinitionVersion: integer("domain_definition_version"),
  packRefJson: text("pack_ref_json", { mode: "json" }).$type<ExecutionCheckpoint["packRef"]>(),
  evidenceRequirementsJson: text("evidence_requirements_json", { mode: "json" })
    .$type<EvidenceRequirement[]>()
    .notNull()
    .default(sql`'[]'`),
  evidenceAdapterRefsJson: text("evidence_adapter_refs_json", { mode: "json" })
    .$type<EvidenceAdapterRef[]>()
    .notNull()
    .default(sql`'[]'`),
  modelProfileJson: text("model_profile_json", { mode: "json" }).$type<ModelProfileRef>(),
  resultSchemaRefJson: text("result_schema_ref_json", { mode: "json" }).$type<ResultSchemaRef>(),
  resultValidatorVersion: text("result_validator_version"),
  qualityPolicyRefJson: text("quality_policy_ref_json", { mode: "json" }).$type<QualityPolicyRef>(),
  publicationPolicyRefJson: text("publication_policy_ref_json", { mode: "json" }).$type<ExactPublicationPolicyRef>(),
  publicationPipelineRefJson: text("publication_pipeline_ref_json", { mode: "json" }).$type<PublicationPipelineRef>(),
  evidenceQualityDecisionJson: text("evidence_quality_decision_json", { mode: "json" }).$type<EvidenceQualityDecision>(),
  executionInputJson: text("execution_input_json", { mode: "json" }).$type<ExecutionInput>(),
  compilerBaseContractJson: text("compiler_base_contract_json", { mode: "json" })
    .$type<NonNullable<ExecutionInput["compilerBaseContract"]>>(),
  compilerBaseFingerprint: text("compiler_base_fingerprint"),
  compilerDerivationJson: text("compiler_derivation_json", { mode: "json" })
    .$type<NonNullable<ExecutionInput["compilerDerivation"]>>(),
  compilerDerivationFingerprint: text("compiler_derivation_fingerprint"),
  evidenceItemsJson: text("evidence_items_json", { mode: "json" })
    .$type<EvidenceItem[]>()
    .notNull()
    .default(sql`'[]'`),
  evidenceCoverageJson: text("evidence_coverage_json", { mode: "json" }).$type<EvidenceCollectionCoverage>(),
  compiledPrompt: text("compiled_prompt"),
  inputHash: text("input_hash"),
  runId: text("run_id"),
  errorCode: text("error_code"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  materializedAt: text("materialized_at"),
}, (table) => [
  uniqueIndex("run_intents_idempotency_idx").on(table.idempotencyKey),
  index("run_intents_status_time_idx").on(table.status, table.createdAt),
]);

export const executionCheckpoints = sqliteTable("execution_checkpoints", {
  id: text("id").primaryKey(),
  runId: text("run_id").notNull().references(() => executionRuns.id),
  automationId: text("automation_id").notNull().references(() => automations.id),
  runIntentId: text("run_intent_id").references(() => runIntents.id),
  triggerId: text("trigger_id").references(() => automationTriggers.id),
  triggerVersionId: text("trigger_version_id").references(() => scheduleTriggerDefinitionVersions.id),
  scheduledFor: text("scheduled_for"),
  contextVariablesJson: text("context_variables_json", { mode: "json" })
    .$type<Record<string, JsonValue>>()
    .notNull()
    .default(sql`'{}'`),
  promptVersionId: text("prompt_version_id").notNull(),
  promptCompilerVersion: text("prompt_compiler_version").notNull(),
  memorySnapshotId: text("memory_snapshot_id").notNull(),
  memorySchemaVersion: integer("memory_schema_version").notNull(),
  domainDefinitionVersion: integer("domain_definition_version").notNull(),
  packRefJson: text("pack_ref_json", { mode: "json" }).$type<ExecutionCheckpoint["packRef"]>().notNull(),
  evidenceRequirementsJson: text("evidence_requirements_json", { mode: "json" })
    .$type<EvidenceRequirement[]>()
    .notNull()
    .default(sql`'[]'`),
  evidenceAdapterRefsJson: text("evidence_adapter_refs_json", { mode: "json" })
    .$type<EvidenceAdapterRef[]>()
    .notNull()
    .default(sql`'[]'`),
  evidenceSnapshotId: text("evidence_snapshot_id").notNull(),
  resultValidatorVersion: text("result_validator_version").notNull(),
  model: text("model").notNull(),
  modelProfileJson: text("model_profile_json", { mode: "json" }).$type<ModelProfileRef>(),
  resultSchemaRefJson: text("result_schema_ref_json", { mode: "json" }).$type<ResultSchemaRef>(),
  qualityPolicyRefJson: text("quality_policy_ref_json", { mode: "json" }).$type<QualityPolicyRef>(),
  publicationPolicyRefJson: text("publication_policy_ref_json", { mode: "json" }).$type<ExactPublicationPolicyRef>(),
  publicationPipelineRefJson: text("publication_pipeline_ref_json", { mode: "json" }).$type<PublicationPipelineRef>(),
  evidenceQualityDecisionJson: text("evidence_quality_decision_json", { mode: "json" }).$type<EvidenceQualityDecision>(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("execution_checkpoints_run_idx").on(table.runId),
  index("execution_checkpoints_automation_time_idx").on(table.automationId, table.createdAt),
]);

export const replayScenarios = sqliteTable("replay_scenarios", {
  id: text("id").primaryKey(),
  automationId: text("automation_id").notNull().references(() => automations.id),
  sourceRunId: text("source_run_id").notNull().references(() => executionRuns.id),
  resultRunId: text("result_run_id").references(() => executionRuns.id),
  mode: text("mode", { enum: ["same_evidence", "refresh_evidence"] }).notNull(),
  name: text("name").notNull(),
  variableOverridesJson: text("variable_overrides_json", { mode: "json" }).$type<Record<string, string>>().notNull(),
  status: text("status", { enum: ["queued", "completed", "failed"] }).notNull(),
  comparisonJson: text("comparison_json", { mode: "json" }).$type<JsonValue>(),
  createdById: text("created_by_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  completedAt: text("completed_at"),
}, (table) => [
  index("replay_scenarios_automation_time_idx").on(table.automationId, table.createdAt),
]);

export const deliveryTargets = sqliteTable("delivery_targets", {
  id: text("id").primaryKey(),
  automationId: text("automation_id").notNull().references(() => automations.id),
  channel: text("channel", { enum: ["in_app", "webhook", "email", "slack", "notion"] }).notNull(),
  name: text("name").notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  configJson: text("config_json", { mode: "json" }).$type<DeliveryTarget["config"]>().notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  index("delivery_targets_automation_enabled_idx").on(table.automationId, table.enabled),
]);

export const deliveryAttempts = sqliteTable("delivery_attempts", {
  id: text("id").primaryKey(),
  targetId: text("target_id").notNull().references(() => deliveryTargets.id),
  runId: text("run_id").notNull().references(() => executionRuns.id),
  status: text("status", { enum: ["pending", "succeeded", "retrying", "failed", "unsupported"] }).notNull(),
  attempt: integer("attempt").notNull().default(1),
  idempotencyKey: text("idempotency_key").notNull(),
  responseCode: integer("response_code"),
  errorCode: text("error_code"),
  nextAttemptAt: text("next_attempt_at"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  completedAt: text("completed_at"),
}, (table) => [
  uniqueIndex("delivery_attempts_idempotency_idx").on(table.idempotencyKey),
  index("delivery_attempts_retry_idx").on(table.status, table.nextAttemptAt),
]);

export const evaluationSuites = sqliteTable("evaluation_suites", {
  id: text("id").primaryKey(),
  automationId: text("automation_id").notNull().references(() => automations.id),
  name: text("name").notNull(),
  version: integer("version").notNull(),
  fixturesJson: text("fixtures_json", { mode: "json" }).$type<EvaluationFixture[]>().notNull(),
  createdById: text("created_by_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
}, (table) => [
  uniqueIndex("evaluation_suites_automation_name_version_idx").on(table.automationId, table.name, table.version),
]);

export const evaluationRuns = sqliteTable("evaluation_runs", {
  id: text("id").primaryKey(),
  suiteId: text("suite_id").notNull().references(() => evaluationSuites.id),
  status: text("status", { enum: ["running", "completed", "failed"] }).notNull(),
  evaluatorVersion: text("evaluator_version").notNull(),
  model: text("model").notNull(),
  promptVersion: integer("prompt_version").notNull(),
  resultsJson: text("results_json", { mode: "json" }).$type<JsonValue>().notNull(),
  regressionCount: integer("regression_count").notNull().default(0),
  startedAt: text("started_at").notNull(),
  completedAt: text("completed_at"),
}, (table) => [
  index("evaluation_runs_suite_time_idx").on(table.suiteId, table.startedAt),
]);

export const dataLifecycleJobs = sqliteTable("data_lifecycle_jobs", {
  id: text("id").primaryKey(),
  workspaceId: text("workspace_id").notNull(),
  ownerId: text("owner_id").notNull(),
  automationId: text("automation_id"),
  jobType: text("job_type", { enum: ["automation_export", "r2_delete"] }).notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  status: text("status", { enum: ["pending", "running", "succeeded", "failed"] }).notNull(),
  payloadJson: text("payload_json", { mode: "json" }).$type<Record<string, JsonValue>>().notNull(),
  resultRef: text("result_ref"),
  contentHash: text("content_hash"),
  attempts: integer("attempts").notNull().default(0),
  availableAt: text("available_at").notNull(),
  errorCode: text("error_code"),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  startedAt: text("started_at"),
  completedAt: text("completed_at"),
}, (table) => [
  index("data_lifecycle_jobs_owner_time_idx").on(table.ownerId, table.workspaceId, table.createdAt),
  index("data_lifecycle_jobs_queue_idx").on(table.status, table.availableAt),
  uniqueIndex("data_lifecycle_jobs_idempotency_idx").on(table.idempotencyKey),
]);

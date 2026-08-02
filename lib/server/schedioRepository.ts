import {
  and,
  asc,
  desc,
  eq,
  gte,
  gt,
  inArray,
  lt,
  ne,
  or,
} from "drizzle-orm";
import { getD1, getDb } from "@/db";
import {
  attentionItems,
  automations,
  automationTriggers,
  executionRuns,
  memoryMutationProposals,
  operationEvents,
  promptVersions,
  resultArtifacts,
  runIntents,
  scheduleTriggerDefinitionVersions,
  userUpdateMemoryRecordEvents,
  userUpdates,
} from "@/db/schema";
import {
  DASHBOARD_ATTENTION_CAP,
  dashboardEvidenceStates,
  dashboardOccurrenceStatus,
  expectedOccurrenceIdentity,
  projectBoundedDashboardItems,
  projectDashboardPendingApprovals,
  resolveDashboardDateRange,
} from "@/lib/occurrenceShell";
import { encodeRunCursor } from "@/lib/runCursor";
import {
  compilePrompt,
  compileScheduleTriggerPreviews,
  PROMPT_COMPILER_VERSION,
} from "@/lib/promptCompiler";
import {
  ACTIVATE_INSERTED_PROMPT_VERSION_SQL,
  INSERT_PROMPT_CHANGE_AUDIT_IF_ACTIVATED_SQL,
  INSERT_PROMPT_VERSION_IF_CURRENT_SQL,
} from "@/lib/promptVersionCas";
import {
  canonicalPromptJson,
  PromptDataSerializationError,
} from "@/lib/promptSerialization";
import {
  assertCreateCompilerPreviewParity,
  buildCreateCompilerPreview,
  CompilerPreviewContractError,
  fingerprintNormalizedCreateInput,
  snapshotCreateCompilerPreview,
} from "@/lib/compilerPreviewContract";
import { canonicalizeCalendarProviderReference } from "@/lib/domainRegistry";
import { adaptValidationSummary } from "@/lib/resultIntegrity";
import { adaptStoredStructuredResult } from "@/lib/resultSchema";
import { adaptStoredEvidenceCollectionCoverage } from "@/lib/adapterObservability";
import {
  calculateNextRunAt,
  previewScheduleTriggers,
  scheduleLabelFor,
} from "@/lib/schedule";
import type { RequestActor } from "@/lib/server/auth";
import { AppError } from "@/lib/server/errors";
import {
  draftInitialMemoryKernel,
  initialMemoryKernelStatements,
  loadMemoryKernel,
  mapMemoryMutationProposal,
} from "@/lib/server/memoryKernelRepository";
import type {
  AttentionItem,
  Automation,
  AutomationCreateCompilerPreview,
  CreateAutomationDraftInput,
  AutomationPreviewInput,
  AutomationStatus,
  AutomationWorkspacePayload,
  CreateAutomationInput,
  DashboardPayload,
  DashboardDateRange,
  DashboardOccurrence,
  ExecutionRun,
  PromptVersion,
  UserUpdate,
  UpdateAutomationInput,
} from "@/types/automation";
import type { EvidenceCollectionCoverage } from "@/types/domain";
import type { TriggerDefinition } from "@/types/platform";

export function createId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

/** Keeps historical coverage compatibility inside the repository boundary. */
export function mapEvidenceCollectionCoverage(
  coverage: EvidenceCollectionCoverage | null | undefined,
) {
  return adaptStoredEvidenceCollectionCoverage(coverage);
}

export function mapAutomation(row: typeof automations.$inferSelect): Automation {
  return {
    id: row.id,
    workspaceId: row.workspaceId,
    name: row.name,
    description: row.description,
    scheduleLabel: row.scheduleLabel,
    scheduleKind: row.scheduleKind,
    weekdays: row.weekdaysJson,
    time: row.time,
    timezone: row.timezone,
    holidayPolicy: row.holidayPolicy,
    holidays: row.holidaysJson,
    owner: row.owner,
    model: row.model,
    outputTemplate: row.outputTemplate,
    status: row.status,
    promptVersion: row.promptVersion,
    memoryVersion: row.memoryVersion,
    domainPackId: row.domainPackId,
    domainDefinitionVersion: row.domainDefinitionVersion,
    memorySchemaVersion: row.memorySchemaVersion,
    revision: row.revision,
    nextRunAt: row.nextRunAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function mapPromptVersion(
  row: typeof promptVersions.$inferSelect,
): PromptVersion {
  return {
    id: row.id,
    automationId: row.automationId,
    version: row.version,
    instruction: row.instruction,
    outputInstruction: row.outputInstruction,
    changeReason: row.changeReason ?? undefined,
    previousVersionId: row.previousVersionId ?? undefined,
    createdBy: row.createdBy,
    createdById: row.createdById,
    createdAt: row.createdAt,
  };
}

export function mapAttentionItem(
  row: typeof attentionItems.$inferSelect,
): AttentionItem {
  return {
    id: row.id,
    automationId: row.automationId ?? undefined,
    runId: row.runId ?? undefined,
    type: row.type,
    title: row.title,
    description: row.description,
    status: row.status,
    errorStage: row.errorStage ?? undefined,
    errorCode: row.errorCode ?? undefined,
    retryable: row.retryable,
    recoveryAction: row.recoveryAction,
    dedupeKey: row.dedupeKey,
    lastSuccessAt: row.lastSuccessAt ?? undefined,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt ?? undefined,
  };
}

export function mapRun(
  row: typeof executionRuns.$inferSelect,
  artifact?: Omit<typeof resultArtifacts.$inferSelect, "rawOutput">,
  artifactId = artifact?.id,
): ExecutionRun {
  const storedArtifact = artifact
    ? adaptStoredStructuredResult(artifact.structuredResultJson)
    : undefined;
  return {
    id: row.id,
    automationId: row.automationId,
    trigger: row.trigger,
    status: row.status,
    promptVersion: row.promptVersion,
    promptVersionId: row.promptVersionId,
    memoryVersion: row.memoryVersion,
    memorySnapshotId: row.memorySnapshotId,
    memorySchemaVersion: row.memorySchemaVersion,
    domainDefinitionVersion: row.domainDefinitionVersion,
    evidenceSnapshotId: row.evidenceSnapshotId ?? undefined,
    checkpointId: row.checkpointId ?? undefined,
    runIntentId: row.runIntentId ?? undefined,
    triggerDefinitionId: row.triggerDefinitionId ?? undefined,
    triggerVersionId: row.triggerVersionId ?? undefined,
    contextVariables: row.contextVariablesJson,
    packRef: {
      id: row.packId,
      version: row.packVersion,
      contractVersion: row.packContractVersion as "1.0",
      implementationDigest: row.packImplementationDigest,
    },
    parentRunId: row.parentRunId ?? undefined,
    idempotencyKey: row.idempotencyKey,
    input: row.inputJson,
    inputHash: row.inputHash,
    compiledPrompt: row.compiledPrompt,
    scheduledFor: row.scheduledFor ?? undefined,
    availableAt: row.availableAt,
    startedAt: row.startedAt ?? undefined,
    completedAt: row.completedAt ?? undefined,
    durationMs: row.durationMs ?? undefined,
    provider: row.provider ?? undefined,
    model: row.model ?? undefined,
    usage: row.usageJson ?? undefined,
    attempt: row.attempt,
    maxAttempts: row.maxAttempts,
    leaseUntil: row.leaseUntil ?? undefined,
    heartbeatAt: row.heartbeatAt ?? undefined,
    cancelRequestedAt: row.cancelRequestedAt ?? undefined,
    artifactId,
    qualityPolicyRef: row.qualityPolicyRefJson ?? undefined,
    publicationPolicyRef: row.publicationPolicyRefJson ?? undefined,
    evidenceQualityDecision: row.evidenceQualityDecisionJson ?? undefined,
    errorStage: row.errorStage ?? undefined,
    errorCode: row.errorCode ?? undefined,
    errorMessage: row.errorMessage ?? undefined,
    retryable: row.retryable ?? undefined,
    recoveryAction: row.recoveryAction ?? undefined,
    createdAt: row.createdAt,
    artifact: artifact ? {
      id: artifact.id,
      runId: artifact.runId,
      // Raw output is available only through the separately authorized,
      // no-store artifact endpoint.
      rawOutput: undefined,
      rawOutputRef: artifact.rawOutputRef ?? undefined,
      rawOutputBytes: artifact.rawOutputBytes,
      structuredResult: storedArtifact!.result,
      normalizationStatus: artifact.normalizationStatus,
      rendererVersion: artifact.rendererVersion,
      validationSummary: adaptValidationSummary(artifact.validationSummaryJson),
      compatibility: storedArtifact!.compatibility,
      createdAt: artifact.createdAt,
    } : undefined,
  };
}

async function claimLegacyRows(actor: RequestActor) {
  // Legacy seed rows are only claimable by the explicit local-development
  // identity. A production user must never be able to adopt unowned data.
  if (actor.ownerId !== "local@schedio.dev") return;
  const d1 = getD1();
  const statements = [
    d1.prepare(
      "UPDATE automations SET owner_id = ?, workspace_id = ? WHERE owner_id = 'legacy'",
    ).bind(actor.ownerId, actor.workspaceId),
    d1.prepare(
      `UPDATE memory_items SET updated_by_id = ?
       WHERE updated_by_id = 'legacy'
       AND automation_id IN (
         SELECT id FROM automations WHERE owner_id = ? AND workspace_id = ?
       )`,
    ).bind(actor.ownerId, actor.ownerId, actor.workspaceId),
    d1.prepare(
      `UPDATE memory_events SET actor_id = ?
       WHERE actor_id = 'legacy'
       AND automation_id IN (
         SELECT id FROM automations WHERE owner_id = ? AND workspace_id = ?
       )`,
    ).bind(actor.ownerId, actor.ownerId, actor.workspaceId),
    d1.prepare(
      `UPDATE memory_snapshots SET created_by_id = ?
       WHERE created_by_id = 'legacy'
       AND automation_id IN (
         SELECT id FROM automations WHERE owner_id = ? AND workspace_id = ?
       )`,
    ).bind(actor.ownerId, actor.ownerId, actor.workspaceId),
    d1.prepare(
      `UPDATE memory_schema_versions SET created_by_id = ?
       WHERE created_by_id = 'legacy'
       AND automation_id IN (
         SELECT id FROM automations WHERE owner_id = ? AND workspace_id = ?
       )`,
    ).bind(actor.ownerId, actor.ownerId, actor.workspaceId),
    d1.prepare(
      `UPDATE domain_definition_versions SET created_by_id = ?
       WHERE created_by_id = 'legacy'
       AND automation_id IN (
         SELECT id FROM automations WHERE owner_id = ? AND workspace_id = ?
       )`,
    ).bind(actor.ownerId, actor.ownerId, actor.workspaceId),
    d1.prepare(
      `UPDATE memory_records
       SET updated_by_id = ?, provenance_json = json_set(provenance_json, '$.actorId', ?)
       WHERE updated_by_id = 'legacy'
       AND automation_id IN (
         SELECT id FROM automations WHERE owner_id = ? AND workspace_id = ?
       )`,
    ).bind(actor.ownerId, actor.ownerId, actor.ownerId, actor.workspaceId),
    d1.prepare(
      `UPDATE memory_record_events SET actor_id = ?
       WHERE actor_id = 'legacy'
       AND automation_id IN (
         SELECT id FROM automations WHERE owner_id = ? AND workspace_id = ?
       )`,
    ).bind(actor.ownerId, actor.ownerId, actor.workspaceId),
    d1.prepare(
      `UPDATE user_updates SET actor_id = ?
       WHERE actor_id = 'legacy'
       AND automation_id IN (
         SELECT id FROM automations WHERE owner_id = ? AND workspace_id = ?
       )`,
    ).bind(actor.ownerId, actor.ownerId, actor.workspaceId),
  ];
  await d1.batch(statements);
}

export async function assertOwnedAutomation(
  actor: RequestActor,
  automationId: string,
) {
  await claimLegacyRows(actor);
  const rows = await getDb()
    .select()
    .from(automations)
    .where(and(
      eq(automations.id, automationId),
      eq(automations.ownerId, actor.ownerId),
      eq(automations.workspaceId, actor.workspaceId),
    ))
    .limit(1);
  if (!rows[0]) {
    throw new AppError("AUTOMATION_NOT_FOUND", "자동화를 찾을 수 없습니다.", 404);
  }
  return rows[0];
}

export async function listAutomations(
  actor: RequestActor,
  status?: AutomationStatus,
) {
  await claimLegacyRows(actor);
  const filters = [
    eq(automations.ownerId, actor.ownerId),
    eq(automations.workspaceId, actor.workspaceId),
    status
      ? eq(automations.status, status)
      : ne(automations.status, "archived"),
  ];
  const rows = await getDb()
    .select()
    .from(automations)
    .where(and(...filters))
    .orderBy(asc(automations.nextRunAt), asc(automations.name));
  return rows.map(mapAutomation);
}

function scheduleInputs(input: CreateAutomationDraftInput) {
  return input.scheduleTriggers ?? [{
    label: "기본 일정",
    scheduleKind: input.scheduleKind,
    weekdays: input.weekdays,
    time: input.time,
    timezone: input.timezone,
    holidayPolicy: input.holidayPolicy,
    holidays: input.holidays,
    missedRunPolicy: "run_once" as const,
    contextVariables: {},
  }];
}

async function draftEntities(
  actor: RequestActor,
  input: CreateAutomationDraftInput,
  now: string,
  exactSchedulePreviews?: AutomationCreateCompilerPreview["scheduleTriggers"],
) {
  const automationId = createId("automation");
  const promptVersionId = createId("prompt");
  const scheduleTriggers = exactSchedulePreviews ?? previewScheduleTriggers(now, scheduleInputs(input));
  const primarySchedule = scheduleTriggers[0];
  const scheduleLabel = primarySchedule.scheduleLabel;
  const nextRunAt = primarySchedule.nextRunAt;
  const kernel = await draftInitialMemoryKernel({
    actor,
    automationId,
    createInput: input,
    now,
  });
  const automation: Automation = {
    id: automationId,
    workspaceId: actor.workspaceId,
    name: input.name,
    description: input.description,
    scheduleLabel,
    scheduleKind: input.scheduleKind,
    weekdays: input.weekdays ?? [],
    time: input.time,
    timezone: input.timezone,
    holidayPolicy: input.holidayPolicy,
    holidays: input.holidays ?? [],
    owner: actor.displayName,
    model: input.model,
    outputTemplate: input.outputTemplate,
    status: input.activate ? "active" : "paused",
    promptVersion: 1,
    memoryVersion: 1,
    domainPackId: kernel.domain.packId,
    domainDefinitionVersion: 1,
    memorySchemaVersion: 1,
    revision: 1,
    nextRunAt,
    createdAt: now,
    updatedAt: now,
  };
  const promptVersion: PromptVersion = {
    id: promptVersionId,
    automationId,
    version: 1,
    instruction: input.initialPromptInstruction,
    outputInstruction: input.initialOutputInstruction,
    changeReason: "초기 프롬프트 생성",
    createdBy: "user",
    createdById: actor.ownerId,
    createdAt: now,
  };
  const scheduleFinalPreviews = await compileScheduleTriggerPreviews({
    automation,
    promptVersion,
    memoryRecords: kernel.records,
    domainDefinition: kernel.domain,
    scheduleTriggers,
    capturedAt: now,
  });
  return {
    automation,
    promptVersion,
    items: kernel.legacyItems,
    snapshot: kernel.snapshot,
    kernel,
    scheduleTriggers,
    scheduleFinalPreviews,
    compiledPrompt: scheduleFinalPreviews[0].compiledPrompt,
  };
}

async function draftEntitiesForRequest(...args: Parameters<typeof draftEntities>) {
  try {
    return await draftEntities(...args);
  } catch (error) {
    if (error instanceof PromptDataSerializationError) {
      throw new AppError("PROMPT_DATA_INVALID", error.message, 400);
    }
    throw error;
  }
}

function normalizedCreateInputData(input: CreateAutomationInput | AutomationPreviewInput) {
  const normalized = { ...input } as Record<string, unknown>;
  delete normalized.compilerPreview;
  delete normalized.now;
  return JSON.parse(JSON.stringify(normalized)) as import("@/types/domain").JsonValue;
}

async function normalizedCreateInputFingerprint(input: CreateAutomationInput | AutomationPreviewInput) {
  return fingerprintNormalizedCreateInput(normalizedCreateInputData(input));
}

function detachedCompilerPreview(value: unknown, serverNow: Date): AutomationCreateCompilerPreview {
  try {
    return snapshotCreateCompilerPreview(value, serverNow);
  } catch (error) {
    if (error instanceof CompilerPreviewContractError) {
      throw new AppError(error.code, error.message, error.code === "COMPILER_PREVIEW_INVALID" ? 400 : 409);
    }
    if (error instanceof PromptDataSerializationError) {
      throw new AppError("COMPILER_PREVIEW_INVALID", error.message, 400);
    }
    throw error;
  }
}

async function assertCompilerPreviewParity(input: {
  submitted: AutomationCreateCompilerPreview;
  draft: Awaited<ReturnType<typeof draftEntities>>;
  normalizedCreateInput: import("@/types/domain").JsonValue;
  serverNow: Date;
}) {
  try {
    await assertCreateCompilerPreviewParity({
      submitted: input.submitted,
      normalizedCreateInput: input.normalizedCreateInput,
      regeneratedSchedules: input.draft.scheduleFinalPreviews,
      serverNow: input.serverNow,
    });
  } catch (error) {
    if (error instanceof CompilerPreviewContractError) {
      throw new AppError(error.code, error.message, 409);
    }
    throw error;
  }
}

function schedulePreviewWithoutCompilerFields(
  schedule: AutomationCreateCompilerPreview["scheduleTriggers"][number],
) {
  const schedulePreview = { ...schedule } as Record<string, unknown>;
  delete schedulePreview.compiledPrompt;
  delete schedulePreview.compilerInput;
  delete schedulePreview.compilerInputFingerprint;
  delete schedulePreview.promptCompilerVersion;
  delete schedulePreview.triggerPreviewId;
  return schedulePreview as import("@/types/domain").JsonValue;
}

export async function previewAutomation(
  actor: RequestActor,
  input: AutomationPreviewInput,
) {
  const now = input.now && !Number.isNaN(new Date(input.now).getTime())
    ? new Date(input.now).toISOString()
    : new Date().toISOString();
  const draft = await draftEntitiesForRequest(actor, input, now);
  const compilerPreview = await buildCreateCompilerPreview({
    capturedAt: now,
    normalizedCreateInput: normalizedCreateInputData(input),
    scheduleTriggers: draft.scheduleFinalPreviews,
  });
  return {
    nextRunAt: draft.automation.nextRunAt,
    scheduleTriggers: draft.scheduleFinalPreviews,
    compiledPrompt: draft.compiledPrompt,
    compilerPreview,
    scheduleLabel: draft.automation.scheduleLabel,
    domainDefinition: draft.kernel.domain,
    memorySchema: draft.kernel.schema,
    initialMemorySnapshot: draft.kernel.snapshot,
    validation: {
      valid: true,
      recordCount: draft.kernel.records.length,
      schemaMode: draft.kernel.schema.mode,
    },
  };
}

export async function createAutomation(
  actor: RequestActor,
  input: CreateAutomationInput,
) {
  const serverNow = new Date();
  const now = serverNow.toISOString();
  // Required public capability validation is complete before the first D1
  // handle is acquired. The caller timestamp is never a repository clock.
  const submittedCompilerPreview = detachedCompilerPreview(input.compilerPreview, serverNow);
  const compilerCapturedAt = submittedCompilerPreview.capturedAt;
  const expectedSchedules = previewScheduleTriggers(compilerCapturedAt, scheduleInputs(input));
  const submittedSchedules = submittedCompilerPreview.scheduleTriggers.map(schedulePreviewWithoutCompilerFields);
  const normalizedExpectedSchedules = JSON.parse(JSON.stringify(expectedSchedules)) as import("@/types/domain").JsonValue;
  if (canonicalPromptJson(normalizedExpectedSchedules) !== canonicalPromptJson(submittedSchedules)) {
    throw new AppError(
      "COMPILER_PREVIEW_MISMATCH",
      "미리보기의 일정 시각 또는 정규화 입력이 현재 요청과 일치하지 않습니다.",
      409,
    );
  }
  const draft = await draftEntitiesForRequest(
    actor,
    input,
    compilerCapturedAt,
    submittedCompilerPreview.scheduleTriggers,
  );
  const createInputFingerprint = await normalizedCreateInputFingerprint(input);
  await assertCompilerPreviewParity({
    submitted: submittedCompilerPreview,
    draft,
    normalizedCreateInput: normalizedCreateInputData(input),
    serverNow,
  });
  const { automation, promptVersion, kernel } = draft;
  const d1 = getD1();
  const statements: D1PreparedStatement[] = [
    d1.prepare(
      `INSERT INTO automations (
        id, workspace_id, owner_id, name, description, schedule_label,
        schedule_kind, weekdays_json, time, timezone, holiday_policy,
        holidays_json, owner, model, output_template, status, prompt_version,
        memory_version, domain_pack_id, domain_definition_version,
        memory_schema_version, revision, legacy_next_run_at, next_run_at,
        created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(
      automation.id,
      actor.workspaceId,
      actor.ownerId,
      automation.name,
      automation.description,
      automation.scheduleLabel,
      automation.scheduleKind,
      JSON.stringify(automation.weekdays),
      automation.time,
      automation.timezone,
      automation.holidayPolicy,
      JSON.stringify(automation.holidays),
      automation.owner,
      automation.model,
      automation.outputTemplate,
      automation.status,
      1,
      1,
      automation.domainPackId,
      automation.domainDefinitionVersion,
      automation.memorySchemaVersion,
      1,
      automation.nextRunAt,
      automation.nextRunAt,
      now,
      now,
    ),
    d1.prepare(
      `INSERT INTO prompt_versions (
        id, automation_id, version, instruction, output_instruction,
        change_reason, previous_version_id, created_by, created_by_id, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    ).bind(
      promptVersion.id,
      automation.id,
      1,
      promptVersion.instruction,
      promptVersion.outputInstruction,
      promptVersion.changeReason ?? null,
      null,
      "user",
      actor.ownerId,
      now,
    ),
  ];
  for (const [scheduleIndex, schedule] of draft.scheduleTriggers.entries()) {
    const compilerBase = draft.scheduleFinalPreviews[scheduleIndex];
    const triggerId = createId("trigger");
    const versionId = createId("schedule-version");
    const config = {
      scheduleKind: schedule.scheduleKind,
      weekdays: schedule.weekdays,
      time: schedule.time,
      timezone: schedule.timezone,
      holidayPolicy: schedule.holidayPolicy,
      holidays: schedule.holidays,
      contextVariables: schedule.contextVariables,
      ...(schedule.calendarRef ? { calendarRef: schedule.calendarRef } : {}),
    };
    statements.push(
      d1.prepare(
        `INSERT INTO automation_triggers (
          id, automation_id, trigger_type, name, enabled, is_compatibility_primary, active_version_id,
          next_run_at, revision, missed_run_policy, config_json, created_at, updated_at
        ) VALUES (?, ?, 'schedule', ?, 1, ?, ?, ?, 1, ?, ?, ?, ?)`,
      ).bind(
        triggerId,
        automation.id,
        schedule.label,
        scheduleIndex === 0,
        versionId,
        schedule.nextRunAt,
        schedule.missedRunPolicy,
        JSON.stringify(config),
        now,
        now,
      ),
      d1.prepare(
        `INSERT INTO schedule_trigger_definition_versions (
          id, trigger_id, version, previous_version_id, created_by_id, created_at,
          change_reason, label, schedule_kind, time, timezone, weekdays_json,
          holiday_policy, holidays_json, missed_run_policy,
          context_variables_json, calendar_ref, prompt_compiler_version,
          compiler_base_contract_json, compiler_base_fingerprint
        ) VALUES (?, ?, 1, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        versionId,
        triggerId,
        actor.ownerId,
        now,
        schedule.changeReason ?? "초기 일정 생성",
        schedule.label,
        schedule.scheduleKind,
        schedule.time,
        schedule.timezone,
        JSON.stringify(schedule.weekdays),
        schedule.holidayPolicy,
        JSON.stringify(schedule.holidays),
        schedule.missedRunPolicy,
        JSON.stringify(schedule.contextVariables),
        schedule.calendarRef ?? null,
        PROMPT_COMPILER_VERSION,
        JSON.stringify(compilerBase.compilerInput),
        compilerBase.compilerInputFingerprint,
      ),
    );
  }
  statements.push(...initialMemoryKernelStatements(d1, kernel));
  statements.push(
    d1.prepare(
      `INSERT INTO operation_events (
        id, workspace_id, owner_id, automation_id, run_id, event_type,
        outcome, duration_ms, metadata_json, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    ).bind(
      createId("operation"),
      actor.workspaceId,
      actor.ownerId,
      automation.id,
      null,
      "automation_created",
      "success",
      null,
      JSON.stringify({
        status: automation.status,
        compilerPreviewFingerprint: createInputFingerprint,
        primaryCompilerInputFingerprint: submittedCompilerPreview.scheduleTriggers[0].compilerInputFingerprint,
        compilerPreview: submittedCompilerPreview,
      }),
      now,
    ),
  );
  await d1.batch(statements);
  return getAutomationWorkspace(actor, automation.id);
}

/**
 * Explicit in-process compatibility adapter for historical fixtures/imports.
 * Public HTTP never calls this path and always requires the echoed preview.
 */
export async function createAutomationFromHistoricalInput(
  actor: RequestActor,
  input: CreateAutomationDraftInput,
) {
  const preview = await previewAutomation(actor, input);
  return createAutomation(actor, { ...input, compilerPreview: preview.compilerPreview });
}

export async function updateAutomation(
  actor: RequestActor,
  automationId: string,
  input: UpdateAutomationInput,
) {
  const currentRow = await assertOwnedAutomation(actor, automationId);
  if (currentRow.revision !== input.expectedRevision) {
    throw new AppError(
      "VERSION_CONFLICT",
      "다른 화면에서 자동화가 변경되었습니다. 새로고침 후 다시 시도하세요.",
      409,
    );
  }
  const current = mapAutomation(currentRow);
  const scheduleKind = input.scheduleKind ?? current.scheduleKind;
  const weekdays = input.weekdays ?? current.weekdays;
  const time = input.time ?? current.time;
  const timezone = input.timezone ?? current.timezone;
  const holidayPolicy = input.holidayPolicy ?? current.holidayPolicy;
  const holidays = input.holidays ?? current.holidays;
  const status = input.status ?? current.status;
  const now = new Date().toISOString();
  const primaryRows = await getDb().select({
    trigger: automationTriggers,
    version: scheduleTriggerDefinitionVersions,
  }).from(automationTriggers)
    .innerJoin(
      scheduleTriggerDefinitionVersions,
      eq(automationTriggers.activeVersionId, scheduleTriggerDefinitionVersions.id),
    )
    .where(and(
      eq(automationTriggers.automationId, automationId),
      eq(automationTriggers.triggerType, "schedule"),
      eq(automationTriggers.isCompatibilityPrimary, true),
    ))
    .limit(1);
  const primary = primaryRows[0];
  if (!primary) {
    throw new AppError("TRIGGER_VERSION_MISSING", "기본 일정 버전을 찾을 수 없습니다.", 409);
  }
  let nextRunAt: string;
  let canonicalCalendarRef: string | undefined;
  try {
    canonicalCalendarRef = primary.version.calendarRef
      ? canonicalizeCalendarProviderReference(primary.version.calendarRef)
      : undefined;
    nextRunAt = calculateNextRunAt(now, {
      scheduleKind,
      weekdays,
      time,
      timezone,
      holidayPolicy,
      holidays,
      calendarRef: canonicalCalendarRef,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "INVALID_SCHEDULE";
    throw new AppError(
      "VALIDATION_ERROR",
      `일정 설정이 올바르지 않습니다: ${reason}`,
      400,
    );
  }
  const scheduleChanged = [
    input.scheduleKind,
    input.weekdays,
    input.time,
    input.timezone,
    input.holidayPolicy,
    input.holidays,
  ].some((value) => value !== undefined);
  const automationUpdate = getD1().prepare(
    `UPDATE automations SET
      name = ?, description = ?, schedule_label = ?, schedule_kind = ?,
      weekdays_json = ?, time = ?, timezone = ?, holiday_policy = ?,
      holidays_json = ?, model = ?, output_template = ?, status = ?,
      legacy_next_run_at = ?, next_run_at = ?, revision = revision + 1,
      updated_at = ?
     WHERE id = ? AND owner_id = ? AND workspace_id = ? AND revision = ?`,
  ).bind(
    input.name?.trim() || current.name,
    input.description?.trim() ?? current.description,
    scheduleLabelFor(scheduleKind, weekdays),
    scheduleKind,
    JSON.stringify(weekdays),
    time,
    timezone,
    holidayPolicy,
    JSON.stringify(holidays),
    input.model?.trim() || current.model,
    input.outputTemplate ?? current.outputTemplate,
    status,
    nextRunAt,
    nextRunAt,
    now,
    automationId,
    actor.ownerId,
    actor.workspaceId,
    input.expectedRevision,
  );
  let automationChanges = 0;
  if (scheduleChanged) {
    const versionId = createId("schedule-version");
    const config = {
      scheduleKind,
      weekdays,
      time,
      timezone,
      holidayPolicy,
      holidays,
      contextVariables: primary.version.contextVariablesJson,
      ...(canonicalCalendarRef ? { calendarRef: canonicalCalendarRef } : {}),
    };
    const d1 = getD1();
    const results = await d1.batch([
      d1.prepare(
        `INSERT INTO schedule_trigger_definition_versions (
          id, trigger_id, version, previous_version_id, created_by_id, created_at,
          change_reason, label, schedule_kind, time, timezone, weekdays_json,
          holiday_policy, holidays_json, missed_run_policy,
          context_variables_json, calendar_ref
        )
        SELECT ?, trigger.id, ?, trigger.active_version_id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        FROM automation_triggers AS trigger
        WHERE trigger.id = ? AND trigger.automation_id = ? AND trigger.revision = ?
          AND trigger.active_version_id = ?
          AND EXISTS (
            SELECT 1 FROM automations
            WHERE id = ? AND owner_id = ? AND workspace_id = ? AND revision = ?
          )`,
      ).bind(
        versionId,
        primary.version.version + 1,
        actor.ownerId,
        now,
        "호환 자동화 설정에서 일정 변경",
        primary.version.label,
        scheduleKind,
        time,
        timezone,
        JSON.stringify(weekdays),
        holidayPolicy,
        JSON.stringify(holidays),
        primary.version.missedRunPolicy,
        JSON.stringify(primary.version.contextVariablesJson),
        canonicalCalendarRef ?? null,
        primary.trigger.id,
        automationId,
        primary.trigger.revision,
        primary.version.id,
        automationId,
        actor.ownerId,
        actor.workspaceId,
        input.expectedRevision,
      ),
      d1.prepare(
        `UPDATE automation_triggers
         SET active_version_id = ?, next_run_at = ?, config_json = ?,
             revision = revision + 1, updated_at = ?
         WHERE id = ? AND automation_id = ? AND is_compatibility_primary = 1
           AND revision = ? AND active_version_id = ?`,
      ).bind(
        versionId,
        nextRunAt,
        JSON.stringify(config),
        now,
        primary.trigger.id,
        automationId,
        primary.trigger.revision,
        primary.version.id,
      ),
      automationUpdate,
    ]);
    if (results.some((result) => result.meta.changes !== 1)) {
      throw new AppError("VERSION_CONFLICT", "자동화 변경이 충돌했습니다.", 409);
    }
    automationChanges = results[2].meta.changes;
  } else {
    const result = await automationUpdate.run();
    automationChanges = result.meta.changes;
  }
  if (!automationChanges) {
    throw new AppError("VERSION_CONFLICT", "자동화 변경이 충돌했습니다.", 409);
  }
  await recordOperation(actor, {
    automationId,
    eventType: "automation_updated",
    outcome: "success",
    metadata: { status, revision: input.expectedRevision + 1 },
  });
  return getAutomationWorkspace(actor, automationId);
}

export async function archiveAutomation(
  actor: RequestActor,
  automationId: string,
  expectedRevision: number,
) {
  const row = await assertOwnedAutomation(actor, automationId);
  if (row.revision !== expectedRevision) {
    throw new AppError("VERSION_CONFLICT", "자동화 변경이 충돌했습니다.", 409);
  }
  const now = new Date().toISOString();
  const result = await getD1().prepare(
    `UPDATE automations
     SET status = 'archived', revision = revision + 1, updated_at = ?
     WHERE id = ? AND owner_id = ? AND workspace_id = ? AND revision = ?`,
  ).bind(
    now,
    automationId,
    actor.ownerId,
    actor.workspaceId,
    expectedRevision,
  ).run();
  if (!result.meta.changes) {
    throw new AppError("VERSION_CONFLICT", "자동화 변경이 충돌했습니다.", 409);
  }
  await recordOperation(actor, {
    automationId,
    eventType: "automation_archived",
    outcome: "success",
    metadata: {},
  });
}

export async function getAutomationWorkspace(
  actor: RequestActor,
  automationId: string,
): Promise<AutomationWorkspacePayload> {
  const automationRow = await assertOwnedAutomation(actor, automationId);
  const db = getDb();
  // D1/Workers allow a small number of simultaneous outbound connections.
  // Load the kernel first so its bounded query waves do not overlap with the
  // surrounding workspace projections.
  const kernel = await loadMemoryKernel(automationRow);
  const [
    promptRows,
    runRows,
    updateRows,
    attentionRows,
  ] = await Promise.all([
    db.select().from(promptVersions)
      .where(eq(promptVersions.automationId, automationId))
      .orderBy(desc(promptVersions.version)),
    db.select().from(executionRuns)
      .where(eq(executionRuns.automationId, automationId))
      .orderBy(desc(executionRuns.createdAt), desc(executionRuns.id))
      .limit(21),
    db.select().from(userUpdates)
      .where(eq(userUpdates.automationId, automationId))
      .orderBy(desc(userUpdates.createdAt))
      .limit(100),
    db.select().from(attentionItems)
      .where(eq(attentionItems.automationId, automationId))
      .orderBy(desc(attentionItems.createdAt))
      .limit(50),
  ]);
  const runPage = runRows.slice(0, 20);
  const runIds = runPage.map((run) => run.id);
  const artifactRows = runIds.length
    ? await db.select({
        id: resultArtifacts.id,
        runId: resultArtifacts.runId,
        rawOutputRef: resultArtifacts.rawOutputRef,
        rawOutputBytes: resultArtifacts.rawOutputBytes,
        structuredResultJson: resultArtifacts.structuredResultJson,
        normalizationStatus: resultArtifacts.normalizationStatus,
        rendererVersion: resultArtifacts.rendererVersion,
        validationSummaryJson: resultArtifacts.validationSummaryJson,
        createdAt: resultArtifacts.createdAt,
      }).from(resultArtifacts)
        .where(inArray(resultArtifacts.runId, runIds))
    : [];
  const updateIds = updateRows.map((row) => row.id);
  const updateEventLinkRows = updateIds.length
    ? await db.select().from(userUpdateMemoryRecordEvents)
        .where(inArray(userUpdateMemoryRecordEvents.userUpdateId, updateIds))
    : [];
  const eventIdsByUpdate = new Map<string, string[]>();
  for (const link of updateEventLinkRows) {
    const ids = eventIdsByUpdate.get(link.userUpdateId) ?? [];
    ids.push(link.memoryRecordEventId);
    eventIdsByUpdate.set(link.userUpdateId, ids);
  }
  const artifactByRun = new Map(
    artifactRows.map((artifact) => [artifact.runId, artifact]),
  );
  const automation = mapAutomation(automationRow);
  const currentPromptRow = promptRows.find(
    (prompt) => prompt.version === automation.promptVersion,
  );
  if (!currentPromptRow) {
    throw new AppError(
      "PROMPT_VERSION_MISSING",
      "활성 프롬프트 버전을 찾을 수 없습니다.",
      500,
    );
  }
  const promptVersion = mapPromptVersion(currentPromptRow);
  return {
    automation,
    promptVersion,
    promptVersions: promptRows.map(mapPromptVersion),
    ...kernel,
    runs: runPage.map((run) => mapRun(run, artifactByRun.get(run.id))),
    runsNextCursor: runRows.length > 20 && runPage.at(-1)
      ? encodeRunCursor(runPage.at(-1)!)
      : undefined,
    userUpdates: updateRows.map((row): UserUpdate => ({
      id: row.id,
      automationId: row.automationId,
      runId: row.runId ?? undefined,
      resultItemId: row.resultItemId ?? undefined,
      action: row.action,
      value: row.valueJson ?? undefined,
      memoryEventId: row.memoryEventId ?? undefined,
      memoryRecordEventIds: eventIdsByUpdate.get(row.id) ?? [],
      actorId: row.actorId,
      createdAt: row.createdAt,
    })),
    attentionItems: attentionRows.map(mapAttentionItem),
    compiledPrompt: compilePrompt({
      automation,
      promptVersion,
      memoryRecords: kernel.memoryRecords,
      domainDefinition: kernel.domainDefinition,
    }),
  };
}

export async function listAttentionItems(
  actor: RequestActor,
  status: AttentionItem["status"] | "all" = "open",
) {
  await claimLegacyRows(actor);
  const ownedAutomationRows = await getDb()
    .select({ id: automations.id })
    .from(automations)
    .where(and(
      eq(automations.ownerId, actor.ownerId),
      eq(automations.workspaceId, actor.workspaceId),
    ));
  const ids = ownedAutomationRows.map((row) => row.id);
  if (!ids.length) return [];
  const filters = [inArray(attentionItems.automationId, ids)];
  if (status !== "all") filters.push(eq(attentionItems.status, status));
  const rows = await getDb()
    .select()
    .from(attentionItems)
    .where(and(...filters))
    .orderBy(desc(attentionItems.createdAt));
  return rows.map(mapAttentionItem);
}

async function dashboardAttentionProjection(actor: RequestActor) {
  const rows = await getDb()
    .select({ attentionItem: attentionItems })
    .from(attentionItems)
    .innerJoin(automations, eq(attentionItems.automationId, automations.id))
    .where(and(
      eq(automations.ownerId, actor.ownerId),
      eq(automations.workspaceId, actor.workspaceId),
      eq(attentionItems.status, "open"),
    ))
    .orderBy(desc(attentionItems.createdAt), desc(attentionItems.id))
    .limit(DASHBOARD_ATTENTION_CAP + 1);
  const projected = projectBoundedDashboardItems(rows);
  return {
    attentionItems: projected.items.map((row) => mapAttentionItem(row.attentionItem)),
    attentionItemsHasMore: projected.hasMore,
  };
}

function mapDashboardTrigger(
  row: typeof automationTriggers.$inferSelect,
  version?: typeof scheduleTriggerDefinitionVersions.$inferSelect,
): TriggerDefinition {
  const activeVersion = version ? {
    id: version.id,
    triggerId: version.triggerId,
    version: version.version,
    previousVersionId: version.previousVersionId ?? undefined,
    createdById: version.createdById,
    createdAt: version.createdAt,
    changeReason: version.changeReason,
    label: version.label,
    scheduleKind: version.scheduleKind,
    time: version.time,
    timezone: version.timezone,
    weekdays: version.weekdaysJson,
    holidayPolicy: version.holidayPolicy,
    holidays: version.holidaysJson,
    missedRunPolicy: version.missedRunPolicy,
    contextVariables: version.contextVariablesJson,
    calendarRef: version.calendarRef ?? undefined,
  } : undefined;
  return {
    id: row.id,
    automationId: row.automationId,
    triggerType: row.triggerType,
    name: activeVersion?.label ?? row.name,
    enabled: row.enabled,
    isCompatibilityPrimary: row.isCompatibilityPrimary,
    activeVersionId: row.activeVersionId ?? undefined,
    nextRunAt: row.nextRunAt ?? undefined,
    revision: row.revision,
    missedRunPolicy: activeVersion?.missedRunPolicy ?? row.missedRunPolicy,
    config: activeVersion ? {
      scheduleKind: activeVersion.scheduleKind,
      weekdays: activeVersion.weekdays,
      time: activeVersion.time,
      timezone: activeVersion.timezone,
      holidayPolicy: activeVersion.holidayPolicy,
      holidays: activeVersion.holidays,
      contextVariables: activeVersion.contextVariables,
      calendarRef: activeVersion.calendarRef,
    } : row.configJson as TriggerDefinition["config"],
    activeVersion,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function runTriggerType(run: typeof executionRuns.$inferSelect): DashboardOccurrence["triggerType"] {
  if (run.trigger === "scheduled") return "schedule";
  if (run.trigger === "event") return "event";
  if (run.trigger === "webhook") return "webhook";
  if (run.trigger === "replay") return "replay";
  if (run.trigger === "evaluation") return "evaluation";
  return "manual";
}

function isWithinDashboardRange(value: string | null | undefined, range: DashboardDateRange) {
  return Boolean(value && value >= range.from && value < range.to);
}

async function dashboardOccurrenceProjection(
  automationList: Automation[],
  now: string,
  range: DashboardDateRange,
) {
  const automationIds = automationList.map((automation) => automation.id);
  if (!automationIds.length) {
    return {
      triggerDefinitions: [] as TriggerDefinition[],
      occurrences: [] as DashboardOccurrence[],
      pendingApprovals: [],
      pendingApprovalCount: 0,
    };
  }
  const db = getDb();
  const pendingRows = await db.select().from(memoryMutationProposals)
    .where(and(
      inArray(memoryMutationProposals.automationId, automationIds),
      eq(memoryMutationProposals.status, "pending"),
      gt(memoryMutationProposals.expiresAt, now),
    ))
    .orderBy(desc(memoryMutationProposals.createdAt), desc(memoryMutationProposals.id))
    .limit(101);
  const boundedPendingRows = pendingRows.slice(0, 100);
  const pendingRunIds = boundedPendingRows
    .map((proposal) => proposal.runId)
    .filter((id): id is string => Boolean(id));
  const triggerRows = await db.select().from(automationTriggers)
    .where(inArray(automationTriggers.automationId, automationIds))
    .orderBy(asc(automationTriggers.nextRunAt), asc(automationTriggers.id))
    .limit(1_001);
  const runRows = await db.select().from(executionRuns)
    .where(and(
      inArray(executionRuns.automationId, automationIds),
      or(
        and(gte(executionRuns.createdAt, range.from), lt(executionRuns.createdAt, range.to)),
        and(gte(executionRuns.completedAt, range.from), lt(executionRuns.completedAt, range.to)),
        inArray(executionRuns.status, ["queued", "running"]),
        pendingRunIds.length ? inArray(executionRuns.id, pendingRunIds) : undefined,
      ),
    ))
    .orderBy(desc(executionRuns.createdAt))
    .limit(1_001);
  const runIntentIds = runRows
    .map((run) => run.runIntentId)
    .filter((id): id is string => Boolean(id));
  const intentRows = await db.select().from(runIntents)
    .where(and(
      inArray(runIntents.automationId, automationIds),
      or(
        and(gte(runIntents.scheduledFor, range.from), lt(runIntents.scheduledFor, range.to)),
        and(gte(runIntents.createdAt, range.from), lt(runIntents.createdAt, range.to)),
        eq(runIntents.status, "pending"),
        runIntentIds.length ? inArray(runIntents.id, runIntentIds) : undefined,
      ),
    ))
    .orderBy(desc(runIntents.createdAt))
    .limit(1_001);
  if (triggerRows.length > 1_000 || runRows.length > 1_000 || intentRows.length > 1_000) {
    throw new AppError(
      "DASHBOARD_RANGE_TOO_DENSE",
      "선택한 기간의 occurrence가 표시 한도를 넘었습니다. 더 짧은 기간을 선택해 주세요.",
      422,
    );
  }
  const artifactRows = runRows.length
    ? await db.select().from(resultArtifacts)
        .where(inArray(resultArtifacts.runId, runRows.map((run) => run.id)))
    : [];
  const versionIds = new Set<string>();
  for (const trigger of triggerRows) {
    if (trigger.activeVersionId) versionIds.add(trigger.activeVersionId);
  }
  for (const intent of intentRows) {
    if (intent.triggerVersionId) versionIds.add(intent.triggerVersionId);
  }
  for (const run of runRows) {
    if (run.triggerVersionId) versionIds.add(run.triggerVersionId);
  }
  const versionRows = versionIds.size
    ? await db.select().from(scheduleTriggerDefinitionVersions)
        .where(inArray(scheduleTriggerDefinitionVersions.id, [...versionIds]))
    : [];
  const automationById = new Map(automationList.map((automation) => [automation.id, automation]));
  const triggerById = new Map(triggerRows.map((trigger) => [trigger.id, trigger]));
  const versionById = new Map(versionRows.map((version) => [version.id, version]));
  const triggerDefinitions = triggerRows.map((trigger) => mapDashboardTrigger(
    trigger,
    trigger.activeVersionId ? versionById.get(trigger.activeVersionId) : undefined,
  ));
  const runByIntentId = new Map<string, typeof executionRuns.$inferSelect>();
  for (const run of runRows) {
    if (run.runIntentId) runByIntentId.set(run.runIntentId, run);
  }
  const runById = new Map(runRows.map((run) => [run.id, run]));
  const artifactByRunId = new Map(artifactRows.map((artifact) => [artifact.runId, artifact]));
  const representedRunIds = new Set<string>();
  const intentIdentity = new Set(intentRows.map((intent) => intent.idempotencyKey));
  const occurrences: DashboardOccurrence[] = [];

  for (const intent of intentRows) {
    const automation = automationById.get(intent.automationId);
    if (!automation) continue;
    const run = runByIntentId.get(intent.id) ?? (intent.runId ? runById.get(intent.runId) : undefined);
    if (run) representedRunIds.add(run.id);
    const artifact = run ? artifactByRunId.get(run.id) : undefined;
    const mappedRun = run ? mapRun(run, artifact) : undefined;
    const decision = run?.evidenceQualityDecisionJson ?? intent.evidenceQualityDecisionJson ?? undefined;
    const trigger = intent.triggerDefinitionId
      ? triggerById.get(intent.triggerDefinitionId)
      : undefined;
    const version = intent.triggerVersionId ? versionById.get(intent.triggerVersionId) : undefined;
    const status = run
      ? dashboardOccurrenceStatus(run.status, decision)
      : intent.status === "failed"
        ? "failed"
        : intent.status === "superseded"
          ? "canceled"
          : "queued";
    occurrences.push({
      id: intent.id,
      identity: intent.idempotencyKey,
      kind: "intent",
      automationId: automation.id,
      automationName: automation.name,
      triggerType: intent.triggerType,
      triggerDefinitionId: intent.triggerDefinitionId ?? undefined,
      triggerVersionId: intent.triggerVersionId ?? undefined,
      triggerLabel: version?.label ?? trigger?.name ?? intent.triggerType,
      scheduledFor: intent.scheduledFor ?? undefined,
      status,
      resultState: artifact
        ? "available"
        : run?.status === "succeeded"
          ? "missing"
          : ["failed", "review_required", "canceled"].includes(run?.status ?? "")
            || intent.status === "failed"
            || intent.status === "superseded"
            ? "not_applicable"
            : "pending",
      rangeRelation: isWithinDashboardRange(intent.scheduledFor ?? intent.createdAt, range)
        || isWithinDashboardRange(run?.createdAt, range)
        || isWithinDashboardRange(run?.completedAt, range)
        ? "in_range"
        : "active_boundary",
      evidenceStates: dashboardEvidenceStates(decision),
      runIntentId: intent.id,
      runId: run?.id,
      artifactId: artifact?.id,
      headline: mappedRun?.artifact?.structuredResult.headline,
      startedAt: run?.startedAt ?? undefined,
      completedAt: run?.completedAt ?? undefined,
      createdAt: intent.createdAt,
    });
  }

  for (const run of runRows) {
    if (representedRunIds.has(run.id)) continue;
    const automation = automationById.get(run.automationId);
    if (!automation) continue;
    const artifact = artifactByRunId.get(run.id);
    const mappedRun = mapRun(run, artifact);
    const trigger = run.triggerDefinitionId ? triggerById.get(run.triggerDefinitionId) : undefined;
    const version = run.triggerVersionId ? versionById.get(run.triggerVersionId) : undefined;
    occurrences.push({
      id: `legacy-run:${run.id}`,
      identity: run.idempotencyKey,
      kind: "legacy_run",
      automationId: automation.id,
      automationName: automation.name,
      triggerType: runTriggerType(run),
      triggerDefinitionId: run.triggerDefinitionId ?? undefined,
      triggerVersionId: run.triggerVersionId ?? undefined,
      triggerLabel: version?.label ?? trigger?.name ?? run.trigger,
      scheduledFor: run.scheduledFor ?? undefined,
      status: dashboardOccurrenceStatus(run.status, run.evidenceQualityDecisionJson ?? undefined),
      resultState: artifact
        ? "available"
        : run.status === "succeeded"
          ? "missing"
          : ["failed", "review_required", "canceled"].includes(run.status)
            ? "not_applicable"
            : "pending",
      rangeRelation: isWithinDashboardRange(run.scheduledFor ?? run.createdAt, range)
        || isWithinDashboardRange(run.completedAt, range)
        ? "in_range"
        : "active_boundary",
      evidenceStates: dashboardEvidenceStates(run.evidenceQualityDecisionJson ?? undefined),
      runId: run.id,
      artifactId: artifact?.id,
      headline: mappedRun.artifact?.structuredResult.headline,
      startedAt: run.startedAt ?? undefined,
      completedAt: run.completedAt ?? undefined,
      createdAt: run.createdAt,
    });
  }

  for (const trigger of triggerRows) {
    if (
      trigger.triggerType !== "schedule"
      || !trigger.enabled
      || !trigger.activeVersionId
      || !trigger.nextRunAt
    ) continue;
    const automation = automationById.get(trigger.automationId);
    const version = versionById.get(trigger.activeVersionId);
    if (!automation || !version || version.triggerId !== trigger.id) continue;
    const identity = expectedOccurrenceIdentity(version.id, trigger.nextRunAt);
    if (intentIdentity.has(identity)) continue;
    occurrences.push({
      id: `expected:${identity}`,
      identity,
      kind: "expected",
      automationId: automation.id,
      automationName: automation.name,
      triggerType: "schedule",
      triggerDefinitionId: trigger.id,
      triggerVersionId: version.id,
      triggerLabel: version.label,
      scheduledFor: trigger.nextRunAt,
      status: "scheduled",
      resultState: "pending",
      rangeRelation: isWithinDashboardRange(trigger.nextRunAt, range)
        ? "in_range"
        : "next_boundary",
      evidenceStates: [],
      createdAt: trigger.updatedAt,
    });
  }

  occurrences.sort((left, right) => {
    const leftTime = left.scheduledFor ?? left.completedAt ?? left.startedAt ?? left.createdAt;
    const rightTime = right.scheduledFor ?? right.completedAt ?? right.startedAt ?? right.createdAt;
    return leftTime.localeCompare(rightTime) || left.identity.localeCompare(right.identity);
  });
  const pendingApprovals = projectDashboardPendingApprovals({
    proposals: boundedPendingRows.map(mapMemoryMutationProposal),
    occurrences,
    automations: automationList,
  });
  return {
    triggerDefinitions,
    occurrences,
    pendingApprovals,
    pendingApprovalCount: pendingApprovals.length,
  };
}

export async function getDashboard(
  actor: RequestActor,
  selectedId?: string,
  requestedRange?: DashboardDateRange,
): Promise<DashboardPayload> {
  const automationList = await listAutomations(actor);
  const generatedAt = new Date().toISOString();
  const range = requestedRange ?? resolveDashboardDateRange({ now: generatedAt });
  const selectedAutomationId = selectedId
    && automationList.some((automation) => automation.id === selectedId)
    ? selectedId
    : automationList[0]?.id;
  const occurrenceProjection = await dashboardOccurrenceProjection(automationList, generatedAt, range);
  const [selected, attention] = await Promise.all([
    selectedAutomationId
      ? getAutomationWorkspace(actor, selectedAutomationId)
      : Promise.resolve(undefined),
    dashboardAttentionProjection(actor),
  ]);
  return {
    viewer: {
      displayName: actor.displayName,
      ownerId: actor.ownerId,
    },
    automations: automationList,
    ...occurrenceProjection,
    range,
    selected,
    ...attention,
    generatedAt,
  };
}

export async function recordOperation(
  actor: RequestActor,
  input: {
    automationId?: string;
    runId?: string;
    eventType: string;
    outcome: "success" | "failure" | "info";
    durationMs?: number;
    metadata: Record<string, string | number | boolean | null>;
  },
) {
  await getDb().insert(operationEvents).values({
    id: createId("operation"),
    workspaceId: actor.workspaceId,
    ownerId: actor.ownerId,
    automationId: input.automationId ?? null,
    runId: input.runId ?? null,
    eventType: input.eventType,
    outcome: input.outcome,
    durationMs: input.durationMs ?? null,
    metadataJson: input.metadata,
    createdAt: new Date().toISOString(),
  });
}

export interface CreatePromptVersionInput {
  instruction: string;
  outputInstruction: string;
  changeReason: string;
  expectedRevision: number;
  expectedPromptVersion: number;
}

async function appendPromptVersion(
  actor: RequestActor,
  automationId: string,
  source: {
    instruction: string;
    outputInstruction: string;
    changeReason: string;
  },
  expectedRevision: number,
  expectedPromptVersion: number,
) {
  const automationRow = await assertOwnedAutomation(actor, automationId);
  if (
    automationRow.revision !== expectedRevision
    || automationRow.promptVersion !== expectedPromptVersion
  ) {
    throw new AppError(
      "VERSION_CONFLICT",
      "프롬프트가 다른 화면에서 변경되었습니다.",
      409,
    );
  }
  const currentPromptRows = await getDb()
    .select()
    .from(promptVersions)
    .where(and(
      eq(promptVersions.automationId, automationId),
      eq(promptVersions.version, expectedPromptVersion),
    ))
    .limit(1);
  const currentPrompt = currentPromptRows[0];
  if (!currentPrompt) {
    throw new AppError("PROMPT_VERSION_MISSING", "활성 프롬프트가 없습니다.", 500);
  }
  const nextVersion = expectedPromptVersion + 1;
  const promptId = createId("prompt");
  const now = new Date().toISOString();
  const d1 = getD1();
  try {
    const results = await d1.batch([
      d1.prepare(INSERT_PROMPT_VERSION_IF_CURRENT_SQL).bind(
        promptId,
        nextVersion,
        source.instruction,
        source.outputInstruction,
        source.changeReason,
        "user",
        actor.ownerId,
        now,
        automationId,
        actor.ownerId,
        actor.workspaceId,
        expectedRevision,
        expectedPromptVersion,
        currentPrompt.id,
      ),
      d1.prepare(ACTIVATE_INSERTED_PROMPT_VERSION_SQL).bind(
        nextVersion,
        now,
        automationId,
        actor.ownerId,
        actor.workspaceId,
        expectedRevision,
        expectedPromptVersion,
        promptId,
        nextVersion,
        currentPrompt.id,
      ),
      d1.prepare(INSERT_PROMPT_CHANGE_AUDIT_IF_ACTIVATED_SQL).bind(
        createId("user-update"),
        "prompt_change",
        JSON.stringify({
          before: {
            version: currentPrompt.version,
            instruction: currentPrompt.instruction,
            outputInstruction: currentPrompt.outputInstruction,
          },
          after: {
            version: nextVersion,
            instruction: source.instruction,
            outputInstruction: source.outputInstruction,
          },
          reason: source.changeReason,
        }),
        actor.ownerId,
        now,
        promptId,
        nextVersion,
        currentPrompt.id,
        automationId,
        actor.ownerId,
        actor.workspaceId,
        nextVersion,
        expectedRevision + 1,
      ),
    ]);
    if (results.some((result) => Number(result.meta.changes ?? 0) !== 1)) {
      throw new AppError(
        "VERSION_CONFLICT",
        "프롬프트가 다른 화면에서 변경되었습니다.",
        409,
      );
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof Error && /unique|constraint/i.test(error.message)) {
      throw new AppError(
        "VERSION_CONFLICT",
        "프롬프트 버전 생성이 충돌했습니다.",
        409,
      );
    }
    throw error;
  }
  return getAutomationWorkspace(actor, automationId);
}

export async function createPromptVersion(
  actor: RequestActor,
  automationId: string,
  input: CreatePromptVersionInput,
) {
  if (!input.instruction.trim() || !input.outputInstruction.trim()) {
    throw new AppError(
      "VALIDATION_ERROR",
      "프롬프트와 출력 지침이 필요합니다.",
      400,
    );
  }
  if (!input.changeReason.trim()) {
    throw new AppError("VALIDATION_ERROR", "변경 이유가 필요합니다.", 400);
  }
  if (
    input.instruction.trim().length > 20_000
    || input.outputInstruction.trim().length > 8_000
    || input.changeReason.trim().length > 500
  ) {
    throw new AppError("VALIDATION_ERROR", "프롬프트 변경 값이 허용 길이를 초과했습니다.", 400);
  }
  return appendPromptVersion(
    actor,
    automationId,
    {
      instruction: input.instruction.trim(),
      outputInstruction: input.outputInstruction.trim(),
      changeReason: input.changeReason.trim(),
    },
    input.expectedRevision,
    input.expectedPromptVersion,
  );
}

export async function restorePromptVersion(
  actor: RequestActor,
  automationId: string,
  input: {
    version: number;
    expectedRevision: number;
    expectedPromptVersion: number;
  },
) {
  await assertOwnedAutomation(actor, automationId);
  const rows = await getDb()
    .select()
    .from(promptVersions)
    .where(and(
      eq(promptVersions.automationId, automationId),
      eq(promptVersions.version, input.version),
    ))
    .limit(1);
  const source = rows[0];
  if (!source) {
    throw new AppError("PROMPT_VERSION_NOT_FOUND", "복원할 프롬프트가 없습니다.", 404);
  }
  return appendPromptVersion(
    actor,
    automationId,
    {
      instruction: source.instruction,
      outputInstruction: source.outputInstruction,
      changeReason: `Prompt v${source.version}에서 복원`,
    },
    input.expectedRevision,
    input.expectedPromptVersion,
  );
}

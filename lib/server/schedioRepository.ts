import {
  and,
  asc,
  desc,
  eq,
  inArray,
  ne,
} from "drizzle-orm";
import { getD1, getDb } from "@/db";
import {
  attentionItems,
  automations,
  executionRuns,
  operationEvents,
  promptVersions,
  resultArtifacts,
  userUpdateMemoryRecordEvents,
  userUpdates,
} from "@/db/schema";
import { compilePrompt } from "@/lib/promptCompiler";
import {
  calculateNextRunAt,
  scheduleLabelFor,
} from "@/lib/schedule";
import type { RequestActor } from "@/lib/server/auth";
import { AppError } from "@/lib/server/errors";
import {
  applyLegacyMemoryChange,
  approveMemoryMutation,
  draftInitialMemoryKernel,
  initialMemoryKernelStatements,
  loadMemoryKernel,
  previewMemoryRestore,
} from "@/lib/server/memoryKernelRepository";
import type {
  AttentionItem,
  Automation,
  AutomationPreviewInput,
  AutomationStatus,
  AutomationWorkspacePayload,
  CreateAutomationInput,
  DashboardPayload,
  ExecutionRun,
  MemoryStatus,
  PromptVersion,
  UserUpdate,
  UpdateAutomationInput,
} from "@/types/automation";

export function createId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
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
  artifact?: typeof resultArtifacts.$inferSelect,
): ExecutionRun {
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
      structuredResult: artifact.structuredResultJson,
      normalizationStatus: artifact.normalizationStatus,
      rendererVersion: artifact.rendererVersion,
      validationSummary: artifact.validationSummaryJson ?? undefined,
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
      `UPDATE prompt_versions SET created_by_id = ?
       WHERE created_by_id = 'legacy'
       AND automation_id IN (
         SELECT id FROM automations WHERE owner_id = ? AND workspace_id = ?
       )`,
    ).bind(actor.ownerId, actor.ownerId, actor.workspaceId),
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

function draftEntities(
  actor: RequestActor,
  input: CreateAutomationInput,
  now: string,
) {
  const automationId = createId("automation");
  const promptVersionId = createId("prompt");
  const scheduleLabel = scheduleLabelFor(
    input.scheduleKind,
    input.weekdays,
  );
  const nextRunAt = calculateNextRunAt(now, {
    scheduleKind: input.scheduleKind,
    weekdays: input.weekdays,
    time: input.time,
    timezone: input.timezone,
    holidayPolicy: input.holidayPolicy,
    holidays: input.holidays,
  });
  const kernel = draftInitialMemoryKernel({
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
  return {
    automation,
    promptVersion,
    items: kernel.legacyItems,
    snapshot: kernel.snapshot,
    kernel,
    compiledPrompt: compilePrompt({
      automation,
      promptVersion,
      memoryRecords: kernel.records,
      domainDefinition: kernel.domain,
    }),
  };
}

export function previewAutomation(
  actor: RequestActor,
  input: AutomationPreviewInput,
) {
  const now = input.now && !Number.isNaN(new Date(input.now).getTime())
    ? new Date(input.now).toISOString()
    : new Date().toISOString();
  const draft = draftEntities(actor, input, now);
  return {
    nextRunAt: draft.automation.nextRunAt,
    compiledPrompt: draft.compiledPrompt,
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
  const now = new Date().toISOString();
  const draft = draftEntities(actor, input, now);
  const { automation, promptVersion, kernel } = draft;
  const d1 = getD1();
  const statements: D1PreparedStatement[] = [
    d1.prepare(
      `INSERT INTO automations (
        id, workspace_id, owner_id, name, description, schedule_label,
        schedule_kind, weekdays_json, time, timezone, holiday_policy,
        holidays_json, owner, model, output_template, status, prompt_version,
        memory_version, domain_pack_id, domain_definition_version,
        memory_schema_version, revision, next_run_at, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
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
    d1.prepare(
      `INSERT INTO automation_triggers (
        id, automation_id, trigger_type, name, enabled, missed_run_policy,
        config_json, created_at, updated_at
      ) VALUES (?, ?, 'schedule', '기본 일정', 1, 'run_once', '{}', ?, ?)`,
    ).bind(
      createId("trigger"),
      automation.id,
      now,
      now,
    ),
  ];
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
      JSON.stringify({ status: automation.status }),
      now,
    ),
  );
  await d1.batch(statements);
  return getAutomationWorkspace(actor, automation.id);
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
  let nextRunAt: string;
  try {
    nextRunAt = calculateNextRunAt(now, {
      scheduleKind,
      weekdays,
      time,
      timezone,
      holidayPolicy,
      holidays,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "INVALID_SCHEDULE";
    throw new AppError(
      "VALIDATION_ERROR",
      `일정 설정이 올바르지 않습니다: ${reason}`,
      400,
    );
  }
  const result = await getD1().prepare(
    `UPDATE automations SET
      name = ?, description = ?, schedule_label = ?, schedule_kind = ?,
      weekdays_json = ?, time = ?, timezone = ?, holiday_policy = ?,
      holidays_json = ?, model = ?, output_template = ?, status = ?,
      next_run_at = ?, revision = revision + 1, updated_at = ?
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
    now,
    automationId,
    actor.ownerId,
    actor.workspaceId,
    input.expectedRevision,
  ).run();
  if (!result.meta.changes) {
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
      .orderBy(desc(executionRuns.createdAt))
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
    ? await db.select().from(resultArtifacts)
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
    runsNextCursor: runRows.length > 20 ? runPage.at(-1)?.createdAt : undefined,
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

export async function getDashboard(
  actor: RequestActor,
  selectedId?: string,
): Promise<DashboardPayload> {
  const automationList = await listAutomations(actor);
  const selectedAutomationId = selectedId
    && automationList.some((automation) => automation.id === selectedId)
    ? selectedId
    : automationList[0]?.id;
  const [selected, attention] = await Promise.all([
    selectedAutomationId
      ? getAutomationWorkspace(actor, selectedAutomationId)
      : Promise.resolve(undefined),
    listAttentionItems(actor),
  ]);
  return {
    viewer: {
      displayName: actor.displayName,
      ownerId: actor.ownerId,
    },
    automations: automationList,
    selected,
    attentionItems: attention,
    generatedAt: new Date().toISOString(),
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
    await d1.batch([
      d1.prepare(
        `INSERT INTO prompt_versions (
          id, automation_id, version, instruction, output_instruction,
          change_reason, previous_version_id, created_by, created_by_id, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      ).bind(
        promptId,
        automationId,
        nextVersion,
        source.instruction,
        source.outputInstruction,
        source.changeReason,
        currentPrompt.id,
        "user",
        actor.ownerId,
        now,
      ),
      d1.prepare(
        `UPDATE automations
         SET prompt_version = ?, revision = revision + 1, updated_at = ?
         WHERE id = ? AND owner_id = ? AND workspace_id = ?
           AND revision = ? AND prompt_version = ?`,
      ).bind(
        nextVersion,
        now,
        automationId,
        actor.ownerId,
        actor.workspaceId,
        expectedRevision,
        expectedPromptVersion,
      ),
      d1.prepare(
        `INSERT INTO user_updates (
          id, automation_id, run_id, result_item_id, action, value_json,
          memory_event_id, actor_id, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?)`,
      ).bind(
        createId("user-update"),
        automationId,
        null,
        null,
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
        null,
        actor.ownerId,
        now,
      ),
    ]);
  } catch (error) {
    if (error instanceof Error && /unique|constraint/i.test(error.message)) {
      throw new AppError(
        "VERSION_CONFLICT",
        "프롬프트 버전 생성이 충돌했습니다.",
        409,
      );
    }
    throw error;
  }
  const updated = await assertOwnedAutomation(actor, automationId);
  if (updated.promptVersion !== nextVersion) {
    throw new AppError(
      "VERSION_CONFLICT",
      "프롬프트 활성 버전을 변경하지 못했습니다.",
      409,
    );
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

export interface ApplyMemoryChangeInput {
  expectedRevision: number;
  expectedMemoryVersion: number;
  memoryItemId?: string;
  subject?: string;
  nextStatus: MemoryStatus;
  nextNote?: string;
  nextPriority?: number;
  runId?: string;
  resultItemId?: string;
  source?: "user" | "result_suggestion";
}

/**
 * Compatibility command for existing clients. The request itself is treated as
 * explicit approval, but the kernel still persists and validates a proposal
 * before applying it. New clients should use the preview/approve endpoints.
 */
export async function applyMemoryChange(
  actor: RequestActor,
  automationId: string,
  input: ApplyMemoryChangeInput,
) {
  await applyLegacyMemoryChange(actor, automationId, input);
  return getAutomationWorkspace(actor, automationId);
}

/** Compatibility command; new clients preview a restore and approve its proposal. */
export async function restoreMemoryVersion(
  actor: RequestActor,
  automationId: string,
  input: {
    version: number;
    expectedRevision: number;
    expectedMemoryVersion: number;
  },
) {
  const automationRow = await assertOwnedAutomation(actor, automationId);
  const proposal = await previewMemoryRestore(actor, automationId, {
    ...input,
    expectedSchemaVersion: automationRow.memorySchemaVersion,
  });
  await approveMemoryMutation(actor, automationId, proposal.id);
  return getAutomationWorkspace(actor, automationId);
}

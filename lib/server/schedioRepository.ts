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
  memoryEvents,
  memoryItems,
  memorySnapshots,
  operationEvents,
  promptVersions,
  resultArtifacts,
  userUpdates,
} from "@/db/schema";
import { compilePrompt } from "@/lib/promptCompiler";
import {
  calculateNextRunAt,
  scheduleLabelFor,
} from "@/lib/schedule";
import type { RequestActor } from "@/lib/server/auth";
import { AppError } from "@/lib/server/errors";
import type {
  AttentionItem,
  Automation,
  AutomationPreviewInput,
  AutomationStatus,
  AutomationWorkspacePayload,
  CreateAutomationInput,
  DashboardPayload,
  ExecutionRun,
  MemoryEvent,
  MemoryItem,
  MemorySnapshot,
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

export function mapMemoryItem(
  row: typeof memoryItems.$inferSelect,
): MemoryItem {
  return {
    id: row.id,
    automationId: row.automationId,
    subject: row.subject,
    status: row.status,
    note: row.note ?? undefined,
    priority: row.priority,
    sourceRunId: row.sourceRunId ?? undefined,
    updatedBy: row.updatedBy,
    updatedById: row.updatedById,
    updatedAt: row.updatedAt,
  };
}

function mapMemorySnapshot(
  row: typeof memorySnapshots.$inferSelect,
): MemorySnapshot {
  return {
    id: row.id,
    automationId: row.automationId,
    version: row.version,
    items: row.itemsJson,
    createdById: row.createdById,
    createdAt: row.createdAt,
  };
}

function mapMemoryEvent(
  row: typeof memoryEvents.$inferSelect,
): MemoryEvent {
  return {
    id: row.id,
    automationId: row.automationId,
    memoryItemId: row.memoryItemId ?? undefined,
    eventType: row.eventType,
    before: row.beforeJson ?? undefined,
    after: row.afterJson,
    source: row.source,
    actorId: row.actorId,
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
  const memorySnapshotId = createId("memory-snapshot");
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
  const items: MemoryItem[] = input.initialMemoryItems.map((item) => ({
    id: createId("memory"),
    automationId,
    subject: item.subject,
    status: item.status,
    note: item.note,
    priority: item.priority,
    updatedBy: "user",
    updatedById: actor.ownerId,
    updatedAt: now,
  }));
  const snapshot: MemorySnapshot = {
    id: memorySnapshotId,
    automationId,
    version: 1,
    items,
    createdById: actor.ownerId,
    createdAt: now,
  };
  return {
    automation,
    promptVersion,
    items,
    snapshot,
    compiledPrompt: compilePrompt({
      automation,
      promptVersion,
      memoryItems: items,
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
  };
}

export async function createAutomation(
  actor: RequestActor,
  input: CreateAutomationInput,
) {
  const now = new Date().toISOString();
  const draft = draftEntities(actor, input, now);
  const { automation, promptVersion, items, snapshot } = draft;
  const d1 = getD1();
  const statements: D1PreparedStatement[] = [
    d1.prepare(
      `INSERT INTO automations (
        id, workspace_id, owner_id, name, description, schedule_label,
        schedule_kind, weekdays_json, time, timezone, holiday_policy,
        holidays_json, owner, model, output_template, status, prompt_version,
        memory_version, revision, next_run_at, created_at, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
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
  ];

  for (const item of items) {
    statements.push(
      d1.prepare(
        `INSERT INTO memory_items (
          id, automation_id, subject, status, note, priority, source_run_id,
          updated_by, updated_by_id, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      ).bind(
        item.id,
        automation.id,
        item.subject,
        item.status,
        item.note ?? null,
        item.priority,
        null,
        "user",
        actor.ownerId,
        now,
      ),
      d1.prepare(
        `INSERT INTO memory_events (
          id, automation_id, memory_item_id, event_type, before_json,
          after_json, source, actor_id, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?)`,
      ).bind(
        createId("memory-event"),
        automation.id,
        item.id,
        "create",
        null,
        JSON.stringify(item),
        "user",
        actor.ownerId,
        now,
      ),
    );
  }
  statements.push(
    d1.prepare(
      `INSERT INTO memory_snapshots (
        id, automation_id, version, items_json, created_by_id, created_at
      ) VALUES (?,?,?,?,?,?)`,
    ).bind(
      snapshot.id,
      automation.id,
      1,
      JSON.stringify(items),
      actor.ownerId,
      now,
    ),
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
  const [
    promptRows,
    memoryRows,
    snapshotRows,
    runRows,
    eventRows,
    updateRows,
    attentionRows,
  ] = await Promise.all([
    db.select().from(promptVersions)
      .where(eq(promptVersions.automationId, automationId))
      .orderBy(desc(promptVersions.version)),
    db.select().from(memoryItems)
      .where(eq(memoryItems.automationId, automationId))
      .orderBy(desc(memoryItems.priority), asc(memoryItems.subject)),
    db.select().from(memorySnapshots)
      .where(eq(memorySnapshots.automationId, automationId))
      .orderBy(desc(memorySnapshots.version))
      .limit(30),
    db.select().from(executionRuns)
      .where(eq(executionRuns.automationId, automationId))
      .orderBy(desc(executionRuns.createdAt))
      .limit(21),
    db.select().from(memoryEvents)
      .where(eq(memoryEvents.automationId, automationId))
      .orderBy(desc(memoryEvents.createdAt))
      .limit(100),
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
  const mappedMemory = memoryRows.map(mapMemoryItem);
  return {
    automation,
    promptVersion,
    promptVersions: promptRows.map(mapPromptVersion),
    memoryItems: mappedMemory,
    memorySnapshots: snapshotRows.map(mapMemorySnapshot),
    runs: runPage.map((run) => mapRun(run, artifactByRun.get(run.id))),
    runsNextCursor: runRows.length > 20 ? runPage.at(-1)?.createdAt : undefined,
    memoryEvents: eventRows.map(mapMemoryEvent),
    userUpdates: updateRows.map((row): UserUpdate => ({
      id: row.id,
      automationId: row.automationId,
      runId: row.runId ?? undefined,
      resultItemId: row.resultItemId ?? undefined,
      action: row.action,
      value: row.valueJson ?? undefined,
      memoryEventId: row.memoryEventId ?? undefined,
      actorId: row.actorId,
      createdAt: row.createdAt,
    })),
    attentionItems: attentionRows.map(mapAttentionItem),
    compiledPrompt: compilePrompt({
      automation,
      promptVersion,
      memoryItems: mappedMemory,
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

function actionForMemoryStatus(
  status: MemoryStatus,
  unchanged: boolean,
): UserUpdate["action"] {
  if (unchanged) return "note";
  if (status === "important") return "prioritize";
  if (status === "resolved") return "resolve";
  if (status === "blocked") return "block";
  if (status === "ignored") return "ignore";
  return "track";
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

export async function applyMemoryChange(
  actor: RequestActor,
  automationId: string,
  input: ApplyMemoryChangeInput,
) {
  if (![
    "tracking",
    "important",
    "in_progress",
    "blocked",
    "resolved",
    "ignored",
  ].includes(input.nextStatus)) {
    throw new AppError("VALIDATION_ERROR", "메모리 상태가 올바르지 않습니다.", 400);
  }
  if (input.source && !["user", "result_suggestion"].includes(input.source)) {
    throw new AppError("VALIDATION_ERROR", "메모리 변경 출처가 올바르지 않습니다.", 400);
  }
  const automationRow = await assertOwnedAutomation(actor, automationId);
  if (
    automationRow.revision !== input.expectedRevision
    || automationRow.memoryVersion !== input.expectedMemoryVersion
  ) {
    throw new AppError(
      "VERSION_CONFLICT",
      "메모리가 다른 화면에서 변경되었습니다.",
      409,
    );
  }
  const currentRows = await getDb()
    .select()
    .from(memoryItems)
    .where(eq(memoryItems.automationId, automationId))
    .orderBy(desc(memoryItems.priority), asc(memoryItems.subject));
  const current = input.memoryItemId
    ? currentRows.find((row) => row.id === input.memoryItemId)
    : undefined;
  if (input.memoryItemId && !current) {
    throw new AppError("MEMORY_ITEM_NOT_FOUND", "메모리 항목이 없습니다.", 404);
  }
  const subject = current?.subject ?? input.subject?.trim();
  if (!subject || subject.length > 160) {
    throw new AppError("VALIDATION_ERROR", "메모리 주제가 필요합니다.", 400);
  }
  if (input.nextNote !== undefined && input.nextNote.length > 1_000) {
    throw new AppError("VALIDATION_ERROR", "메모리는 최대 1,000자입니다.", 400);
  }
  if (
    !current
    && currentRows.some(
      (row) => row.subject.toLocaleLowerCase() === subject.toLocaleLowerCase(),
    )
  ) {
    throw new AppError("MEMORY_SUBJECT_CONFLICT", "같은 메모리 주제가 있습니다.", 409);
  }
  const priority = input.nextPriority
    ?? (input.nextStatus === "important"
      ? Math.max(current?.priority ?? 50, 90)
      : current?.priority ?? 50);
  if (!Number.isInteger(priority) || priority < 0 || priority > 100) {
    throw new AppError("VALIDATION_ERROR", "우선순위가 올바르지 않습니다.", 400);
  }
  const now = new Date().toISOString();
  const itemId = current?.id ?? createId("memory");
  const nextItem: MemoryItem = {
    id: itemId,
    automationId,
    subject,
    status: input.nextStatus,
    note: input.nextNote?.trim() || current?.note || undefined,
    priority,
    sourceRunId: current?.sourceRunId ?? input.runId,
    updatedBy: "user",
    updatedById: actor.ownerId,
    updatedAt: now,
  };
  const nextItems = currentRows
    .filter((row) => row.id !== itemId)
    .map(mapMemoryItem)
    .concat(nextItem)
    .sort((a, b) => b.priority - a.priority || a.subject.localeCompare(b.subject));
  const nextVersion = input.expectedMemoryVersion + 1;
  const eventId = createId("memory-event");
  const d1 = getD1();
  const statements: D1PreparedStatement[] = [];
  if (current) {
    statements.push(d1.prepare(
      `UPDATE memory_items SET
        status = ?, note = ?, priority = ?, source_run_id = ?,
        updated_by = 'user', updated_by_id = ?, updated_at = ?
       WHERE id = ? AND automation_id = ?`,
    ).bind(
      nextItem.status,
      nextItem.note ?? null,
      nextItem.priority,
      nextItem.sourceRunId ?? null,
      actor.ownerId,
      now,
      itemId,
      automationId,
    ));
  } else {
    statements.push(d1.prepare(
      `INSERT INTO memory_items (
        id, automation_id, subject, status, note, priority, source_run_id,
        updated_by, updated_by_id, updated_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    ).bind(
      itemId,
      automationId,
      nextItem.subject,
      nextItem.status,
      nextItem.note ?? null,
      nextItem.priority,
      nextItem.sourceRunId ?? null,
      "user",
      actor.ownerId,
      now,
    ));
  }
  statements.push(
    d1.prepare(
      `INSERT INTO memory_events (
        id, automation_id, memory_item_id, event_type, before_json,
        after_json, source, actor_id, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?)`,
    ).bind(
      eventId,
      automationId,
      itemId,
      current
        ? current.status !== nextItem.status
          ? "status_change"
          : current.priority !== nextItem.priority
            ? "priority"
            : "note"
        : "create",
      current ? JSON.stringify(mapMemoryItem(current)) : null,
      JSON.stringify(nextItem),
      input.source ?? "user",
      actor.ownerId,
      now,
    ),
    d1.prepare(
      `INSERT INTO memory_snapshots (
        id, automation_id, version, items_json, created_by_id, created_at
      ) VALUES (?,?,?,?,?,?)`,
    ).bind(
      createId("memory-snapshot"),
      automationId,
      nextVersion,
      JSON.stringify(nextItems),
      actor.ownerId,
      now,
    ),
    d1.prepare(
      `UPDATE automations
       SET memory_version = ?, revision = revision + 1, updated_at = ?
       WHERE id = ? AND owner_id = ? AND workspace_id = ?
         AND revision = ? AND memory_version = ?`,
    ).bind(
      nextVersion,
      now,
      automationId,
      actor.ownerId,
      actor.workspaceId,
      input.expectedRevision,
      input.expectedMemoryVersion,
    ),
    d1.prepare(
      `INSERT INTO user_updates (
        id, automation_id, run_id, result_item_id, action, value_json,
        memory_event_id, actor_id, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?)`,
    ).bind(
      createId("user-update"),
      automationId,
      input.runId ?? null,
      input.resultItemId ?? null,
      actionForMemoryStatus(
        nextItem.status,
        current?.status === nextItem.status,
      ),
      JSON.stringify({
        before: current ? mapMemoryItem(current) : null,
        after: nextItem,
        approvedSuggestion: input.source === "result_suggestion",
      }),
      eventId,
      actor.ownerId,
      now,
    ),
  );
  try {
    await d1.batch(statements);
  } catch (error) {
    if (error instanceof Error && /unique|constraint/i.test(error.message)) {
      throw new AppError("VERSION_CONFLICT", "메모리 변경이 충돌했습니다.", 409);
    }
    throw error;
  }
  const updated = await assertOwnedAutomation(actor, automationId);
  if (updated.memoryVersion !== nextVersion) {
    throw new AppError("VERSION_CONFLICT", "메모리 활성 버전 변경이 충돌했습니다.", 409);
  }
  return getAutomationWorkspace(actor, automationId);
}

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
  if (
    automationRow.revision !== input.expectedRevision
    || automationRow.memoryVersion !== input.expectedMemoryVersion
  ) {
    throw new AppError("VERSION_CONFLICT", "메모리 복원이 충돌했습니다.", 409);
  }
  const sourceRows = await getDb()
    .select()
    .from(memorySnapshots)
    .where(and(
      eq(memorySnapshots.automationId, automationId),
      eq(memorySnapshots.version, input.version),
    ))
    .limit(1);
  const source = sourceRows[0];
  if (!source) {
    throw new AppError("MEMORY_VERSION_NOT_FOUND", "복원할 메모리가 없습니다.", 404);
  }
  const currentRows = await getDb()
    .select()
    .from(memoryItems)
    .where(eq(memoryItems.automationId, automationId));
  const currentById = new Map(currentRows.map((row) => [row.id, row]));
  const restoredIds = new Set(source.itemsJson.map((item) => item.id));
  const now = new Date().toISOString();
  const nextVersion = input.expectedMemoryVersion + 1;
  const restoredItems: MemoryItem[] = source.itemsJson.map((item) => ({
    ...item,
    updatedBy: "user",
    updatedById: actor.ownerId,
    updatedAt: now,
  }));
  for (const current of currentRows) {
    if (restoredIds.has(current.id)) continue;
    restoredItems.push({
      ...mapMemoryItem(current),
      status: "ignored",
      updatedBy: "user",
      updatedById: actor.ownerId,
      updatedAt: now,
    });
  }

  const d1 = getD1();
  const statements: D1PreparedStatement[] = [];
  for (const item of restoredItems) {
    const before = currentById.get(item.id);
    if (before) {
      statements.push(d1.prepare(
        `UPDATE memory_items SET
          subject = ?, status = ?, note = ?, priority = ?, source_run_id = ?,
          updated_by = 'user', updated_by_id = ?, updated_at = ?
         WHERE id = ? AND automation_id = ?`,
      ).bind(
        item.subject,
        item.status,
        item.note ?? null,
        item.priority,
        item.sourceRunId ?? null,
        actor.ownerId,
        now,
        item.id,
        automationId,
      ));
    } else {
      statements.push(d1.prepare(
        `INSERT INTO memory_items (
          id, automation_id, subject, status, note, priority, source_run_id,
          updated_by, updated_by_id, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      ).bind(
        item.id,
        automationId,
        item.subject,
        item.status,
        item.note ?? null,
        item.priority,
        item.sourceRunId ?? null,
        "user",
        actor.ownerId,
        now,
      ));
    }
    statements.push(d1.prepare(
      `INSERT INTO memory_events (
        id, automation_id, memory_item_id, event_type, before_json,
        after_json, source, actor_id, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?)`,
    ).bind(
      createId("memory-event"),
      automationId,
      item.id,
      "restore",
      before ? JSON.stringify(mapMemoryItem(before)) : null,
      JSON.stringify(item),
      "user",
      actor.ownerId,
      now,
    ));
  }
  statements.push(
    d1.prepare(
      `INSERT INTO memory_snapshots (
        id, automation_id, version, items_json, created_by_id, created_at
      ) VALUES (?,?,?,?,?,?)`,
    ).bind(
      createId("memory-snapshot"),
      automationId,
      nextVersion,
      JSON.stringify(restoredItems),
      actor.ownerId,
      now,
    ),
    d1.prepare(
      `UPDATE automations
       SET memory_version = ?, revision = revision + 1, updated_at = ?
       WHERE id = ? AND owner_id = ? AND workspace_id = ?
         AND revision = ? AND memory_version = ?`,
    ).bind(
      nextVersion,
      now,
      automationId,
      actor.ownerId,
      actor.workspaceId,
      input.expectedRevision,
      input.expectedMemoryVersion,
    ),
  );
  await d1.batch(statements);
  const updated = await assertOwnedAutomation(actor, automationId);
  if (updated.memoryVersion !== nextVersion) {
    throw new AppError("VERSION_CONFLICT", "메모리 복원이 충돌했습니다.", 409);
  }
  return getAutomationWorkspace(actor, automationId);
}

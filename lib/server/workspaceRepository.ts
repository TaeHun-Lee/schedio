import { desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import {
  attentionItems,
  automations,
  executionRuns,
  memoryEvents,
  memoryItems,
  memorySnapshots,
  promptVersions,
  resultArtifacts,
  userUpdates,
} from "@/db/schema";
import {
  initialAutomation,
  initialMemoryItems,
  initialPromptVersion,
  initialRuns,
  previousPromptVersion,
} from "@/data/mockAutomation";
import { compilePrompt } from "@/lib/promptCompiler";
import { executeModel, ModelGatewayError } from "@/lib/server/modelGateway";
import type {
  Automation,
  AutomationWorkspacePayload,
  ExecutionRun,
  MemoryItem,
  MemorySnapshot,
  MemoryStatus,
  PromptVersion,
  UserUpdate,
} from "@/types/automation";

const CORE_AUTOMATION_ID = initialAutomation.id;

export function createId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function mapAutomation(row: typeof automations.$inferSelect): Automation {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    scheduleLabel: row.scheduleLabel,
    time: row.time,
    timezone: row.timezone,
    owner: row.owner,
    model: row.model,
    status: row.status,
    promptVersion: row.promptVersion,
    memoryVersion: row.memoryVersion,
    nextRunAt: row.nextRunAt,
  };
}

function mapPromptVersion(row: typeof promptVersions.$inferSelect): PromptVersion {
  return {
    id: row.id,
    automationId: row.automationId,
    version: row.version,
    instruction: row.instruction,
    outputInstruction: row.outputInstruction,
    changeReason: row.changeReason ?? undefined,
    previousVersionId: row.previousVersionId ?? undefined,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}

function mapMemoryItem(row: typeof memoryItems.$inferSelect): MemoryItem {
  return {
    id: row.id,
    automationId: row.automationId,
    subject: row.subject,
    status: row.status,
    note: row.note ?? undefined,
    priority: row.priority,
    sourceRunId: row.sourceRunId ?? undefined,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt,
  };
}

async function seedCoreWorkspace() {
  const db = getDb();
  const existing = await db
    .select({ id: automations.id })
    .from(automations)
    .where(eq(automations.id, CORE_AUTOMATION_ID))
    .limit(1);

  if (existing.length) {
    const previousPrompt = await db
      .select({ id: promptVersions.id })
      .from(promptVersions)
      .where(eq(promptVersions.id, previousPromptVersion.id))
      .limit(1);
    if (!previousPrompt.length) await db.insert(promptVersions).values(previousPromptVersion);
    return;
  }

  await db.insert(automations).values({
    ...initialAutomation,
    createdAt: "2025-05-18T02:00:00.000Z",
    updatedAt: "2025-05-20T00:02:39.000Z",
  });
  await db.insert(promptVersions).values([previousPromptVersion, initialPromptVersion]);
  await db.insert(memoryItems).values(initialMemoryItems.map((item) => ({
    ...item,
    note: item.note ?? null,
    sourceRunId: item.sourceRunId ?? null,
  })));
  await db.insert(memorySnapshots).values({
    id: "memory-snapshot-morning-v8",
    automationId: CORE_AUTOMATION_ID,
    version: initialAutomation.memoryVersion,
    itemsJson: initialMemoryItems,
    createdAt: "2025-05-20T00:00:00.000Z",
  });

  const run = initialRuns[0];
  if (!run.artifact) throw new Error("Seed run artifact is missing");
  await db.insert(executionRuns).values({
    id: run.id,
    automationId: run.automationId,
    trigger: run.trigger,
    status: run.status,
    promptVersion: run.promptVersion,
    memoryVersion: run.memoryVersion,
    parentRunId: run.parentRunId ?? null,
    idempotencyKey: run.idempotencyKey,
    compiledPrompt: compilePrompt({
      automation: initialAutomation,
      promptVersion: initialPromptVersion,
      memoryItems: initialMemoryItems,
    }),
    scheduledFor: run.scheduledFor ?? null,
    startedAt: run.startedAt ?? null,
    completedAt: run.completedAt ?? null,
    durationMs: run.durationMs ?? null,
    provider: run.provider ?? null,
    model: run.model ?? null,
    errorCode: null,
    errorMessage: null,
  });
  await db.insert(resultArtifacts).values({
    id: run.artifact.id,
    runId: run.id,
    rawOutput: run.artifact.rawOutput,
    structuredResultJson: run.artifact.structuredResult,
    rendererVersion: run.artifact.rendererVersion,
    createdAt: run.artifact.createdAt,
  });
}

export async function getWorkspace(
  automationId = CORE_AUTOMATION_ID,
): Promise<AutomationWorkspacePayload> {
  await seedCoreWorkspace();
  const db = getDb();

  const automationRows = await db
    .select()
    .from(automations)
    .where(eq(automations.id, automationId))
    .limit(1);
  const automationRow = automationRows[0];
  if (!automationRow) throw new Error("Automation not found");

  const automation = mapAutomation(automationRow);
  const promptRows = await db
    .select()
    .from(promptVersions)
    .where(eq(promptVersions.automationId, automationId))
    .orderBy(desc(promptVersions.version));
  const promptRow = promptRows.find((prompt) => prompt.version === automation.promptVersion) ?? promptRows[0];
  if (!promptRow) throw new Error("Prompt version not found");

  const memoryRows = await db
    .select()
    .from(memoryItems)
    .where(eq(memoryItems.automationId, automationId))
    .orderBy(desc(memoryItems.priority), memoryItems.subject);
  const runRows = await db
    .select()
    .from(executionRuns)
    .where(eq(executionRuns.automationId, automationId))
    .orderBy(desc(executionRuns.startedAt))
    .limit(12);
  const runIds = runRows.map((run) => run.id);
  const artifactRows = runIds.length
    ? await db.select().from(resultArtifacts).where(inArray(resultArtifacts.runId, runIds))
    : [];
  const artifactByRunId = new Map(artifactRows.map((artifact) => [artifact.runId, artifact]));

  const runs: ExecutionRun[] = runRows.map((run) => {
    const artifact = artifactByRunId.get(run.id);
    return {
      id: run.id,
      automationId: run.automationId,
      trigger: run.trigger,
      status: run.status,
      promptVersion: run.promptVersion,
      memoryVersion: run.memoryVersion,
      parentRunId: run.parentRunId ?? undefined,
      idempotencyKey: run.idempotencyKey,
      scheduledFor: run.scheduledFor ?? undefined,
      startedAt: run.startedAt ?? undefined,
      completedAt: run.completedAt ?? undefined,
      durationMs: run.durationMs ?? undefined,
      provider: run.provider ?? undefined,
      model: run.model ?? undefined,
      errorCode: run.errorCode ?? undefined,
      errorMessage: run.errorMessage ?? undefined,
      artifact: artifact ? {
        id: artifact.id,
        runId: artifact.runId,
        rawOutput: artifact.rawOutput,
        structuredResult: artifact.structuredResultJson,
        rendererVersion: artifact.rendererVersion,
        createdAt: artifact.createdAt,
      } : undefined,
    };
  });

  const eventRows = await db
    .select()
    .from(memoryEvents)
    .where(eq(memoryEvents.automationId, automationId))
    .orderBy(desc(memoryEvents.createdAt))
    .limit(30);
  const updateRows = await db
    .select()
    .from(userUpdates)
    .where(eq(userUpdates.automationId, automationId))
    .orderBy(desc(userUpdates.createdAt))
    .limit(30);
  const snapshotRows = await db
    .select()
    .from(memorySnapshots)
    .where(eq(memorySnapshots.automationId, automationId))
    .orderBy(desc(memorySnapshots.version))
    .limit(20);

  const promptVersion = mapPromptVersion(promptRow);
  const mappedMemoryItems = memoryRows.map(mapMemoryItem);

  return {
    automation,
    promptVersion,
    promptVersions: promptRows.map(mapPromptVersion),
    memoryItems: mappedMemoryItems,
    memorySnapshots: snapshotRows.map((snapshot): MemorySnapshot => ({
      id: snapshot.id,
      automationId: snapshot.automationId,
      version: snapshot.version,
      items: snapshot.itemsJson,
      createdAt: snapshot.createdAt,
    })),
    runs,
    memoryEvents: eventRows.map((event) => ({
      id: event.id,
      automationId: event.automationId,
      memoryItemId: event.memoryItemId,
      eventType: event.eventType,
      before: event.beforeJson ?? undefined,
      after: event.afterJson,
      source: event.source,
      createdAt: event.createdAt,
    })),
    userUpdates: updateRows.map((update) => ({
      id: update.id,
      automationId: update.automationId,
      runId: update.runId,
      resultItemId: update.resultItemId,
      action: update.action,
      memoryEventId: update.memoryEventId,
      createdAt: update.createdAt,
    })),
    compiledPrompt: compilePrompt({
      automation,
      promptVersion,
      memoryItems: mappedMemoryItems,
    }),
  };
}

export async function restoreMemoryVersion(input: {
  automationId: string;
  version: number;
}) {
  await seedCoreWorkspace();
  const db = getDb();
  const now = new Date().toISOString();
  const automationRows = await db
    .select()
    .from(automations)
    .where(eq(automations.id, input.automationId))
    .limit(1);
  const automation = automationRows[0];
  if (!automation) throw new Error("Automation not found");

  const snapshotRows = await db
    .select()
    .from(memorySnapshots)
    .where(eq(memorySnapshots.automationId, input.automationId));
  const sourceSnapshot = snapshotRows.find((snapshot) => snapshot.version === input.version);
  if (!sourceSnapshot) throw new Error("Memory snapshot not found");

  const currentRows = await db
    .select()
    .from(memoryItems)
    .where(eq(memoryItems.automationId, input.automationId));
  const currentById = new Map(currentRows.map((item) => [item.id, item]));

  for (const restoredItem of sourceSnapshot.itemsJson) {
    const current = currentById.get(restoredItem.id);
    if (!current) continue;
    if (
      current.status === restoredItem.status
      && current.note === (restoredItem.note ?? null)
      && current.priority === restoredItem.priority
    ) continue;

    await db.update(memoryItems).set({
      status: restoredItem.status,
      note: restoredItem.note ?? null,
      priority: restoredItem.priority,
      updatedBy: "user",
      updatedAt: now,
    }).where(eq(memoryItems.id, restoredItem.id));
    await db.insert(memoryEvents).values({
      id: createId("memory-event"),
      automationId: input.automationId,
      memoryItemId: restoredItem.id,
      eventType: "restore",
      beforeJson: mapMemoryItem(current),
      afterJson: { ...restoredItem, updatedBy: "user", updatedAt: now },
      source: "user",
      createdAt: now,
    });
  }

  const nextVersion = automation.memoryVersion + 1;
  const restoredItems = sourceSnapshot.itemsJson.map((item) => ({
    ...item,
    updatedBy: "user" as const,
    updatedAt: now,
  }));
  await db.update(automations).set({
    memoryVersion: nextVersion,
    updatedAt: now,
  }).where(eq(automations.id, input.automationId));
  await db.insert(memorySnapshots).values({
    id: createId("memory-snapshot"),
    automationId: input.automationId,
    version: nextVersion,
    itemsJson: restoredItems,
    createdAt: now,
  });

  return getWorkspace(input.automationId);
}

export async function restorePromptVersion(input: {
  automationId: string;
  version: number;
}) {
  await seedCoreWorkspace();
  const db = getDb();
  const now = new Date().toISOString();
  const automationRows = await db
    .select()
    .from(automations)
    .where(eq(automations.id, input.automationId))
    .limit(1);
  const automation = automationRows[0];
  if (!automation) throw new Error("Automation not found");

  const sourceRows = await db
    .select()
    .from(promptVersions)
    .where(eq(promptVersions.automationId, input.automationId))
    .orderBy(desc(promptVersions.version));
  const sourceVersion = sourceRows.find((pv) => pv.version === input.version);
  if (!sourceVersion) throw new Error("Prompt version not found");

  const nextVersion = automation.promptVersion + 1;
  const newVersionId = createId("prompt-version");
  await db.insert(promptVersions).values({
    id: newVersionId,
    automationId: input.automationId,
    version: nextVersion,
    instruction: sourceVersion.instruction,
    outputInstruction: sourceVersion.outputInstruction,
    changeReason: `v${sourceVersion.version}에서 복원`,
    previousVersionId: sourceVersion.id,
    createdBy: "user",
    createdAt: now,
  });
  await db.update(automations).set({
    promptVersion: nextVersion,
    updatedAt: now,
  }).where(eq(automations.id, input.automationId));

  return getWorkspace(input.automationId);
}

function actionForStatus(status: MemoryStatus, statusUnchanged: boolean): UserUpdate["action"] {
  if (statusUnchanged) return "note";
  if (status === "important") return "prioritize";
  if (status === "resolved") return "resolve";
  if (status === "blocked") return "block";
  if (status === "ignored") return "ignore";
  return "track";
}

export async function persistMemoryUpdate(input: {
  automationId: string;
  runId: string;
  resultItemId: string;
  memoryItemId: string;
  nextStatus: MemoryStatus;
  nextNote?: string;
}) {
  await seedCoreWorkspace();
  const db = getDb();
  const now = new Date().toISOString();
  const memoryRows = await db.select().from(memoryItems).where(eq(memoryItems.id, input.memoryItemId)).limit(1);
  const memoryRow = memoryRows[0];
  if (!memoryRow || memoryRow.automationId !== input.automationId) throw new Error("Memory item not found");

  const automationRows = await db.select().from(automations).where(eq(automations.id, input.automationId)).limit(1);
  const automationRow = automationRows[0];
  if (!automationRow) throw new Error("Automation not found");

  const eventId = createId("memory-event");
  const updateId = createId("user-update");
  const nextMemoryVersion = automationRow.memoryVersion + 1;
  const nextPriority = input.nextStatus === "important" ? Math.max(memoryRow.priority, 90) : memoryRow.priority;

  await db.update(memoryItems).set({
    status: input.nextStatus,
    note: input.nextNote?.trim() || memoryRow.note,
    priority: nextPriority,
    updatedBy: "user",
    updatedAt: now,
  }).where(eq(memoryItems.id, input.memoryItemId));
  await db.insert(memoryEvents).values({
    id: eventId,
    automationId: input.automationId,
    memoryItemId: input.memoryItemId,
    eventType: memoryRow.status === input.nextStatus ? "note" : "status_change",
    beforeJson: { status: memoryRow.status, note: memoryRow.note ?? undefined },
    afterJson: {
      status: input.nextStatus,
      note: input.nextNote?.trim() || (memoryRow.note ?? undefined),
    },
    source: "user",
    createdAt: now,
  });
  await db.update(automations).set({
    memoryVersion: nextMemoryVersion,
    updatedAt: now,
  }).where(eq(automations.id, input.automationId));
  await db.insert(userUpdates).values({
    id: updateId,
    automationId: input.automationId,
    runId: input.runId,
    resultItemId: input.resultItemId,
    action: actionForStatus(input.nextStatus, memoryRow.status === input.nextStatus),
    memoryEventId: eventId,
    createdAt: now,
  });

  const nextMemoryRows = await db
    .select()
    .from(memoryItems)
    .where(eq(memoryItems.automationId, input.automationId))
    .orderBy(desc(memoryItems.priority), memoryItems.subject);
  await db.insert(memorySnapshots).values({
    id: createId("memory-snapshot"),
    automationId: input.automationId,
    version: nextMemoryVersion,
    itemsJson: nextMemoryRows.map(mapMemoryItem),
    createdAt: now,
  });

  return getWorkspace(input.automationId);
}

export async function createManualRun(automationId = CORE_AUTOMATION_ID) {
  const workspace = await getWorkspace(automationId);
  const db = getDb();
  const runId = createId("run");
  const startedAt = new Date().toISOString();
  const started = Date.now();
  const parentRunId = workspace.runs[0]?.id;
  const idempotencyKey = `${automationId}:manual:${runId}`;

  await db.insert(executionRuns).values({
    id: runId,
    automationId,
    trigger: "manual",
    status: "running",
    promptVersion: workspace.automation.promptVersion,
    memoryVersion: workspace.automation.memoryVersion,
    parentRunId: parentRunId ?? null,
    idempotencyKey,
    compiledPrompt: workspace.compiledPrompt,
    startedAt,
  });

  try {
    const modelResult = await executeModel({
      compiledPrompt: workspace.compiledPrompt,
      memoryItems: workspace.memoryItems,
      memoryVersion: workspace.automation.memoryVersion,
      configuredModel: workspace.automation.model,
    });
    const completedAt = new Date().toISOString();
    const durationMs = Math.max(Date.now() - started, 1);
    const artifactId = createId("artifact");
    const status = modelResult.needsReview ? "review_required" : "succeeded";

    await db.insert(resultArtifacts).values({
      id: artifactId,
      runId,
      rawOutput: modelResult.rawOutput,
      structuredResultJson: modelResult.structuredResult,
      rendererVersion: "result-blocks-v1",
      createdAt: completedAt,
    });
    await db.update(executionRuns).set({
      status,
      completedAt,
      durationMs,
      provider: modelResult.provider,
      model: modelResult.model,
    }).where(eq(executionRuns.id, runId));

    if (modelResult.needsReview) {
      await db.insert(attentionItems).values({
        id: createId("attention"),
        automationId,
        runId,
        type: "review_required",
        title: `${workspace.automation.name} — 결과 검토 필요`,
        description: "모델 원본 응답이 구조화 결과 계약을 충족하지 않아 검토가 필요합니다.",
        status: "open",
        createdAt: completedAt,
      });
    }

    return getWorkspace(automationId);
  } catch (error) {
    const completedAt = new Date().toISOString();
    const durationMs = Math.max(Date.now() - started, 1);
    const errorCode = error instanceof ModelGatewayError ? error.code : "RUN_FAILED";
    const errorMessage = error instanceof Error ? error.message : "Model execution failed";

    await db.update(executionRuns).set({
      status: "failed",
      completedAt,
      durationMs,
      errorCode,
      errorMessage,
    }).where(eq(executionRuns.id, runId));
    await db.insert(attentionItems).values({
      id: createId("attention"),
      automationId,
      runId,
      type: "execution_failed",
      title: `${workspace.automation.name} — 실행 실패`,
      description: `${errorCode}: ${errorMessage}`,
      status: "open",
      createdAt: completedAt,
    });

    throw error;
  }
}

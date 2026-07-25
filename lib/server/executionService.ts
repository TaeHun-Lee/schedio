import {
  and,
  asc,
  desc,
  eq,
  inArray,
  lte,
  sql,
} from "drizzle-orm";
import { getD1, getDb } from "@/db";
import {
  attentionItems,
  automations,
  executionRuns,
  memorySnapshots,
  promptVersions,
  resultArtifacts,
} from "@/db/schema";
import { compilePrompt } from "@/lib/promptCompiler";
import {
  retryBackoffMs,
  scheduledIdempotencyKey,
} from "@/lib/executionReliability";
import { calculateNextRunAt } from "@/lib/schedule";
import type { RequestActor } from "@/lib/server/auth";
import { AppError } from "@/lib/server/errors";
import { collectExecutionInput } from "@/lib/server/inputAdapters";
import {
  executeModel,
  ModelGatewayError,
} from "@/lib/server/modelGateway";
import { notifyBestEffort } from "@/lib/server/notificationService";
import {
  assertOwnedAutomation,
  createId,
  mapAutomation,
  mapRun,
  recordOperation,
} from "@/lib/server/schedioRepository";
import {
  rawOutputStorageKey,
  redactSensitiveText,
  safeErrorMessage,
} from "@/lib/server/security";
import { getRuntimeEnv } from "@/lib/server/runtimeEnv";
import type {
  ErrorStage,
  ExecutionInput,
  RunTrigger,
} from "@/types/automation";

const LEASE_MS = 90_000;
const MODEL_TIMEOUT_MS = 45_000;
const MAX_ATTEMPTS = 3;
const MAX_DAILY_RUNS = 50;
const MAX_CONCURRENT_RUNS = 1;
const RAW_OUTPUT_R2_THRESHOLD = 64 * 1024;

async function sha256(value: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function systemActor(row: typeof automations.$inferSelect): RequestActor {
  return {
    ownerId: row.ownerId,
    workspaceId: row.workspaceId,
    displayName: row.owner,
  };
}

async function currentPinnedContext(automationRow: typeof automations.$inferSelect) {
  const db = getDb();
  const [promptRows, snapshotRows, previousResultRows] = await Promise.all([
    db.select().from(promptVersions).where(and(
      eq(promptVersions.automationId, automationRow.id),
      eq(promptVersions.version, automationRow.promptVersion),
    )).limit(1),
    db.select().from(memorySnapshots).where(and(
      eq(memorySnapshots.automationId, automationRow.id),
      eq(memorySnapshots.version, automationRow.memoryVersion),
    )).limit(1),
    db.select({ result: resultArtifacts.structuredResultJson })
      .from(resultArtifacts)
      .innerJoin(executionRuns, eq(resultArtifacts.runId, executionRuns.id))
      .where(and(
        eq(executionRuns.automationId, automationRow.id),
        eq(executionRuns.status, "succeeded"),
      ))
      .orderBy(desc(executionRuns.completedAt))
      .limit(1),
  ]);
  const prompt = promptRows[0];
  const snapshot = snapshotRows[0];
  if (!prompt || !snapshot) {
    throw new AppError(
      "PINNED_CONTEXT_MISSING",
      "실행할 프롬프트 또는 메모리 버전이 없습니다.",
      409,
    );
  }
  return {
    prompt,
    snapshot,
    previousRunSummary: previousResultRows[0]?.result.executiveSummary,
  };
}

async function enforceRunLimits(
  automationId: string,
  allowExistingQueued = false,
) {
  const db = getDb();
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  const [dailyRows, activeRows] = await Promise.all([
    db.select({ count: sql<number>`count(*)` })
      .from(executionRuns)
      .where(and(
        eq(executionRuns.automationId, automationId),
        sql`${executionRuns.createdAt} >= ${dayStart.toISOString()}`,
      )),
    db.select({ count: sql<number>`count(*)` })
      .from(executionRuns)
      .where(and(
        eq(executionRuns.automationId, automationId),
        inArray(executionRuns.status, ["queued", "running"]),
      )),
  ]);
  if (Number(dailyRows[0]?.count ?? 0) >= MAX_DAILY_RUNS) {
    throw new AppError(
      "DAILY_RUN_LIMIT",
      "자동화의 일일 실행 한도에 도달했습니다.",
      429,
      false,
    );
  }
  if (
    !allowExistingQueued
    && Number(activeRows[0]?.count ?? 0) >= MAX_CONCURRENT_RUNS
  ) {
    throw new AppError(
      "CONCURRENT_RUN_LIMIT",
      "이미 대기 중이거나 실행 중인 작업이 있습니다.",
      409,
      true,
    );
  }
}

async function insertQueuedRun(input: {
  actor: RequestActor;
  automationRow: typeof automations.$inferSelect;
  trigger: RunTrigger;
  scheduledFor?: string;
  parentRunId?: string;
  variables?: Record<string, string>;
  idempotencyKey?: string;
  pinned?: {
    prompt: typeof promptVersions.$inferSelect;
    snapshot: typeof memorySnapshots.$inferSelect;
    executionInput: ExecutionInput;
    compiledPrompt: string;
    inputHash: string;
    attempt: number;
    availableAt: string;
  };
}) {
  const automation = mapAutomation(input.automationRow);
  const context = input.pinned
    ? undefined
    : await currentPinnedContext(input.automationRow);
  const executionInput = input.pinned?.executionInput
    ?? await collectExecutionInput({
      automation,
      trigger: input.trigger,
      scheduledFor: input.scheduledFor,
      variables: input.variables,
      previousRunSummary: context?.previousRunSummary,
    });
  const prompt = input.pinned?.prompt ?? context?.prompt;
  const snapshot = input.pinned?.snapshot ?? context?.snapshot;
  if (!prompt || !snapshot) {
    throw new AppError("PINNED_CONTEXT_MISSING", "실행 컨텍스트가 없습니다.", 409);
  }
  const compiledPrompt = input.pinned?.compiledPrompt ?? compilePrompt({
    automation,
    promptVersion: {
      id: prompt.id,
      automationId: prompt.automationId,
      version: prompt.version,
      instruction: prompt.instruction,
      outputInstruction: prompt.outputInstruction,
      changeReason: prompt.changeReason ?? undefined,
      previousVersionId: prompt.previousVersionId ?? undefined,
      createdBy: prompt.createdBy,
      createdById: prompt.createdById,
      createdAt: prompt.createdAt,
    },
    memoryItems: snapshot.itemsJson,
    executionInput,
  });
  const inputHash = input.pinned?.inputHash
    ?? await sha256(JSON.stringify(executionInput));
  const runId = createId("run");
  const now = new Date().toISOString();
  const idempotencyKey = input.idempotencyKey
    ?? `${automation.id}:${input.trigger}:${runId}`;
  const availableAt = input.pinned?.availableAt ?? now;
  const attempt = input.pinned?.attempt ?? 1;

  try {
    await getDb().insert(executionRuns).values({
      id: runId,
      automationId: automation.id,
      trigger: input.trigger,
      status: "queued",
      promptVersion: prompt.version,
      promptVersionId: prompt.id,
      memoryVersion: snapshot.version,
      memorySnapshotId: snapshot.id,
      parentRunId: input.parentRunId ?? null,
      idempotencyKey,
      inputJson: executionInput,
      inputHash,
      compiledPrompt,
      scheduledFor: input.scheduledFor ?? null,
      availableAt,
      attempt,
      maxAttempts: MAX_ATTEMPTS,
      createdAt: now,
    });
  } catch (error) {
    if (error instanceof Error && /unique|constraint/i.test(error.message)) {
      const rows = await getDb().select().from(executionRuns)
        .where(eq(executionRuns.idempotencyKey, idempotencyKey))
        .limit(1);
      if (rows[0]) return rows[0];
      throw new AppError("IDEMPOTENCY_CONFLICT", "중복 실행 요청입니다.", 409);
    }
    throw error;
  }
  await recordOperation(input.actor, {
    automationId: automation.id,
    runId,
    eventType: "run_queued",
    outcome: "success",
    metadata: {
      trigger: input.trigger,
      promptVersion: prompt.version,
      memoryVersion: snapshot.version,
      attempt,
    },
  });
  const rows = await getDb().select().from(executionRuns)
    .where(eq(executionRuns.id, runId))
    .limit(1);
  return rows[0];
}

export async function enqueueExecution(
  actor: RequestActor,
  automationId: string,
  input: {
    trigger: "manual" | "retry";
    parentRunId?: string;
    variables?: Record<string, string>;
  },
) {
  const automationRow = await assertOwnedAutomation(actor, automationId);
  if (automationRow.status === "archived") {
    throw new AppError("AUTOMATION_ARCHIVED", "보관된 자동화는 실행할 수 없습니다.", 409);
  }
  await enforceRunLimits(automationId);
  return insertQueuedRun({
    actor,
    automationRow,
    trigger: input.trigger,
    parentRunId: input.parentRunId,
    variables: input.variables,
  });
}

async function readRunWithOwnership(actor: RequestActor, runId: string) {
  const rows = await getDb()
    .select({ run: executionRuns, automation: automations })
    .from(executionRuns)
    .innerJoin(automations, eq(executionRuns.automationId, automations.id))
    .where(and(
      eq(executionRuns.id, runId),
      eq(automations.ownerId, actor.ownerId),
      eq(automations.workspaceId, actor.workspaceId),
    ))
    .limit(1);
  if (!rows[0]) {
    throw new AppError("RUN_NOT_FOUND", "실행을 찾을 수 없습니다.", 404);
  }
  return rows[0];
}

async function upsertAttention(input: {
  automationRow: typeof automations.$inferSelect;
  runId: string;
  type: "execution_failed" | "review_required" | "worker_orphaned";
  stage: ErrorStage;
  code: string;
  retryable: boolean;
  recoveryAction: "retry" | "review";
}) {
  const dedupeKey = `${input.automationRow.id}:${input.code}`;
  const openRows = await getDb().select().from(attentionItems).where(and(
    eq(attentionItems.dedupeKey, dedupeKey),
    inArray(attentionItems.status, ["open", "processing"]),
  )).limit(1);
  const description = `${safeErrorMessage(input.code)} 단계: ${input.stage}.`;
  if (openRows[0]) {
    await getDb().update(attentionItems).set({
      runId: input.runId,
      description,
      status: "open",
      retryable: input.retryable,
      recoveryAction: input.recoveryAction,
      resolvedAt: null,
    }).where(eq(attentionItems.id, openRows[0].id));
    return;
  }
  await getDb().insert(attentionItems).values({
    id: createId("attention"),
    automationId: input.automationRow.id,
    runId: input.runId,
    type: input.type,
    title: `${input.automationRow.name} — ${safeErrorMessage(input.code)}`,
    description,
    status: "open",
    errorStage: input.stage,
    errorCode: input.code,
    retryable: input.retryable,
    recoveryAction: input.recoveryAction,
    dedupeKey,
    createdAt: new Date().toISOString(),
  });
}

async function resolveExecutionAttention(automationId: string, completedAt: string) {
  await getD1().prepare(
    `UPDATE attention_items
     SET status = 'resolved', resolved_at = ?
     WHERE automation_id = ? AND status IN ('open','processing')
       AND type IN ('execution_failed','worker_orphaned')`,
  ).bind(completedAt, automationId).run();
}

async function persistRawOutput(input: {
  workspaceId: string;
  automationId: string;
  runId: string;
  rawOutput: string;
}) {
  const redacted = redactSensitiveText(input.rawOutput);
  const bytes = new TextEncoder().encode(redacted).byteLength;
  const r2 = getRuntimeEnv().ARTIFACTS;
  if (bytes > RAW_OUTPUT_R2_THRESHOLD && r2) {
    const key = rawOutputStorageKey(
      input.workspaceId,
      input.automationId,
      input.runId,
    );
    await r2.put(key, redacted, {
      httpMetadata: { contentType: "text/plain; charset=utf-8" },
      customMetadata: {
        automationId: input.automationId,
        runId: input.runId,
      },
    });
    return { rawOutput: null, rawOutputRef: key, bytes };
  }
  return { rawOutput: redacted, rawOutputRef: null, bytes };
}

async function scheduleAutomaticRetry(
  actor: RequestActor,
  automationRow: typeof automations.$inferSelect,
  failedRun: typeof executionRuns.$inferSelect,
) {
  if (!failedRun.retryable || failedRun.attempt >= failedRun.maxAttempts) return;
  const [promptRows, snapshotRows] = await Promise.all([
    getDb().select().from(promptVersions)
      .where(eq(promptVersions.id, failedRun.promptVersionId)).limit(1),
    getDb().select().from(memorySnapshots)
      .where(eq(memorySnapshots.id, failedRun.memorySnapshotId)).limit(1),
  ]);
  if (!promptRows[0] || !snapshotRows[0]) return;
  const availableAt = new Date(
    Date.now() + retryBackoffMs(failedRun.attempt),
  ).toISOString();
  await insertQueuedRun({
    actor,
    automationRow,
    trigger: "retry",
    parentRunId: failedRun.id,
    idempotencyKey: `${failedRun.id}:auto-retry:${failedRun.attempt + 1}`,
    pinned: {
      prompt: promptRows[0],
      snapshot: snapshotRows[0],
      executionInput: failedRun.inputJson,
      compiledPrompt: failedRun.compiledPrompt,
      inputHash: failedRun.inputHash,
      attempt: failedRun.attempt + 1,
      availableAt,
    },
  });
}

export async function processExecutionRun(runId: string) {
  const now = new Date();
  const leaseToken = crypto.randomUUID();
  const leaseUntil = new Date(now.getTime() + LEASE_MS).toISOString();
  const claim = await getD1().prepare(
    `UPDATE execution_runs SET
      status = 'running', lease_token = ?, lease_until = ?,
      heartbeat_at = ?, started_at = COALESCE(started_at, ?)
     WHERE id = ? AND status = 'queued' AND available_at <= ?
       AND cancel_requested_at IS NULL`,
  ).bind(
    leaseToken,
    leaseUntil,
    now.toISOString(),
    now.toISOString(),
    runId,
    now.toISOString(),
  ).run();
  if (!claim.meta.changes) {
    const rows = await getDb().select().from(executionRuns)
      .where(eq(executionRuns.id, runId)).limit(1);
    return rows[0];
  }

  const rows = await getDb()
    .select({ run: executionRuns, automation: automations })
    .from(executionRuns)
    .innerJoin(automations, eq(executionRuns.automationId, automations.id))
    .where(eq(executionRuns.id, runId))
    .limit(1);
  const joined = rows[0];
  if (!joined) throw new AppError("RUN_NOT_FOUND", "실행을 찾을 수 없습니다.", 404);
  const actor = systemActor(joined.automation);
  const snapshotRows = await getDb().select().from(memorySnapshots)
    .where(eq(memorySnapshots.id, joined.run.memorySnapshotId)).limit(1);
  const snapshot = snapshotRows[0];
  if (!snapshot) {
    throw new AppError("MEMORY_SNAPSHOT_MISSING", "실행 메모리가 없습니다.", 500);
  }
  const started = Date.now();
  try {
    const modelResult = await executeModel({
      compiledPrompt: joined.run.compiledPrompt,
      memoryItems: snapshot.itemsJson,
      memoryVersion: snapshot.version,
      configuredModel: joined.automation.model,
      timeoutMs: MODEL_TIMEOUT_MS,
    });
    const latestRows = await getDb().select({
      cancelRequestedAt: executionRuns.cancelRequestedAt,
    }).from(executionRuns).where(eq(executionRuns.id, runId)).limit(1);
    const completedAt = new Date().toISOString();
    if (latestRows[0]?.cancelRequestedAt) {
      await getD1().prepare(
        `UPDATE execution_runs SET
          status = 'canceled', completed_at = ?, duration_ms = ?,
          lease_token = NULL, lease_until = NULL
         WHERE id = ? AND lease_token = ?`,
      ).bind(completedAt, Date.now() - started, runId, leaseToken).run();
      return;
    }
    const storedRaw = await persistRawOutput({
      workspaceId: joined.automation.workspaceId,
      automationId: joined.automation.id,
      runId,
      rawOutput: modelResult.rawOutput,
    });
    const status = modelResult.needsReview ? "review_required" : "succeeded";
    const d1 = getD1();
    await d1.batch([
      d1.prepare(
        `INSERT INTO result_artifacts (
          id, run_id, raw_output, raw_output_ref, raw_output_bytes,
          structured_result_json, normalization_status, renderer_version, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?)`,
      ).bind(
        createId("artifact"),
        runId,
        storedRaw.rawOutput,
        storedRaw.rawOutputRef,
        storedRaw.bytes,
        JSON.stringify(modelResult.structuredResult),
        modelResult.normalizationStatus,
        "result-blocks-v1",
        completedAt,
      ),
      d1.prepare(
        `UPDATE execution_runs SET
          status = ?, completed_at = ?, duration_ms = ?, provider = ?,
          model = ?, usage_json = ?, heartbeat_at = ?, lease_token = NULL,
          lease_until = NULL, error_stage = NULL, error_code = NULL,
          error_message = NULL, retryable = NULL, recovery_action = NULL
         WHERE id = ? AND lease_token = ?`,
      ).bind(
        status,
        completedAt,
        Date.now() - started,
        modelResult.provider,
        modelResult.model,
        JSON.stringify(modelResult.usage),
        completedAt,
        runId,
        leaseToken,
      ),
    ]);
    if (modelResult.needsReview) {
      await upsertAttention({
        automationRow: joined.automation,
        runId,
        type: "review_required",
        stage: "validation",
        code: "RESULT_VALIDATION_FAILED",
        retryable: true,
        recoveryAction: "review",
      });
    } else {
      await resolveExecutionAttention(joined.automation.id, completedAt);
    }
    await recordOperation(actor, {
      automationId: joined.automation.id,
      runId,
      eventType: modelResult.needsReview ? "run_review_required" : "run_succeeded",
      outcome: modelResult.needsReview ? "info" : "success",
      durationMs: Date.now() - started,
      metadata: {
        provider: modelResult.provider,
        model: modelResult.model,
        totalTokens: modelResult.usage.totalTokens,
        estimatedCostMicros: modelResult.usage.estimatedCostMicros,
        normalizationStatus: modelResult.normalizationStatus,
      },
    });
    await notifyBestEffort({
      automationId: joined.automation.id,
      runId,
      status,
      title: joined.automation.name,
    });
  } catch (error) {
    const gatewayError = error instanceof ModelGatewayError
      ? error
      : new ModelGatewayError("Worker execution failed", "MODEL_CALL_FAILED", true);
    const completedAt = new Date().toISOString();
    const errorMessage = safeErrorMessage(gatewayError.code);
    await getD1().prepare(
      `UPDATE execution_runs SET
        status = 'failed', completed_at = ?, duration_ms = ?,
        error_stage = 'model', error_code = ?, error_message = ?,
        retryable = ?, recovery_action = ?, heartbeat_at = ?,
        lease_token = NULL, lease_until = NULL
       WHERE id = ? AND lease_token = ?`,
    ).bind(
      completedAt,
      Date.now() - started,
      gatewayError.code,
      errorMessage,
      gatewayError.retryable ? 1 : 0,
      gatewayError.retryable ? "다시 실행" : "연결 설정 확인",
      completedAt,
      runId,
      leaseToken,
    ).run();
    await upsertAttention({
      automationRow: joined.automation,
      runId,
      type: "execution_failed",
      stage: "model",
      code: gatewayError.code,
      retryable: gatewayError.retryable,
      recoveryAction: gatewayError.retryable ? "retry" : "review",
    });
    await recordOperation(actor, {
      automationId: joined.automation.id,
      runId,
      eventType: "run_failed",
      outcome: "failure",
      durationMs: Date.now() - started,
      metadata: {
        stage: "model",
        code: gatewayError.code,
        retryable: gatewayError.retryable,
      },
    });
    await notifyBestEffort({
      automationId: joined.automation.id,
      runId,
      status: "failed",
      title: joined.automation.name,
    });
    const failedRows = await getDb().select().from(executionRuns)
      .where(eq(executionRuns.id, runId)).limit(1);
    if (failedRows[0]) {
      await scheduleAutomaticRetry(actor, joined.automation, failedRows[0]);
    }
  }
  const finalRows = await getDb().select().from(executionRuns)
    .where(eq(executionRuns.id, runId)).limit(1);
  return finalRows[0];
}

export async function runNow(
  actor: RequestActor,
  automationId: string,
  variables?: Record<string, string>,
) {
  const queued = await enqueueExecution(actor, automationId, {
    trigger: "manual",
    variables,
  });
  await processExecutionRun(queued.id);
  return getRun(actor, queued.id);
}

export async function retryRun(actor: RequestActor, runId: string) {
  const target = await readRunWithOwnership(actor, runId);
  if (!["failed", "review_required", "canceled"].includes(target.run.status)) {
    throw new AppError(
      "RUN_NOT_RETRYABLE",
      "실패·검토 필요·취소 실행만 다시 실행할 수 있습니다.",
      409,
    );
  }
  const queued = await enqueueExecution(actor, target.automation.id, {
    trigger: "retry",
    parentRunId: target.run.id,
  });
  await processExecutionRun(queued.id);
  await getD1().prepare(
    `UPDATE attention_items SET
      status = 'resolved', resolved_at = ?
     WHERE run_id = ? AND status IN ('open','processing')`,
  ).bind(new Date().toISOString(), target.run.id).run();
  return getRun(actor, queued.id);
}

export async function cancelRun(actor: RequestActor, runId: string) {
  const target = await readRunWithOwnership(actor, runId);
  if (!["queued", "running"].includes(target.run.status)) {
    throw new AppError("RUN_NOT_CANCELABLE", "취소할 수 없는 실행입니다.", 409);
  }
  const now = new Date().toISOString();
  if (target.run.status === "queued") {
    await getDb().update(executionRuns).set({
      status: "canceled",
      cancelRequestedAt: now,
      completedAt: now,
    }).where(eq(executionRuns.id, runId));
  } else {
    await getDb().update(executionRuns).set({
      cancelRequestedAt: now,
    }).where(eq(executionRuns.id, runId));
  }
  await recordOperation(actor, {
    automationId: target.automation.id,
    runId,
    eventType: "run_cancel_requested",
    outcome: "info",
    metadata: { previousStatus: target.run.status },
  });
  return getRun(actor, runId);
}

export async function getRun(actor: RequestActor, runId: string) {
  await readRunWithOwnership(actor, runId);
  const runRows = await getDb().select().from(executionRuns)
    .where(eq(executionRuns.id, runId)).limit(1);
  const artifactRows = await getDb().select().from(resultArtifacts)
    .where(eq(resultArtifacts.runId, runId)).limit(1);
  if (!runRows[0]) throw new AppError("RUN_NOT_FOUND", "실행이 없습니다.", 404);
  return mapRun(runRows[0], artifactRows[0]);
}

export async function getRunArtifact(actor: RequestActor, runId: string) {
  const target = await readRunWithOwnership(actor, runId);
  const rows = await getDb().select().from(resultArtifacts)
    .where(eq(resultArtifacts.runId, runId)).limit(1);
  const artifact = rows[0];
  if (!artifact) {
    throw new AppError("ARTIFACT_NOT_FOUND", "실행 결과가 없습니다.", 404);
  }
  let rawOutput = artifact.rawOutput ?? undefined;
  if (!rawOutput && artifact.rawOutputRef) {
    const object = await getRuntimeEnv().ARTIFACTS?.get(artifact.rawOutputRef);
    rawOutput = object ? await object.text() : undefined;
  }
  return {
    runId,
    automationId: target.automation.id,
    structuredResult: artifact.structuredResultJson,
    normalizationStatus: artifact.normalizationStatus,
    rawOutput,
    rawOutputBytes: artifact.rawOutputBytes,
    rendererVersion: artifact.rendererVersion,
    createdAt: artifact.createdAt,
  };
}

export async function dispatchDueAutomations(nowIso = new Date().toISOString()) {
  const due = await getDb().select().from(automations).where(and(
    eq(automations.status, "active"),
    lte(automations.nextRunAt, nowIso),
  )).orderBy(asc(automations.nextRunAt)).limit(50);
  const results: Array<{ automationId: string; runId?: string; duplicate: boolean }> = [];
  for (const automationRow of due) {
    const actor = systemActor(automationRow);
    const scheduledFor = automationRow.nextRunAt;
    const key = scheduledIdempotencyKey(automationRow.id, scheduledFor);
    let runId: string | undefined;
    let duplicate = false;
    try {
      await enforceRunLimits(automationRow.id, true);
      const queued = await insertQueuedRun({
        actor,
        automationRow,
        trigger: "scheduled",
        scheduledFor,
        idempotencyKey: key,
      });
      runId = queued.id;
      duplicate = queued.idempotencyKey === key && queued.createdAt !== undefined
        && queued.scheduledFor === scheduledFor
        && queued.status !== "queued";
    } catch (error) {
      if (
        error instanceof AppError
        && ["IDEMPOTENCY_CONFLICT", "DAILY_RUN_LIMIT"].includes(error.code)
      ) {
        duplicate = true;
      } else {
        throw error;
      }
    } finally {
      const nextRunAt = calculateNextRunAt(scheduledFor, {
        scheduleKind: automationRow.scheduleKind,
        weekdays: automationRow.weekdaysJson,
        time: automationRow.time,
        timezone: automationRow.timezone,
        holidayPolicy: automationRow.holidayPolicy,
        holidays: automationRow.holidaysJson,
      });
      await getDb().update(automations).set({
        nextRunAt,
        updatedAt: nowIso,
      }).where(eq(automations.id, automationRow.id));
    }
    results.push({ automationId: automationRow.id, runId, duplicate });
  }
  return results;
}

export async function consumeQueuedRuns(limit = 10) {
  const rows = await getDb().select({ id: executionRuns.id })
    .from(executionRuns)
    .where(and(
      eq(executionRuns.status, "queued"),
      lte(executionRuns.availableAt, new Date().toISOString()),
    ))
    .orderBy(asc(executionRuns.availableAt))
    .limit(limit);
  const results = [];
  for (const row of rows) {
    results.push(await processExecutionRun(row.id));
  }
  return results;
}

export async function reconcileExpiredRuns(nowIso = new Date().toISOString()) {
  const expired = await getDb()
    .select({ run: executionRuns, automation: automations })
    .from(executionRuns)
    .innerJoin(automations, eq(executionRuns.automationId, automations.id))
    .where(and(
      eq(executionRuns.status, "running"),
      lte(executionRuns.leaseUntil, nowIso),
    ))
    .limit(50);
  for (const { run, automation } of expired) {
    const actor = systemActor(automation);
    await getDb().update(executionRuns).set({
      status: "failed",
      completedAt: nowIso,
      errorStage: "worker",
      errorCode: "WORKER_LEASE_EXPIRED",
      errorMessage: safeErrorMessage("WORKER_LEASE_EXPIRED"),
      retryable: true,
      recoveryAction: "자동 재시도",
      leaseToken: null,
      leaseUntil: null,
    }).where(and(
      eq(executionRuns.id, run.id),
      eq(executionRuns.status, "running"),
    ));
    await upsertAttention({
      automationRow: automation,
      runId: run.id,
      type: "worker_orphaned",
      stage: "worker",
      code: "WORKER_LEASE_EXPIRED",
      retryable: true,
      recoveryAction: "retry",
    });
    const updatedRows = await getDb().select().from(executionRuns)
      .where(eq(executionRuns.id, run.id)).limit(1);
    if (updatedRows[0]) {
      await scheduleAutomaticRetry(actor, automation, updatedRows[0]);
    }
  }
  return { reconciled: expired.length };
}

export async function schedulerTick(nowIso = new Date().toISOString()) {
  const dispatched = await dispatchDueAutomations(nowIso);
  const reconciled = await reconcileExpiredRuns(nowIso);
  const consumed = await consumeQueuedRuns(10);
  return {
    dispatched: dispatched.length,
    reconciled: reconciled.reconciled,
    consumed: consumed.length,
  };
}

export async function listRuns(
  actor: RequestActor,
  automationId: string,
  cursor?: string,
) {
  await assertOwnedAutomation(actor, automationId);
  const filters = [eq(executionRuns.automationId, automationId)];
  if (cursor) filters.push(sql`${executionRuns.createdAt} < ${cursor}`);
  const rows = await getDb().select().from(executionRuns)
    .where(and(...filters))
    .orderBy(desc(executionRuns.createdAt))
    .limit(21);
  const page = rows.slice(0, 20);
  return {
    runs: page.map((run) => mapRun(run)),
    nextCursor: rows.length > 20 ? page.at(-1)?.createdAt : undefined,
  };
}

export async function actOnAttentionItem(
  actor: RequestActor,
  attentionId: string,
  action: "retry" | "review" | "ignore" | "reconnect",
) {
  const rows = await getDb()
    .select({ attention: attentionItems, automation: automations })
    .from(attentionItems)
    .innerJoin(automations, eq(attentionItems.automationId, automations.id))
    .where(and(
      eq(attentionItems.id, attentionId),
      eq(automations.ownerId, actor.ownerId),
      eq(automations.workspaceId, actor.workspaceId),
    ))
    .limit(1);
  const target = rows[0];
  if (!target) {
    throw new AppError("ATTENTION_NOT_FOUND", "확인할 작업이 없습니다.", 404);
  }
  if (!["open", "processing"].includes(target.attention.status)) {
    throw new AppError("ATTENTION_ALREADY_RESOLVED", "이미 처리된 작업입니다.", 409);
  }
  const now = new Date().toISOString();
  if (action === "retry") {
    if (!target.attention.retryable || !target.attention.runId) {
      throw new AppError("ATTENTION_NOT_RETRYABLE", "재시도할 수 없는 작업입니다.", 409);
    }
    await getDb().update(attentionItems).set({ status: "processing" })
      .where(eq(attentionItems.id, attentionId));
    const run = await retryRun(actor, target.attention.runId);
    await getDb().update(attentionItems).set({
      status: run.status === "succeeded" ? "resolved" : "open",
      resolvedAt: run.status === "succeeded" ? now : null,
    }).where(eq(attentionItems.id, attentionId));
    return run;
  }
  const status = action === "ignore" ? "ignored" : "resolved";
  await getDb().update(attentionItems).set({
    status,
    resolvedAt: now,
  }).where(eq(attentionItems.id, attentionId));
  await recordOperation(actor, {
    automationId: target.automation.id,
    runId: target.attention.runId ?? undefined,
    eventType: `attention_${action}`,
    outcome: "success",
    metadata: {
      attentionType: target.attention.type,
      previousStatus: target.attention.status,
    },
  });
  return { id: attentionId, status };
}

export async function getOperationalMetrics(actor: RequestActor) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1_000).toISOString();
  const rows = await getDb()
    .select({ run: executionRuns })
    .from(executionRuns)
    .innerJoin(automations, eq(executionRuns.automationId, automations.id))
    .where(and(
      eq(automations.ownerId, actor.ownerId),
      eq(automations.workspaceId, actor.workspaceId),
      sql`${executionRuns.createdAt} >= ${since}`,
    ));
  const completed = rows.filter(({ run }) => (
    ["succeeded", "failed", "review_required", "canceled"].includes(run.status)
  ));
  const succeeded = rows.filter(({ run }) => run.status === "succeeded");
  const reviewRequired = rows.filter(({ run }) => run.status === "review_required");
  const retries = rows.filter(({ run }) => run.trigger === "retry");
  const queued = rows.filter(({ run }) => run.status === "queued");
  const durations = completed
    .map(({ run }) => run.durationMs)
    .filter((value): value is number => typeof value === "number");
  return {
    window: "24h",
    totalRuns: rows.length,
    successRate: completed.length ? succeeded.length / completed.length : 0,
    schemaFailureRate: completed.length
      ? reviewRequired.length / completed.length
      : 0,
    averageLatencyMs: durations.length
      ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length)
      : 0,
    queueDepth: queued.length,
    retryCount: retries.length,
    estimatedCostMicros: rows.reduce(
      (sum, { run }) => sum + (run.usageJson?.estimatedCostMicros ?? 0),
      0,
    ),
    generatedAt: new Date().toISOString(),
  };
}

export async function readiness() {
  const started = Date.now();
  const d1Result = await getD1().prepare(
    "SELECT COUNT(*) AS count FROM automations",
  ).first<{ count: number }>();
  const queueResult = await getD1().prepare(
    `SELECT COUNT(*) AS count FROM execution_runs
     WHERE status IN ('queued','running')`,
  ).first<{ count: number }>();
  const env = getRuntimeEnv();
  const simulatorEnabled = env.SCHEDIO_SIMULATOR_MODE === "enabled";
  const internalAuthReady = Boolean(env.SCHEDIO_INTERNAL_SECRET) || simulatorEnabled;
  return {
    ready: Boolean(d1Result)
      && Boolean(env.OPENAI_API_KEY || simulatorEnabled)
      && internalAuthReady,
    checks: {
      d1: Boolean(d1Result),
      model: env.OPENAI_API_KEY
        ? "openai"
        : simulatorEnabled
          ? "simulator"
          : "missing",
      internalAuth: internalAuthReady ? "configured" : "missing",
      r2: Boolean(env.ARTIFACTS),
      queueDepth: Number(queueResult?.count ?? 0),
    },
    latencyMs: Date.now() - started,
  };
}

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
  automationTriggers,
  domainDefinitionVersions,
  evidenceSnapshots,
  executionRuns,
  memorySchemaVersions,
  memoryMutationProposals,
  memorySnapshots,
  promptVersions,
  replayScenarios,
  resultArtifacts,
  runIntents,
} from "@/db/schema";
import { resolveDomainPack } from "@/lib/domainRegistry";
import { compilePrompt } from "@/lib/promptCompiler";
import { evaluateResult } from "@/lib/resultEvaluator";
import {
  retryBackoffMs,
  scheduledIdempotencyKey,
} from "@/lib/executionReliability";
import { calculateNextRunAt } from "@/lib/schedule";
import type { RequestActor } from "@/lib/server/auth";
import { AppError } from "@/lib/server/errors";
import { deliverRunResults, retryDueDeliveries } from "@/lib/server/deliveryService";
import { collectExecutionContext } from "@/lib/server/inputAdapters";
import {
  mapDomainDefinitionVersion,
  mapMemorySchemaVersion,
  mapMemorySnapshot,
  persistResultSuggestionProposals,
} from "@/lib/server/memoryKernelRepository";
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
import type { EvidenceItem } from "@/types/domain";

const LEASE_MS = 90_000;
const MODEL_TIMEOUT_MS = 45_000;
const MAX_ATTEMPTS = 3;
const MAX_DAILY_RUNS = 50;

function isConstraintError(error: unknown) {
  const message = error && typeof error === "object" && "message" in error
    ? String((error as { message: unknown }).message)
    : String(error);
  return /unique|constraint/i.test(message);
}
const MAX_CONCURRENT_RUNS = 1;
const RAW_OUTPUT_R2_THRESHOLD = 64 * 1024;
export const PROMPT_COMPILER_VERSION = "schedio-prompt-compiler-v2";
export const RESULT_VALIDATOR_VERSION = "schedio-result-validator-v2";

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
  const [promptRows, snapshotRows, domainRows, previousResultRows] = await Promise.all([
    db.select().from(promptVersions).where(and(
      eq(promptVersions.automationId, automationRow.id),
      eq(promptVersions.version, automationRow.promptVersion),
    )).limit(1),
    db.select().from(memorySnapshots).where(and(
      eq(memorySnapshots.automationId, automationRow.id),
      eq(memorySnapshots.version, automationRow.memoryVersion),
    )).limit(1),
    db.select().from(domainDefinitionVersions).where(and(
      eq(domainDefinitionVersions.automationId, automationRow.id),
      eq(domainDefinitionVersions.version, automationRow.domainDefinitionVersion),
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
  const domainDefinition = domainRows[0];
  if (!prompt || !snapshot || !domainDefinition) {
    throw new AppError(
      "PINNED_CONTEXT_MISSING",
      "실행할 프롬프트 또는 메모리 버전이 없습니다.",
      409,
    );
  }
  return {
    prompt,
    snapshot,
    domainDefinition,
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
  runIntentId?: string;
  pinned?: {
    prompt: typeof promptVersions.$inferSelect;
    snapshot: typeof memorySnapshots.$inferSelect;
    domainDefinition: typeof domainDefinitionVersions.$inferSelect;
    executionInput: ExecutionInput;
    evidenceItems: EvidenceItem[];
    evidenceCoverage?: { required: number; satisfied: number; missingRequirementIds: string[] };
    compiledPrompt: string;
    inputHash: string;
    attempt: number;
    availableAt: string;
    refreshEvidence?: boolean;
  };
}) {
  const automation = mapAutomation(input.automationRow);
  const context = input.pinned
    ? undefined
    : await currentPinnedContext(input.automationRow);
  const prompt = input.pinned?.prompt ?? context?.prompt;
  const snapshot = input.pinned?.snapshot ?? context?.snapshot;
  const domainDefinitionRow = input.pinned?.domainDefinition ?? context?.domainDefinition;
  if (!prompt || !snapshot || !domainDefinitionRow) {
    throw new AppError("PINNED_CONTEXT_MISSING", "실행 컨텍스트가 없습니다.", 409);
  }
  const domainDefinition = mapDomainDefinitionVersion(domainDefinitionRow);
  const pack = resolveDomainPack(domainDefinition.packId);
  if (
    domainDefinition.packRef.implementationDigest !== "sha256:legacy"
    && (
      domainDefinition.packRef.version !== pack.manifest.version
      || domainDefinition.packRef.contractVersion !== pack.manifest.contractVersion
      || domainDefinition.packRef.implementationDigest !== pack.manifest.implementationDigest
    )
  ) {
    throw new AppError("PINNED_DOMAIN_PACK_MISMATCH", "고정된 Domain pack 버전 또는 다이제스트가 현재 런타임과 일치하지 않습니다.", 409);
  }
  const packRef = {
    id: pack.manifest.id,
    version: pack.manifest.version,
    contractVersion: pack.manifest.contractVersion,
    implementationDigest: pack.manifest.implementationDigest,
  } as const;
  const collected = input.pinned && !input.pinned.refreshEvidence
    ? {
        executionInput: input.pinned.executionInput,
        evidenceItems: input.pinned.evidenceItems,
        evidenceCoverage: input.pinned.evidenceCoverage ?? {
          required: 0,
          satisfied: 0,
          missingRequirementIds: [],
        },
      }
    : await collectExecutionContext({
      automation,
      trigger: input.trigger,
      scheduledFor: input.scheduledFor,
      variables: input.pinned?.executionInput.variables ?? input.variables,
      previousRunSummary: input.pinned?.executionInput.previousRunSummary ?? context?.previousRunSummary,
      evidenceRequirements: domainDefinition.evidenceRequirements,
    });
  const executionInput = collected.executionInput;
  const evidenceItems = collected.evidenceItems;
  const evidenceCoverage = collected.evidenceCoverage;
  const memorySnapshot = mapMemorySnapshot(snapshot);
  const compiledPrompt = input.pinned && !input.pinned.refreshEvidence
    ? input.pinned.compiledPrompt
    : compilePrompt({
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
    memoryRecords: memorySnapshot.records,
    domainDefinition,
    evidenceItems,
    executionInput,
    });
  const inputHash = input.pinned && !input.pinned.refreshEvidence
    ? input.pinned.inputHash
    : await sha256(JSON.stringify(executionInput));
  const runId = createId("run");
  const evidenceSnapshotId = createId("evidence-snapshot");
  const checkpointId = createId("checkpoint");
  const now = new Date().toISOString();
  const idempotencyKey = input.idempotencyKey
    ?? `${automation.id}:${input.trigger}:${runId}`;
  const availableAt = input.pinned?.availableAt ?? now;
  const attempt = input.pinned?.attempt ?? 1;

  try {
    const d1 = getD1();
    await d1.batch([
      d1.prepare(
        `INSERT INTO execution_runs (
          id, automation_id, trigger, status, prompt_version, prompt_version_id,
          memory_version, memory_snapshot_id, memory_schema_version,
          domain_definition_version, evidence_snapshot_id, checkpoint_id,
          run_intent_id, pack_id, pack_version, pack_contract_version,
          pack_implementation_digest, parent_run_id, idempotency_key, input_json,
          input_hash, compiled_prompt, scheduled_for, available_at, attempt,
          max_attempts, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).bind(
        runId,
        automation.id,
        input.trigger,
        "queued",
        prompt.version,
        prompt.id,
        snapshot.version,
        snapshot.id,
        snapshot.schemaVersion,
        snapshot.domainDefinitionVersion,
        evidenceSnapshotId,
        checkpointId,
        input.runIntentId ?? null,
        packRef.id,
        packRef.version,
        packRef.contractVersion,
        packRef.implementationDigest,
        input.parentRunId ?? null,
        idempotencyKey,
        JSON.stringify(executionInput),
        inputHash,
        compiledPrompt,
        input.scheduledFor ?? null,
        availableAt,
        attempt,
        MAX_ATTEMPTS,
        now,
      ),
      d1.prepare(
        `INSERT INTO evidence_snapshots (
          id, automation_id, run_id, domain_definition_version, items_json,
          pack_ref_json, coverage_json, captured_at, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?)`,
      ).bind(
        evidenceSnapshotId,
        automation.id,
        runId,
        domainDefinition.version,
        JSON.stringify(evidenceItems),
        JSON.stringify(packRef),
        JSON.stringify(evidenceCoverage),
        executionInput.capturedAt,
        now,
      ),
      d1.prepare(
        `INSERT INTO execution_checkpoints (
          id, run_id, automation_id, prompt_version_id, prompt_compiler_version,
          memory_snapshot_id, memory_schema_version, domain_definition_version,
          pack_ref_json, evidence_snapshot_id, result_validator_version, model,
          created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).bind(
        checkpointId,
        runId,
        automation.id,
        prompt.id,
        PROMPT_COMPILER_VERSION,
        snapshot.id,
        snapshot.schemaVersion,
        domainDefinition.version,
        JSON.stringify(packRef),
        evidenceSnapshotId,
        RESULT_VALIDATOR_VERSION,
        automation.model,
        now,
      ),
      d1.prepare(
        `INSERT INTO operation_events (
          id, workspace_id, owner_id, automation_id, run_id, event_type,
          outcome, duration_ms, metadata_json, created_at
        ) VALUES (?, ?, ?, ?, ?, 'run_queued', 'success', NULL, ?, ?)`,
      ).bind(
        createId("operation"),
        input.actor.workspaceId,
        input.actor.ownerId,
        automation.id,
        runId,
        JSON.stringify({
          trigger: input.trigger,
          promptVersion: prompt.version,
          memoryVersion: snapshot.version,
          attempt,
        }),
        now,
      ),
    ]);
  } catch (error) {
    if (isConstraintError(error)) {
      const rows = await getDb().select().from(executionRuns)
        .where(eq(executionRuns.idempotencyKey, idempotencyKey))
        .limit(1);
      if (rows[0]) return rows[0];
      throw new AppError("IDEMPOTENCY_CONFLICT", "중복 실행 요청입니다.", 409);
    }
    throw error;
  }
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
    idempotencyKey?: string;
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
    idempotencyKey: input.idempotencyKey,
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
  const [promptRows, snapshotRows, domainRows, evidenceRows] = await Promise.all([
    getDb().select().from(promptVersions)
      .where(eq(promptVersions.id, failedRun.promptVersionId)).limit(1),
    getDb().select().from(memorySnapshots)
      .where(eq(memorySnapshots.id, failedRun.memorySnapshotId)).limit(1),
    getDb().select().from(domainDefinitionVersions).where(and(
      eq(domainDefinitionVersions.automationId, failedRun.automationId),
      eq(domainDefinitionVersions.version, failedRun.domainDefinitionVersion),
    )).limit(1),
    failedRun.evidenceSnapshotId
      ? getDb().select().from(evidenceSnapshots)
          .where(eq(evidenceSnapshots.id, failedRun.evidenceSnapshotId)).limit(1)
      : Promise.resolve([]),
  ]);
  if (!promptRows[0] || !snapshotRows[0] || !domainRows[0]) return;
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
      domainDefinition: domainRows[0],
      executionInput: failedRun.inputJson,
      evidenceItems: evidenceRows[0]?.itemsJson ?? [],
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
  const [snapshotRows, domainRows, evidenceRows, schemaRows] = await Promise.all([
    getDb().select().from(memorySnapshots)
      .where(eq(memorySnapshots.id, joined.run.memorySnapshotId)).limit(1),
    getDb().select().from(domainDefinitionVersions).where(and(
      eq(domainDefinitionVersions.automationId, joined.run.automationId),
      eq(domainDefinitionVersions.version, joined.run.domainDefinitionVersion),
    )).limit(1),
    getDb().select().from(evidenceSnapshots)
      .where(eq(evidenceSnapshots.runId, runId)).limit(1),
    getDb().select().from(memorySchemaVersions).where(and(
      eq(memorySchemaVersions.automationId, joined.run.automationId),
      eq(memorySchemaVersions.version, joined.run.memorySchemaVersion),
    )).limit(1),
  ]);
  const snapshot = snapshotRows[0];
  const domainDefinitionRow = domainRows[0];
  const memorySchemaRow = schemaRows[0];
  if (!snapshot || !domainDefinitionRow || !memorySchemaRow) {
    throw new AppError("MEMORY_SNAPSHOT_MISSING", "실행 메모리가 없습니다.", 500);
  }
  const memorySnapshot = mapMemorySnapshot(snapshot);
  const domainDefinition = mapDomainDefinitionVersion(domainDefinitionRow);
  const started = Date.now();
  try {
    const modelResult = await executeModel({
      compiledPrompt: joined.run.compiledPrompt,
      memoryRecords: memorySnapshot.records,
      memoryVersion: snapshot.version,
      reportSchema: domainDefinition.reportSchema,
      configuredModel: joined.automation.model,
      timeoutMs: MODEL_TIMEOUT_MS,
    });
    const validationSummary = evaluateResult({
      result: modelResult.structuredResult,
      evidenceItems: evidenceRows[0]?.itemsJson ?? [],
      schemaValid: !modelResult.needsReview,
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
          structured_result_json, normalization_status, renderer_version,
          validation_summary_json, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      ).bind(
        createId("artifact"),
        runId,
        storedRaw.rawOutput,
        storedRaw.rawOutputRef,
        storedRaw.bytes,
        JSON.stringify(modelResult.structuredResult),
        modelResult.normalizationStatus,
        "result-blocks-v1",
        JSON.stringify(validationSummary),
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
    try {
      const freshAutomationRows = await getDb().select().from(automations)
        .where(eq(automations.id, joined.automation.id)).limit(1);
      const proposalResult = await persistResultSuggestionProposals({
        actor,
        automationRow: freshAutomationRows[0] ?? joined.automation,
        run: mapRun(joined.run),
        result: modelResult.structuredResult,
        memorySnapshot,
        memorySchema: mapMemorySchemaVersion(memorySchemaRow),
        domainDefinition,
      });
      await recordOperation(actor, {
        automationId: joined.automation.id,
        runId,
        eventType: proposalResult.failures.length
          ? "result_proposals_partially_persisted"
          : "result_proposals_persisted",
        outcome: proposalResult.failures.length ? "failure" : "success",
        metadata: {
          proposalCount: proposalResult.proposals.length,
          failureCount: proposalResult.failures.length,
        },
      });
    } catch (error) {
      await recordOperation(actor, {
        automationId: joined.automation.id,
        runId,
        eventType: "result_proposals_persist_failed",
        outcome: "failure",
        metadata: {
          code: error instanceof AppError ? error.code : "RESULT_PROPOSAL_PERSIST_FAILED",
        },
      });
    }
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
    await deliverRunResults(joined.automation.id, runId);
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
  requestedIdempotencyKey?: string,
) {
  const automationRow = await assertOwnedAutomation(actor, automationId);
  const intentKey = requestedIdempotencyKey?.trim()
    ? `manual:${automationId}:${requestedIdempotencyKey.trim().slice(0, 128)}`
    : `manual:${automationId}:${crypto.randomUUID()}`;
  const intentId = createId("run-intent");
  try {
    await getDb().insert(runIntents).values({
      id: intentId,
      automationId,
      triggerType: "manual",
      idempotencyKey: intentKey,
      status: "pending",
      missedRunPolicy: "run_once",
      payloadJson: variables ?? {},
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    if (!isConstraintError(error)) throw error;
    const existing = await getDb().select().from(runIntents).where(eq(runIntents.idempotencyKey, intentKey)).limit(1);
    if (existing[0]?.runId) return getRun(actor, existing[0].runId);
    throw new AppError("RUN_INTENT_IN_PROGRESS", "같은 실행 요청이 이미 처리 중입니다.", 409, true);
  }
  const queued = await insertQueuedRun({
    actor,
    automationRow,
    trigger: "manual",
    variables,
    idempotencyKey: intentKey,
    runIntentId: intentId,
  });
  await getDb().update(runIntents).set({
    status: "materialized",
    runId: queued.id,
    materializedAt: new Date().toISOString(),
  }).where(eq(runIntents.id, intentId));
  await processExecutionRun(queued.id);
  return getRun(actor, queued.id);
}

export async function runTriggered(input: {
  actor: RequestActor;
  automationId: string;
  trigger: "event" | "webhook";
  triggerDefinitionId: string;
  variables?: Record<string, string>;
  idempotencyKey: string;
  missedRunPolicy: "skip" | "run_once" | "catch_up";
}) {
  const automationRow = await assertOwnedAutomation(input.actor, input.automationId);
  const key = `${input.trigger}:${input.triggerDefinitionId}:${input.idempotencyKey.slice(0, 128)}`;
  const existingIntent = await getDb().select().from(runIntents)
    .where(eq(runIntents.idempotencyKey, key)).limit(1);
  if (existingIntent[0]?.runId) return getRun(input.actor, existingIntent[0].runId);
  if (existingIntent[0]) {
    const materialized = await getDb().select({ id: executionRuns.id }).from(executionRuns)
      .where(eq(executionRuns.idempotencyKey, key)).limit(1);
    if (materialized[0]?.id) return getRun(input.actor, materialized[0].id);
    throw new AppError("RUN_INTENT_IN_PROGRESS", "같은 trigger 요청이 이미 처리 중입니다.", 409, true);
  }
  const intentId = createId("run-intent");
  try {
    await getDb().insert(runIntents).values({
      id: intentId,
      automationId: input.automationId,
      triggerDefinitionId: input.triggerDefinitionId,
      triggerType: input.trigger,
      idempotencyKey: key,
      status: "pending",
      missedRunPolicy: input.missedRunPolicy,
      payloadJson: input.variables ?? {},
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    if (!isConstraintError(error)) throw error;
    const existing = await getDb().select().from(runIntents).where(eq(runIntents.idempotencyKey, key)).limit(1);
    if (existing[0]?.runId) return getRun(input.actor, existing[0].runId);
    const materialized = await getDb().select({ id: executionRuns.id }).from(executionRuns)
      .where(eq(executionRuns.idempotencyKey, key)).limit(1);
    if (materialized[0]?.id) return getRun(input.actor, materialized[0].id);
    throw new AppError("RUN_INTENT_IN_PROGRESS", "같은 trigger 요청이 이미 처리 중입니다.", 409, true);
  }
  const queued = await insertQueuedRun({
    actor: input.actor,
    automationRow,
    trigger: input.trigger,
    variables: input.variables,
    idempotencyKey: key,
    runIntentId: intentId,
  });
  await getDb().update(runIntents).set({ status: "materialized", runId: queued.id, materializedAt: new Date().toISOString() })
    .where(eq(runIntents.id, intentId));
  return getRun(input.actor, queued.id);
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

export async function replayRun(
  actor: RequestActor,
  sourceRunId: string,
  input: {
    mode: "same_evidence" | "refresh_evidence";
    name?: string;
    variableOverrides?: Record<string, string>;
  },
) {
  if (!(input.mode === "same_evidence" || input.mode === "refresh_evidence")) {
    throw new AppError("VALIDATION_ERROR", "Replay mode가 올바르지 않습니다.", 400);
  }
  const target = await readRunWithOwnership(actor, sourceRunId);
  const [promptRows, snapshotRows, domainRows, evidenceRows] = await Promise.all([
    getDb().select().from(promptVersions).where(eq(promptVersions.id, target.run.promptVersionId)).limit(1),
    getDb().select().from(memorySnapshots).where(eq(memorySnapshots.id, target.run.memorySnapshotId)).limit(1),
    getDb().select().from(domainDefinitionVersions).where(and(
      eq(domainDefinitionVersions.automationId, target.run.automationId),
      eq(domainDefinitionVersions.version, target.run.domainDefinitionVersion),
    )).limit(1),
    getDb().select().from(evidenceSnapshots).where(eq(evidenceSnapshots.runId, sourceRunId)).limit(1),
  ]);
  if (!promptRows[0] || !snapshotRows[0] || !domainRows[0] || !evidenceRows[0]) {
    throw new AppError("REPLAY_CHECKPOINT_INCOMPLETE", "Replay에 필요한 고정 체크포인트가 없습니다.", 409);
  }
  const now = new Date().toISOString();
  const scenarioId = createId("scenario");
  const variables = {
    ...target.run.inputJson.variables,
    ...(input.variableOverrides ?? {}),
  };
  await getDb().insert(replayScenarios).values({
    id: scenarioId,
    automationId: target.run.automationId,
    sourceRunId,
    mode: input.mode,
    name: input.name?.trim().slice(0, 120) || `Replay ${now}`,
    variableOverridesJson: input.variableOverrides ?? {},
    status: "queued",
    createdById: actor.ownerId,
    createdAt: now,
  });
  try {
    const replayInput: ExecutionInput = {
      ...target.run.inputJson,
      source: "replay",
      capturedAt: now,
      variables,
    };
    const compiledPrompt = input.variableOverrides && Object.keys(input.variableOverrides).length
      ? `${target.run.compiledPrompt}\n\n[Replay scenario overrides]\n${JSON.stringify(input.variableOverrides)}`
      : target.run.compiledPrompt;
    const queued = await insertQueuedRun({
      actor,
      automationRow: target.automation,
      trigger: "replay",
      parentRunId: sourceRunId,
      idempotencyKey: `replay:${scenarioId}`,
      pinned: {
        prompt: promptRows[0],
        snapshot: snapshotRows[0],
        domainDefinition: domainRows[0],
        executionInput: replayInput,
        evidenceItems: evidenceRows[0].itemsJson,
        evidenceCoverage: evidenceRows[0].coverageJson ?? undefined,
        compiledPrompt,
        inputHash: await sha256(JSON.stringify(replayInput)),
        attempt: 1,
        availableAt: now,
        refreshEvidence: input.mode === "refresh_evidence",
      },
    });
    await processExecutionRun(queued.id);
    const [source, result] = await Promise.all([getRun(actor, sourceRunId), getRun(actor, queued.id)]);
    const [sourceProposalRows, resultProposalRows] = await Promise.all([
      getDb().select().from(memoryMutationProposals).where(and(
        eq(memoryMutationProposals.runId, sourceRunId),
        eq(memoryMutationProposals.source, "result_suggestion"),
      )),
      getDb().select().from(memoryMutationProposals).where(and(
        eq(memoryMutationProposals.runId, queued.id),
        eq(memoryMutationProposals.source, "result_suggestion"),
      )),
    ]);
    const comparison = {
      sourceRunId,
      resultRunId: queued.id,
      sourceStatus: source.status,
      resultStatus: result.status,
      headlineChanged: source.artifact?.structuredResult.headline !== result.artifact?.structuredResult.headline,
      sourceCitationCoverage: source.artifact?.validationSummary?.citationCoverage ?? null,
      resultCitationCoverage: result.artifact?.validationSummary?.citationCoverage ?? null,
      sourceProposalCount: source.artifact?.structuredResult.nextRunSuggestions.length ?? 0,
      resultProposalCount: result.artifact?.structuredResult.nextRunSuggestions.length ?? 0,
      sourcePersistedProposals: sourceProposalRows.map((proposal) => ({
        id: proposal.id,
        resultItemId: proposal.resultItemId,
        status: proposal.status,
      })),
      resultPersistedProposals: resultProposalRows.map((proposal) => ({
        id: proposal.id,
        resultItemId: proposal.resultItemId,
        status: proposal.status,
      })),
      sourceProposalsUnchanged: sourceProposalRows.every((proposal) => proposal.runId === sourceRunId),
    };
    await getDb().update(replayScenarios).set({
      resultRunId: queued.id,
      status: result.status === "failed" ? "failed" : "completed",
      comparisonJson: comparison,
      completedAt: new Date().toISOString(),
    }).where(eq(replayScenarios.id, scenarioId));
    return { scenarioId, run: result, comparison };
  } catch (error) {
    await getDb().update(replayScenarios).set({ status: "failed", completedAt: new Date().toISOString() })
      .where(eq(replayScenarios.id, scenarioId));
    throw error;
  }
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
    validationSummary: artifact.validationSummaryJson ?? undefined,
    createdAt: artifact.createdAt,
  };
}

export async function dispatchDueAutomations(nowIso = new Date().toISOString()) {
  const due = await getDb().select().from(automations).where(and(
    eq(automations.status, "active"),
    lte(automations.nextRunAt, nowIso),
  )).orderBy(asc(automations.nextRunAt)).limit(50);
  const results: Array<{ automationId: string; runId?: string; duplicate: boolean; errorCode?: string }> = [];
  for (const automationRow of due) {
    const actor = systemActor(automationRow);
    const scheduledFor = automationRow.nextRunAt;
    const key = scheduledIdempotencyKey(automationRow.id, scheduledFor);
    const scheduleTriggerRows = await getDb().select({
      missedRunPolicy: automationTriggers.missedRunPolicy,
    }).from(automationTriggers).where(and(
      eq(automationTriggers.automationId, automationRow.id),
      eq(automationTriggers.triggerType, "schedule"),
      eq(automationTriggers.enabled, true),
    )).limit(1);
    const missedRunPolicy = scheduleTriggerRows[0]?.missedRunPolicy ?? "run_once";
    let runId: string | undefined;
    let duplicate = false;
    let intentId: string | undefined;
    try {
      intentId = createId("run-intent");
      const isMissed = Date.parse(nowIso) - Date.parse(scheduledFor) > 60_000;
      if (missedRunPolicy === "skip" && isMissed) {
        try {
          await getDb().insert(runIntents).values({
            id: intentId,
            automationId: automationRow.id,
            triggerType: "schedule",
            scheduledFor,
            idempotencyKey: key,
            status: "superseded",
            missedRunPolicy,
            payloadJson: {},
            errorCode: "MISSED_RUN_SKIPPED",
            createdAt: nowIso,
          });
        } catch (error) {
          if (!isConstraintError(error)) throw error;
          duplicate = true;
        }
        const nextRunAt = calculateNextRunAt(nowIso, {
          scheduleKind: automationRow.scheduleKind,
          weekdays: automationRow.weekdaysJson,
          time: automationRow.time,
          timezone: automationRow.timezone,
          holidayPolicy: automationRow.holidayPolicy,
          holidays: automationRow.holidaysJson,
        });
        await getDb().update(automations).set({ nextRunAt, updatedAt: nowIso }).where(and(
          eq(automations.id, automationRow.id),
          eq(automations.nextRunAt, scheduledFor),
        ));
        results.push({ automationId: automationRow.id, duplicate, errorCode: "MISSED_RUN_SKIPPED" });
        continue;
      }
      try {
        await getDb().insert(runIntents).values({
          id: intentId,
          automationId: automationRow.id,
          triggerType: "schedule",
          scheduledFor,
          idempotencyKey: key,
          status: "pending",
          missedRunPolicy,
          payloadJson: {},
          createdAt: nowIso,
        });
      } catch (error) {
        if (!isConstraintError(error)) throw error;
        const existing = await getDb().select().from(runIntents)
          .where(eq(runIntents.idempotencyKey, key)).limit(1);
        intentId = existing[0]?.id;
        duplicate = true;
      }
      await enforceRunLimits(automationRow.id, true);
      const queued = await insertQueuedRun({
        actor,
        automationRow,
        trigger: "scheduled",
        scheduledFor,
        idempotencyKey: key,
        runIntentId: intentId,
      });
      runId = queued.id;
      duplicate = queued.idempotencyKey === key && queued.createdAt !== undefined
        && queued.scheduledFor === scheduledFor
        && queued.status !== "queued";
      if (intentId) {
        await getDb().update(runIntents).set({
          status: "materialized",
          runId,
          materializedAt: nowIso,
        }).where(eq(runIntents.id, intentId));
      }
      const nextRunBase = missedRunPolicy === "catch_up" ? scheduledFor : nowIso;
      const nextRunAt = calculateNextRunAt(nextRunBase, {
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
      }).where(and(
        eq(automations.id, automationRow.id),
        eq(automations.nextRunAt, scheduledFor),
      ));
    } catch (error) {
      if (
        error instanceof AppError
        && ["IDEMPOTENCY_CONFLICT", "DAILY_RUN_LIMIT"].includes(error.code)
      ) {
        duplicate = true;
      } else {
        const errorCode = error instanceof AppError ? error.code : "RUN_INTENT_FAILED";
        if (intentId) {
          await getDb().update(runIntents).set({ status: "failed", errorCode })
            .where(eq(runIntents.id, intentId));
        }
        results.push({ automationId: automationRow.id, duplicate, errorCode });
        continue;
      }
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
  const retriedDeliveries = await retryDueDeliveries(nowIso);
  return { reconciled: expired.length, retriedDeliveries };
}

export async function schedulerTick(nowIso = new Date().toISOString()) {
  const dispatched = await dispatchDueAutomations(nowIso);
  const reconciled = await reconcileExpiredRuns(nowIso);
  const consumed = await consumeQueuedRuns(10);
  return {
    dispatched: dispatched.length,
    reconciled: reconciled.reconciled,
    retriedDeliveries: reconciled.retriedDeliveries,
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

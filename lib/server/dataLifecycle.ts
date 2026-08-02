import { and, eq, inArray, lte } from "drizzle-orm";
import { getD1, getDb } from "@/db";
import {
  attentionItems,
  automations,
  automationTriggers,
  dataLifecycleJobs,
  deliveryAttempts,
  deliveryTargets,
  domainDefinitionVersions,
  evaluationRuns,
  evaluationSuites,
  evidenceSnapshots,
  executionCheckpoints,
  executionRuns,
  memoryEvents,
  memoryItems,
  memoryMutationProposals,
  memoryRecordEvents,
  memoryRecords,
  memorySchemaVersions,
  memorySnapshots,
  operationEvents,
  promptVersions,
  replayScenarios,
  resultArtifacts,
  runIntents,
  scheduleTriggerDefinitionVersions,
  userUpdateMemoryRecordEvents,
  userUpdates,
} from "@/db/schema";
import {
  automationConfirmationNameDigest,
  automationErasurePreviewGuardMatches,
  issueAutomationErasurePreviewGuard,
} from "@/lib/automationErasureGuard";
import type { RequestActor } from "@/lib/server/auth";
import type { DataLifecycleJob } from "@/types/platform";
import type {
  AutomationErasureConfirmationInput,
  AutomationErasurePreviewInput,
  AutomationErasurePreviewPayload,
} from "@/types/automation";
import { AppError } from "@/lib/server/errors";
import { getRuntimeEnv } from "@/lib/server/runtimeEnv";
import {
  assertOwnedAutomation,
  createId,
} from "@/lib/server/schedioRepository";
import {
  DEFAULT_SCHEDULER_OBSERVATION_RETENTION_DAYS,
  purgeSchedulerTickObservations,
} from "@/lib/schedulerRetention";

export const DATA_RETENTION_POLICY = {
  rawOutputDays: 90,
  operationEventDays: 180,
  resolvedAttentionDays: 180,
  schedulerTickObservationDays: DEFAULT_SCHEDULER_OBSERVATION_RETENTION_DAYS,
  structuredAutomationData: "until_user_deletion",
} as const;

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function mapLifecycleJob(row: typeof dataLifecycleJobs.$inferSelect): DataLifecycleJob {
  return {
    id: row.id,
    automationId: row.automationId ?? undefined,
    jobType: row.jobType,
    status: row.status,
    resultRef: row.resultRef ?? undefined,
    contentHash: row.contentHash ?? undefined,
    attempts: row.attempts,
    errorCode: row.errorCode ?? undefined,
    createdAt: row.createdAt,
    completedAt: row.completedAt ?? undefined,
  };
}

export async function createAutomationExportJob(
  actor: RequestActor,
  automationId: string,
  idempotencyKey?: string,
) {
  await assertOwnedAutomation(actor, automationId);
  const key = `automation-export:${automationId}:${(idempotencyKey?.trim() || crypto.randomUUID()).slice(0, 128)}`;
  const existing = await getDb().select().from(dataLifecycleJobs)
    .where(eq(dataLifecycleJobs.idempotencyKey, key)).limit(1);
  if (existing[0]) return mapLifecycleJob(existing[0]);
  const now = new Date().toISOString();
  const id = createId("data-job");
  await getDb().insert(dataLifecycleJobs).values({
    id,
    workspaceId: actor.workspaceId,
    ownerId: actor.ownerId,
    automationId,
    jobType: "automation_export",
    idempotencyKey: key,
    status: "pending",
    payloadJson: { automationId },
    attempts: 0,
    availableAt: now,
    createdAt: now,
  }).onConflictDoNothing();
  const rows = await getDb().select().from(dataLifecycleJobs)
    .where(eq(dataLifecycleJobs.idempotencyKey, key)).limit(1);
  return mapLifecycleJob(rows[0]);
}

export async function getDataLifecycleJob(actor: RequestActor, jobId: string) {
  const rows = await getDb().select().from(dataLifecycleJobs).where(and(
    eq(dataLifecycleJobs.id, jobId),
    eq(dataLifecycleJobs.ownerId, actor.ownerId),
    eq(dataLifecycleJobs.workspaceId, actor.workspaceId),
  )).limit(1);
  if (!rows[0]) throw new AppError("DATA_JOB_NOT_FOUND", "데이터 작업을 찾을 수 없습니다.", 404);
  return mapLifecycleJob(rows[0]);
}

export async function downloadAutomationExport(actor: RequestActor, jobId: string) {
  const job = await getDataLifecycleJob(actor, jobId);
  if (job.jobType !== "automation_export" || job.status !== "succeeded" || !job.resultRef) {
    throw new AppError("EXPORT_NOT_READY", "내보내기 파일이 아직 준비되지 않았습니다.", 409, true);
  }
  const object = await getRuntimeEnv().ARTIFACTS?.get(job.resultRef);
  if (!object) throw new AppError("EXPORT_OBJECT_NOT_FOUND", "내보내기 파일을 찾을 수 없습니다.", 404);
  return object.text();
}

async function enqueueR2Deletion(input: {
  actor: RequestActor;
  refs: string[];
  artifactId?: string;
}) {
  if (!input.refs.length) return;
  const normalizedRefs = [...new Set(input.refs)].sort();
  const digest = await sha256(JSON.stringify({ refs: normalizedRefs, artifactId: input.artifactId ?? null }));
  const now = new Date().toISOString();
  await getDb().insert(dataLifecycleJobs).values({
    id: createId("data-job"),
    workspaceId: input.actor.workspaceId,
    ownerId: input.actor.ownerId,
    automationId: null,
    jobType: "r2_delete",
    idempotencyKey: `r2-delete:${digest}`,
    status: "pending",
    payloadJson: {
      refs: normalizedRefs,
      ...(input.artifactId ? { artifactId: input.artifactId } : {}),
    },
    attempts: 0,
    availableAt: now,
    createdAt: now,
  }).onConflictDoNothing();
}

export async function exportAutomationData(
  actor: RequestActor,
  automationId: string,
) {
  const automation = await assertOwnedAutomation(actor, automationId);
  const db = getDb();
  const [
    prompts,
    domainDefinitions,
    memorySchemas,
    records,
    mutationProposals,
    recordEvents,
    items,
    events,
    snapshots,
    runs,
    updates,
    attention,
    operations,
    triggers,
    intents,
    checkpoints,
    replays,
    targets,
    suites,
  ] = await Promise.all([
    db.select().from(promptVersions)
      .where(eq(promptVersions.automationId, automationId)),
    db.select().from(domainDefinitionVersions)
      .where(eq(domainDefinitionVersions.automationId, automationId)),
    db.select().from(memorySchemaVersions)
      .where(eq(memorySchemaVersions.automationId, automationId)),
    db.select().from(memoryRecords)
      .where(eq(memoryRecords.automationId, automationId)),
    db.select().from(memoryMutationProposals)
      .where(eq(memoryMutationProposals.automationId, automationId)),
    db.select().from(memoryRecordEvents)
      .where(eq(memoryRecordEvents.automationId, automationId)),
    db.select().from(memoryItems)
      .where(eq(memoryItems.automationId, automationId)),
    db.select().from(memoryEvents)
      .where(eq(memoryEvents.automationId, automationId)),
    db.select().from(memorySnapshots)
      .where(eq(memorySnapshots.automationId, automationId)),
    db.select().from(executionRuns)
      .where(eq(executionRuns.automationId, automationId)),
    db.select().from(userUpdates)
      .where(eq(userUpdates.automationId, automationId)),
    db.select().from(attentionItems)
      .where(eq(attentionItems.automationId, automationId)),
    db.select().from(operationEvents)
      .where(and(
        eq(operationEvents.automationId, automationId),
        eq(operationEvents.ownerId, actor.ownerId),
        eq(operationEvents.workspaceId, actor.workspaceId),
      )),
    db.select().from(automationTriggers)
      .where(eq(automationTriggers.automationId, automationId)),
    db.select().from(runIntents)
      .where(eq(runIntents.automationId, automationId)),
    db.select().from(executionCheckpoints)
      .where(eq(executionCheckpoints.automationId, automationId)),
    db.select().from(replayScenarios)
      .where(eq(replayScenarios.automationId, automationId)),
    db.select().from(deliveryTargets)
      .where(eq(deliveryTargets.automationId, automationId)),
    db.select().from(evaluationSuites)
      .where(eq(evaluationSuites.automationId, automationId)),
  ]);
  const runIds = runs.map((run) => run.id);
  const triggerIds = triggers.map((trigger) => trigger.id);
  const triggerVersions = triggerIds.length
    ? await db.select().from(scheduleTriggerDefinitionVersions)
        .where(inArray(scheduleTriggerDefinitionVersions.triggerId, triggerIds))
    : [];
  const updateIds = updates.map((update) => update.id);
  const updateEventLinks = updateIds.length
    ? await db.select().from(userUpdateMemoryRecordEvents)
        .where(inArray(userUpdateMemoryRecordEvents.userUpdateId, updateIds))
    : [];
  const artifacts = runIds.length
    ? await db.select().from(resultArtifacts)
        .where(inArray(resultArtifacts.runId, runIds))
    : [];
  const evidence = runIds.length
    ? await db.select().from(evidenceSnapshots)
        .where(inArray(evidenceSnapshots.runId, runIds))
    : [];
  const targetIds = targets.map((target) => target.id);
  const attempts = targetIds.length
    ? await db.select().from(deliveryAttempts)
        .where(inArray(deliveryAttempts.targetId, targetIds))
    : [];
  const suiteIds = suites.map((suite) => suite.id);
  const suiteRuns = suiteIds.length
    ? await db.select().from(evaluationRuns)
        .where(inArray(evaluationRuns.suiteId, suiteIds))
    : [];
  const r2 = getRuntimeEnv().ARTIFACTS;
  const exportedArtifacts = await Promise.all(artifacts.map(async (artifact) => {
    let rawOutput = artifact.rawOutput ?? undefined;
    if (!rawOutput && artifact.rawOutputRef && r2) {
      rawOutput = await r2.get(artifact.rawOutputRef).then(
        (object) => object?.text(),
      );
    }
    return {
      ...artifact,
      rawOutput,
      rawOutputRef: artifact.rawOutputRef ? "external_object_included" : null,
    };
  }));

  return {
    schemaVersion: 5,
    exportedAt: new Date().toISOString(),
    retentionPolicy: DATA_RETENTION_POLICY,
    automation,
    promptVersions: prompts,
    domainDefinitionVersions: domainDefinitions,
    memorySchemaVersions: memorySchemas,
    memoryRecords: records,
    memoryMutationProposals: mutationProposals,
    memoryRecordEvents: recordEvents,
    memoryItems: items,
    memoryEvents: events,
    memorySnapshots: snapshots,
    executionRuns: runs,
    evidenceSnapshots: evidence,
    resultArtifacts: exportedArtifacts,
    userUpdates: updates,
    userUpdateMemoryRecordEvents: updateEventLinks,
    attentionItems: attention,
    operationEvents: operations,
    automationTriggers: triggers,
    scheduleTriggerDefinitionVersions: triggerVersions,
    runIntents: intents,
    executionCheckpoints: checkpoints,
    replayScenarios: replays,
    deliveryTargets: targets,
    deliveryAttempts: attempts,
    evaluationSuites: suites,
    evaluationRuns: suiteRuns,
  };
}

export async function processDataLifecycleJobs(
  nowIso = new Date().toISOString(),
  limit = 10,
) {
  const rows = await getDb().select().from(dataLifecycleJobs).where(and(
    eq(dataLifecycleJobs.status, "pending"),
    lte(dataLifecycleJobs.availableAt, nowIso),
  )).limit(Math.min(Math.max(limit, 1), 25));
  let succeeded = 0;
  let failed = 0;
  for (const job of rows) {
    const claimed = await getD1().prepare(
      `UPDATE data_lifecycle_jobs
       SET status = 'running', started_at = ?, attempts = attempts + 1
       WHERE id = ? AND status = 'pending'`,
    ).bind(nowIso, job.id).run();
    if (!claimed.meta.changes) continue;
    try {
      const r2 = getRuntimeEnv().ARTIFACTS;
      if (!r2) throw new Error("R2_BINDING_MISSING");
      if (job.jobType === "automation_export") {
        const automationId = String(job.payloadJson.automationId ?? job.automationId ?? "");
        const actor: RequestActor = {
          ownerId: job.ownerId,
          workspaceId: job.workspaceId,
          displayName: job.ownerId,
        };
        const data = await exportAutomationData(actor, automationId);
        const body = JSON.stringify(data);
        const contentHash = await sha256(body);
        const ref = `exports/${job.id}.json`;
        await r2.put(ref, body, {
          httpMetadata: { contentType: "application/json; charset=utf-8" },
          customMetadata: { sha256: contentHash },
        });
        await getDb().update(dataLifecycleJobs).set({
          status: "succeeded",
          resultRef: ref,
          contentHash,
          errorCode: null,
          completedAt: new Date().toISOString(),
        }).where(eq(dataLifecycleJobs.id, job.id));
      } else {
        const refs = Array.isArray(job.payloadJson.refs)
          ? job.payloadJson.refs.filter((ref): ref is string => typeof ref === "string" && Boolean(ref))
          : [];
        if (refs.length) await r2.delete(refs);
        const artifactId = typeof job.payloadJson.artifactId === "string"
          ? job.payloadJson.artifactId
          : undefined;
        if (artifactId) {
          await getD1().prepare(
            `UPDATE result_artifacts
             SET raw_output = NULL, raw_output_ref = NULL, raw_output_bytes = 0
             WHERE id = ?`,
          ).bind(artifactId).run();
        }
        await getDb().update(dataLifecycleJobs).set({
          status: "succeeded",
          errorCode: null,
          completedAt: new Date().toISOString(),
        }).where(eq(dataLifecycleJobs.id, job.id));
      }
      succeeded += 1;
    } catch (error) {
      const attempts = job.attempts + 1;
      const retry = attempts < 5;
      await getDb().update(dataLifecycleJobs).set({
        status: retry ? "pending" : "failed",
        errorCode: error instanceof Error ? error.message.slice(0, 120) : "DATA_JOB_FAILED",
        availableAt: retry
          ? new Date(Date.parse(nowIso) + 2 ** attempts * 60_000).toISOString()
          : nowIso,
        completedAt: retry ? null : new Date().toISOString(),
      }).where(eq(dataLifecycleJobs.id, job.id));
      failed += 1;
    }
  }
  return { claimed: rows.length, succeeded, failed };
}

async function readOwnedAutomationForErasure(actor: RequestActor, automationId: string) {
  const rows = await getDb().select().from(automations).where(and(
    eq(automations.id, automationId),
    eq(automations.ownerId, actor.ownerId),
    eq(automations.workspaceId, actor.workspaceId),
  )).limit(1);
  if (!rows[0]) {
    throw new AppError("AUTOMATION_NOT_FOUND", "자동화를 찾을 수 없습니다.", 404);
  }
  return rows[0];
}

function assertAutomationErasureReady(
  automation: typeof automations.$inferSelect,
  input: AutomationErasurePreviewInput,
) {
  if (automation.revision !== input.expectedRevision) {
    throw new AppError(
      "VERSION_CONFLICT",
      "자동화 변경이 충돌했습니다.",
      409,
    );
  }
  if (automation.status !== "archived") {
    throw new AppError(
      "AUTOMATION_NOT_ARCHIVED",
      "영구 삭제 전 자동화를 먼저 보관해야 합니다.",
      409,
    );
  }
  if (input.confirmationName !== automation.name) {
    throw new AppError(
      "DELETE_CONFIRMATION_MISMATCH",
      "자동화 이름이 일치하지 않습니다.",
      400,
    );
  }
}

export async function previewAutomationPermanentDeletion(
  actor: RequestActor,
  automationId: string,
  input: AutomationErasurePreviewInput,
  previewedAt = new Date().toISOString(),
): Promise<AutomationErasurePreviewPayload> {
  const automation = await readOwnedAutomationForErasure(actor, automationId);
  assertAutomationErasureReady(automation, input);
  return {
    automationId,
    automationName: automation.name,
    revision: automation.revision,
    dataRemoval: "all_automation_data",
    previewGuard: await issueAutomationErasurePreviewGuard({
      automationId,
      ownerId: actor.ownerId,
      workspaceId: actor.workspaceId,
      expectedRevision: input.expectedRevision,
      confirmationName: input.confirmationName,
      previewedAt,
      signingSecret: getRuntimeEnv().SCHEDIO_INTERNAL_SECRET,
    }),
  };
}

export async function deleteAutomationPermanently(
  actor: RequestActor,
  automationId: string,
  input: AutomationErasureConfirmationInput,
) {
  const automation = await readOwnedAutomationForErasure(actor, automationId);
  assertAutomationErasureReady(automation, input);
  const now = new Date().toISOString();
  if (!(await automationErasurePreviewGuardMatches({
    automationId,
    ownerId: actor.ownerId,
    workspaceId: actor.workspaceId,
    expectedRevision: input.expectedRevision,
    confirmationName: input.confirmationName,
    guard: input.previewGuard,
    evaluatedAt: now,
    signingSecret: getRuntimeEnv().SCHEDIO_INTERNAL_SECRET,
  }))) {
    throw new AppError(
      "ERASURE_PREVIEW_STALE",
      "영구 삭제 조건이 달라졌습니다. 최신 상태로 다시 미리 보세요.",
      409,
    );
  }

  const artifactRows = await getDb()
    .select({ ref: resultArtifacts.rawOutputRef })
    .from(resultArtifacts)
    .innerJoin(executionRuns, eq(resultArtifacts.runId, executionRuns.id))
    .where(eq(executionRuns.automationId, automationId));
  const exportJobRows = await getDb().select({ ref: dataLifecycleJobs.resultRef })
    .from(dataLifecycleJobs).where(eq(dataLifecycleJobs.automationId, automationId));
  const d1 = getD1();
  const authorizationId = createId("erasure-authorization");
  const operationId = createId("operation");
  const confirmationNameDigest = automationConfirmationNameDigest(input.confirmationName);
  await d1.batch([
    d1.prepare(
      `INSERT INTO automation_erasure_authorizations (
        id, automation_id, owner_id, workspace_id, automation_revision,
        confirmation_name_digest, state, approved_by_id, approved_at,
        consumed_by_id, consumed_at
      )
      SELECT ?, id, owner_id, workspace_id, revision,
             ?, 'approved', ?, ?, NULL, NULL
      FROM automations
      WHERE id = ? AND owner_id = ? AND workspace_id = ?
        AND revision = ? AND status = 'archived' AND name = ?`,
    ).bind(
      authorizationId,
      confirmationNameDigest,
      actor.ownerId,
      now,
      automationId,
      actor.ownerId,
      actor.workspaceId,
      input.expectedRevision,
      input.confirmationName,
    ),
    d1.prepare(
      `INSERT INTO operation_events (
        id, workspace_id, owner_id, automation_id, run_id,
        event_type, outcome, duration_ms, metadata_json, created_at
      ) VALUES (
        ?,
        (SELECT workspace_id FROM automation_erasure_authorizations
         WHERE id = ? AND automation_id = ? AND owner_id = ? AND workspace_id = ?
           AND automation_revision = ? AND confirmation_name_digest = ?
           AND state = 'approved' AND consumed_at IS NULL),
        (SELECT owner_id FROM automation_erasure_authorizations
         WHERE id = ? AND automation_id = ? AND owner_id = ? AND workspace_id = ?
           AND automation_revision = ? AND confirmation_name_digest = ?
           AND state = 'approved' AND consumed_at IS NULL),
        NULL, NULL, 'automation_deleted', 'success', NULL, ?, ?
      )`,
    ).bind(
      operationId,
      authorizationId,
      automationId,
      actor.ownerId,
      actor.workspaceId,
      input.expectedRevision,
      confirmationNameDigest,
      authorizationId,
      automationId,
      actor.ownerId,
      actor.workspaceId,
      input.expectedRevision,
      confirmationNameDigest,
      JSON.stringify({
        automationId,
        authorizationId,
        automationRevision: input.expectedRevision,
        confirmationNameDigest,
        dataRemoved: true,
      }),
      now,
    ),
    d1.prepare(
      `DELETE FROM delivery_attempts
       WHERE target_id IN (SELECT id FROM delivery_targets WHERE automation_id = ?)`,
    ).bind(automationId),
    d1.prepare(
      `DELETE FROM evaluation_runs
       WHERE suite_id IN (SELECT id FROM evaluation_suites WHERE automation_id = ?)`,
    ).bind(automationId),
    d1.prepare("DELETE FROM replay_scenarios WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM execution_checkpoints WHERE automation_id = ?").bind(automationId),
    d1.prepare(
      `DELETE FROM user_update_memory_record_events
       WHERE user_update_id IN (SELECT id FROM user_updates WHERE automation_id = ?)`,
    ).bind(automationId),
    d1.prepare("DELETE FROM user_updates WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM attention_items WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM evidence_snapshots WHERE automation_id = ?").bind(automationId),
    d1.prepare(
      `DELETE FROM result_artifacts
       WHERE run_id IN (SELECT id FROM execution_runs WHERE automation_id = ?)`,
    ).bind(automationId),
    d1.prepare("DELETE FROM execution_runs WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM run_intents WHERE automation_id = ?").bind(automationId),
    d1.prepare(
      `DELETE FROM schedule_trigger_definition_versions
       WHERE trigger_id IN (SELECT id FROM automation_triggers WHERE automation_id = ?)`,
    ).bind(automationId),
    d1.prepare("DELETE FROM automation_triggers WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM delivery_targets WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM evaluation_suites WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM memory_record_events WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM memory_mutation_proposals WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM memory_records WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM memory_events WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM memory_snapshots WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM memory_items WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM domain_definition_versions WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM memory_schema_versions WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM prompt_versions WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM operation_events WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM data_lifecycle_jobs WHERE automation_id = ?").bind(automationId),
    d1.prepare(
      `UPDATE automation_erasure_authorizations
       SET state = 'consumed', consumed_by_id = ?, consumed_at = ?
       WHERE id = ? AND automation_id = ? AND owner_id = ? AND workspace_id = ?
         AND automation_revision = ? AND confirmation_name_digest = ?
         AND state = 'approved' AND consumed_at IS NULL`,
    ).bind(
      actor.ownerId,
      now,
      authorizationId,
      automationId,
      actor.ownerId,
      actor.workspaceId,
      input.expectedRevision,
      confirmationNameDigest,
    ),
    d1.prepare(
      `DELETE FROM automations
       WHERE id = ? AND owner_id = ? AND workspace_id = ? AND revision = ?
         AND EXISTS (
           SELECT 1 FROM automation_erasure_authorizations
           WHERE id = ? AND automation_id = automations.id
             AND owner_id = automations.owner_id
             AND workspace_id = automations.workspace_id
             AND automation_revision = automations.revision
             AND confirmation_name_digest = ?
             AND state = 'consumed' AND consumed_by_id = ? AND consumed_at = ?
         )`,
    ).bind(
      automationId,
      actor.ownerId,
      actor.workspaceId,
      input.expectedRevision,
      authorizationId,
      confirmationNameDigest,
      actor.ownerId,
      now,
    ),
  ]);

  const r2 = getRuntimeEnv().ARTIFACTS;
  const refs = artifactRows
    .map((row) => row.ref)
    .concat(exportJobRows.map((row) => row.ref))
    .filter((ref): ref is string => Boolean(ref));
  if (refs.length) {
    try {
      if (!r2) throw new Error("R2_BINDING_MISSING");
      await r2.delete(refs);
    } catch {
      await enqueueR2Deletion({ actor, refs });
      console.error(JSON.stringify({
        level: "error",
        event: "deleted_automation_r2_cleanup_failed",
        objectCount: refs.length,
      }));
    }
  }
}

export async function runRetentionSweep(
  now = new Date(),
) {
  const rawCutoff = new Date(
    now.getTime() - DATA_RETENTION_POLICY.rawOutputDays * 86_400_000,
  ).toISOString();
  const operationsCutoff = new Date(
    now.getTime() - DATA_RETENTION_POLICY.operationEventDays * 86_400_000,
  ).toISOString();
  const attentionCutoff = new Date(
    now.getTime() - DATA_RETENTION_POLICY.resolvedAttentionDays * 86_400_000,
  ).toISOString();
  const d1 = getD1();
  const expired = await d1.prepare(
    `SELECT ra.id, ra.raw_output_ref AS rawOutputRef,
            a.owner_id AS ownerId, a.workspace_id AS workspaceId, a.owner AS displayName
     FROM result_artifacts ra
     JOIN execution_runs er ON er.id = ra.run_id
     JOIN automations a ON a.id = er.automation_id
     WHERE ra.created_at < ?
       AND (ra.raw_output IS NOT NULL OR ra.raw_output_ref IS NOT NULL)`,
  ).bind(rawCutoff).all<{
    id: string;
    rawOutputRef: string | null;
    ownerId: string;
    workspaceId: string;
    displayName: string;
  }>();
  const r2 = getRuntimeEnv().ARTIFACTS;
  let purgedRawOutputs = 0;

  for (const artifact of expired.results) {
    if (artifact.rawOutputRef) {
      try {
        if (!r2) throw new Error("R2_BINDING_MISSING");
        await r2.delete(artifact.rawOutputRef);
      } catch {
        await enqueueR2Deletion({
          actor: {
            ownerId: artifact.ownerId,
            workspaceId: artifact.workspaceId,
            displayName: artifact.displayName,
          },
          refs: [artifact.rawOutputRef],
          artifactId: artifact.id,
        });
        console.error(JSON.stringify({
          level: "error",
          event: "retention_r2_delete_failed",
          artifactId: artifact.id,
        }));
        continue;
      }
    }
    await d1.prepare(
      `UPDATE result_artifacts
       SET raw_output = NULL, raw_output_ref = NULL, raw_output_bytes = 0
       WHERE id = ?`,
    ).bind(artifact.id).run();
    purgedRawOutputs += 1;
  }

  const [operationsResult, attentionResult] = await d1.batch([
    d1.prepare("DELETE FROM operation_events WHERE created_at < ?")
      .bind(operationsCutoff),
    d1.prepare(
      `DELETE FROM attention_items
       WHERE status IN ('resolved','ignored') AND resolved_at < ?`,
    ).bind(attentionCutoff),
  ]);
  const schedulerRetention = await purgeSchedulerTickObservations({
    d1,
    now,
    retentionDaysValue: getRuntimeEnv().SCHEDIO_SCHEDULER_OBSERVATION_RETENTION_DAYS,
  });

  return {
    purgedRawOutputs,
    purgedOperationEvents: operationsResult.meta.changes,
    purgedAttentionItems: attentionResult.meta.changes,
    ...schedulerRetention,
    completedAt: now.toISOString(),
  };
}

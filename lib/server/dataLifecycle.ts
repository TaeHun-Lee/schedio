import { and, eq, inArray } from "drizzle-orm";
import { getD1, getDb } from "@/db";
import {
  attentionItems,
  executionRuns,
  memoryEvents,
  memoryItems,
  memorySnapshots,
  operationEvents,
  promptVersions,
  resultArtifacts,
  userUpdates,
} from "@/db/schema";
import type { RequestActor } from "@/lib/server/auth";
import { AppError } from "@/lib/server/errors";
import { getRuntimeEnv } from "@/lib/server/runtimeEnv";
import {
  assertOwnedAutomation,
  createId,
} from "@/lib/server/schedioRepository";

export const DATA_RETENTION_POLICY = {
  rawOutputDays: 90,
  operationEventDays: 180,
  resolvedAttentionDays: 180,
  structuredAutomationData: "until_user_deletion",
} as const;

export async function exportAutomationData(
  actor: RequestActor,
  automationId: string,
) {
  const automation = await assertOwnedAutomation(actor, automationId);
  const db = getDb();
  const [
    prompts,
    items,
    events,
    snapshots,
    runs,
    updates,
    attention,
    operations,
  ] = await Promise.all([
    db.select().from(promptVersions)
      .where(eq(promptVersions.automationId, automationId)),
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
  ]);
  const runIds = runs.map((run) => run.id);
  const artifacts = runIds.length
    ? await db.select().from(resultArtifacts)
        .where(inArray(resultArtifacts.runId, runIds))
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
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    retentionPolicy: DATA_RETENTION_POLICY,
    automation,
    promptVersions: prompts,
    memoryItems: items,
    memoryEvents: events,
    memorySnapshots: snapshots,
    executionRuns: runs,
    resultArtifacts: exportedArtifacts,
    userUpdates: updates,
    attentionItems: attention,
    operationEvents: operations,
  };
}

export async function deleteAutomationPermanently(
  actor: RequestActor,
  automationId: string,
  input: {
    expectedRevision: number;
    confirmationName: string;
  },
) {
  const automation = await assertOwnedAutomation(actor, automationId);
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

  const artifactRows = await getDb()
    .select({ ref: resultArtifacts.rawOutputRef })
    .from(resultArtifacts)
    .innerJoin(executionRuns, eq(resultArtifacts.runId, executionRuns.id))
    .where(eq(executionRuns.automationId, automationId));
  const d1 = getD1();
  const now = new Date().toISOString();
  await d1.batch([
    d1.prepare("DELETE FROM user_updates WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM attention_items WHERE automation_id = ?").bind(automationId),
    d1.prepare(
      `DELETE FROM result_artifacts
       WHERE run_id IN (SELECT id FROM execution_runs WHERE automation_id = ?)`,
    ).bind(automationId),
    d1.prepare("DELETE FROM execution_runs WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM memory_events WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM memory_snapshots WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM memory_items WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM prompt_versions WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM operation_events WHERE automation_id = ?").bind(automationId),
    d1.prepare("DELETE FROM automations WHERE id = ? AND owner_id = ? AND workspace_id = ?")
      .bind(automationId, actor.ownerId, actor.workspaceId),
    d1.prepare(
      `INSERT INTO operation_events (
        id, workspace_id, owner_id, automation_id, run_id,
        event_type, outcome, duration_ms, metadata_json, created_at
      ) VALUES (?, ?, ?, NULL, NULL, 'automation_deleted', 'success', NULL, ?, ?)`,
    ).bind(
      createId("operation"),
      actor.workspaceId,
      actor.ownerId,
      JSON.stringify({ dataRemoved: true }),
      now,
    ),
  ]);

  const r2 = getRuntimeEnv().ARTIFACTS;
  const refs = artifactRows
    .map((row) => row.ref)
    .filter((ref): ref is string => Boolean(ref));
  if (r2 && refs.length) {
    try {
      await r2.delete(refs);
    } catch {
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
    `SELECT id, raw_output_ref AS rawOutputRef
     FROM result_artifacts
     WHERE created_at < ?
       AND (raw_output IS NOT NULL OR raw_output_ref IS NOT NULL)`,
  ).bind(rawCutoff).all<{ id: string; rawOutputRef: string | null }>();
  const r2 = getRuntimeEnv().ARTIFACTS;
  let purgedRawOutputs = 0;

  for (const artifact of expired.results) {
    if (artifact.rawOutputRef && r2) {
      try {
        await r2.delete(artifact.rawOutputRef);
      } catch {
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

  return {
    purgedRawOutputs,
    purgedOperationEvents: operationsResult.meta.changes,
    purgedAttentionItems: attentionResult.meta.changes,
    completedAt: now.toISOString(),
  };
}

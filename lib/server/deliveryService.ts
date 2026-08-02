import { and, eq, lte } from "drizzle-orm";
import { getDb } from "@/db";
import { deliveryAttempts, deliveryTargets, executionRuns, resultArtifacts } from "@/db/schema";
import {
  executeClaimedWebhookAttempt,
  isDeliveryPublicationEligible,
} from "@/lib/deliveryReliability";
import { assertSafePublicUrl } from "@/lib/evidenceFabric";

function deliveryId() {
  return `delivery-attempt-${crypto.randomUUID()}`;
}

async function attemptDelivery(target: typeof deliveryTargets.$inferSelect, runId: string, attempt: number) {
  const now = new Date().toISOString();
  const idempotencyKey = `${target.id}:${runId}:${attempt}`;
  const id = deliveryId();
  const artifactRows = await getDb().select({
    artifact: resultArtifacts,
    runStatus: executionRuns.status,
  }).from(resultArtifacts)
    .innerJoin(executionRuns, eq(resultArtifacts.runId, executionRuns.id))
    .where(eq(resultArtifacts.runId, runId)).limit(1);
  const artifact = artifactRows[0]?.artifact;
  if (!artifact || !isDeliveryPublicationEligible(
    artifact.validationSummaryJson,
    artifactRows[0]?.runStatus,
  )) return;
  if (target.channel === "in_app") {
    await getDb().insert(deliveryAttempts).values({
      id, targetId: target.id, runId, status: "succeeded", attempt,
      idempotencyKey, createdAt: now, completedAt: now,
    }).onConflictDoNothing();
    return;
  }
  if (target.channel !== "webhook") {
    await getDb().insert(deliveryAttempts).values({
      id, targetId: target.id, runId, status: "unsupported", attempt,
      idempotencyKey, errorCode: "CHANNEL_NOT_CONNECTED", createdAt: now, completedAt: now,
    }).onConflictDoNothing();
    return;
  }
  await executeClaimedWebhookAttempt({
    attempt,
    claim: async () => {
      const claimed = await getDb().insert(deliveryAttempts).values({
        id,
        targetId: target.id,
        runId,
        status: "pending",
        attempt,
        idempotencyKey,
        createdAt: now,
      }).onConflictDoNothing();
      return Number(claimed.meta.changes ?? 0) === 1;
    },
    send: async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12_000);
      try {
        const url = assertSafePublicUrl(target.configJson.url ?? "");
        return await fetch(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-schedio-delivery-id": idempotencyKey,
          },
          body: JSON.stringify({
            event: "schedio.report.ready",
            runId,
            result: artifact.structuredResultJson,
            validation: artifact.validationSummaryJson,
          }),
          redirect: "manual",
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }
    },
    finalizedAt: () => new Date().toISOString(),
    finalize: async (finalization) => {
      const finalized = await getDb().update(deliveryAttempts).set({
        status: finalization.status,
        responseCode: finalization.responseCode ?? null,
        errorCode: finalization.errorCode ?? null,
        nextAttemptAt: finalization.nextAttemptAt ?? null,
        completedAt: finalization.completedAt ?? null,
      }).where(and(
        eq(deliveryAttempts.id, id),
        eq(deliveryAttempts.targetId, target.id),
        eq(deliveryAttempts.runId, runId),
        eq(deliveryAttempts.status, "pending"),
        eq(deliveryAttempts.attempt, attempt),
        eq(deliveryAttempts.idempotencyKey, idempotencyKey),
      ));
      if (Number(finalized.meta.changes ?? 0) !== 1) {
        throw new Error("DELIVERY_ATTEMPT_FINALIZE_CONFLICT");
      }
    },
  });
}

export async function deliverRunResults(automationId: string, runId: string) {
  const targets = await getDb().select().from(deliveryTargets).where(and(
    eq(deliveryTargets.automationId, automationId),
    eq(deliveryTargets.enabled, true),
  ));
  await Promise.allSettled(targets.map((target) => attemptDelivery(target, runId, 1)));
}

export async function retryDueDeliveries(now = new Date().toISOString()) {
  const rows = await getDb().select({ attempt: deliveryAttempts, target: deliveryTargets })
    .from(deliveryAttempts)
    .innerJoin(deliveryTargets, eq(deliveryAttempts.targetId, deliveryTargets.id))
    .where(and(
      eq(deliveryAttempts.status, "retrying"),
      lte(deliveryAttempts.nextAttemptAt, now),
    )).limit(50);
  let claimed = 0;
  await Promise.allSettled(rows.map(async ({ attempt, target }) => {
    const claimedAttempt = await getDb().update(deliveryAttempts).set({
      status: "failed",
      nextAttemptAt: null,
      completedAt: now,
    }).where(and(
      eq(deliveryAttempts.id, attempt.id),
      eq(deliveryAttempts.status, "retrying"),
    ));
    if (!claimedAttempt.meta.changes) return;
    claimed += 1;
    await attemptDelivery(target, attempt.runId, attempt.attempt + 1);
  }));
  return claimed;
}

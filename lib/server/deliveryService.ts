import { and, eq, lte } from "drizzle-orm";
import { getDb } from "@/db";
import { deliveryAttempts, deliveryTargets, resultArtifacts } from "@/db/schema";
import { assertSafePublicUrl } from "@/lib/evidenceFabric";

function deliveryId() {
  return `delivery-attempt-${crypto.randomUUID()}`;
}

async function attemptDelivery(target: typeof deliveryTargets.$inferSelect, runId: string, attempt: number) {
  const now = new Date().toISOString();
  const idempotencyKey = `${target.id}:${runId}:${attempt}`;
  const id = deliveryId();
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
  const artifactRows = await getDb().select().from(resultArtifacts)
    .where(eq(resultArtifacts.runId, runId)).limit(1);
  const artifact = artifactRows[0];
  if (!artifact) return;
  let responseCode: number | undefined;
  let errorCode: string | undefined;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const url = assertSafePublicUrl(target.configJson.url ?? "");
    const response = await fetch(url, {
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
    responseCode = response.status;
    if (!response.ok) errorCode = `HTTP_${response.status}`;
  } catch (error) {
    errorCode = error instanceof Error && error.name === "AbortError"
      ? "DELIVERY_TIMEOUT"
      : "DELIVERY_FAILED";
  } finally {
    clearTimeout(timeout);
  }
  const shouldRetry = Boolean(errorCode) && attempt < 3;
  await getDb().insert(deliveryAttempts).values({
    id,
    targetId: target.id,
    runId,
    status: errorCode ? shouldRetry ? "retrying" : "failed" : "succeeded",
    attempt,
    idempotencyKey,
    responseCode,
    errorCode,
    nextAttemptAt: shouldRetry ? new Date(Date.now() + 2 ** attempt * 60_000).toISOString() : null,
    createdAt: now,
    completedAt: shouldRetry ? null : now,
  }).onConflictDoNothing();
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

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  deliveryTransportFailure,
  executeClaimedWebhookAttempt,
  isDeliveryPublicationEligible,
  projectDeliveryAttemptFinalization,
  type DeliveryAttemptFinalization,
} from "../lib/deliveryReliability.ts";

test("publication eligibility is fail-closed and requires an exact pass on a succeeded run", () => {
  assert.equal(isDeliveryPublicationEligible({ publicationDecision: { outcome: "pass" } }, "succeeded"), true);
  assert.equal(isDeliveryPublicationEligible({ publicationDecision: { outcome: "pass" } }, "review_required"), false);
  assert.equal(isDeliveryPublicationEligible({ citationCoverage: 1 }, "succeeded"), false);
  assert.equal(isDeliveryPublicationEligible({ publicationDecision: { outcome: "blocked" } }, "succeeded"), false);
  assert.equal(isDeliveryPublicationEligible({ publicationDecision: { outcome: "data_insufficient" } }, "succeeded"), false);
  assert.equal(isDeliveryPublicationEligible({ publicationDecision: { outcome: "review" } }, "succeeded"), false);
  assert.equal(isDeliveryPublicationEligible(null, "succeeded"), false);
});

test("two concurrent local attempts claim once and send one webhook", async () => {
  const rows = new Map<string, "pending" | DeliveryAttemptFinalization["status"]>();
  const key = "target-1:run-1:1";
  let sends = 0;
  let finalizations = 0;
  const execute = () => executeClaimedWebhookAttempt({
    attempt: 1,
    claim: async () => {
      await Promise.resolve();
      if (rows.has(key)) return false;
      rows.set(key, "pending");
      return true;
    },
    send: async () => {
      sends += 1;
      await Promise.resolve();
      return { ok: true, status: 204 };
    },
    finalizedAt: () => "2026-07-30T00:00:00.000Z",
    finalize: async (finalization) => {
      assert.equal(rows.get(key), "pending");
      finalizations += 1;
      rows.set(key, finalization.status);
    },
  });

  const outcomes = (await Promise.all([execute(), execute()])).map((result) => result.outcome).sort();
  assert.deepEqual(outcomes, ["duplicate", "finalized"]);
  assert.equal(sends, 1);
  assert.equal(finalizations, 1);
  assert.equal(rows.get(key), "succeeded");
});

test("an existing attempt in any persisted status suppresses the outbound side effect", async () => {
  for (const status of ["pending", "succeeded", "retrying", "failed", "unsupported"] as const) {
    let sends = 0;
    let finalizations = 0;
    const result = await executeClaimedWebhookAttempt({
      attempt: 1,
      claim: async () => false,
      send: async () => {
        sends += 1;
        return { ok: true, status: 200 };
      },
      finalizedAt: () => "2026-07-30T00:00:00.000Z",
      finalize: async () => {
        finalizations += 1;
      },
    });
    assert.equal(result.outcome, "duplicate", status);
    assert.equal(sends, 0, status);
    assert.equal(finalizations, 0, status);
  }
});

test("HTTP, timeout, and third-attempt failures finalize deterministic retry states", () => {
  assert.deepEqual(projectDeliveryAttemptFinalization({
    attempt: 1,
    transport: { responseCode: 200 },
    finalizedAt: "2026-07-30T00:00:00.000Z",
  }), {
    status: "succeeded",
    responseCode: 200,
    completedAt: "2026-07-30T00:00:00.000Z",
  });
  assert.deepEqual(projectDeliveryAttemptFinalization({
    attempt: 1,
    transport: { responseCode: 503, errorCode: "HTTP_503" },
    finalizedAt: "2026-07-30T00:00:00.000Z",
  }), {
    status: "retrying",
    responseCode: 503,
    errorCode: "HTTP_503",
    nextAttemptAt: "2026-07-30T00:02:00.000Z",
  });
  const timeout = new Error("private upstream detail");
  timeout.name = "AbortError";
  assert.deepEqual(deliveryTransportFailure(timeout), { errorCode: "DELIVERY_TIMEOUT" });
  assert.deepEqual(projectDeliveryAttemptFinalization({
    attempt: 3,
    transport: deliveryTransportFailure(timeout),
    finalizedAt: "2026-07-30T00:00:00.000Z",
  }), {
    status: "failed",
    errorCode: "DELIVERY_TIMEOUT",
    completedAt: "2026-07-30T00:00:00.000Z",
  });
});

test("claimed transport responses and aborts flow through the same finalizer", async () => {
  const finalized: DeliveryAttemptFinalization[] = [];
  await executeClaimedWebhookAttempt({
    attempt: 1,
    claim: async () => true,
    send: async () => ({ ok: false, status: 429 }),
    finalizedAt: () => "2026-07-30T00:00:00.000Z",
    finalize: async (value) => {
      finalized.push(value);
    },
  });
  const abort = new Error("private timeout detail");
  abort.name = "AbortError";
  await executeClaimedWebhookAttempt({
    attempt: 3,
    claim: async () => true,
    send: async () => {
      throw abort;
    },
    finalizedAt: () => "2026-07-30T00:00:00.000Z",
    finalize: async (value) => {
      finalized.push(value);
    },
  });
  assert.deepEqual(finalized, [
    {
      status: "retrying",
      responseCode: 429,
      errorCode: "HTTP_429",
      nextAttemptAt: "2026-07-30T00:02:00.000Z",
    },
    {
      status: "failed",
      errorCode: "DELIVERY_TIMEOUT",
      completedAt: "2026-07-30T00:00:00.000Z",
    },
  ]);
  assert.doesNotMatch(JSON.stringify(finalized), /private timeout detail/);
});

test("delivery source claims pending before fetch and finalizes the exact row by CAS", () => {
  const root = process.cwd();
  const delivery = readFileSync(join(root, "lib/server/deliveryService.ts"), "utf8");
  const execution = readFileSync(join(root, "lib/server/executionService.ts"), "utf8");
  const webhook = delivery.slice(
    delivery.indexOf("await executeClaimedWebhookAttempt({"),
    delivery.indexOf("export async function deliverRunResults"),
  );

  assert.ok(delivery.indexOf("if (!artifact || !isDeliveryPublicationEligible")
    < delivery.indexOf("await executeClaimedWebhookAttempt({"));
  assert.ok(webhook.indexOf('status: "pending"') < webhook.indexOf("return await fetch(url"));
  assert.match(webhook, /\.onConflictDoNothing\(\)/);
  assert.match(webhook, /claimed\.meta\.changes/);
  assert.equal((webhook.match(/insert\(deliveryAttempts\)/g) ?? []).length, 1);
  assert.match(webhook, /update\(deliveryAttempts\)\.set\(\{/);
  assert.match(webhook, /finalized\.meta\.changes/);
  for (const predicate of [
    "deliveryAttempts.id, id",
    "deliveryAttempts.targetId, target.id",
    "deliveryAttempts.runId, runId",
    'deliveryAttempts.status, "pending"',
    "deliveryAttempts.attempt, attempt",
    "deliveryAttempts.idempotencyKey, idempotencyKey",
  ]) assert.ok(webhook.includes(predicate), predicate);
  assert.match(webhook, /"x-schedio-delivery-id": idempotencyKey/);
  assert.match(webhook, /event: "schedio\.report\.ready"/);
  assert.match(webhook, /result: artifact\.structuredResultJson/);
  assert.match(webhook, /validation: artifact\.validationSummaryJson/);

  const retry = delivery.slice(delivery.indexOf("export async function retryDueDeliveries"));
  assert.ok(retry.indexOf('eq(deliveryAttempts.status, "retrying")')
    < retry.indexOf("attemptDelivery(target, attempt.runId, attempt.attempt + 1)"));
  assert.match(delivery, /innerJoin\(executionRuns, eq\(resultArtifacts\.runId, executionRuns\.id\)\)/);
  assert.match(delivery, /isDeliveryPublicationEligible\(\s*artifact\.validationSummaryJson,\s*artifactRows\[0\]\?\.runStatus/);
  assert.match(execution, /const publicationPassed = validationSummary\.publicationDecision\?\.outcome === "pass"/);
  assert.doesNotMatch(execution, /const publicationPassed = legacyGenericPipeline\s*\|\|/);
  assert.match(execution, /const status = modelResult\.needsReview \|\| !publicationPassed \? "review_required" : "succeeded"/);
  assert.match(execution, /const publicationSideEffectsAllowed = status === "succeeded" && publicationPassed/);
  assert.match(execution, /if \(publicationSideEffectsAllowed\) await deliverRunResults\(joined\.automation\.id, runId\)/);
  assert.ok(execution.indexOf("if (publicationSideEffectsAllowed) {")
    < execution.indexOf("persistResultSuggestionProposals({"));
});

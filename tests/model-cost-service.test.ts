import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  createPinnedModelProfile,
  type ModelCostGateDecision,
} from "../lib/modelPricing.ts";
import {
  withPinnedRetryModelProfile,
  type RetryModelCostGatePath,
} from "../lib/server/executionService.ts";
import type { ModelProfileRef } from "../types/platform.ts";

const retryPaths: readonly RetryModelCostGatePath[] = [
  "manual_retry",
  "replay",
  "automatic_retry",
];

const legacyProfile: ModelProfileRef = {
  provider: "openai",
  model: "gpt-4.1-mini",
};

test("manual retry, replay, and automatic retry stop legacy/null sources before every downstream side effect", async () => {
  for (const path of retryPaths) {
    for (const sourceProfile of [null, legacyProfile] as const) {
      const calls = {
        evidenceFetch: 0,
        providerGateway: 0,
        modelGateway: 0,
        artifact: 0,
        proposal: 0,
        delivery: 0,
      };
      const observations: Array<Record<string, unknown>> = [];
      const serviceInput = {
        path,
        sourceRunProfile: sourceProfile,
        sourceCheckpointProfile: sourceProfile,
        compiledPrompt: "SECRET_PROMPT_MUST_NOT_REACH_OBSERVATION",
        observe: async ({
          path: observedPath,
          decision,
        }: {
          path: RetryModelCostGatePath;
          decision: ModelCostGateDecision;
        }) => {
          observations.push({ path: observedPath, decision });
        },
        continueWithProfile: async () => {
          calls.evidenceFetch += 1;
          calls.providerGateway += 1;
          calls.modelGateway += 1;
          calls.artifact += 1;
          calls.proposal += 1;
          calls.delivery += 1;
          return "continued";
        },
      };

      if (path === "automatic_retry") {
        assert.equal(await withPinnedRetryModelProfile({
          ...serviceInput,
          onBlocked: "return",
        }), undefined);
      } else {
        await assert.rejects(withPinnedRetryModelProfile(serviceInput), (error: unknown) => {
          assert.equal((error as { code?: unknown }).code, "MODEL_COST_POLICY_UNVERIFIED");
          assert.equal((error as { retryable?: unknown }).retryable, false);
          return true;
        });
      }
      assert.deepEqual(calls, {
        evidenceFetch: 0,
        providerGateway: 0,
        modelGateway: 0,
        artifact: 0,
        proposal: 0,
        delivery: 0,
      });
      assert.equal(observations.length, 1);
      assert.equal(observations[0]?.path, path);
      const decision = observations[0]?.decision as {
        status?: unknown;
        reason?: unknown;
        verification?: unknown;
      };
      assert.equal(decision.status, "legacy_unverified");
      assert.equal(decision.reason, "legacy_unverified");
      assert.equal(decision.verification, "legacy_unverified");
      assert.doesNotMatch(JSON.stringify(observations), /SECRET_PROMPT|api[_-]?key|credential/i);
    }
  }
});

test("current under-budget retry profiles preserve exact pricing/policy and rebind only replay envelope", async () => {
  const sourcePrompt = "source prompt";
  const source = createPinnedModelProfile("openai", "gpt-4.1-mini", sourcePrompt);
  for (const path of retryPaths) {
    const compiledPrompt = path === "replay" ? "recompiled replay prompt" : sourcePrompt;
    let continued = 0;
    const resolved = await withPinnedRetryModelProfile({
      path,
      sourceRunProfile: source,
      sourceCheckpointProfile: source,
      compiledPrompt,
      observe: async () => assert.fail("allowed current profile must not be observed as blocked"),
      continueWithProfile: async (profile) => {
        continued += 1;
        return profile;
      },
    });
    assert.equal(continued, 1);
    assert.deepEqual(resolved.pricingRef, source.pricingRef);
    assert.deepEqual(resolved.costPolicyRef, source.costPolicyRef);
    if (path === "replay") {
      assert.notDeepEqual(resolved.costEnvelope, source.costEnvelope);
    } else {
      assert.deepEqual(resolved.costEnvelope, source.costEnvelope);
    }
  }
});

test("retry service keeps source Run/Checkpoint model-profile equality fail closed", async () => {
  const runProfile = createPinnedModelProfile("openai", "gpt-4.1-mini", "source");
  const checkpointProfile = createPinnedModelProfile("simulator", "schedio-deterministic-v1", "source");
  let continued = 0;
  await assert.rejects(withPinnedRetryModelProfile({
    path: "manual_retry",
    sourceRunProfile: runProfile,
    sourceCheckpointProfile: checkpointProfile,
    compiledPrompt: "source",
    observe: async () => assert.fail("lineage mismatch is not a legacy cost observation"),
    continueWithProfile: async () => {
      continued += 1;
    },
  }), (error: unknown) => {
    assert.equal((error as { code?: unknown }).code, "PINNED_MODEL_PROFILE_MISMATCH");
    return true;
  });
  assert.equal(continued, 0);
});

test("all three service paths run model-cost preflight before enqueue, replay writes, or evidence refresh", () => {
  const service = readFileSync(
    new URL("../lib/server/executionService.ts", import.meta.url),
    "utf8",
  );
  const automatic = service.slice(
    service.indexOf("async function scheduleAutomaticRetry"),
    service.indexOf("function dataInsufficientResult"),
  );
  const manual = service.slice(
    service.indexOf("export async function retryRun"),
    service.indexOf("export async function replayRun"),
  );
  const replay = service.slice(
    service.indexOf("export async function replayRun"),
    service.indexOf("export async function cancelRun"),
  );
  for (const [path, source, firstSideEffect] of [
    ["automatic_retry", automatic, "insertQueuedRun({"],
    ["manual_retry", manual, "insertQueuedRun({"],
    ["replay", replay, "insert(replayScenarios)"],
  ] as const) {
    assert.match(source, new RegExp(`path: "${path}"`));
    assert.ok(source.indexOf("withPinnedRetryModelProfile({") >= 0);
    assert.ok(source.indexOf("withPinnedRetryModelProfile({") < source.indexOf(firstSideEffect));
  }
  const insertQueued = service.slice(
    service.indexOf("async function insertQueuedRun"),
    service.indexOf("export async function enqueueExecution"),
  );
  assert.match(insertQueued, /modelProfile: ModelProfileRef;/);
  assert.doesNotMatch(insertQueued, /input\.pinned\?\.modelProfile\s*\?/);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  createPinnedModelProfile,
  evaluatePinnedModelCostLimit,
  MODEL_MAX_COST_MICROS,
  MODEL_MAX_OUTPUT_TOKENS,
  pinModelCostEnvelope,
  SERVER_MODEL_COST_POLICY_REF,
} from "../lib/modelPricing.ts";
import type { ModelProfileRef } from "../types/platform.ts";

test("current runs pin the exact server policy and a deterministic under-budget envelope", () => {
  const prompt = "ok";
  const profile = createPinnedModelProfile("openai", "gpt-4.1-mini", prompt);
  const decision = evaluatePinnedModelCostLimit({ profile, compiledPrompt: prompt });

  assert.equal(profile.costPolicyRef, SERVER_MODEL_COST_POLICY_REF);
  assert.deepEqual(profile.costEnvelope, {
    inputTokenLimit: 2,
    outputTokenLimit: MODEL_MAX_OUTPUT_TOKENS,
  });
  assert.equal(decision.status, "allowed");
  assert.equal(decision.verification, "current_verified");
  assert.equal(decision.maxCostMicros, MODEL_MAX_COST_MICROS);
  assert.equal(decision.worstCaseCostMicros, 12_801);
  assert.equal(Object.isFrozen(profile), true);
  assert.equal(Object.isFrozen(profile.costPolicyRef), true);

  const simulator = createPinnedModelProfile(
    "simulator",
    "schedio-deterministic-v1",
    prompt,
  );
  const simulatorDecision = evaluatePinnedModelCostLimit({
    profile: simulator,
    compiledPrompt: prompt,
  });
  assert.equal(simulatorDecision.status, "allowed");
  assert.equal(simulatorDecision.reason, "simulator");
  assert.equal(simulatorDecision.worstCaseCostMicros, 0);

  const codex = createPinnedModelProfile("codex_cli", "gpt-5.5", prompt);
  const codexDecision = evaluatePinnedModelCostLimit({
    profile: codex,
    compiledPrompt: prompt,
  });
  assert.equal(codexDecision.status, "allowed");
  assert.equal(codexDecision.reason, "external_subscription");
  assert.equal(codexDecision.worstCaseCostMicros, null);
});

test("unknown pricing, over-limit envelopes, forged policy, and historical shapes fail closed", () => {
  const unknownPrompt = "unknown";
  const unknown = evaluatePinnedModelCostLimit({
    profile: createPinnedModelProfile("openai", "gpt-4.1-mini-latest", unknownPrompt),
    compiledPrompt: unknownPrompt,
  });
  assert.equal(unknown.status, "pricing_unknown");
  assert.equal(unknown.worstCaseCostMicros, null);

  const expensivePrompt = "x".repeat(100_000);
  const overLimit = evaluatePinnedModelCostLimit({
    profile: createPinnedModelProfile("openai", "gpt-4.1-mini", expensivePrompt),
    compiledPrompt: expensivePrompt,
  });
  assert.equal(overLimit.status, "limit_exceeded");
  assert.equal(overLimit.reason, "limit_exceeded");
  assert.equal(overLimit.worstCaseCostMicros, 52_800);

  const historicalProfile: ModelProfileRef = {
    provider: "openai",
    model: "gpt-4.1-mini",
  };
  const historical = evaluatePinnedModelCostLimit({
    profile: historicalProfile,
    compiledPrompt: "legacy",
  });
  assert.equal(historical.status, "legacy_unverified");
  assert.equal(historical.verification, "legacy_unverified");

  const forgedProfile = structuredClone(
    createPinnedModelProfile("openai", "gpt-4.1-mini", "forged"),
  );
  forgedProfile.costPolicyRef!.maxCostMicros += 1;
  const forged = evaluatePinnedModelCostLimit({
    profile: forgedProfile,
    compiledPrompt: "forged",
  });
  assert.equal(forged.status, "policy_unverified");
  assert.equal(forged.reason, "policy_identity_mismatch");
});

test("retry and replay can rebind only the envelope while preserving the pinned policy", () => {
  const source = createPinnedModelProfile("openai", "gpt-4.1-mini", "source");
  const rebound = pinModelCostEnvelope(source, "replay prompt");
  assert.deepEqual(rebound.costPolicyRef, source.costPolicyRef);
  assert.deepEqual(rebound.pricingRef, source.pricingRef);
  assert.notDeepEqual(rebound.costEnvelope, source.costEnvelope);

  const legacy: ModelProfileRef = { provider: "openai", model: "gpt-4.1-mini" };
  const reboundLegacy = pinModelCostEnvelope(legacy, "replay prompt");
  assert.equal(reboundLegacy.costPolicyRef, undefined);
  assert.equal(reboundLegacy.costEnvelope, undefined);

  const partial = createPinnedModelProfile("openai", "gpt-4.1-mini");
  const reboundPartial = pinModelCostEnvelope(partial, "replay prompt");
  assert.equal(reboundPartial.costPolicyRef, SERVER_MODEL_COST_POLICY_REF);
  assert.equal(reboundPartial.costEnvelope, undefined);
  assert.equal(evaluatePinnedModelCostLimit({
    profile: reboundPartial,
    compiledPrompt: "replay prompt",
  }).verification, "legacy_unverified");
});

test("execution rejects cost before the gateway call and provider/artifact side effects", () => {
  const execution = readFileSync(
    new URL("../lib/server/executionService.ts", import.meta.url),
    "utf8",
  );
  const gateway = readFileSync(
    new URL("../lib/server/modelGateway.ts", import.meta.url),
    "utf8",
  );
  const processRun = execution.slice(
    execution.indexOf("export async function processExecutionRun"),
    execution.indexOf("export async function runNow"),
  );
  assert.ok(processRun.indexOf("assertModelExecutionCost({") >= 0);
  assert.ok(processRun.indexOf("assertModelExecutionCost({") < processRun.indexOf("await executeModel({"));
  assert.ok(processRun.indexOf("await executeModel({") < processRun.indexOf("INSERT INTO result_artifacts"));
  assert.match(execution, /eventType: MODEL_COST_GATE_BLOCKED_EVENT_TYPE/);
  assert.match(execution, /modelInvoked: false/);

  const executeModel = gateway.slice(gateway.indexOf("export async function executeModel"));
  assert.ok(executeModel.indexOf("assertModelExecutionCost({") >= 0);
  assert.ok(executeModel.indexOf("assertModelExecutionCost({") < executeModel.indexOf("await fetch("));
  assert.match(executeModel, /profile\.provider === "codex_cli"/);
  assert.match(executeModel, /SCHEDIO_CODEX_CLI_EXECUTOR/);
  assert.match(executeModel, /createStructuredResultJsonSchema\(input\.reportSchema\)/);
  assert.match(executeModel, /CODEX_CLI_AUTH_FAILED/);
  assert.match(executeModel, /MODEL_CREDENTIALS_MISSING/);
  assert.match(execution, /SCHEDIO_MODEL_GATEWAY === "codex_cli"/);
  assert.match(execution, /createPinnedModelProfile\(\s*"codex_cli"/);
});

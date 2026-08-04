import assert from "node:assert/strict";
import test from "node:test";
import {
  canonicalModelPricingJson,
  codexCliModelUsage,
  createPinnedModelProfile,
  GPT_4_1_MINI_STANDARD_PRICING_REF,
  isCanonicalModelPricingRef,
  MODEL_COST_ESTIMATOR_REF,
  observeOpenAIModelUsage,
  OPENAI_REQUESTED_SERVICE_TIER,
  resolveModelPricingRef,
  simulatorModelUsage,
  summarizeModelCostObservations,
} from "../lib/modelPricing.ts";
import type { ModelPricingRef, ModelUsage } from "../types/automation.ts";

const completeUsage = {
  input_tokens: 1_000,
  input_tokens_details: { cached_tokens: 200 },
  output_tokens: 500,
  total_tokens: 1_500,
};

test("the exact gpt-4.1-mini Standard pricing and estimator refs are canonical and immutable", () => {
  const profile = createPinnedModelProfile("openai", "gpt-4.1-mini");
  const pricing = profile.pricingRef!;
  assert.equal(profile.pricingRef, GPT_4_1_MINI_STANDARD_PRICING_REF);
  assert.equal(pricing.status, "known");
  assert.equal(pricing.serviceTier, "default");
  assert.equal(pricing.sourceUrl, "https://developers.openai.com/api/docs/pricing");
  assert.equal(pricing.effectiveDate, null);
  assert.equal(pricing.retrievedDate, "2026-07-30");
  assert.deepEqual(pricing.rates, {
    unit: "usd_per_million_tokens",
    input: 0.40,
    cachedInput: 0.10,
    output: 1.60,
  });
  assert.match(pricing.catalogDigest, /^sha256:[a-f0-9]{64}$/);
  assert.match(pricing.pricingDigest, /^sha256:[a-f0-9]{64}$/);
  assert.match(MODEL_COST_ESTIMATOR_REF.implementationDigest, /^sha256:[a-f0-9]{64}$/);
  assert.equal(isCanonicalModelPricingRef(pricing), true);
  assert.equal(Object.isFrozen(pricing), true);
  assert.equal(Object.isFrozen(pricing.rates), true);
  assert.equal(
    canonicalModelPricingJson({ z: 1, a: { y: 2, b: 3 } }),
    canonicalModelPricingJson({ a: { b: 3, y: 2 }, z: 1 }),
  );
  const forged = structuredClone(pricing) as ModelPricingRef;
  forged.rates!.input = 9;
  assert.equal(isCanonicalModelPricingRef(forged), false);
});

test("only exact catalog, model, service tier, and complete token details produce a known cost", () => {
  const profile = createPinnedModelProfile("openai", "gpt-4.1-mini");
  const known = observeOpenAIModelUsage({
    profile,
    actualModel: "gpt-4.1-mini",
    actualServiceTier: OPENAI_REQUESTED_SERVICE_TIER,
    usage: completeUsage,
  });
  assert.deepEqual({
    inputTokens: known.inputTokens,
    cachedInputTokens: known.cachedInputTokens,
    outputTokens: known.outputTokens,
    totalTokens: known.totalTokens,
    costStatus: known.costStatus,
    estimatedCostMicros: known.estimatedCostMicros,
  }, {
    inputTokens: 1_000,
    cachedInputTokens: 200,
    outputTokens: 500,
    totalTokens: 1_500,
    costStatus: "known",
    estimatedCostMicros: 1_140,
  });
  assert.deepEqual(known.pricingRef, profile.pricingRef);
  assert.deepEqual(known.estimatorRef, MODEL_COST_ESTIMATOR_REF);

  const cases = [
    ["response_model_missing", { actualModel: undefined, actualServiceTier: "default", usage: completeUsage }],
    ["response_model_mismatch", { actualModel: "gpt-4.1-mini-2026-01-01", actualServiceTier: "default", usage: completeUsage }],
    ["service_tier_missing", { actualModel: "gpt-4.1-mini", actualServiceTier: undefined, usage: completeUsage }],
    ["service_tier_mismatch", { actualModel: "gpt-4.1-mini", actualServiceTier: "priority", usage: completeUsage }],
    ["usage_missing", { actualModel: "gpt-4.1-mini", actualServiceTier: "default", usage: undefined }],
    ["token_details_missing", {
      actualModel: "gpt-4.1-mini",
      actualServiceTier: "default",
      usage: { input_tokens: 1_000, output_tokens: 500, total_tokens: 1_500 },
    }],
    ["token_values_invalid", {
      actualModel: "gpt-4.1-mini",
      actualServiceTier: "default",
      usage: { ...completeUsage, total_tokens: 1_499 },
    }],
  ] as const;
  for (const [reason, observed] of cases) {
    const result = observeOpenAIModelUsage({ profile, ...observed });
    assert.equal(result.costStatus, "unknown", reason);
    assert.equal(result.estimatedCostMicros, null, reason);
    assert.equal(result.costUnknownReason, reason, reason);
  }
});

test("unsupported, historical, forged pricing and simulator observations remain explicit", () => {
  const unsupportedProfile = createPinnedModelProfile("openai", "gpt-4.1-mini-latest");
  assert.equal(unsupportedProfile.pricingRef?.status, "unknown");
  assert.equal(unsupportedProfile.pricingRef?.reason, "unsupported_model");
  assert.equal(resolveModelPricingRef("openai", "gpt-4.1").status, "unknown");
  const unsupported = observeOpenAIModelUsage({
    profile: unsupportedProfile,
    actualModel: unsupportedProfile.model,
    actualServiceTier: "default",
    usage: completeUsage,
  });
  assert.equal(unsupported.costStatus, "unknown");
  assert.equal(unsupported.estimatedCostMicros, null);
  assert.equal(unsupported.costUnknownReason, "unsupported_model");

  const historical = observeOpenAIModelUsage({
    profile: { provider: "openai", model: "gpt-4.1-mini" },
    actualModel: "gpt-4.1-mini",
    actualServiceTier: "default",
    usage: completeUsage,
  });
  assert.equal(historical.costUnknownReason, "historical_unpinned");

  const forgedProfile = createPinnedModelProfile("openai", "gpt-4.1-mini");
  const forgedPricing = structuredClone(forgedProfile.pricingRef!);
  forgedPricing.pricingDigest = `sha256:${"0".repeat(64)}`;
  const forged = observeOpenAIModelUsage({
    profile: { ...forgedProfile, pricingRef: forgedPricing },
    actualModel: "gpt-4.1-mini",
    actualServiceTier: "default",
    usage: completeUsage,
  });
  assert.equal(forged.costUnknownReason, "pricing_ref_mismatch");

  const simulator = simulatorModelUsage({ provider: "simulator", model: "schedio-deterministic-v1" });
  assert.equal(simulator.costStatus, "not_applicable");
  assert.equal(simulator.estimatedCostMicros, 0);
  assert.deepEqual([
    simulator.inputTokens,
    simulator.cachedInputTokens,
    simulator.outputTokens,
    simulator.totalTokens,
  ], [0, 0, 0, 0]);

  const codexProfile = createPinnedModelProfile("codex_cli", "gpt-5.5");
  const codex = codexCliModelUsage(codexProfile);
  assert.equal(codex.pricingRef.provider, "codex_cli");
  assert.equal(codex.pricingRef.reason, "external_subscription");
  assert.equal(codex.costStatus, "not_applicable");
  assert.equal(codex.estimatedCostMicros, null);
  assert.deepEqual([
    codex.inputTokens,
    codex.cachedInputTokens,
    codex.outputTokens,
    codex.totalTokens,
  ], [null, null, null, null]);
});

test("operations aggregation sums only known cost and reports unknown/not-applicable by provider and model", () => {
  const profile = createPinnedModelProfile("openai", "gpt-4.1-mini");
  const known = observeOpenAIModelUsage({
    profile,
    actualModel: profile.model,
    actualServiceTier: "default",
    usage: completeUsage,
  });
  const serviceMismatch = observeOpenAIModelUsage({
    profile,
    actualModel: profile.model,
    actualServiceTier: "priority",
    usage: completeUsage,
  });
  const simulator = simulatorModelUsage(createPinnedModelProfile("simulator", "schedio-deterministic-v1"));
  const historical = {
    inputTokens: 10,
    outputTokens: 2,
    totalTokens: 12,
    estimatedCostMicros: 999,
  } as unknown as ModelUsage;
  const summary = summarizeModelCostObservations([
    { provider: "openai", model: profile.model, usage: known },
    { provider: "openai", model: profile.model, usage: serviceMismatch },
    { provider: "openai", model: "historical-model", usage: historical },
    { provider: "simulator", model: "schedio-deterministic-v1", usage: simulator },
    { provider: "openai", model: profile.model, usage: null },
    { provider: null, model: null, usage: null },
    { provider: "openai", model: null, usage: null },
    { provider: null, model: profile.model, usage: null },
  ]);
  assert.equal(summary.knownEstimatedCostMicros, 1_140);
  assert.equal(summary.knownCount, 1);
  assert.equal(summary.unknownCount, 3);
  assert.equal(summary.notApplicableCount, 1);
  assert.deepEqual(summary.byProviderModel, [{
    provider: "openai",
    model: "gpt-4.1-mini",
    observationCount: 3,
    knownCount: 1,
    unknownCount: 2,
    notApplicableCount: 0,
    knownEstimatedCostMicros: 1_140,
  }, {
    provider: "openai",
    model: "historical-model",
    observationCount: 1,
    knownCount: 0,
    unknownCount: 1,
    notApplicableCount: 0,
    knownEstimatedCostMicros: 0,
  }, {
    provider: "simulator",
    model: "schedio-deterministic-v1",
    observationCount: 1,
    knownCount: 0,
    unknownCount: 0,
    notApplicableCount: 1,
    knownEstimatedCostMicros: 0,
  }]);
});

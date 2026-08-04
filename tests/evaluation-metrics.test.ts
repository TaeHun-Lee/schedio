import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  aggregateEvaluationMetrics,
  classifyEvaluationCitationObservation,
  evaluationCitationDrift,
  evaluationCostDrift,
  projectEvaluationUsage,
} from "../lib/evaluationMetrics.ts";
import {
  codexCliModelUsage,
  createPinnedModelProfile,
  observeOpenAIModelUsage,
  simulatorModelUsage,
} from "../lib/modelPricing.ts";

const completeUsage = {
  input_tokens: 1_000,
  input_tokens_details: { cached_tokens: 200 },
  output_tokens: 500,
  total_tokens: 1_500,
};

test("evaluation usage projection preserves truthful known, unknown, not-applicable, and legacy states", () => {
  const profile = createPinnedModelProfile("openai", "gpt-4.1-mini");
  const known = observeOpenAIModelUsage({
    profile,
    actualModel: profile.model,
    actualServiceTier: "default",
    usage: completeUsage,
  });
  const unknown = observeOpenAIModelUsage({
    profile,
    actualModel: profile.model,
    actualServiceTier: "priority",
    usage: completeUsage,
  });
  const notApplicable = simulatorModelUsage(
    createPinnedModelProfile("simulator", "schedio-deterministic-v1"),
  );
  const externalSubscription = codexCliModelUsage(
    createPinnedModelProfile("codex_cli", "gpt-5.6-sol"),
  );

  assert.deepEqual(projectEvaluationUsage(known), {
    inputTokens: 1_000,
    outputTokens: 500,
    estimatedCostMicros: 1_140,
    costStatus: "known",
    costUnknownReason: null,
    estimatorRef: known.estimatorRef,
    pricingRef: known.pricingRef,
  });
  assert.deepEqual(projectEvaluationUsage(unknown), {
    inputTokens: 1_000,
    outputTokens: 500,
    estimatedCostMicros: null,
    costStatus: "unknown",
    costUnknownReason: "service_tier_mismatch",
    estimatorRef: unknown.estimatorRef,
    pricingRef: unknown.pricingRef,
  });
  assert.deepEqual(projectEvaluationUsage(notApplicable), {
    inputTokens: 0,
    outputTokens: 0,
    estimatedCostMicros: 0,
    costStatus: "not_applicable",
    costUnknownReason: null,
    estimatorRef: notApplicable.estimatorRef,
    pricingRef: notApplicable.pricingRef,
  });
  assert.deepEqual(projectEvaluationUsage(externalSubscription), {
    inputTokens: null,
    outputTokens: null,
    estimatedCostMicros: null,
    costStatus: "not_applicable",
    costUnknownReason: null,
    estimatorRef: externalSubscription.estimatorRef,
    pricingRef: externalSubscription.pricingRef,
  });
  for (const incomplete of [
    { costStatus: "not_applicable" as const },
    { costStatus: "not_applicable" as const, estimatedCostMicros: 0 },
    { costStatus: "known" as const, estimatedCostMicros: 100 },
    {
      costStatus: "known" as const,
      estimatorRef: known.estimatorRef,
      pricingRef: known.pricingRef,
    },
  ]) {
    const projected = projectEvaluationUsage(incomplete);
    assert.equal(projected.costStatus, "unknown");
    assert.equal(projected.estimatedCostMicros, null);
  }
  assert.deepEqual(projectEvaluationUsage(undefined), {
    inputTokens: null,
    outputTokens: null,
    estimatedCostMicros: null,
    costStatus: "unknown",
    costUnknownReason: "usage_missing",
    estimatorRef: null,
    pricingRef: null,
  });
  assert.deepEqual(projectEvaluationUsage({
    inputTokens: 12,
    estimatedCostMicros: 999,
  }), {
    inputTokens: 12,
    outputTokens: null,
    estimatedCostMicros: null,
    costStatus: "unknown",
    costUnknownReason: null,
    estimatorRef: null,
    pricingRef: null,
  });
});

test("evaluation aggregation averages only known numeric costs and counts legacy gaps as unknown", () => {
  const profile = createPinnedModelProfile("openai", "gpt-4.1-mini");
  const known = projectEvaluationUsage(observeOpenAIModelUsage({
    profile,
    actualModel: profile.model,
    actualServiceTier: "default",
    usage: completeUsage,
  }));
  const notApplicable = projectEvaluationUsage(simulatorModelUsage(
    createPinnedModelProfile("simulator", "schedio-deterministic-v1"),
  ));
  const metrics = aggregateEvaluationMetrics([
    {
      ...known,
      schemaSuccess: true,
      citationState: "measured",
      citationCoverage: 0.5,
      claimCount: 2,
      citedClaimCount: 1,
      latencyMs: 100,
      proposalValidity: true,
      estimatedCostMicros: 100,
    },
    {
      ...known,
      schemaSuccess: false,
      citationState: "measured",
      citationCoverage: 0.5,
      claimCount: 2,
      citedClaimCount: 1,
      latencyMs: 300,
      proposalValidity: false,
      estimatedCostMicros: 300,
    },
    { costStatus: "unknown", estimatedCostMicros: null },
    { estimatedCostMicros: 900 },
    { costStatus: "known" },
    {
      costStatus: "not_applicable",
      estimatedCostMicros: 0,
      citationState: "not_applicable",
      citationCoverage: null,
      claimCount: 0,
      citedClaimCount: 0,
    },
    { ...notApplicable, citationState: "legacy_numeric", citationCoverage: 0.75 },
  ]);

  assert.deepEqual(metrics, {
    schemaSuccessRate: 1 / 7,
    citationCoverage: 0.5,
    citationMeasuredObservationCount: 2,
    citationNotApplicableObservationCount: 1,
    citationLegacyObservationCount: 1,
    citationInvalidObservationCount: 3,
    latencyMs: 400 / 7,
    proposalValidityRate: 1 / 7,
    estimatedCostMicros: 200,
    knownCostObservationCount: 2,
    unknownCostObservationCount: 4,
  });

  assert.deepEqual(aggregateEvaluationMetrics([
    { estimatedCostMicros: 900 },
    { costStatus: "known" },
    { costStatus: "not_applicable", estimatedCostMicros: 0 },
    notApplicable,
  ]), {
    schemaSuccessRate: 0,
    citationCoverage: null,
    citationMeasuredObservationCount: 0,
    citationNotApplicableObservationCount: 0,
    citationLegacyObservationCount: 0,
    citationInvalidObservationCount: 4,
    latencyMs: 0,
    proposalValidityRate: 0,
    estimatedCostMicros: null,
    knownCostObservationCount: 0,
    unknownCostObservationCount: 3,
  });
});

test("citation aggregation excludes no-claim, legacy, and malformed observations from its denominator", () => {
  const notApplicable = {
    citationState: "not_applicable" as const,
    citationCoverage: null,
    claimCount: 0,
    citedClaimCount: 0,
  };
  const noClaims = aggregateEvaluationMetrics([notApplicable, notApplicable]);
  assert.equal(noClaims.citationCoverage, null);
  assert.equal(noClaims.citationMeasuredObservationCount, 0);
  assert.equal(noClaims.citationNotApplicableObservationCount, 2);

  const mixed = aggregateEvaluationMetrics([
    notApplicable,
    {
      citationState: "measured",
      citationCoverage: 0.5,
      claimCount: 2,
      citedClaimCount: 1,
    },
    { citationCoverage: 1 },
    {
      citationState: "measured",
      citationCoverage: 1,
      claimCount: 2,
      citedClaimCount: 1,
    },
  ]);
  assert.equal(mixed.citationCoverage, 0.5);
  assert.equal(mixed.citationMeasuredObservationCount, 1);
  assert.equal(mixed.citationNotApplicableObservationCount, 1);
  assert.equal(mixed.citationLegacyObservationCount, 1);
  assert.equal(mixed.citationInvalidObservationCount, 1);
  assert.equal(classifyEvaluationCitationObservation({
    citationState: "not_applicable",
    citationCoverage: 0,
    claimCount: 0,
    citedClaimCount: 0,
  }).status, "invalid");
});

test("citation drift is null when either side has no measured denominator", () => {
  assert.equal(evaluationCitationDrift(0.75, 0.5), 0.25);
  assert.equal(evaluationCitationDrift(null, 0.5), null);
  assert.equal(evaluationCitationDrift(0.5, null), null);
  assert.equal(evaluationCitationDrift(null, null), null);
});

test("evaluation service persists the citation state and exact denominator for every current fixture", () => {
  const source = readFileSync(
    new URL("../lib/server/evaluationService.ts", import.meta.url),
    "utf8",
  );
  for (const field of ["citationState", "citationCoverage", "claimCount", "citedClaimCount"]) {
    assert.match(source, new RegExp(`\\n\\s*${field},`));
  }
  assert.match(source, /citationCoverage:\s*evaluationCitationDrift\(/);
});

test("evaluation cost drift is null whenever either average is unknown", () => {
  assert.equal(evaluationCostDrift(200, 150), 50);
  assert.equal(evaluationCostDrift(null, 150), null);
  assert.equal(evaluationCostDrift(200, null), null);
  assert.equal(evaluationCostDrift(null, null), null);
});

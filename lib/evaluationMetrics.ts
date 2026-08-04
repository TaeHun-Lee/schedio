import type {
  ModelCostEstimatorRef,
  ModelCostUnknownReason,
  ModelPricingRef,
  ModelUsage,
} from "../types/automation.ts";
import {
  canonicalModelPricingJson,
  isCanonicalModelPricingRef,
  MODEL_COST_ESTIMATOR_REF,
  resolveModelPricingRef,
} from "./modelPricing.ts";

export type EvaluationCitationState = "measured" | "not_applicable" | "legacy_numeric";

export interface EvaluationFixtureMetric extends Record<string, unknown> {
  estimatedCostMicros?: unknown;
  costStatus?: unknown;
  estimatorRef?: unknown;
  pricingRef?: unknown;
  citationState?: EvaluationCitationState | null;
  citationCoverage?: number | null;
  claimCount?: number | null;
  citedClaimCount?: number | null;
}

export interface EvaluationUsageMetrics extends EvaluationFixtureMetric {
  inputTokens: number | null;
  outputTokens: number | null;
  estimatedCostMicros: number | null;
  costStatus: "known" | "unknown" | "not_applicable";
  costUnknownReason: ModelCostUnknownReason | null;
  estimatorRef: ModelCostEstimatorRef | null;
  pricingRef: ModelPricingRef | null;
}

function finiteNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function validCostMicros(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}

function validUnitInterval(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

function validCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function hasValidOptionalLegacyCounts(value: EvaluationFixtureMetric) {
  const hasClaimCount = value.claimCount !== undefined && value.claimCount !== null;
  const hasCitedClaimCount = value.citedClaimCount !== undefined && value.citedClaimCount !== null;
  if (!hasClaimCount && !hasCitedClaimCount) return true;
  return hasClaimCount
    && hasCitedClaimCount
    && validCount(value.claimCount)
    && validCount(value.citedClaimCount)
    && value.citedClaimCount <= value.claimCount;
}

export function classifyEvaluationCitationObservation(value: EvaluationFixtureMetric) {
  const state = value.citationState;
  if (state === "measured") {
    if (!validUnitInterval(value.citationCoverage)
      || !validCount(value.claimCount)
      || value.claimCount === 0
      || !validCount(value.citedClaimCount)
      || value.citedClaimCount > value.claimCount
      || Math.abs(value.citationCoverage - value.citedClaimCount / value.claimCount) > 1e-12) {
      return { status: "invalid" as const, coverage: null };
    }
    return { status: "measured" as const, coverage: value.citationCoverage };
  }
  if (state === "not_applicable") {
    return value.citationCoverage === null
      && value.claimCount === 0
      && value.citedClaimCount === 0
      ? { status: "not_applicable" as const, coverage: null }
      : { status: "invalid" as const, coverage: null };
  }
  if (state === "legacy_numeric" || state === undefined) {
    return validUnitInterval(value.citationCoverage) && hasValidOptionalLegacyCounts(value)
      ? { status: "legacy" as const, coverage: value.citationCoverage }
      : { status: "invalid" as const, coverage: null };
  }
  return { status: "invalid" as const, coverage: null };
}

function hasCanonicalEstimatorRef(value: unknown): value is ModelCostEstimatorRef {
  if (!value || typeof value !== "object") return false;
  try {
    return canonicalModelPricingJson(value) === canonicalModelPricingJson(MODEL_COST_ESTIMATOR_REF);
  } catch {
    return false;
  }
}

function hasCanonicalPricingRef(
  value: unknown,
  expectedStatus: "known" | "not_applicable",
): value is ModelPricingRef {
  if (!value || typeof value !== "object") return false;
  const pricingRef = value as ModelPricingRef;
  if ((pricingRef.provider !== "openai"
      && pricingRef.provider !== "codex_cli"
      && pricingRef.provider !== "simulator")
    || typeof pricingRef.model !== "string"
    || pricingRef.status !== expectedStatus) {
    return false;
  }
  try {
    const expected = resolveModelPricingRef(pricingRef.provider, pricingRef.model);
    return expected.status === expectedStatus
      && isCanonicalModelPricingRef(pricingRef)
      && canonicalModelPricingJson(pricingRef) === canonicalModelPricingJson(expected);
  } catch {
    return false;
  }
}

interface CostObservationInput {
  estimatedCostMicros?: unknown;
  costStatus?: unknown;
  estimatorRef?: unknown;
  pricingRef?: unknown;
}

function classifyCostObservation(value: CostObservationInput) {
  const cost = validCostMicros(value.estimatedCostMicros);
  const hasEstimatorRef = hasCanonicalEstimatorRef(value.estimatorRef);
  if (value.costStatus === "known"
    && cost !== null
    && hasEstimatorRef
    && hasCanonicalPricingRef(value.pricingRef, "known")) {
    return { status: "known" as const, cost };
  }
  if (value.costStatus === "not_applicable"
    && hasEstimatorRef
    && hasCanonicalPricingRef(value.pricingRef, "not_applicable")) {
    const externalSubscription = (value.pricingRef as ModelPricingRef).reason === "external_subscription";
    if ((externalSubscription && value.estimatedCostMicros === null)
      || (!externalSubscription && cost === 0)) {
      return { status: "not_applicable" as const, cost: externalSubscription ? null : 0 };
    }
  }
  return { status: "unknown" as const, cost: null };
}

export function projectEvaluationUsage(
  usage: Partial<ModelUsage> | null | undefined,
): EvaluationUsageMetrics {
  const classified = classifyCostObservation(usage ?? {});
  return {
    inputTokens: finiteNumber(usage?.inputTokens),
    outputTokens: finiteNumber(usage?.outputTokens),
    estimatedCostMicros: classified.cost,
    costStatus: classified.status,
    costUnknownReason: classified.status === "unknown"
      ? usage?.costUnknownReason ?? (usage ? null : "usage_missing")
      : null,
    estimatorRef: usage?.estimatorRef ?? null,
    pricingRef: usage?.pricingRef ?? null,
  };
}

export function aggregateEvaluationMetrics(results: readonly EvaluationFixtureMetric[]) {
  const count = Math.max(results.length, 1);
  const numericAverage = (key: string) => results.reduce((total, item) => {
    const value = item[key];
    return total + (typeof value === "number" ? value : 0);
  }, 0) / count;
  const knownCosts: number[] = [];
  const measuredCitationCoverages: number[] = [];
  let citationNotApplicableObservationCount = 0;
  let citationLegacyObservationCount = 0;
  let citationInvalidObservationCount = 0;
  let unknownCostObservationCount = 0;
  for (const result of results) {
    const classified = classifyCostObservation(result);
    if (classified.status === "known") {
      knownCosts.push(classified.cost);
    } else if (classified.status === "unknown") {
      unknownCostObservationCount += 1;
    }
    const citation = classifyEvaluationCitationObservation(result);
    if (citation.status === "measured") {
      measuredCitationCoverages.push(citation.coverage);
    } else if (citation.status === "not_applicable") {
      citationNotApplicableObservationCount += 1;
    } else if (citation.status === "legacy") {
      citationLegacyObservationCount += 1;
    } else {
      citationInvalidObservationCount += 1;
    }
  }
  return {
    schemaSuccessRate: results.filter((item) => item.schemaSuccess === true).length / count,
    citationCoverage: measuredCitationCoverages.length
      ? measuredCitationCoverages.reduce((total, value) => total + value, 0)
        / measuredCitationCoverages.length
      : null,
    citationMeasuredObservationCount: measuredCitationCoverages.length,
    citationNotApplicableObservationCount,
    citationLegacyObservationCount,
    citationInvalidObservationCount,
    latencyMs: numericAverage("latencyMs"),
    proposalValidityRate: results.filter((item) => item.proposalValidity === true).length / count,
    estimatedCostMicros: knownCosts.length
      ? knownCosts.reduce((total, value) => total + value, 0) / knownCosts.length
      : null,
    knownCostObservationCount: knownCosts.length,
    unknownCostObservationCount,
  };
}

export function evaluationCitationDrift(
  currentCitationCoverage: number | null,
  baselineCitationCoverage: number | null,
) {
  return currentCitationCoverage === null || baselineCitationCoverage === null
    ? null
    : currentCitationCoverage - baselineCitationCoverage;
}

export function evaluationCostDrift(
  currentEstimatedCostMicros: number | null,
  baselineEstimatedCostMicros: number | null,
) {
  return currentEstimatedCostMicros === null || baselineEstimatedCostMicros === null
    ? null
    : currentEstimatedCostMicros - baselineEstimatedCostMicros;
}

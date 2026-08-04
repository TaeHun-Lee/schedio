import { portableSha256 } from "./portableSourceIdentity.ts";
import type {
  ModelCostEnvelope,
  ModelCostEstimatorRef,
  ModelCostPolicyRef,
  ModelCostUnknownReason,
  ModelPricingRef,
  ModelPricingUnknownReason,
  ModelUsage,
} from "../types/automation.ts";
import type { ModelProfileRef } from "../types/platform.ts";
import { PROMPT_DATA_LIMITS } from "./promptSerialization.ts";

const PRICING_SOURCE_URL = "https://developers.openai.com/api/docs/pricing";
const PRICING_DATE = "2026-07-30";
const CATALOG_VERSION = "schedio-openai-standard-pricing-2026-07-30";
const ESTIMATOR_VERSION = "1.0.0";
const COST_POLICY_VERSION = "1.0.0";
export const OPENAI_REQUESTED_SERVICE_TIER = "default" as const;
export const MODEL_MAX_OUTPUT_TOKENS = 8_000;
export const MODEL_MAX_COST_MICROS = 50_000;

function lexical(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function canonicalModelPricingJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalModelPricingJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).sort(([left], [right]) => lexical(left, right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalModelPricingJson(item)}`).join(",")}}`;
  }
  const encoded = JSON.stringify(value);
  if (encoded === undefined) {
    throw new TypeError("Model pricing identity cannot encode undefined values.");
  }
  return encoded;
}

function digest(value: unknown) {
  return `sha256:${portableSha256(canonicalModelPricingJson(value))}`;
}

function frozen<T>(value: T): T {
  const copy = structuredClone(value);
  if (typeof copy !== "object" || copy === null) return copy;
  const stack: object[] = [copy];
  const seen = new WeakSet<object>();
  while (stack.length) {
    const current = stack.pop()!;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(current))) {
      if ("value" in descriptor && typeof descriptor.value === "object" && descriptor.value !== null) {
        stack.push(descriptor.value);
      }
    }
    Object.freeze(current);
  }
  return copy;
}

const CATALOG_CONTRACT = frozen({
  catalogVersion: CATALOG_VERSION,
  provider: "openai",
  serviceTier: OPENAI_REQUESTED_SERVICE_TIER,
  sourceUrl: PRICING_SOURCE_URL,
  effectiveDate: null,
  retrievedDate: PRICING_DATE,
  entries: [{
    model: "gpt-4.1-mini",
    rates: {
      unit: "usd_per_million_tokens" as const,
      input: 0.40,
      cachedInput: 0.10,
      output: 1.60,
    },
  }],
});

const CATALOG_DIGEST = digest(CATALOG_CONTRACT);

const ESTIMATOR_CONTRACT = frozen({
  id: "schedio-model-cost-estimator",
  version: ESTIMATOR_VERSION,
  formula: "ceil((input-cachedInput)*inputRate+cachedInput*cachedInputRate+output*outputRate)",
  outputUnit: "usd_microdollars",
  requiredUsage: ["input_tokens", "input_tokens_details.cached_tokens", "output_tokens", "total_tokens"],
  constraints: ["nonnegative_safe_integers", "cachedInput<=input", "total=input+output"],
});

export const MODEL_COST_ESTIMATOR_REF: ModelCostEstimatorRef = frozen({
  id: ESTIMATOR_CONTRACT.id,
  version: ESTIMATOR_CONTRACT.version,
  implementationDigest: digest(ESTIMATOR_CONTRACT),
});

const COST_POLICY_CONTRACT = frozen({
  id: "schedio-server-model-cost-limit",
  version: COST_POLICY_VERSION,
  formula: "ceil(inputTokenLimit*inputRate+outputTokenLimit*outputRate)",
  maxCostMicros: MODEL_MAX_COST_MICROS,
  maxInputTokens: PROMPT_DATA_LIMITS.maxCompiledPromptBytes,
  maxOutputTokens: MODEL_MAX_OUTPUT_TOKENS,
  inputTokenAccounting: "utf8_bytes_upper_bound" as const,
});

export const SERVER_MODEL_COST_POLICY_REF: ModelCostPolicyRef = frozen({
  id: COST_POLICY_CONTRACT.id,
  version: COST_POLICY_CONTRACT.version,
  implementationDigest: digest(COST_POLICY_CONTRACT),
  maxCostMicros: COST_POLICY_CONTRACT.maxCostMicros,
  maxInputTokens: COST_POLICY_CONTRACT.maxInputTokens,
  maxOutputTokens: COST_POLICY_CONTRACT.maxOutputTokens,
  inputTokenAccounting: COST_POLICY_CONTRACT.inputTokenAccounting,
});

type PricingRefValue = Omit<ModelPricingRef, "pricingDigest">;

function pricingRef(value: PricingRefValue): ModelPricingRef {
  return frozen({ ...value, pricingDigest: digest(value) });
}

export const GPT_4_1_MINI_STANDARD_PRICING_REF = pricingRef({
  status: "known",
  provider: "openai",
  model: "gpt-4.1-mini",
  serviceTier: OPENAI_REQUESTED_SERVICE_TIER,
  catalogVersion: CATALOG_VERSION,
  catalogDigest: CATALOG_DIGEST,
  sourceUrl: PRICING_SOURCE_URL,
  effectiveDate: null,
  retrievedDate: PRICING_DATE,
  rates: CATALOG_CONTRACT.entries[0].rates,
});

function unknownPricingRef(
  provider: ModelProfileRef["provider"],
  model: string,
  reason: ModelPricingUnknownReason,
) {
  return pricingRef({
    status: "unknown",
    provider,
    model,
    serviceTier: provider === "openai" ? OPENAI_REQUESTED_SERVICE_TIER : null,
    catalogVersion: CATALOG_VERSION,
    catalogDigest: CATALOG_DIGEST,
    sourceUrl: provider === "openai" ? PRICING_SOURCE_URL : null,
    effectiveDate: null,
    retrievedDate: PRICING_DATE,
    rates: null,
    reason,
  });
}

function simulatorPricingRef(model: string) {
  return pricingRef({
    status: "not_applicable",
    provider: "simulator",
    model,
    serviceTier: null,
    catalogVersion: CATALOG_VERSION,
    catalogDigest: CATALOG_DIGEST,
    sourceUrl: null,
    effectiveDate: null,
    retrievedDate: PRICING_DATE,
    rates: null,
    reason: "simulator",
  });
}

function codexCliPricingRef(model: string) {
  return pricingRef({
    status: "not_applicable",
    provider: "codex_cli",
    model,
    serviceTier: null,
    catalogVersion: CATALOG_VERSION,
    catalogDigest: CATALOG_DIGEST,
    sourceUrl: null,
    effectiveDate: null,
    retrievedDate: PRICING_DATE,
    rates: null,
    reason: "external_subscription",
  });
}

export function resolveModelPricingRef(
  provider: ModelProfileRef["provider"],
  model: string,
): ModelPricingRef {
  if (provider === "simulator") return simulatorPricingRef(model);
  if (provider === "codex_cli") return codexCliPricingRef(model);
  if (model === GPT_4_1_MINI_STANDARD_PRICING_REF.model) return GPT_4_1_MINI_STANDARD_PRICING_REF;
  return unknownPricingRef(provider, model, "unsupported_model");
}

function modelCostEnvelope(compiledPrompt: string): ModelCostEnvelope {
  return frozen({
    inputTokenLimit: new TextEncoder().encode(compiledPrompt).byteLength,
    outputTokenLimit: MODEL_MAX_OUTPUT_TOKENS,
  });
}

export function pinModelCostEnvelope(
  profile: ModelProfileRef,
  compiledPrompt: string,
): ModelProfileRef {
  if (!profile.costPolicyRef || !profile.costEnvelope) {
    return Object.freeze({ ...profile });
  }
  return Object.freeze({
    ...profile,
    costEnvelope: modelCostEnvelope(compiledPrompt),
  });
}

export function createPinnedModelProfile(
  provider: ModelProfileRef["provider"],
  model: string,
  compiledPrompt?: string,
): ModelProfileRef {
  const profile: ModelProfileRef = {
    provider,
    model,
    pricingRef: resolveModelPricingRef(provider, model),
    costPolicyRef: SERVER_MODEL_COST_POLICY_REF,
  };
  return compiledPrompt === undefined
    ? Object.freeze(profile)
    : Object.freeze({ ...profile, costEnvelope: modelCostEnvelope(compiledPrompt) });
}

export function isCanonicalModelPricingRef(value: ModelPricingRef) {
  const { pricingDigest, ...contract } = value;
  return pricingDigest === digest(contract);
}

export function isCanonicalModelCostPolicyRef(
  value: ModelCostPolicyRef | undefined,
): value is ModelCostPolicyRef {
  if (!value) return false;
  try {
    return canonicalModelPricingJson(value) === canonicalModelPricingJson(SERVER_MODEL_COST_POLICY_REF);
  } catch {
    return false;
  }
}

function pricingRefForProfile(profile: ModelProfileRef): ModelPricingRef {
  const expected = resolveModelPricingRef(profile.provider, profile.model);
  if (profile.pricingRef
    && isCanonicalModelPricingRef(profile.pricingRef)
    && canonicalModelPricingJson(profile.pricingRef) === canonicalModelPricingJson(expected)) {
    return frozen(profile.pricingRef);
  }
  if (!profile.pricingRef) {
    return profile.provider === "simulator"
      ? expected
      : unknownPricingRef(profile.provider, profile.model, "historical_unpinned");
  }
  return unknownPricingRef(profile.provider, profile.model, "pricing_ref_mismatch");
}

export type ModelCostGateStatus =
  | "allowed"
  | "legacy_unverified"
  | "policy_unverified"
  | "pricing_unknown"
  | "limit_exceeded";

export interface ModelCostGateDecision {
  contractVersion: "schedio-model-cost-gate-v1";
  status: ModelCostGateStatus;
  reason:
    | "within_limit"
    | "external_subscription"
    | "simulator"
    | "legacy_unverified"
    | "policy_identity_mismatch"
    | "envelope_mismatch"
    | "envelope_bounds_exceeded"
    | "pricing_unknown"
    | "limit_exceeded";
  verification: "current_verified" | "legacy_unverified" | "rejected";
  policyId: string;
  policyVersion: string;
  policyImplementationDigest: string;
  maxCostMicros: number;
  inputTokenLimit: number;
  outputTokenLimit: number;
  worstCaseCostMicros: number | null;
  pricingStatus: "known" | "unknown" | "not_applicable" | null;
}

export function evaluatePinnedModelCostLimit(input: {
  profile?: ModelProfileRef;
  compiledPrompt: string;
}): ModelCostGateDecision {
  const expectedEnvelope = modelCostEnvelope(input.compiledPrompt);
  const base = {
    contractVersion: "schedio-model-cost-gate-v1" as const,
    policyId: SERVER_MODEL_COST_POLICY_REF.id,
    policyVersion: SERVER_MODEL_COST_POLICY_REF.version,
    policyImplementationDigest: SERVER_MODEL_COST_POLICY_REF.implementationDigest,
    maxCostMicros: SERVER_MODEL_COST_POLICY_REF.maxCostMicros,
    inputTokenLimit: expectedEnvelope.inputTokenLimit,
    outputTokenLimit: expectedEnvelope.outputTokenLimit,
  };
  if (!input.profile?.costPolicyRef || !input.profile.costEnvelope) {
    return {
      ...base,
      status: "legacy_unverified",
      reason: "legacy_unverified",
      verification: "legacy_unverified",
      worstCaseCostMicros: null,
      pricingStatus: null,
    };
  }
  if (!isCanonicalModelCostPolicyRef(input.profile.costPolicyRef)) {
    return {
      ...base,
      status: "policy_unverified",
      reason: "policy_identity_mismatch",
      verification: "rejected",
      worstCaseCostMicros: null,
      pricingStatus: null,
    };
  }
  if (canonicalModelPricingJson(input.profile.costEnvelope)
    !== canonicalModelPricingJson(expectedEnvelope)) {
    return {
      ...base,
      status: "policy_unverified",
      reason: "envelope_mismatch",
      verification: "rejected",
      worstCaseCostMicros: null,
      pricingStatus: null,
    };
  }
  const pricing = pricingRefForProfile(input.profile);
  if (pricing.status === "unknown") {
    return {
      ...base,
      status: "pricing_unknown",
      reason: "pricing_unknown",
      verification: "rejected",
      worstCaseCostMicros: null,
      pricingStatus: "unknown",
    };
  }
  if (pricing.status === "not_applicable") {
    const externalSubscription = pricing.reason === "external_subscription";
    return {
      ...base,
      status: "allowed",
      reason: externalSubscription ? "external_subscription" : "simulator",
      verification: "current_verified",
      worstCaseCostMicros: externalSubscription ? null : 0,
      pricingStatus: "not_applicable",
    };
  }
  const rates = pricing.rates!;
  const worstCaseCostMicros = Math.ceil(
    expectedEnvelope.inputTokenLimit * rates.input
      + expectedEnvelope.outputTokenLimit * rates.output,
  );
  if (
    expectedEnvelope.inputTokenLimit > SERVER_MODEL_COST_POLICY_REF.maxInputTokens
    || expectedEnvelope.outputTokenLimit > SERVER_MODEL_COST_POLICY_REF.maxOutputTokens
  ) {
    return {
      ...base,
      status: "limit_exceeded",
      reason: "envelope_bounds_exceeded",
      verification: "rejected",
      worstCaseCostMicros,
      pricingStatus: "known",
    };
  }
  if (!Number.isSafeInteger(worstCaseCostMicros)
    || worstCaseCostMicros > SERVER_MODEL_COST_POLICY_REF.maxCostMicros) {
    return {
      ...base,
      status: "limit_exceeded",
      reason: "limit_exceeded",
      verification: "rejected",
      worstCaseCostMicros: Number.isSafeInteger(worstCaseCostMicros)
        ? worstCaseCostMicros
        : null,
      pricingStatus: "known",
    };
  }
  return {
    ...base,
    status: "allowed",
    reason: "within_limit",
    verification: "current_verified",
    worstCaseCostMicros,
    pricingStatus: "known",
  };
}

function token(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export interface ObservedOpenAIUsage {
  input_tokens?: unknown;
  output_tokens?: unknown;
  total_tokens?: unknown;
  input_tokens_details?: { cached_tokens?: unknown };
}

function unknownUsage(input: {
  pricingRef: ModelPricingRef;
  inputTokens: number | null;
  cachedInputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  actualServiceTier: string | null;
  reason: ModelCostUnknownReason;
}): ModelUsage {
  return {
    inputTokens: input.inputTokens,
    cachedInputTokens: input.cachedInputTokens,
    outputTokens: input.outputTokens,
    totalTokens: input.totalTokens,
    costStatus: "unknown",
    estimatedCostMicros: null,
    costUnknownReason: input.reason,
    actualServiceTier: input.actualServiceTier,
    estimatorRef: MODEL_COST_ESTIMATOR_REF,
    pricingRef: input.pricingRef,
  };
}

export function observeOpenAIModelUsage(input: {
  profile: ModelProfileRef;
  actualModel: unknown;
  actualServiceTier: unknown;
  usage: ObservedOpenAIUsage | undefined;
}): ModelUsage {
  const pricing = pricingRefForProfile(input.profile);
  const actualServiceTier = typeof input.actualServiceTier === "string" ? input.actualServiceTier : null;
  const usage = input.usage;
  const inputTokens = token(usage?.input_tokens);
  const cachedInputTokens = token(usage?.input_tokens_details?.cached_tokens);
  const outputTokens = token(usage?.output_tokens);
  const totalTokens = token(usage?.total_tokens);
  const base = { pricingRef: pricing, inputTokens, cachedInputTokens, outputTokens, totalTokens, actualServiceTier };
  if (pricing.status !== "known") {
    return unknownUsage({ ...base, reason: pricing.reason as ModelPricingUnknownReason });
  }
  if (typeof input.actualModel !== "string") {
    return unknownUsage({ ...base, reason: "response_model_missing" });
  }
  if (input.actualModel !== pricing.model) {
    return unknownUsage({ ...base, reason: "response_model_mismatch" });
  }
  if (actualServiceTier === null) {
    return unknownUsage({ ...base, reason: "service_tier_missing" });
  }
  if (actualServiceTier !== pricing.serviceTier) {
    return unknownUsage({ ...base, reason: "service_tier_mismatch" });
  }
  if (!usage) return unknownUsage({ ...base, reason: "usage_missing" });
  if (usage.input_tokens === undefined
    || usage.output_tokens === undefined
    || usage.total_tokens === undefined
    || usage.input_tokens_details?.cached_tokens === undefined) {
    return unknownUsage({ ...base, reason: "token_details_missing" });
  }
  if (inputTokens === null
    || cachedInputTokens === null
    || outputTokens === null
    || totalTokens === null
    || cachedInputTokens > inputTokens
    || totalTokens !== inputTokens + outputTokens) {
    return unknownUsage({ ...base, reason: "token_values_invalid" });
  }
  const rates = pricing.rates!;
  const estimatedCostMicros = Math.ceil(
    (inputTokens - cachedInputTokens) * rates.input
      + cachedInputTokens * rates.cachedInput
      + outputTokens * rates.output,
  );
  if (!Number.isSafeInteger(estimatedCostMicros)) {
    return unknownUsage({ ...base, reason: "token_values_invalid" });
  }
  return {
    ...base,
    costStatus: "known",
    estimatedCostMicros,
    estimatorRef: MODEL_COST_ESTIMATOR_REF,
  };
}

export function simulatorModelUsage(profile: ModelProfileRef): ModelUsage {
  return {
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    costStatus: "not_applicable",
    estimatedCostMicros: 0,
    actualServiceTier: null,
    estimatorRef: MODEL_COST_ESTIMATOR_REF,
    pricingRef: pricingRefForProfile(profile),
  };
}

export function codexCliModelUsage(profile: ModelProfileRef): ModelUsage {
  return {
    inputTokens: null,
    cachedInputTokens: null,
    outputTokens: null,
    totalTokens: null,
    costStatus: "not_applicable",
    estimatedCostMicros: null,
    actualServiceTier: null,
    estimatorRef: MODEL_COST_ESTIMATOR_REF,
    pricingRef: pricingRefForProfile(profile),
  };
}

export interface ModelCostObservation {
  provider?: string | null;
  model?: string | null;
  usage?: ModelUsage | null;
}

export function summarizeModelCostObservations(values: readonly ModelCostObservation[]) {
  const groups = new Map<string, {
    provider: string;
    model: string;
    observationCount: number;
    knownCount: number;
    unknownCount: number;
    notApplicableCount: number;
    knownEstimatedCostMicros: number;
  }>();
  let knownEstimatedCostMicros = 0;
  let knownCount = 0;
  let unknownCount = 0;
  let notApplicableCount = 0;
  for (const value of values) {
    if (typeof value.provider !== "string"
      || value.provider.length === 0
      || typeof value.model !== "string"
      || value.model.length === 0) {
      continue;
    }
    const provider = value.provider;
    const model = value.model;
    const key = `${provider}\u0000${model}`;
    const group = groups.get(key) ?? {
      provider,
      model,
      observationCount: 0,
      knownCount: 0,
      unknownCount: 0,
      notApplicableCount: 0,
      knownEstimatedCostMicros: 0,
    };
    group.observationCount += 1;
    if (!value.usage) {
      unknownCount += 1;
      group.unknownCount += 1;
    } else if (value.usage.costStatus === "known"
      && typeof value.usage.estimatedCostMicros === "number"
      && Number.isSafeInteger(value.usage.estimatedCostMicros)
      && value.usage.estimatedCostMicros >= 0) {
      knownCount += 1;
      group.knownCount += 1;
      knownEstimatedCostMicros += value.usage.estimatedCostMicros;
      group.knownEstimatedCostMicros += value.usage.estimatedCostMicros;
    } else if (value.usage.costStatus === "not_applicable") {
      notApplicableCount += 1;
      group.notApplicableCount += 1;
    } else {
      unknownCount += 1;
      group.unknownCount += 1;
    }
    groups.set(key, group);
  }
  return {
    knownEstimatedCostMicros,
    knownCount,
    unknownCount,
    notApplicableCount,
    byProviderModel: [...groups.values()].sort((left, right) => (
      lexical(left.provider, right.provider) || lexical(left.model, right.model)
    )),
  };
}

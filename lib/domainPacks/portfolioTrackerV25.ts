import { portfolioTrackerPackV24, portfolioPublicationEvaluatorV24 } from "./portfolioTrackerV24.ts";
import {
  PORTFOLIO_PROVIDER_INPUT_KEY,
  PORTFOLIO_PROVIDER_NAMESPACE,
  PORTFOLIO_PROVIDER_PUBLISHER,
  portfolioMarketProviderV25,
} from "./portfolioMarketProviderV25.ts";
import type { DomainPack } from "../domainRegistry.ts";
import {
  type EvidenceAdapterRegistration,
  type TrustedServerEvidenceInput,
} from "../evidenceFabric.ts";
import type {
  EvidenceAdapterRef,
  EvidenceItem,
  EvidenceRequirement,
  JsonSchema,
  JsonValue,
  PublicationViolation,
  TrustedEvidenceProviderRef,
} from "@/types/domain";
import type {
  PackPublicationEvaluationInput,
  TrustedPublicationEvaluatorRegistration,
} from "../publicationEvaluator.ts";
import {
  PORTFOLIO_V25_ADAPTER_IMPLEMENTATION_DIGEST,
  PORTFOLIO_V25_EVALUATOR_IMPLEMENTATION_DIGEST,
  PORTFOLIO_V25_PACK_IMPLEMENTATION_DIGEST,
  portfolioTrackerV25Authority,
} from "./portfolioTrackerV25Authority.ts";
import { defineImmutableBuiltIn } from "../immutableBuiltInDefinition.ts";

const MARKET_ADAPTER_IMPLEMENTATION_DIGEST = PORTFOLIO_V25_ADAPTER_IMPLEMENTATION_DIGEST;
const PUBLICATION_EVALUATOR_IMPLEMENTATION_DIGEST = PORTFOLIO_V25_EVALUATOR_IMPLEMENTATION_DIGEST;
const PACK_IMPLEMENTATION_DIGEST = PORTFOLIO_V25_PACK_IMPLEMENTATION_DIGEST;

const PACK_REF = Object.freeze({
  id: "portfolio-tracker",
  version: "2.5.0",
  contractVersion: "1.0" as const,
  implementationDigest: PACK_IMPLEMENTATION_DIGEST,
});
const PACK_MANIFEST = Object.freeze({
  ...portfolioTrackerPackV24.manifest,
  ...PACK_REF,
});

export const PORTFOLIO_MARKET_PROVIDER_REF_V25: TrustedEvidenceProviderRef = Object.freeze({
  providerId: portfolioMarketProviderV25.id,
  version: portfolioMarketProviderV25.version,
  implementationDigest: portfolioMarketProviderV25.implementationDigest,
  configDigest: portfolioMarketProviderV25.configDigest,
  packRef: PACK_REF,
});

const MARKET_REQUIREMENT_ID = "portfolio-market-snapshot";
const MARKET_ADAPTER_ID = "portfolio_market_snapshot";
const MARKET_ADAPTER_VERSION = "portfolio-market-adapter-v3";

function isObject(value: unknown): value is Record<string, JsonValue> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sameProviderRef(value: unknown) {
  if (!isObject(value) || !isObject(value.packRef)) return false;
  const expected = PORTFOLIO_MARKET_PROVIDER_REF_V25;
  return value.providerId === expected.providerId
    && value.version === expected.version
    && value.implementationDigest === expected.implementationDigest
    && value.configDigest === expected.configDigest
    && value.packRef.id === expected.packRef.id
    && value.packRef.version === expected.packRef.version
    && value.packRef.contractVersion === expected.packRef.contractVersion
    && value.packRef.implementationDigest === expected.packRef.implementationDigest;
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function itemFreshness(capturedAt: string, publishedAt: string, maxAgeMinutes: number) {
  const captured = Date.parse(capturedAt);
  const published = Date.parse(publishedAt);
  if (!Number.isFinite(captured) || !Number.isFinite(published) || published > captured) return "unknown" as const;
  return captured - published <= maxAgeMinutes * 60_000 ? "fresh" as const : "stale" as const;
}

function missingItem(requirement: EvidenceRequirement, capturedAt: string, errorCode: string): EvidenceItem {
  return {
    id: `${requirement.id}:provider-unavailable`,
    requirementId: requirement.id,
    sourceType: "portfolio_market_snapshot",
    title: "Trusted Portfolio market provider unavailable",
    value: null,
    sourceRef: "provider:twelve-data:unavailable",
    sourceUrl: "https://api.twelvedata.com/quote",
    publisher: PORTFOLIO_PROVIDER_PUBLISHER,
    trustTier: "primary",
    freshness: "unknown",
    fetchStatus: "missing",
    errorCode,
    capturedAt,
    providerRef: PORTFOLIO_MARKET_PROVIDER_REF_V25,
  };
}

async function collectPortfolioMarketEvidenceV25(
  requirement: EvidenceRequirement,
  _callerVariables: Record<string, string>,
  capturedAt: string,
  serverInput?: TrustedServerEvidenceInput,
): Promise<EvidenceItem[]> {
  const raw = serverInput?.values[PORTFOLIO_PROVIDER_INPUT_KEY];
  if (!Array.isArray(raw) || raw.length === 0) {
    return [missingItem(requirement, capturedAt, raw === undefined ? "PROVIDER_UNCONFIGURED" : "PROVIDER_NO_SYMBOLS")];
  }
  const partial = raw.some((entry) => !isObject(entry) || entry.fetchStatus !== "succeeded");
  return Promise.all(raw.map(async (entry, index): Promise<EvidenceItem> => {
    if (!isObject(entry) || !sameProviderRef(entry.providerRef) || !isObject(entry.requested)) {
      return missingItem(requirement, capturedAt, "PROVIDER_RESULT_IDENTITY_INVALID");
    }
    const requested = entry.requested;
    const symbol = typeof requested.symbol === "string" ? requested.symbol : `symbol-${index + 1}`;
    const providerSymbol = typeof requested.providerSymbol === "string" ? requested.providerSymbol : symbol;
    const providerRef = PORTFOLIO_MARKET_PROVIDER_REF_V25;
    if (entry.fetchStatus !== "succeeded" || !isObject(entry.quote)) {
      const status = entry.fetchStatus === "failed" ? "failed" as const : "missing" as const;
      return {
        id: `${requirement.id}:${symbol.toLowerCase()}:${index + 1}`,
        requirementId: requirement.id,
        sourceType: "portfolio_market_snapshot",
        title: `${symbol} trusted market snapshot unavailable`,
        value: null,
        sourceRef: `provider:twelve-data:${providerSymbol}`,
        sourceUrl: "https://api.twelvedata.com/quote",
        publisher: PORTFOLIO_PROVIDER_PUBLISHER,
        trustTier: "primary",
        freshness: "unknown",
        fetchStatus: status,
        errorCode: typeof entry.errorCode === "string" ? entry.errorCode : "PROVIDER_RESULT_INVALID",
        capturedAt,
        providerRef,
      };
    }
    const publishedAt = typeof entry.quote.asOf === "string" ? entry.quote.asOf : "";
    const canonical = JSON.stringify(entry.quote);
    const freshness = partial ? "unknown" : itemFreshness(capturedAt, publishedAt, requirement.maxAgeMinutes ?? 30);
    const unusableTimestamp = freshness === "unknown";
    return {
      id: `${requirement.id}:${symbol.toLowerCase()}:${index + 1}`,
      requirementId: requirement.id,
      sourceType: "portfolio_market_snapshot",
      title: `${symbol} Twelve Data quote`,
      value: entry.quote,
      sourceRef: `provider:twelve-data:${providerSymbol}`,
      sourceUrl: "https://api.twelvedata.com/quote",
      publisher: PORTFOLIO_PROVIDER_PUBLISHER,
      publishedAt,
      contentHash: await sha256(canonical),
      trustTier: "primary",
      freshness,
      fetchStatus: partial || unusableTimestamp ? "failed" : "succeeded",
      ...(partial
        ? { errorCode: "PROVIDER_PARTIAL" }
        : unusableTimestamp
          ? { errorCode: "PROVIDER_PUBLISHED_AT_INVALID" }
          : {}),
      capturedAt,
      providerRef,
    };
  }));
}

const configSchema: JsonSchema = {
  type: "object",
  required: ["inputKey", "provider"],
  properties: {
    inputKey: { type: "string", const: PORTFOLIO_PROVIDER_INPUT_KEY },
    provider: { type: "string", const: "twelve-data-quote" },
  },
  additionalProperties: false,
};

const outputSchema: JsonSchema = {
  type: "array",
  minItems: 1,
  maxItems: 20,
  items: { type: "object" },
};

export const portfolioMarketEvidenceAdapterV25: EvidenceAdapterRegistration = defineImmutableBuiltIn({
  id: MARKET_ADAPTER_ID,
  version: MARKET_ADAPTER_VERSION,
  defaultVersion: "portfolio-market-adapter-v1",
  configSchema,
  outputSchema,
  trustPolicy: {
    description: "Exact Pack-bound Twelve Data quote evidence supplied only by the server provider boundary.",
    allowedTrustTiers: ["primary" as const],
    networkAccess: "none" as const,
    codePolicy: "trusted_server_only" as const,
  },
  inputAuthority: {
    kind: "server_owned" as const,
    namespace: PORTFOLIO_PROVIDER_NAMESPACE,
    publisher: PORTFOLIO_PROVIDER_PUBLISHER,
  },
  policy: {
    inputKey: PORTFOLIO_PROVIDER_INPUT_KEY,
    endpoint: "https://api.twelvedata.com/quote",
    sourceType: "portfolio_market_snapshot",
    unavailable: "explicit-missing-or-failed-item",
  },
  handler: collectPortfolioMarketEvidenceV25,
  dependencySources: { isObject, sameProviderRef, sha256, itemFreshness, missingItem },
}, "portfolio-tracker@2.5.0 adapter");

export const PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V25: EvidenceAdapterRef = Object.freeze({
  adapterId: MARKET_ADAPTER_ID,
  version: MARKET_ADAPTER_VERSION,
  implementationDigest: MARKET_ADAPTER_IMPLEMENTATION_DIGEST,
});

const requirement: EvidenceRequirement = Object.freeze({
  id: MARKET_REQUIREMENT_ID,
  adapterId: MARKET_ADAPTER_ID,
  adapterVersion: MARKET_ADAPTER_VERSION,
  title: "Exact Twelve Data current quote for actionable Portfolio output",
  required: true,
  trustTier: "primary",
  maxAgeMinutes: 30,
  config: { inputKey: PORTFOLIO_PROVIDER_INPUT_KEY, provider: "twelve-data-quote" },
});

function translateForV24(input: PackPublicationEvaluationInput): PackPublicationEvaluationInput {
  const actualRef = input.evidenceAdapterRefs?.filter((ref) => (
    ref.adapterId === MARKET_ADAPTER_ID && ref.version === MARKET_ADAPTER_VERSION
  ));
  const exact = actualRef?.length === 1 ? actualRef[0] : undefined;
  return {
    ...input,
    evidenceItems: input.evidenceItems.map((item) => item.adapterRef?.adapterId === MARKET_ADAPTER_ID
      && item.adapterRef.version === MARKET_ADAPTER_VERSION
      && exact
      && item.adapterRef.implementationDigest === exact.implementationDigest
      ? {
          ...item,
          adapterRef: {
            adapterId: MARKET_ADAPTER_ID,
            version: "portfolio-market-adapter-v2",
            implementationDigest: "sha256:7db95aafa3f21bdab5fba631ffb14b1e63d02b516c477290ae1eedc49f1e5e37",
          },
        }
      : item),
  };
}

function translateViolation(
  violation: PublicationViolation,
  actualAdapterRef: EvidenceAdapterRef | undefined,
): PublicationViolation {
  const details = isObject(violation.details) ? violation.details : undefined;
  return {
    ...violation,
    ...(details ? {
      details: {
        ...details,
        exactAdapterRef: (actualAdapterRef ?? PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V25) as unknown as JsonValue,
        exactProviderRef: PORTFOLIO_MARKET_PROVIDER_REF_V25 as unknown as JsonValue,
      },
    } : {}),
  };
}

function evaluatePortfolioPublicationV25(input: PackPublicationEvaluationInput) {
  const actualAdapterRefs = input.evidenceAdapterRefs?.filter((ref) => (
    ref.adapterId === MARKET_ADAPTER_ID && ref.version === MARKET_ADAPTER_VERSION
  ));
  const actualAdapterRef = actualAdapterRefs?.length === 1 ? actualAdapterRefs[0] : undefined;
  const decision = portfolioPublicationEvaluatorV24.evaluate(translateForV24(input));
  return {
    ...decision,
    violations: decision.violations.map((violation) => translateViolation(violation, actualAdapterRef)),
  };
}

export const portfolioPublicationEvaluatorV25: TrustedPublicationEvaluatorRegistration = defineImmutableBuiltIn({
  id: "portfolio-publication-quality",
  version: "2.2.0",
  implementationDigest: PUBLICATION_EVALUATOR_IMPLEMENTATION_DIGEST,
  evaluate: evaluatePortfolioPublicationV25,
  dependencySources: { isObject, translateForV24, translateViolation },
}, "portfolio-tracker@2.5.0 evaluator");

export const portfolioTrackerPackV25: DomainPack = defineImmutableBuiltIn({
  ...portfolioTrackerPackV24,
  manifest: PACK_MANIFEST,
  evidenceRequirements: [
    ...portfolioTrackerPackV24.evidenceRequirements.filter((item) => item.id !== MARKET_REQUIREMENT_ID),
    requirement,
  ],
  evidenceAdapters: [portfolioMarketEvidenceAdapterV25],
  evidenceProviders: [portfolioMarketProviderV25],
  publicationEvaluator: portfolioPublicationEvaluatorV25,
  trustedBundleAuthority: portfolioTrackerV25Authority,
}, "portfolio-tracker@2.5.0");

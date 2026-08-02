import { portfolioTrackerPackV22 } from "./portfolioTrackerV22.ts";
import type { DomainPack } from "../domainRegistry.ts";
import type { EvidenceAdapterRegistration } from "../evidenceFabric.ts";
import type {
  EvidenceAdapterRef,
  EvidenceItem,
  EvidenceRequirement,
  JsonSchema,
  JsonValue,
  PublicationViolation,
} from "@/types/domain";
import type {
  PackPublicationEvaluationInput,
  TrustedPublicationEvaluatorRegistration,
} from "../publicationEvaluator.ts";
import { defineImmutableBuiltIn } from "../immutableBuiltInDefinition.ts";

const MARKET_REQUIREMENT_ID = "portfolio-market-snapshot";
const MARKET_ADAPTER_ID = "portfolio_market_snapshot";
const MARKET_ADAPTER_VERSION = "portfolio-market-adapter-v1";
const MARKET_VARIABLE_KEY = "portfolioMarketSnapshot";
const MARKET_MAX_AGE_MINUTES = 30;

const marketConfigSchema: JsonSchema = {
  type: "object",
  required: ["variableKey"],
  properties: {
    variableKey: { type: "string", const: MARKET_VARIABLE_KEY },
  },
  additionalProperties: false,
};

const marketOutputSchema: JsonSchema = {
  type: "array",
  maxItems: 100,
  items: {
    type: "object",
    required: [
      "id", "requirementId", "sourceType", "title", "value", "sourceRef",
      "publisher", "trustTier", "freshness", "fetchStatus", "capturedAt",
    ],
    properties: {
      id: { type: "string", minLength: 1, maxLength: 160 },
      requirementId: { type: "string", const: MARKET_REQUIREMENT_ID },
      sourceType: { type: "string", const: "portfolio_market_snapshot" },
      title: { type: "string", minLength: 1, maxLength: 240 },
      value: {},
      sourceRef: { type: "string", minLength: 1, maxLength: 240 },
      publisher: { type: "string", const: "trusted/portfolio-pack" },
      publishedAt: { type: "string", minLength: 1, maxLength: 80 },
      contentHash: { type: "string", pattern: "^[a-f0-9]{64}$" },
      trustTier: { type: "string", const: "primary" },
      freshness: { type: "string", enum: ["fresh", "stale", "unknown"] },
      fetchStatus: { type: "string", enum: ["succeeded", "failed", "missing"] },
      errorCode: { type: "string", minLength: 1, maxLength: 120 },
      capturedAt: { type: "string", minLength: 1, maxLength: 80 },
    },
    additionalProperties: true,
  },
};

function objectValue(value: unknown): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizedMarketQuote(value: JsonValue) {
  if (!objectValue(value)) return undefined;
  const symbol = typeof value.symbol === "string" ? value.symbol.trim().toUpperCase() : "";
  const price = typeof value.price === "number" && Number.isFinite(value.price) && value.price > 0
    ? value.price
    : undefined;
  const asOf = typeof value.asOf === "string" && Number.isFinite(Date.parse(value.asOf))
    ? new Date(value.asOf).toISOString()
    : undefined;
  const currency = typeof value.currency === "string" && value.currency.trim()
    ? value.currency.trim().toUpperCase()
    : undefined;
  if (!symbol || price === undefined || !asOf) return undefined;
  return { symbol, price, asOf, ...(currency ? { currency } : {}) };
}

function marketFreshness(capturedAt: string, publishedAt: string, maxAgeMinutes: number) {
  const captured = Date.parse(capturedAt);
  const published = Date.parse(publishedAt);
  if (!Number.isFinite(captured) || !Number.isFinite(published)) return "unknown" as const;
  return captured - published <= maxAgeMinutes * 60_000 ? "fresh" as const : "stale" as const;
}

function marketItemId(requirementId: string, symbol: string, index: number) {
  return `${requirementId}:${symbol.toLocaleLowerCase("en-US")}:${index + 1}`;
}

async function hashMarketValue(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function collectPortfolioMarketEvidence(
  requirement: EvidenceRequirement,
  variables: Record<string, string>,
  capturedAt: string,
): Promise<EvidenceItem[]> {
  const variableKey = requirement.config?.variableKey === MARKET_VARIABLE_KEY
    ? MARKET_VARIABLE_KEY
    : undefined;
  const sourceRef = `trusted-pack-variable:${variableKey ?? "invalid"}`;
  const unavailable = (fetchStatus: "missing" | "failed", errorCode: string): EvidenceItem[] => [{
    id: `${requirement.id}:unavailable`,
    requirementId: requirement.id,
    sourceType: "portfolio_market_snapshot",
    title: "Trusted Portfolio market snapshot unavailable",
    value: null,
    sourceRef,
    publisher: "trusted/portfolio-pack",
    trustTier: "primary",
    freshness: "unknown",
    fetchStatus,
    errorCode,
    capturedAt,
  }];
  if (!variableKey || !variables[variableKey]) return unavailable("missing", "MARKET_SNAPSHOT_UNAVAILABLE");
  let decoded: JsonValue;
  try {
    decoded = JSON.parse(variables[variableKey]) as JsonValue;
  } catch {
    return unavailable("failed", "MARKET_SNAPSHOT_INVALID");
  }
  const values = Array.isArray(decoded) ? decoded : [decoded];
  const quotes = values.map(normalizedMarketQuote);
  if (!quotes.length || quotes.some((quote) => !quote)) {
    return unavailable("failed", "MARKET_SNAPSHOT_INVALID");
  }
  return Promise.all(quotes.map(async (quote, index) => {
    const exact = quote!;
    const canonicalValue = JSON.stringify(exact);
    return {
      id: marketItemId(requirement.id, exact.symbol, index),
      requirementId: requirement.id,
      sourceType: "portfolio_market_snapshot",
      title: `${exact.symbol} trusted market snapshot`,
      value: exact,
      sourceRef: `${sourceRef}:${exact.symbol}`,
      publisher: "trusted/portfolio-pack",
      publishedAt: exact.asOf,
      contentHash: await hashMarketValue(canonicalValue),
      trustTier: "primary" as const,
      freshness: marketFreshness(
        capturedAt,
        exact.asOf,
        requirement.maxAgeMinutes ?? MARKET_MAX_AGE_MINUTES,
      ),
      fetchStatus: "succeeded" as const,
      capturedAt,
    };
  }));
}

export const portfolioMarketEvidenceAdapter: EvidenceAdapterRegistration = defineImmutableBuiltIn({
  id: MARKET_ADAPTER_ID,
  version: MARKET_ADAPTER_VERSION,
  defaultVersion: MARKET_ADAPTER_VERSION,
  configSchema: marketConfigSchema,
  outputSchema: marketOutputSchema,
  trustPolicy: {
    description: "Trusted Portfolio Pack market snapshots supplied by the server execution boundary.",
    allowedTrustTiers: ["primary" as const],
    networkAccess: "none" as const,
    codePolicy: "trusted_server_only" as const,
  },
  policy: {
    variableKey: MARKET_VARIABLE_KEY,
    publisher: "trusted/portfolio-pack",
    sourceType: "portfolio_market_snapshot",
    freshness: { maxAgeMinutes: MARKET_MAX_AGE_MINUTES },
    unavailable: "explicit-missing-or-failed-item",
  },
  handler: collectPortfolioMarketEvidence,
  dependencySources: {
    objectValue,
    normalizedMarketQuote,
    marketFreshness,
    marketItemId,
    hashMarketValue,
  },
}, "portfolio-tracker@2.3.0 adapter");

export const PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF: EvidenceAdapterRef = Object.freeze({
  adapterId: MARKET_ADAPTER_ID,
  version: MARKET_ADAPTER_VERSION,
  implementationDigest: "sha256:a1d9b31c26bf1079a3ac7539c043547b96f2c2080cb2f07f89e68a44e41572c5",
});

const portfolioMarketRequirement: EvidenceRequirement = Object.freeze({
  id: MARKET_REQUIREMENT_ID,
  adapterId: MARKET_ADAPTER_ID,
  adapterVersion: MARKET_ADAPTER_VERSION,
  title: "Trusted current market snapshot for actionable Portfolio output",
  required: false,
  trustTier: "primary",
  maxAgeMinutes: MARKET_MAX_AGE_MINUTES,
  config: { variableKey: MARKET_VARIABLE_KEY },
});

type ActionCandidate = {
  path: string;
  kind: string;
  evidenceIds: string[];
  symbols: string[];
};

function evidenceIds(value: JsonValue | undefined) {
  return Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())))]
    : [];
}

function normalizedSymbols(value: JsonValue | undefined) {
  if (!objectValue(value)) return [];
  return Object.keys(value).map((symbol) => symbol.trim().toUpperCase()).filter(Boolean).sort();
}

function proposedActionCandidate(value: JsonValue, index: number): ActionCandidate | undefined {
  if (!objectValue(value)) return undefined;
  const rawKind = typeof value.side === "string"
    ? value.side
    : typeof value.action === "string"
      ? value.action
      : typeof value.type === "string"
        ? value.type
        : "";
  const kind = rawKind.trim().toLocaleLowerCase("en-US").replaceAll("-", "_");
  const targetSymbols = normalizedSymbols(value.targetWeights ?? value.targetAllocation);
  const supported = kind === "buy"
    || kind === "sell"
    || kind === "hold"
    || kind === "rebalance"
    || kind === "target_allocation"
    || targetSymbols.length > 0;
  if (!supported) return undefined;
  const symbol = typeof value.symbol === "string" ? value.symbol.trim().toUpperCase() : "";
  return {
    path: `/domainData/proposedActions/${index}`,
    kind: kind || "target_allocation",
    evidenceIds: evidenceIds(value.evidenceIds),
    symbols: [...new Set([...(symbol ? [symbol] : []), ...targetSymbols])].sort(),
  };
}

function actionCandidates(input: PackPublicationEvaluationInput): ActionCandidate[] {
  const domainData = objectValue(input.result.domainData) ? input.result.domainData : undefined;
  const proposed = Array.isArray(domainData?.proposedActions)
    ? domainData.proposedActions
        .map(proposedActionCandidate)
        .filter((candidate): candidate is ActionCandidate => Boolean(candidate))
    : [];
  const actionEvidence = objectValue(domainData?.actionItemEvidence)
    ? domainData.actionItemEvidence
    : undefined;
  const generic = input.result.actionItems.map((item, index) => ({
    path: `/actionItems/${index}`,
    kind: "structured_action_item",
    evidenceIds: evidenceIds(actionEvidence?.[item.id]),
    symbols: [],
  }));
  return [...proposed, ...generic];
}

function sameAdapterRef(left: EvidenceAdapterRef | undefined, right: EvidenceAdapterRef) {
  return Boolean(left)
    && left?.adapterId === right.adapterId
    && left?.version === right.version
    && left?.implementationDigest === right.implementationDigest;
}

function marketSymbol(item: EvidenceItem) {
  return objectValue(item.value) && typeof item.value.symbol === "string"
    ? item.value.symbol.trim().toUpperCase()
    : "";
}

function evaluatePortfolioPublicationV23(input: PackPublicationEvaluationInput) {
  const actions = actionCandidates(input);
  if (!actions.length) return { outcome: "pass" as const, violations: [] };
  const qualityEvidenceIds = new Set(input.evidenceQualityDecision.evidenceItemIds);
  const qualityRequirementIds = new Set(input.evidenceQualityDecision.requirementIds);
  const marketItems = input.evidenceItems.filter((item) => (
    item.requirementId === MARKET_REQUIREMENT_ID
    && sameAdapterRef(item.adapterRef, PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF)
    && item.fetchStatus === "succeeded"
    && item.freshness === "fresh"
    && item.trustTier === "primary"
    && input.evidenceQualityDecision.outcome === "pass"
    && qualityRequirementIds.has(MARKET_REQUIREMENT_ID)
    && qualityEvidenceIds.has(item.id)
  ));
  const citedByClaims = new Set(input.result.claims.flatMap((claim) => claim.evidenceIds));
  const selectedBySources = new Set(input.result.sources.map((source) => source.evidenceId));
  const violations: PublicationViolation[] = [];
  for (const action of actions) {
    const linked = new Set(action.evidenceIds);
    const usable = marketItems.filter((item) => (
      linked.has(item.id)
      && citedByClaims.has(item.id)
      && selectedBySources.has(item.id)
    ));
    const coveredSymbols = new Set(usable.map(marketSymbol).filter(Boolean));
    const relevant = usable.length > 0
      && action.symbols.every((symbol) => coveredSymbols.has(symbol));
    if (!relevant) {
      violations.push({
        code: "PORTFOLIO_ACTION_MARKET_EVIDENCE_REQUIRED",
        message: "Actionable Portfolio output requires linked, fresh, exact trusted market evidence for every referenced symbol.",
        resultPaths: [action.path],
        requirementIds: [MARKET_REQUIREMENT_ID],
        evidenceItemIds: [...linked],
        details: {
          actionKind: action.kind,
          requiredSymbols: action.symbols,
          exactAdapterRef: {
            adapterId: PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF.adapterId,
            version: PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF.version,
            implementationDigest: PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF.implementationDigest,
          },
          evidenceQualityOutcome: input.evidenceQualityDecision.outcome,
        },
      });
    }
  }
  return {
    outcome: violations.length ? "blocked" as const : "pass" as const,
    violations,
  };
}

export const portfolioPublicationEvaluatorV23: TrustedPublicationEvaluatorRegistration = defineImmutableBuiltIn({
  id: "portfolio-publication-quality",
  version: "2.0.0",
  implementationDigest: "sha256:8cf63ae11116bf93373280401d3bab7d06d932f14367c5f71f953251991e3f80",
  evaluate: evaluatePortfolioPublicationV23,
}, "portfolio-tracker@2.3.0 evaluator");

/**
 * V2.3 keeps all historical Pack identities installed and adds an exact,
 * trusted market-evidence adapter plus a bounded actionable-output gate.
 */
export const portfolioTrackerPackV23: DomainPack = defineImmutableBuiltIn({
  ...portfolioTrackerPackV22,
  manifest: {
    ...portfolioTrackerPackV22.manifest,
    version: "2.3.0",
    implementationDigest: "sha256:ab3f03f442ad10d219522755662462023022065132be912ed0fa69c8aa8c2b1a",
  },
  dataRequirements: [...portfolioTrackerPackV22.dataRequirements, "trusted_market_snapshot"],
  evidenceRequirements: [
    ...portfolioTrackerPackV22.evidenceRequirements,
    portfolioMarketRequirement,
  ],
  evidenceAdapters: [portfolioMarketEvidenceAdapter],
  publicationEvaluator: portfolioPublicationEvaluatorV23,
}, "portfolio-tracker@2.3.0");

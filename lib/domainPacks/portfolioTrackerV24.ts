import { portfolioTrackerPackV23, portfolioMarketEvidenceAdapter, portfolioPublicationEvaluatorV23 } from "./portfolioTrackerV23.ts";
import type { DomainPack } from "../domainRegistry.ts";
import type { EvidenceAdapterRegistration, TrustedServerEvidenceInput } from "../evidenceFabric.ts";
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
const MARKET_ADAPTER_VERSION = "portfolio-market-adapter-v2";
const MARKET_ADAPTER_DEFAULT_VERSION = "portfolio-market-adapter-v1";
const MARKET_INPUT_NAMESPACE = "portfolio.market_snapshot";
const MARKET_INPUT_PUBLISHER = "trusted/portfolio-pack";
const MARKET_INPUT_KEY = "snapshot";

function unavailableMarketEvidence(
  requirement: EvidenceRequirement,
  capturedAt: string,
): EvidenceItem[] {
  return [{
    id: `${requirement.id}:unavailable`,
    requirementId: requirement.id,
    sourceType: "portfolio_market_snapshot",
    title: "Trusted Portfolio market snapshot unavailable",
    value: null,
    sourceRef: `server-owned:${MARKET_INPUT_NAMESPACE}:missing`,
    publisher: MARKET_INPUT_PUBLISHER,
    trustTier: "primary",
    freshness: "unknown",
    fetchStatus: "missing",
    errorCode: "MARKET_SNAPSHOT_UNAVAILABLE",
    capturedAt,
  }];
}

async function collectPortfolioMarketEvidenceV24(
  requirement: EvidenceRequirement,
  _callerVariables: Record<string, string>,
  capturedAt: string,
  serverInput?: TrustedServerEvidenceInput,
): Promise<EvidenceItem[]> {
  const snapshot = serverInput?.values[MARKET_INPUT_KEY];
  if (snapshot === undefined) return unavailableMarketEvidence(requirement, capturedAt);
  const legacyRequirement: EvidenceRequirement = {
    ...requirement,
    config: { variableKey: "portfolioMarketSnapshot" },
  };
  const normalized = await portfolioMarketEvidenceAdapter.handler(
    legacyRequirement,
    { portfolioMarketSnapshot: JSON.stringify(snapshot) },
    capturedAt,
  );
  return normalized.map((item) => ({
    ...item,
    sourceRef: `server-owned:${MARKET_INPUT_NAMESPACE}:${item.sourceRef?.split(":").at(-1) ?? item.id}`,
    publisher: MARKET_INPUT_PUBLISHER,
  }));
}

const marketConfigSchemaV24: JsonSchema = {
  type: "object",
  required: ["inputKey"],
  properties: { inputKey: { type: "string", const: MARKET_INPUT_KEY } },
  additionalProperties: false,
};

export const portfolioMarketEvidenceAdapterV24: EvidenceAdapterRegistration = defineImmutableBuiltIn({
  id: MARKET_ADAPTER_ID,
  version: MARKET_ADAPTER_VERSION,
  defaultVersion: MARKET_ADAPTER_DEFAULT_VERSION,
  configSchema: marketConfigSchemaV24,
  outputSchema: portfolioMarketEvidenceAdapter.outputSchema,
  trustPolicy: {
    description: "Portfolio Pack snapshots supplied only by the authenticated in-process server boundary.",
    allowedTrustTiers: ["primary" as const],
    networkAccess: "none" as const,
    codePolicy: "trusted_server_only" as const,
  },
  inputAuthority: {
    kind: "server_owned" as const,
    namespace: MARKET_INPUT_NAMESPACE,
    publisher: MARKET_INPUT_PUBLISHER,
  },
  policy: {
    inputKey: MARKET_INPUT_KEY,
    namespace: MARKET_INPUT_NAMESPACE,
    publisher: MARKET_INPUT_PUBLISHER,
    sourceType: "portfolio_market_snapshot",
    unavailable: "explicit-missing-item",
  },
  handler: collectPortfolioMarketEvidenceV24,
  dependencySources: {
    unavailableMarketEvidence,
    historicalQuoteNormalizer: portfolioMarketEvidenceAdapter.handler,
  },
}, "portfolio-tracker@2.4.0 adapter");

export const PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V24: EvidenceAdapterRef = Object.freeze({
  adapterId: MARKET_ADAPTER_ID,
  version: MARKET_ADAPTER_VERSION,
  implementationDigest: "sha256:7db95aafa3f21bdab5fba631ffb14b1e63d02b516c477290ae1eedc49f1e5e37",
});

const portfolioMarketRequirementV24: EvidenceRequirement = Object.freeze({
  id: MARKET_REQUIREMENT_ID,
  adapterId: MARKET_ADAPTER_ID,
  adapterVersion: MARKET_ADAPTER_VERSION,
  title: "Trusted current market snapshot for actionable Portfolio output",
  required: false,
  trustTier: "primary",
  maxAgeMinutes: 30,
  config: { inputKey: MARKET_INPUT_KEY },
});

function translateForHistoricalEvaluator(input: PackPublicationEvaluationInput): PackPublicationEvaluationInput {
  return {
    ...input,
    evidenceItems: input.evidenceItems.map((item) => (
      item.adapterRef?.adapterId === MARKET_ADAPTER_ID
        && item.adapterRef.version === MARKET_ADAPTER_VERSION
        && item.adapterRef.implementationDigest === PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V24.implementationDigest
        ? {
            ...item,
            adapterRef: {
              adapterId: MARKET_ADAPTER_ID,
              version: "portfolio-market-adapter-v1",
              implementationDigest: "sha256:a1d9b31c26bf1079a3ac7539c043547b96f2c2080cb2f07f89e68a44e41572c5",
            },
          }
        : item
    )),
  };
}

function translateViolationIdentity(violation: PublicationViolation): PublicationViolation {
  const details = violation.details && typeof violation.details === "object" && !Array.isArray(violation.details)
    ? violation.details
    : undefined;
  return {
    ...violation,
    ...(details === undefined ? {} : {
      details: {
        ...details,
        exactAdapterRef: PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V24 as unknown as JsonValue,
      },
    }),
  };
}

function evaluatePortfolioPublicationV24(input: PackPublicationEvaluationInput) {
  const decision = portfolioPublicationEvaluatorV23.evaluate(translateForHistoricalEvaluator(input));
  return {
    ...decision,
    violations: decision.violations.map(translateViolationIdentity),
  };
}

export const portfolioPublicationEvaluatorV24: TrustedPublicationEvaluatorRegistration = defineImmutableBuiltIn({
  id: "portfolio-publication-quality",
  version: "2.1.0",
  implementationDigest: "sha256:ab9d48299288163dfdd056633fc23d22f3c3a5929f2638040946901571dffffb",
  evaluate: evaluatePortfolioPublicationV24,
}, "portfolio-tracker@2.4.0 evaluator");

export const portfolioTrackerPackV24: DomainPack = defineImmutableBuiltIn({
  ...portfolioTrackerPackV23,
  manifest: {
    ...portfolioTrackerPackV23.manifest,
    version: "2.4.0",
    implementationDigest: "sha256:85950e6eccb4d1fe8981e632b0c48b7f5fc490aafd212e882cd635765f92f56e",
  },
  evidenceRequirements: [
    ...portfolioTrackerPackV23.evidenceRequirements.filter((item) => item.id !== MARKET_REQUIREMENT_ID),
    portfolioMarketRequirementV24,
  ],
  evidenceAdapters: [portfolioMarketEvidenceAdapterV24],
  publicationEvaluator: portfolioPublicationEvaluatorV24,
}, "portfolio-tracker@2.4.0");

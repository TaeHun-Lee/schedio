import {
  PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V25,
  PORTFOLIO_MARKET_PROVIDER_REF_V25,
  portfolioMarketEvidenceAdapterV25,
  portfolioPublicationEvaluatorV25,
  portfolioTrackerPackV25,
} from "./portfolioTrackerV25.ts";
import { portfolioMarketProviderV25 } from "./portfolioMarketProviderV25.ts";
import {
  portfolioCalendarProvidersV26,
  XKRX_CALENDAR_PROVIDER_V26,
  XNYS_CALENDAR_PROVIDER_V26,
} from "./portfolioCalendarV26.ts";
import {
  PORTFOLIO_V26_ADAPTER_IMPLEMENTATION_DIGEST,
  PORTFOLIO_V26_EVALUATOR_IMPLEMENTATION_DIGEST,
  PORTFOLIO_V26_PACK_IMPLEMENTATION_DIGEST,
  portfolioTrackerV26Authority,
} from "./portfolioTrackerV26Authority.ts";
import type { DomainPack } from "../domainRegistry.ts";
import type { EvidenceAdapterRegistration, TrustedServerEvidenceInput } from "../evidenceFabric.ts";
import type { PackPublicationEvaluationInput, TrustedPublicationEvaluatorRegistration } from "../publicationEvaluator.ts";
import { AppError } from "../server/errors.ts";
import type {
  EvidenceAdapterRef,
  EvidenceItem,
  JsonValue,
  PublicationViolation,
  TrustedEvidenceProviderRef,
} from "@/types/domain";
import { defineImmutableBuiltIn } from "../immutableBuiltInDefinition.ts";

export { XKRX_CALENDAR_PROVIDER_V26, XNYS_CALENDAR_PROVIDER_V26 };

const PACK_REF = Object.freeze({
  id: "portfolio-tracker",
  version: "2.6.0",
  contractVersion: "1.0" as const,
  implementationDigest: PORTFOLIO_V26_PACK_IMPLEMENTATION_DIGEST,
});

export const PORTFOLIO_MARKET_PROVIDER_REF_V26: TrustedEvidenceProviderRef = Object.freeze({
  providerId: portfolioMarketProviderV25.id,
  version: portfolioMarketProviderV25.version,
  implementationDigest: portfolioMarketProviderV25.implementationDigest,
  configDigest: portfolioMarketProviderV25.configDigest,
  packRef: PACK_REF,
});

function isObjectV26(value: unknown): value is Record<string, JsonValue> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasExactProviderRefV26(value: JsonValue | undefined) {
  if (!isObjectV26(value) || !isObjectV26(value.packRef)) return false;
  const packRef = value.packRef;
  return value.providerId === PORTFOLIO_MARKET_PROVIDER_REF_V26.providerId
    && value.version === PORTFOLIO_MARKET_PROVIDER_REF_V26.version
    && value.implementationDigest === PORTFOLIO_MARKET_PROVIDER_REF_V26.implementationDigest
    && value.configDigest === PORTFOLIO_MARKET_PROVIDER_REF_V26.configDigest
    && packRef.id === PORTFOLIO_MARKET_PROVIDER_REF_V26.packRef.id
    && packRef.version === PORTFOLIO_MARKET_PROVIDER_REF_V26.packRef.version
    && packRef.contractVersion === PORTFOLIO_MARKET_PROVIDER_REF_V26.packRef.contractVersion
    && packRef.implementationDigest === PORTFOLIO_MARKET_PROVIDER_REF_V26.packRef.implementationDigest;
}

function hasExactAdapterRefV26(value: EvidenceAdapterRef | undefined) {
  return Boolean(value)
    && value?.adapterId === PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26.adapterId
    && value?.version === PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26.version
    && value?.implementationDigest === PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26.implementationDigest;
}

function translateServerInputForV25(input: TrustedServerEvidenceInput | undefined) {
  if (!input) return undefined;
  const quotes = Array.isArray(input.values.quotes)
    ? input.values.quotes.map((entry) => {
        if (!isObjectV26(entry) || !hasExactProviderRefV26(entry.providerRef)) {
          throw new AppError(
            "TRUSTED_EVIDENCE_PROVIDER_REF_MISMATCH",
            "Trusted Portfolio quote does not match the exact Pack-bound provider identity.",
            400,
          );
        }
        return { ...entry, providerRef: PORTFOLIO_MARKET_PROVIDER_REF_V25 as unknown as JsonValue };
      })
    : input.values.quotes;
  return {
    namespace: input.namespace,
    publisher: input.publisher,
    values: { ...input.values, quotes },
  } as TrustedServerEvidenceInput;
}

function translateEvidenceItemForV26(item: EvidenceItem): EvidenceItem {
  return item.providerRef
    ? { ...item, providerRef: PORTFOLIO_MARKET_PROVIDER_REF_V26 }
    : item;
}

async function collectPortfolioMarketEvidenceV26(
  ...args: Parameters<NonNullable<typeof portfolioMarketEvidenceAdapterV25.handler>>
) {
  const [requirement, variables, capturedAt, serverInput] = args;
  const items = await portfolioMarketEvidenceAdapterV25.handler(
    requirement,
    variables,
    capturedAt,
    translateServerInputForV25(serverInput),
  );
  return items.map(translateEvidenceItemForV26);
}

export const portfolioMarketEvidenceAdapterV26: EvidenceAdapterRegistration = defineImmutableBuiltIn({
  ...portfolioMarketEvidenceAdapterV25,
  version: "portfolio-market-adapter-v4",
  handler: collectPortfolioMarketEvidenceV26,
  dependencySources: {
    isObjectV26,
    hasExactProviderRefV26,
    translateServerInputForV25,
    translateEvidenceItemForV26,
    portfolioMarketEvidenceV25: portfolioMarketEvidenceAdapterV25.handler,
  },
}, "portfolio-tracker@2.6.0 adapter");

export const PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26: EvidenceAdapterRef = Object.freeze({
  adapterId: portfolioMarketEvidenceAdapterV26.id,
  version: portfolioMarketEvidenceAdapterV26.version,
  implementationDigest: PORTFOLIO_V26_ADAPTER_IMPLEMENTATION_DIGEST,
});

function portfolioPublicationProvenanceViolationV26(
  input: PackPublicationEvaluationInput,
): PublicationViolation | undefined {
  const marketItems = input.evidenceItems.filter((item) => item.requirementId === "portfolio-market-snapshot");
  const declaredMarketRefs = (input.evidenceAdapterRefs ?? []).filter((ref) => (
    ref.adapterId === PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26.adapterId
  ));
  if (!marketItems.length && !declaredMarketRefs.length) return undefined;
  const invalidItemIds = marketItems.filter((item) => (
    !hasExactAdapterRefV26(item.adapterRef)
    || !hasExactProviderRefV26(item.providerRef as unknown as JsonValue | undefined)
  )).map((item) => item.id).sort();
  if (declaredMarketRefs.length === 1
    && hasExactAdapterRefV26(declaredMarketRefs[0])
    && invalidItemIds.length === 0) return undefined;
  return {
    code: "PORTFOLIO_EVIDENCE_PROVENANCE_INVALID",
    message: "Portfolio market evidence must retain the exact Pack-bound provider and adapter identities.",
    resultPaths: ["/domainData/proposedActions"],
    requirementIds: ["portfolio-market-snapshot"],
    evidenceItemIds: invalidItemIds,
    details: {
      exactAdapterRef: PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26 as unknown as JsonValue,
      exactProviderRef: PORTFOLIO_MARKET_PROVIDER_REF_V26 as unknown as JsonValue,
    },
  };
}

function translateForV25(input: PackPublicationEvaluationInput): PackPublicationEvaluationInput {
  return {
    ...input,
    evidenceAdapterRefs: input.evidenceAdapterRefs?.map((ref) => (
      hasExactAdapterRefV26(ref)
        ? PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V25
        : ref
    )),
    evidenceItems: input.evidenceItems.map((item) => ({
      ...item,
      ...(hasExactAdapterRefV26(item.adapterRef)
        ? { adapterRef: PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V25 }
        : {}),
      ...(hasExactProviderRefV26(item.providerRef as unknown as JsonValue | undefined)
        ? { providerRef: PORTFOLIO_MARKET_PROVIDER_REF_V25 }
        : {}),
    })),
  };
}

function translateViolationForV26(violation: PublicationViolation): PublicationViolation {
  return {
    ...violation,
    ...(isObjectV26(violation.details) ? {
      details: {
        ...violation.details,
        exactAdapterRef: PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26 as unknown as JsonValue,
        exactProviderRef: PORTFOLIO_MARKET_PROVIDER_REF_V26 as unknown as JsonValue,
      },
    } : {}),
  };
}

function evaluatePortfolioPublicationV26(input: PackPublicationEvaluationInput) {
  const provenanceViolation = portfolioPublicationProvenanceViolationV26(input);
  if (provenanceViolation) return { outcome: "blocked" as const, violations: [provenanceViolation] };
  const decision = portfolioPublicationEvaluatorV25.evaluate(translateForV25(input));
  return { ...decision, violations: decision.violations.map(translateViolationForV26) };
}

export const portfolioPublicationEvaluatorV26: TrustedPublicationEvaluatorRegistration = defineImmutableBuiltIn({
  id: portfolioPublicationEvaluatorV25.id,
  version: "2.3.0",
  implementationDigest: PORTFOLIO_V26_EVALUATOR_IMPLEMENTATION_DIGEST,
  evaluate: evaluatePortfolioPublicationV26,
  dependencySources: {
    isObjectV26,
    hasExactAdapterRefV26,
    hasExactProviderRefV26,
    portfolioPublicationProvenanceViolationV26,
    translateForV25,
    translateViolationForV26,
    portfolioPublicationEvaluatorV25: portfolioPublicationEvaluatorV25.evaluate,
  },
}, "portfolio-tracker@2.6.0 evaluator");

export const portfolioTrackerPackV26: DomainPack = defineImmutableBuiltIn({
  ...portfolioTrackerPackV25,
  manifest: {
    ...portfolioTrackerPackV25.manifest,
    version: "2.6.0",
    implementationDigest: PORTFOLIO_V26_PACK_IMPLEMENTATION_DIGEST,
  },
  evidenceRequirements: portfolioTrackerPackV25.evidenceRequirements.map((requirement) => (
    requirement.id === "portfolio-market-snapshot"
      ? { ...requirement, adapterVersion: portfolioMarketEvidenceAdapterV26.version }
      : requirement
  )),
  evidenceAdapters: [portfolioMarketEvidenceAdapterV26],
  evidenceProviders: [portfolioMarketProviderV25],
  publicationEvaluator: portfolioPublicationEvaluatorV26,
  calendarProviders: portfolioCalendarProvidersV26,
  trustedBundleAuthority: portfolioTrackerV26Authority,
}, "portfolio-tracker@2.6.0");

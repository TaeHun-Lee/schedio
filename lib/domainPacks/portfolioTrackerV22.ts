import { portfolioTrackerPackV21 } from "./portfolioTrackerV21.ts";
import type { DomainPack } from "../domainRegistry.ts";
import type {
  EvidenceItem,
  JsonValue,
  PublicationViolation,
} from "@/types/domain";
import type {
  PackPublicationEvaluationInput,
  TrustedPublicationEvaluatorRegistration,
} from "../publicationEvaluator.ts";
import { defineImmutableBuiltIn } from "../immutableBuiltInDefinition.ts";

export const PORTFOLIO_PUBLICATION_EVALUATOR_ARTIFACT =
  "portfolio-publication-evaluator/v1|concrete-buy-sell-quantity-price|runtime-variables-market-evidence|pinned-quality-pass|claim-source-link";

function objectValue(value: JsonValue): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function evidenceIds(value: JsonValue | undefined) {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function isConcreteAction(value: JsonValue): value is Record<string, JsonValue> {
  if (!objectValue(value) || !(value.side === "buy" || value.side === "sell")) return false;
  const quantity = typeof value.quantity === "number" && Number.isFinite(value.quantity) && value.quantity > 0;
  const price = typeof value.price === "number" && Number.isFinite(value.price) && value.price > 0;
  return quantity || price;
}

function currentRequiredItems(input: PackPublicationEvaluationInput) {
  const requiredIds = new Set(portfolioTrackerPackV21.evidenceRequirements
    .filter((requirement) => requirement.required)
    .map((requirement) => requirement.id));
  return input.evidenceItems.filter((item): item is EvidenceItem & { adapterRef: NonNullable<EvidenceItem["adapterRef"]> } => (
    typeof item.requirementId === "string"
    && requiredIds.has(item.requirementId)
    && item.fetchStatus === "succeeded"
    && item.freshness === "fresh"
    && Boolean(item.adapterRef)
  ));
}

function evaluatePortfolioPublication(input: PackPublicationEvaluationInput) {
  const domainData = objectValue(input.result.domainData) ? input.result.domainData : undefined;
  const actions = Array.isArray(domainData?.proposedActions) ? domainData.proposedActions : [];
  const concrete = actions
    .map((action, index) => ({ action, index }))
    .filter((entry): entry is { action: Record<string, JsonValue>; index: number } => isConcreteAction(entry.action));
  if (!concrete.length) return { outcome: "pass" as const, violations: [] };

  const items = currentRequiredItems(input);
  const citedByClaims = new Set(input.result.claims.flatMap((claim) => claim.evidenceIds));
  const selectedBySources = new Set(input.result.sources.map((source) => source.evidenceId));
  const violations: PublicationViolation[] = [];
  for (const { action, index } of concrete) {
    const linked = new Set(evidenceIds(action.evidenceIds));
    const usable = input.evidenceQualityDecision.outcome === "pass"
      ? items.filter((item) => linked.has(item.id)
        && citedByClaims.has(item.id)
        && selectedBySources.has(item.id))
      : [];
    if (!usable.length) {
      violations.push({
        code: "PORTFOLIO_ACTION_MARKET_EVIDENCE_REQUIRED",
        message: "A concrete Portfolio action requires current pinned market evidence linked by the action, a claim, and a source.",
        resultPaths: [`/domainData/proposedActions/${index}`],
        requirementIds: portfolioTrackerPackV21.evidenceRequirements
          .filter((requirement) => requirement.required)
          .map((requirement) => requirement.id),
        evidenceItemIds: [...linked],
        details: {
          actionIndex: index,
          side: action.side,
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

export const portfolioPublicationEvaluator: TrustedPublicationEvaluatorRegistration = defineImmutableBuiltIn({
  id: "portfolio-publication-quality",
  version: "1.0.0",
  implementationDigest: "sha256:d5b91e95a23c4cc07cbd28b6ee649b9171a432cc5e8ea1f581d8fe5d4152391c",
  evaluate: evaluatePortfolioPublication,
}, "portfolio-tracker@2.2.0 evaluator");

/**
 * V2.2 adds a trusted publication evaluator. Historical 1.0/2.0/2.1 refs and
 * handlers remain registered unchanged for exact replay.
 */
export const portfolioTrackerPackV22: DomainPack = defineImmutableBuiltIn({
  ...portfolioTrackerPackV21,
  manifest: {
    ...portfolioTrackerPackV21.manifest,
    version: "2.2.0",
    implementationDigest: "sha256:1f83e8473ddd4c04bc163173ab8dea805073c7711b025bf209b63a51ff0e9532",
    capabilities: [...portfolioTrackerPackV21.manifest.capabilities, "evaluator"],
  },
  publicationEvaluator: portfolioPublicationEvaluator,
}, "portfolio-tracker@2.2.0");

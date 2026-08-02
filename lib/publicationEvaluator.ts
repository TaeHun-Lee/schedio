import { evaluateResult } from "./resultEvaluator.ts";
import {
  DEFAULT_DECLARATIVE_PUBLICATION_POLICY,
  evaluateDeclarativePublicationPolicy,
} from "./declarativePublicationPolicy.ts";
import {
  PublicationEvaluatorBindingError,
  resolveDomainPackPublicationEvaluator,
} from "./domainRegistry.ts";
import type { StructuredResult } from "@/types/automation";
import type {
  DomainPackDescriptor,
  DomainPackRef,
  DeclarativePublicationPolicy,
  ExactPublicationPolicyRef,
  EvidenceItem,
  EvidenceAdapterRef,
  EvidenceQualityDecision,
  JsonValue,
  PackPublicationEvaluatorRef,
  PublicationDecision,
  PublicationEvaluatorImplementationRef,
  PublicationOutcome,
  PublicationViolation,
} from "@/types/domain";
import type { ReportValidationSummary } from "@/types/platform";

export const GENERIC_PUBLICATION_EVALUATOR_ARTIFACT =
  "schedio-generic-publication-evaluator/v1|schema-valid|required-claim-citations|pinned-evidence-quality";

export const GENERIC_PUBLICATION_EVALUATOR_REF: PublicationEvaluatorImplementationRef = Object.freeze({
  id: "generic-publication-quality",
  version: "1.0.0",
  implementationDigest: "sha256:1429f60cf780d431714061bc8720cb4a5c702d513b7eafd8f1ffd021e0f36b00",
});

export interface PackPublicationEvaluationInput {
  result: StructuredResult;
  evidenceItems: EvidenceItem[];
  evidenceQualityDecision: EvidenceQualityDecision;
  genericSummary: ReportValidationSummary;
  /** Immutable prior artifact domain data captured with the run input, when available. */
  previousDomainData?: JsonValue;
  /** Exact refs already pinned into the RunIntent/Checkpoint. */
  evidenceAdapterRefs?: EvidenceAdapterRef[];
  /** Verified immutable prior artifact selected by the pinned compiler input. */
  previousArtifact?: {
    id: string;
    packRef?: DomainPackRef;
    domainData: JsonValue;
    evidenceItems: EvidenceItem[];
    publicationOutcome?: PublicationOutcome;
  };
}

export interface PackPublicationEvaluation {
  outcome: PublicationOutcome;
  violations: PublicationViolation[];
}

export interface TrustedPublicationEvaluatorRegistration extends PublicationEvaluatorImplementationRef {
  evaluate: (input: PackPublicationEvaluationInput) => PackPublicationEvaluation;
  dependencySources?: Readonly<Record<string, (...args: never[]) => unknown>>;
}

export const PublicationEvaluatorError = PublicationEvaluatorBindingError;

function exactPackKey(packRef: DomainPackRef) {
  return `${packRef.id}\u0000${packRef.version}\u0000${packRef.contractVersion}\u0000${packRef.implementationDigest}`;
}

function sameEvaluatorRef(left: PackPublicationEvaluatorRef, right: PackPublicationEvaluatorRef) {
  return left.id === right.id
    && left.version === right.version
    && left.implementationDigest === right.implementationDigest
    && exactPackKey(left.packRef) === exactPackKey(right.packRef);
}

function exactPackRef(pack: DomainPackDescriptor): DomainPackRef {
  return {
    id: pack.manifest.id,
    version: pack.manifest.version,
    contractVersion: pack.manifest.contractVersion,
    implementationDigest: pack.manifest.implementationDigest,
  };
}

function configuredEvaluator(pack: DomainPackDescriptor) {
  const declaresCapability = pack.manifest.capabilities.includes("evaluator");
  if (!pack.publicationEvaluatorRef) {
    if (declaresCapability) {
      throw new PublicationEvaluatorError(
        "PUBLICATION_EVALUATOR_REF_MISSING",
        `Domain Pack ${pack.id}@${pack.manifest.version} declares an evaluator without an exact reference.`,
      );
    }
    return undefined;
  }
  if (!declaresCapability) {
    throw new PublicationEvaluatorError(
      "PUBLICATION_EVALUATOR_REF_MISMATCH",
      `Domain Pack ${pack.id}@${pack.manifest.version} has an evaluator reference without the capability.`,
    );
  }
  return resolveDomainPackPublicationEvaluator(pack, pack.publicationEvaluatorRef);
}

export function publicationPipelineIdentity(pack: DomainPackDescriptor, policyRef?: ExactPublicationPolicyRef) {
  const evaluator = configuredEvaluator(pack);
  return `${policyRef ? "schedio-publication-pipeline-v2" : "schedio-publication-pipeline-v1"}:${JSON.stringify({
    genericEvaluatorRef: GENERIC_PUBLICATION_EVALUATOR_REF,
    ...(policyRef ? { declarativePolicyRef: policyRef } : {}),
    packRef: exactPackRef(pack),
    packEvaluatorRef: evaluator?.ref ?? null,
  })}`;
}

export function assertPinnedPublicationPipeline(
  pack: DomainPackDescriptor,
  pinnedIdentity: string,
  options: { allowLegacyGeneric?: boolean; policyRef?: ExactPublicationPolicyRef } = {},
) {
  if (
    options.allowLegacyGeneric
    && pinnedIdentity === "schedio-result-validator-v2"
    && !pack.publicationEvaluatorRef
    && !pack.manifest.capabilities.includes("evaluator")
  ) return;
  if (pinnedIdentity !== publicationPipelineIdentity(pack, options.policyRef)) {
    throw new PublicationEvaluatorError(
      "PUBLICATION_PIPELINE_IDENTITY_MISMATCH",
      "The pinned publication pipeline does not match the exact trusted Domain Pack evaluator.",
    );
  }
}

const outcomeRank: Record<PublicationOutcome, number> = {
  pass: 0,
  data_insufficient: 1,
  blocked: 2,
};

function stricterOutcome(left: PublicationOutcome, right: PublicationOutcome): PublicationOutcome {
  return outcomeRank[left] >= outcomeRank[right] ? left : right;
}

function stableStrings(values: string[]) {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right, "en"));
}

function snapshotDetails(value: Record<string, JsonValue> | undefined) {
  if (!value) return undefined;
  return JSON.parse(JSON.stringify(value)) as Record<string, JsonValue>;
}

function normalizeViolation(value: PublicationViolation): PublicationViolation {
  if (!value || typeof value.code !== "string" || !value.code.trim() || typeof value.message !== "string") {
    throw new PublicationEvaluatorError(
      "PUBLICATION_EVALUATOR_OUTPUT_INVALID",
      "Publication evaluator returned an invalid violation.",
    );
  }
  return {
    code: value.code.trim(),
    message: value.message,
    resultPaths: stableStrings(value.resultPaths ?? []),
    requirementIds: stableStrings(value.requirementIds ?? []),
    evidenceItemIds: stableStrings(value.evidenceItemIds ?? []),
    ...(value.details === undefined ? {} : { details: snapshotDetails(value.details) }),
  };
}

function sortViolations(values: PublicationViolation[]) {
  return values.map(normalizeViolation).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right), "en"));
}

export function evaluatePublication(input: {
  pack: DomainPackDescriptor;
  result: StructuredResult;
  evidenceItems: EvidenceItem[];
  schemaValid: boolean;
  evidenceQualityDecision: EvidenceQualityDecision;
  declarativePolicy?: DeclarativePublicationPolicy;
  declarativePolicyRef?: ExactPublicationPolicyRef;
  previousDomainData?: JsonValue;
  evidenceAdapterRefs?: EvidenceAdapterRef[];
  previousArtifact?: PackPublicationEvaluationInput["previousArtifact"];
}): ReportValidationSummary {
  const genericSummary = evaluateResult(input);
  const violations: PublicationViolation[] = [];
  let outcome: PublicationOutcome = "pass";
  if (!input.schemaValid) {
    outcome = "blocked";
    violations.push({
      code: "RESULT_SCHEMA_INVALID",
      message: "The result does not satisfy the pinned result schema.",
      resultPaths: ["/domainData"],
      requirementIds: [],
      evidenceItemIds: [],
    });
  }
  if (genericSummary.missingEvidenceIds.length) {
    outcome = "blocked";
    violations.push({
      code: "RESULT_CITATION_EVIDENCE_MISSING",
      message: "A result citation references evidence that is not available in the pinned snapshot.",
      resultPaths: ["/claims"],
      requirementIds: [],
      evidenceItemIds: genericSummary.missingEvidenceIds,
    });
  }
  if (genericSummary.claimCount !== genericSummary.citedClaimCount) {
    outcome = "blocked";
    violations.push({
      code: "RESULT_CITATION_COVERAGE_INSUFFICIENT",
      message: "Every published claim must link to available pinned evidence.",
      resultPaths: ["/claims"],
      requirementIds: [],
      evidenceItemIds: input.result.claims.flatMap((claim) => claim.evidenceIds),
      details: {
        claimCount: genericSummary.claimCount,
        citedClaimCount: genericSummary.citedClaimCount,
      },
    });
  }
  if (input.evidenceQualityDecision.outcome === "fail") outcome = "blocked";
  if (input.evidenceQualityDecision.outcome === "data_insufficient") {
    outcome = stricterOutcome(outcome, "data_insufficient");
  }
  if (input.evidenceQualityDecision.outcome !== "pass") {
    violations.push({
      code: "PINNED_EVIDENCE_QUALITY_BLOCKED",
      message: "The pinned evidence quality decision does not permit normal publication.",
      resultPaths: [],
      requirementIds: input.evidenceQualityDecision.requirementIds,
      evidenceItemIds: input.evidenceQualityDecision.evidenceItemIds,
      details: { evidenceQualityOutcome: input.evidenceQualityDecision.outcome },
    });
  }

  const declarativeEvaluation = evaluateDeclarativePublicationPolicy({
    policy: input.declarativePolicy ?? DEFAULT_DECLARATIVE_PUBLICATION_POLICY,
    policyRef: input.declarativePolicyRef ?? {
      domainDefinitionVersionId: "legacy-generic",
      domainDefinitionVersion: 0,
      contractVersion: "1.0",
      policyVersion: DEFAULT_DECLARATIVE_PUBLICATION_POLICY.policyVersion,
      policyDigest: `sha256:${"0".repeat(64)}`,
      evaluatorVersion: "schedio-declarative-publication-evaluator-v1",
    },
    result: input.result,
    evidenceItems: input.evidenceItems,
    genericSummary,
  });
  outcome = stricterOutcome(outcome, declarativeEvaluation.outcome);
  violations.push(...declarativeEvaluation.violations);

  const evaluator = configuredEvaluator(input.pack);
  let packEvaluation: PackPublicationEvaluation | undefined;
  if (evaluator) {
    packEvaluation = evaluator.evaluate({
      result: input.result,
      evidenceItems: input.evidenceItems,
      evidenceQualityDecision: input.evidenceQualityDecision,
      genericSummary,
      previousDomainData: input.previousDomainData,
      evidenceAdapterRefs: input.evidenceAdapterRefs,
      previousArtifact: input.previousArtifact,
    });
    if (!packEvaluation || !(packEvaluation.outcome in outcomeRank) || !Array.isArray(packEvaluation.violations)) {
      throw new PublicationEvaluatorError(
        "PUBLICATION_EVALUATOR_OUTPUT_INVALID",
        "Publication evaluator returned an invalid decision.",
      );
    }
    outcome = stricterOutcome(outcome, packEvaluation.outcome);
    violations.push(...packEvaluation.violations);
  }

  const decision: PublicationDecision = {
    outcome,
    pipelineIdentity: publicationPipelineIdentity(input.pack, input.declarativePolicyRef),
    genericEvaluatorRef: GENERIC_PUBLICATION_EVALUATOR_REF,
    ...(input.declarativePolicyRef ? { declarativePolicyRef: input.declarativePolicyRef } : {}),
    ...(evaluator ? { packEvaluatorRef: evaluator.ref } : {}),
    violations: sortViolations(violations),
  };
  return {
    ...genericSummary,
    validatorVersion: decision.pipelineIdentity,
    publicationDecision: decision,
  };
}

export function assertStoredPublicationDecision(input: {
  pack: DomainPackDescriptor;
  pinnedIdentity: string;
  summary: ReportValidationSummary | undefined;
  expectedSummary?: ReportValidationSummary;
  declarativePolicyRef?: ExactPublicationPolicyRef;
}) {
  assertPinnedPublicationPipeline(input.pack, input.pinnedIdentity, {
    allowLegacyGeneric: true,
    policyRef: input.declarativePolicyRef,
  });
  if (input.pinnedIdentity === "schedio-result-validator-v2" && !input.pack.publicationEvaluatorRef) return;
  const decision = input.summary?.publicationDecision;
  if (!decision
    || decision.pipelineIdentity !== input.pinnedIdentity
    || decision.genericEvaluatorRef.id !== GENERIC_PUBLICATION_EVALUATOR_REF.id
    || decision.genericEvaluatorRef.version !== GENERIC_PUBLICATION_EVALUATOR_REF.version
    || decision.genericEvaluatorRef.implementationDigest !== GENERIC_PUBLICATION_EVALUATOR_REF.implementationDigest
    || JSON.stringify(decision.declarativePolicyRef) !== JSON.stringify(input.declarativePolicyRef)) {
    throw new PublicationEvaluatorError(
      "PUBLICATION_DECISION_PROVENANCE_MISMATCH",
      "Stored publication decision does not match the immutable checkpoint pipeline.",
    );
  }
  const evaluator = configuredEvaluator(input.pack);
  if ((evaluator && (!decision.packEvaluatorRef || !sameEvaluatorRef(evaluator.ref, decision.packEvaluatorRef)))
    || (!evaluator && decision.packEvaluatorRef)) {
    throw new PublicationEvaluatorError(
      "PUBLICATION_DECISION_PROVENANCE_MISMATCH",
      "Stored publication decision does not match the exact trusted Pack evaluator.",
    );
  }
  if (input.expectedSummary
    && JSON.stringify(decision) !== JSON.stringify(input.expectedSummary.publicationDecision)) {
    throw new PublicationEvaluatorError(
      "PUBLICATION_DECISION_INTEGRITY_FAILED",
      "Stored publication outcome or violations do not match the deterministic pinned evaluation.",
    );
  }
}

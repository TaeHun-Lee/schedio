import type {
  RunEvidenceRequirementState,
  RunEvidenceRequirementView,
} from "@/types/automation";
import type {
  DomainPackRef,
  EvidenceAdapterRef,
  EvidenceItem,
  EvidenceQualityDecision,
  EvidenceQualityViolation,
  EvidenceRequirement,
} from "@/types/domain";

export class RunEvidenceIntegrityError extends Error {
  readonly code = "RUN_EVIDENCE_LINEAGE_INTEGRITY_FAILED";

  constructor(message: string) {
    super(message);
    this.name = "RunEvidenceIntegrityError";
  }
}

function sameJson(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function assertPinnedRunEvidenceLineage(input: {
  run: {
    id: string;
    automationId: string;
    checkpointId: string | null;
    evidenceSnapshotId: string | null;
    domainDefinitionVersion: number;
    packRef: DomainPackRef;
    qualityPolicyRef: unknown;
    qualityDecision: unknown;
  };
  checkpoint: {
    id: string;
    runId: string;
    automationId: string;
    evidenceSnapshotId: string;
    domainDefinitionVersion: number;
    packRef: DomainPackRef;
    requirements: EvidenceRequirement[];
    qualityPolicyRef: unknown;
    qualityDecision: unknown;
  };
  evidence: {
    id: string;
    runId: string;
    automationId: string;
    domainDefinitionVersion: number;
    packRef: DomainPackRef | null;
    qualityDecision: unknown;
  };
  domain: {
    version: number;
    packRef: DomainPackRef;
    requirements: EvidenceRequirement[];
  };
}) {
  const { run, checkpoint, evidence, domain } = input;
  if (
    run.checkpointId !== checkpoint.id
    || run.evidenceSnapshotId !== evidence.id
    || checkpoint.runId !== run.id
    || checkpoint.automationId !== run.automationId
    || checkpoint.evidenceSnapshotId !== evidence.id
    || evidence.runId !== run.id
    || evidence.automationId !== run.automationId
    || evidence.domainDefinitionVersion !== run.domainDefinitionVersion
    || checkpoint.domainDefinitionVersion !== run.domainDefinitionVersion
    || domain.version !== run.domainDefinitionVersion
    || !sameJson(checkpoint.packRef, run.packRef)
    || !sameJson(evidence.packRef, run.packRef)
    || !sameJson(domain.packRef, run.packRef)
    || !sameJson(checkpoint.requirements, domain.requirements)
    || !sameJson(checkpoint.qualityPolicyRef, run.qualityPolicyRef)
    || !sameJson(checkpoint.qualityDecision, run.qualityDecision)
    || !sameJson(evidence.qualityDecision, run.qualityDecision)
  ) {
    throw new RunEvidenceIntegrityError(
      "Run, Checkpoint, EvidenceSnapshot, and DomainDefinition evidence lineage do not match.",
    );
  }
}

export function assertPinnedRunIntentEvidenceLineage(input: {
  run: { id: string; automationId: string; runIntentId: string | null };
  checkpoint: {
    runIntentId: string | null;
    packRef: DomainPackRef;
    requirements: EvidenceRequirement[];
    adapterRefs: EvidenceAdapterRef[];
    qualityPolicyRef: unknown;
    qualityDecision: unknown;
  };
  evidence: {
    items: EvidenceItem[];
    coverage: unknown;
  };
  intent?: {
    id: string;
    runId: string | null;
    automationId: string;
    status: string;
    domainDefinitionVersionId: string | null;
    domainDefinitionVersion: number | null;
    packRef: DomainPackRef | null;
    requirements: EvidenceRequirement[];
    adapterRefs: EvidenceAdapterRef[];
    items: EvidenceItem[];
    coverage: unknown;
    qualityPolicyRef: unknown;
    qualityDecision: unknown;
  };
  domain: { id: string; version: number };
}) {
  const { run, checkpoint, evidence, intent, domain } = input;
  if (run.runIntentId === null) {
    if (checkpoint.runIntentId !== null || intent !== undefined) {
      throw new RunEvidenceIntegrityError("A run without RunIntent has inconsistent intent lineage.");
    }
    return;
  }
  if (
    !intent
    || checkpoint.runIntentId !== intent.id
    || intent.id !== run.runIntentId
    || intent.runId !== run.id
    || intent.automationId !== run.automationId
    || intent.status !== "materialized"
    || intent.domainDefinitionVersionId !== domain.id
    || intent.domainDefinitionVersion !== domain.version
    || !sameJson(intent.packRef, checkpoint.packRef)
    || !sameJson(intent.requirements, checkpoint.requirements)
    || !sameJson(intent.adapterRefs, checkpoint.adapterRefs)
    || !sameJson(intent.items, evidence.items)
    || !sameJson(intent.coverage, evidence.coverage)
    || !sameJson(intent.qualityPolicyRef, checkpoint.qualityPolicyRef)
    || !sameJson(intent.qualityDecision, checkpoint.qualityDecision)
  ) {
    throw new RunEvidenceIntegrityError(
      "RunIntent evidence lineage does not match the materialized run.",
    );
  }
}

function stateForViolation(
  violation: EvidenceQualityViolation,
): RunEvidenceRequirementState {
  switch (violation.code) {
    case "REQUIRED_EVIDENCE_MISSING": return "missing";
    case "REQUIRED_EVIDENCE_FAILED": return "failed";
    case "REQUIRED_EVIDENCE_STALE": return "stale";
    case "REQUIRED_EVIDENCE_FRESHNESS_UNKNOWN": return "unknown";
    case "EVIDENCE_ADAPTER_REF_MISMATCH": return "adapter_mismatch";
  }
}

function requirementOutcome(violations: EvidenceQualityViolation[]) {
  if (!violations.length) return "satisfied" as const;
  if (violations.some((violation) => violation.action === "fail")) return "failed" as const;
  if (violations.some((violation) => violation.action === "data_insufficient")) {
    return "data_insufficient" as const;
  }
  return "allowed" as const;
}

function expectedAdapterRef(
  requirement: EvidenceRequirement,
  adapterRefs: EvidenceAdapterRef[],
) {
  const refs = adapterRefs.filter((ref) => (
    ref.adapterId === requirement.adapterId
    && (requirement.adapterVersion === undefined || ref.version === requirement.adapterVersion)
  ));
  if (refs.length !== 1) {
    throw new RunEvidenceIntegrityError(
      `Requirement ${requirement.id} does not resolve to one exact adapter reference.`,
    );
  }
  return refs[0];
}

export function projectRunEvidenceRequirements(input: {
  requirements: EvidenceRequirement[];
  adapterRefs: EvidenceAdapterRef[];
  evidenceItems: EvidenceItem[];
  qualityDecision: EvidenceQualityDecision;
}): RunEvidenceRequirementView[] {
  const requirementIds = new Set<string>();
  for (const requirement of input.requirements) {
    if (requirementIds.has(requirement.id)) {
      throw new RunEvidenceIntegrityError(`Duplicate requirement ID ${requirement.id}.`);
    }
    requirementIds.add(requirement.id);
  }
  const itemIds = new Set<string>();
  for (const item of input.evidenceItems) {
    if (itemIds.has(item.id)) {
      throw new RunEvidenceIntegrityError(`Duplicate evidence item ID ${item.id}.`);
    }
    itemIds.add(item.id);
    if (!item.requirementId || !requirementIds.has(item.requirementId)) {
      throw new RunEvidenceIntegrityError(
        `Evidence item ${item.id} is not linked to a pinned requirement.`,
      );
    }
  }
  if (
    !sameJson(
      [...input.qualityDecision.requirementIds].sort(),
      [...requirementIds].sort(),
    )
    || !sameJson(
      [...input.qualityDecision.evidenceItemIds].sort(),
      [...itemIds].sort(),
    )
  ) {
    throw new RunEvidenceIntegrityError(
      "The evidence quality decision does not enumerate the pinned requirements and items.",
    );
  }

  return input.requirements.map((requirement) => {
    const violations = input.qualityDecision.violations
      .filter((violation) => violation.requirementId === requirement.id);
    const states = [...new Set(violations.map(stateForViolation))];
    const evidenceItemIds = input.evidenceItems
      .filter((item) => item.requirementId === requirement.id)
      .map((item) => item.id);
    return {
      id: requirement.id,
      title: requirement.title,
      required: requirement.required,
      expectedTrustTier: requirement.trustTier,
      maxAgeMinutes: requirement.maxAgeMinutes ?? null,
      expectedAdapterRef: expectedAdapterRef(requirement, input.adapterRefs),
      states,
      outcome: requirementOutcome(violations),
      evidenceItemIds,
      violations: structuredClone(violations),
    };
  });
}

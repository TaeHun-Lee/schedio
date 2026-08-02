import type {
  ArtifactEvidenceItem,
  ModelStructuredResult,
  SourceItem,
  StructuredResult,
} from "@/types/automation";
import type { EvidenceItem } from "@/types/domain";
import type { ReportValidationSummary } from "@/types/platform";

const MODEL_SOURCE_KEYS = new Set([
  "id", "evidenceId", "title",
  // Defensive compatibility only: the strict current model schema does not
  // expose these fields, but a direct caller cannot smuggle mismatched values.
  "url", "publisher", "publishedAt", "capturedAt", "freshness",
  "fetchStatus", "trustTier", "sourceType", "sourceRef", "requirementId",
  "contentHash",
]);

export class ResultIntegrityError extends Error {
  readonly code: string;

  constructor(
    code: string,
    message: string,
  ) {
    super(message);
    this.name = "ResultIntegrityError";
    this.code = code;
  }
}

function nullable(value: string | null | undefined) {
  return value ?? null;
}

function projectedSource(
  modelSource: ModelStructuredResult["sources"][number],
  evidence: EvidenceItem,
): SourceItem {
  return {
    id: modelSource.id,
    evidenceId: modelSource.evidenceId,
    title: modelSource.title,
    publisher: nullable(evidence.publisher),
    publishedAt: nullable(evidence.publishedAt),
    url: nullable(evidence.sourceUrl),
    capturedAt: evidence.capturedAt,
    freshness: evidence.freshness ?? "unknown",
    fetchStatus: "succeeded",
    trustTier: evidence.trustTier ?? "unverified",
    sourceType: evidence.sourceType,
    sourceRef: nullable(evidence.sourceRef),
    requirementId: nullable(evidence.requirementId),
    contentHash: nullable(evidence.contentHash),
  };
}

function assertModelProvenanceMatches(
  modelSource: ModelStructuredResult["sources"][number],
  projected: SourceItem,
) {
  const record = modelSource as unknown as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!MODEL_SOURCE_KEYS.has(key)) {
      throw new ResultIntegrityError(
        "RESULT_SOURCE_SHAPE_INVALID",
        `Source ${modelSource.id} contains an unsupported field: ${key}`,
      );
    }
  }
  for (const key of [
    "url", "publisher", "publishedAt", "capturedAt", "freshness",
    "fetchStatus", "trustTier", "sourceType", "sourceRef", "requirementId",
    "contentHash",
  ] as const) {
    if (Object.hasOwn(record, key) && record[key] !== projected[key]) {
      throw new ResultIntegrityError(
        "RESULT_SOURCE_PROVENANCE_MISMATCH",
        `Source ${modelSource.id} supplied mismatched ${key}.`,
      );
    }
  }
}

/**
 * Replaces every model source with metadata from the exact pinned evidence
 * item. The input object is never mutated and failed/missing evidence cannot
 * be cited by a normal successful artifact.
 */
export function projectStructuredResultSources(input: {
  result: ModelStructuredResult;
  evidenceItems: EvidenceItem[];
}): StructuredResult {
  const evidenceById = new Map<string, EvidenceItem>();
  for (const item of input.evidenceItems) {
    if (evidenceById.has(item.id)) {
      throw new ResultIntegrityError(
        "EVIDENCE_ITEM_ID_DUPLICATE",
        `Pinned EvidenceSnapshot contains duplicate evidence ID ${item.id}.`,
      );
    }
    evidenceById.set(item.id, item);
  }

  const sourceIds = new Set<string>();
  const sourceEvidenceIds = new Set<string>();
  const sources = input.result.sources.map((source) => {
    if (sourceIds.has(source.id)) {
      throw new ResultIntegrityError(
        "RESULT_SOURCE_ID_DUPLICATE",
        `Result contains duplicate source ID ${source.id}.`,
      );
    }
    if (sourceEvidenceIds.has(source.evidenceId)) {
      throw new ResultIntegrityError(
        "RESULT_SOURCE_EVIDENCE_ID_DUPLICATE",
        `Result selects evidence ID ${source.evidenceId} more than once.`,
      );
    }
    sourceIds.add(source.id);
    sourceEvidenceIds.add(source.evidenceId);
    const evidence = evidenceById.get(source.evidenceId);
    if (!evidence) {
      throw new ResultIntegrityError(
        "RESULT_SOURCE_EVIDENCE_UNKNOWN",
        `Result source references unknown evidence ID ${source.evidenceId}.`,
      );
    }
    if (evidence.fetchStatus !== "succeeded") {
      throw new ResultIntegrityError(
        "RESULT_SOURCE_EVIDENCE_UNAVAILABLE",
        `Result source references unavailable evidence ID ${source.evidenceId}.`,
      );
    }
    const projected = projectedSource(source, evidence);
    assertModelProvenanceMatches(source, projected);
    return projected;
  });

  const claimIds = new Set<string>();
  for (const claim of input.result.claims) {
    if (claimIds.has(claim.id)) {
      throw new ResultIntegrityError(
        "RESULT_CLAIM_ID_DUPLICATE",
        `Result contains duplicate claim ID ${claim.id}.`,
      );
    }
    claimIds.add(claim.id);
    for (const evidenceId of claim.evidenceIds) {
      const evidence = evidenceById.get(evidenceId);
      if (!evidence || evidence.fetchStatus !== "succeeded") {
        throw new ResultIntegrityError(
          "RESULT_CLAIM_EVIDENCE_UNAVAILABLE",
          `Claim ${claim.id} references unavailable evidence ID ${evidenceId}.`,
        );
      }
      if (!sourceEvidenceIds.has(evidenceId)) {
        throw new ResultIntegrityError(
          "RESULT_CLAIM_SOURCE_MISSING",
          `Claim ${claim.id} has no source selection for evidence ID ${evidenceId}.`,
        );
      }
    }
  }

  return {
    ...input.result,
    sources,
  };
}

export function evidenceItemsForArtifact(items: EvidenceItem[]): ArtifactEvidenceItem[] {
  return items.map((item) => ({
    evidenceId: item.id,
    sourceType: item.sourceType,
    title: item.title,
    source: item.sourceUrl ?? item.sourceRef ?? null,
    publisher: item.publisher ?? null,
    publishedAt: item.publishedAt ?? null,
    capturedAt: item.capturedAt ?? null,
    freshness: item.freshness ?? "unknown",
    fetchStatus: item.fetchStatus ?? "unknown",
    trustTier: item.trustTier ?? "unverified",
    requirementId: item.requirementId ?? null,
    errorCode: item.errorCode ?? null,
  }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isCoverage(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

function validCountPair(
  value: Record<string, unknown>,
): value is Record<string, unknown> & { claimCount: number; citedClaimCount: number } {
  return isCount(value.claimCount)
    && isCount(value.citedClaimCount)
    && value.citedClaimCount <= value.claimCount;
}

function normalizedSummaryBase(
  value: Record<string, unknown>,
  legacy: boolean,
) {
  if (!legacy && (
    typeof value.validatorVersion !== "string"
    || !value.validatorVersion.trim()
    || typeof value.schemaValid !== "boolean"
    || !isStringArray(value.missingEvidenceIds)
    || !isStringArray(value.staleEvidenceIds)
    || !isStringArray(value.warnings)
    || (value.publicationDecision !== undefined && !isRecord(value.publicationDecision))
  )) return undefined;
  return {
    validatorVersion: typeof value.validatorVersion === "string" && value.validatorVersion.trim()
      ? value.validatorVersion
      : "legacy-unverified",
    schemaValid: typeof value.schemaValid === "boolean" ? value.schemaValid : false,
    missingEvidenceIds: isStringArray(value.missingEvidenceIds) ? [...value.missingEvidenceIds] : [],
    staleEvidenceIds: isStringArray(value.staleEvidenceIds) ? [...value.staleEvidenceIds] : [],
    warnings: isStringArray(value.warnings) ? [...value.warnings] : [],
    ...(isRecord(value.publicationDecision)
      ? { publicationDecision: value.publicationDecision as unknown as ReportValidationSummary["publicationDecision"] }
      : {}),
  };
}

/** Historical summaries remain bounded and visibly legacy without becoming current. */
export function adaptValidationSummary(
  summary: ReportValidationSummary | Record<string, unknown> | null | undefined,
): ReportValidationSummary | undefined {
  if (!isRecord(summary)) return undefined;
  const value = summary;
  if (value.citationState === "measured") {
    const base = normalizedSummaryBase(value, false);
    if (!base
      || !isCoverage(value.citationCoverage)
      || !validCountPair(value)
      || value.claimCount === 0
      || Math.abs(value.citationCoverage - value.citedClaimCount / value.claimCount) > 1e-12) {
      return undefined;
    }
    return {
      ...base,
      citationState: "measured",
      citationCoverage: value.citationCoverage,
      claimCount: value.claimCount,
      citedClaimCount: value.citedClaimCount,
    };
  }
  if (value.citationState === "not_applicable") {
    const base = normalizedSummaryBase(value, false);
    if (!base
      || value.citationCoverage !== null
      || value.claimCount !== 0
      || value.citedClaimCount !== 0) {
      return undefined;
    }
    return {
      ...base,
      citationState: "not_applicable",
      citationCoverage: null,
      claimCount: 0,
      citedClaimCount: 0,
    };
  }
  if (value.citationState !== undefined && value.citationState !== "legacy_numeric") {
    return undefined;
  }
  if (!isCoverage(value.citationCoverage)) return undefined;
  const hasClaimCount = value.claimCount !== undefined && value.claimCount !== null;
  const hasCitedClaimCount = value.citedClaimCount !== undefined && value.citedClaimCount !== null;
  if ((hasClaimCount || hasCitedClaimCount) && !validCountPair(value)) return undefined;
  const base = normalizedSummaryBase(value, true);
  if (!base) return undefined;
  return {
    ...base,
    citationState: "legacy_numeric",
    citationCoverage: value.citationCoverage,
    claimCount: hasClaimCount ? value.claimCount as number : 0,
    citedClaimCount: hasCitedClaimCount ? value.citedClaimCount as number : 0,
  };
}

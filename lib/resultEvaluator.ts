import type { StructuredResult } from "@/types/automation";
import type { EvidenceItem } from "@/types/domain";
import type { ReportValidationSummary } from "@/types/platform";

export const EVALUATOR_VERSION = "schedio-citation-evaluator-v1";

export function evaluateResult(input: {
  result: StructuredResult;
  evidenceItems: EvidenceItem[];
  schemaValid: boolean;
}): ReportValidationSummary {
  const available = new Set(input.evidenceItems
    .filter((item) => item.fetchStatus !== "failed")
    .map((item) => item.id));
  const referenced = new Set(input.result.claims.flatMap((claim) => claim.evidenceIds));
  const selectedOrReferenced = new Set([
    ...referenced,
    ...(input.result.sources ?? []).map((source) => source.evidenceId),
  ]);
  const missingEvidenceIds = [...referenced].filter((id) => !available.has(id));
  const staleEvidenceIds = input.evidenceItems
    .filter((item) => item.freshness === "stale" && selectedOrReferenced.has(item.id))
    .map((item) => item.id);
  const claimCount = input.result.claims.length;
  const citedClaimCount = input.result.claims.filter((claim) => (
    claim.evidenceIds.length > 0
    && claim.evidenceIds.every((id) => available.has(id))
  )).length;
  const citationCoverage = claimCount ? citedClaimCount / claimCount : null;
  const warnings: string[] = [];
  if (missingEvidenceIds.length) warnings.push("일부 claim이 존재하지 않는 evidence ID를 참조합니다.");
  if (staleEvidenceIds.length) warnings.push("오래된 근거가 결과에 포함되었습니다.");
  if (input.result.claims.some((claim) => claim.inference && claim.evidenceIds.length === 0)) {
    warnings.push("근거가 연결되지 않은 추론 claim이 있습니다.");
  }
  return {
    validatorVersion: EVALUATOR_VERSION,
    schemaValid: input.schemaValid,
    citationState: claimCount ? "measured" : "not_applicable",
    citationCoverage,
    claimCount,
    citedClaimCount,
    missingEvidenceIds,
    staleEvidenceIds,
    warnings,
  };
}

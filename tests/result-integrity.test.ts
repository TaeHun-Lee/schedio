import assert from "node:assert/strict";
import test from "node:test";
import {
  adaptValidationSummary,
  evidenceItemsForArtifact,
  projectStructuredResultSources,
  ResultIntegrityError,
} from "../lib/resultIntegrity.ts";
import {
  assertPinnedRunEvidenceLineage,
  assertPinnedRunIntentEvidenceLineage,
  projectRunEvidenceRequirements,
  RunEvidenceIntegrityError,
} from "../lib/runEvidence.ts";
import { adaptStoredStructuredResult } from "../lib/resultSchema.ts";
import { evaluateResult } from "../lib/resultEvaluator.ts";
import type { EvidenceItem } from "../types/domain.ts";
import { structuredResultFixture } from "./fixtures.ts";

const evidence: EvidenceItem = {
  id: "evidence-1",
  requirementId: "required-context",
  sourceType: "public_http",
  title: "Pinned evidence title",
  value: { stable: true },
  sourceRef: "https://example.com/pinned",
  sourceUrl: "https://example.com/pinned",
  publisher: "Pinned publisher",
  publishedAt: "2026-07-01T00:00:00.000Z",
  capturedAt: "2026-07-29T00:00:00.000Z",
  contentHash: "a".repeat(64),
  trustTier: "primary",
  freshness: "fresh",
  fetchStatus: "succeeded",
};

test("server projects every current source from the pinned evidence item", () => {
  const result = projectStructuredResultSources({
    result: structuredClone(structuredResultFixture),
    evidenceItems: [evidence],
  });
  assert.deepEqual(result.sources[0], {
    id: "source-1",
    evidenceId: "evidence-1",
    title: "Agent deployment guide",
    publisher: "Pinned publisher",
    publishedAt: "2026-07-01T00:00:00.000Z",
    url: "https://example.com/pinned",
    capturedAt: "2026-07-29T00:00:00.000Z",
    freshness: "fresh",
    fetchStatus: "succeeded",
    trustTier: "primary",
    sourceType: "public_http",
    sourceRef: "https://example.com/pinned",
    requirementId: "required-context",
    contentHash: "a".repeat(64),
  });
  const stored = adaptStoredStructuredResult(result);
  assert.equal(stored.compatibility.mode, "current_verified");
  assert.equal(stored.result.sources[0]?.verification, "verified");
});

test("source projection rejects unknown, duplicate, mismatched, and unavailable evidence", () => {
  const cases = [
    {
      code: "RESULT_SOURCE_EVIDENCE_UNKNOWN",
      result: { ...structuredResultFixture, sources: [{ ...structuredResultFixture.sources[0], evidenceId: "unknown" }] },
      items: [evidence],
    },
    {
      code: "EVIDENCE_ITEM_ID_DUPLICATE",
      result: structuredResultFixture,
      items: [evidence, structuredClone(evidence)],
    },
    {
      code: "RESULT_SOURCE_EVIDENCE_UNAVAILABLE",
      result: structuredResultFixture,
      items: [{ ...evidence, fetchStatus: "failed" as const }],
    },
    {
      code: "RESULT_SOURCE_PROVENANCE_MISMATCH",
      result: {
        ...structuredResultFixture,
        sources: [{ ...structuredResultFixture.sources[0], url: "https://forged.example" }],
      },
      items: [evidence],
    },
  ];
  for (const item of cases) {
    assert.throws(
      () => projectStructuredResultSources({
        result: item.result as typeof structuredResultFixture,
        evidenceItems: item.items,
      }),
      (error: unknown) => error instanceof ResultIntegrityError && error.code === item.code,
    );
  }
});

test("claims cannot cite unknown or failed evidence or omit their source selection", () => {
  assert.throws(
    () => projectStructuredResultSources({
      result: {
        ...structuredResultFixture,
        sources: [],
      },
      evidenceItems: [evidence],
    }),
    (error: unknown) => error instanceof ResultIntegrityError && error.code === "RESULT_CLAIM_SOURCE_MISSING",
  );
  assert.throws(
    () => projectStructuredResultSources({
      result: {
        ...structuredResultFixture,
        claims: [{ ...structuredResultFixture.claims[0], evidenceIds: ["missing"] }],
      },
      evidenceItems: [evidence],
    }),
    (error: unknown) => error instanceof ResultIntegrityError && error.code === "RESULT_CLAIM_EVIDENCE_UNAVAILABLE",
  );
});

test("current result integrity rejects duplicate claim identities", () => {
  assert.throws(
    () => projectStructuredResultSources({
      result: {
        ...structuredResultFixture,
        claims: [
          structuredResultFixture.claims[0],
          { ...structuredResultFixture.claims[0], statement: "Different text cannot reuse the claim identity." },
        ],
      },
      evidenceItems: [evidence],
    }),
    (error: unknown) => error instanceof ResultIntegrityError
      && error.code === "RESULT_CLAIM_ID_DUPLICATE",
  );
});

test("zero claims are explicitly not applicable rather than one hundred percent", () => {
  const summary = evaluateResult({
    result: {
      ...projectStructuredResultSources({ result: structuredResultFixture, evidenceItems: [evidence] }),
      claims: [],
    },
    evidenceItems: [evidence],
    schemaValid: true,
  });
  assert.equal(summary.citationState, "not_applicable");
  assert.equal(summary.citationCoverage, null);
  const historical = adaptValidationSummary({
    ...summary,
    citationCoverage: 1,
    citationState: undefined,
  } as unknown as Record<string, unknown>);
  assert.equal(historical?.citationState, "legacy_numeric");
  assert.equal(historical?.citationCoverage, 1);
});

test("validation summary adaptation enforces current denominator invariants and bounded legacy compatibility", () => {
  const current = evaluateResult({
    result: projectStructuredResultSources({ result: structuredResultFixture, evidenceItems: [evidence] }),
    evidenceItems: [evidence],
    schemaValid: true,
  });
  assert.deepEqual(adaptValidationSummary(current), current);
  for (const malformed of [
    { ...current, citationCoverage: 0.5 },
    { ...current, citationCoverage: -0.1 },
    { ...current, claimCount: 0, citedClaimCount: 0, citationCoverage: 0 },
    { ...current, citedClaimCount: 2 },
    { ...current, citationState: "not_applicable", citationCoverage: 0, claimCount: 0, citedClaimCount: 0 },
    { ...current, citationState: "unknown" },
    { ...current, warnings: undefined },
  ]) {
    assert.equal(adaptValidationSummary(malformed as unknown as Record<string, unknown>), undefined);
  }

  assert.deepEqual(adaptValidationSummary({ schemaValid: true, citationCoverage: 0.75 }), {
    validatorVersion: "legacy-unverified",
    schemaValid: true,
    citationState: "legacy_numeric",
    citationCoverage: 0.75,
    claimCount: 0,
    citedClaimCount: 0,
    missingEvidenceIds: [],
    staleEvidenceIds: [],
    warnings: [],
  });
  assert.equal(adaptValidationSummary({ citationCoverage: 2 }), undefined);
  assert.equal(adaptValidationSummary({
    citationState: "legacy_numeric",
    citationCoverage: 0.5,
    claimCount: 1,
    citedClaimCount: 2,
  }), undefined);
});

test("stale evidence warnings include only cited or selected snapshot items", () => {
  const selected = { ...evidence, freshness: "stale" as const };
  const unrelated = { ...evidence, id: "evidence-unrelated", freshness: "stale" as const };
  const result = projectStructuredResultSources({
    result: structuredClone(structuredResultFixture),
    evidenceItems: [selected, unrelated],
  });
  const summary = evaluateResult({ result, evidenceItems: [selected, unrelated], schemaValid: true });
  assert.deepEqual(summary.staleEvidenceIds, [selected.id]);
});

test("run evidence projection preserves exact missing, failed, stale, and unknown requirement states", () => {
  const requirements = ["missing", "failed", "stale", "unknown"].map((id) => ({
    id,
    adapterId: `adapter-${id}`,
    adapterVersion: "1.0.0",
    title: `${id} requirement`,
    required: true,
    trustTier: "trusted" as const,
    maxAgeMinutes: 60,
  }));
  const adapterRefs = requirements.map((requirement) => ({
    adapterId: requirement.adapterId,
    version: "1.0.0",
    implementationDigest: `sha256:${requirement.id[0].repeat(64)}`,
  }));
  const items: EvidenceItem[] = [
    { ...evidence, id: "item-failed", requirementId: "failed", fetchStatus: "failed", freshness: "unknown" },
    { ...evidence, id: "item-stale", requirementId: "stale", freshness: "stale" },
    { ...evidence, id: "item-unknown", requirementId: "unknown", freshness: "unknown" },
  ];
  const violations = [
    { code: "REQUIRED_EVIDENCE_MISSING" as const, action: "data_insufficient" as const, requirementId: "missing", evidenceItemIds: [] },
    { code: "REQUIRED_EVIDENCE_FAILED" as const, action: "fail" as const, requirementId: "failed", evidenceItemIds: ["item-failed"] },
    { code: "REQUIRED_EVIDENCE_STALE" as const, action: "allow" as const, requirementId: "stale", evidenceItemIds: ["item-stale"] },
    { code: "REQUIRED_EVIDENCE_FRESHNESS_UNKNOWN" as const, action: "data_insufficient" as const, requirementId: "unknown", evidenceItemIds: ["item-unknown"] },
  ];
  const views = projectRunEvidenceRequirements({
    requirements,
    adapterRefs,
    evidenceItems: items,
    qualityDecision: {
      outcome: "fail",
      policyRef: {
        domainDefinitionVersionId: "domain-v1",
        domainDefinitionVersion: 1,
        contractVersion: "1.0",
        policyVersion: "test-v1",
        policyDigest: `sha256:${"a".repeat(64)}`,
        evaluatorVersion: "schedio-evidence-quality-evaluator-v1",
      },
      violations,
      requirementIds: requirements.map((requirement) => requirement.id),
      evidenceItemIds: items.map((item) => item.id),
    },
  });
  assert.deepEqual(views.map((view) => [view.id, view.states, view.outcome]), [
    ["missing", ["missing"], "data_insufficient"],
    ["failed", ["failed"], "failed"],
    ["stale", ["stale"], "allowed"],
    ["unknown", ["unknown"], "data_insufficient"],
  ]);
  const projectedItems = evidenceItemsForArtifact(items);
  assert.deepEqual(projectedItems[1], {
    evidenceId: "item-stale",
    sourceType: evidence.sourceType,
    title: evidence.title,
    source: evidence.sourceUrl,
    publisher: evidence.publisher,
    publishedAt: evidence.publishedAt,
    capturedAt: evidence.capturedAt,
    freshness: "stale",
    fetchStatus: "succeeded",
    trustTier: "primary",
    requirementId: "stale",
    errorCode: null,
  });
  assert.equal(Object.hasOwn(projectedItems[1], "value"), false);
});

test("run evidence projection fails closed for duplicate or unassigned evidence identities", () => {
  const requirement = {
    id: "required-context",
    adapterId: "public_http",
    adapterVersion: "1.0.0",
    title: "Context",
    required: true,
    trustTier: "trusted" as const,
  };
  const input = {
    requirements: [requirement],
    adapterRefs: [{
      adapterId: "public_http",
      version: "1.0.0",
      implementationDigest: `sha256:${"a".repeat(64)}`,
    }],
    qualityDecision: {
      outcome: "pass" as const,
      policyRef: {
        domainDefinitionVersionId: "domain-v1",
        domainDefinitionVersion: 1,
        contractVersion: "1.0" as const,
        policyVersion: "test-v1",
        policyDigest: `sha256:${"b".repeat(64)}`,
        evaluatorVersion: "schedio-evidence-quality-evaluator-v1",
      },
      violations: [],
      requirementIds: [requirement.id],
      evidenceItemIds: [evidence.id],
    },
  };
  assert.throws(
    () => projectRunEvidenceRequirements({
      ...input,
      evidenceItems: [evidence, evidence],
    }),
    RunEvidenceIntegrityError,
  );
  assert.throws(
    () => projectRunEvidenceRequirements({
      ...input,
      evidenceItems: [{ ...evidence, requirementId: "another-requirement" }],
    }),
    RunEvidenceIntegrityError,
  );
});

test("pure run evidence lineage rejects swapped snapshots and accepts a null retry intent", () => {
  const packRef = {
    id: "generic",
    version: "1.0.0",
    contractVersion: "1.0" as const,
    implementationDigest: `sha256:${"a".repeat(64)}`,
  };
  const decision = { outcome: "pass" };
  const lineage = {
    run: {
      id: "run-1",
      automationId: "automation-1",
      checkpointId: "checkpoint-1",
      evidenceSnapshotId: "snapshot-1",
      domainDefinitionVersion: 1,
      packRef,
      qualityPolicyRef: { policy: "v1" },
      qualityDecision: decision,
    },
    checkpoint: {
      id: "checkpoint-1",
      runId: "run-1",
      automationId: "automation-1",
      evidenceSnapshotId: "snapshot-1",
      domainDefinitionVersion: 1,
      packRef,
      requirements: [],
      qualityPolicyRef: { policy: "v1" },
      qualityDecision: decision,
    },
    evidence: {
      id: "snapshot-1",
      runId: "run-1",
      automationId: "automation-1",
      domainDefinitionVersion: 1,
      packRef,
      qualityDecision: decision,
    },
    domain: { version: 1, packRef, requirements: [] },
  };
  assert.doesNotThrow(() => assertPinnedRunEvidenceLineage(lineage));
  assert.throws(
    () => assertPinnedRunEvidenceLineage({
      ...lineage,
      evidence: { ...lineage.evidence, id: "snapshot-from-another-run" },
    }),
    RunEvidenceIntegrityError,
  );
  assert.doesNotThrow(() => assertPinnedRunIntentEvidenceLineage({
    run: { id: "retry-1", automationId: "automation-1", runIntentId: null },
    checkpoint: {
      runIntentId: null,
      packRef,
      requirements: [],
      adapterRefs: [],
      qualityPolicyRef: { policy: "v1" },
      qualityDecision: decision,
    },
    evidence: { items: [], coverage: { required: 0, satisfied: 0 } },
    domain: { id: "domain-v1", version: 1 },
  }));
  assert.throws(() => assertPinnedRunIntentEvidenceLineage({
    run: { id: "retry-1", automationId: "automation-1", runIntentId: null },
    checkpoint: {
      runIntentId: "forged-intent",
      packRef,
      requirements: [],
      adapterRefs: [],
      qualityPolicyRef: { policy: "v1" },
      qualityDecision: decision,
    },
    evidence: { items: [], coverage: { required: 0, satisfied: 0 } },
    domain: { id: "domain-v1", version: 1 },
  }), RunEvidenceIntegrityError);
  const materializedIntent = {
    run: { id: "run-1", automationId: "automation-1", runIntentId: "intent-1" },
    checkpoint: {
      runIntentId: "intent-1",
      packRef,
      requirements: [],
      adapterRefs: [],
      qualityPolicyRef: { policy: "v1" },
      qualityDecision: decision,
    },
    evidence: { items: [], coverage: { required: 0, satisfied: 0 } },
    intent: {
      id: "intent-1",
      runId: "run-1",
      automationId: "automation-1",
      status: "materialized",
      domainDefinitionVersionId: "domain-v1",
      domainDefinitionVersion: 1,
      packRef,
      requirements: [],
      adapterRefs: [],
      items: [],
      coverage: { required: 0, satisfied: 0 },
      qualityPolicyRef: { policy: "v1" },
      qualityDecision: decision,
    },
    domain: { id: "domain-v1", version: 1 },
  };
  assert.doesNotThrow(() => assertPinnedRunIntentEvidenceLineage(materializedIntent));
  assert.throws(() => assertPinnedRunIntentEvidenceLineage({
    ...materializedIntent,
    intent: { ...materializedIntent.intent, items: [{ ...evidence, id: "forged" }] },
  }), RunEvidenceIntegrityError);
});

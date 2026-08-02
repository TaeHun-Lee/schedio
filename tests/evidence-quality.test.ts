import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_EVIDENCE_QUALITY_POLICY,
  assertEvidenceQualityDecisionIntegrity,
  createQualityPolicyRef,
  createTrustedQualityPolicyRef,
  evidenceQualityDecisionsEqual,
  evaluateEvidenceQuality,
  validateEvidenceQualityPolicy,
} from "../lib/evidenceQuality.ts";
import type {
  EvidenceAdapterRef,
  EvidenceItem,
  EvidenceQualityPolicy,
  EvidenceRequirement,
} from "../types/domain.ts";

const adapterRef: EvidenceAdapterRef = {
  adapterId: "test_adapter",
  version: "1.0.0",
  implementationDigest: `sha256:${"a".repeat(64)}`,
};

const required: EvidenceRequirement = {
  id: "required-input",
  adapterId: adapterRef.adapterId,
  adapterVersion: adapterRef.version,
  title: "Required input",
  required: true,
  trustTier: "trusted",
  maxAgeMinutes: 60,
};

function item(overrides: Partial<EvidenceItem> = {}): EvidenceItem {
  return {
    id: "evidence-1",
    requirementId: required.id,
    sourceType: "test",
    title: "Evidence",
    value: { ok: true },
    sourceRef: "test:1",
    publisher: "test",
    contentHash: "b".repeat(64),
    trustTier: "trusted",
    freshness: "fresh",
    fetchStatus: "succeeded",
    capturedAt: "2026-07-29T01:00:00.000Z",
    adapterRef,
    ...overrides,
  };
}

async function decide(
  policy: EvidenceQualityPolicy,
  evidenceItems: EvidenceItem[],
) {
  const policyRef = await createQualityPolicyRef({
    domainDefinitionVersionId: "domain-v1",
    domainDefinitionVersion: 1,
    policy,
  });
  return evaluateEvidenceQuality({
    policy,
    policyRef,
    requirements: [required],
    evidenceItems,
    evidenceAdapterRefs: [adapterRef],
  });
}

test("quality policy validation and digest are deterministic and range/action bounded", async () => {
  assert.deepEqual(validateEvidenceQualityPolicy(DEFAULT_EVIDENCE_QUALITY_POLICY), []);
  assert.match(validateEvidenceQualityPolicy({
    ...DEFAULT_EVIDENCE_QUALITY_POLICY,
    defaultMaxAgeMinutes: 0,
  }).join(" "), /defaultMaxAgeMinutes/);
  assert.match(validateEvidenceQualityPolicy({
    ...DEFAULT_EVIDENCE_QUALITY_POLICY,
    actions: { ...DEFAULT_EVIDENCE_QUALITY_POLICY.actions, missingRequired: "ignore" },
  }).join(" "), /missingRequired/);
  assert.match(validateEvidenceQualityPolicy({
    ...DEFAULT_EVIDENCE_QUALITY_POLICY,
    actions: { ...DEFAULT_EVIDENCE_QUALITY_POLICY.actions, adapterRefMismatch: "allow" },
  }).join(" "), /adapterRefMismatch/);
  const first = await createQualityPolicyRef({
    domainDefinitionVersionId: "domain-v1",
    domainDefinitionVersion: 1,
    policy: DEFAULT_EVIDENCE_QUALITY_POLICY,
  });
  const second = await createQualityPolicyRef({
    domainDefinitionVersionId: "domain-v1",
    domainDefinitionVersion: 1,
    policy: structuredClone(DEFAULT_EVIDENCE_QUALITY_POLICY),
  });
  const changed = await createQualityPolicyRef({
    domainDefinitionVersionId: "domain-v1",
    domainDefinitionVersion: 1,
    policy: { ...DEFAULT_EVIDENCE_QUALITY_POLICY, policyVersion: "safe-default-v2" },
  });
  assert.deepEqual(first, second);
  assert.notEqual(first.policyDigest, changed.policyDigest);
  assert.deepEqual(await createTrustedQualityPolicyRef({
    domainDefinitionVersionId: "domain-v1",
    domainDefinitionVersion: 1,
    policy: DEFAULT_EVIDENCE_QUALITY_POLICY,
    storedPolicyDigest: first.policyDigest,
    storedEvaluatorVersion: first.evaluatorVersion,
  }), first);
  await assert.rejects(
    createTrustedQualityPolicyRef({
      domainDefinitionVersionId: "domain-v1",
      domainDefinitionVersion: 1,
      policy: DEFAULT_EVIDENCE_QUALITY_POLICY,
      storedPolicyDigest: `sha256:${"0".repeat(64)}`,
      storedEvaluatorVersion: first.evaluatorVersion,
    }),
    (error: unknown) => (
      error instanceof Error
      && "code" in error
      && error.code === "EVIDENCE_QUALITY_POLICY_IDENTITY_UNTRUSTED"
    ),
  );
  await assert.rejects(
    createTrustedQualityPolicyRef({
      domainDefinitionVersionId: "domain-v1",
      domainDefinitionVersion: 1,
      policy: DEFAULT_EVIDENCE_QUALITY_POLICY,
      storedPolicyDigest: first.policyDigest,
      storedEvaluatorVersion: "unknown-evaluator",
    }),
    (error: unknown) => (
      error instanceof Error
      && "code" in error
      && error.code === "EVIDENCE_QUALITY_POLICY_IDENTITY_UNTRUSTED"
    ),
  );
});

test("missing, failed, stale, unknown freshness, mismatch, and fail precedence are deterministic", async () => {
  assert.equal((await decide(DEFAULT_EVIDENCE_QUALITY_POLICY, [])).outcome, "data_insufficient");
  assert.equal((await decide(DEFAULT_EVIDENCE_QUALITY_POLICY, [item({
    id: "failed",
    fetchStatus: "failed",
    freshness: "unknown",
  })])).violations[0]?.code, "REQUIRED_EVIDENCE_FAILED");
  assert.equal((await decide(DEFAULT_EVIDENCE_QUALITY_POLICY, [item({ freshness: "stale" })])).violations[0]?.code, "REQUIRED_EVIDENCE_STALE");
  assert.equal((await decide(DEFAULT_EVIDENCE_QUALITY_POLICY, [item({ freshness: "unknown" })])).violations[0]?.code, "REQUIRED_EVIDENCE_FRESHNESS_UNKNOWN");
  const mismatch = await decide(DEFAULT_EVIDENCE_QUALITY_POLICY, [item({
    adapterRef: { ...adapterRef, version: "2.0.0" },
    freshness: "stale",
  })]);
  assert.equal(mismatch.outcome, "fail");
  assert.deepEqual(mismatch.violations.map((violation) => violation.code), [
    "EVIDENCE_ADAPTER_REF_MISMATCH",
    "REQUIRED_EVIDENCE_STALE",
  ]);

  const partialFailure = await decide(DEFAULT_EVIDENCE_QUALITY_POLICY, [
    item({ id: "succeeded" }),
    item({ id: "failed", fetchStatus: "failed", freshness: "unknown" }),
  ]);
  assert.equal(partialFailure.outcome, "data_insufficient");
  assert.deepEqual(partialFailure.violations.map((violation) => violation.code), [
    "REQUIRED_EVIDENCE_FAILED",
  ]);
});

test("allow suppresses a safe violation while pass remains unchanged", async () => {
  const allowMissing: EvidenceQualityPolicy = {
    ...DEFAULT_EVIDENCE_QUALITY_POLICY,
    policyVersion: "allow-missing-v1",
    actions: { ...DEFAULT_EVIDENCE_QUALITY_POLICY.actions, missingRequired: "allow" },
  };
  const allowed = await decide(allowMissing, []);
  assert.equal(allowed.outcome, "pass");
  assert.equal(allowed.violations[0]?.action, "allow");
  const passed = await decide(DEFAULT_EVIDENCE_QUALITY_POLICY, [item()]);
  assert.equal(passed.outcome, "pass");
  assert.deepEqual(passed.violations, []);
});

test("complete canonical quality decisions accept deterministic equivalence and reject every altered field", async () => {
  const expected = await decide(DEFAULT_EVIDENCE_QUALITY_POLICY, [item({ freshness: "stale" })]);
  const reordered = {
    evidenceItemIds: [...expected.evidenceItemIds],
    requirementIds: [...expected.requirementIds],
    violations: expected.violations.map((violation) => ({
      evidenceItemIds: [...violation.evidenceItemIds],
      requirementId: violation.requirementId,
      action: violation.action,
      code: violation.code,
    })),
    policyRef: {
      evaluatorVersion: expected.policyRef.evaluatorVersion,
      policyDigest: expected.policyRef.policyDigest,
      policyVersion: expected.policyRef.policyVersion,
      contractVersion: expected.policyRef.contractVersion,
      domainDefinitionVersion: expected.policyRef.domainDefinitionVersion,
      domainDefinitionVersionId: expected.policyRef.domainDefinitionVersionId,
    },
    outcome: expected.outcome,
  };
  assert.equal(evidenceQualityDecisionsEqual(expected, reordered), true);
  assert.doesNotThrow(() => assertEvidenceQualityDecisionIntegrity(expected, reordered));

  const alterations: unknown[] = [
    { ...structuredClone(expected), outcome: "pass" },
    { ...structuredClone(expected), requirementIds: ["different-requirement"] },
    { ...structuredClone(expected), evidenceItemIds: ["different-evidence"] },
    {
      ...structuredClone(expected),
      policyRef: { ...expected.policyRef, policyVersion: "different-policy" },
    },
    {
      ...structuredClone(expected),
      violations: [{ ...expected.violations[0], requirementId: "different-requirement" }],
    },
    {
      ...structuredClone(expected),
      violations: [{ ...expected.violations[0], evidenceItemIds: ["different-evidence"] }],
    },
    {
      ...structuredClone(expected),
      violations: [{ ...expected.violations[0], details: { reason: "forged" } }],
    },
  ];
  for (const altered of alterations) {
    assert.equal(evidenceQualityDecisionsEqual(expected, altered), false);
    assert.throws(
      () => assertEvidenceQualityDecisionIntegrity(expected, altered),
      (error: unknown) => (
        error instanceof Error
        && "code" in error
        && error.code === "EVIDENCE_QUALITY_DECISION_INTEGRITY_FAILED"
      ),
    );
  }
});

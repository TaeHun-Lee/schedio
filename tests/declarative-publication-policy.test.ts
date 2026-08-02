import assert from "node:assert/strict";
import test from "node:test";
import {
  createDeclarativePublicationPolicyIdentity,
  createTrustedPublicationPolicyRef,
  DEFAULT_DECLARATIVE_PUBLICATION_POLICY,
  evaluateDeclarativePublicationPolicy,
  resolveHistoricalDeclarativePublicationPolicy,
  snapshotDeclarativePublicationPolicy,
  validateDeclarativePublicationPolicy,
} from "../lib/declarativePublicationPolicy.ts";
import type { StructuredResult } from "../types/automation.ts";
import type { DeclarativePublicationPolicy, EvidenceItem } from "../types/domain.ts";

const result: StructuredResult = {
  envelopeVersion: "2.0",
  headline: "Bounded generic result",
  executiveSummary: "A generic summary.",
  changes: [], findings: [], actionItems: [], nextRunSuggestions: [],
  claims: [{ id: "claim-1", statement: "Measured statement", evidenceIds: ["evidence-1"], inference: false }],
  sources: [], domainData: { checklist: ["one"], notes: "ready" }, detail: "detail",
};
const evidence: EvidenceItem = {
  id: "evidence-1", sourceType: "generic", title: "Pinned item", value: "value",
  capturedAt: "2026-07-30T00:00:00.000Z", trustTier: "trusted", freshness: "fresh", fetchStatus: "succeeded",
};
const summary = {
  validatorVersion: "test", schemaValid: true, citationState: "measured" as const,
  citationCoverage: 1, claimCount: 1, citedClaimCount: 1,
  missingEvidenceIds: [], staleEvidenceIds: [], warnings: [],
};

function policy(overrides: Partial<DeclarativePublicationPolicy> = {}): DeclarativePublicationPolicy {
  return { ...structuredClone(DEFAULT_DECLARATIVE_PUBLICATION_POLICY), policyVersion: "user-v1", ...overrides };
}

test("strict policy validation is descriptor-safe, bounded, and accepts only allowlisted data", () => {
  assert.deepEqual(validateDeclarativePublicationPolicy(policy({
    requiredSections: [
      { pointer: "/domainData/notes", operator: "non_empty" },
      { pointer: "/domainData/checklist", operator: "min_items", minItems: 1 },
    ],
  })), []);
  for (const invalid of [
    { ...policy(), execute: "code" },
    { ...policy(), minimumCitationCoverage: Number.NaN },
    { ...policy(), requiredSections: [{ pointer: "/constructor", operator: "exists" }] },
    { ...policy(), requiredSections: [{ pointer: "/domainData", operator: "regex" }] },
    { ...policy(), requiredSections: [{ pointer: "/domainData/<script>", operator: "exists" }] },
    { ...policy(), requiredSections: [{ pointer: "/domainData/\ud800", operator: "exists" }] },
    { ...policy(), requiredSections: Array.from({ length: 21 }, () => ({ pointer: "/domainData", operator: "exists" })) },
  ]) assert.ok(validateDeclarativePublicationPolicy(invalid).length > 0);
  const cyclic = policy() as DeclarativePublicationPolicy & { cycle?: unknown };
  cyclic.cycle = cyclic;
  assert.match(validateDeclarativePublicationPolicy(cyclic).join(" "), /cyclic/);
  let getterCalls = 0;
  const getterPolicy = policy() as unknown as Record<string, unknown>;
  Object.defineProperty(getterPolicy, "policyVersion", {
    enumerable: true,
    get() { getterCalls += 1; return "hostile"; },
  });
  assert.match(validateDeclarativePublicationPolicy(getterPolicy).join(" "), /data property/);
  assert.equal(getterCalls, 0);
  const customArray = policy();
  Object.defineProperty(customArray.requiredSections, "hidden", { value: true, enumerable: false });
  assert.match(validateDeclarativePublicationPolicy(customArray).join(" "), /array state/);
  assert.throws(() => snapshotDeclarativePublicationPolicy({ ...policy(), template: "${process.env}" }));
  const exactPointer = `/${"😀".repeat(255)}aaa`;
  assert.equal(new TextEncoder().encode(exactPointer).byteLength, 1_024);
  assert.deepEqual(validateDeclarativePublicationPolicy(policy({
    requiredSections: [{ pointer: exactPointer, operator: "exists" }],
  })), []);
  assert.ok(validateDeclarativePublicationPolicy(policy({
    requiredSections: [{ pointer: `${exactPointer}a`, operator: "exists" }],
  })).length > 0);
  const byteBoundary = policy({
    policyVersion: "byte-boundary-v1",
    requiredSections: Array.from({ length: 16 }, () => ({ pointer: "/", operator: "exists" })),
  });
  let remaining = 16_384 - new TextEncoder().encode(JSON.stringify(byteBoundary)).byteLength;
  for (const section of byteBoundary.requiredSections) {
    const added = Math.min(1_023, remaining);
    section.pointer += "a".repeat(added);
    remaining -= added;
  }
  assert.equal(remaining, 0);
  assert.equal(new TextEncoder().encode(JSON.stringify(byteBoundary)).byteLength, 16_384);
  assert.deepEqual(validateDeclarativePublicationPolicy(byteBoundary), []);
});

test("two unrelated user-defined domains use the same deterministic declarative evaluator", async () => {
  const equipment = policy({
    policyVersion: "equipment-maintenance-v1",
    minimumClaimCount: 1,
    requiredSections: [{ pointer: "/domainData/checklist", operator: "min_items", minItems: 1 }],
  });
  const research = policy({
    policyVersion: "schemaless-research-v1",
    minimumClaimCount: 0,
    requiredSections: [{ pointer: "/domainData/notes", operator: "non_empty" }],
  });
  for (const candidate of [equipment, research]) {
    const identity = await createDeclarativePublicationPolicyIdentity(candidate);
    const ref = await createTrustedPublicationPolicyRef({
      domainDefinitionVersionId: `domain-${candidate.policyVersion}`,
      domainDefinitionVersion: 1,
      policy: candidate,
      storedPolicyDigest: identity.policyDigest,
      storedEvaluatorVersion: identity.evaluatorVersion,
    });
    assert.equal(evaluateDeclarativePublicationPolicy({
      policy: candidate, policyRef: ref, result, evidenceItems: [evidence], genericSummary: summary,
    }).outcome, "pass");
    await assert.rejects(createTrustedPublicationPolicyRef({
      domainDefinitionVersionId: ref.domainDefinitionVersionId,
      domainDefinitionVersion: 1,
      policy: candidate,
      storedPolicyDigest: `sha256:${"f".repeat(64)}`,
      storedEvaluatorVersion: identity.evaluatorVersion,
    }));
  }
});

test("declarative constraints are monotonic and generic fallback remains safe", async () => {
  const strict = policy({
    policyVersion: "strict-v2",
    maximumStaleEvidenceCount: 0,
    staleEvidenceOverflowOutcome: "data_insufficient",
    maximumUnknownEvidenceCount: 0,
    unknownEvidenceOverflowOutcome: "blocked",
    minimumClaimCount: 2,
    requiredSections: [{ pointer: "/domainData/missing", operator: "exists" }],
  });
  const identity = await createDeclarativePublicationPolicyIdentity(strict);
  const ref = await createTrustedPublicationPolicyRef({
    domainDefinitionVersionId: "domain-strict", domainDefinitionVersion: 2, policy: strict,
    storedPolicyDigest: identity.policyDigest, storedEvaluatorVersion: identity.evaluatorVersion,
  });
  const decision = evaluateDeclarativePublicationPolicy({
    policy: strict, policyRef: ref, result,
    evidenceItems: [{ ...evidence, freshness: "unknown" }], genericSummary: summary,
  });
  assert.equal(decision.outcome, "blocked");
  assert.deepEqual(decision.violations.map((item) => item.code).sort(), [
    "DECLARATIVE_MINIMUM_CLAIM_COUNT",
    "DECLARATIVE_REQUIRED_RESULT_SECTION",
    "DECLARATIVE_UNKNOWN_EVIDENCE_LIMIT",
  ]);
  assert.equal(evaluateDeclarativePublicationPolicy({
    policy: DEFAULT_DECLARATIVE_PUBLICATION_POLICY,
    policyRef: { ...ref, policyVersion: "safe-generic-v1" },
    result, evidenceItems: [evidence], genericSummary: summary,
  }).outcome, "pass");
});

test("policy version approval creates a new exact identity while historical evaluation stays pinned", async () => {
  const v1 = policy({ policyVersion: "notes-v1", minimumClaimCount: 0 });
  const v2 = policy({ policyVersion: "notes-v2", minimumClaimCount: 2 });
  const v1Identity = await createDeclarativePublicationPolicyIdentity(v1);
  const v2Identity = await createDeclarativePublicationPolicyIdentity(v2);
  assert.notEqual(v1Identity.policyDigest, v2Identity.policyDigest);
  const v1Ref = await createTrustedPublicationPolicyRef({
    domainDefinitionVersionId: "domain-notes-v1", domainDefinitionVersion: 1, policy: v1,
    storedPolicyDigest: v1Identity.policyDigest, storedEvaluatorVersion: v1Identity.evaluatorVersion,
  });
  const v2Ref = await createTrustedPublicationPolicyRef({
    domainDefinitionVersionId: "domain-notes-v2", domainDefinitionVersion: 2, policy: v2,
    storedPolicyDigest: v2Identity.policyDigest, storedEvaluatorVersion: v2Identity.evaluatorVersion,
  });
  assert.equal(evaluateDeclarativePublicationPolicy({
    policy: v1, policyRef: v1Ref, result, evidenceItems: [evidence], genericSummary: summary,
  }).outcome, "pass");
  assert.equal(evaluateDeclarativePublicationPolicy({
    policy: v2, policyRef: v2Ref, result, evidenceItems: [evidence], genericSummary: summary,
  }).outcome, "blocked");
  assert.equal(v1Ref.domainDefinitionVersion, 1);
  assert.equal(v2Ref.domainDefinitionVersion, 2);
});

test("historical restore preserves an exact custom policy and treats absent legacy policy as the default only", async () => {
  const custom = policy({
    policyVersion: "restore-custom-v1",
    minimumClaimCount: 2,
    requiredSections: [{ pointer: "/domainData/notes", operator: "non_empty" }],
  });
  const identity = await createDeclarativePublicationPolicyIdentity(custom);
  const exact = await resolveHistoricalDeclarativePublicationPolicy({
    domainDefinitionVersionId: "domain-restore-v1",
    domainDefinitionVersion: 1,
    policy: custom,
    storedPolicyDigest: identity.policyDigest,
    storedEvaluatorVersion: identity.evaluatorVersion,
  });
  assert.equal(exact.compatibility, "exact");
  assert.deepEqual(exact.policy, custom);
  assert.equal(exact.policyRef?.policyDigest, identity.policyDigest);
  assert.equal(exact.policyRef?.evaluatorVersion, identity.evaluatorVersion);

  const defaultIdentity = await createDeclarativePublicationPolicyIdentity(
    DEFAULT_DECLARATIVE_PUBLICATION_POLICY,
  );
  const exactDefault = await resolveHistoricalDeclarativePublicationPolicy({
    domainDefinitionVersionId: "domain-default-v1",
    domainDefinitionVersion: 1,
    policy: DEFAULT_DECLARATIVE_PUBLICATION_POLICY,
    storedPolicyDigest: defaultIdentity.policyDigest,
    storedEvaluatorVersion: defaultIdentity.evaluatorVersion,
  });
  assert.equal(exactDefault.compatibility, "exact");
  assert.deepEqual(exactDefault.policy, DEFAULT_DECLARATIVE_PUBLICATION_POLICY);
  assert.equal(exactDefault.policyRef?.policyDigest, defaultIdentity.policyDigest);

  for (const policyValue of [undefined, null]) {
    for (const digestValue of [undefined, null]) {
      for (const evaluatorValue of [undefined, null]) {
        const legacy = await resolveHistoricalDeclarativePublicationPolicy({
          domainDefinitionVersionId: "domain-legacy",
          domainDefinitionVersion: 1,
          policy: policyValue,
          storedPolicyDigest: digestValue,
          storedEvaluatorVersion: evaluatorValue,
        });
        assert.equal(legacy.compatibility, "legacy_default");
        assert.deepEqual(legacy.policy, DEFAULT_DECLARATIVE_PUBLICATION_POLICY);
        assert.equal(legacy.policyRef, undefined);
      }
    }
  }

  for (const corrupt of [
    { policy: null, storedPolicyDigest: "", storedEvaluatorVersion: undefined },
    { policy: undefined, storedPolicyDigest: null, storedEvaluatorVersion: "" },
    { policy: null, storedPolicyDigest: "", storedEvaluatorVersion: "" },
    { policy: undefined, storedPolicyDigest: " ", storedEvaluatorVersion: null },
    { policy: null, storedPolicyDigest: null, storedEvaluatorVersion: " \t" },
    { policy: undefined, storedPolicyDigest: " ", storedEvaluatorVersion: " \t" },
  ]) {
    await assert.rejects(resolveHistoricalDeclarativePublicationPolicy({
      domainDefinitionVersionId: "domain-corrupt-legacy",
      domainDefinitionVersion: 1,
      ...corrupt,
    }), /identity is incomplete/);
  }

  await assert.rejects(resolveHistoricalDeclarativePublicationPolicy({
    domainDefinitionVersionId: "domain-forged-digest",
    domainDefinitionVersion: 1,
    policy: custom,
    storedPolicyDigest: `sha256:${"f".repeat(64)}`,
    storedEvaluatorVersion: identity.evaluatorVersion,
  }), /identity is unavailable or mismatched/);
  await assert.rejects(resolveHistoricalDeclarativePublicationPolicy({
    domainDefinitionVersionId: "domain-forged-evaluator",
    domainDefinitionVersion: 1,
    policy: custom,
    storedPolicyDigest: identity.policyDigest,
    storedEvaluatorVersion: "forged-evaluator",
  }), /identity is unavailable or mismatched/);
  await assert.rejects(resolveHistoricalDeclarativePublicationPolicy({
    domainDefinitionVersionId: "domain-incomplete",
    domainDefinitionVersion: 1,
    policy: null,
    storedPolicyDigest: identity.policyDigest,
  }), /identity is incomplete/);
  await assert.rejects(resolveHistoricalDeclarativePublicationPolicy({
    domainDefinitionVersionId: "domain-policy-without-identity",
    domainDefinitionVersion: 1,
    policy: custom,
  }), /identity is incomplete/);
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  assertSafePublicUrl,
  collectEvidence,
  validateEvidenceRequirements,
} from "../lib/evidenceFabric.ts";
import { evaluateResult } from "../lib/resultEvaluator.ts";
import type { StructuredResult } from "../types/automation.ts";

test("Evidence Fabric blocks local, private, and IPv6 bypass destinations", () => {
  for (const url of [
    "http://localhost/data",
    "http://127.0.0.1/data",
    "http://169.254.169.254/latest/meta-data",
    "http://[::1]/data",
    "http://[fc00::1]/data",
    "http://[fe80::1]/data",
    "http://user:password@example.com/data",
    "https://example.com:8443/data",
  ]) {
    assert.throws(() => assertSafePublicUrl(url));
  }
  assert.equal(assertSafePublicUrl("https://example.com/data#fragment").toString(), "https://example.com/data");
});

test("Evidence requirements are declarative and runtime evidence is hashed with coverage", async () => {
  const requirements = [{
    id: "runtime",
    adapterId: "runtime_variables" as const,
    title: "Runtime variables",
    required: true,
    trustTier: "primary" as const,
  }];
  assert.deepEqual(validateEvidenceRequirements(requirements), []);
  assert.ok(validateEvidenceRequirements([...requirements, requirements[0]]).some((error) => error.includes("중복")));

  const collected = await collectEvidence({
    requirements,
    variables: { observation: "stable" },
    capturedAt: "2026-07-26T00:00:00.000Z",
  });
  assert.deepEqual(collected.coverage, { required: 1, satisfied: 1, missingRequirementIds: [] });
  assert.equal(collected.items[0].fetchStatus, "succeeded");
  assert.match(collected.items[0].contentHash ?? "", /^[a-f0-9]{64}$/);
});

test("Result evaluator reports citation coverage, stale evidence, and ungrounded inference", () => {
  const result = {
    claims: [
      { id: "claim-1", text: "Grounded", evidenceIds: ["evidence-1"], inference: false },
      { id: "claim-2", text: "Missing", evidenceIds: ["missing"], inference: false },
      { id: "claim-3", text: "Inference", evidenceIds: [], inference: true },
    ],
  } as unknown as StructuredResult;
  const summary = evaluateResult({
    result,
    schemaValid: true,
    evidenceItems: [{
      id: "evidence-1",
      sourceType: "runtime_variable",
      title: "Observation",
      value: "stable",
      freshness: "stale",
      fetchStatus: "succeeded",
      capturedAt: "2026-07-26T00:00:00.000Z",
    }],
  });
  assert.equal(summary.citationCoverage, 1 / 3);
  assert.deepEqual(summary.missingEvidenceIds, ["missing"]);
  assert.deepEqual(summary.staleEvidenceIds, ["evidence-1"]);
  assert.equal(summary.warnings.length, 3);
});

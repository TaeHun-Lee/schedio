import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  ADAPTER_OBSERVATION_VERSION,
  adaptStoredEvidenceCollectionCoverage,
  createCollectedAdapterObservation,
  measuredEvidenceDurationMs,
  reuseEvidenceCollectionCoverage,
  summarizeAdapterOperationalMetrics,
} from "../lib/adapterObservability.ts";
import {
  BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS,
  collectEvidence,
  createEvidenceAdapterRegistry,
} from "../lib/evidenceFabric.ts";
import type { EvidenceAdapterRegistration } from "../lib/evidenceFabric.ts";
import type {
  EvidenceAdapterRef,
  EvidenceCollectionCoverage,
  EvidenceItem,
  EvidenceRequirement,
} from "../types/domain.ts";

const capturedAt = "2026-07-30T00:00:00.000Z";
const localRuntimeAdapterId = "fixture_runtime_adapter";
const localRuntimeAdapterVersion = "fixture-v1";
const adapterRef: EvidenceAdapterRef = {
  adapterId: "fixture_adapter",
  version: "v1",
  implementationDigest: `sha256:${"a".repeat(64)}`,
};

function localRuntimeAdapter(
  overrides: Omit<Partial<EvidenceAdapterRegistration>, "reviewedIdentity"> = {},
) {
  const registration: EvidenceAdapterRegistration = {
    ...BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS[0],
    id: localRuntimeAdapterId,
    version: localRuntimeAdapterVersion,
    defaultVersion: localRuntimeAdapterVersion,
    ...overrides,
  };
  delete registration.reviewedIdentity;
  return registration;
}

type LegacyCoverageInput = {
  required: number;
  satisfied: number;
  missingRequirementIds: string[];
};

function coverageInput(adapterObservations: unknown): Record<string, unknown> {
  return {
    required: 1,
    satisfied: 1,
    missingRequirementIds: [],
    adapterObservationVersion: ADAPTER_OBSERVATION_VERSION,
    adapterObservations,
  };
}

async function evidenceInputFingerprint(evidenceItems: readonly EvidenceItem[]) {
  const bytes = new TextEncoder().encode(JSON.stringify({ evidenceItems }));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Buffer.from(digest).toString("hex");
}

function item(overrides: Partial<EvidenceItem> = {}): EvidenceItem {
  return {
    id: "evidence-1",
    requirementId: "requirement-1",
    sourceType: "fixture",
    title: "Fixture evidence",
    value: null,
    sourceRef: "fixture:1",
    publisher: "fixture",
    trustTier: "trusted",
    freshness: "fresh",
    fetchStatus: "succeeded",
    capturedAt,
    ...overrides,
  };
}

test("server-owned adapter observation derives outcome, freshness, errors, and ignores caller telemetry", () => {
  const callerItem = {
    ...item(),
    observation: {
      attemptCount: 999,
      durationMs: 1,
      outcome: "succeeded",
    },
  } as EvidenceItem & { observation: Record<string, unknown> };
  const observation = createCollectedAdapterObservation({
    adapterRef,
    requirementId: "requirement-1",
    inputAuthority: { kind: "caller_controlled" },
    durationMs: 17,
    items: [
      callerItem,
      item({ id: "evidence-2", fetchStatus: "failed", freshness: "stale", errorCode: "UPSTREAM_FAILED" }),
      item({ id: "evidence-3", fetchStatus: "missing", freshness: "unknown", errorCode: "UPSTREAM_FAILED" }),
    ],
  });

  assert.equal(observation.mode, "collected");
  assert.equal(observation.attemptCount, 1);
  assert.equal(observation.durationMs, 17);
  assert.equal(observation.outcome, "partial");
  assert.deepEqual(observation.freshnessCounts, { fresh: 1, stale: 1, unknown: 1 });
  assert.deepEqual(observation.errorCodeCounts, [{ code: "UPSTREAM_FAILED", count: 2 }]);
  assert.equal("observation" in observation, false);
});

test("collectEvidence strips forged telemetry without changing prompt, hash, quality, or domain value", async () => {
  let forgeTelemetry = false;
  const runtimeAdapter = BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS[0];
  const handler: EvidenceAdapterRegistration["handler"] = async (...args) => (
    await runtimeAdapter.handler(...args)
  ).map((evidence) => {
      const domainValue = {
        payload: evidence.value,
        durationMs: 42,
        nested: { outcome: "domain-owned" },
      };
      if (!forgeTelemetry) return { ...evidence, value: domainValue };
      return {
        ...evidence,
        value: domainValue,
        observation: { durationMs: 1, attemptCount: 999 },
        adapterObservation: { mode: "collected" },
        adapterObservations: [{ outcome: "succeeded" }],
        adapterObservationVersion: "caller-owned",
        durationMs: 777,
        attemptCount: 999,
        outcome: "failed",
        mode: "reused",
        sourceEvidenceSnapshotId: "forged-source",
        itemCount: 999,
        succeededItemCount: 999,
        failedItemCount: 0,
        missingItemCount: 0,
        freshnessCounts: { fresh: 999, stale: 0, unknown: 0 },
        errorCodeCounts: [{ code: "FORGED", count: 999 }],
        inputAuthority: { kind: "server_owned" },
      };
    });
  assert.throws(
    () => createEvidenceAdapterRegistry([{ ...runtimeAdapter, handler }]),
    (error: unknown) => error instanceof Error
      && "code" in error
      && error.code === "EVIDENCE_ADAPTER_REVIEWED_SOURCE_MISMATCH",
  );
  const registry = createEvidenceAdapterRegistry([localRuntimeAdapter({ handler })]);
  const requirement: EvidenceRequirement = {
    id: "runtime-input",
    adapterId: localRuntimeAdapterId,
    adapterVersion: localRuntimeAdapterVersion,
    title: "Runtime input",
    required: true,
    trustTier: "trusted",
  };
  const collect = () => {
    const ticks = [100, 126];
    return collectEvidence({
      requirements: [requirement],
      variables: { topic: "adapter observability" },
      capturedAt,
    }, registry, { now: () => ticks.shift() ?? 126 });
  };
  const clean = await collect();
  forgeTelemetry = true;
  const collected = await collect();

  assert.equal(collected.coverage.adapterObservationVersion, ADAPTER_OBSERVATION_VERSION);
  assert.equal(collected.coverage.adapterObservations.length, 1);
  assert.equal(collected.coverage.adapterObservations[0].adapterRef.adapterId, localRuntimeAdapterId);
  assert.equal(collected.coverage.adapterObservations[0].requirementId, "runtime-input");
  assert.equal(collected.coverage.adapterObservations[0].durationMs, 26);
  assert.equal(collected.coverage.adapterObservations[0].outcome, "succeeded");
  assert.equal("observation" in collected.items[0], false);
  assert.equal("adapterObservationVersion" in collected.items[0], false);
  assert.equal("adapterObservation" in collected.items[0], false);
  assert.equal("durationMs" in collected.items[0], false);
  assert.equal("attemptCount" in collected.items[0], false);
  assert.equal("outcome" in collected.items[0], false);
  assert.equal("mode" in collected.items[0], false);
  assert.equal("sourceEvidenceSnapshotId" in collected.items[0], false);
  assert.deepEqual(collected.items[0].value, {
    payload: "adapter observability",
    durationMs: 42,
    nested: { outcome: "domain-owned" },
  });
  assert.deepEqual(collected.items, clean.items);
  assert.equal(
    await evidenceInputFingerprint(collected.items),
    await evidenceInputFingerprint(clean.items),
  );
  assert.deepEqual({
    requirements: [requirement],
    evidenceItems: collected.items,
    evidenceAdapterRefs: collected.adapterRefs,
  }, {
    requirements: [requirement],
    evidenceItems: clean.items,
    evidenceAdapterRefs: clean.adapterRefs,
  });
  const promptCompilerSource = readFileSync(new URL("../lib/promptCompiler.ts", import.meta.url), "utf8");
  const promptEvidenceProjection = promptCompilerSource.slice(
    promptCompilerSource.indexOf("function evidenceData"),
    promptCompilerSource.indexOf("export const memoryStatusLabels"),
  );
  const qualityEvaluatorSource = readFileSync(new URL("../lib/evidenceQuality.ts", import.meta.url), "utf8");
  for (const telemetryKey of [
    "adapterObservation",
    "adapterObservations",
    "durationMs",
    "attemptCount",
    "sourceEvidenceSnapshotId",
  ]) {
    assert.equal(promptEvidenceProjection.includes(telemetryKey), false);
    assert.equal(qualityEvaluatorSource.includes(telemetryKey), false);
  }
});

test("unsafe adapter error codes are replaced before evidence or metrics can expose raw secrets", async () => {
  const secretError = "https://secret.example/failure?token=sk-private-value";
  const runtimeAdapter = BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS[0];
  const handler: EvidenceAdapterRegistration["handler"] = async (...args) => (
    await runtimeAdapter.handler(...args)
  ).map((evidence) => ({
      ...evidence,
      value: null,
      fetchStatus: "failed" as const,
      freshness: "unknown" as const,
      errorCode: secretError,
    }));
  const registry = createEvidenceAdapterRegistry([localRuntimeAdapter({ handler })]);
  const ticks = [10, 15];
  const collected = await collectEvidence({
    requirements: [{
      id: "runtime-input",
      adapterId: localRuntimeAdapterId,
      adapterVersion: localRuntimeAdapterVersion,
      title: "Runtime input",
      required: true,
      trustTier: "trusted",
    }],
    variables: { topic: "safe errors" },
    capturedAt,
  }, registry, { now: () => ticks.shift() ?? 15 });

  assert.equal(collected.items[0].errorCode, "INVALID_ERROR_CODE");
  assert.deepEqual(collected.coverage.adapterObservations[0].errorCodeCounts, [
    { code: "INVALID_ERROR_CODE", count: 1 },
  ]);
  assert.equal(JSON.stringify(collected).includes("secret.example"), false);
  assert.equal(JSON.stringify(collected).includes("sk-private-value"), false);

  const valid = createCollectedAdapterObservation({
    adapterRef,
    requirementId: "requirement-1",
    inputAuthority: { kind: "public_resource" },
    items: [item({ fetchStatus: "failed", errorCode: "UPSTREAM_FAILED" })],
    durationMs: 2,
  });
  assert.deepEqual(valid.errorCodeCounts, [{ code: "UPSTREAM_FAILED", count: 1 }]);
});

test("same-evidence coverage is marked reused without creating an attempt or latency", () => {
  const source: EvidenceCollectionCoverage = {
    required: 1,
    satisfied: 1,
    missingRequirementIds: [],
    adapterObservationVersion: ADAPTER_OBSERVATION_VERSION,
    adapterObservations: [createCollectedAdapterObservation({
      adapterRef,
      requirementId: "requirement-1",
      inputAuthority: { kind: "public_resource" },
      items: [item()],
      durationMs: 25,
    })],
  };
  const reused = reuseEvidenceCollectionCoverage(source, "evidence-snapshot-source");

  assert.equal(reused?.adapterObservations[0].mode, "reused");
  assert.equal(reused?.adapterObservations[0].attemptCount, 0);
  assert.equal(reused?.adapterObservations[0].durationMs, null);
  assert.equal(reused?.adapterObservations[0].sourceEvidenceSnapshotId, "evidence-snapshot-source");
  assert.equal(source.adapterObservations[0].mode, "collected");
});

test("legacy and malformed stored coverage fails closed as one unobserved snapshot without crashing", () => {
  const validCollected = createCollectedAdapterObservation({
    adapterRef,
    requirementId: "requirement-1",
    inputAuthority: { kind: "public_resource" },
    items: [item()],
    durationMs: 25,
  });
  const validCoverage: EvidenceCollectionCoverage = {
    required: 1,
    satisfied: 1,
    missingRequirementIds: [],
    adapterObservationVersion: ADAPTER_OBSERVATION_VERSION,
    adapterObservations: [validCollected],
  };
  const reusedCoverage = reuseEvidenceCollectionCoverage(validCoverage, "evidence-snapshot-source");
  assert.ok(reusedCoverage);
  const validReused = reusedCoverage.adapterObservations[0];
  const legacy: LegacyCoverageInput = {
    required: 1,
    satisfied: 1,
    missingRequirementIds: [],
  };
  const malformedInputs: unknown[] = [
    null,
    legacy,
    coverageInput(null),
    coverageInput({}),
    coverageInput([{}]),
    { ...coverageInput([validCollected]), satisfied: 0, missingRequirementIds: [] },
    coverageInput([{ ...validCollected, adapterRef: { ...adapterRef, implementationDigest: "sha256:bad" } }]),
    coverageInput([{ ...validCollected, requirementId: "" }]),
    coverageInput([{ ...validCollected, inputAuthority: { kind: "server_owned", namespace: "ns" } }]),
    coverageInput([{ ...validCollected, attemptCount: 0 }]),
    coverageInput([{ ...validCollected, durationMs: null }]),
    coverageInput([{ ...validCollected, sourceEvidenceSnapshotId: "forged-source" }]),
    coverageInput([{ ...validCollected, outcome: "failed" }]),
    coverageInput([{ ...validCollected, itemCount: 2 }]),
    coverageInput([{ ...validCollected, freshnessCounts: { fresh: 0, stale: 0, unknown: 0 } }]),
    coverageInput([{ ...validCollected, errorCodeCounts: [{ code: "https://secret.example", count: 1 }] }]),
    coverageInput([{ ...validReused, attemptCount: 1 }]),
    coverageInput([{ ...validReused, durationMs: 1 }]),
    coverageInput([{ ...validReused, sourceEvidenceSnapshotId: "" }]),
  ];

  for (const malformed of malformedInputs) {
    assert.doesNotThrow(() => summarizeAdapterOperationalMetrics([malformed]));
    const summary = summarizeAdapterOperationalMetrics([malformed]);
    assert.equal(summary.unobservedSnapshotCount, 1);
    assert.deepEqual(summary.adapters, []);
    const adapted = adaptStoredEvidenceCollectionCoverage(malformed);
    if (adapted) assert.equal(adapted.adapterObservationVersion, undefined);
  }
});

test("adapter metrics group exact refs, exclude reuse latency, and keep legacy unobserved", () => {
  const observed = (durationMs: number, mode: "collected" | "reused" = "collected"): EvidenceCollectionCoverage => {
    const observation = createCollectedAdapterObservation({
      adapterRef,
      requirementId: "requirement-1",
      inputAuthority: { kind: "public_resource" },
      items: [item()],
      durationMs,
    });
    return {
      required: 1,
      satisfied: 1,
      missingRequirementIds: [],
      adapterObservationVersion: ADAPTER_OBSERVATION_VERSION,
      adapterObservations: mode === "reused"
        ? [{ ...observation, mode, attemptCount: 0, durationMs: null, sourceEvidenceSnapshotId: "source" }]
        : [observation],
    };
  };
  const legacy: LegacyCoverageInput = {
    required: 1,
    satisfied: 1,
    missingRequirementIds: [],
  };
  const summary = summarizeAdapterOperationalMetrics([
    observed(10),
    observed(30),
    observed(999, "reused"),
    adaptStoredEvidenceCollectionCoverage(legacy),
  ]);

  assert.equal(summary.unobservedSnapshotCount, 1);
  assert.equal(summary.adapters.length, 1);
  assert.equal(summary.adapters[0].collectedAttempts, 2);
  assert.equal(summary.adapters[0].reusedCount, 1);
  assert.deepEqual(summary.adapters[0].latencyMs, { p50: 10, p95: 30 });
  assert.deepEqual(summary.adapters[0].outcomes, { succeeded: 2, partial: 0, failed: 0 });
});

test("monotonic duration rejects invalid server timestamps", () => {
  assert.equal(measuredEvidenceDurationMs(10.2, 12.8), 3);
  assert.throws(() => measuredEvidenceDurationMs(5, 4), /monotonic timestamps/);
});

test("new collected and reused observations reject invalid server-owned identities and measurements", () => {
  const create = (overrides: Partial<Parameters<typeof createCollectedAdapterObservation>[0]> = {}) => (
    createCollectedAdapterObservation({
      adapterRef,
      requirementId: "requirement-1",
      inputAuthority: { kind: "public_resource" },
      items: [item()],
      durationMs: 1,
      ...overrides,
    })
  );
  assert.throws(() => create({ adapterRef: { ...adapterRef, implementationDigest: "sha256:bad" } }), /invalid/);
  assert.throws(() => create({ requirementId: "" }), /invalid/);
  assert.throws(() => create({
    inputAuthority: { kind: "server_owned", namespace: "", publisher: "" },
  }), /invalid/);
  assert.throws(() => create({ durationMs: 1.5 }), /non-negative integer/);
  const source: EvidenceCollectionCoverage = {
    required: 1,
    satisfied: 1,
    missingRequirementIds: [],
    adapterObservationVersion: ADAPTER_OBSERVATION_VERSION,
    adapterObservations: [create()],
  };
  assert.throws(() => reuseEvidenceCollectionCoverage(source, ""), /snapshot ID/);
});

test("observation identity matches registry 80-character identifiers and 120-character versions exactly", () => {
  const adapterId80 = `a${"b".repeat(79)}`;
  const requirementId80 = `r${"q".repeat(79)}`;
  const version100 = `1${"v".repeat(99)}`;
  const version120 = `1${"v".repeat(119)}`;
  const version121 = `1${"v".repeat(120)}`;
  const createBoundaryObservation = (version: string) => createCollectedAdapterObservation({
    adapterRef: { ...adapterRef, adapterId: adapterId80, version },
    requirementId: requirementId80,
    inputAuthority: { kind: "public_resource" },
    items: [item()],
    durationMs: 1,
  });

  for (const version of [version100, version120]) {
    const registry = createEvidenceAdapterRegistry([localRuntimeAdapter({
      id: adapterId80,
      version,
      defaultVersion: version,
    })]);
    assert.equal(registry.resolve(adapterId80, version).version, version);
    const observation = createBoundaryObservation(version);
    const summary = summarizeAdapterOperationalMetrics([coverageInput([observation])]);
    assert.equal(summary.unobservedSnapshotCount, 0);
    assert.equal(summary.adapters[0].adapterId, adapterId80);
    assert.equal(summary.adapters[0].version, version);
  }

  const valid = createBoundaryObservation(version100);
  const malformed: Array<{ raw: string; coverage: unknown }> = [
    {
      raw: "https://evil.example/adapter?token=secret",
      coverage: coverageInput([{
        ...valid,
        adapterRef: { ...valid.adapterRef, adapterId: "https://evil.example/adapter?token=secret" },
      }]),
    },
    {
      raw: "version 1",
      coverage: coverageInput([{
        ...valid,
        adapterRef: { ...valid.adapterRef, version: "version 1" },
      }]),
    },
    {
      raw: "requirement/1?query=secret",
      coverage: coverageInput([{ ...valid, requirementId: "requirement/1?query=secret" }]),
    },
    {
      raw: version121,
      coverage: coverageInput([{
        ...valid,
        adapterRef: { ...valid.adapterRef, version: version121 },
      }]),
    },
  ];
  for (const candidate of malformed) {
    const summary = summarizeAdapterOperationalMetrics([candidate.coverage]);
    assert.equal(summary.unobservedSnapshotCount, 1);
    assert.deepEqual(summary.adapters, []);
    assert.equal(JSON.stringify(summary).includes(candidate.raw), false);
  }

  assert.throws(() => createBoundaryObservation(version121), /invalid/);
  assert.throws(() => createEvidenceAdapterRegistry([{
    ...BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS[0],
    id: adapterId80,
    version: version121,
    defaultVersion: version121,
  }]), /version/);
  assert.throws(() => createCollectedAdapterObservation({
    adapterRef: { ...adapterRef, adapterId: `a${"b".repeat(80)}` },
    requirementId: requirementId80,
    inputAuthority: { kind: "public_resource" },
    items: [item()],
    durationMs: 1,
  }), /invalid/);
  assert.throws(() => createCollectedAdapterObservation({
    adapterRef,
    requirementId: `r${"q".repeat(80)}`,
    inputAuthority: { kind: "public_resource" },
    items: [item()],
    durationMs: 1,
  }), /invalid/);
});

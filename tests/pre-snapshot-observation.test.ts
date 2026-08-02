import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS,
  collectEvidence,
  createEvidenceAdapterRegistry,
  evidenceAdapterFailureIdentity,
} from "../lib/evidenceFabric.ts";
import {
  isEvidenceAdapterVersion,
  isEvidenceIdentifier,
} from "../lib/evidenceIdentity.ts";
import {
  PRE_SNAPSHOT_FAILURE_CONTRACT_VERSION,
  PRE_SNAPSHOT_FAILURE_EVENT_TYPE,
  projectPreSnapshotFailureMetadata,
  withPreSnapshotFailureObservation,
} from "../lib/preSnapshotFailureObservation.ts";
import { AppError } from "../lib/server/errors.ts";
import type { EvidenceRequirement } from "../types/domain.ts";
import type { EvidenceAdapterRegistration } from "../lib/evidenceFabric.ts";

const localRuntimeAdapterId = "fixture_runtime_failure";
const localRuntimeAdapterVersion = "fixture-v1";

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

test("pre-snapshot failure metadata has a strict, domain-neutral, secret-free contract", () => {
  const metadata = projectPreSnapshotFailureMetadata({
    stage: "prepare_pinned_execution",
    triggerType: "scheduled",
    triggerDefinitionId: "trigger-1",
    triggerVersionId: "https://secret.example/token",
    scheduledFor: "2026-07-30T09:00:00+09:00",
    errorCode: "EVIDENCE_ADAPTER_EXECUTION_FAILED",
    retryable: true,
    evidenceIdentity: {
      adapterId: "trusted_adapter",
      adapterVersion: "v1.2.3+reviewed",
      requirementId: "https://secret.example/requirement",
    },
  });

  assert.deepEqual(metadata, {
    contractVersion: PRE_SNAPSHOT_FAILURE_CONTRACT_VERSION,
    stage: "prepare_pinned_execution",
    triggerType: "scheduled",
    triggerDefinitionId: "trigger-1",
    scheduledFor: "2026-07-30T00:00:00.000Z",
    errorCode: "EVIDENCE_ADAPTER_EXECUTION_FAILED",
    retryable: true,
    adapterId: "trusted_adapter",
    adapterVersion: "v1.2.3+reviewed",
  });
  assert.deepEqual(Object.keys(metadata).sort(), [
    "adapterId",
    "adapterVersion",
    "contractVersion",
    "errorCode",
    "retryable",
    "scheduledFor",
    "stage",
    "triggerDefinitionId",
    "triggerType",
  ]);
  assert.doesNotMatch(JSON.stringify(metadata), /secret|prompt|variable|credential|message|details|https?:/i);
  assert.equal(PRE_SNAPSHOT_FAILURE_EVENT_TYPE, "execution_pre_snapshot_failed");
});

test("invalid error codes and optional identities fail closed instead of being truncated", () => {
  assert.deepEqual(projectPreSnapshotFailureMetadata({
    stage: "collect_execution_context",
    triggerType: "replay",
    triggerDefinitionId: "token=secret",
    scheduledFor: "not-a-date",
    errorCode: "secret upstream message",
    retryable: false,
    evidenceIdentity: {
      adapterId: "adapter/id",
      adapterVersion: "https://secret.example",
      requirementId: "requirement?token=secret",
    },
  }), {
    contractVersion: PRE_SNAPSHOT_FAILURE_CONTRACT_VERSION,
    stage: "collect_execution_context",
    triggerType: "replay",
    errorCode: "INTERNAL_ERROR",
    retryable: false,
  });
});

test("evidence identity boundaries use the shared 80/120-character predicates exactly", () => {
  const identifier80 = `a${"b".repeat(79)}`;
  const identifier81 = `a${"b".repeat(80)}`;
  const version120 = `v${"1".repeat(119)}`;
  const version121 = `v${"1".repeat(120)}`;

  const accepted = projectPreSnapshotFailureMetadata({
    stage: "collect_execution_context",
    triggerType: "replay",
    errorCode: "EVIDENCE_ADAPTER_EXECUTION_FAILED",
    retryable: true,
    evidenceIdentity: {
      adapterId: identifier80,
      adapterVersion: version120,
      requirementId: identifier80,
    },
  });
  assert.equal(accepted.adapterId, identifier80);
  assert.equal(accepted.adapterVersion, version120);
  assert.equal(accepted.requirementId, identifier80);

  const rejected = projectPreSnapshotFailureMetadata({
    stage: "collect_execution_context",
    triggerType: "replay",
    errorCode: "EVIDENCE_ADAPTER_EXECUTION_FAILED",
    retryable: true,
    evidenceIdentity: {
      adapterId: identifier81,
      adapterVersion: version121,
      requirementId: identifier81,
    },
  });
  assert.equal(rejected.adapterId, undefined);
  assert.equal(rejected.adapterVersion, undefined);
  assert.equal(rejected.requirementId, undefined);

  for (const value of [identifier80, identifier81, "https://secret.example/id", "contains space"]) {
    const metadata = projectPreSnapshotFailureMetadata({
      stage: "collect_execution_context",
      triggerType: "manual",
      errorCode: "INTERNAL_ERROR",
      retryable: false,
      evidenceIdentity: { adapterId: value, requirementId: value },
    });
    assert.equal(metadata.adapterId !== undefined, isEvidenceIdentifier(value), value);
    assert.equal(metadata.requirementId !== undefined, isEvidenceIdentifier(value), value);
  }
  for (const value of [version120, version121, "https://secret.example/version", "contains space"]) {
    const metadata = projectPreSnapshotFailureMetadata({
      stage: "collect_execution_context",
      triggerType: "manual",
      errorCode: "INTERNAL_ERROR",
      retryable: false,
      evidenceIdentity: { adapterVersion: value },
    });
    assert.equal(metadata.adapterVersion !== undefined, isEvidenceAdapterVersion(value), value);
  }
});

test("observation is attempted once and never replaces the original failure", async () => {
  const original = new AppError(
    "PINNED_CONTEXT_MISSING",
    "raw secret message",
    409,
    true,
    { credential: "must-stay-on-the-error-only" },
  );
  let observationAttempts = 0;
  let observationWriteFailures = 0;

  await assert.rejects(
    withPreSnapshotFailureObservation({
      operation: async () => {
        throw original;
      },
      context: { stage: "prepare_pinned_execution", triggerType: "manual" },
      describeFailure: (error) => ({
        errorCode: (error as AppError).code,
        retryable: (error as AppError).retryable,
      }),
      observe: async () => {
        observationAttempts += 1;
        throw new Error("operation store unavailable");
      },
      onObservationFailure: () => {
        observationWriteFailures += 1;
      },
    }),
    (error) => error === original,
  );

  assert.equal(observationAttempts, 1);
  assert.equal(observationWriteFailures, 1);
  assert.equal(original.code, "PINNED_CONTEXT_MISSING");
  assert.equal(original.status, 409);
  assert.equal(original.retryable, true);
  assert.deepEqual(original.details, { credential: "must-stay-on-the-error-only" });
});

test("sync throws and async logger rejections cannot replace the original AppError", async () => {
  const loggers: Array<(error: unknown) => void | Promise<void>> = [
    () => {
      throw new Error("sync logger failed");
    },
    async () => {
      throw new Error("async logger failed");
    },
  ];

  for (const onObservationFailure of loggers) {
    const original = new AppError(
      "PINNED_DOMAIN_PACK_MISMATCH",
      "original message",
      409,
      false,
      { exact: "original-details" },
    );
    let operationStoreAttempts = 0;
    await assert.rejects(
      withPreSnapshotFailureObservation({
        operation: async () => {
          throw original;
        },
        context: { stage: "prepare_pinned_execution", triggerType: "manual" },
        describeFailure: (error) => ({
          errorCode: (error as AppError).code,
          retryable: (error as AppError).retryable,
        }),
        observe: async () => {
          operationStoreAttempts += 1;
          throw new Error("recordOperation rejected");
        },
        onObservationFailure,
      }),
      (error) => error === original,
    );
    assert.equal(operationStoreAttempts, 1);
    assert.equal(original.code, "PINNED_DOMAIN_PACK_MISMATCH");
    assert.equal(original.status, 409);
    assert.equal(original.retryable, false);
    assert.deepEqual(original.details, { exact: "original-details" });
  }
});

test("a successful pre-snapshot operation does not append a failure observation", async () => {
  let observations = 0;
  const result = await withPreSnapshotFailureObservation({
    operation: async () => "prepared",
    context: { stage: "prepare_pinned_execution", triggerType: "manual" },
    describeFailure: () => ({ errorCode: "INTERNAL_ERROR", retryable: true }),
    observe: async () => {
      observations += 1;
    },
  });
  assert.equal(result, "prepared");
  assert.equal(observations, 0);
});

test("EvidenceFabric exposes only exact safe adapter identity without changing its AppError", async () => {
  const original = new AppError(
    "UPSTREAM_UNAVAILABLE",
    "https://secret.example/?token=credential",
    503,
    true,
    { rawValue: "private evidence" },
  );
  const runtime = localRuntimeAdapter();
  const registry = createEvidenceAdapterRegistry([localRuntimeAdapter({
    handler: async () => {
      throw original;
    },
  })]);
  const requirement: EvidenceRequirement = {
    id: "runtime-input",
    adapterId: runtime.id,
    adapterVersion: runtime.version,
    title: "Runtime input",
    required: true,
    trustTier: "trusted",
  };

  await assert.rejects(
    collectEvidence({
      requirements: [requirement],
      variables: { credential: "must-not-be-observed" },
      capturedAt: "2026-07-30T00:00:00.000Z",
    }, registry),
    (error) => error === original,
  );

  const identity = evidenceAdapterFailureIdentity(original);
  assert.deepEqual(identity, {
    adapterId: runtime.id,
    adapterVersion: runtime.version,
    requirementId: requirement.id,
  });
  assert.doesNotMatch(JSON.stringify(identity), /secret|credential|private|https?:/i);
  assert.equal(original.message, "https://secret.example/?token=credential");
  assert.deepEqual(original.details, { rawValue: "private evidence" });

  const rawRegistry = createEvidenceAdapterRegistry([localRuntimeAdapter({
    handler: async () => {
      throw new Error("raw URL https://secret.example/?credential=private");
    },
  })]);
  let wrappedError: unknown;
  await assert.rejects(
    collectEvidence({
      requirements: [requirement],
      variables: { credential: "must-not-be-observed" },
      capturedAt: "2026-07-30T00:00:00.000Z",
    }, rawRegistry),
    (error) => {
      wrappedError = error;
      return error instanceof AppError
        && error.code === "EVIDENCE_ADAPTER_EXECUTION_FAILED"
        && error.status === 502
        && error.retryable;
    },
  );
  assert.deepEqual(evidenceAdapterFailureIdentity(wrappedError), identity);
});

test("all pre-snapshot entry paths observe before any run lineage write", () => {
  const root = process.cwd();
  const execution = readFileSync(join(root, "lib/server/executionService.ts"), "utf8");
  const repository = readFileSync(join(root, "lib/server/schedioRepository.ts"), "utf8");
  const observation = readFileSync(join(root, "lib/preSnapshotFailureObservation.ts"), "utf8");
  const prepare = execution.slice(
    execution.indexOf("async function preparePinnedExecution(input"),
    execution.indexOf("async function preparePinnedExecutionUnobserved"),
  );
  const unobservedPrepare = execution.slice(
    execution.indexOf("async function preparePinnedExecutionUnobserved"),
    execution.indexOf("async function enforceRunLimits"),
  );
  const queued = execution.slice(
    execution.indexOf("async function insertQueuedRun"),
    execution.indexOf("export async function enqueueExecution"),
  );
  const manual = execution.slice(
    execution.indexOf("export async function runNow"),
    execution.indexOf("export async function runTriggered"),
  );
  const triggered = execution.slice(
    execution.indexOf("export async function runTriggered"),
    execution.indexOf("export async function replayRun"),
  );
  const scheduled = execution.slice(execution.indexOf("export async function dispatchDueAutomations"));

  assert.match(prepare, /stage: "prepare_pinned_execution"/);
  assert.match(prepare, /operation: \(\) => preparePinnedExecutionUnobserved\(input\)/);
  assert.doesNotMatch(unobservedPrepare, /insert\(|update\(|INSERT INTO|UPDATE |DELETE FROM/);
  assert.equal((execution.match(/const pinned = await preparePinnedExecution\(\{/g) ?? []).length, 3);
  assert.match(manual, /preparePinnedExecution\(\{\s+actor,/);
  assert.ok(manual.indexOf("preparePinnedExecution({") < manual.indexOf("insert(runIntents)"));
  assert.match(triggered, /preparePinnedExecution\(\{\s+actor: input\.actor,/);
  assert.ok(triggered.indexOf("preparePinnedExecution({") < triggered.indexOf("insert(runIntents)"));
  assert.match(scheduled, /preparePinnedExecution\(\{\s+actor,/);
  assert.ok(scheduled.indexOf("preparePinnedExecution({") < scheduled.indexOf("INSERT INTO run_intents"));

  assert.match(queued, /stage: "collect_execution_context"/);
  assert.match(queued, /operation: \(\) => collectExecutionContext\(\{/);
  assert.ok(queued.indexOf("stage: \"collect_execution_context\"") < queued.indexOf("INSERT INTO execution_runs"));
  assert.ok(queued.indexOf("stage: \"collect_execution_context\"") < queued.indexOf("INSERT INTO evidence_snapshots"));
  assert.doesNotMatch(queued, /UPDATE (execution_runs|evidence_snapshots|result_artifacts)/);

  assert.match(execution, /recordOperation\(input\.actor, \{/);
  assert.match(execution, /eventType: PRE_SNAPSHOT_FAILURE_EVENT_TYPE/);
  assert.match(repository, /workspaceId: actor\.workspaceId/);
  assert.match(repository, /ownerId: actor\.ownerId/);
  assert.match(repository, /automationId: input\.automationId \?\? null/);
  assert.match(repository, /runId: input\.runId \?\? null/);
  assert.doesNotMatch(observation, /finance|portfolio|technology|news/i);
});

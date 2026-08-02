import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { register } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { sha256 } from "../scripts/migration-epoch/canonical.mjs";
import { applyMigrationPlan } from "../scripts/migration-epoch/executor.mjs";
import { SqliteEpochAdapter, inspectSqliteFile } from "../scripts/migration-epoch/inspectors.mjs";
import { createMigrationPlan, loadAndVerifyManifest } from "../scripts/migration-epoch/planner.mjs";

const testRoot = await mkdtemp(path.join(tmpdir(), "schedio-v03r2-"));
process.env.SCHEDIO_SQLITE_PATH = path.join(testRoot, "registry.sqlite3");
process.env.SCHEDIO_ARTIFACT_DIR = path.join(testRoot, "artifacts");
process.env.SCHEDIO_SIMULATOR_MODE = "enabled";
delete process.env.OPENAI_API_KEY;
register("../scripts/node-cloudflare-loader.mjs", import.meta.url);

let database;
try {
  const manifest = loadAndVerifyManifest();
  const snapshot = inspectSqliteFile(
    process.env.SCHEDIO_SQLITE_PATH,
    "evidence-registry-default-switch-fixture",
  );
  const issuedAt = new Date();
  const backup = {
    contractVersion: "schedio-ephemeral-empty-backup-v1",
    sourceDbIdentifier: snapshot.dbIdentifier,
    sha256: sha256(Buffer.alloc(0)),
    bytes: 0,
    createdAt: issuedAt.toISOString(),
    expiresAt: new Date(issuedAt.getTime() + 60 * 60 * 1_000).toISOString(),
  };
  const plan = createMigrationPlan(snapshot, manifest, {
    backup,
    issuedAt: issuedAt.toISOString(),
    expiresAt: new Date(issuedAt.getTime() + 30 * 60 * 1_000).toISOString(),
  });
  const migrated = await applyMigrationPlan({
    adapter: new SqliteEpochAdapter(process.env.SCHEDIO_SQLITE_PATH, snapshot.dbIdentifier),
    manifest,
    plan,
    approvePlan: plan.planDigest,
    backup,
  });
  assert.equal(migrated.kind, "epoch_current");
  assert.equal(migrated.dbIdentifier, snapshot.dbIdentifier);
  assert.equal(migrated.projection.receipts.length, plan.transitions.length);
  const epochSnapshot = inspectSqliteFile(process.env.SCHEDIO_SQLITE_PATH, snapshot.dbIdentifier);
  assert.equal(epochSnapshot.dbIdentifier, snapshot.dbIdentifier);
  assert.equal(epochSnapshot.receipts.length, plan.transitions.length);
  assert.equal(epochSnapshot.foreignKeyViolations, 0);

  const runtime = await import("../scripts/node-cloudflare-runtime.mjs");
  database = runtime.env.DB.database;
  assert.equal(database.prepare("PRAGMA foreign_key_check").all().length, 0);

  const [{ getD1 }, evidenceFabric, executionService, repository] = await Promise.all([
    import("../db/index.ts"),
    import("../lib/evidenceFabric.ts"),
    import("../lib/server/executionService.ts"),
    import("../lib/server/schedioRepository.ts"),
  ]);
  const {
    BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS,
    evidenceAdapterRegistry,
    resolveEvidenceAdapterRefs,
  } = evidenceFabric;
  const { replayRun, runNow } = executionService;
  const { createAutomationFromHistoricalInput } = repository;

  async function integrationContentHash(value) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  async function integrationAdapterV2(requirement, _variables, capturedAt) {
    const value = "trusted-test-adapter-v2";
    return [{
      id: `${requirement.id}-v2`,
      requirementId: requirement.id,
      sourceType: "trusted_test_adapter",
      title: requirement.title,
      value,
      sourceRef: "trusted-test:v2",
      publisher: "trusted-test/v2",
      contentHash: await integrationContentHash(value),
      trustTier: requirement.trustTier,
      freshness: "fresh",
      fetchStatus: "succeeded",
      capturedAt,
    }];
  }

  async function integrationAdapterV10(requirement, _variables, capturedAt) {
    const value = "trusted-test-adapter-v10";
    return [{
      id: `${requirement.id}-v10`,
      requirementId: requirement.id,
      sourceType: "trusted_test_adapter",
      title: requirement.title,
      value,
      sourceRef: "trusted-test:v10",
      publisher: "trusted-test/v10",
      contentHash: await integrationContentHash(value),
      trustTier: requirement.trustTier,
      freshness: "fresh",
      fetchStatus: "succeeded",
      capturedAt,
    }];
  }

  const adapterId = "integration_test_adapter";
  const configSchema = { type: "object", properties: {}, additionalProperties: false };
  const outputSchema = BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS[0].outputSchema;
  const trustPolicy = {
    description: "Trusted in-process integration adapter with no network access.",
    allowedTrustTiers: ["trusted"],
    networkAccess: "none",
    codePolicy: "trusted_server_only",
  };
  evidenceAdapterRegistry.register({
    id: adapterId,
    version: "v2",
    defaultVersion: "v2",
    configSchema,
    outputSchema,
    trustPolicy,
    policy: { publisher: "trusted-test/v2" },
    handler: integrationAdapterV2,
    dependencySources: { integrationContentHash },
  });

  const requirement = {
    id: "trusted-default",
    adapterId,
    title: "Trusted default-version evidence",
    required: true,
    trustTier: "trusted",
    query: "generic default switch",
    config: {},
  };
  const actor = {
    ownerId: `v03r2-${Date.now()}@example.com`,
    workspaceId: `workspace-v03r2-${Date.now()}`,
    displayName: "V03-R2 Integration",
  };
  const workspace = await createAutomationFromHistoricalInput(actor, {
    name: "Evidence default switch persistence",
    description: "Generic trusted adapter persistence integration",
    scheduleKind: "daily",
    weekdays: [],
    time: "12:00",
    timezone: "UTC",
    holidayPolicy: "run",
    holidays: [],
    model: "gpt-5.6-sol",
    outputTemplate: "report",
    initialPromptInstruction: "Summarize the supplied evidence.",
    initialOutputInstruction: "Return the configured structured result.",
    domain: {
      kind: "user_defined",
      packId: "generic",
      name: "Trusted adapter test domain",
      memorySchemaMode: "schemaless",
      dataRequirements: ["trusted_default_evidence"],
      evidenceRequirements: [requirement],
      validationRules: [],
      feedbackMappings: [],
    },
    initialMemoryRecords: [],
    activate: true,
  });
  const automationId = workspace.automation.id;
  const d1 = getD1();

  async function lineage(runId) {
    const row = await d1.prepare(
      `SELECT run.id AS run_id, run.status AS run_status,
              intent.id AS intent_id,
              intent.evidence_requirements_json AS intent_requirements,
              intent.evidence_adapter_refs_json AS intent_refs,
              intent.evidence_items_json AS intent_items,
              snapshot.items_json AS snapshot_items,
              checkpoint.evidence_requirements_json AS checkpoint_requirements,
              checkpoint.evidence_adapter_refs_json AS checkpoint_refs
       FROM execution_runs AS run
       LEFT JOIN run_intents AS intent ON intent.id=run.run_intent_id
       JOIN evidence_snapshots AS snapshot ON snapshot.run_id=run.id
       JOIN execution_checkpoints AS checkpoint ON checkpoint.run_id=run.id
       WHERE run.id=?`,
    ).bind(runId).first();
    assert.ok(row, `Missing persisted lineage for ${runId}`);
    return row;
  }

  function assertExactVersion(row, version, requireIntent) {
    const checkpointRefs = JSON.parse(row.checkpoint_refs);
    assert.equal(checkpointRefs.length, 1);
    assert.equal(checkpointRefs[0].adapterId, adapterId);
    assert.equal(checkpointRefs[0].version, version);
    const snapshotItems = JSON.parse(row.snapshot_items);
    assert.ok(snapshotItems.length > 0);
    assert.ok(snapshotItems.every((item) => (
      item.adapterRef.adapterId === adapterId
      && item.adapterRef.version === version
      && JSON.stringify(item.adapterRef) === JSON.stringify(checkpointRefs[0])
    )));
    if (requireIntent) {
      assert.ok(row.intent_id);
      assert.equal(row.intent_refs, row.checkpoint_refs);
      assert.equal(row.intent_items, row.snapshot_items);
      assert.equal(row.intent_requirements, row.checkpoint_requirements);
    }
    return checkpointRefs[0];
  }

  const sourceRun = await runNow(actor, automationId, { phase: "before-switch" }, "v03r2-source-v2");
  const sourceBefore = await lineage(sourceRun.id);
  const sourceRef = assertExactVersion(sourceBefore, "v2", true);
  assert.deepEqual((await resolveEvidenceAdapterRefs([requirement]))[0], sourceRef);

  evidenceAdapterRegistry.register({
    id: adapterId,
    version: "v10",
    defaultVersion: "v2",
    configSchema,
    outputSchema,
    trustPolicy,
    policy: { publisher: "trusted-test/v10" },
    handler: integrationAdapterV10,
    dependencySources: { integrationContentHash },
  });
  assert.equal(evidenceAdapterRegistry.resolve(adapterId).version, "v2");
  const nonDefaultRun = await runNow(actor, automationId, { phase: "v10-registered" }, "v03r2-non-default-v2");
  assert.deepEqual(assertExactVersion(await lineage(nonDefaultRun.id), "v2", true), sourceRef);

  evidenceAdapterRegistry.setDefaultVersion(adapterId, "v10");
  assert.equal(evidenceAdapterRegistry.resolve(adapterId).version, "v10");
  const newRun = await runNow(actor, automationId, { phase: "after-switch" }, "v03r2-legacy-stable-v2");
  const newRef = assertExactVersion(await lineage(newRun.id), "v2", true);
  assert.deepEqual(newRef, sourceRef);

  const refreshed = await replayRun(actor, sourceRun.id, {
    mode: "refresh_evidence",
    name: "V03-R2 refresh after default switch",
  });
  assert.deepEqual(assertExactVersion(await lineage(refreshed.run.id), "v2", false), newRef);

  const sameEvidence = await replayRun(actor, sourceRun.id, {
    mode: "same_evidence",
    name: "V03-R2 exact v2 replay after default switch",
  });
  const sameEvidenceLineage = await lineage(sameEvidence.run.id);
  assert.deepEqual(assertExactVersion(sameEvidenceLineage, "v2", false), sourceRef);
  assert.equal(sameEvidenceLineage.snapshot_items, sourceBefore.snapshot_items);
  assert.equal(sameEvidenceLineage.checkpoint_refs, sourceBefore.checkpoint_refs);
  assert.equal(sameEvidenceLineage.checkpoint_requirements, sourceBefore.checkpoint_requirements);

  const sourceAfter = await lineage(sourceRun.id);
  assert.equal(sourceAfter.intent_requirements, sourceBefore.intent_requirements);
  assert.equal(sourceAfter.intent_refs, sourceBefore.intent_refs);
  assert.equal(sourceAfter.intent_items, sourceBefore.intent_items);
  assert.equal(sourceAfter.snapshot_items, sourceBefore.snapshot_items);
  assert.equal(sourceAfter.checkpoint_requirements, sourceBefore.checkpoint_requirements);
  assert.equal(sourceAfter.checkpoint_refs, sourceBefore.checkpoint_refs);
  assert.equal(database.prepare("PRAGMA foreign_key_check").all().length, 0);

  console.log(JSON.stringify({
    manifestDigest: manifest.manifestDigest,
    epochState: migrated.kind,
    migrationTransitionCount: plan.transitions.length,
    migrationReceiptCount: migrated.projection.receipts.length,
    migrationDbIdentifierBound: migrated.dbIdentifier === snapshot.dbIdentifier,
    epochForeignKeyViolations: epochSnapshot.foreignKeyViolations,
    sourceVersion: sourceRef.version,
    registeredNonDefaultVersion: "v10",
    defaultAfterSwitch: evidenceAdapterRegistry.resolve(adapterId).version,
    newVersion: newRef.version,
    sameEvidenceBytesPreserved: sameEvidenceLineage.snapshot_items === sourceBefore.snapshot_items,
  }));
} finally {
  database?.close();
  await rm(testRoot, { recursive: true, force: true });
}

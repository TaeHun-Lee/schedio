import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  MANIFEST_SELF_TOKEN,
  canonicalJson,
  manifestDigest,
  orderedFileDigest,
  receiptContractHash,
  sha256,
} from "../scripts/migration-epoch/canonical.mjs";
import {
  classifyMigrationState,
  createMigrationPlan,
  inspectProjection,
  loadAndVerifyManifest,
} from "../scripts/migration-epoch/planner.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifestPath = path.join(root, "migrations/manifests/epoch-0002.json");
const previousManifestPath = path.join(root, "migrations/manifests/epoch-0001.json");
const generatorPath = path.join(root, "scripts/migration-epoch/generate-epoch-0002.mjs");
const previousGeneratorPath = path.join(root, "scripts/migration-epoch/generate-epoch-0001.mjs");
const sealedPaths = [
  "migrations/epoch-0001/bootstrap/1000_epoch_0001_baseline.sql",
  "migrations/epoch-0001/adopt-legacy/1001_epoch_0001_legacy_split.sql",
  "migrations/epoch-0001/meta/_journal.json",
  "migrations/manifests/epoch-0001.json",
  "migrations/epoch-0001/forward/1100_prompt_version_governance.sql",
  "migrations/epoch-0001/forward/1101_publication_pipeline_lineage.sql",
  "migrations/epoch-0002/forward/1200_domain_publication_evaluator_authority.sql",
  "migrations/manifests/epoch-0002.json",
];

test("epoch-0002 manifest is canonical, self-sealed, and pins its sealed predecessor", () => {
  const bytes = readFileSync(manifestPath);
  const manifest = loadAndVerifyManifest();
  assert.equal(bytes.toString("utf8"), `${canonicalJson(manifest)}\n`);
  assert.equal(manifestDigest(manifest), manifest.manifestDigest);
  assert.equal(manifest.manifestDigestNormalizationToken, MANIFEST_SELF_TOKEN);
  assert.equal(manifest.legacy.files.length, 30);
  assert.equal(manifest.legacy.snapshots.length, 30);
  assert.deepEqual(manifest.previousEpoch, {
    epochId: "epoch-0001",
    manifestDigest: JSON.parse(readFileSync(previousManifestPath, "utf8")).manifestDigest,
    manifestBytesSha256: sha256(readFileSync(previousManifestPath)),
  });

  const sqlEntries = manifest.legacy.files.map(({ name }) => ({
    name,
    bytesSha256: sha256(readFileSync(path.join(root, "drizzle", name))),
  }));
  const snapshotEntries = manifest.legacy.snapshots.map(({ name }) => ({
    name,
    bytesSha256: sha256(readFileSync(path.join(root, "drizzle/meta", name))),
  }));
  assert.deepEqual(sqlEntries, manifest.legacy.files);
  assert.deepEqual(snapshotEntries, manifest.legacy.snapshots);
  assert.equal(orderedFileDigest(sqlEntries), manifest.legacy.orderedSqlSha256);
  assert.equal(orderedFileDigest(snapshotEntries), manifest.legacy.orderedSnapshotSha256);
  assert.equal(
    sha256(readFileSync(path.join(root, "drizzle/meta/_journal.json"))),
    manifest.legacy.journalSha256,
  );

  for (const branch of ["bootstrap", "adoptLegacy", "forward"]) {
    for (const entry of manifest.branches[branch]) {
      assert.equal(
        sha256(readFileSync(path.join(root, manifest.migrationRoots[entry.name], entry.name))),
        entry.bytesSha256,
      );
    }
  }
});

test("receipt projection token breaks the digest cycle without accepting an actual digest forgery", () => {
  const manifest = loadAndVerifyManifest();
  const projected = manifest.receiptProjections.fresh[0];
  assert.equal(projected.manifestDigest, MANIFEST_SELF_TOKEN);
  assert.equal(receiptContractHash(projected), projected.stateContractHash);

  const actual = { ...projected, manifestDigest: manifest.previousEpoch.manifestDigest };
  assert.equal(inspectProjection({ schemaRows: [], ledger: [], receipts: [actual] }, manifest).receiptChainValid, true);
  const forgedActual = { ...actual, manifestDigest: `sha256:${"0".repeat(64)}` };
  assert.equal(inspectProjection({ schemaRows: [], ledger: [], receipts: [forgedActual] }, manifest).receiptChainValid, false);

  const forgedTokenContract = { ...manifest, manifestDigestNormalizationToken: "different-token" };
  assert.notEqual(manifestDigest(forgedTokenContract), manifest.manifestDigest);
  const forgedPayload = { ...manifest, manifestDigest: `sha256:${"0".repeat(64)}` };
  assert.notEqual(manifestDigest(forgedPayload), forgedPayload.manifestDigest);
});

test("generator defaults to byte-for-byte check and refuses to overwrite a sealed epoch", () => {
  const before = new Map(sealedPaths.map((name) => [name, readFileSync(path.join(root, name))]));
  const check = spawnSync(process.execPath, [generatorPath], { cwd: root, encoding: "utf8" });
  assert.equal(check.status, 0, check.stderr || check.stdout);
  assert.match(check.stdout, /"mode": "--check"/);
  const previousCheck = spawnSync(process.execPath, [previousGeneratorPath], { cwd: root, encoding: "utf8" });
  assert.equal(previousCheck.status, 0, previousCheck.stderr || previousCheck.stdout);

  const reseal = spawnSync(process.execPath, [generatorPath, "--seal-new-epoch"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.notEqual(reseal.status, 0);
  assert.match(reseal.stderr, /already sealed; create a new epoch instead/);
  for (const [name, expected] of before) {
    assert.deepEqual(readFileSync(path.join(root, name)), expected, name);
  }
});

test("manifest pins complete state inventory and source provenance", () => {
  const manifest = loadAndVerifyManifest();
  assert.deepEqual(
    [manifest.triggerInventories.legacyComplete.count, manifest.triggerInventories.epochEntry.count,
      manifest.triggerInventories.after1100.count, manifest.triggerInventories.after1101.count,
      manifest.triggerInventories.after1200.count],
    [50, 55, 59, 66, 69],
  );
  assert.equal(manifest.manualTriggers.length, 50);
  assert.ok(manifest.manualTriggers.every((entry) => entry.source !== "unknown"));
  for (const branch of ["fresh", "legacy"]) {
    assert.deepEqual(manifest.states[branch].map(({ triggerCount }) => triggerCount), [55, 59, 66, 69]);
    assert.deepEqual(manifest.states[branch].map(({ receiptCount }) => receiptCount), [1, 2, 3, 4]);
    assert.ok(manifest.states[branch].every((state) => state.ledgerNames.length === state.receiptCount
      + (branch === "legacy" ? 30 : 0)));
  }
  assert.equal(manifest.generatedFrom.generator, "scripts/migration-epoch/generate-epoch-0002.mjs");
});

test("a managed D1 legacy schema-load failure is an unknown zero-transition nonclaim", () => {
  const manifest = loadAndVerifyManifest();
  const snapshot = {
    dbIdentifier: "d1:legacy-unreadable",
    schemaRows: [],
    ledger: [],
    receipts: [],
    foreignKeyViolations: null,
    rowCounts: {},
    inspectionError: "malformed database schema: Expression tree is too large (maximum depth 100)",
  };
  const state = classifyMigrationState(snapshot, manifest);
  assert.equal(state.kind, "unknown");
  const plan = createMigrationPlan(snapshot, manifest, {
    backup: {
      targetDbIdentifier: snapshot.dbIdentifier,
      sha256: "f".repeat(64),
      expiresAt: "2026-07-30T12:00:00.000Z",
    },
    issuedAt: "2026-07-30T10:00:00.000Z",
    expiresAt: "2026-07-30T11:00:00.000Z",
  });
  assert.equal(plan.blockedReason, "unknown");
  assert.deepEqual(plan.transitions, []);
});

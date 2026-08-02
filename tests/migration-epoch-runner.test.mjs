import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  D1_EXPORT_BACKUP_CONTRACT,
  verifyD1ExportBackupRecord,
} from "../scripts/migration-epoch/backup.mjs";
import * as canonical from "../scripts/migration-epoch/canonical.mjs";
import * as epochLib from "../scripts/migration-epoch/epoch-lib.mjs";
import { applyMigrationPlan } from "../scripts/migration-epoch/executor.mjs";
import {
  D1BindingEpochAdapter,
  SqliteEpochAdapter,
  inspectSqliteFile,
} from "../scripts/migration-epoch/inspectors.mjs";
import {
  classifyMigrationState,
  createMigrationPlan,
  loadAndVerifyManifest,
} from "../scripts/migration-epoch/planner.mjs";

const root = process.cwd();
const manifest = loadAndVerifyManifest();

function temporaryDirectory(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "schedio-epoch-runner-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function backupFor(databasePath, dbIdentifier) {
  const now = Date.now();
  return {
    contractVersion: "schedio-test-backup-v1",
    sourceDbIdentifier: dbIdentifier,
    sha256: fs.existsSync(databasePath)
      ? canonical.sha256(fs.readFileSync(databasePath))
      : canonical.sha256(Buffer.alloc(0)),
    bytes: fs.existsSync(databasePath) ? fs.statSync(databasePath).size : 0,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 60 * 60 * 1_000).toISOString(),
  };
}

function planFor(databasePath, dbIdentifier) {
  const snapshot = inspectSqliteFile(databasePath, dbIdentifier);
  const backup = backupFor(databasePath, dbIdentifier);
  const now = Date.now();
  const plan = createMigrationPlan(snapshot, manifest, {
    backup,
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 30 * 60 * 1_000).toISOString(),
  });
  return { backup, plan, snapshot };
}

function legacyDatabase(databasePath, through) {
  const database = new DatabaseSync(databasePath);
  database.exec(`CREATE TABLE d1_migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  for (const entry of manifest.legacy.files.slice(0, through)) {
    database.exec(fs.readFileSync(path.join(root, "drizzle", entry.name), "utf8"));
    database.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(entry.name);
  }
  database.close();
}

test("manifest generation and planner share one canonical function identity", () => {
  assert.equal(epochLib.canonicalJson, canonical.canonicalJson);
  assert.equal(epochLib.receiptProjectionDigest, canonical.receiptProjectionDigest);
  assert.equal(epochLib.schemaDigest instanceof Function, true);
  assert.equal(manifest.projectionContractVersion, canonical.RECEIPT_PROJECTION_CONTRACT_VERSION);
  assert.equal(canonical.manifestDigest(manifest), manifest.manifestDigest);
});

test("classifier distinguishes empty, exact legacy, partial, unknown, and both epoch branches", async (t) => {
  const directory = temporaryDirectory(t);
  const emptyPath = path.join(directory, "empty.sqlite3");
  assert.equal(classifyMigrationState(inspectSqliteFile(emptyPath, "empty"), manifest).kind, "empty");

  const partialPath = path.join(directory, "partial.sqlite3");
  legacyDatabase(partialPath, 25);
  assert.equal(classifyMigrationState(inspectSqliteFile(partialPath, "partial"), manifest).kind, "partial");

  const unknownPath = path.join(directory, "unknown.sqlite3");
  const unknown = new DatabaseSync(unknownPath);
  unknown.exec("CREATE TABLE rogue (id TEXT PRIMARY KEY)");
  unknown.close();
  assert.equal(classifyMigrationState(inspectSqliteFile(unknownPath, "unknown"), manifest).kind, "unknown");

  const legacyPath = path.join(directory, "legacy.sqlite3");
  legacyDatabase(legacyPath, 30);
  assert.equal(classifyMigrationState(inspectSqliteFile(legacyPath, "legacy"), manifest).kind, "exact_legacy_complete");

  for (const [databasePath, dbIdentifier, expectedBranch] of [
    [emptyPath, "empty", "fresh"],
    [legacyPath, "legacy", "legacy"],
  ]) {
    const { backup, plan } = planFor(databasePath, dbIdentifier);
    const final = await applyMigrationPlan({
      adapter: new SqliteEpochAdapter(databasePath, dbIdentifier),
      manifest,
      plan,
      approvePlan: plan.planDigest,
      backup,
    });
    assert.equal(final.kind, "epoch_current");
    assert.equal(final.branch, expectedBranch);
    assert.deepEqual(final.projection.receipts.map((receipt) => receipt.manifestDigest), [
      manifest.previousEpoch.manifestDigest,
      manifest.previousEpoch.manifestDigest,
      manifest.previousEpoch.manifestDigest,
      manifest.manifestDigest,
    ]);
  }
});

test("an exact epoch-0001-current prefix plans only forward-only 1200 and converges", async (t) => {
  const directory = temporaryDirectory(t);
  const databasePath = path.join(directory, "epoch-0001-current.sqlite3");
  const dbIdentifier = "epoch-0001-current";
  const initial = planFor(databasePath, dbIdentifier);
  const prefixPayload = {
    ...initial.plan,
    transitions: initial.plan.transitions.slice(0, 3),
  };
  delete prefixPayload.planDigest;
  const prefixPlan = {
    ...prefixPayload,
    planDigest: canonical.sha256Canonical(prefixPayload),
  };
  const prefix = await applyMigrationPlan({
    adapter: new SqliteEpochAdapter(databasePath, dbIdentifier),
    manifest,
    plan: prefixPlan,
    approvePlan: prefixPlan.planDigest,
    backup: initial.backup,
  });
  assert.equal(prefix.kind, "forward_prefix");
  assert.equal(prefix.phaseIndex, 2);
  assert.equal(prefix.projection.receipts.at(-1).epochId, "epoch-0001");

  const next = planFor(databasePath, dbIdentifier);
  assert.deepEqual(next.plan.transitions.map(({ migration }) => migration.name), [
    "1200_domain_publication_evaluator_authority.sql",
  ]);
  const final = await applyMigrationPlan({
    adapter: new SqliteEpochAdapter(databasePath, dbIdentifier),
    manifest,
    plan: next.plan,
    approvePlan: next.plan.planDigest,
    backup: next.backup,
  });
  assert.equal(final.kind, "epoch_current");
  assert.equal(final.projection.receipts.at(-1).epochId, "epoch-0002");
});

test("partial and unknown plans are zero-write and exact approval is mandatory", async (t) => {
  const directory = temporaryDirectory(t);
  for (const fixture of ["partial", "unknown"]) {
    const databasePath = path.join(directory, `${fixture}.sqlite3`);
    if (fixture === "partial") legacyDatabase(databasePath, 25);
    else {
      const database = new DatabaseSync(databasePath);
      database.exec("CREATE TABLE rogue (id INTEGER)");
      database.close();
    }
    const before = fs.readFileSync(databasePath);
    const { backup, plan } = planFor(databasePath, fixture);
    assert.equal(plan.blockedReason, fixture);
    assert.deepEqual(plan.transitions, []);
    await assert.rejects(applyMigrationPlan({
      adapter: new SqliteEpochAdapter(databasePath, fixture),
      manifest,
      plan,
      approvePlan: plan.planDigest,
      backup,
    }), /blocked/);
    assert.deepEqual(fs.readFileSync(databasePath), before);
  }

  const emptyPath = path.join(directory, "approval.sqlite3");
  const { backup, plan } = planFor(emptyPath, "approval");
  await assert.rejects(applyMigrationPlan({
    adapter: new SqliteEpochAdapter(emptyPath, "approval"),
    manifest,
    plan,
    backup,
  }), /approve-plan/);
  assert.equal(fs.existsSync(emptyPath), false);
});

test("expired, backup-mismatched, database-mismatched, and stale plans are zero-write", async (t) => {
  const directory = temporaryDirectory(t);

  const expiredPath = path.join(directory, "expired.sqlite3");
  const expired = planFor(expiredPath, "expired");
  await assert.rejects(applyMigrationPlan({
    adapter: new SqliteEpochAdapter(expiredPath, "expired"),
    manifest,
    plan: expired.plan,
    approvePlan: expired.plan.planDigest,
    backup: expired.backup,
    now: new Date(Date.parse(expired.plan.expiresAt) + 1).toISOString(),
  }), /expired/);
  assert.equal(fs.existsSync(expiredPath), false);

  const backupPath = path.join(directory, "backup.sqlite3");
  const backupMismatch = planFor(backupPath, "backup");
  await assert.rejects(applyMigrationPlan({
    adapter: new SqliteEpochAdapter(backupPath, "backup"),
    manifest,
    plan: backupMismatch.plan,
    approvePlan: backupMismatch.plan.planDigest,
    backup: { ...backupMismatch.backup, sha256: "f".repeat(64) },
  }), /Backup identity/);
  assert.equal(fs.existsSync(backupPath), false);

  const identityPath = path.join(directory, "identity.sqlite3");
  const identityMismatch = planFor(identityPath, "planned-database");
  await assert.rejects(applyMigrationPlan({
    adapter: new SqliteEpochAdapter(identityPath, "different-database"),
    manifest,
    plan: identityMismatch.plan,
    approvePlan: identityMismatch.plan.planDigest,
    backup: identityMismatch.backup,
  }), /Database identity/);
  assert.equal(fs.existsSync(identityPath), false);

  const stalePath = path.join(directory, "stale.sqlite3");
  const stale = planFor(stalePath, "stale");
  const changed = new DatabaseSync(stalePath);
  changed.exec("CREATE TABLE out_of_band_change (id INTEGER PRIMARY KEY)");
  changed.close();
  const bytesBeforeApply = fs.readFileSync(stalePath);
  await assert.rejects(applyMigrationPlan({
    adapter: new SqliteEpochAdapter(stalePath, "stale"),
    manifest,
    plan: stale.plan,
    approvePlan: stale.plan.planDigest,
    backup: stale.backup,
  }), /not writable|not the approved plan prefix/);
  assert.deepEqual(fs.readFileSync(stalePath), bytesBeforeApply);
});

test("commit-response crash resumes only from an exact approved prefix", async (t) => {
  const directory = temporaryDirectory(t);
  const databasePath = path.join(directory, "resume.sqlite3");
  const dbIdentifier = "resume";
  const { backup, plan } = planFor(databasePath, dbIdentifier);
  let injected = false;
  const crashing = new SqliteEpochAdapter(databasePath, dbIdentifier, (point) => {
    if (!injected && point === "after_commit") {
      injected = true;
      throw new Error("simulated response loss");
    }
  });
  await assert.rejects(applyMigrationPlan({
    adapter: crashing,
    manifest,
    plan,
    approvePlan: plan.planDigest,
    backup,
  }), /simulated response loss/);
  const interrupted = classifyMigrationState(inspectSqliteFile(databasePath, dbIdentifier), manifest);
  assert.equal(interrupted.kind, "epoch_entry");

  let prefixCrash = false;
  await assert.rejects(applyMigrationPlan({
    adapter: new SqliteEpochAdapter(databasePath, dbIdentifier, (point) => {
      if (!prefixCrash && point === "after_commit") {
        prefixCrash = true;
        throw new Error("simulated forward response loss");
      }
    }),
    manifest,
    plan,
    approvePlan: plan.planDigest,
    backup,
    resume: true,
  }), /simulated forward response loss/);
  assert.equal(
    classifyMigrationState(inspectSqliteFile(databasePath, dbIdentifier), manifest).kind,
    "forward_prefix",
  );

  const final = await applyMigrationPlan({
    adapter: new SqliteEpochAdapter(databasePath, dbIdentifier),
    manifest,
    plan,
    approvePlan: plan.planDigest,
    backup,
    resume: true,
  });
  assert.equal(final.kind, "epoch_current");

  const database = new DatabaseSync(databasePath);
  database.exec("DROP TRIGGER schedio_migration_epochs_no_delete; DELETE FROM schedio_migration_epochs WHERE phase_index=2");
  database.close();
  assert.equal(classifyMigrationState(inspectSqliteFile(databasePath, dbIdentifier), manifest).kind, "unknown");
  await assert.rejects(applyMigrationPlan({
    adapter: new SqliteEpochAdapter(databasePath, dbIdentifier),
    manifest,
    plan,
    approvePlan: plan.planDigest,
    backup,
    resume: true,
  }), /not writable/);
});

test("every unit fault boundary yields only the prior or committed exact prefix and resumes", async (t) => {
  const directory = temporaryDirectory(t);
  const preCommit = [
    "before_schema",
    "mid_schema",
    "after_schema",
    "before_ledger",
    "after_ledger",
    "before_receipt",
    "after_receipt",
    "before_commit",
  ];
  const postCommit = ["after_commit", "before_response"];
  for (const point of [...preCommit, ...postCommit]) {
    const databasePath = path.join(directory, `${point}.sqlite3`);
    const dbIdentifier = `fault:${point}`;
    const { backup, plan } = planFor(databasePath, dbIdentifier);
    let injected = false;
    await assert.rejects(applyMigrationPlan({
      adapter: new SqliteEpochAdapter(databasePath, dbIdentifier, (observed) => {
        if (!injected && observed === point) {
          injected = true;
          throw new Error(`fault:${point}`);
        }
      }),
      manifest,
      plan,
      approvePlan: plan.planDigest,
      backup,
    }), new RegExp(`fault:${point}`));
    const interrupted = classifyMigrationState(inspectSqliteFile(databasePath, dbIdentifier), manifest);
    assert.equal(interrupted.kind, preCommit.includes(point) ? "empty" : "epoch_entry", point);
    const final = await applyMigrationPlan({
      adapter: new SqliteEpochAdapter(databasePath, dbIdentifier),
      manifest,
      plan,
      approvePlan: plan.planDigest,
      backup,
      resume: true,
    });
    assert.equal(final.kind, "epoch_current", point);
  }
});

test("D1 adapter submits schema, ledger, and receipt in one authoritative batch", async () => {
  class Statement {
    constructor(sql) { this.sql = sql; this.bindings = []; }
    bind(...bindings) { this.bindings = bindings; return this; }
  }
  const batches = [];
  const database = {
    prepare: (sql) => new Statement(sql),
    batch: async (statements) => { batches.push(statements); return []; },
  };
  const adapter = new D1BindingEpochAdapter(database, "d1:test");
  await adapter.executeAtomicUnit({
    migrationSql: "CREATE TABLE sample (id TEXT); CREATE INDEX sample_id ON sample(id);",
    ledgerName: "1100_sample.sql",
    receipt: {
      epochId: "epoch-0001",
      branch: "fresh",
      phaseIndex: 1,
      phaseName: "1100_sample.sql",
      manifestDigest: manifest.manifestDigest,
      sourceKind: "fresh",
      sourceSchemaDigest: "a".repeat(64),
      stateSchemaDigest: "b".repeat(64),
      stateLedgerDigest: "c".repeat(64),
      stateContractHash: "d".repeat(64),
      previousContractHash: "e".repeat(64),
      toolContractVersion: canonical.TOOL_CONTRACT_VERSION,
    },
    appliedAt: "2030-01-01T00:00:00.000Z",
  });
  assert.equal(batches.length, 1);
  assert.equal(batches[0].some((statement) => statement.sql.startsWith("CREATE TABLE sample")), true);
  assert.equal(batches[0].some((statement) => statement.sql.startsWith("INSERT INTO d1_migrations")), true);
  assert.equal(batches[0].some((statement) => statement.sql.startsWith("INSERT INTO schedio_migration_epochs")), true);
});

test("D1 export backup records prove exact approved artifact bytes and identity", (t) => {
  const directory = temporaryDirectory(t);
  const backupRoot = path.join(directory, "backups");
  fs.mkdirSync(backupRoot);
  const artifactPath = path.join(backupRoot, "remote-export.sql");
  fs.writeFileSync(artifactPath, "-- exact D1 export\n", "utf8");
  const dbIdentifier = "d1:00000000-0000-4000-8000-000000000123:remote";
  const now = "2030-01-01T00:00:00.000Z";
  const record = {
    contractVersion: D1_EXPORT_BACKUP_CONTRACT,
    artifactPath,
    sourceDbIdentifier: dbIdentifier,
    targetDbIdentifier: dbIdentifier,
    sha256: canonical.sha256(fs.readFileSync(artifactPath)),
    bytes: fs.statSync(artifactPath).size,
    createdAt: "2029-12-31T23:59:00.000Z",
    expiresAt: "2030-01-01T01:00:00.000Z",
  };
  assert.deepEqual(
    verifyD1ExportBackupRecord(record, { dbIdentifier, backupRoot, now }),
    record,
  );

  const rejected = [
    { ...record, artifactPath: path.join(backupRoot, "missing.sql") },
    { ...record, bytes: record.bytes + 1 },
    { ...record, sha256: "f".repeat(64) },
    { ...record, sourceDbIdentifier: `${dbIdentifier}:forged` },
    { ...record, targetDbIdentifier: `${dbIdentifier}:forged` },
    { ...record, expiresAt: "2029-12-31T23:59:59.000Z" },
  ];
  const outsidePath = path.join(directory, "outside.sql");
  fs.copyFileSync(artifactPath, outsidePath);
  rejected.push({ ...record, artifactPath: outsidePath });
  for (const candidate of rejected) {
    assert.throws(() => verifyD1ExportBackupRecord(
      candidate,
      { dbIdentifier, backupRoot, now },
    ));
  }

  fs.appendFileSync(artifactPath, "-- changed\n", "utf8");
  assert.throws(() => verifyD1ExportBackupRecord(record, { dbIdentifier, backupRoot, now }), /bytes/);
});

test("runner and packaging surfaces never bypass the planner with raw migration apply", () => {
  const files = [
    "package.json",
    "playwright.config.ts",
    "playwright.it-trend.config.ts",
    "vite.config.ts",
    "tests/wrangler.restore.jsonc",
    "scripts/self-host-migrate.mjs",
  ];
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    assert.doesNotMatch(source, /d1\s+migrations\s+apply/);
    assert.doesNotMatch(source, /migrations_dir["']?\s*:\s*["'](?:\.\.\/)?drizzle["']/);
  }
  assert.match(fs.readFileSync(path.join(root, "drizzle.config.ts"), "utf8"), /migrations\/epoch-0002\/forward/);
  assert.match(fs.readFileSync(path.join(root, "build/sites-vite-plugin.ts"), "utf8"), /verifyPackagedMigrations/);
  assert.match(fs.readFileSync(path.join(root, "scripts/migration-epoch/inspectors.mjs"), "utf8"), /await this\.database\.batch/);
});

test("self-host runner requires stop, backup, exact plan approval, and explicit activation", (t) => {
  const stateDirectory = temporaryDirectory(t);
  const sourceDatabasePath = path.join(stateDirectory, "source.sqlite3");
  const sourceDatabase = new DatabaseSync(sourceDatabasePath);
  sourceDatabase.close();
  const sourceHash = canonical.sha256(fs.readFileSync(sourceDatabasePath));
  const environment = {
    ...process.env,
    SCHEDIO_SELFHOST_STATE_DIR: stateDirectory,
    SCHEDIO_SQLITE_PATH: sourceDatabasePath,
  };
  const run = (...arguments_) => spawnSync(
    process.execPath,
    [path.join(root, "scripts", "self-host-migrate.mjs"), ...arguments_],
    { cwd: root, env: environment, encoding: "utf8" },
  );
  assert.notEqual(run("backup").status, 0);
  assert.equal(run("backup", "--service-stopped").status, 0);
  assert.equal(canonical.sha256(fs.readFileSync(sourceDatabasePath)), sourceHash);
  const backupRecordPath = path.join(stateDirectory, "migration-backup.json");
  const originalBackup = JSON.parse(fs.readFileSync(backupRecordPath, "utf8"));
  const writeBackup = (record) => fs.writeFileSync(
    backupRecordPath,
    `${JSON.stringify(record, null, 2)}\n`,
    "utf8",
  );
  const outsideDirectory = temporaryDirectory(t);
  const outsideDatabasePath = path.join(outsideDirectory, "outside.sqlite3");
  fs.copyFileSync(originalBackup.candidatePath, outsideDatabasePath);
  const outsideArtifactPath = path.join(outsideDirectory, "database.sqlite3");
  fs.copyFileSync(originalBackup.files[0].path, outsideArtifactPath);
  for (const forged of [
    {
      ...originalBackup,
      candidatePath: outsideDatabasePath,
      targetDbIdentifier: `self-host:${outsideDatabasePath}`,
    },
    {
      ...originalBackup,
      sourcePath: outsideDatabasePath,
      sourceDbIdentifier: `self-host:${outsideDatabasePath}`,
    },
    {
      ...originalBackup,
      files: originalBackup.files.map((file, index) => (
        index === 0 ? { ...file, path: outsideArtifactPath } : file
      )),
    },
    { ...originalBackup, bytes: originalBackup.bytes + 1 },
    { ...originalBackup, candidateInitialSha256: "f".repeat(64) },
    { ...originalBackup, expiresAt: "2000-01-01T00:00:00.000Z" },
  ]) {
    writeBackup(forged);
    assert.notEqual(run("plan").status, 0);
  }
  writeBackup(originalBackup);
  const planned = run("plan");
  assert.equal(planned.status, 0, planned.stderr);
  const plan = JSON.parse(planned.stdout);
  const planPath = path.join(stateDirectory, "migration-plan.json");
  const forgedPlan = structuredClone(plan);
  forgedPlan.dbIdentifier = `self-host:${outsideDatabasePath}`;
  const forgedPayload = { ...forgedPlan };
  delete forgedPayload.planDigest;
  forgedPlan.planDigest = canonical.sha256Canonical(forgedPayload);
  fs.writeFileSync(planPath, `${JSON.stringify(forgedPlan, null, 2)}\n`, "utf8");
  assert.notEqual(run(
    "apply",
    "--service-stopped",
    "--approve-plan",
    forgedPlan.planDigest,
  ).status, 0);
  fs.writeFileSync(planPath, `${JSON.stringify(plan, null, 2)}\n`, "utf8");
  assert.notEqual(run("apply", "--service-stopped").status, 0);
  const applied = run("apply", "--service-stopped", "--approve-plan", plan.planDigest);
  assert.equal(applied.status, 0, applied.stderr);
  assert.notEqual(run("activate", "--service-stopped", "--approve-plan", "forged").status, 0);
  const activated = run("activate", "--service-stopped", "--approve-plan", plan.planDigest);
  assert.equal(activated.status, 0, activated.stderr);
  assert.equal(canonical.sha256(fs.readFileSync(sourceDatabasePath)), sourceHash);
  const pointer = JSON.parse(fs.readFileSync(path.join(stateDirectory, "active-database.json"), "utf8"));
  assert.equal(pointer.planDigest, plan.planDigest);
  assert.equal(classifyMigrationState(
    inspectSqliteFile(pointer.databasePath, `self-host:${pointer.databasePath}`),
    manifest,
  ).kind, "epoch_current");
  fs.writeFileSync(path.join(stateDirectory, "active-database.json"), `${JSON.stringify({
    ...pointer,
    databasePath: outsideDatabasePath,
    targetDbIdentifier: `self-host:${outsideDatabasePath}`,
  }, null, 2)}\n`, "utf8");
  assert.notEqual(run("inspect").status, 0);
});

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";
import test from "node:test";

const migration = readFileSync(
  new URL("../migrations/epoch-0001/forward/1100_prompt_version_governance.sql", import.meta.url),
  "utf8",
);
const digest = `sha256:${"a".repeat(64)}`;

function createDatabase(file = ":memory:") {
  const database = new DatabaseSync(file);
  database.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    CREATE TABLE automations (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL,
      revision INTEGER NOT NULL
    );
    CREATE TABLE prompt_versions (
      id TEXT PRIMARY KEY,
      automation_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      instruction TEXT NOT NULL,
      output_instruction TEXT NOT NULL,
      change_reason TEXT,
      previous_version_id TEXT,
      created_by TEXT NOT NULL,
      created_by_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (automation_id, version)
    );
    CREATE TABLE operation_events (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      automation_id TEXT,
      run_id TEXT,
      event_type TEXT NOT NULL,
      outcome TEXT NOT NULL,
      duration_ms INTEGER,
      metadata_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    INSERT INTO automations VALUES (
      'automation-1', 'owner-1', 'workspace-1', 'Automation One', 'archived', 7
    );
    INSERT INTO prompt_versions VALUES
      ('prompt-1', 'automation-1', 1, 'instruction v1', 'output v1', 'initial', NULL, 'user', 'legacy', '2026-07-30T00:00:00.000Z'),
      ('prompt-2', 'automation-1', 2, 'instruction v2', 'output v2', 'edit', 'prompt-1', 'user', 'owner-1', '2026-07-30T01:00:00.000Z');
  `);
  database.exec(migration);
  return database;
}

function insertAuthorization(database, overrides = {}) {
  const value = {
    id: "authorization-1",
    automationId: "automation-1",
    ownerId: "owner-1",
    workspaceId: "workspace-1",
    revision: 7,
    ...overrides,
  };
  database.prepare(`
    INSERT INTO automation_erasure_authorizations (
      id, automation_id, owner_id, workspace_id, automation_revision,
      confirmation_name_digest, state, approved_by_id, approved_at,
      consumed_by_id, consumed_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, '2026-07-30T02:00:00.000Z', NULL, NULL)
  `).run(
    value.id,
    value.automationId,
    value.ownerId,
    value.workspaceId,
    value.revision,
    digest,
    value.ownerId,
  );
}

test("1100 installs only the four fixed governance triggers and preserves old prompt reads", () => {
  const database = createDatabase();
  const triggers = database.prepare(`
    SELECT name FROM sqlite_schema
    WHERE type='trigger'
    ORDER BY name
  `).all().map((row) => row.name);
  assert.deepEqual(triggers, [
    "automation_erasure_authorizations_no_delete",
    "automation_erasure_authorizations_state_transition_only",
    "prompt_versions_delete_requires_erasure_authorization",
    "prompt_versions_no_update",
  ]);
  assert.deepEqual(
    database.prepare("SELECT version, instruction FROM prompt_versions ORDER BY version").all()
      .map((row) => ({ ...row })),
    [
      { version: 1, instruction: "instruction v1" },
      { version: 2, instruction: "instruction v2" },
    ],
  );
  assert.throws(
    () => database.exec("UPDATE prompt_versions SET instruction='forged' WHERE id='prompt-1'"),
    /immutable/i,
  );
  assert.throws(
    () => database.exec("DELETE FROM prompt_versions WHERE id='prompt-1'"),
    /requires exact approved/i,
  );
});

test("new prompt versions still append without mutating readable history", () => {
  const database = createDatabase();
  database.exec(`
    INSERT INTO prompt_versions VALUES (
      'prompt-3', 'automation-1', 3, 'instruction v3', 'output v3',
      'restore as new', 'prompt-2', 'user', 'owner-1', '2026-07-30T02:00:00.000Z'
    )
  `);
  assert.deepEqual(
    database.prepare("SELECT version, previous_version_id FROM prompt_versions ORDER BY version").all()
      .map((row) => ({ ...row })),
    [
      { version: 1, previous_version_id: null },
      { version: 2, previous_version_id: "prompt-1" },
      { version: 3, previous_version_id: "prompt-2" },
    ],
  );
});

for (const [label, overrides] of [
  ["wrong owner", { ownerId: "owner-2" }],
  ["wrong workspace", { workspaceId: "workspace-2" }],
  ["stale revision", { revision: 6 }],
]) {
  test(`${label} authorization cannot delete prompt history`, () => {
    const database = createDatabase();
    insertAuthorization(database, overrides);
    assert.throws(
      () => database.exec("DELETE FROM prompt_versions WHERE automation_id='automation-1'"),
      /requires exact approved/i,
    );
    assert.equal(database.prepare("SELECT count(*) AS count FROM prompt_versions").get().count, 2);
  });
}

test("authorization is append-only and permits exactly one approved-to-consumed transition", () => {
  const database = createDatabase();
  insertAuthorization(database);
  assert.throws(
    () => database.exec("UPDATE automation_erasure_authorizations SET approved_by_id='forged'"),
    /approved to consumed/i,
  );
  database.exec(`
    UPDATE automation_erasure_authorizations
    SET state='consumed', consumed_by_id='owner-1', consumed_at='2026-07-30T02:01:00.000Z'
    WHERE id='authorization-1'
  `);
  assert.throws(
    () => database.exec("UPDATE automation_erasure_authorizations SET consumed_at='2026-07-30T02:02:00.000Z'"),
    /approved to consumed/i,
  );
  assert.throws(
    () => database.exec("DELETE FROM automation_erasure_authorizations"),
    /append-only/i,
  );
});

test("exact authorization deletes history, consumes once, and keeps the authorization audit", () => {
  const database = createDatabase();
  insertAuthorization(database);
  database.exec("BEGIN IMMEDIATE");
  database.exec("DELETE FROM prompt_versions WHERE automation_id='automation-1'");
  database.exec(`
    UPDATE automation_erasure_authorizations
    SET state='consumed', consumed_by_id='owner-1', consumed_at='2026-07-30T02:01:00.000Z'
    WHERE id='authorization-1' AND state='approved'
  `);
  database.exec("DELETE FROM automations WHERE id='automation-1'");
  database.exec("COMMIT");
  assert.equal(database.prepare("SELECT count(*) AS count FROM prompt_versions").get().count, 0);
  assert.deepEqual(
    { ...database.prepare("SELECT state, consumed_by_id FROM automation_erasure_authorizations").get() },
    { state: "consumed", consumed_by_id: "owner-1" },
  );
});

test("a failed erasure transaction rolls prompt deletion and authorization consumption back together", () => {
  const database = createDatabase();
  insertAuthorization(database);
  database.exec("BEGIN IMMEDIATE");
  try {
    database.exec("DELETE FROM prompt_versions WHERE automation_id='automation-1'");
    database.exec(`
      UPDATE automation_erasure_authorizations
      SET state='consumed', consumed_by_id='owner-1', consumed_at='2026-07-30T02:01:00.000Z'
      WHERE id='authorization-1'
    `);
    database.exec("INSERT INTO operation_events (id) VALUES ('invalid')");
    assert.fail("the deliberate NOT NULL failure must abort");
  } catch {
    database.exec("ROLLBACK");
  }
  assert.equal(database.prepare("SELECT count(*) AS count FROM prompt_versions").get().count, 2);
  assert.equal(
    database.prepare("SELECT state FROM automation_erasure_authorizations").get().state,
    "approved",
  );
});

const contenderSource = String.raw`
  const { parentPort, workerData } = require('node:worker_threads');
  const { DatabaseSync } = require('node:sqlite');
  parentPort.once('message', () => {
    const database = new DatabaseSync(workerData.file);
    database.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
    try {
      database.prepare(
        "INSERT INTO automation_erasure_authorizations (id, automation_id, owner_id, workspace_id, automation_revision, confirmation_name_digest, state, approved_by_id, approved_at, consumed_by_id, consumed_at) SELECT ?, id, owner_id, workspace_id, revision, ?, 'approved', owner_id, ?, NULL, NULL FROM automations WHERE id='automation-1' AND owner_id='owner-1' AND workspace_id='workspace-1' AND revision=7 AND status='archived' AND name='Automation One'"
      ).run(workerData.authorizationId, workerData.digest, workerData.now);
      database.prepare(
        "INSERT INTO operation_events (id, workspace_id, owner_id, automation_id, run_id, event_type, outcome, duration_ms, metadata_json, created_at) VALUES (?, (SELECT workspace_id FROM automation_erasure_authorizations WHERE id=? AND state='approved'), (SELECT owner_id FROM automation_erasure_authorizations WHERE id=? AND state='approved'), NULL, NULL, 'automation_deleted', 'success', NULL, '{}', ?)"
      ).run(workerData.operationId, workerData.authorizationId, workerData.authorizationId, workerData.now);
      database.exec("DELETE FROM prompt_versions WHERE automation_id='automation-1'");
      database.prepare("UPDATE automation_erasure_authorizations SET state='consumed', consumed_by_id='owner-1', consumed_at=? WHERE id=? AND state='approved'").run(workerData.now, workerData.authorizationId);
      database.prepare("DELETE FROM automations WHERE id='automation-1' AND EXISTS (SELECT 1 FROM automation_erasure_authorizations WHERE id=? AND state='consumed')").run(workerData.authorizationId);
      database.exec('COMMIT');
      database.close();
      parentPort.postMessage({ success: true });
    } catch (error) {
      database.exec('ROLLBACK');
      database.close();
      parentPort.postMessage({ success: false, error: String(error) });
    }
  });
`;

function runContender(file, suffix) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(contenderSource, {
      eval: true,
      workerData: {
        file,
        authorizationId: `authorization-${suffix}`,
        operationId: `operation-${suffix}`,
        digest,
        now: `2026-07-30T02:0${suffix}:00.000Z`,
      },
    });
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.postMessage("go");
  });
}

test("concurrent erasure contenders serialize to one authorization and one operation event", async () => {
  const directory = mkdtempSync(join(tmpdir(), "schedio-erasure-"));
  const file = join(directory, "governance.sqlite3");
  const database = createDatabase(file);
  database.close();
  try {
    const results = await Promise.all([runContender(file, 1), runContender(file, 2)]);
    assert.equal(results.filter((result) => result.success).length, 1);
    const verification = new DatabaseSync(file);
    assert.equal(
      verification.prepare("SELECT count(*) AS count FROM automation_erasure_authorizations").get().count,
      1,
    );
    assert.equal(verification.prepare("SELECT count(*) AS count FROM operation_events").get().count, 1);
    assert.equal(verification.prepare("SELECT count(*) AS count FROM prompt_versions").get().count, 0);
    verification.close();
  } finally {
    rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test("runtime legacy adoption never mutates PromptVersion creator history", () => {
  const repository = readFileSync(
    new URL("../lib/server/schedioRepository.ts", import.meta.url),
    "utf8",
  );
  const claim = repository.slice(
    repository.indexOf("async function claimLegacyRows"),
    repository.indexOf("export async function assertOwnedAutomation"),
  );
  assert.doesNotMatch(claim, /UPDATE prompt_versions/i);
  assert.match(claim, /UPDATE automations SET owner_id/);
});

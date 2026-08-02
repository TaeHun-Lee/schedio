import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  ACTIVATE_INSERTED_PROMPT_VERSION_SQL,
  INSERT_PROMPT_CHANGE_AUDIT_IF_ACTIVATED_SQL,
  INSERT_PROMPT_VERSION_IF_CURRENT_SQL,
} from "../lib/promptVersionCas.ts";

interface AppendAttempt {
  expectedRevision: number;
  ownerId?: string;
  promptId?: string;
  auditId?: string;
}

function promptDatabase() {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    CREATE TABLE automations (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      revision INTEGER NOT NULL,
      prompt_version INTEGER NOT NULL,
      updated_at TEXT NOT NULL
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
    CREATE TABLE user_updates (
      id TEXT PRIMARY KEY,
      automation_id TEXT NOT NULL,
      run_id TEXT,
      result_item_id TEXT,
      action TEXT NOT NULL,
      value_json TEXT NOT NULL,
      memory_event_id TEXT,
      actor_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    INSERT INTO automations VALUES (
      'automation-1', 'owner-1', 'workspace-1', 7, 1, '2026-07-30T00:00:00.000Z'
    );
    INSERT INTO prompt_versions VALUES (
      'prompt-1', 'automation-1', 1, 'instruction v1', 'output v1',
      'initial', NULL, 'user', 'owner-1', '2026-07-30T00:00:00.000Z'
    );
  `);
  return database;
}

function appendPrompt(database: DatabaseSync, attempt: AppendAttempt) {
  const ownerId = attempt.ownerId ?? "owner-1";
  const promptId = attempt.promptId ?? "prompt-2";
  const auditId = attempt.auditId ?? "audit-2";
  const nextVersion = 2;
  const now = "2026-07-30T01:00:00.000Z";
  database.exec("BEGIN IMMEDIATE");
  try {
    const inserted = database.prepare(INSERT_PROMPT_VERSION_IF_CURRENT_SQL).run(
      promptId,
      nextVersion,
      "instruction v2",
      "output v2",
      "clarify output",
      "user",
      ownerId,
      now,
      "automation-1",
      ownerId,
      "workspace-1",
      attempt.expectedRevision,
      1,
      "prompt-1",
    );
    const activated = database.prepare(ACTIVATE_INSERTED_PROMPT_VERSION_SQL).run(
      nextVersion,
      now,
      "automation-1",
      ownerId,
      "workspace-1",
      attempt.expectedRevision,
      1,
      promptId,
      nextVersion,
      "prompt-1",
    );
    const audited = database.prepare(INSERT_PROMPT_CHANGE_AUDIT_IF_ACTIVATED_SQL).run(
      auditId,
      "prompt_change",
      JSON.stringify({ before: { version: 1 }, after: { version: 2 } }),
      ownerId,
      now,
      promptId,
      nextVersion,
      "prompt-1",
      "automation-1",
      ownerId,
      "workspace-1",
      nextVersion,
      attempt.expectedRevision + 1,
    );
    database.exec("COMMIT");
    return [inserted.changes, activated.changes, audited.changes].map(Number);
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

test("prompt append atomically links the exact prior version, activates vNext, and writes one audit", () => {
  const database = promptDatabase();
  assert.deepEqual(appendPrompt(database, { expectedRevision: 7 }), [1, 1, 1]);

  assert.deepEqual(
    { ...database.prepare(`SELECT revision, prompt_version FROM automations WHERE id='automation-1'`).get() },
    { revision: 8, prompt_version: 2 },
  );
  assert.deepEqual(
    { ...database.prepare(`SELECT version, previous_version_id, output_instruction FROM prompt_versions WHERE id='prompt-2'`).get() },
    { version: 2, previous_version_id: "prompt-1", output_instruction: "output v2" },
  );
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM user_updates").get()?.count, 1);
});

test("an unrelated stale revision leaves no prompt or audit orphan and a current retry succeeds", () => {
  const database = promptDatabase();
  database.exec("UPDATE automations SET revision=8 WHERE id='automation-1'");

  assert.deepEqual(appendPrompt(database, { expectedRevision: 7 }), [0, 0, 0]);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM prompt_versions").get()?.count, 1);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM user_updates").get()?.count, 0);
  assert.deepEqual(
    { ...database.prepare(`SELECT revision, prompt_version FROM automations WHERE id='automation-1'`).get() },
    { revision: 8, prompt_version: 1 },
  );

  assert.deepEqual(appendPrompt(database, { expectedRevision: 8 }), [1, 1, 1]);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM prompt_versions").get()?.count, 2);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM user_updates").get()?.count, 1);
});

test("a different owner cannot insert, activate, or audit a prompt version", () => {
  const database = promptDatabase();
  assert.deepEqual(
    appendPrompt(database, {
      expectedRevision: 7,
      ownerId: "owner-2",
      promptId: "foreign-prompt-2",
      auditId: "foreign-audit-2",
    }),
    [0, 0, 0],
  );
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM prompt_versions").get()?.count, 1);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM user_updates").get()?.count, 0);
});

test("repository and UI wire the guarded result contract and readable instruction/output history", async () => {
  const [repository, route, detail] = await Promise.all([
    readFile(new URL("../lib/server/schedioRepository.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/automations/[id]/prompt-versions/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/AutomationDetailPanel.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(repository, /INSERT_PROMPT_VERSION_IF_CURRENT_SQL/);
  assert.match(repository, /ACTIVATE_INSERTED_PROMPT_VERSION_SQL/);
  assert.match(repository, /INSERT_PROMPT_CHANGE_AUDIT_IF_ACTIVATED_SQL/);
  assert.match(repository, /results\.some\(\(result\) => Number\(result\.meta\.changes \?\? 0\) !== 1\)/);
  assert.match(repository, /assertOwnedAutomation\(actor, automationId\)/);
  assert.match(route, /actorFromRequest\(request\)/);
  assert.match(route, /createPromptVersion\(actor, id/);

  assert.match(detail, /<h4>작업 지시<\/h4>/);
  assert.match(detail, /previous\?\.instruction/);
  assert.match(detail, /version\.instruction/);
  assert.match(detail, /prompt-output-history-v\$\{version\.version\}/);
  assert.match(detail, /<h4>출력 지침<\/h4>/);
  assert.match(detail, /previous\?\.outputInstruction/);
  assert.match(detail, /version\.outputInstruction/);
  assert.match(detail, /version\.changeReason/);
  assert.match(detail, /version\.createdById/);
  assert.match(detail, /version\.createdAt/);
});

test("future intents pin the then-active prompt while queued intents materialize their stored prompt", async () => {
  const execution = await readFile(
    new URL("../lib/server/executionService.ts", import.meta.url),
    "utf8",
  );
  const currentPin = execution.slice(
    execution.indexOf("async function currentPinnedContext"),
    execution.indexOf("function pinnedExecutionModel"),
  );
  const scheduledIntent = execution.slice(
    execution.indexOf("export async function dispatchDueAutomations"),
    execution.indexOf("async function recoverMaterializedScheduleRunIntent"),
  );
  const materialization = execution.slice(
    execution.indexOf("async function materializePendingScheduleRunIntents"),
  );

  assert.match(currentPin, /eq\(promptVersions\.version, automationRow\.promptVersion\)/);
  assert.match(scheduledIntent, /const pinned = await preparePinnedExecution\(/);
  assert.match(scheduledIntent, /pinned\.prompt\.id/);
  assert.match(scheduledIntent, /pinned\.compiledPrompt/);
  assert.match(materialization, /eq\(promptVersions\.id, intent\.promptVersionId\)/);
  assert.match(materialization, /prompt: promptRows\[0\]/);
  assert.match(materialization, /compiledPrompt: intent\.compiledPrompt/);
});

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const testRoot = fs.mkdtempSync(path.join(os.tmpdir(), "schedio-self-host-"));
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.env.SCHEDIO_SQLITE_PATH = path.join(testRoot, "env.sqlite3");
process.env.SCHEDIO_ARTIFACT_DIR = path.join(testRoot, "env-artifacts");

const { NodeD1Database, NodeR2Bucket, codexCliRuntimeInternals, env } = await import(
  "../scripts/node-cloudflare-runtime.mjs"
);

test.after(() => {
  env.DB.database.close();
  fs.rmSync(testRoot, { recursive: true, force: true });
});

test("Codex CLI runtime strips application secrets and disables agent tools", () => {
  const previousSecret = process.env.SCHEDIO_INTERNAL_SECRET;
  process.env.SCHEDIO_INTERNAL_SECRET = "must-not-reach-codex";
  try {
    const childEnvironment = codexCliRuntimeInternals.codexChildEnvironment({
      executable: path.join(testRoot, "bin", "codex"),
      codexHome: path.join(testRoot, "codex-home"),
    });
    assert.equal(childEnvironment.SCHEDIO_INTERNAL_SECRET, undefined);
    assert.equal(childEnvironment.SCHEDIO_EVIDENCE_PROVIDER_CREDENTIALS, undefined);
    assert.equal(childEnvironment.OPENAI_API_KEY, undefined);
    assert.equal(childEnvironment.CODEX_HOME, path.join(testRoot, "codex-home"));
    assert.ok(codexCliRuntimeInternals.hardeningOverrides.includes("features.shell_tool=false"));
    assert.ok(codexCliRuntimeInternals.hardeningOverrides.includes('web_search="disabled"'));
    assert.ok(codexCliRuntimeInternals.hardeningOverrides.includes("features.multi_agent=false"));
    assert.ok(codexCliRuntimeInternals.hardeningOverrides.includes("mcp_servers={}"));
    assert.ok(codexCliRuntimeInternals.hardeningOverrides.includes("apps={}"));
    assert.equal(
      codexCliRuntimeInternals.classifyCodexFailure("401 Unauthorized token_expired"),
      "CODEX_CLI_AUTH_FAILED",
    );
    assert.equal(
      codexCliRuntimeInternals.classifyCodexFailure("429 rate limit"),
      "CODEX_CLI_RATE_LIMITED",
    );

    const args = codexCliRuntimeInternals.codexCliArguments({
      model: "gpt-5.5",
      schemaPath: path.join(testRoot, "schema.json"),
      resultPath: path.join(testRoot, "result.json"),
      workingDirectory: testRoot,
    });
    for (const required of [
      "--strict-config",
      "--ephemeral",
      "--sandbox",
      "read-only",
      "--skip-git-repo-check",
      "--output-schema",
      "--output-last-message",
      "--config",
    ]) assert.ok(args.includes(required), required);
    assert.equal(args.at(-1), "-");
    assert.equal(args.includes("must-not-reach-codex"), false);
  } finally {
    if (previousSecret === undefined) delete process.env.SCHEDIO_INTERNAL_SECRET;
    else process.env.SCHEDIO_INTERNAL_SECRET = previousSecret;
  }
});

test("Codex CLI runtime rejects implicit configuration and bounds auth or result files", async () => {
  const executable = path.join(testRoot, "bin", "codex");
  const codexHome = path.join(testRoot, "source-codex-home");
  assert.deepEqual(codexCliRuntimeInternals.validateCodexCliConfiguration({
    executable,
    codexHome,
    model: "gpt-5.6-sol",
  }), {
    executable: path.normalize(executable),
    sourceCodexHome: path.normalize(codexHome),
    model: "gpt-5.6-sol",
  });
  for (const invalid of [
    { executable: "codex", codexHome, model: "gpt-5.6-sol", code: "CODEX_CLI_PATH_INVALID" },
    { executable, codexHome: ".codex", model: "gpt-5.6-sol", code: "CODEX_CLI_PATH_INVALID" },
    { executable, codexHome, model: "../../unsafe", code: "CODEX_CLI_MODEL_INVALID" },
    { executable, codexHome, model: "", code: "CODEX_CLI_NOT_CONFIGURED" },
  ]) {
    assert.throws(
      () => codexCliRuntimeInternals.validateCodexCliConfiguration(invalid),
      (error) => error?.code === invalid.code,
    );
  }

  const resultPath = path.join(testRoot, "bounded-result.json");
  fs.writeFileSync(resultPath, '{"status":"ok"}', { mode: 0o600 });
  assert.equal((await codexCliRuntimeInternals.readBoundedRegularFile(
    resultPath,
    64,
    "MISSING",
    "INVALID",
  )).toString("utf8"), '{"status":"ok"}');
  fs.writeFileSync(resultPath, "x".repeat(65), { mode: 0o600 });
  await assert.rejects(
    codexCliRuntimeInternals.readBoundedRegularFile(resultPath, 64, "MISSING", "INVALID"),
    (error) => error?.code === "INVALID",
  );
  await assert.rejects(
    codexCliRuntimeInternals.readBoundedRegularFile(`${resultPath}.missing`, 64, "MISSING", "INVALID"),
    (error) => error?.code === "MISSING",
  );
});

test("Codex CLI runtime persists rotated auth across two isolated executions", async () => {
  const codexHome = path.join(testRoot, "rotating-codex-home");
  const sourceAuthPath = path.join(codexHome, "auth.json");
  fs.mkdirSync(codexHome, { recursive: true, mode: 0o700 });
  fs.writeFileSync(sourceAuthPath, JSON.stringify({ refreshToken: "refresh-0" }), { mode: 0o600 });

  const previousPath = process.env.SCHEDIO_CODEX_CLI_PATH;
  const previousHome = process.env.SCHEDIO_CODEX_HOME;
  process.env.SCHEDIO_CODEX_CLI_PATH = process.execPath;
  process.env.SCHEDIO_CODEX_HOME = codexHome;
  const isolatedHomes = [];
  let invocation = 0;
  const runProcess = async ({ args, childEnvironment }) => {
    invocation += 1;
    isolatedHomes.push(path.dirname(childEnvironment.CODEX_HOME));
    const isolatedAuthPath = path.join(childEnvironment.CODEX_HOME, "auth.json");
    assert.deepEqual(JSON.parse(fs.readFileSync(isolatedAuthPath, "utf8")), {
      refreshToken: `refresh-${invocation - 1}`,
    });
    fs.writeFileSync(
      isolatedAuthPath,
      JSON.stringify({ refreshToken: `refresh-${invocation}` }),
      { mode: 0o600 },
    );
    if (invocation === 2) {
      fs.writeFileSync(sourceAuthPath, JSON.stringify({ refreshToken: "external-login" }), {
        mode: 0o600,
      });
    }
    const resultPath = args[args.indexOf("--output-last-message") + 1];
    fs.writeFileSync(resultPath, JSON.stringify({ status: "ok", invocation }), { mode: 0o600 });
  };

  try {
    for (let expectedInvocation = 1; expectedInvocation <= 2; expectedInvocation += 1) {
      const result = await codexCliRuntimeInternals.executeCodexCliOnce({
        model: "gpt-5.6-sol",
        compiledPrompt: "Return JSON.",
        outputSchema: { type: "object" },
        timeoutMs: 5_000,
      }, { runProcess });
      assert.deepEqual(JSON.parse(result.output), { status: "ok", invocation: expectedInvocation });
    }
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(codexHome, ".schedio-auth.json"), "utf8")), {
      refreshToken: "refresh-2",
    });
    assert.deepEqual(JSON.parse(fs.readFileSync(sourceAuthPath, "utf8")), {
      refreshToken: "external-login",
    });
    assert.equal(invocation, 2);
    assert.ok(isolatedHomes.every((executionRoot) => !fs.existsSync(executionRoot)));
    assert.deepEqual(
      fs.readdirSync(codexHome).sort(),
      [".schedio-auth.json", "auth.json"],
    );

    const lease = await codexCliRuntimeInternals.acquireCodexAuthLease(codexHome);
    await assert.rejects(
      codexCliRuntimeInternals.acquireCodexAuthLease(codexHome),
      (error) => error?.code === "CODEX_CLI_AUTH_LOCKED",
    );
    await lease.release();
    assert.equal(fs.existsSync(path.join(codexHome, ".schedio-auth.lock")), false);
  } finally {
    if (previousPath === undefined) delete process.env.SCHEDIO_CODEX_CLI_PATH;
    else process.env.SCHEDIO_CODEX_CLI_PATH = previousPath;
    if (previousHome === undefined) delete process.env.SCHEDIO_CODEX_HOME;
    else process.env.SCHEDIO_CODEX_HOME = previousHome;
  }
});

test("self-hosted D1 adapter supports prepared statements and atomic batches", async () => {
  const d1 = new NodeD1Database(path.join(testRoot, "database.sqlite3"));
  d1.database.exec("CREATE TABLE items (id TEXT PRIMARY KEY, value INTEGER NOT NULL)");

  const inserted = await d1.prepare("INSERT INTO items (id, value) VALUES (?, ?)")
    .bind("first", 1)
    .run();
  assert.equal(inserted.meta.changes, 1);

  const batch = await d1.batch([
    d1.prepare("INSERT INTO items (id, value) VALUES (?, ?)").bind("second", 2),
    d1.prepare("UPDATE items SET value = ? WHERE id = ?").bind(3, "first"),
  ]);
  assert.deepEqual(batch.map((result) => result.meta.changes), [1, 1]);

  const all = await d1.prepare("SELECT id, value FROM items ORDER BY id").all();
  assert.deepEqual(all.results, [
    { id: "first", value: 3 },
    { id: "second", value: 2 },
  ]);
  assert.deepEqual(
    await d1.prepare("SELECT id, value FROM items ORDER BY id").raw(),
    [["first", 3], ["second", 2]],
  );
  d1.database.close();
});

test("schedule trigger migration safely backfills an immutable v1", () => {
  const d1 = new NodeD1Database(path.join(testRoot, "schedule-backfill.sqlite3"));
  d1.database.exec(`
    CREATE TABLE automations (
      id TEXT PRIMARY KEY NOT NULL,
      owner_id TEXT NOT NULL,
      schedule_label TEXT NOT NULL,
      schedule_kind TEXT NOT NULL,
      weekdays_json TEXT NOT NULL,
      time TEXT NOT NULL,
      timezone TEXT NOT NULL,
      holiday_policy TEXT NOT NULL,
      holidays_json TEXT NOT NULL,
      next_run_at TEXT NOT NULL
    );
    CREATE TABLE automation_triggers (
      id TEXT PRIMARY KEY NOT NULL,
      automation_id TEXT NOT NULL,
      trigger_type TEXT NOT NULL,
      name TEXT NOT NULL,
      enabled INTEGER DEFAULT 1 NOT NULL,
      missed_run_policy TEXT DEFAULT 'run_once' NOT NULL,
      config_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    INSERT INTO automations VALUES (
      'automation-legacy', 'owner-legacy', '매일 · 평일', 'weekdays', '[1,2,3,4,5]',
      '09:00', 'Asia/Seoul', 'skip', '["2026-08-17"]',
      '2026-07-29T00:00:00.000Z'
    );
    INSERT INTO automations VALUES (
      'automation-other', 'owner-other', '매일', 'daily', '[]',
      '11:00', 'UTC', 'run', '[]', '2026-07-29T02:00:00.000Z'
    );
    INSERT INTO automation_triggers VALUES (
      'schedule-automation-legacy', 'automation-legacy', 'schedule', '기본 일정',
      1, 'run_once', '{}', '2026-07-20T00:00:00.000Z', '2026-07-20T00:00:00.000Z'
    );
    INSERT INTO automation_triggers VALUES (
      '000-random-looking-trigger', 'automation-legacy', 'schedule', '추가 일정',
      1, 'run_once', '{}', '2026-07-20T00:00:00.000Z', '2026-07-20T00:00:00.000Z'
    );
    INSERT INTO automation_triggers VALUES (
      'schedule-automation-other', 'automation-other', 'schedule', '다른 자동화 일정',
      1, 'run_once', '{}', '2026-07-20T00:00:00.000Z', '2026-07-20T00:00:00.000Z'
    );
  `);
  d1.database.exec(fs.readFileSync(
    path.join(repoRoot, "drizzle", "0008_schedule_trigger_versions.sql"),
    "utf8",
  ));

  const trigger = d1.database.prepare(
    "SELECT is_compatibility_primary, active_version_id, next_run_at, revision FROM automation_triggers WHERE id = ?",
  ).get("schedule-automation-legacy");
  assert.deepEqual({ ...trigger }, {
    is_compatibility_primary: 1,
    active_version_id: "schedule-version-v1-schedule-automation-legacy",
    next_run_at: "2026-07-29T00:00:00.000Z",
    revision: 1,
  });
  const version = d1.database.prepare(
    "SELECT version, previous_version_id, created_by_id, schedule_kind, timezone, holidays_json FROM schedule_trigger_definition_versions WHERE trigger_id = ?",
  ).get("schedule-automation-legacy");
  assert.deepEqual({ ...version }, {
    version: 1,
    previous_version_id: null,
    created_by_id: "owner-legacy",
    schedule_kind: "weekdays",
    timezone: "Asia/Seoul",
    holidays_json: '["2026-08-17"]',
  });
  const scheduleIdentities = d1.database.prepare(
    "SELECT id, is_compatibility_primary, created_at FROM automation_triggers WHERE trigger_type = 'schedule' AND automation_id = 'automation-legacy' ORDER BY id",
  ).all();
  assert.deepEqual(scheduleIdentities.map((row) => ({ ...row })), [
    {
      id: "000-random-looking-trigger",
      is_compatibility_primary: 0,
      created_at: "2026-07-20T00:00:00.000Z",
    },
    {
      id: "schedule-automation-legacy",
      is_compatibility_primary: 1,
      created_at: "2026-07-20T00:00:00.000Z",
    },
  ]);
  assert.ok(d1.database.prepare("PRAGMA foreign_key_list('automation_triggers')").all().some(
    (foreignKey) => foreignKey.from === "active_version_id"
      && foreignKey.table === "schedule_trigger_definition_versions",
  ));
  assert.throws(
    () => d1.database.prepare(
      `INSERT INTO automation_triggers (
        id, automation_id, trigger_type, name, enabled, is_compatibility_primary,
        active_version_id, next_run_at, revision, missed_run_policy, config_json,
        created_at, updated_at
      ) VALUES ('missing-active', 'automation-legacy', 'schedule', 'invalid', 1, 0,
        NULL, NULL, 1, 'run_once', '{}', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    ).run(),
    /active version is required/,
  );
  assert.throws(
    () => d1.database.prepare(
      "UPDATE automation_triggers SET active_version_id = ? WHERE id = ?",
    ).run(
      "schedule-version-v1-000-random-looking-trigger",
      "schedule-automation-legacy",
    ),
    /belongs to another trigger/,
  );
  assert.throws(
    () => d1.database.prepare(
      "UPDATE automation_triggers SET active_version_id = ? WHERE id = ?",
    ).run(
      "schedule-version-v1-schedule-automation-other",
      "schedule-automation-legacy",
    ),
    /belongs to another trigger/,
  );
  assert.throws(
    () => d1.database.prepare(
      "UPDATE automation_triggers SET active_version_id = 'missing-version' WHERE id = ?",
    ).run("schedule-automation-legacy"),
    /FOREIGN KEY constraint failed/,
  );
  d1.database.exec("BEGIN");
  d1.database.prepare(
    `INSERT INTO automation_triggers (
      id, automation_id, trigger_type, name, enabled, is_compatibility_primary,
      active_version_id, next_run_at, revision, missed_run_policy, config_json,
      created_at, updated_at
    ) VALUES ('future-pointer-trigger', 'automation-legacy', 'schedule', 'future', 1, 0,
      'future-pointer-version', '2026-07-29T00:00:00.000Z', 1, 'run_once', '{}',
      '2026-07-20T00:00:00.000Z', '2026-07-20T00:00:00.000Z')`,
  ).run();
  d1.database.prepare(
    `INSERT INTO schedule_trigger_definition_versions (
      id, trigger_id, version, previous_version_id, created_by_id, created_at,
      change_reason, label, schedule_kind, time, timezone, weekdays_json,
      holiday_policy, holidays_json, missed_run_policy, context_variables_json, calendar_ref
    ) VALUES ('future-pointer-version', 'future-pointer-trigger', 1, NULL, 'owner-legacy',
      '2026-07-20T00:00:00.000Z', 'atomic create', 'future', 'daily', '10:00',
      'UTC', '[]', 'run', '[]', 'run_once', '{}', NULL)`,
  ).run();
  d1.database.exec("COMMIT");
  assert.throws(
    () => d1.database.prepare(
      "UPDATE schedule_trigger_definition_versions SET label = 'mutated' WHERE trigger_id = ?",
    ).run("schedule-automation-legacy"),
    /immutable/,
  );
  d1.database.close();
});

test("self-hosted R2 adapter persists and deletes artifact bodies", async () => {
  const bucket = new NodeR2Bucket(path.join(testRoot, "artifacts"));
  await bucket.put("reports/example.json", JSON.stringify({ ok: true }), {
    httpMetadata: { contentType: "application/json" },
    customMetadata: { runId: "run-1" },
  });

  const object = await bucket.get("reports/example.json");
  assert.ok(object);
  assert.deepEqual(await object.json(), { ok: true });
  assert.equal(object.httpMetadata.contentType, "application/json");
  assert.equal(object.customMetadata.runId, "run-1");

  await bucket.delete("reports/example.json");
  assert.equal(await bucket.get("reports/example.json"), null);
});

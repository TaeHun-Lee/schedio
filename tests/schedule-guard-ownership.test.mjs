import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const { NodeD1Database, env } = await import("../scripts/node-cloudflare-runtime.mjs");

function instrumentD1(database) {
  let writes = 0;
  const isMutation = (query) => /^\s*(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(query);
  const wrap = (statement, query) => ({
    statement,
    query,
    bind(...values) { return wrap(statement.bind(...values), query); },
    first(...args) { return statement.first(...args); },
    all(...args) { return statement.all(...args); },
    raw(...args) { return statement.raw(...args); },
    async run(...args) {
      if (isMutation(query)) writes += 1;
      return statement.run(...args);
    },
  });
  return {
    binding: {
      prepare(query) { return wrap(database.prepare(query), query); },
      async batch(statements) {
        writes += statements.filter(({ query }) => isMutation(query)).length;
        return database.batch(statements.map(({ statement }) => statement));
      },
      exec(query) { return database.exec(query); },
    },
    reset() { writes = 0; },
    count() { return writes; },
  };
}

function installSchema(database) {
  database.database.exec(`
    CREATE TABLE automations (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      owner_id TEXT NOT NULL
    );
    CREATE TABLE automation_triggers (
      id TEXT PRIMARY KEY,
      automation_id TEXT NOT NULL,
      trigger_type TEXT NOT NULL,
      name TEXT NOT NULL,
      enabled INTEGER NOT NULL,
      is_compatibility_primary INTEGER NOT NULL,
      active_version_id TEXT,
      next_run_at TEXT,
      revision INTEGER NOT NULL,
      missed_run_policy TEXT NOT NULL,
      config_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE schedule_trigger_definition_versions (
      id TEXT PRIMARY KEY,
      trigger_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      previous_version_id TEXT,
      created_by_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      change_reason TEXT NOT NULL,
      label TEXT NOT NULL,
      schedule_kind TEXT NOT NULL,
      time TEXT NOT NULL,
      timezone TEXT NOT NULL,
      weekdays_json TEXT NOT NULL,
      holiday_policy TEXT NOT NULL,
      holidays_json TEXT NOT NULL,
      missed_run_policy TEXT NOT NULL,
      context_variables_json TEXT NOT NULL,
      calendar_ref TEXT,
      prompt_compiler_version TEXT NOT NULL DEFAULT 'schedio-prompt-compiler-v3',
      compiler_base_contract_json TEXT,
      compiler_base_fingerprint TEXT
    );
  `);
}

function insertScheduleFixture(database, automationId, prefix) {
  database.database.prepare(`
    INSERT INTO automation_triggers (
      id, automation_id, trigger_type, name, enabled, is_compatibility_primary,
      active_version_id, next_run_at, revision, missed_run_policy, config_json,
      created_at, updated_at
    ) VALUES (?, ?, 'schedule', 'Existing schedule', 1, 0, ?, ?, 1, 'run_once', ?, ?, ?)
  `).run(
    `${prefix}-trigger`,
    automationId,
    `${prefix}-version`,
    "2026-07-30T09:00:00.000Z",
    JSON.stringify({
      scheduleKind: "daily",
      weekdays: [],
      time: "09:00",
      timezone: "UTC",
      holidayPolicy: "run",
      holidays: [],
      contextVariables: {},
    }),
    "2026-07-01T00:00:00.000Z",
    "2026-07-01T00:00:00.000Z",
  );
  database.database.prepare(`
    INSERT INTO schedule_trigger_definition_versions (
      id, trigger_id, version, previous_version_id, created_by_id, created_at,
      change_reason, label, schedule_kind, time, timezone, weekdays_json,
      holiday_policy, holidays_json, missed_run_policy, context_variables_json,
      calendar_ref
    ) VALUES (?, ?, 1, NULL, 'fixture', ?, 'initial', 'Existing schedule',
      'daily', '09:00', 'UTC', '[]', 'run', '[]', 'run_once', '{}', NULL)
  `).run(`${prefix}-version`, `${prefix}-trigger`, "2026-07-01T00:00:00.000Z");
}

function expectAppError(error, code, status) {
  assert.equal(error?.code, code);
  assert.equal(error?.status, status);
  return true;
}

test("guarded schedule ownership stays read-only until guard and CAS checks pass", async (t) => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "schedio-guard-owner-"));
  const database = new NodeD1Database(path.join(tempRoot, "guard.sqlite3"));
  t.after(async () => {
    database.database.close();
    await rm(tempRoot, { recursive: true, force: true });
  });
  installSchema(database);
  database.database.prepare("INSERT INTO automations (id, workspace_id, owner_id) VALUES (?, ?, ?)")
    .run("legacy-automation", "legacy", "legacy");
  database.database.prepare("INSERT INTO automations (id, workspace_id, owner_id) VALUES (?, ?, ?)")
    .run("owned-automation", "personal:local@schedio.dev", "local@schedio.dev");
  insertScheduleFixture(database, "legacy-automation", "legacy");
  insertScheduleFixture(database, "owned-automation", "owned");

  const observed = instrumentD1(database);
  env.DB = observed.binding;
  const [{ createTrigger, updateTrigger }, { issueSchedulePreviewGuard }, compiler] = await Promise.all([
    import("../lib/server/platformRepository.ts"),
    import("../lib/schedulePreviewGuard.ts"),
    import("../lib/promptCompiler.ts"),
  ]);
  const actor = {
    ownerId: "local@schedio.dev",
    workspaceId: "personal:local@schedio.dev",
    displayName: "Local Developer",
  };
  const schedule = {
    label: "Guarded schedule",
    scheduleKind: "daily",
    weekdays: [],
    time: "09:00",
    timezone: "UTC",
    holidayPolicy: "run",
    holidays: [],
    missedRunPolicy: "run_once",
    contextVariables: {},
    changeReason: "guarded test",
  };
  const createDraft = { triggerType: "schedule", enabled: true, ...schedule };
  const staleCreateGuard = await issueSchedulePreviewGuard({
    operation: "create",
    previewedAt: "2026-07-30T08:59:59.000Z",
    schedule,
    enabled: true,
    canonicalDraft: createDraft,
  });

  for (const input of [
    { ...createDraft, previewGuard: staleCreateGuard },
    { ...createDraft, previewGuard: null },
  ]) {
    observed.reset();
    await assert.rejects(
      createTrigger(actor, "legacy-automation", input, "2026-07-30T09:00:00.000Z"),
      (error) => expectAppError(error, "AUTOMATION_NOT_FOUND", 404),
    );
    assert.equal(observed.count(), 0);
    const legacyOwner = database.database.prepare(
      "SELECT owner_id, workspace_id FROM automations WHERE id = 'legacy-automation'",
    ).get();
    assert.equal(legacyOwner.owner_id, "legacy");
    assert.equal(legacyOwner.workspace_id, "legacy");
  }

  const legacyRevisionDraft = {
    triggerId: "legacy-trigger",
    expectedRevision: 2,
    enabled: true,
    ...schedule,
  };
  const legacyRevisionGuard = await issueSchedulePreviewGuard({
    operation: "update",
    triggerId: "legacy-trigger",
    expectedRevision: 2,
    previewedAt: "2026-07-30T08:59:59.000Z",
    schedule,
    enabled: true,
    canonicalDraft: legacyRevisionDraft,
  });
  const legacyUpdateInputs = [
    { ...legacyRevisionDraft, previewGuard: legacyRevisionGuard },
    { triggerId: "legacy-trigger", expectedRevision: 1, previewGuard: null },
  ];
  for (const input of legacyUpdateInputs) {
    observed.reset();
    await assert.rejects(
      updateTrigger(actor, "legacy-automation", input, "2026-07-30T09:00:00.000Z"),
      (error) => expectAppError(error, "AUTOMATION_NOT_FOUND", 404),
    );
    assert.equal(observed.count(), 0);
  }

  observed.reset();
  await assert.rejects(
    createTrigger(actor, "owned-automation", { ...createDraft, previewGuard: staleCreateGuard }, "2026-07-30T09:00:00.000Z"),
    (error) => expectAppError(error, "PREVIEW_STALE", 409),
  );
  assert.equal(observed.count(), 0);

  observed.reset();
  await assert.rejects(
    createTrigger(actor, "owned-automation", { ...createDraft, previewGuard: {} }, "2026-07-30T08:59:59.500Z"),
    (error) => expectAppError(error, "PREVIEW_STALE", 409),
  );
  assert.equal(observed.count(), 0);

  const revisionDraft = {
    triggerId: "owned-trigger",
    expectedRevision: 2,
    enabled: true,
    ...schedule,
  };
  const revisionGuard = await issueSchedulePreviewGuard({
    operation: "update",
    triggerId: "owned-trigger",
    expectedRevision: 2,
    previewedAt: "2026-07-30T08:59:59.000Z",
    schedule,
    enabled: true,
    canonicalDraft: revisionDraft,
  });
  observed.reset();
  await assert.rejects(
    updateTrigger(actor, "owned-automation", { ...revisionDraft, previewGuard: revisionGuard }, "2026-07-30T08:59:59.500Z"),
    (error) => expectAppError(error, "VERSION_CONFLICT", 409),
  );
  assert.equal(observed.count(), 0);

  const noChangeSchedule = { ...schedule, label: "Existing schedule", changeReason: "no-op" };
  const noChangeDraft = {
    triggerId: "owned-trigger",
    expectedRevision: 1,
    enabled: true,
    ...noChangeSchedule,
    calendarRef: "",
  };
  const noChangeGuard = await issueSchedulePreviewGuard({
    operation: "update",
    triggerId: "owned-trigger",
    expectedRevision: 1,
    previewedAt: "2026-07-30T08:59:59.000Z",
    schedule: noChangeSchedule,
    enabled: true,
    canonicalDraft: noChangeDraft,
  });
  observed.reset();
  await assert.rejects(
    updateTrigger(actor, "owned-automation", { ...noChangeDraft, previewGuard: noChangeGuard }, "2026-07-30T08:59:59.500Z"),
    (error) => expectAppError(error, "NO_CHANGES", 400),
  );
  assert.equal(observed.count(), 0);

  const legacyNoChangeDraft = { ...noChangeDraft, triggerId: "legacy-trigger" };
  const legacyNoChangeGuard = await issueSchedulePreviewGuard({
    operation: "update",
    triggerId: "legacy-trigger",
    expectedRevision: 1,
    previewedAt: "2026-07-30T08:59:59.000Z",
    schedule: noChangeSchedule,
    enabled: true,
    canonicalDraft: legacyNoChangeDraft,
  });
  observed.reset();
  await assert.rejects(
    updateTrigger(
      actor,
      "legacy-automation",
      { ...legacyNoChangeDraft, previewGuard: legacyNoChangeGuard },
      "2026-07-30T08:59:59.500Z",
    ),
    (error) => expectAppError(error, "AUTOMATION_NOT_FOUND", 404),
  );
  assert.equal(observed.count(), 0);

  const validGuard = await issueSchedulePreviewGuard({
    operation: "create",
    previewedAt: "2026-07-30T08:59:59.000Z",
    schedule,
    enabled: true,
    canonicalDraft: createDraft,
  });
  observed.reset();
  await assert.rejects(
    createTrigger(
      actor,
      "owned-automation",
      { ...createDraft, previewGuard: validGuard },
      "2026-07-30T08:59:59.500Z",
    ),
    (error) => expectAppError(error, "TRIGGER_COMPILER_LINEAGE_UNAVAILABLE", 409),
  );
  assert.equal(observed.count(), 0);

  const compilerBase = compiler.buildPromptCompilerInput({
    automation: {
      name: "Owned fixture",
      description: "Compiler seed fixture",
      model: "schedio-deterministic-v1",
      outputTemplate: "briefing",
      domainPackId: "generic",
      domainDefinitionVersion: 1,
      memoryVersion: 1,
      memorySchemaVersion: 1,
    },
    promptVersion: {
      id: "prompt-fixture-v1",
      automationId: "owned-automation",
      version: 1,
      instruction: "Produce a bounded report.",
      outputInstruction: "Return the required result envelope.",
      createdById: "fixture",
      createdAt: "2026-07-01T00:00:00.000Z",
    },
    memoryRecords: [],
    executionInput: {
      capturedAt: "2026-07-30T08:59:59.000Z",
      source: "scheduled",
      variables: {},
    },
    triggerLabel: "Existing schedule",
    contextVariables: {},
    scheduledFor: "2026-07-30T09:00:00.000Z",
    referenceState: "future",
    previewUnavailableDynamicData: true,
  });
  const compilerBaseFingerprint = await compiler.fingerprintPromptCompilerInput(compilerBase);
  database.database.prepare(`
    INSERT INTO schedule_trigger_definition_versions (
      id, trigger_id, version, previous_version_id, created_by_id, created_at,
      change_reason, label, schedule_kind, time, timezone, weekdays_json,
      holiday_policy, holidays_json, missed_run_policy, context_variables_json,
      calendar_ref, prompt_compiler_version, compiler_base_contract_json,
      compiler_base_fingerprint
    ) VALUES ('owned-current-version', 'owned-trigger', 2, 'owned-version', 'fixture', ?,
      'current seed', 'Existing schedule', 'daily', '09:00', 'UTC', '[]', 'run',
      '[]', 'run_once', '{}', NULL, ?, ?, ?)
  `).run(
    "2026-07-01T00:00:00.000Z",
    compiler.PROMPT_COMPILER_VERSION,
    JSON.stringify(compilerBase),
    compilerBaseFingerprint,
  );
  database.database.prepare(`UPDATE automation_triggers
    SET active_version_id='owned-current-version', is_compatibility_primary=1
    WHERE id='owned-trigger'`).run();
  observed.reset();
  const created = await createTrigger(
    actor,
    "owned-automation",
    { ...createDraft, previewGuard: validGuard },
    "2026-07-30T08:59:59.500Z",
  );
  assert.equal(created.triggerType, "schedule");
  assert.equal(observed.count(), 2);
  assert.equal(database.database.prepare(
    "SELECT COUNT(*) AS count FROM automation_triggers WHERE automation_id = 'owned-automation' AND trigger_type = 'schedule'",
  ).get().count, 2);
  assert.equal(database.database.prepare(
    "SELECT COUNT(*) AS count FROM schedule_trigger_definition_versions WHERE trigger_id = ?",
  ).get(created.id).count, 1);
  const createdVersion = database.database.prepare(
    "SELECT * FROM schedule_trigger_definition_versions WHERE trigger_id = ?",
  ).get(created.id);
  assert.equal(createdVersion.prompt_compiler_version, compiler.PROMPT_COMPILER_VERSION);
  assert.ok(createdVersion.compiler_base_contract_json);
  assert.ok(createdVersion.compiler_base_fingerprint);

  for (const fixture of [
    {
      prefix: "missing-base",
      compilerVersion: compiler.PROMPT_COMPILER_VERSION,
      contract: null,
      fingerprint: `sha256:${"a".repeat(64)}`,
      code: "TRIGGER_COMPILER_LINEAGE_INTEGRITY_FAILED",
    },
    {
      prefix: "missing-fingerprint",
      compilerVersion: compiler.PROMPT_COMPILER_VERSION,
      contract: {},
      fingerprint: null,
      code: "TRIGGER_COMPILER_LINEAGE_INTEGRITY_FAILED",
    },
    {
      prefix: "forged-compiler",
      compilerVersion: "forged-compiler",
      contract: null,
      fingerprint: null,
      code: "TRIGGER_COMPILER_LINEAGE_INTEGRITY_FAILED",
    },
    {
      prefix: "legacy-without-seed",
      compilerVersion: "schedio-prompt-compiler-v3",
      contract: null,
      fingerprint: null,
      code: "TRIGGER_COMPILER_LINEAGE_UNAVAILABLE",
    },
  ]) {
    insertScheduleFixture(database, "owned-automation", fixture.prefix);
    database.database.prepare(`UPDATE schedule_trigger_definition_versions
      SET prompt_compiler_version=?, compiler_base_contract_json=?, compiler_base_fingerprint=?
      WHERE id=?`).run(
      fixture.compilerVersion,
      fixture.contract === null ? null : JSON.stringify(fixture.contract),
      fixture.fingerprint,
      `${fixture.prefix}-version`,
    );
    const updateSchedule = {
      ...schedule,
      label: "Existing schedule",
      time: "10:00",
    };
    const updateDraft = {
      triggerId: `${fixture.prefix}-trigger`,
      expectedRevision: 1,
      enabled: true,
      ...updateSchedule,
      calendarRef: "",
    };
    const updateGuard = await issueSchedulePreviewGuard({
      operation: "update",
      triggerId: updateDraft.triggerId,
      expectedRevision: updateDraft.expectedRevision,
      previewedAt: "2026-07-30T08:59:59.000Z",
      schedule: updateSchedule,
      enabled: true,
      canonicalDraft: updateDraft,
    });
    observed.reset();
    await assert.rejects(
      updateTrigger(actor, "owned-automation", {
        ...updateDraft,
        previewGuard: updateGuard,
      }, "2026-07-30T08:59:59.500Z"),
      (error) => expectAppError(error, fixture.code, 409),
    );
    assert.equal(observed.count(), 0, fixture.prefix);
    assert.equal(database.database.prepare(
      "SELECT COUNT(*) AS count FROM schedule_trigger_definition_versions WHERE trigger_id=?",
    ).get(`${fixture.prefix}-trigger`).count, 1, fixture.prefix);
  }
});

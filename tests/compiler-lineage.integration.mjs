import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { register } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { sha256 } from "../scripts/migration-epoch/canonical.mjs";
import { applyMigrationPlan } from "../scripts/migration-epoch/executor.mjs";
import { SqliteEpochAdapter, inspectSqliteFile } from "../scripts/migration-epoch/inspectors.mjs";
import { createMigrationPlan, loadAndVerifyManifest } from "../scripts/migration-epoch/planner.mjs";

test("compiler preview, caller variables, and v3.1 lineage fail closed before writes", async () => {
  const testRoot = await mkdtemp(path.join(tmpdir(), "schedio-compiler-lineage-"));
  process.env.SCHEDIO_SQLITE_PATH = path.join(testRoot, "lineage.sqlite3");
  process.env.SCHEDIO_ARTIFACT_DIR = path.join(testRoot, "artifacts");
  process.env.SCHEDIO_SIMULATOR_MODE = "enabled";
  delete process.env.OPENAI_API_KEY;
  register("../scripts/node-cloudflare-loader.mjs", import.meta.url);

  try {
    const manifest = loadAndVerifyManifest();
    const snapshot = inspectSqliteFile(process.env.SCHEDIO_SQLITE_PATH, "compiler-lineage-fixture");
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

    const runtime = await import("../scripts/node-cloudflare-runtime.mjs");
    const database = runtime.env.DB.database;
    assert.equal(database.prepare("PRAGMA foreign_key_check").all().length, 0);

    const [repository, execution, platform, evaluation, route, compiler, validation] = await Promise.all([
      import("../lib/server/schedioRepository.ts"),
      import("../lib/server/executionService.ts"),
      import("../lib/server/platformRepository.ts"),
      import("../lib/server/evaluationService.ts"),
      import("../app/api/automations/route.ts"),
      import("../lib/promptCompiler.ts"),
      import("../lib/server/validation.ts"),
    ]);
    const actor = {
      ownerId: "local@schedio.dev",
      workspaceId: "personal:local@schedio.dev",
      displayName: "Local Developer",
    };
    const draft = {
      name: "Compiler lineage fixture",
      description: "Domain-neutral compiler verification",
      scheduleKind: "daily",
      weekdays: [],
      time: "09:00",
      timezone: "UTC",
      holidayPolicy: "run",
      holidays: [],
      scheduleTriggers: [{
        label: "Daily verification",
        scheduleKind: "daily",
        weekdays: [],
        time: "09:00",
        timezone: "UTC",
        holidayPolicy: "run",
        holidays: [],
        missedRunPolicy: "run_once",
        contextVariables: { phase: "verification" },
      }],
      model: "schedio-deterministic-v1",
      outputTemplate: "briefing",
      initialPromptInstruction: "Produce a bounded report.",
      initialOutputInstruction: "Return the required result envelope.",
      domain: {
        kind: "generic",
        packId: "generic",
        name: "Generic",
        memorySchemaMode: "schemaless",
      },
      initialMemoryRecords: [],
      activate: true,
    };

    const countTables = [
      "automations", "automation_triggers", "schedule_trigger_definition_versions",
      "prompt_versions", "domain_definition_versions", "memory_schema_versions",
      "memory_snapshots", "memory_records", "operation_events", "replay_scenarios",
      "evaluation_suites", "evaluation_runs", "run_intents", "execution_runs",
    ];
    const counts = () => Object.fromEntries(countTables.map((table) => [
      table,
      Number(database.prepare(`SELECT count(*) AS count FROM ${table}`).get().count),
    ]));
    const assertCounts = (expected, tables = countTables) => {
      const actual = counts();
      for (const table of tables) assert.equal(actual[table], expected[table], table);
    };
    const postCreate = (body) => route.POST(new Request("http://localhost/api/automations", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost" },
      body: JSON.stringify(body),
    }));

    const noCreateWrite = counts();
    assert.equal((await postCreate(draft)).status, 400);
    assertCounts(noCreateWrite);

    const normalizedDraft = validation.validateAutomationPreview(draft);
    const preview = await repository.previewAutomation(actor, normalizedDraft);
    const stale = structuredClone(preview.compilerPreview);
    stale.capturedAt = "2000-01-01T00:00:00.000Z";
    assert.equal((await postCreate({ ...draft, compilerPreview: stale })).status, 409);
    assertCounts(noCreateWrite);
    const future = structuredClone(preview.compilerPreview);
    future.capturedAt = new Date(Date.now() + 31_000).toISOString();
    assert.equal((await postCreate({ ...draft, compilerPreview: future })).status, 409);
    assertCounts(noCreateWrite);
    const malformed = structuredClone(preview.compilerPreview);
    malformed.capturedAt = "2026-07-30T00:00:00Z";
    assert.equal((await postCreate({ ...draft, compilerPreview: malformed })).status, 400);
    assertCounts(noCreateWrite);
    assert.equal((await postCreate({ ...draft, name: "drift", compilerPreview: preview.compilerPreview })).status, 409);
    assertCounts(noCreateWrite);
    assert.equal((await postCreate({
      ...draft,
      compilerPreview: { ...preview.compilerPreview, unexpectedAuditField: "FORGED" },
    })).status, 400);
    assertCounts(noCreateWrite);

    const createdResponse = await postCreate({ ...draft, compilerPreview: preview.compilerPreview });
    if (createdResponse.status !== 201) {
      assert.fail(`create failed (${createdResponse.status}): ${await createdResponse.text()}`);
    }
    const created = await createdResponse.json();
    const triggerVersion = database.prepare(
      "SELECT * FROM schedule_trigger_definition_versions WHERE trigger_id = (SELECT id FROM automation_triggers WHERE automation_id = ? LIMIT 1)",
    ).get(created.automation.id);
    assert.equal(triggerVersion.prompt_compiler_version, compiler.PROMPT_COMPILER_VERSION);
    assert.equal(triggerVersion.compiler_base_fingerprint, preview.compilerPreview.scheduleTriggers[0].compilerInputFingerprint);
    assert.deepEqual(JSON.parse(triggerVersion.compiler_base_contract_json), preview.compilerPreview.scheduleTriggers[0].compilerInput);
    assert.equal(database.prepare("PRAGMA foreign_key_check").all().length, 0);
    assert.doesNotThrow(() => database.prepare(
      `INSERT INTO schedule_trigger_definition_versions (
        id, trigger_id, version, previous_version_id, created_by_id, created_at,
        change_reason, label, schedule_kind, time, timezone, weekdays_json,
        holiday_policy, holidays_json, missed_run_policy, context_variables_json,
        calendar_ref, prompt_compiler_version, compiler_base_contract_json, compiler_base_fingerprint
      ) SELECT ?, trigger_id, version + 100, id, created_by_id, created_at,
        'historical compatibility', label, schedule_kind, time, timezone, weekdays_json,
        holiday_policy, holidays_json, missed_run_policy, context_variables_json,
        calendar_ref, 'schedio-prompt-compiler-v3', NULL, NULL
      FROM schedule_trigger_definition_versions WHERE id = ?`,
    ).run("schedule-version-legacy-compat", triggerVersion.id));

    const intentColumns = database.prepare("PRAGMA table_info(run_intents)").all().map((row) => row.name);
    const insertIntent = database.prepare(
      `INSERT INTO run_intents (${intentColumns.join(",")}) VALUES (${intentColumns.map(() => "?").join(",")})`,
    );
    const sha256Json = (value) => `sha256:${createHash("sha256").update(JSON.stringify(value)).digest("hex")}`;
    const buildIntentClone = async (source, suffix, mutate) => {
      const clone = { ...source };
      const executionInput = JSON.parse(source.execution_input_json);
      if (source.trigger_type === "schedule") {
        const scheduledFor = new Date(new Date(source.scheduled_for).getTime() + 86_400_000).toISOString();
        clone.scheduled_for = scheduledFor;
        clone.idempotency_key = `schedule:${source.trigger_version_id}:${scheduledFor}`;
        executionInput.variables.scheduledFor = scheduledFor;
        executionInput.compilerInputContract.trigger.scheduledFor = scheduledFor;
        executionInput.compilerDerivation.scheduledFor = scheduledFor;
      }
      mutate(executionInput, clone);
      executionInput.compilerInputFingerprint = await compiler.fingerprintPromptCompilerInput(
        executionInput.compilerInputContract,
      );
      executionInput.compilerBaseFingerprint = await compiler.fingerprintPromptCompilerInput(
        executionInput.compilerBaseContract,
      );
      executionInput.compilerDerivation.baseCompilerInputFingerprint = executionInput.compilerBaseFingerprint;
      executionInput.compilerDerivation.resolvedCompilerInputFingerprint = executionInput.compilerInputFingerprint;
      executionInput.compilerDerivationFingerprint = await compiler.fingerprintPromptCompilerDerivation(
        executionInput.compilerDerivation,
      );
      clone.id = `run-intent-semantic-${suffix}`;
      if (source.trigger_type !== "schedule") clone.idempotency_key = `semantic:${suffix}`;
      clone.status = "pending";
      clone.run_id = null;
      clone.materialized_at = null;
      clone.error_code = null;
      clone.execution_input_json = JSON.stringify(executionInput);
      clone.compiler_base_contract_json = JSON.stringify(executionInput.compilerBaseContract);
      clone.compiler_base_fingerprint = executionInput.compilerBaseFingerprint;
      clone.compiler_derivation_json = JSON.stringify(executionInput.compilerDerivation);
      clone.compiler_derivation_fingerprint = executionInput.compilerDerivationFingerprint;
      clone.compiled_prompt = compiler.compilePromptContract(executionInput.compilerInputContract);
      clone.input_hash = sha256Json(executionInput);
      return clone;
    };
    const insertIntentClone = (clone) => insertIntent.run(...intentColumns.map((column) => clone[column]));

    await execution.dispatchDueAutomations(created.automation.nextRunAt);
    const scheduledIntent = database.prepare(
      "SELECT * FROM run_intents WHERE automation_id = ? AND trigger_type = 'schedule' LIMIT 1",
    ).get(created.automation.id);
    assert.ok(scheduledIntent);
    const scheduledInput = JSON.parse(scheduledIntent.execution_input_json);
    const derivation = JSON.parse(scheduledIntent.compiler_derivation_json);
    assert.equal(scheduledIntent.compiler_base_fingerprint, triggerVersion.compiler_base_fingerprint);
    assert.equal(derivation.baseCompilerInputFingerprint, scheduledIntent.compiler_base_fingerprint);
    assert.equal(derivation.resolvedCompilerInputFingerprint, scheduledInput.compilerInputFingerprint);
    assert.equal(
      await compiler.fingerprintPromptCompilerInput(scheduledInput.compilerInputContract),
      scheduledInput.compilerInputFingerprint,
    );
    assert.equal(
      await compiler.fingerprintPromptCompilerDerivation(derivation),
      scheduledIntent.compiler_derivation_fingerprint,
    );
    assert.equal(compiler.compilePromptContract(scheduledInput.compilerInputContract), scheduledIntent.compiled_prompt);

    const rejectedTamper = await buildIntentClone(scheduledIntent, "preflight-captured-at", (executionInput) => {
      executionInput.capturedAt = "2099-01-01T00:00:00.000Z";
    });
    const intentsBeforeRejectedTamper = Number(database.prepare(
      "SELECT count(*) AS count FROM run_intents",
    ).get().count);
    assert.throws(() => insertIntentClone(rejectedTamper), /semantic lineage is invalid/i);
    assert.equal(Number(database.prepare(
      "SELECT count(*) AS count FROM run_intents",
    ).get().count), intentsBeforeRejectedTamper);
    assert.equal(database.prepare("PRAGMA foreign_key_check").all().length, 0);
    await execution.consumeQueuedRuns(10);
    assert.throws(() => database.prepare(
      "UPDATE schedule_trigger_definition_versions SET compiler_base_fingerprint = ? WHERE id = ?",
    ).run(`sha256:${"0".repeat(64)}`, triggerVersion.id));
    assert.throws(() => database.prepare(
      "UPDATE run_intents SET compiler_derivation_fingerprint = ? WHERE id = ?",
    ).run(`sha256:${"0".repeat(64)}`, scheduledIntent.id));

    const createdTrigger = (await platform.listTriggers(actor, created.automation.id))[0];
    const initialBaseContract = structuredClone(createdTrigger.activeVersion.compilerBaseContract);
    const initialBaseFingerprint = createdTrigger.activeVersion.compilerBaseFingerprint;
    const timeOnly = await platform.updateTrigger(actor, created.automation.id, {
      triggerId: createdTrigger.id,
      expectedRevision: createdTrigger.revision,
      time: "10:00",
      changeReason: "time-only lineage preservation",
    }, "2026-07-30T09:30:00.000Z");
    assert.equal(timeOnly.activeVersion.version, 102);
    assert.equal(timeOnly.activeVersion.promptCompilerVersion, compiler.PROMPT_COMPILER_VERSION);
    assert.equal(timeOnly.activeVersion.compilerBaseFingerprint, initialBaseFingerprint);
    assert.deepEqual(timeOnly.activeVersion.compilerBaseContract, initialBaseContract);

    const labelAndContext = await platform.updateTrigger(actor, created.automation.id, {
      triggerId: createdTrigger.id,
      expectedRevision: timeOnly.revision,
      label: "Daily verification updated",
      contextVariables: { phase: "updated", sequence: 2 },
      changeReason: "compiler trigger DATA update",
    }, "2026-07-30T09:31:00.000Z");
    assert.equal(labelAndContext.activeVersion.version, 103);
    assert.notEqual(labelAndContext.activeVersion.compilerBaseFingerprint, initialBaseFingerprint);
    const expectedUpdatedBase = structuredClone(initialBaseContract);
    expectedUpdatedBase.trigger.label = "Daily verification updated";
    expectedUpdatedBase.trigger.contextVariables = { phase: "updated", sequence: 2 };
    assert.deepEqual(labelAndContext.activeVersion.compilerBaseContract, expectedUpdatedBase);
    assert.equal(
      labelAndContext.activeVersion.compilerBaseFingerprint,
      await compiler.fingerprintPromptCompilerInput(expectedUpdatedBase),
    );
    assert.doesNotThrow(() => compiler.compilePromptContract(labelAndContext.activeVersion.compilerBaseContract));

    const disableAuditBefore = Number(database.prepare(`SELECT count(*) AS count
      FROM operation_events WHERE automation_id=? AND event_type='schedule_trigger_disabled'`)
      .get(created.automation.id).count);
    const disabled = await platform.updateTrigger(actor, created.automation.id, {
      triggerId: createdTrigger.id,
      expectedRevision: labelAndContext.revision,
      enabled: false,
      changeReason: "disable current lineage",
    }, "2026-07-30T09:32:00.000Z");
    assert.equal(disabled.enabled, false);
    assert.equal(disabled.activeVersion.version, 104);
    assert.equal(
      disabled.activeVersion.compilerBaseFingerprint,
      labelAndContext.activeVersion.compilerBaseFingerprint,
    );
    const disabledProjection = database.prepare(`SELECT trigger.next_run_at AS trigger_next_run_at,
      automation.next_run_at AS automation_next_run_at
      FROM automation_triggers AS trigger
      JOIN automations AS automation ON automation.id=trigger.automation_id
      WHERE trigger.id=?`).get(createdTrigger.id);
    assert.equal(disabledProjection.trigger_next_run_at, null);
    assert.equal(disabledProjection.automation_next_run_at, null);
    assert.equal(Number(database.prepare(`SELECT count(*) AS count FROM operation_events
      WHERE automation_id=? AND event_type='schedule_trigger_disabled'`)
      .get(created.automation.id).count), disableAuditBefore + 1);

    const reenabled = await platform.updateTrigger(actor, created.automation.id, {
      triggerId: createdTrigger.id,
      expectedRevision: disabled.revision,
      enabled: true,
      changeReason: "re-enable current lineage",
    }, "2026-07-30T09:33:00.000Z");
    assert.equal(reenabled.enabled, true);
    assert.equal(reenabled.activeVersion.version, 105);
    assert.equal(reenabled.activeVersion.compilerBaseFingerprint, disabled.activeVersion.compilerBaseFingerprint);
    assert.equal(Number(database.prepare(`SELECT count(*) AS count FROM operation_events
      WHERE automation_id=? AND event_type='schedule_trigger_disabled'`)
      .get(created.automation.id).count), disableAuditBefore + 1);

    const maxPreview = await platform.previewScheduleTriggerMutation(actor, created.automation.id, {
      operation: "update",
      draft: {
        triggerId: createdTrigger.id,
        expectedRevision: reenabled.revision,
        time: "11:00",
        changeReason: "append after inactive history",
      },
    }, "2026-07-30T09:35:00.000Z");
    assert.equal(maxPreview.after.version, 106);
    const maxUpdated = await platform.updateTrigger(
      actor,
      created.automation.id,
      maxPreview.normalizedDraft,
      "2026-07-30T09:35:00.000Z",
    );
    assert.equal(maxUpdated.activeVersion.version, 106);
    assert.equal(maxUpdated.activeVersion.previousVersionId, reenabled.activeVersion.id);
    assert.equal(maxUpdated.activeVersion.compilerBaseFingerprint, reenabled.activeVersion.compilerBaseFingerprint);

    const concurrentCounts = counts();
    await assert.rejects(
      platform.updateTrigger(actor, created.automation.id, {
        triggerId: createdTrigger.id,
        expectedRevision: reenabled.revision,
        time: "12:00",
      }, "2026-07-30T09:36:00.000Z"),
      (error) => error?.code === "VERSION_CONFLICT" && error?.status === 409,
    );
    assertCounts(concurrentCounts);

    const exactActive = database.prepare(
      "SELECT * FROM schedule_trigger_definition_versions WHERE id=?",
    ).get(maxUpdated.activeVersion.id);
    const forgedBase = JSON.parse(exactActive.compiler_base_contract_json);
    forgedBase.automation.name = "forged without matching fingerprint";
    database.prepare(`INSERT INTO schedule_trigger_definition_versions (
      id, trigger_id, version, previous_version_id, created_by_id, created_at,
      change_reason, label, schedule_kind, time, timezone, weekdays_json,
      holiday_policy, holidays_json, missed_run_policy, context_variables_json,
      calendar_ref, prompt_compiler_version, compiler_base_contract_json,
      compiler_base_fingerprint
    ) VALUES (?, ?, 107, ?, ?, ?, 'forged current base', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(
        "schedule-version-forged-107",
        createdTrigger.id,
        maxUpdated.activeVersion.id,
        actor.ownerId,
        "2026-07-30T09:37:00.000Z",
        exactActive.label,
        exactActive.schedule_kind,
        exactActive.time,
        exactActive.timezone,
        exactActive.weekdays_json,
        exactActive.holiday_policy,
        exactActive.holidays_json,
        exactActive.missed_run_policy,
        exactActive.context_variables_json,
        exactActive.calendar_ref,
        exactActive.prompt_compiler_version,
        JSON.stringify(forgedBase),
        exactActive.compiler_base_fingerprint,
      );
    database.prepare(`UPDATE automation_triggers
      SET active_version_id='schedule-version-forged-107', revision=revision+1
      WHERE id=?`).run(createdTrigger.id);
    const forgedBefore = counts();
    const forgedRevision = Number(database.prepare(
      "SELECT revision FROM automation_triggers WHERE id=?",
    ).get(createdTrigger.id).revision);
    await assert.rejects(
      platform.updateTrigger(actor, created.automation.id, {
        triggerId: createdTrigger.id,
        expectedRevision: forgedRevision,
        time: "12:30",
      }, "2026-07-30T09:38:00.000Z"),
      (error) => error?.code === "TRIGGER_COMPILER_LINEAGE_INTEGRITY_FAILED" && error?.status === 409,
    );
    assertCounts(forgedBefore);
    assert.equal(database.prepare(
      "SELECT active_version_id FROM automation_triggers WHERE id=?",
    ).get(createdTrigger.id).active_version_id, "schedule-version-forged-107");
    database.prepare(`UPDATE automation_triggers SET active_version_id=?, revision=revision+1
      WHERE id=?`).run(maxUpdated.activeVersion.id, createdTrigger.id);

    const sourceWorkspace = await repository.createAutomationFromHistoricalInput(actor, {
      ...draft,
      name: "Replay and evaluation fixture",
      activate: false,
    });
    const sourceRun = await execution.runNow(actor, sourceWorkspace.automation.id, { region: "KR" });
    const sourceRunRow = database.prepare(
      "SELECT input_json, compiled_prompt, evidence_snapshot_id, checkpoint_id FROM execution_runs WHERE id = ?",
    ).get(sourceRun.id);
    const sourceCheckpoint = database.prepare(
      "SELECT * FROM execution_checkpoints WHERE id = ?",
    ).get(sourceRunRow.checkpoint_id);
    const sourceEvidence = database.prepare(
      "SELECT items_json FROM evidence_snapshots WHERE id = ?",
    ).get(sourceRunRow.evidence_snapshot_id);
    const sourceArtifact = await execution.getRunArtifact(actor, sourceRun.id);
    assert.equal(sourceArtifact.compatibility.mode, "current_verified");
    assert.equal(sourceArtifact.provenance.verification, "verified");
    assert.equal(sourceArtifact.provenance.unavailable.includes("compilerLineage"), false);
    assert.equal(sourceArtifact.provenance.compiler.version, compiler.PROMPT_COMPILER_VERSION);

    const cloneRow = (table, source, overrides) => {
      const columns = database.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name);
      database.prepare(
        `INSERT INTO ${table} (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`,
      ).run(...columns.map((column) => ({ ...source, ...overrides })[column]));
    };
    const absentCurrentRunId = "run-current-envelope-legacy-compiler-absent";
    const absentEvidenceId = "evidence-current-envelope-legacy-compiler-absent";
    const absentCheckpointId = "checkpoint-current-envelope-legacy-compiler-absent";
    const absentArtifactId = "artifact-current-envelope-legacy-compiler-absent";
    const sourceRunRecord = database.prepare("SELECT * FROM execution_runs WHERE id = ?").get(sourceRun.id);
    const absentCompilerInput = JSON.parse(sourceRunRecord.input_json);
    for (const key of [
      "compilerInputContract",
      "compilerInputFingerprint",
      "compilerBaseContract",
      "compilerBaseFingerprint",
      "compilerDerivation",
      "compilerDerivationFingerprint",
    ]) delete absentCompilerInput[key];
    cloneRow("execution_runs", sourceRunRecord, {
      id: absentCurrentRunId,
      checkpoint_id: absentCheckpointId,
      evidence_snapshot_id: absentEvidenceId,
      idempotency_key: absentCurrentRunId,
      input_json: JSON.stringify(absentCompilerInput),
      input_hash: sha256Json(absentCompilerInput),
    });
    cloneRow(
      "evidence_snapshots",
      database.prepare("SELECT * FROM evidence_snapshots WHERE id = ?").get(sourceRunRow.evidence_snapshot_id),
      { id: absentEvidenceId, run_id: absentCurrentRunId },
    );
    cloneRow("execution_checkpoints", sourceCheckpoint, {
      id: absentCheckpointId,
      run_id: absentCurrentRunId,
      evidence_snapshot_id: absentEvidenceId,
      prompt_compiler_version: "schedio-prompt-compiler-v3",
    });
    cloneRow(
      "result_artifacts",
      database.prepare("SELECT * FROM result_artifacts WHERE run_id = ?").get(sourceRun.id),
      { id: absentArtifactId, run_id: absentCurrentRunId },
    );
    await assert.rejects(
      () => execution.getRunArtifact(actor, absentCurrentRunId),
      (error) => error?.code === "ARTIFACT_PROVENANCE_INTEGRITY_FAILED",
    );

    const sameEvidenceReplay = await execution.replayRun(actor, sourceRun.id, {
      mode: "same_evidence",
      name: "Current v3.1 exact replay",
    });
    const overriddenReplay = await execution.replayRun(actor, sourceRun.id, {
      mode: "same_evidence",
      name: "Current v3.1 safe override replay",
      variableOverrides: { region: "US", scenario: "safe" },
    });
    const replayFailure = (runId) => database.prepare(
      "SELECT status, error_stage, error_code, error_message FROM execution_runs WHERE id = ?",
    ).get(runId);
    assert.equal(
      sameEvidenceReplay.run.status,
      "succeeded",
      JSON.stringify(replayFailure(sameEvidenceReplay.run.id)),
    );
    assert.equal(
      overriddenReplay.run.status,
      "succeeded",
      JSON.stringify(replayFailure(overriddenReplay.run.id)),
    );
    for (const [replay, expectedContext] of [
      [sameEvidenceReplay, { region: "KR" }],
      [overriddenReplay, { region: "US", scenario: "safe" }],
    ]) {
      const row = database.prepare(
        "SELECT input_json, compiled_prompt, evidence_snapshot_id, trigger_definition_id, trigger_version_id, scheduled_for FROM execution_runs WHERE id = ?",
      ).get(replay.run.id);
      const replayInput = JSON.parse(row.input_json);
      const replayCheckpoint = database.prepare(
        "SELECT * FROM execution_checkpoints WHERE run_id = ?",
      ).get(replay.run.id);
      const replayEvidence = database.prepare(
        "SELECT items_json FROM evidence_snapshots WHERE id = ?",
      ).get(row.evidence_snapshot_id);
      assert.equal(replayInput.compilerInputContract.evidence.snapshotId, row.evidence_snapshot_id);
      assert.notEqual(row.evidence_snapshot_id, sourceRunRow.evidence_snapshot_id);
      assert.equal(replayEvidence.items_json, sourceEvidence.items_json);
      assert.deepEqual(replayInput.compilerInputContract.trigger.contextVariables, expectedContext);
      assert.deepEqual(JSON.parse(replayCheckpoint.context_variables_json), expectedContext);
      assert.equal(replayInput.compilerDerivation.triggerDefinitionId, sourceCheckpoint.trigger_id);
      assert.equal(replayInput.compilerDerivation.triggerVersionId, sourceCheckpoint.trigger_version_id);
      assert.equal(replayInput.compilerDerivation.scheduledFor, sourceCheckpoint.scheduled_for);
      assert.equal(
        await compiler.fingerprintPromptCompilerInput(replayInput.compilerInputContract),
        replayInput.compilerInputFingerprint,
      );
      assert.equal(
        await compiler.fingerprintPromptCompilerDerivation(replayInput.compilerDerivation),
        replayInput.compilerDerivationFingerprint,
      );
      assert.equal(compiler.compilePromptContract(replayInput.compilerInputContract), row.compiled_prompt);
    }

    const invalidVariableCases = [
      { ["k".repeat(81)]: "too-long" },
      { [String.fromCodePoint(0x1f600).repeat(81)]: "unicode-too-long" },
      Object.fromEntries(Array.from({ length: 21 }, (_, index) => [`key${index}`, "value"])),
      { value: "x".repeat(2_001) },
      { " Phase ": "one", phase: "two" },
      { ScheduledFor: "FORGED" },
    ];
    for (const variableOverrides of invalidVariableCases) {
      const beforeReplay = counts();
      await assert.rejects(() => execution.replayRun(actor, sourceRun.id, {
        mode: "same_evidence",
        variableOverrides,
      }));
      assertCounts(beforeReplay, [
        "replay_scenarios", "evaluation_suites", "evaluation_runs", "run_intents", "execution_runs",
      ]);
    }

    for (const [index, variables] of invalidVariableCases.entries()) {
      const beforeInvalidSuite = counts();
      await assert.rejects(() => platform.createEvaluationSuite(actor, sourceWorkspace.automation.id, {
        name: `invalid fixture ${index}`,
        fixtures: [{ id: `invalid-${index}`, name: "invalid", variables, expected: {} }],
      }));
      assertCounts(beforeInvalidSuite, [
        "replay_scenarios", "evaluation_suites", "evaluation_runs", "run_intents", "execution_runs",
      ]);
    }

    const suite = await platform.createEvaluationSuite(actor, sourceWorkspace.automation.id, {
      name: "stored fixture",
      fixtures: [{ id: "stored", name: "stored", variables: { region: "KR" }, expected: {} }],
    });
    for (const [index, variables] of invalidVariableCases.entries()) {
      database.prepare("UPDATE evaluation_suites SET fixtures_json = ? WHERE id = ?")
        .run(JSON.stringify([{ id: `stored-${index}`, name: "stored", variables, expected: {} }]), suite.id);
      const beforeEvaluationRun = counts();
      await assert.rejects(() => evaluation.runEvaluationSuite(actor, suite.id));
      assertCounts(beforeEvaluationRun, [
        "replay_scenarios", "evaluation_suites", "evaluation_runs", "run_intents", "execution_runs",
      ]);
    }

    const manualIntent = database.prepare(
      "SELECT * FROM run_intents WHERE automation_id = ? AND trigger_type = 'manual' LIMIT 1",
    ).get(sourceWorkspace.automation.id);
    const sqlLiteral = (value) => value === null ? "NULL" : `'${String(value).replaceAll("'", "''")}'`;
    const cloneIntent = (suffix, overrides) => {
      const select = intentColumns.map((column) => {
        if (column === "id") return sqlLiteral(`run-intent-negative-${suffix}`);
        if (column === "idempotency_key") return sqlLiteral(`manual:negative:${suffix}`);
        return Object.prototype.hasOwnProperty.call(overrides, column) ? overrides[column] : column;
      });
      const statement = database.prepare(
        `INSERT INTO run_intents (${intentColumns.join(",")}) SELECT ${select.join(",")} FROM run_intents WHERE id = ?`,
      );
      return () => statement.run(manualIntent.id);
    };
    assert.throws(cloneIntent("missing-all", {
      compiler_base_contract_json: "NULL",
      compiler_base_fingerprint: "NULL",
      compiler_derivation_json: "NULL",
      compiler_derivation_fingerprint: "NULL",
    }));
    assert.throws(cloneIntent("missing-one", { compiler_derivation_fingerprint: "NULL" }));
    assert.throws(cloneIntent("tampered", { compiler_base_fingerprint: sqlLiteral(`sha256:${"0".repeat(64)}`) }));
    const requiredExecutionInputPaths = [
      "$.capturedAt",
      "$.source",
      "$.variables",
      "$.compilerInputContract",
      "$.compilerInputFingerprint",
      "$.compilerBaseContract",
      "$.compilerBaseFingerprint",
      "$.compilerDerivation",
      "$.compilerDerivationFingerprint",
      "$.compilerInputContract.prompt.id",
      "$.compilerInputContract.memory.snapshotId",
      "$.compilerInputContract.domain.definitionVersionId",
      "$.compilerInputContract.evidence.snapshotId",
      "$.compilerInputContract.previousRun.resultArtifactId",
      "$.compilerInputContract.trigger.scheduledFor",
      "$.compilerInputContract.trigger.label",
      "$.compilerInputContract.trigger.capturedAt",
      "$.compilerInputContract.trigger.source",
      "$.compilerInputContract.trigger.contextVariables",
      "$.compilerDerivation.baseCompilerInputFingerprint",
      "$.compilerDerivation.resolvedCompilerInputFingerprint",
      "$.compilerDerivation.promptVersionId",
      "$.compilerDerivation.memorySnapshotId",
      "$.compilerDerivation.evidenceSnapshotId",
      "$.compilerDerivation.triggerDefinitionId",
      "$.compilerDerivation.triggerVersionId",
      "$.compilerDerivation.scheduledFor",
      "$.compilerDerivation.previousResultArtifactId",
    ];
    for (const [index, jsonPath] of requiredExecutionInputPaths.entries()) {
      const before = Number(database.prepare("SELECT count(*) AS count FROM run_intents").get().count);
      assert.throws(cloneIntent(`json-path-${index}`, {
        execution_input_json: `json_remove(execution_input_json, ${sqlLiteral(jsonPath)})`,
      }), jsonPath);
      assert.equal(
        Number(database.prepare("SELECT count(*) AS count FROM run_intents").get().count),
        before,
        jsonPath,
      );
    }

    const exactSemanticClone = await buildIntentClone(manualIntent, "exact-positive", () => {});
    assert.doesNotThrow(() => insertIntentClone(exactSemanticClone));
    assert.equal(database.prepare("DELETE FROM run_intents WHERE id = ?").run(exactSemanticClone.id).changes, 1);

    const semanticAttackRows = [
      await buildIntentClone(manualIntent, "forged-captured-at", (executionInput) => {
        executionInput.capturedAt = "2099-01-01T00:00:00.000Z";
      }),
      await buildIntentClone(manualIntent, "forged-source", (executionInput) => {
        executionInput.source = "webhook";
      }),
      await buildIntentClone(manualIntent, "forged-server-variable", (executionInput) => {
        executionInput.variables.timezone = "FORGED";
      }),
      ...await Promise.all([
        ["number", 42],
        ["object", { forged: true }],
        ["array", ["forged"]],
        ["boolean", true],
        ["empty", ""],
      ].map(([label, value]) => buildIntentClone(manualIntent, `previous-id-${label}`, (executionInput) => {
        executionInput.compilerInputContract.previousRun.resultArtifactId = value;
        executionInput.compilerDerivation.previousResultArtifactId = value;
      }))),
    ];
    const runIntentCountBeforeSemanticAttacks = Number(
      database.prepare("SELECT count(*) AS count FROM run_intents").get().count,
    );
    const executionRunCountBeforeSemanticAttacks = Number(
      database.prepare("SELECT count(*) AS count FROM execution_runs").get().count,
    );
    for (const attackRow of semanticAttackRows) {
      assert.throws(() => insertIntentClone(attackRow), attackRow.id);
      assert.equal(
        Number(database.prepare("SELECT count(*) AS count FROM run_intents").get().count),
        runIntentCountBeforeSemanticAttacks,
        attackRow.id,
      );
    }
    await execution.consumeQueuedRuns(10);
    assert.equal(
      Number(database.prepare("SELECT count(*) AS count FROM execution_runs").get().count),
      executionRunCountBeforeSemanticAttacks,
    );

    const legacyExecutionInput = `json_remove(execution_input_json,
      '$.compilerInputContract', '$.compilerInputFingerprint',
      '$.compilerBaseContract', '$.compilerBaseFingerprint',
      '$.compilerDerivation', '$.compilerDerivationFingerprint')`;
    for (const compilerVersion of ["schedio-prompt-compiler-v2", "schedio-prompt-compiler-v3"]) {
      const suffix = compilerVersion.endsWith("v2") ? "legacy-v2" : "legacy-v3";
      assert.doesNotThrow(cloneIntent(suffix, {
        prompt_compiler_version: sqlLiteral(compilerVersion),
        execution_input_json: legacyExecutionInput,
        compiler_base_contract_json: "NULL",
        compiler_base_fingerprint: "NULL",
        compiler_derivation_json: "NULL",
        compiler_derivation_fingerprint: "NULL",
      }));
      assert.equal(database.prepare("DELETE FROM run_intents WHERE id = ?").run(`run-intent-negative-${suffix}`).changes, 1);
    }
    assert.equal(database.prepare("PRAGMA foreign_key_check").all().length, 0);
  } finally {
    await rm(testRoot, { recursive: true, force: true }).catch(() => {});
  }
});

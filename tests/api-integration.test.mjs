import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  mkdir,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { once } from "node:events";
import { createServer } from "node:net";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wrangler = path.join(root, "node_modules", "wrangler", "bin", "wrangler.js");
const config = path.join(root, "dist", "server", "wrangler.json");
const scheduledCompilerLineageHelper = path.join(
  root,
  "tests",
  "helpers",
  "rebuild-scheduled-compiler-lineage.ts",
);
const restoreConfig = path.join(root, "tests", "wrangler.restore.jsonc");
const persistPath = path.join(root, "dist", "server", ".wrangler", "state");
const ownerEmail = `integration-${Date.now()}@example.com`;
const otherEmail = `other-${Date.now()}@example.com`;
const ownerHeaders = {
  "oai-authenticated-user-email": ownerEmail,
  "oai-authenticated-user-full-name": "Integration User",
};
const expectedPortfolioV27PackRef = Object.freeze({
  id: "portfolio-tracker",
  version: "2.7.0",
  contractVersion: "1.0",
  implementationDigest: "sha256:d3f1b99c2fead957b3fcd45cb864e2d5adfd9d8ec517e540344a32dc9daf94bf",
});
const expectedPortfolioV27EvaluatorRef = Object.freeze({
  id: "portfolio-publication-quality",
  version: "2.4.0",
  implementationDigest: "sha256:a819389151f4d45611e07f72265feaadc3d036432b56c4f6b8e9a5668677ef0c",
  packRef: expectedPortfolioV27PackRef,
});
const expectedPortfolioV27ProviderRef = Object.freeze({
  providerId: "yahoo_finance_chart_context",
  version: "1.0.0",
  implementationDigest: "sha256:600b06d3070358a4462e809347a1191d9b2d3a8648db9c6292c5f117b2638ed7",
  configDigest: "sha256:7894f26a21bbe4fe5a106f91b09603e8a8cb96954d6b37d5616090a0527df922",
  packRef: expectedPortfolioV27PackRef,
});
const expectedPortfolioV27AdapterRef = Object.freeze({
  adapterId: "portfolio_market_snapshot",
  version: "portfolio-market-adapter-v5",
  implementationDigest: "sha256:db599fdbfc3c051977a1fe7ea4556a56538349b8f35ab3a43e81191108eb06af",
});
const expectedPortfolioCalendars = Object.freeze([{
  id: "xkrx_official_sessions",
  version: "2026.1",
  implementationDigest: "sha256:8f68d7b5b9fdf1bbfd5be8f2b78a7037b3cc0fead0028dc6527706579ab71dea",
  sourcePackRef: Object.freeze({
    id: "portfolio-tracker",
    version: "2.6.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:59d09d1c1b8153be138db08140b8d1226492866e507d5091d158cbc7d6c0b05a",
  }),
}, {
  id: "xnys_official_sessions",
  version: "2026-2028.1",
  implementationDigest: "sha256:4b65f866e8b7800b3d6bd5f483405b6d2c66ee1ff921047b6ca112efdf35857a",
  sourcePackRef: Object.freeze({
    id: "portfolio-tracker",
    version: "2.6.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:59d09d1c1b8153be138db08140b8d1226492866e507d5091d158cbc7d6c0b05a",
  }),
}]);
const expectedPortfolioCalendarRefs = Object.freeze({
  KR: "calendar-provider/xkrx_official_sessions/2026.1/sha256:8f68d7b5b9fdf1bbfd5be8f2b78a7037b3cc0fead0028dc6527706579ab71dea",
  US: "calendar-provider/xnys_official_sessions/2026-2028.1/sha256:4b65f866e8b7800b3d6bd5f483405b6d2c66ee1ff921047b6ca112efdf35857a",
});
const expectedPortfolioScheduleTemplates = Object.freeze([{
  id: "kr-market-sessions",
  version: "2.0.0",
  scheduleTriggers: [
    ["\uD55C\uAD6D \uC7A5 \uC2DC\uC791 \uC804", "08:30", "Asia/Seoul", { market: "KR", session: "pre_open" }],
    ["\uD55C\uAD6D \uC7A5 \uC911", "12:00", "Asia/Seoul", { market: "KR", session: "intraday" }],
    ["\uD55C\uAD6D \uC7A5 \uB9C8\uAC10 \uC804", "15:10", "Asia/Seoul", { market: "KR", session: "pre_close" }],
  ],
}, {
  id: "us-market-sessions",
  version: "2.0.0",
  scheduleTriggers: [
    ["\uBBF8\uAD6D \uC7A5 \uC2DC\uC791 \uC804", "08:30", "America/New_York", { market: "US", session: "pre_open" }],
    ["\uBBF8\uAD6D \uC7A5 \uC911", "12:30", "America/New_York", { market: "US", session: "intraday" }],
    ["\uBBF8\uAD6D \uC7A5 \uB9C8\uAC10 \uC804", "15:30", "America/New_York", { market: "US", session: "pre_close" }],
  ],
}, {
  id: "us-open-plus-30",
  version: "1.0.0",
  scheduleTriggers: [
    ["\uBBF8\uAD6D\uC7A5 10:00 ET \uC810\uAC80", "10:00", "America/New_York", { market: "US", session: "open_plus_30" }],
  ],
}]);
let server;
let serverOutput = "";
let baseUrl = "";

function dashboardPath(selectedId) {
  const now = Date.now();
  const params = new URLSearchParams({
    from: new Date(now - 24 * 60 * 60 * 1_000).toISOString(),
    to: new Date(now + 2 * 24 * 60 * 60 * 1_000).toISOString(),
  });
  if (selectedId) params.set("selected", selectedId);
  return `/api/dashboard?${params.toString()}`;
}

async function availablePort() {
  const probe = createServer();
  probe.unref();
  await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
  });
  const address = probe.address();
  if (!address || typeof address === "string") throw new Error("Unable to reserve an integration port.");
  await new Promise((resolve, reject) => probe.close((error) => (error ? reject(error) : resolve())));
  return address.port;
}

function withPersistence(args) {
  if (args[0] === "d1" && args[1] === "export") {
    return args;
  }
  return args.includes("--persist-to") ? args : [...args, "--persist-to", persistPath];
}

function wranglerCommand(args, options = {}) {
  const result = spawnSync(process.execPath, [wrangler, ...withPersistence(args)], {
    cwd: root,
    encoding: "utf8",
    ...options,
  });
  if (result.status !== 0) {
    throw new Error(
      `Wrangler command failed (${result.status}).\n${result.stdout}\n${result.stderr}`,
    );
  }
  return result.stdout;
}

function wranglerFailure(args) {
  const result = spawnSync(process.execPath, [wrangler, ...withPersistence(args)], {
    cwd: root,
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0, `Expected Wrangler command to fail: ${args.join(" ")}`);
  return `${result.stdout}\n${result.stderr}`;
}

function epochCommand(args) {
  const result = spawnSync(process.execPath, [
    path.join(root, "scripts", "migration-epoch", "d1-cli.mjs"),
    ...args,
    "--persist-to",
    persistPath,
  ], { cwd: root, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`Epoch planner command failed (${result.status}).\n${result.stdout}\n${result.stderr}`);
  }
  return result.stdout;
}

function sqlLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function rebuildScheduledCompilerLineage(input) {
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", scheduledCompilerLineageHelper],
    {
      cwd: root,
      encoding: "utf8",
      input: JSON.stringify(input),
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  assert.equal(
    result.status,
    0,
    `Scheduled compiler lineage helper failed.\n${result.stdout}\n${result.stderr}`,
  );
  return JSON.parse(result.stdout);
}

function rebindModelProfileJson(sourceModelProfileJson, compiledPrompt) {
  const sourceModelProfile = JSON.parse(sourceModelProfileJson);
  const modelProfile = sourceModelProfile.costEnvelope
    ? {
        ...sourceModelProfile,
        costEnvelope: {
          ...sourceModelProfile.costEnvelope,
          inputTokenLimit: new TextEncoder().encode(compiledPrompt).byteLength,
        },
      }
    : sourceModelProfile;
  return JSON.stringify(modelProfile);
}

const runIntentCloneColumns = [
  "id", "automation_id", "trigger_definition_id", "trigger_version_id",
  "trigger_type", "scheduled_for", "idempotency_key", "status", "missed_run_policy",
  "payload_json", "context_variables_json", "prompt_version_id",
  "prompt_compiler_version", "memory_snapshot_id", "memory_schema_version_id",
  "memory_schema_version", "domain_definition_version_id", "domain_definition_version",
  "pack_ref_json", "evidence_requirements_json", "evidence_adapter_refs_json",
  "model_profile_json", "result_schema_ref_json", "result_validator_version",
  "quality_policy_ref_json", "publication_policy_ref_json", "publication_pipeline_ref_json",
  "evidence_quality_decision_json", "execution_input_json", "evidence_items_json",
  "compiler_base_contract_json", "compiler_base_fingerprint",
  "compiler_derivation_json", "compiler_derivation_fingerprint",
  "evidence_coverage_json", "compiled_prompt", "input_hash", "error_code", "created_at",
];

function cloneRunIntentSql(sourceId, newId, overrides = {}) {
  const projection = runIntentCloneColumns.map((column) => (
    column === "id" ? sqlLiteral(newId) : overrides[column] ?? column
  ));
  return `INSERT INTO run_intents (${runIntentCloneColumns.join(",")})
    SELECT ${projection.join(",")} FROM run_intents WHERE id=${sqlLiteral(sourceId)}`;
}

const executionRunCloneColumns = [
  "id", "automation_id", "trigger", "status", "prompt_version", "prompt_version_id",
  "memory_version", "memory_snapshot_id", "memory_schema_version", "domain_definition_version",
  "evidence_snapshot_id", "checkpoint_id", "run_intent_id", "trigger_definition_id",
  "trigger_version_id", "context_variables_json", "model_profile_json", "quality_policy_ref_json",
  "publication_policy_ref_json", "publication_pipeline_ref_json",
  "evidence_quality_decision_json", "pack_id",
  "pack_version", "pack_contract_version", "pack_implementation_digest", "parent_run_id",
  "idempotency_key", "input_json", "input_hash", "compiled_prompt", "scheduled_for",
  "available_at", "started_at", "completed_at", "duration_ms", "provider", "model",
  "usage_json", "attempt", "max_attempts", "lease_token", "lease_until", "heartbeat_at",
  "cancel_requested_at", "error_stage", "error_code", "error_message", "retryable",
  "recovery_action", "created_at",
];

function cloneExecutionRunSql(sourceId, newId, overrides = {}) {
  const projection = executionRunCloneColumns.map((column) => (
    column === "id" ? sqlLiteral(newId) : overrides[column] ?? column
  ));
  return `INSERT INTO execution_runs (${executionRunCloneColumns.join(",")})
    SELECT ${projection.join(",")} FROM execution_runs WHERE id=${sqlLiteral(sourceId)}`;
}

const checkpointCloneColumns = [
  "id", "run_id", "automation_id", "run_intent_id", "trigger_id", "trigger_version_id",
  "scheduled_for", "context_variables_json", "prompt_version_id", "prompt_compiler_version",
  "memory_snapshot_id", "memory_schema_version", "domain_definition_version", "pack_ref_json",
  "evidence_requirements_json", "evidence_adapter_refs_json", "evidence_snapshot_id",
  "result_validator_version", "model", "model_profile_json", "result_schema_ref_json",
  "quality_policy_ref_json", "publication_policy_ref_json", "publication_pipeline_ref_json",
  "evidence_quality_decision_json", "created_at",
];

function cloneCheckpointSql(sourceId, newId, overrides = {}) {
  const projection = checkpointCloneColumns.map((column) => (
    column === "id" ? sqlLiteral(newId) : overrides[column] ?? column
  ));
  return `INSERT INTO execution_checkpoints (${checkpointCloneColumns.join(",")})
    SELECT ${projection.join(",")} FROM execution_checkpoints WHERE id=${sqlLiteral(sourceId)}`;
}

function assertPublicationLineageCloneInventory() {
  for (const [table, columns] of [
    ["run_intents", runIntentCloneColumns],
    ["execution_runs", executionRunCloneColumns],
    ["execution_checkpoints", checkpointCloneColumns],
  ]) {
    for (const column of ["publication_policy_ref_json", "publication_pipeline_ref_json"]) {
      assert.equal(
        columns.filter((candidate) => candidate === column).length,
        1,
        `${table} clone inventory must preserve ${column} exactly once`,
      );
    }
  }
}

async function waitForServer() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}${dashboardPath()}`, {
        headers: { ...ownerHeaders, connection: "close" },
      });
      if (response.ok) return;
    } catch {
      // The worker is still starting.
    }
    if (server?.exitCode !== null) {
      throw new Error(`Wrangler preview exited during readiness.\n${serverOutput}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Wrangler preview did not start.\n${serverOutput}`);
}

async function startServer({ simulator, configPath = config, internalSecret }) {
  serverOutput = "";
  const port = await availablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  const args = [
    wrangler,
    "dev",
    "--local",
    "--port",
    String(port),
    "--config",
    configPath,
    "--persist-to",
    persistPath,
  ];
  if (simulator) {
    args.push("--var", "SCHEDIO_SIMULATOR_MODE:enabled");
  }
  if (internalSecret) {
    args.push("--var", `SCHEDIO_INTERNAL_SECRET:${internalSecret}`);
  }
  server = spawn(process.execPath, args, {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (chunk) => { serverOutput += chunk.toString(); });
  server.stderr.on("data", (chunk) => { serverOutput += chunk.toString(); });
  server.once("error", (error) => { serverOutput += `\nchild error: ${error.stack ?? error.message}`; });
  await waitForServer();
  // Miniflare can drop the first pooled connection after an in-process restart.
  // A second read-only readiness pass prevents retrying state-changing requests.
  await waitForServer();
}

async function stopServer() {
  if (!server || server.exitCode !== null) return;
  const stoppingServer = server;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(stoppingServer.pid), "/T", "/F"], {
      cwd: root,
      stdio: "ignore",
    });
  } else {
    stoppingServer.kill("SIGTERM");
  }
  await Promise.race([
    once(stoppingServer, "exit"),
    new Promise((resolve) => setTimeout(resolve, 5_000)),
  ]);
  server = undefined;
  baseUrl = "";
}

async function request(pathname, init = {}, headers = ownerHeaders) {
  let response;
  try {
    response = await fetch(`${baseUrl}${pathname}`, {
      ...init,
      signal: init.signal ?? AbortSignal.timeout(15_000),
      headers: {
        accept: "application/json",
        connection: "close",
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...headers,
        ...init.headers,
      },
    });
  } catch (error) {
    throw new Error(
      `Request ${pathname} failed.\n${serverOutput.slice(-4_000)}`,
      { cause: error },
    );
  }
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch (error) {
    throw new Error(
      `Request ${pathname} returned non-JSON HTTP ${response.status}: ${text.slice(0, 500)}\n${serverOutput.slice(-4_000)}`,
      { cause: error },
    );
  }
  return { response, body };
}

async function submitAutomationCreate(input) {
  return request("/api/automations", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

async function createAutomationFromExactPreview(draft, preview) {
  assert.equal(preview.response.status, 200, JSON.stringify(preview.body));
  assert.ok(preview.body.compilerPreview);
  return submitAutomationCreate({
    ...draft,
    compilerPreview: preview.body.compilerPreview,
  });
}

async function verifyQualityPolicyUpgrade(context) {
  // Partial legacy prefixes are no longer auto-upgraded. The epoch classifier
  // covers this fixture in migration-epoch-runner.test.mjs and standard
  // integration always enters through the approved empty planner path.
  if (process.env.SCHEDIO_RUN_SEALED_LEGACY_FIXTURE !== "1") return;
  const upgradeRoot = path.join(root, "tests", ".tmp", `v04-upgrade-${process.pid}`);
  const upgradeMigrations = path.join(upgradeRoot, "migrations");
  const upgradeConfig = path.join(upgradeRoot, "wrangler.json");
  const databaseName = `schedio-v04-upgrade-${process.pid}`;
  await rm(upgradeRoot, { recursive: true, force: true });
  await mkdir(upgradeMigrations, { recursive: true });
  context.after(async () => rm(upgradeRoot, { recursive: true, force: true }));
  await writeFile(upgradeConfig, JSON.stringify({
    name: databaseName,
    main: "../../../dist/server/index.js",
    compatibility_date: "2026-07-23",
    compatibility_flags: ["nodejs_compat"],
    d1_databases: [{
      binding: "DB",
      database_name: databaseName,
      database_id: "00000000-0000-4000-8000-000000000013",
      migrations_dir: "./migrations",
    }],
  }), "utf8");
  const migrationFiles = (await readdir(path.join(root, "drizzle")))
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort();
  const baselineFiles = migrationFiles.filter((name) => Number(name.slice(0, 4)) <= 12);
  assert.ok(baselineFiles.some((name) => name.startsWith("0000_")));
  assert.ok(baselineFiles.some((name) => name.startsWith("0012_")));
  for (const name of baselineFiles) {
    await writeFile(
      path.join(upgradeMigrations, name),
      await readFile(path.join(root, "drizzle", name)),
    );
  }
  wranglerCommand([
    "d1", ["migr", "ations"].join(""), "apply", databaseName, "--local", "--config", upgradeConfig,
  ]);
  const safeDefaultPolicy = JSON.stringify({
    contractVersion: "1.0",
    policyVersion: "safe-default-v1",
    actions: {
      missingRequired: "data_insufficient",
      failedRequired: "data_insufficient",
      staleRequired: "data_insufficient",
      unknownFreshness: "data_insufficient",
      adapterRefMismatch: "fail",
    },
  });
  const unsupportedCustomPolicy = JSON.stringify({
    contractVersion: "1.0",
    policyVersion: "unsupported-custom-before-0013",
    actions: {
      missingRequired: "fail",
      failedRequired: "fail",
      staleRequired: "fail",
      unknownFreshness: "fail",
      adapterRefMismatch: "fail",
    },
  });
  const untrustedPolicyRef = {
    domainDefinitionVersionId: "v04-upgrade-custom",
    domainDefinitionVersion: 2,
    contractVersion: "1.0",
    policyVersion: "unsupported-custom-before-0013",
    policyDigest: `sha256:${"1".repeat(64)}`,
    evaluatorVersion: "schedio-evidence-quality-evaluator-v1",
  };
  const untrustedDecision = {
    outcome: "pass",
    policyRef: untrustedPolicyRef,
    violations: [],
    requirementIds: [],
    evidenceItemIds: [],
  };
  wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig, "--command",
    `INSERT INTO automations (
       id, workspace_id, owner_id, name, description, schedule_label, schedule_kind,
       weekdays_json, time, timezone, holiday_policy, holidays_json, owner, model,
       output_template, status, prompt_version, memory_version, domain_pack_id,
       domain_definition_version, memory_schema_version, revision, legacy_next_run_at,
       next_run_at, created_at, updated_at
     ) VALUES (
       'v04-upgrade-automation', 'workspace', 'owner', 'Upgrade fixture', '', 'Daily', 'daily',
       '[]', '09:00', 'UTC', 'run', '[]', 'owner', 'simulator', 'briefing', 'active',
       1, 1, 'generic', 2, 1, 1, '2030-01-01T09:00:00.000Z',
       '2030-01-01T09:00:00.000Z', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
     );
     INSERT INTO domain_definition_versions (
       id, automation_id, version, kind, pack_id, pack_version, pack_contract_version,
       pack_implementation_digest, name, description, memory_schema_version,
       report_schema_json, prompt_fragment, data_requirements_json,
       evidence_requirements_json, evidence_quality_policy_json, validation_rules_json,
       feedback_mappings_json, previous_version_id, created_by_id, created_at
     ) VALUES
       ('v04-upgrade-safe', 'v04-upgrade-automation', 1, 'generic', 'generic', '1.0.0',
        '1.0', 'sha256:legacy', 'Safe', '', 1, NULL, NULL, '[]', '[]',
        ${sqlLiteral(safeDefaultPolicy)}, '[]', '[]', NULL, 'owner', CURRENT_TIMESTAMP),
       ('v04-upgrade-custom', 'v04-upgrade-automation', 2, 'user_defined', 'generic', '1.0.0',
        '1.0', 'sha256:legacy', 'Custom', '', 1, NULL, NULL, '[]', '[]',
        ${sqlLiteral(unsupportedCustomPolicy)}, '[]', '[]', 'v04-upgrade-safe', 'owner', CURRENT_TIMESTAMP);
     INSERT INTO prompt_versions (
       id, automation_id, version, instruction, output_instruction, change_reason,
       previous_version_id, created_by, created_by_id, created_at
     ) VALUES ('v04-upgrade-prompt', 'v04-upgrade-automation', 1, 'Pinned prompt',
       'Pinned output', 'Fixture', NULL, 'user', 'owner', CURRENT_TIMESTAMP);
     INSERT INTO memory_schema_versions (
       id, automation_id, version, mode, schema_json, change_reason,
       previous_version_id, created_by_id, created_at
     ) VALUES ('v04-upgrade-schema', 'v04-upgrade-automation', 1, 'schemaless', NULL,
       'Fixture', NULL, 'owner', CURRENT_TIMESTAMP);
     INSERT INTO memory_snapshots (
       id, automation_id, version, items_json, records_json, schema_version,
       domain_definition_version, created_by_id, created_at
     ) VALUES ('v04-upgrade-snapshot', 'v04-upgrade-automation', 1, '[]', '[]', 1, 2,
       'owner', CURRENT_TIMESTAMP);
     INSERT INTO automation_triggers (
       id, automation_id, trigger_type, name, enabled, is_compatibility_primary,
       active_version_id, next_run_at, revision, missed_run_policy, config_json,
       created_at, updated_at
     ) VALUES ('v04-upgrade-trigger', 'v04-upgrade-automation', 'schedule', 'Upgrade schedule',
       1, 1, 'v04-upgrade-trigger-v1', '2030-01-01T09:00:00.000Z', 1, 'run_once',
       '{"scheduleKind":"daily","weekdays":[],"time":"09:00","timezone":"UTC","holidayPolicy":"run","holidays":[],"contextVariables":{}}',
       CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
     INSERT INTO schedule_trigger_definition_versions (
       id, trigger_id, version, previous_version_id, created_by_id, created_at,
       change_reason, label, schedule_kind, time, timezone, weekdays_json,
       holiday_policy, holidays_json, missed_run_policy, context_variables_json,
       calendar_ref
     ) VALUES ('v04-upgrade-trigger-v1', 'v04-upgrade-trigger', 1, NULL, 'owner',
       CURRENT_TIMESTAMP, 'Fixture', 'Upgrade schedule', 'daily', '09:00', 'UTC', '[]',
       'run', '[]', 'run_once', '{}', NULL);
     INSERT INTO run_intents (
       id, automation_id, trigger_definition_id, trigger_version_id, trigger_type,
       scheduled_for, idempotency_key, status, missed_run_policy, payload_json,
       context_variables_json, prompt_version_id, prompt_compiler_version,
       memory_snapshot_id, memory_schema_version_id, memory_schema_version,
       domain_definition_version_id, domain_definition_version, pack_ref_json,
       evidence_requirements_json, evidence_adapter_refs_json, model_profile_json,
       result_schema_ref_json, result_validator_version, quality_policy_ref_json,
       evidence_quality_decision_json, execution_input_json, evidence_items_json,
       evidence_coverage_json, compiled_prompt, input_hash, created_at
     ) VALUES (
       'v04-upgrade-untrusted-intent', 'v04-upgrade-automation', 'v04-upgrade-trigger',
       'v04-upgrade-trigger-v1', 'schedule', '2030-01-01T09:00:00.000Z',
       'schedule:v04-upgrade-trigger-v1:2030-01-01T09:00:00.000Z', 'pending', 'run_once',
       '{}', '{}', 'v04-upgrade-prompt', 'schedio-prompt-compiler-v2',
       'v04-upgrade-snapshot', 'v04-upgrade-schema', 1, 'v04-upgrade-custom', 2,
       '{"id":"generic","version":"1.0.0","contractVersion":"1.0","implementationDigest":"sha256:legacy"}',
       '[]', '[]', '{"provider":"simulator","model":"simulator"}',
       '{"domainDefinitionVersionId":"v04-upgrade-custom","schema":null}',
       'schedio-result-validator-v2', ${sqlLiteral(JSON.stringify(untrustedPolicyRef))},
       ${sqlLiteral(JSON.stringify(untrustedDecision))},
       '{"trigger":"scheduled","variables":{},"capturedAt":"2030-01-01T09:00:00.000Z"}',
       '[]', '{"required":0,"satisfied":0,"missingRequirementIds":[]}',
       'Pinned prompt', 'fixture-input-hash', CURRENT_TIMESTAMP
     );
     INSERT INTO automations (
       id, workspace_id, owner_id, name, description, schedule_label, schedule_kind,
       weekdays_json, time, timezone, holiday_policy, holidays_json, owner, model,
       output_template, status, prompt_version, memory_version, domain_pack_id,
       domain_definition_version, memory_schema_version, revision, legacy_next_run_at,
       next_run_at, created_at, updated_at
     ) VALUES (
       'v05-upgrade-portfolio', ${sqlLiteral(`personal:${ownerEmail}`)}, ${sqlLiteral(ownerEmail)},
       'Historical pack fixture', '', 'Daily', 'daily', '[]', '09:00', 'UTC', 'run', '[]',
       ${sqlLiteral(ownerEmail)}, 'simulator', 'briefing', 'active', 1, 1,
       'portfolio-tracker', 1, 1, 1, '2031-01-01T09:00:00.000Z',
       '2031-01-01T09:00:00.000Z', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
     );
     INSERT INTO prompt_versions (
       id, automation_id, version, instruction, output_instruction, change_reason,
       previous_version_id, created_by, created_by_id, created_at
     ) VALUES ('v05-upgrade-portfolio-prompt', 'v05-upgrade-portfolio', 1,
       'Historical portfolio prompt', 'Return structured output', 'Fixture', NULL,
       'user', ${sqlLiteral(ownerEmail)}, CURRENT_TIMESTAMP);
     INSERT INTO memory_schema_versions (
       id, automation_id, version, mode, schema_json, change_reason,
       previous_version_id, created_by_id, created_at
     ) VALUES ('v05-upgrade-portfolio-schema', 'v05-upgrade-portfolio', 1,
       'schemaless', NULL, 'Historical fixture', NULL, ${sqlLiteral(ownerEmail)}, CURRENT_TIMESTAMP);
     INSERT INTO domain_definition_versions (
       id, automation_id, version, kind, pack_id, pack_version, pack_contract_version,
       pack_implementation_digest, name, description, memory_schema_version,
       report_schema_json, prompt_fragment, data_requirements_json,
       evidence_requirements_json, evidence_quality_policy_json, validation_rules_json,
       feedback_mappings_json, previous_version_id, created_by_id, created_at
     ) VALUES ('v05-upgrade-portfolio-domain', 'v05-upgrade-portfolio', 1, 'predefined',
       'portfolio-tracker', '1.0.0', '1.0',
       'sha256:cd8ca9de05056c81f19c36279e225b0baeb8b4bf950f18eb6a5f10c36bcf1be8',
       'Historical portfolio', '', 1, NULL, NULL, '[]', '[]',
       ${sqlLiteral(safeDefaultPolicy)}, '[]', '[]', NULL, ${sqlLiteral(ownerEmail)}, CURRENT_TIMESTAMP);
     INSERT INTO memory_records (
       id, automation_id, namespace, record_type, record_key, label, value_json,
       management_state, management_note, priority, tags_json, schema_version,
       provenance_json, effective_at, source_run_id, updated_by, updated_by_id, updated_at
     ) VALUES ('v05-upgrade-position', 'v05-upgrade-portfolio', 'portfolio', 'position',
       'example-usd', 'EXAMPLE historical',
       '{"symbol":"EXAMPLE","market":"US","quantity":5,"averageCost":100,"currency":"USD"}',
       'tracking', NULL, 70, '["position"]', 1,
       ${sqlLiteral(JSON.stringify({ source: "user", actorId: ownerEmail }))}, NULL, NULL,
       'user', ${sqlLiteral(ownerEmail)}, CURRENT_TIMESTAMP);
     INSERT INTO memory_snapshots (
       id, automation_id, version, items_json, records_json, schema_version,
       domain_definition_version, created_by_id, created_at
     ) SELECT 'v05-upgrade-portfolio-snapshot', 'v05-upgrade-portfolio', 1, '[]',
       json_group_array(json_object(
         'id', id, 'automationId', automation_id, 'namespace', namespace,
         'recordType', record_type, 'key', record_key, 'label', label,
         'value', json(value_json), 'managementState', management_state,
         'priority', priority, 'tags', json(tags_json), 'schemaVersion', schema_version,
         'provenance', json(provenance_json), 'updatedBy', updated_by,
         'updatedById', updated_by_id, 'updatedAt', updated_at
       )), 1, 1, ${sqlLiteral(ownerEmail)}, CURRENT_TIMESTAMP
     FROM memory_records WHERE id='v05-upgrade-position'`,
  ]);
  const incrementalFiles = migrationFiles.filter((name) => Number(name.slice(0, 4)) > 12);
  assert.ok(incrementalFiles.some((name) => name.startsWith("0013_")));
  assert.ok(incrementalFiles.some((name) => name.startsWith("0014_")));
  assert.ok(incrementalFiles.some((name) => name.startsWith("0015_")));
  assert.ok(incrementalFiles.some((name) => name.startsWith("0016_")));
  assert.ok(incrementalFiles.some((name) => name.startsWith("0017_")));
  assert.ok(incrementalFiles.some((name) => name.startsWith("0018_")));
  assert.ok(incrementalFiles.some((name) => name.startsWith("0019_")));
  assert.ok(incrementalFiles.some((name) => name.startsWith("0020_")));
  for (const name of incrementalFiles) {
    await writeFile(path.join(upgradeMigrations, name), await readFile(path.join(root, "drizzle", name)));
  }
  wranglerCommand([
    "d1", ["migr", "ations"].join(""), "apply", databaseName, "--local", "--config", upgradeConfig,
  ]);
  wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command",
    `INSERT INTO execution_runs (
       id, automation_id, trigger, status, prompt_version, prompt_version_id,
       memory_version, memory_snapshot_id, memory_schema_version,
       domain_definition_version, pack_id, pack_version, pack_contract_version,
       pack_implementation_digest, idempotency_key, input_json, input_hash,
       compiled_prompt, available_at, completed_at, created_at
     ) VALUES (
       'v06-r1-upgrade-run', 'v04-upgrade-automation', 'manual', 'succeeded', 1,
       'v04-upgrade-prompt', 1, 'v04-upgrade-snapshot', 1, 2, 'generic', '1.0.0',
       '1.0', 'sha256:legacy', 'v06-r1-upgrade-run', '{}', 'upgrade-input',
       'Upgrade prompt', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
     );
     INSERT INTO result_artifacts (
       id, run_id, raw_output, raw_output_ref, raw_output_bytes,
       structured_result_json, normalization_status, renderer_version,
       validation_summary_json, created_at
     ) VALUES (
       'v06-r1-upgrade-artifact', 'v06-r1-upgrade-run', 'upgrade raw', NULL, 11,
       '{}', 'strict', 'upgrade-fixture', NULL, CURRENT_TIMESTAMP
     );
     UPDATE result_artifacts
       SET raw_output=raw_output, raw_output_ref=raw_output_ref, raw_output_bytes=raw_output_bytes
       WHERE id='v06-r1-upgrade-artifact'`,
  ]);
  assert.match(wranglerFailure([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command",
    `UPDATE result_artifacts SET raw_output='forged', raw_output_bytes=6
     WHERE id='v06-r1-upgrade-artifact'`,
  ]), /result artifact raw output is purge-only/i);
  wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command",
    `UPDATE result_artifacts
     SET raw_output=NULL, raw_output_ref=NULL, raw_output_bytes=0
     WHERE id='v06-r1-upgrade-artifact'`,
  ]);
  assert.match(wranglerFailure([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command",
    `UPDATE result_artifacts SET raw_output='rehydrated', raw_output_bytes=10
     WHERE id='v06-r1-upgrade-artifact'`,
  ]), /result artifact raw output is purge-only/i);
  const upgradeRawTerminal = JSON.parse(wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command",
    `SELECT raw_output, raw_output_ref, raw_output_bytes
     FROM result_artifacts WHERE id='v06-r1-upgrade-artifact'`,
    "--json",
  ]))[0].results[0];
  assert.deepEqual(upgradeRawTerminal, {
    raw_output: null,
    raw_output_ref: null,
    raw_output_bytes: 0,
  });
  wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command",
    `DELETE FROM result_artifacts WHERE id='v06-r1-upgrade-artifact';
     DELETE FROM execution_runs WHERE id='v06-r1-upgrade-run'`,
  ]);
  const rows = JSON.parse(wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command",
    `SELECT id, evidence_quality_policy_digest AS digest,
            evidence_quality_evaluator_version AS evaluator,
            memory_ui_schema_json AS memory_ui_schema
     FROM domain_definition_versions ORDER BY version`,
    "--json",
  ]))[0].results;
  assert.deepEqual(rows.find((row) => row.id === "v04-upgrade-safe"), {
    id: "v04-upgrade-safe",
    digest: "sha256:31af5bee0a7358c0624654c1de35dd2fac22fbb6714a6d6bbfe08a3fea855b19",
    evaluator: "schedio-evidence-quality-evaluator-v1",
    memory_ui_schema: null,
  });
  assert.deepEqual(rows.find((row) => row.id === "v04-upgrade-custom"), {
    id: "v04-upgrade-custom", digest: null, evaluator: null, memory_ui_schema: null,
  });
  assert.deepEqual(rows.find((row) => row.id === "v05-upgrade-portfolio"), undefined);
  assert.deepEqual(rows.find((row) => row.id === "v05-upgrade-portfolio-domain"), {
    id: "v05-upgrade-portfolio-domain",
    digest: "sha256:31af5bee0a7358c0624654c1de35dd2fac22fbb6714a6d6bbfe08a3fea855b19",
    evaluator: "schedio-evidence-quality-evaluator-v1",
    memory_ui_schema: null,
  });
  assert.match(wranglerFailure([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command",
    `UPDATE domain_definition_versions
     SET evidence_quality_policy_digest='sha256:${"0".repeat(64)}',
         evidence_quality_evaluator_version='schedio-evidence-quality-evaluator-v1'
     WHERE id='v04-upgrade-custom'`,
  ]), /immutable/i);
  await startServer({ simulator: true, configPath: upgradeConfig });
  const historicalPackWorkspace = await request("/api/automations/v05-upgrade-portfolio");
  assert.equal(historicalPackWorkspace.response.status, 200, JSON.stringify(historicalPackWorkspace.body));
  assert.equal(historicalPackWorkspace.body.domainDefinition.packRef.version, "1.0.0");
  assert.equal(historicalPackWorkspace.body.domainDefinition.packRef.implementationDigest, "sha256:cd8ca9de05056c81f19c36279e225b0baeb8b4bf950f18eb6a5f10c36bcf1be8");
  assert.equal(historicalPackWorkspace.body.domainDefinition.memoryUiSchema.contractVersion, "1.0");
  const historicalPackRun = await request("/api/automations/v05-upgrade-portfolio/runs", {
    method: "POST",
    body: JSON.stringify({ variables: { historical: "true" } }),
  });
  assert.equal(historicalPackRun.response.status, 201, JSON.stringify(historicalPackRun.body));
  assert.equal(historicalPackRun.body.packRef.version, "1.0.0");
  assert.ok(historicalPackRun.body.runIntentId);
  assert.equal(historicalPackRun.body.memoryVersion, 1);
  assert.match(historicalPackRun.body.compiledPrompt, /"quantity":5/);
  const historicalPackFeedback = await request(`/api/runs/${historicalPackRun.body.id}/feedback/preview`, {
    method: "POST",
    body: JSON.stringify({
      mode: "structured",
      input: { symbol: "EXAMPLE", side: "buy", quantity: 2, price: 130, executedAt: "2026-07-29T12:00:00Z" },
    }),
  });
  assert.equal(historicalPackFeedback.response.status, 201, JSON.stringify(historicalPackFeedback.body));
  assert.equal(historicalPackFeedback.body.operations.length, 1);
  assert.equal(historicalPackFeedback.body.operations[0].recordType, "transaction");
  assert.equal((await request("/api/automations/v05-upgrade-portfolio")).body.memoryRecords.length, 1);
  assert.equal((await request(`/api/automations/v05-upgrade-portfolio/memory-mutations/${historicalPackFeedback.body.id}/reject`, { method: "POST" })).response.status, 200);

  let historicalWorkspace = (await request("/api/automations/v05-upgrade-portfolio")).body;
  const upgradeToCurrent = await request("/api/automations/v05-upgrade-portfolio/domain", {
    method: "POST",
    body: JSON.stringify({
      expectedRevision: historicalWorkspace.automation.revision,
      expectedMemoryVersion: historicalWorkspace.automation.memoryVersion,
      expectedSchemaVersion: historicalWorkspace.automation.memorySchemaVersion,
      kind: "predefined",
      packId: "portfolio-tracker",
      name: "Current portfolio contract",
      description: "Exact v2.1 upgrade fixture",
      memorySchemaMode: "json_schema",
      dataRequirements: [],
      validationRules: [],
      migrationOperations: [],
      changeReason: "Exercise exact historical restore",
    }),
  });
  assert.equal(upgradeToCurrent.response.status, 201, JSON.stringify(upgradeToCurrent.body));
  assert.equal(upgradeToCurrent.body.proposedDomainDefinition.packRef.version, "2.1.0");
  assert.equal((await request(`/api/automations/v05-upgrade-portfolio/memory-mutations/${upgradeToCurrent.body.id}/approve`, { method: "POST" })).response.status, 200);
  historicalWorkspace = (await request("/api/automations/v05-upgrade-portfolio")).body;
  assert.equal(historicalWorkspace.domainDefinition.packRef.version, "2.1.0");
  assert.ok(historicalWorkspace.domainDefinition.memoryUiSchema.actions.length > 0);

  const currentPackRun = await request("/api/automations/v05-upgrade-portfolio/runs", {
    method: "POST",
    body: JSON.stringify({ variables: { exactPack: "2.1" } }),
  });
  assert.equal(currentPackRun.response.status, 201, JSON.stringify(currentPackRun.body));
  assert.equal(currentPackRun.body.packRef.version, "2.1.0");
  const currentPackFeedback = await request(`/api/runs/${currentPackRun.body.id}/feedback/preview`, {
    method: "POST",
    body: JSON.stringify({
      mode: "structured",
      input: {
        symbol: "EXAMPLE", market: "US", side: "buy", quantity: 2, price: 130,
        fees: 1, currency: "USD", executedAt: "2026-07-29T12:00:00Z",
      },
    }),
  });
  assert.equal(currentPackFeedback.response.status, 201, JSON.stringify(currentPackFeedback.body));
  assert.equal(currentPackFeedback.body.operations.length, 2);
  assert.equal((await request(`/api/automations/v05-upgrade-portfolio/memory-mutations/${currentPackFeedback.body.id}/reject`, { method: "POST" })).response.status, 200);
  const replayedHistoricalV1 = await request(`/api/runs/${historicalPackRun.body.id}/replay`, {
    method: "POST",
    body: JSON.stringify({ mode: "same_evidence", name: "Historical v1 exact replay under v2.1" }),
  });
  assert.equal(replayedHistoricalV1.response.status, 201, JSON.stringify(replayedHistoricalV1.body));
  assert.equal(replayedHistoricalV1.body.run.packRef.version, "1.0.0");
  assert.equal(replayedHistoricalV1.body.run.memoryVersion, 1);
  assert.match(replayedHistoricalV1.body.run.compiledPrompt, /"quantity":5/);

  const historicalRestore = await request("/api/automations/v05-upgrade-portfolio/memory/restore/preview", {
    method: "POST",
    body: JSON.stringify({
      version: 1,
      expectedRevision: historicalWorkspace.automation.revision,
      expectedMemoryVersion: historicalWorkspace.automation.memoryVersion,
      expectedSchemaVersion: historicalWorkspace.automation.memorySchemaVersion,
    }),
  });
  assert.equal(historicalRestore.response.status, 201, JSON.stringify(historicalRestore.body));
  assert.equal(historicalRestore.body.proposedDomainDefinition.packRef.version, "1.0.0");
  assert.equal(historicalRestore.body.proposedDomainDefinition.packRef.implementationDigest, "sha256:cd8ca9de05056c81f19c36279e225b0baeb8b4bf950f18eb6a5f10c36bcf1be8");
  assert.equal(historicalRestore.body.proposedDomainDefinition.memoryUiSchema.actions.length, 0);
  const historicalRestoreRef = structuredClone(historicalRestore.body.proposedDomainDefinition.packRef);
  const historicalRestoreUi = structuredClone(historicalRestore.body.proposedDomainDefinition.memoryUiSchema);
  const historicalRestoreFeedbackMappings = structuredClone(historicalRestore.body.proposedDomainDefinition.feedbackMappings);
  const revisionAdvance = await request("/api/automations/v05-upgrade-portfolio/memory-mutations/preview", {
    method: "POST",
    body: JSON.stringify({
      expectedRevision: historicalWorkspace.automation.revision,
      expectedMemoryVersion: historicalWorkspace.automation.memoryVersion,
      expectedSchemaVersion: historicalWorkspace.automation.memorySchemaVersion,
      operations: [{
        operation: "patch",
        recordId: historicalWorkspace.memoryRecords[0].id,
        patch: [{ op: "replace", path: "/priority", value: 71 }],
      }],
    }),
  });
  assert.equal(revisionAdvance.response.status, 201, JSON.stringify(revisionAdvance.body));
  assert.equal((await request(`/api/automations/v05-upgrade-portfolio/memory-mutations/${revisionAdvance.body.id}/approve`, { method: "POST" })).response.status, 200);
  const rebasedHistoricalRestore = await request(
    `/api/automations/v05-upgrade-portfolio/memory-mutations/${historicalRestore.body.id}/rebase`,
    { method: "POST" },
  );
  assert.equal(rebasedHistoricalRestore.response.status, 201, JSON.stringify(rebasedHistoricalRestore.body));
  assert.deepEqual(rebasedHistoricalRestore.body.proposedDomainDefinition.packRef, historicalRestoreRef);
  assert.deepEqual(rebasedHistoricalRestore.body.proposedDomainDefinition.memoryUiSchema, historicalRestoreUi);
  assert.deepEqual(rebasedHistoricalRestore.body.proposedDomainDefinition.feedbackMappings, historicalRestoreFeedbackMappings);
  assert.equal(rebasedHistoricalRestore.body.proposedDomainDefinition.packRef.id, "portfolio-tracker");
  assert.equal(rebasedHistoricalRestore.body.proposedDomainDefinition.packRef.version, "1.0.0");
  assert.equal(rebasedHistoricalRestore.body.proposedDomainDefinition.packRef.contractVersion, "1.0");
  assert.equal(rebasedHistoricalRestore.body.proposedDomainDefinition.packRef.implementationDigest, "sha256:cd8ca9de05056c81f19c36279e225b0baeb8b4bf950f18eb6a5f10c36bcf1be8");
  assert.equal((await request(`/api/automations/v05-upgrade-portfolio/memory-mutations/${rebasedHistoricalRestore.body.id}/approve`, { method: "POST" })).response.status, 200);
  historicalWorkspace = (await request("/api/automations/v05-upgrade-portfolio")).body;
  assert.deepEqual(historicalWorkspace.domainDefinition.packRef, historicalRestoreRef);
  assert.deepEqual(historicalWorkspace.domainDefinition.memoryUiSchema, historicalRestoreUi);
  assert.deepEqual(historicalWorkspace.domainDefinition.feedbackMappings, historicalRestoreFeedbackMappings);
  assert.equal(historicalWorkspace.memoryRecords[0].value.quantity, 5);
  const restoredHistoricalRun = await request("/api/automations/v05-upgrade-portfolio/runs", {
    method: "POST",
    body: JSON.stringify({ variables: { restored: "v1" } }),
  });
  assert.equal(restoredHistoricalRun.response.status, 201, JSON.stringify(restoredHistoricalRun.body));
  assert.equal(restoredHistoricalRun.body.packRef.version, "1.0.0");
  assert.match(restoredHistoricalRun.body.compiledPrompt, /"quantity":5/);
  const restoredHistoricalFeedback = await request(`/api/runs/${restoredHistoricalRun.body.id}/feedback/preview`, {
    method: "POST",
    body: JSON.stringify({ mode: "structured", input: { symbol: "EXAMPLE", side: "buy", quantity: 1, price: 130, executedAt: "2026-07-29T13:00:00Z" } }),
  });
  assert.equal(restoredHistoricalFeedback.response.status, 201, JSON.stringify(restoredHistoricalFeedback.body));
  assert.equal(restoredHistoricalFeedback.body.operations.length, 1);
  assert.equal((await request(`/api/automations/v05-upgrade-portfolio/memory-mutations/${restoredHistoricalFeedback.body.id}/reject`, { method: "POST" })).response.status, 200);
  const replayedRebasedHistorical = await request(`/api/runs/${restoredHistoricalRun.body.id}/replay`, {
    method: "POST",
    body: JSON.stringify({ mode: "same_evidence", name: "Rebased historical v1 replay" }),
  });
  assert.equal(replayedRebasedHistorical.response.status, 201, JSON.stringify(replayedRebasedHistorical.body));
  assert.deepEqual(replayedRebasedHistorical.body.run.packRef, historicalRestoreRef);
  assert.equal(replayedRebasedHistorical.body.run.memoryVersion, restoredHistoricalRun.body.memoryVersion);
  assert.match(replayedRebasedHistorical.body.run.compiledPrompt, /"quantity":5/);

  historicalWorkspace = (await request("/api/automations/v05-upgrade-portfolio")).body;
  const returnToCurrent = await request("/api/automations/v05-upgrade-portfolio/domain", {
    method: "POST",
    body: JSON.stringify({
      expectedRevision: historicalWorkspace.automation.revision,
      expectedMemoryVersion: historicalWorkspace.automation.memoryVersion,
      expectedSchemaVersion: historicalWorkspace.automation.memorySchemaVersion,
      kind: "predefined",
      packId: "portfolio-tracker",
      name: "Current portfolio contract after rebase",
      description: "Prepare exact-ref negative rebase fixtures",
      memorySchemaMode: "json_schema",
      dataRequirements: [],
      validationRules: [],
      migrationOperations: [],
      changeReason: "Return to exact Portfolio 2.1",
    }),
  });
  assert.equal(returnToCurrent.response.status, 201, JSON.stringify(returnToCurrent.body));
  assert.equal((await request(`/api/automations/v05-upgrade-portfolio/memory-mutations/${returnToCurrent.body.id}/approve`, { method: "POST" })).response.status, 200);
  historicalWorkspace = (await request("/api/automations/v05-upgrade-portfolio")).body;
  assert.equal(historicalWorkspace.domainDefinition.packRef.version, "2.1.0");
  const invalidRebaseInput = {
    version: 1,
    expectedRevision: historicalWorkspace.automation.revision,
    expectedMemoryVersion: historicalWorkspace.automation.memoryVersion,
    expectedSchemaVersion: historicalWorkspace.automation.memorySchemaVersion,
  };
  const forgedRebaseSource = await request("/api/automations/v05-upgrade-portfolio/memory/restore/preview", {
    method: "POST",
    body: JSON.stringify(invalidRebaseInput),
  });
  const missingRebaseSource = await request("/api/automations/v05-upgrade-portfolio/memory/restore/preview", {
    method: "POST",
    body: JSON.stringify(invalidRebaseInput),
  });
  assert.equal(forgedRebaseSource.response.status, 201, JSON.stringify(forgedRebaseSource.body));
  assert.equal(missingRebaseSource.response.status, 201, JSON.stringify(missingRebaseSource.body));

  await stopServer();
  const safeHistoricalRestoreId = historicalRestore.body.id.replaceAll("'", "''");
  const safeRebasedHistoricalRestoreId = rebasedHistoricalRestore.body.id.replaceAll("'", "''");
  const safeRestoredHistoricalRunId = restoredHistoricalRun.body.id.replaceAll("'", "''");
  const safeReplayedRebasedHistoricalRunId = replayedRebasedHistorical.body.run.id.replaceAll("'", "''");
  const successfulRebaseLineage = JSON.parse(wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command",
    `SELECT id, status, superseded_by FROM memory_mutation_proposals
     WHERE id IN ('${safeHistoricalRestoreId}','${safeRebasedHistoricalRestoreId}') ORDER BY id`,
    "--json",
  ]))[0].results;
  assert.deepEqual(successfulRebaseLineage.find((row) => row.id === historicalRestore.body.id), {
    id: historicalRestore.body.id,
    status: "superseded",
    superseded_by: rebasedHistoricalRestore.body.id,
  });
  assert.deepEqual(successfulRebaseLineage.find((row) => row.id === rebasedHistoricalRestore.body.id), {
    id: rebasedHistoricalRestore.body.id,
    status: "approved",
    superseded_by: null,
  });
  const rebasedRunCheckpoints = JSON.parse(wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command",
    `SELECT run_id, pack_ref_json AS pack_ref FROM execution_checkpoints
     WHERE run_id IN ('${safeRestoredHistoricalRunId}','${safeReplayedRebasedHistoricalRunId}') ORDER BY run_id`,
    "--json",
  ]))[0].results;
  assert.equal(rebasedRunCheckpoints.length, 2);
  for (const checkpoint of rebasedRunCheckpoints) assert.deepEqual(JSON.parse(checkpoint.pack_ref), historicalRestoreRef);
  const safeForgedRebaseId = forgedRebaseSource.body.id.replaceAll("'", "''");
  const safeMissingRebaseId = missingRebaseSource.body.id.replaceAll("'", "''");
  wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig, "--command",
    `UPDATE memory_mutation_proposals
     SET proposed_domain_json=json_set(proposed_domain_json, '$.packRef.contractVersion', 'forged')
     WHERE id='${safeForgedRebaseId}';
     UPDATE memory_mutation_proposals
     SET proposed_domain_json=json_remove(proposed_domain_json, '$.packRef.implementationDigest')
     WHERE id='${safeMissingRebaseId}'`,
  ]);
  const proposalsBeforeInvalidRebases = JSON.parse(wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command", "SELECT COUNT(*) AS count FROM memory_mutation_proposals WHERE automation_id='v05-upgrade-portfolio'", "--json",
  ]))[0].results[0].count;
  await startServer({ simulator: true, configPath: upgradeConfig });
  const forgedRebase = await request(`/api/automations/v05-upgrade-portfolio/memory-mutations/${forgedRebaseSource.body.id}/rebase`, { method: "POST" });
  const missingRebase = await request(`/api/automations/v05-upgrade-portfolio/memory-mutations/${missingRebaseSource.body.id}/rebase`, { method: "POST" });
  assert.equal(forgedRebase.response.status, 409, JSON.stringify(forgedRebase.body));
  assert.equal(missingRebase.response.status, 409, JSON.stringify(missingRebase.body));
  await stopServer();
  const proposalsAfterInvalidRebases = JSON.parse(wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command", "SELECT COUNT(*) AS count FROM memory_mutation_proposals WHERE automation_id='v05-upgrade-portfolio'", "--json",
  ]))[0].results[0].count;
  assert.equal(proposalsAfterInvalidRebases, proposalsBeforeInvalidRebases);
  const invalidRebaseOriginals = JSON.parse(wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command",
    `SELECT id, status, superseded_by FROM memory_mutation_proposals
     WHERE id IN ('${safeForgedRebaseId}','${safeMissingRebaseId}') ORDER BY id`,
    "--json",
  ]))[0].results;
  assert.equal(invalidRebaseOriginals.length, 2);
  assert.ok(invalidRebaseOriginals.every((row) => row.status === "pending" && row.superseded_by === null));
  wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig, "--command",
    `INSERT INTO domain_definition_versions (
       id, automation_id, version, kind, pack_id, pack_version, pack_contract_version,
       pack_implementation_digest, name, description, memory_schema_version,
       report_schema_json, memory_ui_schema_json, prompt_fragment, data_requirements_json,
       evidence_requirements_json, evidence_quality_policy_json, evidence_quality_policy_digest,
       evidence_quality_evaluator_version, validation_rules_json, feedback_mappings_json,
       previous_version_id, created_by_id, created_at
     ) SELECT 'v05-forged-domain-ref', automation_id, 99, kind, pack_id, pack_version, 'forged',
       pack_implementation_digest, name, description, memory_schema_version,
       report_schema_json, memory_ui_schema_json, prompt_fragment, data_requirements_json,
       evidence_requirements_json, evidence_quality_policy_json, evidence_quality_policy_digest,
       evidence_quality_evaluator_version, validation_rules_json, feedback_mappings_json,
       id, created_by_id, CURRENT_TIMESTAMP
     FROM domain_definition_versions
     WHERE automation_id='v05-upgrade-portfolio' AND version=3;
     INSERT INTO memory_snapshots (
       id, automation_id, version, items_json, records_json, schema_version,
       domain_definition_version, created_by_id, created_at
     ) SELECT 'v05-forged-domain-snapshot', automation_id, 99, items_json, records_json,
       schema_version, 99, created_by_id, CURRENT_TIMESTAMP
     FROM memory_snapshots WHERE automation_id='v05-upgrade-portfolio' AND version=1`,
  ]);
  const proposalsBeforeForgedRestore = JSON.parse(wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command", "SELECT COUNT(*) AS count FROM memory_mutation_proposals WHERE automation_id='v05-upgrade-portfolio'", "--json",
  ]))[0].results[0].count;
  await startServer({ simulator: true, configPath: upgradeConfig });
  historicalWorkspace = (await request("/api/automations/v05-upgrade-portfolio")).body;
  const forgedRestore = await request("/api/automations/v05-upgrade-portfolio/memory/restore/preview", {
    method: "POST",
    body: JSON.stringify({
      version: 99,
      expectedRevision: historicalWorkspace.automation.revision,
      expectedMemoryVersion: historicalWorkspace.automation.memoryVersion,
      expectedSchemaVersion: historicalWorkspace.automation.memorySchemaVersion,
    }),
  });
  assert.equal(forgedRestore.response.status, 409, JSON.stringify(forgedRestore.body));
  await stopServer();
  const proposalsAfterForgedRestore = JSON.parse(wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command", "SELECT COUNT(*) AS count FROM memory_mutation_proposals WHERE automation_id='v05-upgrade-portfolio'", "--json",
  ]))[0].results[0].count;
  assert.equal(proposalsAfterForgedRestore, proposalsBeforeForgedRestore);
  await startServer({ simulator: true, configPath: upgradeConfig });
  const consumed = await request("/internal/executions/consume", {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
  });
  assert.equal(consumed.response.status, 200, JSON.stringify(consumed.body));
  await stopServer();
  const untrustedIntent = JSON.parse(wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command",
    `SELECT status, error_code FROM run_intents WHERE id='v04-upgrade-untrusted-intent'`,
    "--json",
  ]))[0].results[0];
  assert.deepEqual(untrustedIntent, {
    status: "failed",
    error_code: "EVIDENCE_QUALITY_POLICY_IDENTITY_UNTRUSTED",
  });
  const foreignKeys = JSON.parse(wranglerCommand([
    "d1", "execute", databaseName, "--local", "--config", upgradeConfig,
    "--command", "PRAGMA foreign_key_check;", "--json",
  ]))[0].results;
  assert.deepEqual(foreignKeys, []);
}

test("D1 기반 코어 폐쇄 루프와 운영 정책", async (context) => {
  assertPublicationLineageCloneInventory();
  context.after(async () => {
    await stopServer();
  });

  await rm(persistPath, { recursive: true, force: true });
  await mkdir(persistPath, { recursive: true });
  await verifyQualityPolicyUpgrade(context);

  epochCommand(["migrate", "--local", "--ephemeral-empty-approved"]);
  await startServer({ simulator: true });

  const evidenceAdapterList = await request("/api/evidence-adapters");
  assert.equal(evidenceAdapterList.response.status, 200);
  assert.match(evidenceAdapterList.response.headers.get("cache-control") ?? "", /private, no-store/);
  const evidenceAdapters = evidenceAdapterList.body.evidenceAdapters;
  assert.deepEqual(evidenceAdapters.map(({ id, version, defaultVersion }) => ({
    id,
    version,
    defaultVersion,
  })), [
    {
      id: "it_trend_rss",
      version: "it-trend-rss-v1",
      defaultVersion: "it-trend-rss-v1",
    },
    {
      id: "portfolio_market_snapshot",
      version: "portfolio-market-adapter-v1",
      defaultVersion: "portfolio-market-adapter-v1",
    },
    {
      id: "portfolio_market_snapshot",
      version: "portfolio-market-adapter-v2",
      defaultVersion: "portfolio-market-adapter-v1",
    },
    {
      id: "portfolio_market_snapshot",
      version: "portfolio-market-adapter-v3",
      defaultVersion: "portfolio-market-adapter-v1",
    },
    {
      id: "portfolio_market_snapshot",
      version: "portfolio-market-adapter-v4",
      defaultVersion: "portfolio-market-adapter-v1",
    },
    {
      id: "portfolio_market_snapshot",
      version: "portfolio-market-adapter-v5",
      defaultVersion: "portfolio-market-adapter-v1",
    },
    {
      id: "public_http",
      version: "schedio-evidence-adapter-v2",
      defaultVersion: "schedio-evidence-adapter-v2",
    },
    {
      id: "public_http",
      version: "schedio-evidence-adapter-v1",
      defaultVersion: "schedio-evidence-adapter-v2",
    },
    {
      id: "runtime_variables",
      version: "schedio-evidence-adapter-v2",
      defaultVersion: "schedio-evidence-adapter-v2",
    },
    {
      id: "runtime_variables",
      version: "schedio-evidence-adapter-v1",
      defaultVersion: "schedio-evidence-adapter-v2",
    },
  ]);
  const exactAdapterPairs = evidenceAdapters.map(({ id, version }) => `${id}@${version}`);
  assert.equal(new Set(exactAdapterPairs).size, exactAdapterPairs.length);
  for (const adapterId of new Set(evidenceAdapters.map((adapter) => adapter.id))) {
    const descriptors = evidenceAdapters.filter((adapter) => adapter.id === adapterId);
    assert.equal(
      descriptors.filter((adapter) => adapter.version === adapter.defaultVersion).length,
      1,
      `${adapterId} must expose exactly one default descriptor`,
    );
    assert.equal(
      evidenceAdapters.find((adapter) => adapter.id === adapterId)?.version,
      descriptors[0].defaultVersion,
      `${adapterId} must remain default-first for id-only authoring discovery`,
    );
  }
  const runtimeAdapterDescriptor = evidenceAdapters.find(
    (adapter) => adapter.id === "runtime_variables",
  );
  const publicHttpAdapterDescriptor = evidenceAdapters.find(
    (adapter) => adapter.id === "public_http",
  );
  assert.ok(runtimeAdapterDescriptor);
  assert.ok(publicHttpAdapterDescriptor);
  assert.match(runtimeAdapterDescriptor.implementationDigest, /^sha256:[a-f0-9]{64}$/);
  assert.equal(runtimeAdapterDescriptor.defaultVersion, runtimeAdapterDescriptor.version);
  assert.ok(runtimeAdapterDescriptor.configSchema);
  assert.ok(runtimeAdapterDescriptor.outputSchema);
  assert.equal(runtimeAdapterDescriptor.trustPolicy.codePolicy, "trusted_server_only");

  const draft = {
    name: `Integration Briefing ${Date.now()}`,
    description: "실제 D1 통합 검증",
    scheduleKind: "weekdays",
    weekdays: [1, 2, 3, 4, 5],
    time: "09:00",
    timezone: "Asia/Seoul",
    holidayPolicy: "skip",
    holidays: ["2026-08-17"],
    scheduleTriggers: [
      ["서울 아침", "08:30", "Asia/Seoul"],
      ["서울 정오", "12:00", "Asia/Seoul"],
      ["서울 오후", "15:20", "Asia/Seoul"],
      ["뉴욕 아침", "08:30", "America/New_York"],
      ["뉴욕 정오", "12:00", "America/New_York"],
      ["뉴욕 오후", "15:20", "America/New_York"],
    ].map(([label, time, timezone], index) => ({
      label,
      scheduleKind: "weekdays",
      weekdays: [1, 2, 3, 4, 5],
      time,
      timezone,
      holidayPolicy: "skip",
      holidays: ["2026-08-17"],
      missedRunPolicy: "run_once",
      contextVariables: { phase: `phase-${index + 1}` },
      calendarRef: index === 0 ? "generic/business-days/v1" : undefined,
    })),
    model: "gpt-4.1-mini",
    outputTemplate: "briefing",
    initialPromptInstruction: "AI 제품 변경을 공식 출처와 함께 분석하세요.",
    initialOutputInstruction: "결론, 변경점, 행동과 출처를 구조화하세요.",
    initialMemoryRecords: [{
      namespace: "research",
      recordType: "topic",
      key: "enterprise-ai-agents",
      label: "기업용 AI 에이전트",
      value: { objective: "운영 배포 사례 확인" },
      managementState: "tracking",
      priority: 70,
      tags: ["ai"],
    }],
    activate: true,
  };

  const preview = await request("/api/automations/preview", {
    method: "POST",
    body: JSON.stringify(draft),
  });
  assert.equal(preview.response.status, 200);
  assert.equal(
    preview.body.scheduleTriggers[0].promptCompilerVersion,
    "schedio-prompt-compiler-v3.1",
  );
  const compiledPromptHeaders = preview.body.compiledPrompt
    .split("\n")
    .filter((line) => /^\[\d{2} .+\]$/.test(line));
  assert.deepEqual(compiledPromptHeaders, [
    "[01 비가역 안전·출처·근거 규칙]",
    "[02 사용자 PromptVersion]",
    "[03 DomainDefinition·Pack 선언 계약]",
    "[04 승인 MemorySnapshot DATA]",
    "[05 고정 EvidenceSnapshot DATA]",
    "[06 Trigger occurrence DATA]",
    "[07 이전 실행 요약 DATA]",
    "[08 ResultEnvelope·domain report 계약]",
  ]);
  assert.match(
    preview.body.compiledPrompt,
    /\[04 승인 MemorySnapshot DATA\]\nMemorySnapshot version: v1\n/,
  );
  assert.doesNotMatch(preview.body.compiledPrompt, /\[현재 메모리 · v1\]/);
  assert.ok(Date.parse(preview.body.nextRunAt));
  assert.equal(preview.body.scheduleTriggers.length, 6);
  assert.equal(
    preview.body.compilerPreview.contractVersion,
    "schedio-create-compiler-preview-v1",
  );
  assert.ok(Date.parse(preview.body.compilerPreview.capturedAt));
  assert.match(
    preview.body.compilerPreview.normalizedCreateInputFingerprint,
    /^sha256:[a-f0-9]{64}$/,
  );
  assert.equal(preview.body.compilerPreview.scheduleTriggers.length, 6);
  assert.deepEqual(
    preview.body.compilerPreview.scheduleTriggers,
    preview.body.scheduleTriggers,
  );
  assert.deepEqual(new Set(preview.body.scheduleTriggers.map((trigger) => trigger.timezone)), new Set([
    "Asia/Seoul",
    "America/New_York",
  ]));

  const created = await createAutomationFromExactPreview(draft, preview);
  assert.equal(created.response.status, 201, `${JSON.stringify(created.body)}\n${serverOutput}`);
  let workspace = created.body;
  const automationId = workspace.automation.id;
  assert.equal(workspace.promptVersions.length, 1);
  assert.equal(workspace.memorySnapshots.length, 1);
  assert.equal(workspace.memoryRecords.length, 1);
  assert.equal(workspace.memoryRecords[0].recordType, "topic");
  assert.equal(workspace.domainDefinition.kind, "generic");
  assert.equal(workspace.memorySchema.mode, "schemaless");

  const safeAutomationId = automationId.replaceAll("'", "''");
  const createdScheduleRows = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT trigger.id, trigger.created_at, trigger.is_compatibility_primary,
            trigger.active_version_id,
            trigger.next_run_at, version.label, version.schedule_kind, version.time,
            version.timezone, version.weekdays_json, version.holiday_policy,
            version.holidays_json, version.prompt_compiler_version,
            version.compiler_base_contract_json, version.compiler_base_fingerprint
     FROM automation_triggers AS trigger
     JOIN schedule_trigger_definition_versions AS version
       ON version.id = trigger.active_version_id
     WHERE trigger.automation_id='${safeAutomationId}' AND trigger.trigger_type='schedule'`,
    "--json",
  ]))[0].results;
  assert.equal(createdScheduleRows.length, 6);
  assert.equal(new Set(createdScheduleRows.map((row) => row.created_at)).size, 1);
  assert.equal(createdScheduleRows.filter((row) => row.is_compatibility_primary === 1).length, 1);
  assert.equal(createdScheduleRows.find((row) => row.is_compatibility_primary === 1).label, draft.scheduleTriggers[0].label);
  for (const submittedSchedule of preview.body.compilerPreview.scheduleTriggers) {
    const storedSchedule = createdScheduleRows.find((row) => (
      row.label === submittedSchedule.label
      && row.time === submittedSchedule.time
      && row.timezone === submittedSchedule.timezone
    ));
    assert.ok(storedSchedule, `Missing stored compiler base for ${submittedSchedule.label}`);
    assert.equal(storedSchedule.prompt_compiler_version, submittedSchedule.promptCompilerVersion);
    assert.equal(storedSchedule.compiler_base_fingerprint, submittedSchedule.compilerInputFingerprint);
    assert.deepEqual(
      JSON.parse(storedSchedule.compiler_base_contract_json),
      submittedSchedule.compilerInput,
    );
  }

  const registryRequirement = {
    id: "registry-runtime",
    adapterId: runtimeAdapterDescriptor.id,
    adapterVersion: runtimeAdapterDescriptor.version,
    title: "Registered runtime context",
    required: true,
    trustTier: "primary",
    query: "integration registry context",
    config: {},
  };
  const registryDraft = {
    ...draft,
    name: `Registry Integration ${Date.now()}`,
    scheduleTriggers: [{
      ...draft.scheduleTriggers[0],
      label: "Registry schedule",
      contextVariables: { registryPhase: "exact-ref" },
    }],
    initialMemoryRecords: [],
    domain: {
      kind: "user_defined",
      packId: "generic",
      name: "Registered adapter domain",
      memorySchemaMode: "schemaless",
      dataRequirements: ["generic_runtime_context"],
      evidenceRequirements: [registryRequirement],
      validationRules: [],
      feedbackMappings: [],
    },
  };
  const registryPreview = await request("/api/automations/preview", {
    method: "POST",
    body: JSON.stringify(registryDraft),
  });
  assert.equal(registryPreview.response.status, 200, JSON.stringify(registryPreview.body));

  for (const [suffix, requirement] of [
    ["unknown-id", { ...registryRequirement, adapterId: "not_registered" }],
    ["unknown-version", { ...registryRequirement, adapterVersion: "not-installed" }],
    ["invalid-config", { ...registryRequirement, config: { arbitrary: true } }],
  ]) {
    const invalidRegistryPreview = await request("/api/automations/preview", {
      method: "POST",
      body: JSON.stringify({
        ...registryDraft,
        name: `${registryDraft.name} ${suffix}`,
        domain: { ...registryDraft.domain, evidenceRequirements: [requirement] },
      }),
    });
    assert.equal(invalidRegistryPreview.response.status, 400, JSON.stringify(invalidRegistryPreview.body));
    assert.equal(invalidRegistryPreview.body.error.code, "VALIDATION_ERROR");
  }

  const registryCreated = await createAutomationFromExactPreview(registryDraft, registryPreview);
  assert.equal(registryCreated.response.status, 201, JSON.stringify(registryCreated.body));
  const registryAutomationId = registryCreated.body.automation.id;
  const safeRegistryAutomationId = registryAutomationId.replaceAll("'", "''");
  const registryTriggerRows = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT id FROM automation_triggers
     WHERE automation_id='${safeRegistryAutomationId}' AND trigger_type='schedule'`,
    "--json",
  ]))[0].results;
  assert.equal(registryTriggerRows.length, 1);
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE automation_triggers SET next_run_at='2000-02-01T00:00:00.000Z'
     WHERE automation_id='${safeRegistryAutomationId}' AND trigger_type='schedule';
     UPDATE automations SET next_run_at='2000-02-01T00:00:00.000Z'
     WHERE id='${safeRegistryAutomationId}'`,
  ]);
  const registryDispatch = await request("/internal/scheduler/dispatch", { method: "POST" });
  assert.equal(registryDispatch.response.status, 200, JSON.stringify(registryDispatch.body));
  const registryLineageRows = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT intent.id AS intent_id, intent.evidence_requirements_json,
            intent.evidence_adapter_refs_json AS intent_refs,
            intent.evidence_items_json AS intent_items,
            run.id AS run_id, snapshot.items_json AS snapshot_items,
            checkpoint.evidence_adapter_refs_json AS checkpoint_refs,
            checkpoint.evidence_requirements_json AS checkpoint_requirements
     FROM run_intents AS intent
     JOIN execution_runs AS run ON run.run_intent_id=intent.id
     JOIN evidence_snapshots AS snapshot ON snapshot.run_id=run.id
     JOIN execution_checkpoints AS checkpoint ON checkpoint.run_intent_id=intent.id
     WHERE intent.automation_id='${safeRegistryAutomationId}'
       AND intent.scheduled_for='2000-02-01T00:00:00.000Z'`,
    "--json",
  ]))[0].results;
  assert.equal(registryLineageRows.length, 1, JSON.stringify(registryDispatch.body));
  const registryLineage = registryLineageRows[0];
  const registryRefs = JSON.parse(registryLineage.intent_refs);
  const registryItems = JSON.parse(registryLineage.intent_items);
  assert.deepEqual(registryRefs, [{
    adapterId: runtimeAdapterDescriptor.id,
    version: runtimeAdapterDescriptor.version,
    implementationDigest: runtimeAdapterDescriptor.implementationDigest,
  }]);
  assert.ok(registryItems.length >= 1);
  assert.ok(registryItems.every((item) => (
    item.query === registryRequirement.query
    && JSON.stringify(item.adapterRef) === JSON.stringify(registryRefs[0])
    && typeof item.sourceRef === "string"
  )));
  assert.equal(registryLineage.intent_refs, registryLineage.checkpoint_refs);
  assert.equal(registryLineage.intent_items, registryLineage.snapshot_items);
  assert.equal(registryLineage.evidence_requirements_json, registryLineage.checkpoint_requirements);

  const registryReplay = await request(`/api/runs/${registryLineage.run_id}/replay`, {
    method: "POST",
    body: JSON.stringify({ mode: "same_evidence", name: "Registry same-evidence replay" }),
  });
  assert.equal(registryReplay.response.status, 201, JSON.stringify(registryReplay.body));
  const replayLineageRows = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT checkpoint.evidence_adapter_refs_json AS checkpoint_refs,
            snapshot.items_json AS snapshot_items
     FROM execution_runs AS run
     JOIN execution_checkpoints AS checkpoint ON checkpoint.run_id=run.id
     JOIN evidence_snapshots AS snapshot ON snapshot.run_id=run.id
     WHERE run.id='${registryReplay.body.run.id.replaceAll("'", "''")}'`,
    "--json",
  ]))[0].results;
  assert.equal(replayLineageRows.length, 1);
  assert.equal(replayLineageRows[0].checkpoint_refs, registryLineage.checkpoint_refs);
  assert.equal(replayLineageRows[0].snapshot_items, registryLineage.snapshot_items);

  const defaultSwitchHarness = spawnSync(process.execPath, [
    "--import",
    "tsx",
    path.join(root, "tests", "evidence-registry-default-switch.integration.mjs"),
  ], {
    cwd: root,
    encoding: "utf8",
    timeout: 120_000,
  });
  assert.equal(
    defaultSwitchHarness.status,
    0,
    `Default-switch integration failed.\n${defaultSwitchHarness.stdout}\n${defaultSwitchHarness.stderr}`,
  );
  const defaultSwitchEvidence = JSON.parse(defaultSwitchHarness.stdout.trim());
  const currentMigrationManifest = JSON.parse(await readFile(
    path.join(root, "migrations", "manifests", "epoch-0002.json"),
    "utf8",
  ));
  assert.equal(defaultSwitchEvidence.manifestDigest, currentMigrationManifest.manifestDigest);
  assert.equal(defaultSwitchEvidence.epochState, "epoch_current");
  assert.ok(defaultSwitchEvidence.migrationTransitionCount > 0);
  assert.equal(
    defaultSwitchEvidence.migrationReceiptCount,
    defaultSwitchEvidence.migrationTransitionCount,
  );
  assert.equal(defaultSwitchEvidence.migrationDbIdentifierBound, true);
  assert.equal(defaultSwitchEvidence.epochForeignKeyViolations, 0);
  assert.equal(defaultSwitchEvidence.sourceVersion, "v2");
  assert.equal(defaultSwitchEvidence.registeredNonDefaultVersion, "v10");
  assert.equal(defaultSwitchEvidence.defaultAfterSwitch, "v10");
  assert.equal(defaultSwitchEvidence.newVersion, "v2");
  assert.equal(defaultSwitchEvidence.sameEvidenceBytesPreserved, true);

  const invalidUpdate = await request(`/api/automations/${automationId}`, {
    method: "PATCH",
    body: JSON.stringify({
      expectedRevision: workspace.automation.revision,
      timezone: "Mars/Olympus",
    }),
  });
  assert.equal(invalidUpdate.response.status, 400);
  assert.equal(invalidUpdate.body.error.code, "VALIDATION_ERROR");

  const dashboard = await request(dashboardPath(automationId));
  assert.equal(dashboard.response.status, 200);
  assert.equal(dashboard.body.selected.automation.id, automationId);

  const unauthorized = await request(
    `/api/automations/${automationId}`,
    {},
    { "oai-authenticated-user-email": otherEmail },
  );
  assert.equal(unauthorized.response.status, 404);

  const renamed = await request(`/api/automations/${automationId}`, {
    method: "PATCH",
    body: JSON.stringify({
      expectedRevision: workspace.automation.revision,
      name: `${draft.name} Updated`,
    }),
  });
  assert.equal(renamed.response.status, 200);
  workspace = renamed.body;

  const conflict = await request(`/api/automations/${automationId}`, {
    method: "PATCH",
    body: JSON.stringify({
      expectedRevision: 1,
      description: "stale update",
    }),
  });
  assert.equal(conflict.response.status, 409);
  assert.equal(conflict.body.error.code, "VERSION_CONFLICT");

  const promptUpdated = await request(
    `/api/automations/${automationId}/prompt-versions`,
    {
      method: "POST",
      body: JSON.stringify({
        instruction: "공식 출처와 실제 도입 수치를 우선 분석하세요.",
        outputInstruction: workspace.promptVersion.outputInstruction,
        changeReason: "실제 도입 근거 강화",
        expectedRevision: workspace.automation.revision,
        expectedPromptVersion: workspace.automation.promptVersion,
      }),
    },
  );
  assert.equal(promptUpdated.response.status, 201);
  workspace = promptUpdated.body;
  assert.equal(workspace.automation.promptVersion, 2);
  assert.equal(workspace.promptVersions[0].previousVersionId, workspace.promptVersions[1].id);

  const currentRecord = workspace.memoryRecords[0];
  const memoryUpdatePreview = await request(
    `/api/automations/${automationId}/memory-mutations/preview`,
    {
      method: "POST",
      body: JSON.stringify({
        expectedRevision: workspace.automation.revision,
        expectedMemoryVersion: workspace.automation.memoryVersion,
        expectedSchemaVersion: workspace.automation.memorySchemaVersion,
        operations: [{
          operation: "replace",
          recordId: currentRecord.id,
          namespace: currentRecord.namespace,
          recordType: currentRecord.recordType,
          key: currentRecord.key,
          label: currentRecord.label,
          value: currentRecord.value,
          managementState: "important",
          managementNote: "운영 통제와 비용을 우선 확인",
          priority: 95,
          tags: currentRecord.tags,
        }],
        source: "user",
      }),
    },
  );
  assert.equal(memoryUpdatePreview.response.status, 201);
  assert.equal(memoryUpdatePreview.body.status, "pending");
  assert.equal((await request(`/api/automations/${automationId}`)).body.automation.memoryVersion, 1);
  const memoryUpdateApproved = await request(
    `/api/automations/${automationId}/memory-mutations/${memoryUpdatePreview.body.id}/approve`,
    { method: "POST" },
  );
  assert.equal(memoryUpdateApproved.response.status, 200);
  workspace = (await request(`/api/automations/${automationId}`)).body;
  assert.equal(workspace.automation.memoryVersion, 2);
  assert.equal(workspace.memoryEvents[0].actorId, ownerEmail);
  assert.equal(workspace.memoryEvents[0].before.managementState, "tracking");
  assert.equal(workspace.memoryEvents[0].after.managementState, "important");

  const mutationPreview = await request(
    `/api/automations/${automationId}/memory-mutations/preview`,
    {
      method: "POST",
      body: JSON.stringify({
        expectedRevision: workspace.automation.revision,
        expectedMemoryVersion: workspace.automation.memoryVersion,
        expectedSchemaVersion: workspace.automation.memorySchemaVersion,
        operations: [{
          operation: "create",
          namespace: "research",
          recordType: "reference",
          key: "source-1",
          label: "검토할 참고 자료",
          value: { question: "후속 변화가 있는가?" },
          managementState: "tracking",
          priority: 55,
        }],
      }),
    },
  );
  assert.equal(mutationPreview.response.status, 201);
  assert.equal(mutationPreview.body.status, "pending");
  const beforeApproval = await request(`/api/automations/${automationId}`);
  assert.equal(beforeApproval.body.automation.memoryVersion, 2);
  assert.equal(beforeApproval.body.memoryRecords.length, 1);

  const mutationApproved = await request(
    `/api/automations/${automationId}/memory-mutations/${mutationPreview.body.id}/approve`,
    { method: "POST" },
  );
  assert.equal(mutationApproved.response.status, 200);
  assert.equal(mutationApproved.body.status, "approved");
  workspace = (await request(`/api/automations/${automationId}`)).body;
  assert.equal(workspace.automation.memoryVersion, 3);
  assert.equal(workspace.memoryRecords.length, 2);

  const rejectedPreview = await request(
    `/api/automations/${automationId}/memory-mutations/preview`,
    {
      method: "POST",
      body: JSON.stringify({
        expectedRevision: workspace.automation.revision,
        expectedMemoryVersion: workspace.automation.memoryVersion,
        expectedSchemaVersion: workspace.automation.memorySchemaVersion,
        operations: [{
          operation: "patch",
          recordId: workspace.memoryRecords[1].id,
          patch: [{ op: "replace", path: "/priority", value: 10 }],
        }],
      }),
    },
  );
  const rejected = await request(
    `/api/automations/${automationId}/memory-mutations/${rejectedPreview.body.id}/reject`,
    { method: "POST" },
  );
  assert.equal(rejected.response.status, 200);
  assert.equal(rejected.body.status, "rejected");
  workspace = (await request(`/api/automations/${automationId}`)).body;
  assert.equal(workspace.automation.memoryVersion, 3);

  const broadRecordSchema = {
    type: "object",
    required: ["namespace", "recordType", "label", "value"],
    properties: {
      namespace: { type: "string", minLength: 1 },
      recordType: { type: "string", minLength: 1 },
      key: { type: "string" },
      label: { type: "string", minLength: 1 },
      value: {},
    },
    additionalProperties: false,
  };
  const domainPreview = await request(
    `/api/automations/${automationId}/domain`,
    {
      method: "POST",
      body: JSON.stringify({
        expectedRevision: workspace.automation.revision,
        expectedMemoryVersion: workspace.automation.memoryVersion,
        expectedSchemaVersion: workspace.automation.memorySchemaVersion,
        kind: "user_defined",
        packId: "generic",
        name: "사용자 정의 관찰 도메인",
        description: "임의 레코드를 선언형 계약으로 검증합니다.",
        memorySchemaMode: "json_schema",
        memorySchema: broadRecordSchema,
        promptFragment: "관찰 값과 관리 우선순위를 분리하세요.",
        dataRequirements: ["user_input"],
        validationRules: [{
          id: "record-value-required",
          description: "모든 레코드에는 도메인 값이 있어야 합니다.",
          severity: "error",
          jsonPointer: "/value",
          operator: "required",
        }],
        migrationOperations: [],
        changeReason: "자유형 메모리에 명시적 계약 추가",
      }),
    },
  );
  assert.equal(domainPreview.response.status, 201);
  assert.equal(domainPreview.body.proposalType, "schema_migration");
  const domainApproved = await request(
    `/api/automations/${automationId}/memory-mutations/${domainPreview.body.id}/approve`,
    { method: "POST" },
  );
  assert.equal(domainApproved.response.status, 200);
  assert.equal(domainApproved.body.status, "approved");
  workspace = (await request(`/api/automations/${automationId}`)).body;
  assert.equal(workspace.automation.domainDefinitionVersion, 2);
  assert.equal(workspace.automation.memorySchemaVersion, 2);
  assert.equal(workspace.automation.memoryVersion, 4);
  assert.equal(workspace.domainDefinitions.length, 2);
  assert.equal(workspace.memorySchemas.length, 2);
  assert.equal(workspace.domainDefinition.validationRules[0].id, "record-value-required");

  const runResult = await request(`/api/automations/${automationId}/runs`, {
    method: "POST",
    body: JSON.stringify({ variables: { region: "KR" } }),
  });
  assert.equal(runResult.response.status, 201);
  const successfulRun = runResult.body;
  assert.equal(successfulRun.status, "succeeded");
  assert.equal(successfulRun.provider, "simulator");
  assert.equal(successfulRun.promptVersion, 2);
  assert.equal(successfulRun.memoryVersion, 4);
  assert.equal(successfulRun.memorySchemaVersion, 2);
  assert.equal(successfulRun.domainDefinitionVersion, 2);
  assert.ok(successfulRun.evidenceSnapshotId);
  assert.equal(successfulRun.artifact.normalizationStatus, "strict");
  assert.equal(successfulRun.input.variables.region, "KR");
  assert.match(successfulRun.artifact.structuredResult.headline, /우선순위/);

  const artifact = await request(`/api/runs/${successfulRun.id}/artifact`);
  assert.equal(artifact.response.status, 200);
  assert.match(artifact.response.headers.get("cache-control") ?? "", /private, no-store/);
  assert.equal(artifact.body.normalizationStatus, "strict");
  assert.equal(artifact.body.rawOutput, undefined);
  assert.equal(artifact.body.structuredResult.envelopeVersion, "2.0");
  assert.equal(artifact.body.validationSummary.schemaValid, true);
  assert.equal(artifact.body.compatibility.mode, "current_verified");
  assert.equal(artifact.body.provenance.verification, "verified");
  assert.equal(
    artifact.body.provenance.compiler.version,
    successfulRun.input.compilerInputContract.compilerVersion,
  );
  assert.equal(
    artifact.body.provenance.compiler.resolvedInputFingerprint,
    successfulRun.input.compilerInputFingerprint,
  );
  assert.equal(
    artifact.body.provenance.compiler.baseInputFingerprint,
    successfulRun.input.compilerBaseFingerprint,
  );
  assert.equal(
    artifact.body.provenance.compiler.derivationFingerprint,
    successfulRun.input.compilerDerivationFingerprint,
  );
  assert.deepEqual(
    artifact.body.provenance.trigger.contextVariables,
    successfulRun.contextVariables,
  );
  assert.equal(artifact.body.provenance.prompt.id, successfulRun.promptVersionId);
  assert.equal(artifact.body.provenance.memory.snapshotId, successfulRun.memorySnapshotId);
  assert.equal(artifact.body.provenance.evidence.snapshotId, successfulRun.evidenceSnapshotId);
  assert.equal(artifact.body.provenance.domain.definitionVersion, successfulRun.domainDefinitionVersion);
  assert.deepEqual(artifact.body.reportSchema, artifact.body.provenance.reportSchema.schema);
  assert.equal(artifact.body.validationSummary.citationState, "measured");
  assert.equal(artifact.body.validationSummary.citationCoverage, 1);
  const exactRunDetail = await request(`/api/runs/${successfulRun.id}`);
  assert.equal(exactRunDetail.response.status, 200);
  assert.match(exactRunDetail.response.headers.get("cache-control") ?? "", /private, no-store/);
  const rawArtifact = await request(`/api/runs/${successfulRun.id}/artifact?includeRaw=1`);
  assert.match(rawArtifact.body.rawOutput, /기업용 AI 에이전트/);
  const otherArtifact = await request(
    `/api/runs/${successfulRun.id}/artifact`,
    {},
    { "oai-authenticated-user-email": otherEmail },
  );
  assert.equal(otherArtifact.response.status, 404);
  assert.ok(successfulRun.checkpointId);
  assert.equal(successfulRun.packRef.id, "generic");

  const userDefinedValueMarker = "user-defined-value-patch-2026";
  const userDefinedFeedback = await request(`/api/runs/${successfulRun.id}/feedback/preview`, {
    method: "POST",
    body: JSON.stringify({
      mode: "patch_record",
      targetRecordId: workspace.memoryRecords[0].id,
      resultItemId: successfulRun.artifact.structuredResult.changes[0].id,
      patch: [{
        op: "replace",
        path: "/value",
        value: { userFeedback: userDefinedValueMarker },
      }],
    }),
  });
  assert.equal(userDefinedFeedback.response.status, 201);
  assert.match(userDefinedFeedback.body.preview.promptImpact, new RegExp(userDefinedValueMarker));
  const userDefinedFeedbackApproved = await request(
    `/api/automations/${automationId}/memory-mutations/${userDefinedFeedback.body.id}/approve`,
    { method: "POST" },
  );
  assert.equal(userDefinedFeedbackApproved.response.status, 200);
  workspace = (await request(`/api/automations/${automationId}`)).body;
  assert.equal(workspace.automation.memoryVersion, 5);
  const userDefinedRun2 = await request(`/api/automations/${automationId}/runs`, {
    method: "POST",
    body: JSON.stringify({ variables: { phase: "user-defined-run-2" } }),
  });
  assert.equal(userDefinedRun2.body.status, "succeeded");
  assert.equal(userDefinedRun2.body.memoryVersion, 5);
  assert.match(userDefinedRun2.body.compiledPrompt, new RegExp(userDefinedValueMarker));
  assert.ok(userDefinedRun2.body.artifact.structuredResult.changes.some((item) => (
    item.summary.includes(userDefinedValueMarker)
  )));

  const initialTriggers = await request(`/api/automations/${automationId}/triggers`);
  assert.equal(initialTriggers.response.status, 200);
  const scheduleTriggers = initialTriggers.body.items.filter((trigger) => trigger.triggerType === "schedule");
  assert.equal(scheduleTriggers.length, 6);
  assert.ok(scheduleTriggers.every((trigger) => trigger.activeVersion.version === 1));
  assert.ok(scheduleTriggers.every((trigger) => Date.parse(trigger.nextRunAt)));
  assert.deepEqual(new Set(scheduleTriggers.map((trigger) => trigger.config.timezone)), new Set([
    "Asia/Seoul",
    "America/New_York",
  ]));
  const unauthorizedTriggers = await request(
    `/api/automations/${automationId}/triggers`,
    {},
    { "oai-authenticated-user-email": otherEmail },
  );
  assert.equal(unauthorizedTriggers.response.status, 404);
  const scheduleTrigger = scheduleTriggers.find((trigger) => trigger.isCompatibilityPrimary);
  assert.ok(scheduleTrigger);
  const nonPrimarySchedule = scheduleTriggers.find((trigger) => !trigger.isCompatibilityPrimary);
  assert.ok(nonPrimarySchedule);
  const schedulePolicyChanged = await request(`/api/automations/${automationId}/triggers`, {
    method: "PATCH",
    body: JSON.stringify({
      triggerId: scheduleTrigger.id,
      expectedRevision: scheduleTrigger.revision,
      missedRunPolicy: "skip",
      label: `${scheduleTrigger.name} 수정`,
      scheduleKind: "weekly",
      weekdays: [4],
      time: "08:55",
      timezone: "Asia/Seoul",
      holidayPolicy: "run",
      holidays: [],
      changeReason: "통합 테스트 v2",
    }),
  });
  assert.equal(schedulePolicyChanged.body.missedRunPolicy, "skip");
  assert.equal(schedulePolicyChanged.body.activeVersion.version, 2);
  assert.equal(schedulePolicyChanged.body.activeVersion.previousVersionId, scheduleTrigger.activeVersion.id);
  assert.notEqual(schedulePolicyChanged.body.activeVersionId, scheduleTrigger.activeVersionId);
  assert.equal(schedulePolicyChanged.body.activeVersion.promptCompilerVersion, "schedio-prompt-compiler-v3.1");
  assert.notEqual(
    schedulePolicyChanged.body.activeVersion.compilerBaseFingerprint,
    scheduleTrigger.activeVersion.compilerBaseFingerprint,
  );
  const primaryProjectionAfterPatch = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT automation.schedule_kind, automation.weekdays_json, automation.time,
            automation.timezone, automation.holiday_policy, automation.holidays_json,
            automation.next_run_at, trigger.active_version_id, trigger.next_run_at AS trigger_next_run_at,
            version.schedule_kind AS version_schedule_kind, version.weekdays_json AS version_weekdays_json,
            version.time AS version_time, version.timezone AS version_timezone,
            version.holiday_policy AS version_holiday_policy, version.holidays_json AS version_holidays_json
     FROM automations AS automation
     JOIN automation_triggers AS trigger
       ON trigger.automation_id=automation.id AND trigger.is_compatibility_primary=1
     JOIN schedule_trigger_definition_versions AS version ON version.id=trigger.active_version_id
     WHERE automation.id='${safeAutomationId}'`,
    "--json",
  ]))[0].results[0];
  assert.equal(primaryProjectionAfterPatch.schedule_kind, primaryProjectionAfterPatch.version_schedule_kind);
  assert.equal(primaryProjectionAfterPatch.weekdays_json, primaryProjectionAfterPatch.version_weekdays_json);
  assert.equal(primaryProjectionAfterPatch.time, primaryProjectionAfterPatch.version_time);
  assert.equal(primaryProjectionAfterPatch.timezone, primaryProjectionAfterPatch.version_timezone);
  assert.equal(primaryProjectionAfterPatch.holiday_policy, primaryProjectionAfterPatch.version_holiday_policy);
  assert.equal(primaryProjectionAfterPatch.holidays_json, primaryProjectionAfterPatch.version_holidays_json);
  assert.equal(primaryProjectionAfterPatch.next_run_at, primaryProjectionAfterPatch.trigger_next_run_at);
  const staleScheduleUpdate = await request(`/api/automations/${automationId}/triggers`, {
    method: "PATCH",
    body: JSON.stringify({
      triggerId: scheduleTrigger.id,
      expectedRevision: scheduleTrigger.revision,
      time: "10:10",
      changeReason: "stale update",
    }),
  });
  assert.equal(staleScheduleUpdate.response.status, 409);
  assert.equal(staleScheduleUpdate.body.error.code, "VERSION_CONFLICT");
  const schedulePolicyRestored = await request(`/api/automations/${automationId}/triggers`, {
    method: "PATCH",
    body: JSON.stringify({
      triggerId: scheduleTrigger.id,
      expectedRevision: schedulePolicyChanged.body.revision,
      missedRunPolicy: "run_once",
      changeReason: "통합 테스트 정책 복원",
    }),
  });
  assert.equal(schedulePolicyRestored.response.status, 200);
  assert.equal(schedulePolicyRestored.body.activeVersion.version, 3);
  assert.equal(
    schedulePolicyRestored.body.activeVersion.compilerBaseFingerprint,
    schedulePolicyChanged.body.activeVersion.compilerBaseFingerprint,
  );

  const projectionBeforeNonPrimaryPatch = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT schedule_label, schedule_kind, weekdays_json, time, timezone,
            holiday_policy, holidays_json, next_run_at
     FROM automations WHERE id='${safeAutomationId}'`,
    "--json",
  ]))[0].results[0];
  const nonPrimaryChanged = await request(`/api/automations/${automationId}/triggers`, {
    method: "PATCH",
    body: JSON.stringify({
      triggerId: nonPrimarySchedule.id,
      expectedRevision: nonPrimarySchedule.revision,
      time: "23:17",
      timezone: "America/New_York",
      changeReason: "비-primary projection 격리",
    }),
  });
  assert.equal(nonPrimaryChanged.response.status, 200);
  assert.equal(nonPrimaryChanged.body.isCompatibilityPrimary, false);
  assert.equal(
    nonPrimaryChanged.body.activeVersion.compilerBaseFingerprint,
    nonPrimarySchedule.activeVersion.compilerBaseFingerprint,
  );
  const projectionAfterNonPrimaryPatch = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT schedule_label, schedule_kind, weekdays_json, time, timezone,
            holiday_policy, holidays_json, next_run_at
     FROM automations WHERE id='${safeAutomationId}'`,
    "--json",
  ]))[0].results[0];
  assert.deepEqual(projectionAfterNonPrimaryPatch, projectionBeforeNonPrimaryPatch);

  const s04AliasVersionId = `s04-r1-alias-${Date.now()}`;
  const safeS04AliasVersionId = s04AliasVersionId.replaceAll("'", "''");
  const safeS04PrimaryTriggerId = schedulePolicyRestored.body.id.replaceAll("'", "''");
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `INSERT INTO schedule_trigger_definition_versions (
       id, trigger_id, version, previous_version_id, created_by_id, created_at,
       change_reason, label, schedule_kind, time, timezone, weekdays_json,
       holiday_policy, holidays_json, missed_run_policy, context_variables_json,
       calendar_ref
     )
     SELECT '${safeS04AliasVersionId}', trigger.id, active.version + 1,
       active.id, 's04-r1-fixture', CURRENT_TIMESTAMP,
       'historical compatibility alias fixture', active.label, active.schedule_kind,
       active.time, active.timezone, active.weekdays_json, active.holiday_policy,
       active.holidays_json, active.missed_run_policy, active.context_variables_json,
       'generic/business-days/v1'
     FROM automation_triggers AS trigger
     JOIN schedule_trigger_definition_versions AS active ON active.id=trigger.active_version_id
     WHERE trigger.id='${safeS04PrimaryTriggerId}';
     UPDATE automation_triggers
     SET active_version_id='${safeS04AliasVersionId}',
         config_json=json_set(config_json, '$.calendarRef', 'generic/business-days/v1'),
         revision=revision + 1, updated_at=CURRENT_TIMESTAMP
     WHERE id='${safeS04PrimaryTriggerId}'`,
  ]);
  const s04AliasVersion = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT version, calendar_ref FROM schedule_trigger_definition_versions
     WHERE id='${safeS04AliasVersionId}'`,
    "--json",
  ]))[0].results[0];
  assert.equal(s04AliasVersion.calendar_ref, "generic/business-days/v1");

  workspace = (await request(`/api/automations/${automationId}`)).body;
  const legacyScheduleChanged = await request(`/api/automations/${automationId}`, {
    method: "PATCH",
    body: JSON.stringify({
      expectedRevision: workspace.automation.revision,
      scheduleKind: "weekly",
      weekdays: [5],
      time: "07:05",
      timezone: "Europe/London",
      holidayPolicy: "skip",
      holidays: ["2026-12-25"],
    }),
  });
  assert.equal(legacyScheduleChanged.response.status, 200);
  workspace = legacyScheduleChanged.body;
  const primaryAfterLegacyPatch = (await request(`/api/automations/${automationId}/triggers`))
    .body.items.find((trigger) => trigger.isCompatibilityPrimary);
  assert.equal(primaryAfterLegacyPatch.activeVersion.version, s04AliasVersion.version + 1);
  assert.equal(primaryAfterLegacyPatch.config.time, workspace.automation.time);
  assert.equal(primaryAfterLegacyPatch.config.timezone, workspace.automation.timezone);
  assert.deepEqual(primaryAfterLegacyPatch.config.weekdays, workspace.automation.weekdays);
  assert.equal(primaryAfterLegacyPatch.nextRunAt, workspace.automation.nextRunAt);
  const s04CanonicalLineage = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT historical.calendar_ref AS historical_ref,
            active.calendar_ref AS active_ref,
            active.previous_version_id
     FROM schedule_trigger_definition_versions AS historical
     JOIN automation_triggers AS trigger ON trigger.id=historical.trigger_id
     JOIN schedule_trigger_definition_versions AS active ON active.id=trigger.active_version_id
     WHERE historical.id='${safeS04AliasVersionId}'`,
    "--json",
  ]))[0].results[0];
  assert.equal(s04CanonicalLineage.historical_ref, "generic/business-days/v1");
  assert.equal(
    s04CanonicalLineage.active_ref,
    "calendar-provider/generic_weekday_compatibility/1.0.0/sha256:dee71218d8fa167436f21dbe40053bc0d658a188ae7319d72eea73f41463a69c",
  );
  assert.equal(s04CanonicalLineage.previous_version_id, s04AliasVersionId);

  const canonicalLegacyVersionId = primaryAfterLegacyPatch.activeVersion.id;
  const safeCanonicalLegacyVersionId = canonicalLegacyVersionId.replaceAll("'", "''");
  for (const [index, invalidRef] of [
    "missing/calendar/v1",
    `calendar-provider/generic_weekday_compatibility/1.0.0/sha256:${"0".repeat(64)}`,
  ].entries()) {
    const invalidVersionId = `s04-r1-invalid-${index}-${Date.now()}`;
    const safeInvalidVersionId = invalidVersionId.replaceAll("'", "''");
    wranglerCommand([
      "d1", "execute", "site-creator-d1", "--local", "--config", config,
      "--command",
      `INSERT INTO schedule_trigger_definition_versions (
         id, trigger_id, version, previous_version_id, created_by_id, created_at,
         change_reason, label, schedule_kind, time, timezone, weekdays_json,
         holiday_policy, holidays_json, missed_run_policy, context_variables_json,
         calendar_ref
       )
       SELECT '${safeInvalidVersionId}', trigger.id,
         (SELECT MAX(version) + 1 FROM schedule_trigger_definition_versions WHERE trigger_id=trigger.id),
         trigger.active_version_id, 's04-r1-fixture', CURRENT_TIMESTAMP,
         'invalid preserved ref fixture', active.label, active.schedule_kind, active.time,
         active.timezone, active.weekdays_json, active.holiday_policy, active.holidays_json,
         active.missed_run_policy, active.context_variables_json, ${sqlLiteral(invalidRef)}
       FROM automation_triggers AS trigger
       JOIN schedule_trigger_definition_versions AS active ON active.id=trigger.active_version_id
       WHERE trigger.id='${safeS04PrimaryTriggerId}';
       UPDATE automation_triggers SET active_version_id='${safeInvalidVersionId}',
         revision=revision + 1, updated_at=CURRENT_TIMESTAMP
       WHERE id='${safeS04PrimaryTriggerId}'`,
    ]);
    const beforeRejectedPatch = JSON.parse(wranglerCommand([
      "d1", "execute", "site-creator-d1", "--local", "--config", config,
      "--command",
      `SELECT automation.revision AS automation_revision,
              trigger.revision AS trigger_revision, trigger.active_version_id,
              (SELECT COUNT(*) FROM schedule_trigger_definition_versions
               WHERE trigger_id=trigger.id) AS version_count
       FROM automations AS automation
       JOIN automation_triggers AS trigger ON trigger.automation_id=automation.id
       WHERE automation.id='${safeAutomationId}' AND trigger.id='${safeS04PrimaryTriggerId}'`,
      "--json",
    ]))[0].results[0];
    const rejectedPatch = await request(`/api/automations/${automationId}`, {
      method: "PATCH",
      body: JSON.stringify({
        expectedRevision: beforeRejectedPatch.automation_revision,
        time: `07:0${index + 6}`,
      }),
    });
    assert.equal(rejectedPatch.response.status, 400);
    assert.equal(rejectedPatch.body.error.code, "VALIDATION_ERROR");
    const afterRejectedPatch = JSON.parse(wranglerCommand([
      "d1", "execute", "site-creator-d1", "--local", "--config", config,
      "--command",
      `SELECT automation.revision AS automation_revision,
              trigger.revision AS trigger_revision, trigger.active_version_id,
              (SELECT COUNT(*) FROM schedule_trigger_definition_versions
               WHERE trigger_id=trigger.id) AS version_count
       FROM automations AS automation
       JOIN automation_triggers AS trigger ON trigger.automation_id=automation.id
       WHERE automation.id='${safeAutomationId}' AND trigger.id='${safeS04PrimaryTriggerId}'`,
      "--json",
    ]))[0].results[0];
    assert.deepEqual(afterRejectedPatch, beforeRejectedPatch);
  }
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE automation_triggers SET active_version_id='${safeCanonicalLegacyVersionId}',
       config_json=json_set(config_json, '$.calendarRef',
         'calendar-provider/generic_weekday_compatibility/1.0.0/sha256:dee71218d8fa167436f21dbe40053bc0d658a188ae7319d72eea73f41463a69c'),
       revision=revision + 1, updated_at=CURRENT_TIMESTAMP
     WHERE id='${safeS04PrimaryTriggerId}'`,
  ]);
  const primaryAfterS04Attacks = (await request(`/api/automations/${automationId}/triggers`))
    .body.items.find((trigger) => trigger.isCompatibilityPrimary);
  assert.equal(primaryAfterS04Attacks.activeVersion.id, canonicalLegacyVersionId);

  const primaryDisableAuditBefore = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT
       (SELECT COUNT(*) FROM schedule_trigger_definition_versions
        WHERE trigger_id='${primaryAfterLegacyPatch.id.replaceAll("'", "''")}') AS version_count,
       (SELECT COUNT(*) FROM operation_events
        WHERE event_type='schedule_trigger_disabled'
          AND json_extract(metadata_json, '$.triggerId')='${primaryAfterLegacyPatch.id.replaceAll("'", "''")}') AS audit_count`,
    "--json",
  ]))[0].results[0];
  const primaryDisabled = await request(`/api/automations/${automationId}/triggers`, {
    method: "PATCH",
    body: JSON.stringify({
      triggerId: primaryAfterLegacyPatch.id,
      expectedRevision: primaryAfterS04Attacks.revision,
      enabled: false,
      changeReason: "compatibility primary disable projection",
    }),
  });
  assert.equal(primaryDisabled.response.status, 200);
  assert.equal(primaryDisabled.body.enabled, false);
  assert.equal(primaryDisabled.body.nextRunAt, undefined);
  assert.equal(primaryDisabled.body.activeVersion.version, 8);
  assert.equal(primaryDisabled.body.activeVersion.promptCompilerVersion, "schedio-prompt-compiler-v3.1");
  assert.equal(
    primaryDisabled.body.activeVersion.compilerBaseFingerprint,
    schedulePolicyRestored.body.activeVersion.compilerBaseFingerprint,
  );
  const workspaceWithPrimaryDisabled = await request(`/api/automations/${automationId}`);
  assert.equal(workspaceWithPrimaryDisabled.response.status, 200);
  assert.equal(workspaceWithPrimaryDisabled.body.automation.nextRunAt, null);
  const safeCompatibilityPrimaryTriggerId = primaryAfterLegacyPatch.id.replaceAll("'", "''");
  const primaryDisabledDirect = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT trigger.enabled, trigger.revision, trigger.next_run_at AS trigger_next_run_at,
            automation.next_run_at AS automation_next_run_at,
            (SELECT COUNT(*) FROM schedule_trigger_definition_versions
             WHERE trigger_id=trigger.id) AS version_count,
            (SELECT COUNT(*) FROM operation_events
             WHERE event_type='schedule_trigger_disabled'
               AND json_extract(metadata_json, '$.triggerId')=trigger.id) AS audit_count
     FROM automation_triggers AS trigger
     JOIN automations AS automation ON automation.id=trigger.automation_id
     WHERE trigger.id='${safeCompatibilityPrimaryTriggerId}'`,
    "--json",
  ]))[0].results[0];
  assert.equal(primaryDisabledDirect.enabled, 0);
  assert.equal(primaryDisabledDirect.trigger_next_run_at, null);
  assert.equal(primaryDisabledDirect.automation_next_run_at, null);
  assert.equal(primaryDisabledDirect.version_count, primaryDisableAuditBefore.version_count + 1);
  assert.equal(primaryDisabledDirect.audit_count, primaryDisableAuditBefore.audit_count + 1);
  const stalePrimaryDisable = await request(`/api/automations/${automationId}/triggers`, {
    method: "PATCH",
    body: JSON.stringify({
      triggerId: primaryAfterLegacyPatch.id,
      expectedRevision: primaryAfterS04Attacks.revision,
      enabled: false,
      changeReason: "stale primary duplicate disable",
    }),
  });
  assert.equal(stalePrimaryDisable.response.status, 409);
  const primaryAfterStaleDisable = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT trigger.revision, trigger.next_run_at AS trigger_next_run_at,
            automation.next_run_at AS automation_next_run_at,
            (SELECT COUNT(*) FROM schedule_trigger_definition_versions
             WHERE trigger_id=trigger.id) AS version_count,
            (SELECT COUNT(*) FROM operation_events
             WHERE event_type='schedule_trigger_disabled'
               AND json_extract(metadata_json, '$.triggerId')=trigger.id) AS audit_count
     FROM automation_triggers AS trigger
     JOIN automations AS automation ON automation.id=trigger.automation_id
     WHERE trigger.id='${safeCompatibilityPrimaryTriggerId}'`,
    "--json",
  ]))[0].results[0];
  assert.deepEqual(primaryAfterStaleDisable, {
    revision: primaryDisabledDirect.revision,
    trigger_next_run_at: null,
    automation_next_run_at: null,
    version_count: primaryDisabledDirect.version_count,
    audit_count: primaryDisabledDirect.audit_count,
  });
  const primaryReenabled = await request(`/api/automations/${automationId}/triggers`, {
    method: "PATCH",
    body: JSON.stringify({
      triggerId: primaryAfterLegacyPatch.id,
      expectedRevision: primaryDisabled.body.revision,
      enabled: true,
      changeReason: "compatibility primary re-enable projection",
    }),
  });
  assert.equal(primaryReenabled.response.status, 200);
  assert.equal(primaryReenabled.body.enabled, true);
  assert.ok(Date.parse(primaryReenabled.body.nextRunAt));
  assert.equal(primaryReenabled.body.activeVersion.version, 9);
  assert.equal(
    primaryReenabled.body.activeVersion.compilerBaseFingerprint,
    primaryDisabled.body.activeVersion.compilerBaseFingerprint,
  );
  const workspaceWithPrimaryReenabled = await request(`/api/automations/${automationId}`);
  assert.equal(workspaceWithPrimaryReenabled.body.automation.nextRunAt, primaryReenabled.body.nextRunAt);
  const primaryReenabledDirect = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT trigger.enabled, trigger.next_run_at AS trigger_next_run_at,
            automation.next_run_at AS automation_next_run_at,
            (SELECT COUNT(*) FROM operation_events
             WHERE event_type='schedule_trigger_disabled'
               AND json_extract(metadata_json, '$.triggerId')=trigger.id) AS audit_count
     FROM automation_triggers AS trigger
     JOIN automations AS automation ON automation.id=trigger.automation_id
     WHERE trigger.id='${safeCompatibilityPrimaryTriggerId}'`,
    "--json",
  ]))[0].results[0];
  assert.equal(primaryReenabledDirect.enabled, 1);
  assert.equal(primaryReenabledDirect.trigger_next_run_at, primaryReenabled.body.nextRunAt);
  assert.equal(primaryReenabledDirect.automation_next_run_at, primaryReenabled.body.nextRunAt);
  assert.equal(primaryReenabledDirect.audit_count, primaryDisabledDirect.audit_count);

  const postedSchedule = await request(`/api/automations/${automationId}/triggers`, {
    method: "POST",
    body: JSON.stringify({
      triggerType: "schedule",
      label: "추가 UTC 일정",
      scheduleKind: "daily",
      weekdays: [],
      time: "06:45",
      timezone: "UTC",
      holidayPolicy: "run",
      holidays: [],
      missedRunPolicy: "run_once",
      contextVariables: { phase: "extra" },
      changeReason: "POST schedule 검증",
    }),
  });
  assert.equal(postedSchedule.response.status, 201);
  assert.equal(postedSchedule.body.activeVersion.version, 1);
  assert.equal(postedSchedule.body.revision, 1);
  assert.equal(postedSchedule.body.isCompatibilityPrimary, false);
  assert.equal(postedSchedule.body.activeVersion.promptCompilerVersion, "schedio-prompt-compiler-v3.1");
  assert.ok(postedSchedule.body.activeVersion.compilerBaseFingerprint);

  const safeTriggerId = scheduleTrigger.id.replaceAll("'", "''");
  const versionRows = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT version, previous_version_id, label, prompt_compiler_version,
            compiler_base_contract_json, compiler_base_fingerprint
     FROM schedule_trigger_definition_versions WHERE trigger_id='${safeTriggerId}' ORDER BY version`,
    "--json",
  ]))[0].results;
  assert.deepEqual(versionRows.map((row) => row.version), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(versionRows[0].previous_version_id, null);
  assert.equal(versionRows[1].previous_version_id, scheduleTrigger.activeVersion.id);
  assert.equal(versionRows[7].prompt_compiler_version, "schedio-prompt-compiler-v3.1");
  assert.ok(versionRows[7].compiler_base_contract_json);
  assert.ok(versionRows[7].compiler_base_fingerprint);

  const dueIndex = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", "PRAGMA index_list('automation_triggers');",
    "--json",
  ]))[0].results;
  assert.ok(dueIndex.some((index) => index.name === "automation_triggers_due_idx"));
  const activeVersionForeignKeys = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", "PRAGMA foreign_key_list('automation_triggers');",
    "--json",
  ]))[0].results;
  assert.ok(activeVersionForeignKeys.some((foreignKey) => (
    foreignKey.from === "active_version_id"
      && foreignKey.table === "schedule_trigger_definition_versions"
  )));
  await stopServer();
  await startServer({ simulator: true });
  const webhookSecret = "integration-webhook-secret-2026";
  const webhookTrigger = await request(`/api/automations/${automationId}/triggers`, {
    method: "POST",
    body: JSON.stringify({
      triggerType: "webhook",
      name: "Signed integration hook",
      missedRunPolicy: "run_once",
      webhookSecret,
    }),
  });
  assert.equal(webhookTrigger.response.status, 201);
  assert.equal(webhookTrigger.body.config.webhookSecretDigest.length, 64);
  assert.doesNotMatch(JSON.stringify(webhookTrigger.body), new RegExp(webhookSecret));
  const webhookRun = await request(`/api/hooks/${webhookTrigger.body.id}`, {
    method: "POST",
    headers: {
      "x-schedio-webhook-secret": webhookSecret,
      "idempotency-key": "webhook-integration-1",
    },
    body: JSON.stringify({ variables: { source: "signed-hook" } }),
  }, {});
  assert.equal(webhookRun.response.status, 202);
  assert.equal(webhookRun.body.status, "queued");
  const duplicateWebhookRun = await request(`/api/hooks/${webhookTrigger.body.id}`, {
    method: "POST",
    headers: {
      "x-schedio-webhook-secret": webhookSecret,
      "idempotency-key": "webhook-integration-1",
    },
    body: JSON.stringify({ variables: { source: "signed-hook" } }),
  }, {});
  assert.equal(
    duplicateWebhookRun.body.id,
    webhookRun.body.id,
    `duplicate webhook response: ${duplicateWebhookRun.response.status} ${JSON.stringify(duplicateWebhookRun.body)}\n${serverOutput.slice(-4_000)}`,
  );
  const consumedWebhook = await request("/internal/executions/consume", { method: "POST" });
  assert.equal(consumedWebhook.response.status, 200);
  const completedWebhookRun = await request(`/api/runs/${webhookRun.body.id}`);
  assert.equal(completedWebhookRun.body.status, "succeeded");
  const eventTrigger = await request(`/api/automations/${automationId}/triggers`, {
    method: "POST",
    body: JSON.stringify({
      triggerType: "event",
      name: "Internal integration event",
      missedRunPolicy: "catch_up",
      eventName: "integration.report.requested",
    }),
  });
  assert.equal(eventTrigger.response.status, 201);

  const inAppDelivery = await request(`/api/automations/${automationId}/deliveries`, {
    method: "POST",
    body: JSON.stringify({ channel: "in_app", name: "Workspace feed" }),
  });
  assert.equal(inAppDelivery.response.status, 201);
  const deliveredRun = await request(`/api/automations/${automationId}/runs`, {
    method: "POST",
    headers: { "idempotency-key": "delivery-integration-1" },
    body: JSON.stringify({ variables: { delivery: "verify" } }),
  });
  assert.equal(deliveredRun.body.status, "succeeded");
  const deliveryState = await request(`/api/automations/${automationId}/deliveries`);
  assert.ok(deliveryState.body.attempts.some((attempt) => (
    attempt.runId === deliveredRun.body.id && attempt.status === "succeeded"
  )));

  const replay = await request(`/api/runs/${successfulRun.id}/replay`, {
    method: "POST",
    body: JSON.stringify({
      mode: "same_evidence",
      name: "Integration replay",
      variableOverrides: { region: "US" },
    }),
  });
  assert.equal(replay.response.status, 201);
  assert.equal(replay.body.run.parentRunId, successfulRun.id);
  assert.equal(replay.body.run.input.variables.region, "US");
  assert.equal(replay.body.comparison.sourceRunId, successfulRun.id);

  const suite = await request(`/api/automations/${automationId}/evaluations`, {
    method: "POST",
    body: JSON.stringify({
      name: "Integration golden",
      fixtures: [{
        id: "baseline",
        name: "Baseline",
        variables: { region: "KR" },
        expected: { schemaMustPass: true, minimumCitationCoverage: 0 },
      }],
    }),
  });
  assert.equal(suite.response.status, 201);
  const evaluation = await request(`/api/evaluation-suites/${suite.body.id}/run`, { method: "POST" });
  assert.equal(evaluation.response.status, 201);
  assert.equal(evaluation.body.status, "completed");
  assert.equal(evaluation.body.regressionCount, 0);
  assert.equal(evaluation.body.comparison.baselineEvaluationRunId, null);
  assert.equal(evaluation.body.comparison.currentMetrics.schemaSuccessRate, 1);
  const suiteV2 = await request(`/api/automations/${automationId}/evaluations`, {
    method: "POST",
    body: JSON.stringify({
      name: "Integration golden",
      fixtures: [{
        id: "baseline",
        name: "Baseline",
        variables: { region: "US" },
        expected: { schemaMustPass: true, minimumCitationCoverage: 0 },
      }],
    }),
  });
  assert.equal(suiteV2.body.version, 2);
  const evaluationV2 = await request(`/api/evaluation-suites/${suiteV2.body.id}/run`, { method: "POST" });
  assert.equal(evaluationV2.body.comparison.baselineEvaluationRunId, evaluation.body.id);
  assert.equal(evaluationV2.body.comparison.configurationChanged.model, false);

  const staleProposal = await request(`/api/automations/${automationId}/memory-mutations/preview`, {
    method: "POST",
    body: JSON.stringify({
      expectedRevision: workspace.automation.revision,
      expectedMemoryVersion: workspace.automation.memoryVersion,
      expectedSchemaVersion: workspace.automation.memorySchemaVersion,
      operations: [{
        operation: "patch",
        recordId: workspace.memoryRecords[0].id,
        patch: [{ op: "add", path: "/managementNote", value: "stale proposal" }],
      }],
    }),
  });
  const winningProposal = await request(`/api/automations/${automationId}/memory-mutations/preview`, {
    method: "POST",
    body: JSON.stringify({
      expectedRevision: workspace.automation.revision,
      expectedMemoryVersion: workspace.automation.memoryVersion,
      expectedSchemaVersion: workspace.automation.memorySchemaVersion,
      operations: [{
        operation: "patch",
        recordId: workspace.memoryRecords[0].id,
        patch: [{ op: "replace", path: "/priority", value: 77 }],
      }],
    }),
  });
  const winningApproval = await request(
    `/api/automations/${automationId}/memory-mutations/${winningProposal.body.id}/approve`,
    { method: "POST" },
  );
  assert.equal(winningApproval.response.status, 200);
  const staleApproval = await request(
    `/api/automations/${automationId}/memory-mutations/${staleProposal.body.id}/approve`,
    { method: "POST" },
  );
  assert.equal(staleApproval.response.status, 409);
  const approvalInbox = await request("/api/approvals");
  assert.ok(approvalInbox.body.items.some((item) => (
    item.proposal.id === staleProposal.body.id && item.proposal.status === "conflicted"
  )));
  const rebased = await request(
    `/api/automations/${automationId}/memory-mutations/${staleProposal.body.id}/rebase`,
    { method: "POST" },
  );
  assert.equal(rebased.response.status, 201);
  assert.equal(rebased.body.status, "pending");
  const superseded = await request(
    `/api/automations/${automationId}/memory-mutations/${rebased.body.id}/supersede`,
    { method: "POST" },
  );
  assert.equal(superseded.body.status, "superseded");
  workspace = (await request(`/api/automations/${automationId}`)).body;
  const beforeRestoreMemoryVersion = workspace.automation.memoryVersion;

  const restorePreview = await request(
    `/api/automations/${automationId}/memory/restore/preview`,
    {
      method: "POST",
      body: JSON.stringify({
        version: 2,
        expectedRevision: workspace.automation.revision,
        expectedMemoryVersion: workspace.automation.memoryVersion,
        expectedSchemaVersion: workspace.automation.memorySchemaVersion,
      }),
    },
  );
  assert.equal(restorePreview.response.status, 201);
  assert.equal(restorePreview.body.status, "pending");
  assert.equal(restorePreview.body.preview.before.length, 2);
  assert.equal(restorePreview.body.preview.after.length, 1);
  const restoreApproved = await request(
    `/api/automations/${automationId}/memory-mutations/${restorePreview.body.id}/approve`,
    { method: "POST" },
  );
  assert.equal(restoreApproved.response.status, 200);
  workspace = (await request(`/api/automations/${automationId}`)).body;
  assert.equal(workspace.automation.memoryVersion, beforeRestoreMemoryVersion + 1);
  assert.equal(workspace.automation.domainDefinitionVersion, 3);
  assert.equal(workspace.automation.memorySchemaVersion, 3);
  assert.equal(workspace.memoryRecords.length, 1);
  assert.equal(workspace.memorySnapshots.find((item) => item.version === 4).records.length, 2);
  assert.equal(workspace.memorySnapshots.find((item) => item.version === workspace.automation.memoryVersion).records.length, 1);

  const approvalDraft = {
    ...draft,
    name: `Approval atomicity ${Date.now()}`,
    initialMemoryRecords: [{
      namespace: "atomicity",
      recordType: "counter",
      key: "only",
      label: "Atomic counter",
      value: { count: 1 },
      managementState: "tracking",
      priority: 50,
      tags: ["r2"],
    }],
  };
  const approvalPreview = await request("/api/automations/preview", {
    method: "POST",
    body: JSON.stringify(approvalDraft),
  });
  const approvalCreated = await createAutomationFromExactPreview(approvalDraft, approvalPreview);
  assert.equal(approvalCreated.response.status, 201, JSON.stringify(approvalCreated.body));
  const approvalAutomationId = approvalCreated.body.automation.id;
  const safeApprovalAutomationId = approvalAutomationId.replaceAll("'", "''");
  const approvalState = () => JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT automation.revision, automation.memory_version,
       (SELECT COUNT(*) FROM memory_records WHERE automation_id=automation.id) AS record_count,
       (SELECT priority FROM memory_records WHERE automation_id=automation.id LIMIT 1) AS priority,
       (SELECT COUNT(*) FROM memory_record_events WHERE automation_id=automation.id) AS event_count,
       (SELECT COUNT(*) FROM memory_snapshots WHERE automation_id=automation.id) AS snapshot_count,
       (SELECT COUNT(*) FROM user_updates WHERE automation_id=automation.id) AS update_count,
       (SELECT COUNT(*) FROM user_update_memory_record_events AS link
          JOIN user_updates AS update_row ON update_row.id=link.user_update_id
         WHERE update_row.automation_id=automation.id) AS link_count
     FROM automations AS automation WHERE automation.id='${safeApprovalAutomationId}'`,
    "--json",
  ]))[0].results[0];
  const createApprovalProposal = async (priority) => {
    const current = (await request(`/api/automations/${approvalAutomationId}`)).body;
    return request(`/api/automations/${approvalAutomationId}/memory-mutations/preview`, {
      method: "POST",
      body: JSON.stringify({
        expectedRevision: current.automation.revision,
        expectedMemoryVersion: current.automation.memoryVersion,
        expectedSchemaVersion: current.automation.memorySchemaVersion,
        operations: [{
          operation: "patch",
          recordId: current.memoryRecords[0].id,
          patch: [{ op: "replace", path: "/priority", value: priority }],
        }],
      }),
    });
  };

  const sameProposal = await createApprovalProposal(51);
  assert.equal(sameProposal.response.status, 201);
  const beforeSameApproval = approvalState();
  const sameApprovalResults = await Promise.all([
    request(`/api/automations/${approvalAutomationId}/memory-mutations/${sameProposal.body.id}/approve`, { method: "POST" }),
    request(`/api/automations/${approvalAutomationId}/memory-mutations/${sameProposal.body.id}/approve`, { method: "POST" }),
  ]);
  assert.deepEqual(sameApprovalResults.map((result) => result.response.status).sort(), [200, 409]);
  const afterSameApproval = approvalState();
  assert.equal(afterSameApproval.revision, beforeSameApproval.revision + 1);
  assert.equal(afterSameApproval.memory_version, beforeSameApproval.memory_version + 1);
  assert.equal(afterSameApproval.record_count, beforeSameApproval.record_count);
  assert.equal(afterSameApproval.event_count, beforeSameApproval.event_count + 1);
  assert.equal(afterSameApproval.snapshot_count, beforeSameApproval.snapshot_count + 1);
  assert.equal(afterSameApproval.update_count, beforeSameApproval.update_count + 1);
  assert.equal(afterSameApproval.link_count, beforeSameApproval.link_count + 1);
  assert.equal(afterSameApproval.priority, 51);
  const beforeRetry = approvalState();
  assert.equal((await request(`/api/automations/${approvalAutomationId}/memory-mutations/${sameProposal.body.id}/approve`, { method: "POST" })).response.status, 409);
  assert.deepEqual(approvalState(), beforeRetry);

  const staleBase = (await request(`/api/automations/${approvalAutomationId}`)).body;
  const staleProposalBody = (priority) => JSON.stringify({
    expectedRevision: staleBase.automation.revision,
    expectedMemoryVersion: staleBase.automation.memoryVersion,
    expectedSchemaVersion: staleBase.automation.memorySchemaVersion,
    operations: [{
      operation: "patch",
      recordId: staleBase.memoryRecords[0].id,
      patch: [{ op: "replace", path: "/priority", value: priority }],
    }],
  });
  const [staleOne, staleTwo] = await Promise.all([
    request(`/api/automations/${approvalAutomationId}/memory-mutations/preview`, { method: "POST", body: staleProposalBody(52) }),
    request(`/api/automations/${approvalAutomationId}/memory-mutations/preview`, { method: "POST", body: staleProposalBody(53) }),
  ]);
  assert.equal(staleOne.response.status, 201);
  assert.equal(staleTwo.response.status, 201);
  const beforeStaleRace = approvalState();
  const staleRaceResults = await Promise.all([
    request(`/api/automations/${approvalAutomationId}/memory-mutations/${staleOne.body.id}/approve`, { method: "POST" }),
    request(`/api/automations/${approvalAutomationId}/memory-mutations/${staleTwo.body.id}/approve`, { method: "POST" }),
  ]);
  assert.deepEqual(staleRaceResults.map((result) => result.response.status).sort(), [200, 409]);
  const afterStaleRace = approvalState();
  assert.equal(afterStaleRace.revision, beforeStaleRace.revision + 1);
  assert.equal(afterStaleRace.memory_version, beforeStaleRace.memory_version + 1);
  assert.equal(afterStaleRace.event_count, beforeStaleRace.event_count + 1);
  assert.equal(afterStaleRace.snapshot_count, beforeStaleRace.snapshot_count + 1);
  assert.equal(afterStaleRace.update_count, beforeStaleRace.update_count + 1);
  assert.equal(afterStaleRace.link_count, beforeStaleRace.link_count + 1);

  const lateFailureProposal = await createApprovalProposal(54);
  assert.equal(lateFailureProposal.response.status, 201);
  const safeLateProposalId = lateFailureProposal.body.id.replaceAll("'", "''");
  const beforeLateFailure = approvalState();
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `CREATE TRIGGER v05_r2_forced_late_failure
     BEFORE INSERT ON memory_record_events
     WHEN NEW.proposal_id='${safeLateProposalId}'
     BEGIN SELECT RAISE(ABORT, 'v05 r2 forced late failure'); END`,
  ]);
  const lateFailureApproval = await request(
    `/api/automations/${approvalAutomationId}/memory-mutations/${lateFailureProposal.body.id}/approve`,
    { method: "POST" },
  );
  assert.equal(lateFailureApproval.response.status, 409, JSON.stringify(lateFailureApproval.body));
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", "DROP TRIGGER v05_r2_forced_late_failure",
  ]);
  assert.deepEqual(approvalState(), beforeLateFailure);

  const invalidUiWorkspace = (await request(`/api/automations/${approvalAutomationId}`)).body;
  const localRefMemoryUiSchema = {
    contractVersion: "1.0",
    title: "Local ref action",
    recordViews: [{
      id: "records",
      title: "Records",
      columns: [{ id: "label", label: "Label", path: "/label" }],
    }],
    actions: [{
      id: "submit-order",
      title: "Submit order",
      submitLabel: "Preview",
      inputSchema: {
        type: "object",
        allOf: [{ $ref: "#/$defs/request" }],
        $defs: {
          request: {
            type: "object",
            properties: { order: { $ref: "#/$defs/order" } },
          },
          order: {
            type: "object",
            allOf: [{ properties: { amount: { type: "number", exclusiveMinimum: 0 } } }],
          },
        },
      },
      fields: [{
        id: "amount",
        label: "Amount",
        path: "/order/amount",
        control: "number",
        required: true,
        min: 0.01,
      }],
    }],
  };
  const validLocalRefPreview = await request(`/api/automations/${approvalAutomationId}/domain`, {
    method: "POST",
    body: JSON.stringify({
      expectedRevision: invalidUiWorkspace.automation.revision,
      expectedMemoryVersion: invalidUiWorkspace.automation.memoryVersion,
      expectedSchemaVersion: invalidUiWorkspace.automation.memorySchemaVersion,
      kind: "user_defined",
      packId: "generic",
      name: "Valid local ref UI contract",
      memorySchemaMode: "schemaless",
      memoryUiSchema: localRefMemoryUiSchema,
      dataRequirements: [],
      validationRules: [],
      migrationOperations: [],
      changeReason: "Exercise local ref and composition resolution",
    }),
  });
  assert.equal(validLocalRefPreview.response.status, 201, JSON.stringify(validLocalRefPreview.body));
  assert.deepEqual(validLocalRefPreview.body.proposedDomainDefinition.memoryUiSchema, localRefMemoryUiSchema);
  assert.equal((await request(
    `/api/automations/${approvalAutomationId}/memory-mutations/${validLocalRefPreview.body.id}/reject`,
    { method: "POST" },
  )).response.status, 200);

  const danglingRefMemoryUiSchema = structuredClone(localRefMemoryUiSchema);
  danglingRefMemoryUiSchema.actions[0].inputSchema.$defs.order = { $ref: "#/$defs/missing" };
  const proposalsBeforeInvalidUi = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", `SELECT COUNT(*) AS count FROM memory_mutation_proposals WHERE automation_id='${safeApprovalAutomationId}'`, "--json",
  ]))[0].results[0].count;
  const danglingRefPreview = await request(`/api/automations/${approvalAutomationId}/domain`, {
    method: "POST",
    body: JSON.stringify({
      expectedRevision: invalidUiWorkspace.automation.revision,
      expectedMemoryVersion: invalidUiWorkspace.automation.memoryVersion,
      expectedSchemaVersion: invalidUiWorkspace.automation.memorySchemaVersion,
      kind: "user_defined",
      packId: "generic",
      name: "Dangling local ref UI contract",
      memorySchemaMode: "schemaless",
      memoryUiSchema: danglingRefMemoryUiSchema,
      dataRequirements: [],
      validationRules: [],
      migrationOperations: [],
      changeReason: "Must fail before persistence",
    }),
  });
  assert.equal(danglingRefPreview.response.status, 400, JSON.stringify(danglingRefPreview.body));
  assert.equal(JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", `SELECT COUNT(*) AS count FROM memory_mutation_proposals WHERE automation_id='${safeApprovalAutomationId}'`, "--json",
  ]))[0].results[0].count, proposalsBeforeInvalidUi);

  const memoryUiWithActionSchema = (inputSchema, pattern = undefined) => ({
    contractVersion: "1.0",
    title: "Portable action contract",
    recordViews: [{
      id: "records",
      title: "Records",
      columns: [{ id: "label", label: "Label", path: "/label" }],
    }],
    actions: [{
      id: "submit-code",
      title: "Submit code",
      submitLabel: "Preview",
      inputSchema: pattern === undefined ? inputSchema : {
        type: "object",
        properties: { code: { type: "string", pattern } },
      },
      fields: [{ id: "code", label: "Code", path: "/code", control: "text", required: true }],
    }],
  });
  const validSafePatternMemoryUi = memoryUiWithActionSchema({
    type: "object",
    properties: { code: { type: "string", pattern: "^[A-Za-z0-9._-]{2}$" } },
  });
  const validSafePatternPreview = await request(`/api/automations/${approvalAutomationId}/domain`, {
    method: "POST",
    body: JSON.stringify({
      expectedRevision: invalidUiWorkspace.automation.revision,
      expectedMemoryVersion: invalidUiWorkspace.automation.memoryVersion,
      expectedSchemaVersion: invalidUiWorkspace.automation.memorySchemaVersion,
      kind: "user_defined",
      packId: "generic",
      name: "Valid portable pattern contract",
      memorySchemaMode: "schemaless",
      memoryUiSchema: validSafePatternMemoryUi,
      dataRequirements: [],
      validationRules: [],
      migrationOperations: [],
      changeReason: "Exercise the portable pattern subset",
    }),
  });
  assert.equal(validSafePatternPreview.response.status, 201, JSON.stringify(validSafePatternPreview.body));
  assert.equal((await request(
    `/api/automations/${approvalAutomationId}/memory-mutations/${validSafePatternPreview.body.id}/reject`,
    { method: "POST" },
  )).response.status, 200);
  const validEmptyTokenMemoryUi = memoryUiWithActionSchema({
    type: "object",
    properties: { code: { type: "string" } },
    allOf: [{ $ref: "#/$defs/" }],
    $defs: { "": { properties: { code: { type: "string" } } } },
  });
  const validEmptyTokenPreview = await request(`/api/automations/${approvalAutomationId}/domain`, {
    method: "POST",
    body: JSON.stringify({
      expectedRevision: invalidUiWorkspace.automation.revision,
      expectedMemoryVersion: invalidUiWorkspace.automation.memoryVersion,
      expectedSchemaVersion: invalidUiWorkspace.automation.memorySchemaVersion,
      kind: "user_defined",
      packId: "generic",
      name: "Valid empty-token local ref contract",
      memorySchemaMode: "schemaless",
      memoryUiSchema: validEmptyTokenMemoryUi,
      dataRequirements: [],
      validationRules: [],
      migrationOperations: [],
      changeReason: "Preserve RFC 6901 empty-token resolution",
    }),
  });
  assert.equal(validEmptyTokenPreview.response.status, 201, JSON.stringify(validEmptyTokenPreview.body));
  assert.equal((await request(
    `/api/automations/${approvalAutomationId}/memory-mutations/${validEmptyTokenPreview.body.id}/reject`,
    { method: "POST" },
  )).response.status, 200);
  const validConsecutiveEmptyTokenMemoryUi = memoryUiWithActionSchema({
    type: "object",
    properties: { code: { type: "string" } },
    allOf: [{ $ref: "#/$defs/holder/const//" }],
    $defs: {
      holder: { const: { "": { "": { properties: { code: { type: "string" } } } } } },
    },
  });
  const validConsecutiveEmptyTokenPreview = await request(`/api/automations/${approvalAutomationId}/domain`, {
    method: "POST",
    body: JSON.stringify({
      expectedRevision: invalidUiWorkspace.automation.revision,
      expectedMemoryVersion: invalidUiWorkspace.automation.memoryVersion,
      expectedSchemaVersion: invalidUiWorkspace.automation.memorySchemaVersion,
      kind: "user_defined",
      packId: "generic",
      name: "Valid consecutive empty-token local ref contract",
      memorySchemaMode: "schemaless",
      memoryUiSchema: validConsecutiveEmptyTokenMemoryUi,
      dataRequirements: [],
      validationRules: [],
      migrationOperations: [],
      changeReason: "Preserve consecutive RFC 6901 empty-token resolution",
    }),
  });
  assert.equal(
    validConsecutiveEmptyTokenPreview.response.status,
    201,
    JSON.stringify(validConsecutiveEmptyTokenPreview.body),
  );
  assert.equal((await request(
    `/api/automations/${approvalAutomationId}/memory-mutations/${validConsecutiveEmptyTokenPreview.body.id}/reject`,
    { method: "POST" },
  )).response.status, 200);
  const proposalsBeforeR4Invalid = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", `SELECT COUNT(*) AS count FROM memory_mutation_proposals WHERE automation_id='${safeApprovalAutomationId}'`, "--json",
  ]))[0].results[0].count;

  const rootWithCode = { type: "object", properties: { code: { type: "string" } } };
  const nulPatternCases = [
    ["plain NUL", "\u0000"],
    ["NUL repeated quantifier", "\u0000**"],
    ["NUL misplaced anchor", "\u0000^"],
    ["NUL over-wide exact quantifier", "\u0000{00001}"],
    ["NUL unmatched close", "\u0000]"],
    ["NUL overlength suffix", `\u0000${"a".repeat(300)}`],
  ];
  const invalidActionSchemas = [
    ["malformed ref escape", { ...rootWithCode, $defs: { probe: { $ref: "#/$defs/ord~2er" } } }],
    ["trailing ref escape", { ...rootWithCode, $defs: { probe: { $ref: "#/$defs/order~" } } }],
    ["external ref", { ...rootWithCode, $defs: { probe: { $ref: "https://example.test/schema" } } }],
    ["unsafe ref segment", { ...rootWithCode, $defs: { probe: { $ref: "#/$defs/constructor" } } }],
    ["dangling trailing empty ref", {
      ...rootWithCode,
      $defs: {
        group: { type: "object", properties: { x: { type: "string" } } },
        probe: { $ref: "#/$defs/group/" },
      },
    }],
    ["dangling consecutive empty ref", {
      ...rootWithCode,
      $defs: { "": { type: "object" }, probe: { $ref: "#/$defs//" } },
    }],
    ["direct ref cycle", { ...rootWithCode, $defs: { loop: { $ref: "#/$defs/loop" } } }],
    ["composition ref cycle", {
      ...rootWithCode,
      $defs: {
        first: { allOf: [{ $ref: "#/$defs/second" }] },
        second: { oneOf: [{ $ref: "#/$defs/first" }] },
      },
    }],
    ["lookaround pattern", null, "(?=a)"],
    ["nested repetition pattern", null, "(a+)+$"],
    ["backreference pattern", null, "(a)\\1"],
    ["repeated dot wildcard pattern", null, ".*.*"],
    ["overlength pattern", null, "a".repeat(257)],
    ["malformed pattern", null, "[z-a"],
    ...nulPatternCases.flatMap(([label, pattern]) => [
      [`${label} pattern`, { ...rootWithCode, properties: { code: { type: "string", pattern } } }],
      [`${label} patternProperties`, {
        ...rootWithCode,
        patternProperties: { [pattern]: { type: "string" } },
      }],
    ]),
  ];
  for (const [name, inputSchema, pattern] of invalidActionSchemas) {
    const invalidActionPreview = await request(`/api/automations/${approvalAutomationId}/domain`, {
      method: "POST",
      body: JSON.stringify({
        expectedRevision: invalidUiWorkspace.automation.revision,
        expectedMemoryVersion: invalidUiWorkspace.automation.memoryVersion,
        expectedSchemaVersion: invalidUiWorkspace.automation.memorySchemaVersion,
        kind: "user_defined",
        packId: "generic",
        name: `Invalid ${name}`,
        memorySchemaMode: "schemaless",
        memoryUiSchema: memoryUiWithActionSchema(inputSchema ?? rootWithCode, pattern),
        dataRequirements: [],
        validationRules: [],
        migrationOperations: [],
        changeReason: "Must fail before proposal persistence",
      }),
    });
    assert.equal(invalidActionPreview.response.status, 400, `${name}: ${JSON.stringify(invalidActionPreview.body)}`);
  }
  const invalidUiPreview = await request(`/api/automations/${approvalAutomationId}/domain`, {
    method: "POST",
    body: JSON.stringify({
      expectedRevision: invalidUiWorkspace.automation.revision,
      expectedMemoryVersion: invalidUiWorkspace.automation.memoryVersion,
      expectedSchemaVersion: invalidUiWorkspace.automation.memorySchemaVersion,
      kind: "user_defined",
      packId: "generic",
      name: "Invalid UI contract",
      memorySchemaMode: "schemaless",
      memoryUiSchema: {
        contractVersion: "1.0",
        title: "Invalid",
        recordViews: [{
          id: "records", title: "Records",
          columns: [{ id: "label", label: "Label", path: "/label" }],
          editFields: [{ id: "forged", label: "Forged", path: "/managementState", control: "text" }],
        }],
        actions: [],
        execute: "forged",
      },
      dataRequirements: [],
      validationRules: [],
      migrationOperations: [],
      changeReason: "Must fail before persistence",
    }),
  });
  assert.equal(invalidUiPreview.response.status, 400, JSON.stringify(invalidUiPreview.body));
  const proposalsAfterInvalidUi = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", `SELECT COUNT(*) AS count FROM memory_mutation_proposals WHERE automation_id='${safeApprovalAutomationId}'`, "--json",
  ]))[0].results[0].count;
  assert.equal(proposalsAfterInvalidUi, proposalsBeforeR4Invalid);

  const metrics = await request("/api/operations/metrics");
  assert.equal(metrics.response.status, 200);
  assert.ok(metrics.body.totalRuns >= 1);
  assert.ok(metrics.body.estimatedCostMicros >= 0);

  const exportJob = await request(`/api/automations/${automationId}/export`, {
    method: "POST",
    headers: { "idempotency-key": "integration-export-1" },
  });
  assert.equal(exportJob.response.status, 202);
  assert.equal(exportJob.body.status, "pending");
  const processedDataJobs = await request("/internal/data-lifecycle/process", { method: "POST" });
  assert.equal(processedDataJobs.response.status, 200);
  assert.ok(processedDataJobs.body.succeeded >= 1);
  const completedExportJob = await request(`/api/exports/${exportJob.body.id}`);
  assert.equal(completedExportJob.body.status, "succeeded");
  assert.match(completedExportJob.body.contentHash, /^[a-f0-9]{64}$/);
  const downloadedExport = await request(`/api/exports/${exportJob.body.id}/download`);
  assert.equal(downloadedExport.body.schemaVersion, 5);

  assert.equal(downloadedExport.body.automation.id, automationId);
  assert.equal(downloadedExport.body.memoryRecords.length, 1);
  assert.equal(downloadedExport.body.domainDefinitionVersions.length, 3);
  assert.equal(downloadedExport.body.memorySchemaVersions.length, 3);
  assert.ok(downloadedExport.body.evidenceSnapshots.length >= 5);
  assert.ok(downloadedExport.body.executionCheckpoints.length >= 5);
  assert.ok(downloadedExport.body.automationTriggers.length >= 3);
  assert.ok(downloadedExport.body.scheduleTriggerDefinitionVersions.length >= 9);
  assert.ok(downloadedExport.body.replayScenarios.length >= 1);
  assert.ok(downloadedExport.body.deliveryAttempts.length >= 1);
  assert.ok(downloadedExport.body.evaluationRuns.length >= 1);
  assert.ok(downloadedExport.body.resultArtifacts[0].rawOutput);
  assert.ok(downloadedExport.body.userUpdateMemoryRecordEvents.length >= 1);

  const domainPackCatalog = await request("/api/domain-packs");
  assert.equal(domainPackCatalog.response.status, 200);
  const portfolioPackDescriptor = domainPackCatalog.body.domainPacks.find((pack) => (
    pack.id === "portfolio-tracker"
  ));
  assert.ok(portfolioPackDescriptor);
  const exactPortfolioPackRef = expectedPortfolioV27PackRef;
  assert.deepEqual(portfolioPackDescriptor.manifest, {
    ...expectedPortfolioV27PackRef,
    capabilities: ["validator", "reducer", "projector", "input_adapter", "feedback_adapter", "evaluator"],
  });
  assert.deepEqual(portfolioPackDescriptor.publicationEvaluatorRef, expectedPortfolioV27EvaluatorRef);
  assert.deepEqual(portfolioPackDescriptor.evidenceProviderRefs, [expectedPortfolioV27ProviderRef]);
  assert.equal(portfolioPackDescriptor.calendarProviderRefs, undefined);
  assert.deepEqual(
    portfolioPackDescriptor.scheduleTemplates.map((template) => ({
      id: template.id,
      version: template.version,
      scheduleTriggers: template.scheduleTriggers.map((trigger) => ([
        trigger.label,
        trigger.time,
        trigger.timezone,
        trigger.contextVariables,
      ])),
    })),
    expectedPortfolioScheduleTemplates,
  );
  const calendarProviderCatalog = await request("/api/calendar-providers");
  assert.equal(calendarProviderCatalog.response.status, 200);
  for (const expectedCalendar of expectedPortfolioCalendars) {
    const listedCalendar = calendarProviderCatalog.body.calendarProviders.find((provider) => (
      provider.id === expectedCalendar.id && provider.version === expectedCalendar.version
    ));
    assert.ok(listedCalendar);
    assert.deepEqual({
      id: listedCalendar.id,
      version: listedCalendar.version,
      implementationDigest: listedCalendar.implementationDigest,
      sourcePackRef: listedCalendar.sourcePackRef,
    }, expectedCalendar);
  }

  // Pack templates are authoring metadata. Copy their exact declarative values,
  // then bind each copied schedule to the independently reviewed market calendar.
  const portfolioTemplateScheduleTriggers = portfolioPackDescriptor.scheduleTemplates.flatMap((template) => (
    template.scheduleTriggers.map((trigger) => ({
      ...structuredClone(trigger),
      calendarRef: expectedPortfolioCalendarRefs[trigger.contextVariables.market],
    }))
  ));
  assert.equal(portfolioTemplateScheduleTriggers.length, 7);
  const portfolioScheduleTriggers = portfolioTemplateScheduleTriggers.slice(0, 3);
  assert.equal(portfolioScheduleTriggers.length, 3);
  assert.ok(portfolioScheduleTriggers.every((trigger) => typeof trigger.calendarRef === "string"));

  const portfolioDraft = {
    ...draft,
    name: `Portfolio Pack ${Date.now()}`,
    description: "사전 정의 pack 세로 흐름 검증",
    initialPromptInstruction: "보유 상태와 거래 사실을 바탕으로 다음 행동을 정리하세요.",
    domain: {
      kind: "predefined",
      packId: "portfolio-tracker",
      name: "포트폴리오 추적",
      memorySchemaMode: "json_schema",
      dataRequirements: ["portfolio_state", "market_context"],
    },
    scheduleTriggers: portfolioScheduleTriggers,
    initialMemoryRecords: [{
      namespace: "portfolio",
      recordType: "position",
      key: "example-krw-primary",
      label: "EXAMPLE 현재 보유",
      value: { symbol: "EXAMPLE", market: "KR", quantity: 5, averageCost: 100, currency: "KRW", accountLabel: "기본" },
      managementState: "important",
      priority: 90,
      tags: ["verified"],
    }],
  };
  // Nine unique holdings plus the fixed 16-symbol 2.7 market context exceed
  // the reviewed 24-symbol acquisition bound. This broad API test therefore
  // proves deterministic fail-closed behavior without live quote dependency;
  // the mocked provider integration proves the exact success path.
  portfolioDraft.initialMemoryRecords.push(...Array.from({ length: 8 }, (_, index) => ({
    namespace: "portfolio",
    recordType: "position",
    key: `fixture-${index + 1}-usd-primary`,
    label: `FIXTURE${index + 1} position`,
    value: {
      symbol: `FIXTURE${index + 1}`,
      market: "US",
      quantity: 1,
      averageCost: 100,
      currency: "USD",
      accountLabel: "Primary",
    },
    managementState: "important",
    priority: 80 - index,
    tags: ["verified"],
  })));
  const portfolioPreview = await request("/api/automations/preview", {
    method: "POST",
    body: JSON.stringify(portfolioDraft),
  });
  assert.equal(portfolioPreview.response.status, 200, JSON.stringify(portfolioPreview.body));
  assert.deepEqual(portfolioPreview.body.domainDefinition.packRef, exactPortfolioPackRef);
  const authoritativePortfolioRequirements = portfolioPreview.body.domainDefinition.evidenceRequirements;
  assert.ok(authoritativePortfolioRequirements.length > 0);
  assert.ok(authoritativePortfolioRequirements.every((requirement) => (
    typeof requirement.adapterVersion === "string" && requirement.adapterVersion.length > 0
  )));
  const repeatedOmissionPreview = await request("/api/automations/preview", {
    method: "POST",
    body: JSON.stringify(portfolioDraft),
  });
  assert.equal(repeatedOmissionPreview.response.status, 200, JSON.stringify(repeatedOmissionPreview.body));
  assert.equal(
    repeatedOmissionPreview.body.compilerPreview.normalizedCreateInputFingerprint,
    portfolioPreview.body.compilerPreview.normalizedCreateInputFingerprint,
  );
  const explicitAuthoritativePreview = await request("/api/automations/preview", {
    method: "POST",
    body: JSON.stringify({
      ...portfolioDraft,
      domain: {
        ...portfolioDraft.domain,
        evidenceRequirements: authoritativePortfolioRequirements,
      },
    }),
  });
  assert.equal(explicitAuthoritativePreview.response.status, 200, JSON.stringify(explicitAuthoritativePreview.body));
  assert.deepEqual(
    explicitAuthoritativePreview.body.domainDefinition.evidenceRequirements,
    authoritativePortfolioRequirements,
  );
  assert.notEqual(
    explicitAuthoritativePreview.body.compilerPreview.normalizedCreateInputFingerprint,
    portfolioPreview.body.compilerPreview.normalizedCreateInputFingerprint,
  );

  const portfolioCreateWriteState = () => JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT (SELECT COUNT(*) FROM automations) AS automation_count,
            (SELECT COUNT(*) FROM domain_definition_versions) AS domain_count,
            (SELECT COUNT(*) FROM operation_events) AS operation_count`,
    "--json",
  ]))[0].results[0];
  const beforeRejectedPortfolioCreates = portfolioCreateWriteState();
  const explicitEmptyAfterPreview = await submitAutomationCreate({
    ...portfolioDraft,
    domain: { ...portfolioDraft.domain, evidenceRequirements: [] },
    compilerPreview: portfolioPreview.body.compilerPreview,
  });
  assert.equal(explicitEmptyAfterPreview.response.status, 400);
  assert.equal(explicitEmptyAfterPreview.body.error.code, "PREDEFINED_EVIDENCE_REQUIREMENT_MISMATCH");
  const freshnessDrift = structuredClone(authoritativePortfolioRequirements);
  freshnessDrift[0].maxAgeMinutes = (freshnessDrift[0].maxAgeMinutes ?? 30) + 1;
  const requirementDriftAfterPreview = await submitAutomationCreate({
    ...portfolioDraft,
    domain: { ...portfolioDraft.domain, evidenceRequirements: freshnessDrift },
    compilerPreview: portfolioPreview.body.compilerPreview,
  });
  assert.equal(requirementDriftAfterPreview.response.status, 400);
  assert.equal(requirementDriftAfterPreview.body.error.code, "PREDEFINED_EVIDENCE_REQUIREMENT_MISMATCH");
  const explicitAuthoritativeAfterOmittedPreview = await submitAutomationCreate({
    ...portfolioDraft,
    domain: {
      ...portfolioDraft.domain,
      evidenceRequirements: authoritativePortfolioRequirements,
    },
    compilerPreview: portfolioPreview.body.compilerPreview,
  });
  assert.equal(explicitAuthoritativeAfterOmittedPreview.response.status, 409);
  assert.equal(explicitAuthoritativeAfterOmittedPreview.body.error.code, "COMPILER_PREVIEW_STALE");
  assert.deepEqual(portfolioCreateWriteState(), beforeRejectedPortfolioCreates);

  const portfolioCreated = await createAutomationFromExactPreview(portfolioDraft, portfolioPreview);
  assert.equal(portfolioCreated.response.status, 201, JSON.stringify(portfolioCreated.body));
  let portfolioWorkspace = portfolioCreated.body;
  const portfolioId = portfolioWorkspace.automation.id;
  assert.equal(portfolioWorkspace.domainDefinition.kind, "predefined");
  assert.equal(portfolioWorkspace.domainDefinition.packId, "portfolio-tracker");
  assert.deepEqual(portfolioWorkspace.domainDefinition.packRef, exactPortfolioPackRef);
  assert.deepEqual(
    portfolioWorkspace.domainDefinition.evidenceRequirements,
    authoritativePortfolioRequirements,
  );
  assert.equal(portfolioWorkspace.domainDefinition.packRef.version, "2.7.0");
  assert.match(portfolioWorkspace.domainDefinition.packRef.implementationDigest, /^sha256:[a-f0-9]{64}$/);
  assert.equal(portfolioWorkspace.domainDefinition.memoryUiSchema.contractVersion, "1.0");
  assert.equal(portfolioWorkspace.memoryRecords[0].recordType, "position");
  const portfolioMemoryV1 = portfolioWorkspace.memorySnapshots.find((snapshot) => snapshot.version === 1);
  assert.ok(portfolioMemoryV1);
  const portfolioTriggerCatalog = await request(`/api/automations/${portfolioId}/triggers`);
  assert.equal(portfolioTriggerCatalog.response.status, 200, JSON.stringify(portfolioTriggerCatalog.body));
  const portfolioScheduleDefinitions = portfolioTriggerCatalog.body.items.filter((trigger) => (
    trigger.triggerType === "schedule"
  ));
  assert.equal(portfolioScheduleDefinitions.length, portfolioScheduleTriggers.length);
  const expectedPortfolioScheduleByContext = new Map(portfolioScheduleTriggers.map((trigger) => ([
    `${trigger.contextVariables.market}:${trigger.contextVariables.session}`,
    trigger,
  ])));
  const expectedPortfolioContextKeys = [...expectedPortfolioScheduleByContext.keys()].sort();
  assert.deepEqual(
    portfolioScheduleDefinitions.map((trigger) => (
      `${trigger.config.contextVariables.market}:${trigger.config.contextVariables.session}`
    )).sort(),
    expectedPortfolioContextKeys,
  );
  for (const trigger of portfolioScheduleDefinitions) {
    const contextKey = `${trigger.config.contextVariables.market}:${trigger.config.contextVariables.session}`;
    const expectedSchedule = expectedPortfolioScheduleByContext.get(contextKey);
    assert.ok(expectedSchedule);
    assert.equal(trigger.name, expectedSchedule.label);
    assert.equal(trigger.activeVersionId, trigger.activeVersion.id);
    assert.equal(trigger.activeVersion.triggerId, trigger.id);
    assert.equal(trigger.activeVersion.version, 1);
    assert.equal(trigger.activeVersion.previousVersionId, undefined);
    assert.deepEqual({
      label: trigger.name,
      scheduleKind: trigger.config.scheduleKind,
      weekdays: trigger.config.weekdays,
      time: trigger.config.time,
      timezone: trigger.config.timezone,
      holidayPolicy: trigger.config.holidayPolicy,
      holidays: trigger.config.holidays,
      missedRunPolicy: trigger.missedRunPolicy,
      contextVariables: trigger.config.contextVariables,
      calendarRef: trigger.config.calendarRef,
    }, expectedSchedule);
    assert.equal(trigger.activeVersion.calendarRef, expectedSchedule.calendarRef);
  }
  const portfolioScheduleRows = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT trigger.id AS trigger_definition_id,
            trigger.active_version_id,
            version.id AS trigger_version_id,
            version.trigger_id,
            version.version,
            version.previous_version_id,
            version.label,
            version.schedule_kind,
            version.weekdays_json,
            version.time,
            version.timezone,
            version.holiday_policy,
            version.holidays_json,
            version.missed_run_policy,
            version.context_variables_json,
            version.calendar_ref
     FROM automation_triggers AS trigger
     JOIN schedule_trigger_definition_versions AS version
       ON version.id=trigger.active_version_id
     WHERE trigger.automation_id='${portfolioId.replaceAll("'", "''")}'
       AND trigger.trigger_type='schedule'
     ORDER BY trigger.id`,
    "--json",
  ]))[0].results;
  assert.equal(portfolioScheduleRows.length, portfolioScheduleTriggers.length);
  const portfolioScheduleRowsByContext = new Map();
  for (const row of portfolioScheduleRows) {
    const contextVariables = JSON.parse(row.context_variables_json);
    const contextKey = `${contextVariables.market}:${contextVariables.session}`;
    const expectedSchedule = expectedPortfolioScheduleByContext.get(contextKey);
    assert.ok(expectedSchedule);
    assert.equal(row.active_version_id, row.trigger_version_id);
    assert.equal(row.trigger_id, row.trigger_definition_id);
    assert.equal(row.version, 1);
    assert.equal(row.previous_version_id, null);
    assert.deepEqual({
      label: row.label,
      scheduleKind: row.schedule_kind,
      weekdays: JSON.parse(row.weekdays_json),
      time: row.time,
      timezone: row.timezone,
      holidayPolicy: row.holiday_policy,
      holidays: JSON.parse(row.holidays_json),
      missedRunPolicy: row.missed_run_policy,
      contextVariables,
      calendarRef: row.calendar_ref,
    }, expectedSchedule);
    portfolioScheduleRowsByContext.set(contextKey, row);
  }
  assert.deepEqual([...portfolioScheduleRowsByContext.keys()].sort(), expectedPortfolioContextKeys);
  const explicitUiPortfolioDraft = {
    ...portfolioDraft,
    name: `${portfolioDraft.name} explicit UI`,
    activate: false,
    domain: {
      ...portfolioDraft.domain,
      evidenceRequirements: authoritativePortfolioRequirements,
    },
  };
  const explicitUiPortfolioPreview = await request("/api/automations/preview", {
    method: "POST",
    body: JSON.stringify(explicitUiPortfolioDraft),
  });
  const explicitUiPortfolioCreated = await createAutomationFromExactPreview(
    explicitUiPortfolioDraft,
    explicitUiPortfolioPreview,
  );
  assert.equal(explicitUiPortfolioCreated.response.status, 201, JSON.stringify(explicitUiPortfolioCreated.body));
  const safePortfolioAuthorityId = explicitUiPortfolioCreated.body.automation.id.replaceAll("'", "''");
  assert.deepEqual(
    explicitUiPortfolioCreated.body.domainDefinition.evidenceRequirements,
    authoritativePortfolioRequirements,
  );
  const portfolioSourceRun = await request(`/api/automations/${portfolioId}/runs`, {
    method: "POST",
    body: JSON.stringify({ variables: { market_context: "neutral" } }),
  });
  assert.equal(portfolioSourceRun.response.status, 201, JSON.stringify(portfolioSourceRun.body));
  assert.equal(portfolioSourceRun.body.automationId, portfolioId);
  assert.equal(portfolioSourceRun.body.trigger, "manual");
  assert.equal(portfolioSourceRun.body.input.source, "manual");
  assert.equal(portfolioSourceRun.body.input.variables.market_context, "neutral");
  assert.equal(typeof portfolioSourceRun.body.id, "string");
  assert.equal(typeof portfolioSourceRun.body.runIntentId, "string");
  assert.equal(typeof portfolioSourceRun.body.checkpointId, "string");
  assert.equal(typeof portfolioSourceRun.body.evidenceSnapshotId, "string");
  assert.equal(portfolioSourceRun.body.status, "review_required");
  assert.equal(portfolioSourceRun.body.memoryVersion, 1);
  assert.equal(portfolioSourceRun.body.memorySnapshotId, portfolioMemoryV1.id);
  assert.deepEqual(portfolioSourceRun.body.packRef, exactPortfolioPackRef);
  assert.ok(portfolioSourceRun.body.artifact);
  assert.equal(portfolioSourceRun.body.artifact.runId, portfolioSourceRun.body.id);
  assert.equal(portfolioSourceRun.body.artifactId, portfolioSourceRun.body.artifact.id);
  // The bounded-provider simulator path intentionally proves fail-closed
  // data_insufficient behavior. Exact successful provider provenance remains in
  // the dedicated mocked-provider integration test.
  assert.equal(portfolioSourceRun.body.evidenceQualityDecision.outcome, "data_insufficient");
  assert.equal(portfolioSourceRun.body.provider, undefined);
  assert.equal(portfolioSourceRun.body.model, undefined);
  assert.equal(portfolioSourceRun.body.usage, undefined);
  assert.equal(portfolioSourceRun.body.artifact.validationSummary, undefined);
  assert.equal(
    portfolioSourceRun.body.artifact.structuredResult.domainData.artifactKind,
    "evidence_quality_data_insufficient",
  );
  assert.equal(portfolioSourceRun.body.artifact.structuredResult.domainData.outcome, "data_insufficient");
  assert.ok(portfolioSourceRun.body.artifact.structuredResult.domainData.violations.length > 0);
  assert.deepEqual(
    portfolioSourceRun.body.publicationPipelineRef.packRef,
    exactPortfolioPackRef,
  );
  assert.deepEqual(
    portfolioSourceRun.body.publicationPipelineRef.packEvaluatorRef,
    expectedPortfolioV27EvaluatorRef,
  );
  assert.match(portfolioSourceRun.body.compiledPrompt, /\\"quantity\\":5/);
  const portfolioSourceEvidence = await request(`/api/runs/${portfolioSourceRun.body.id}/evidence`);
  assert.equal(portfolioSourceEvidence.response.status, 200, JSON.stringify(portfolioSourceEvidence.body));
  assert.equal(portfolioSourceEvidence.body.contractVersion, "schedio-run-evidence-v1");
  assert.equal(portfolioSourceEvidence.body.runId, portfolioSourceRun.body.id);
  assert.equal(portfolioSourceEvidence.body.automationId, portfolioId);
  assert.equal(portfolioSourceEvidence.body.lineage.evidenceSnapshot.id, portfolioSourceRun.body.evidenceSnapshotId);
  assert.equal(portfolioSourceEvidence.body.lineage.checkpointId, portfolioSourceRun.body.checkpointId);
  assert.equal(portfolioSourceEvidence.body.lineage.runIntentId, portfolioSourceRun.body.runIntentId);
  assert.equal(portfolioSourceEvidence.body.verification, "verified");
  assert.deepEqual(portfolioSourceEvidence.body.lineage.packRef, exactPortfolioPackRef);
  assert.equal(portfolioSourceEvidence.body.qualityDecision.outcome, "data_insufficient");
  const portfolioSourceArtifact = await request(`/api/runs/${portfolioSourceRun.body.id}/artifact`);
  assert.equal(portfolioSourceArtifact.response.status, 200, JSON.stringify(portfolioSourceArtifact.body));
  assert.equal(portfolioSourceArtifact.body.artifactId, portfolioSourceRun.body.artifact.id);
  assert.equal(portfolioSourceArtifact.body.runId, portfolioSourceRun.body.id);
  assert.equal(portfolioSourceArtifact.body.automationId, portfolioId);
  assert.equal(portfolioSourceArtifact.body.provenance.verification, "verified");
  assert.deepEqual(portfolioSourceArtifact.body.provenance.domain.packRef, exactPortfolioPackRef);
  assert.deepEqual(
    portfolioSourceArtifact.body.provenance.publication.pipelineRef.packRef,
    exactPortfolioPackRef,
  );
  assert.deepEqual(
    portfolioSourceArtifact.body.provenance.publication.pipelineRef.packEvaluatorRef,
    expectedPortfolioV27EvaluatorRef,
  );
  assert.equal(portfolioSourceArtifact.body.provenance.publication.decision, null);
  const foreignPortfolioEvidence = await request(
    `/api/runs/${portfolioSourceRun.body.id}/evidence`,
    {},
    { "oai-authenticated-user-email": otherEmail },
  );
  assert.equal(foreignPortfolioEvidence.response.status, 404);
  const foreignPortfolioArtifact = await request(
    `/api/runs/${portfolioSourceRun.body.id}/artifact`,
    {},
    { "oai-authenticated-user-email": otherEmail },
  );
  assert.equal(foreignPortfolioArtifact.response.status, 404);
  const exactMarketRequirement = authoritativePortfolioRequirements.find((requirement) => (
    requirement.id === "portfolio-market-snapshot"
  ));
  assert.ok(exactMarketRequirement);
  const exactMarketAdapter = evidenceAdapters.find((adapter) => (
    adapter.id === exactMarketRequirement.adapterId
      && adapter.version === exactMarketRequirement.adapterVersion
  ));
  assert.ok(exactMarketAdapter);
  const exactMarketAdapterRef = expectedPortfolioV27AdapterRef;
  assert.deepEqual({
    adapterId: exactMarketAdapter.id,
    version: exactMarketAdapter.version,
    implementationDigest: exactMarketAdapter.implementationDigest,
  }, exactMarketAdapterRef);
  const marketRequirementView = portfolioSourceEvidence.body.requirements.find((requirement) => (
    requirement.id === exactMarketRequirement.id
  ));
  assert.ok(marketRequirementView);
  assert.deepEqual(marketRequirementView.expectedAdapterRef, exactMarketAdapterRef);
  assert.equal(marketRequirementView.outcome, "data_insufficient");
  assert.ok(marketRequirementView.states.includes("failed"));
  const marketEvidenceItems = portfolioSourceEvidence.body.evidenceItems.filter((item) => (
    item.requirementId === exactMarketRequirement.id
  ));
  assert.equal(marketEvidenceItems.length, 24);
  assert.ok(marketEvidenceItems.some((item) => item.title.startsWith("EXAMPLE ")));
  assert.ok(marketEvidenceItems.some((item) => item.title.startsWith("SPY ")));
  for (const item of marketEvidenceItems) {
    assert.deepEqual({
      sourceType: item.sourceType,
      source: item.source,
      publisher: item.publisher,
      publishedAt: item.publishedAt,
      freshness: item.freshness,
      fetchStatus: item.fetchStatus,
      trustTier: item.trustTier,
      requirementId: item.requirementId,
      errorCode: item.errorCode,
    }, {
      sourceType: "portfolio_market_snapshot",
      source: item.source,
      publisher: "trusted/yahoo-finance",
      publishedAt: null,
      freshness: "unknown",
      fetchStatus: "failed",
      trustTier: "primary",
      requirementId: exactMarketRequirement.id,
      errorCode: "PROVIDER_SYMBOL_LIMIT_EXCEEDED",
    });
    assert.match(item.source, /^https:\/\/finance\.yahoo\.com\/quote\//);
    assert.equal(item.capturedAt, portfolioSourceEvidence.body.lineage.evidenceSnapshot.capturedAt);
    assert.ok(Number.isFinite(Date.parse(item.capturedAt)));
  }
  assert.deepEqual(marketRequirementView.evidenceItemIds, marketEvidenceItems.map((item) => item.evidenceId));
  const safePortfolioSourceRunId = portfolioSourceRun.body.id.replaceAll("'", "''");
  const portfolioSourcePins = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT intent.execution_input_json, intent.evidence_adapter_refs_json,
            checkpoint.evidence_adapter_refs_json AS checkpoint_adapter_refs
     FROM execution_runs AS run
     JOIN run_intents AS intent ON intent.id=run.run_intent_id
     JOIN execution_checkpoints AS checkpoint ON checkpoint.run_intent_id=intent.id
     WHERE run.id='${safePortfolioSourceRunId}'`,
    "--json",
  ]))[0].results[0];
  const portfolioSourceExecutionInput = JSON.parse(portfolioSourcePins.execution_input_json);
  assert.deepEqual(
    portfolioSourceExecutionInput.evidenceProviderRefs,
    [expectedPortfolioV27ProviderRef],
  );
  const portfolioSourceAdapterRefs = JSON.parse(portfolioSourcePins.evidence_adapter_refs_json);
  assert.deepEqual(
    portfolioSourceAdapterRefs.find((ref) => (
      ref.adapterId === exactMarketAdapterRef.adapterId && ref.version === exactMarketAdapterRef.version
    )),
    exactMarketAdapterRef,
  );
  assert.deepEqual(JSON.parse(portfolioSourcePins.checkpoint_adapter_refs), portfolioSourceAdapterRefs);
  const safePortfolioId = portfolioId.replaceAll("'", "''");
  const portfolioDueV1 = "2026-07-27T00:00:00.000Z";
  const portfolioDueV2 = "2026-07-28T00:00:00.000Z";
  // The forced due instant only makes the integration fixture deterministic.
  // Calendar closure/early-close adjustment semantics are owned by the focused
  // calendar-authority and schedule tests; this flow proves exact calendar pins
  // survive authoring and are accepted by dispatch.
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE automation_triggers SET next_run_at='${portfolioDueV1}'
     WHERE automation_id='${safePortfolioId}' AND trigger_type='schedule';
     UPDATE automations SET next_run_at='${portfolioDueV1}' WHERE id='${safePortfolioId}'`,
  ]);
  const portfolioDispatchV1 = await request("/internal/scheduler/dispatch", { method: "POST" });
  assert.equal(portfolioDispatchV1.response.status, 200, JSON.stringify(portfolioDispatchV1.body));
  const portfolioDispatchResultsV1 = portfolioDispatchV1.body.results.filter((result) => (
    result.automationId === portfolioId
  ));
  assert.equal(portfolioDispatchResultsV1.length, portfolioScheduleTriggers.length, JSON.stringify(portfolioDispatchV1.body));
  assert.ok(portfolioDispatchResultsV1.every((result) => (
    result.scheduledFor === portfolioDueV1
      && typeof result.runId === "string"
      && result.duplicate === false
      && result.errorCode === undefined
  )), JSON.stringify(portfolioDispatchResultsV1));
  const portfolioRunPageV1 = await request(`/api/automations/${portfolioId}/runs`);
  const portfolioRunsV1 = portfolioRunPageV1.body.runs.filter((run) => run.trigger === "scheduled" && run.scheduledFor === portfolioDueV1);
  assert.equal(portfolioRunsV1.length, portfolioScheduleTriggers.length);
  const portfolioRunDefinitionIdsV1 = [...new Set(portfolioRunsV1.map((run) => run.triggerDefinitionId))].sort();
  const portfolioRunVersionIdsV1 = [...new Set(portfolioRunsV1.map((run) => run.triggerVersionId))].sort();
  assert.deepEqual(
    portfolioRunDefinitionIdsV1,
    portfolioScheduleRows.map((row) => row.trigger_definition_id).sort(),
  );
  assert.deepEqual(
    portfolioRunVersionIdsV1,
    portfolioScheduleRows.map((row) => row.trigger_version_id).sort(),
  );
  assert.deepEqual(
    portfolioRunsV1.map((run) => `${run.contextVariables.market}:${run.contextVariables.session}`).sort(),
    expectedPortfolioContextKeys,
  );
  for (const run of portfolioRunsV1) {
    const contextKey = `${run.contextVariables.market}:${run.contextVariables.session}`;
    const expectedRow = portfolioScheduleRowsByContext.get(contextKey);
    assert.equal(run.triggerDefinitionId, expectedRow.trigger_definition_id);
    assert.equal(run.triggerVersionId, expectedRow.trigger_version_id);
    assert.equal(run.input.source, "scheduled");
    assert.deepEqual(run.input.variables, {
      ...run.contextVariables,
      automationPurpose: portfolioDraft.description,
      outputTemplate: portfolioDraft.outputTemplate,
      timezone: expectedRow.timezone,
      scheduledFor: portfolioDueV1,
    });
  }
  const portfolioRun = portfolioRunsV1[0];
  assert.equal(portfolioRun.status, "queued");
  assert.equal(portfolioRun.memoryVersion, 1);
  assert.deepEqual(portfolioRun.packRef, exactPortfolioPackRef);
  assert.match(portfolioRun.compiledPrompt, /\\"quantity\\":5/);
  const oldPortfolioPins = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT intent.id, intent.memory_snapshot_id, intent.domain_definition_version_id,
            intent.pack_ref_json, intent.compiled_prompt,
            intent.evidence_items_json, intent.evidence_coverage_json,
            run.id AS run_id, run.evidence_snapshot_id, run.parent_run_id,
            checkpoint.id AS checkpoint_id,
            checkpoint.evidence_snapshot_id AS checkpoint_evidence_snapshot_id,
            checkpoint.pack_ref_json AS checkpoint_pack_ref,
            evidence.items_json AS snapshot_items_json,
            evidence.coverage_json AS snapshot_coverage_json
     FROM run_intents AS intent
     JOIN execution_runs AS run ON run.run_intent_id=intent.id
     JOIN execution_checkpoints AS checkpoint ON checkpoint.run_intent_id=intent.id
     JOIN evidence_snapshots AS evidence ON evidence.run_id=run.id
     WHERE run.id='${portfolioRun.id.replaceAll("'", "''")}'`,
    "--json",
  ]))[0].results[0];
  assert.ok(oldPortfolioPins);
  assert.equal(oldPortfolioPins.memory_snapshot_id, portfolioMemoryV1.id);
  assert.deepEqual(JSON.parse(oldPortfolioPins.pack_ref_json), exactPortfolioPackRef);
  assert.deepEqual(JSON.parse(oldPortfolioPins.checkpoint_pack_ref), exactPortfolioPackRef);
  const portfolioFeedbackInput = {
    mode: "structured",
    input: {
      symbol: "EXAMPLE",
      market: "KR",
      side: "buy",
      quantity: 2,
      price: 130,
      fees: 1,
      currency: "KRW",
      accountLabel: "기본",
      executedAt: "2026-07-27T10:30:00+09:00",
    },
  };
  const canceledPortfolioFeedback = await request(`/api/runs/${portfolioSourceRun.body.id}/feedback/preview`, {
    method: "POST",
    body: JSON.stringify(portfolioFeedbackInput),
  });
  assert.equal(canceledPortfolioFeedback.response.status, 201);
  assert.equal(canceledPortfolioFeedback.body.automationId, portfolioId);
  assert.equal(canceledPortfolioFeedback.body.runId, portfolioSourceRun.body.id);
  assert.equal(canceledPortfolioFeedback.body.source, "user");
  assert.equal(canceledPortfolioFeedback.body.operations.length, 2);
  assert.equal(canceledPortfolioFeedback.body.operations[0].recordType, "transaction");
  assert.deepEqual(canceledPortfolioFeedback.body.preview.humanChanges.filter((change) => change.path === "/value/quantity").map((change) => [change.before, change.after]), [[5, 7]]);
  assert.deepEqual(canceledPortfolioFeedback.body.preview.humanChanges.filter((change) => change.path === "/value/averageCost").map((change) => [change.before, change.after]), [[100, 108.714286]]);
  assert.equal(canceledPortfolioFeedback.body.preview.targetMemoryVersion, 2);
  assert.match(canceledPortfolioFeedback.body.preview.applicationBoundary, /RunIntent.*v1.*v2/);
  assert.match(canceledPortfolioFeedback.body.preview.promptImpact, /quantity.*7/);
  assert.equal((await request(`/api/automations/${portfolioId}`)).body.memoryRecords.find((record) => record.recordType === "position").value.quantity, 5);
  const canceledPortfolio = await request(
    `/api/automations/${portfolioId}/memory-mutations/${canceledPortfolioFeedback.body.id}/reject`,
    { method: "POST" },
  );
  assert.equal(canceledPortfolio.response.status, 200);
  assert.equal(canceledPortfolio.body.automationId, portfolioId);
  assert.equal(canceledPortfolio.body.runId, portfolioSourceRun.body.id);
  assert.equal(canceledPortfolio.body.source, "user");
  assert.equal(canceledPortfolio.body.status, "rejected");
  assert.equal((await request(`/api/automations/${portfolioId}`)).body.automation.memoryVersion, 1);
  const portfolioFeedback = await request(`/api/runs/${portfolioSourceRun.body.id}/feedback/preview`, {
    method: "POST",
    body: JSON.stringify(portfolioFeedbackInput),
  });
  assert.equal(portfolioFeedback.response.status, 201);
  assert.equal(portfolioFeedback.body.automationId, portfolioId);
  assert.equal(portfolioFeedback.body.runId, portfolioSourceRun.body.id);
  assert.equal(portfolioFeedback.body.source, "user");
  const portfolioFeedbackApproved = await request(
    `/api/automations/${portfolioId}/memory-mutations/${portfolioFeedback.body.id}/approve`,
    { method: "POST" },
  );
  assert.equal(portfolioFeedbackApproved.response.status, 200);
  assert.equal(portfolioFeedbackApproved.body.automationId, portfolioId);
  assert.equal(portfolioFeedbackApproved.body.runId, portfolioSourceRun.body.id);
  assert.equal(portfolioFeedbackApproved.body.source, "user");
  assert.equal(portfolioFeedbackApproved.body.status, "approved");
  portfolioWorkspace = (await request(`/api/automations/${portfolioId}`)).body;
  assert.equal(portfolioWorkspace.automation.memoryVersion, 2);
  assert.equal(portfolioWorkspace.memoryRecords.filter((record) => record.recordType === "transaction").length, 1);
  assert.equal(portfolioWorkspace.memoryRecords.find((record) => record.recordType === "position").value.quantity, 7);
  assert.equal(portfolioWorkspace.memoryRecords.find((record) => record.recordType === "position").value.averageCost, 108.714286);
  assert.ok(portfolioWorkspace.memorySnapshots.some((snapshot) => snapshot.version === 2));
  const portfolioMemoryV2 = portfolioWorkspace.memorySnapshots.find((snapshot) => snapshot.version === 2);
  assert.ok(portfolioMemoryV2);
  const portfolioUpdate = portfolioWorkspace.userUpdates.find((update) => update.value?.proposalId === portfolioFeedback.body.id);
  assert.ok(portfolioUpdate);
  assert.equal(portfolioUpdate.automationId, portfolioId);
  assert.equal(portfolioUpdate.runId, portfolioSourceRun.body.id);
  assert.equal(portfolioUpdate.action, "feedback");
  assert.equal(portfolioUpdate.value.runId, portfolioSourceRun.body.id);
  assert.equal(portfolioUpdate.value.source, "user");
  assert.ok(portfolioUpdate.memoryRecordEventIds.length >= 2);
  const consumedPortfolioV1 = await request("/internal/executions/consume", {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
  });
  assert.equal(consumedPortfolioV1.response.status, 200, JSON.stringify(consumedPortfolioV1.body));
  const consumedPortfolioRunPageV1 = await request(`/api/automations/${portfolioId}/runs`);
  const consumedPortfolioRunsV1 = consumedPortfolioRunPageV1.body.runs.filter((run) => run.trigger === "scheduled" && run.scheduledFor === portfolioDueV1);
  assert.equal(consumedPortfolioRunsV1.length, portfolioScheduleTriggers.length);
  for (const run of consumedPortfolioRunsV1) {
    assert.equal(run.status, "review_required", JSON.stringify(run));
    assert.equal(run.memoryVersion, 1);
    assert.equal(run.memorySnapshotId, portfolioMemoryV1.id);
    assert.match(run.compiledPrompt, /\\"quantity\\":5/);
    assert.equal(run.evidenceQualityDecision?.outcome, "data_insufficient");
    assert.equal(run.provider, undefined);
    assert.equal(run.model, undefined);
    assert.deepEqual(run.packRef, exactPortfolioPackRef);
    assert.equal(typeof run.artifactId, "string");
    assert.equal(run.artifact, undefined);
    assert.equal(run.publicationPipelineRef, undefined);
  }
  const consumedPortfolioRunV1Detail = await request(`/api/runs/${consumedPortfolioRunsV1[0].id}`);
  assert.equal(consumedPortfolioRunV1Detail.response.status, 200);
  assert.equal(
    consumedPortfolioRunV1Detail.body.artifact?.structuredResult.domainData.artifactKind,
    "evidence_quality_data_insufficient",
  );
  assert.ok(consumedPortfolioRunV1Detail.body.artifact?.structuredResult.domainData.violations.length > 0);
  assert.deepEqual(consumedPortfolioRunV1Detail.body.packRef, exactPortfolioPackRef);
  assert.deepEqual(
    consumedPortfolioRunV1Detail.body.publicationPipelineRef?.packEvaluatorRef,
    expectedPortfolioV27EvaluatorRef,
  );
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE automation_triggers SET next_run_at='${portfolioDueV2}'
     WHERE automation_id='${safePortfolioId}' AND trigger_type='schedule';
     UPDATE automations SET next_run_at='${portfolioDueV2}' WHERE id='${safePortfolioId}'`,
  ]);
  const portfolioDispatchV2 = await request("/internal/scheduler/dispatch", { method: "POST" });
  assert.equal(portfolioDispatchV2.response.status, 200, JSON.stringify(portfolioDispatchV2.body));
  const portfolioDispatchResultsV2 = portfolioDispatchV2.body.results.filter((result) => (
    result.automationId === portfolioId
  ));
  assert.equal(portfolioDispatchResultsV2.length, portfolioScheduleTriggers.length, JSON.stringify(portfolioDispatchV2.body));
  assert.ok(portfolioDispatchResultsV2.every((result) => (
    result.scheduledFor === portfolioDueV2
      && typeof result.runId === "string"
      && result.duplicate === false
      && result.errorCode === undefined
  )), JSON.stringify(portfolioDispatchResultsV2));
  const consumedPortfolioV2 = await request("/internal/executions/consume", {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
  });
  assert.equal(consumedPortfolioV2.response.status, 200, JSON.stringify(consumedPortfolioV2.body));
  const portfolioRunPageV2 = await request(`/api/automations/${portfolioId}/runs`);
  const portfolioRunsV2 = portfolioRunPageV2.body.runs.filter((run) => run.trigger === "scheduled" && run.scheduledFor === portfolioDueV2);
  assert.equal(portfolioRunsV2.length, portfolioScheduleTriggers.length);
  const portfolioRunDefinitionIdsV2 = [...new Set(portfolioRunsV2.map((run) => run.triggerDefinitionId))].sort();
  const portfolioRunVersionIdsV2 = [...new Set(portfolioRunsV2.map((run) => run.triggerVersionId))].sort();
  assert.deepEqual(
    portfolioRunDefinitionIdsV2,
    portfolioScheduleRows.map((row) => row.trigger_definition_id).sort(),
  );
  assert.deepEqual(
    portfolioRunVersionIdsV2,
    portfolioScheduleRows.map((row) => row.trigger_version_id).sort(),
  );
  assert.deepEqual(portfolioRunDefinitionIdsV2, portfolioRunDefinitionIdsV1);
  assert.deepEqual(portfolioRunVersionIdsV2, portfolioRunVersionIdsV1);
  assert.deepEqual(
    portfolioRunsV2.map((run) => `${run.contextVariables.market}:${run.contextVariables.session}`).sort(),
    expectedPortfolioContextKeys,
  );
  for (const run of portfolioRunsV2) {
    const contextKey = `${run.contextVariables.market}:${run.contextVariables.session}`;
    const expectedRow = portfolioScheduleRowsByContext.get(contextKey);
    assert.equal(run.triggerDefinitionId, expectedRow.trigger_definition_id);
    assert.equal(run.triggerVersionId, expectedRow.trigger_version_id);
    assert.equal(run.input.source, "scheduled");
    assert.deepEqual(run.input.variables, {
      ...run.contextVariables,
      automationPurpose: portfolioDraft.description,
      outputTemplate: portfolioDraft.outputTemplate,
      timezone: expectedRow.timezone,
      scheduledFor: portfolioDueV2,
    });
  }
  for (const run of portfolioRunsV2) {
    assert.equal(run.status, "review_required", JSON.stringify(run));
    assert.equal(run.memoryVersion, 2);
    assert.equal(run.memorySnapshotId, portfolioMemoryV2.id);
    assert.match(run.compiledPrompt, /\\"quantity\\":7/);
    assert.equal(run.evidenceQualityDecision?.outcome, "data_insufficient");
    assert.equal(run.provider, undefined);
    assert.equal(run.model, undefined);
    assert.deepEqual(run.packRef, exactPortfolioPackRef);
    assert.equal(typeof run.artifactId, "string");
    assert.equal(run.artifact, undefined);
    assert.equal(run.publicationPipelineRef, undefined);
  }
  const consumedPortfolioRunV2Detail = await request(`/api/runs/${portfolioRunsV2[0].id}`);
  assert.equal(consumedPortfolioRunV2Detail.response.status, 200);
  assert.equal(
    consumedPortfolioRunV2Detail.body.artifact?.structuredResult.domainData.artifactKind,
    "evidence_quality_data_insufficient",
  );
  assert.ok(consumedPortfolioRunV2Detail.body.artifact?.structuredResult.domainData.violations.length > 0);
  assert.deepEqual(consumedPortfolioRunV2Detail.body.packRef, exactPortfolioPackRef);
  assert.deepEqual(
    consumedPortfolioRunV2Detail.body.publicationPipelineRef?.packEvaluatorRef,
    expectedPortfolioV27EvaluatorRef,
  );
  const immutableOldPortfolioPins = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT intent.id, intent.memory_snapshot_id, intent.domain_definition_version_id,
            intent.pack_ref_json, intent.compiled_prompt,
            intent.evidence_items_json, intent.evidence_coverage_json,
            run.id AS run_id, run.evidence_snapshot_id, run.parent_run_id,
            checkpoint.id AS checkpoint_id,
            checkpoint.evidence_snapshot_id AS checkpoint_evidence_snapshot_id,
            checkpoint.pack_ref_json AS checkpoint_pack_ref,
            evidence.items_json AS snapshot_items_json,
            evidence.coverage_json AS snapshot_coverage_json
     FROM run_intents AS intent
     JOIN execution_runs AS run ON run.run_intent_id=intent.id
     JOIN execution_checkpoints AS checkpoint ON checkpoint.run_intent_id=intent.id
     JOIN evidence_snapshots AS evidence ON evidence.run_id=run.id
     WHERE run.id='${portfolioRun.id.replaceAll("'", "''")}'`,
    "--json",
  ]))[0].results[0];
  assert.deepEqual(immutableOldPortfolioPins, oldPortfolioPins);
  const portfolioReplaySourceEvidence = await request(`/api/runs/${portfolioRun.id}/evidence`);
  assert.equal(portfolioReplaySourceEvidence.response.status, 200, JSON.stringify(portfolioReplaySourceEvidence.body));
  assert.equal(portfolioReplaySourceEvidence.body.runId, portfolioRun.id);
  assert.equal(portfolioReplaySourceEvidence.body.lineage.evidenceSnapshot.id, oldPortfolioPins.evidence_snapshot_id);
  const portfolioReplay = await request(`/api/runs/${portfolioRun.id}/replay`, {
    method: "POST",
    body: JSON.stringify({ mode: "same_evidence", name: "Portfolio v1-memory exact replay" }),
  });
  assert.equal(portfolioReplay.response.status, 201);
  assert.equal(portfolioReplay.body.run.automationId, portfolioId);
  assert.equal(portfolioReplay.body.run.trigger, "replay");
  assert.equal(portfolioReplay.body.run.parentRunId, portfolioRun.id);
  assert.equal(portfolioReplay.body.run.input.source, "replay");
  assert.equal(portfolioReplay.body.comparison.sourceRunId, portfolioRun.id);
  assert.equal(portfolioReplay.body.comparison.resultRunId, portfolioReplay.body.run.id);
  assert.equal(portfolioReplay.body.run.status, "review_required");
  assert.equal(portfolioReplay.body.run.memoryVersion, 1);
  assert.equal(portfolioReplay.body.run.memorySnapshotId, oldPortfolioPins.memory_snapshot_id);
  assert.deepEqual(portfolioReplay.body.run.packRef, exactPortfolioPackRef);
  assert.match(portfolioReplay.body.run.compiledPrompt, /\\"quantity\\":5/);
  assert.equal(portfolioReplay.body.run.evidenceQualityDecision.outcome, "data_insufficient");
  assert.equal(portfolioReplay.body.run.provider, undefined);
  assert.equal(portfolioReplay.body.run.model, undefined);
  assert.equal(
    portfolioReplay.body.run.artifact?.structuredResult.domainData.artifactKind,
    "evidence_quality_data_insufficient",
  );
  assert.deepEqual(
    portfolioReplay.body.run.publicationPipelineRef.packEvaluatorRef,
    expectedPortfolioV27EvaluatorRef,
  );
  const portfolioReplayEvidence = await request(`/api/runs/${portfolioReplay.body.run.id}/evidence`);
  assert.equal(portfolioReplayEvidence.response.status, 200, JSON.stringify(portfolioReplayEvidence.body));
  assert.equal(portfolioReplayEvidence.body.contractVersion, "schedio-run-evidence-v1");
  assert.equal(portfolioReplayEvidence.body.runId, portfolioReplay.body.run.id);
  assert.equal(portfolioReplayEvidence.body.automationId, portfolioId);
  assert.equal(
    portfolioReplayEvidence.body.lineage.evidenceSnapshot.id,
    portfolioReplay.body.run.evidenceSnapshotId,
  );
  assert.notEqual(
    portfolioReplayEvidence.body.lineage.evidenceSnapshot.id,
    portfolioReplaySourceEvidence.body.lineage.evidenceSnapshot.id,
  );
  assert.deepEqual(
    portfolioReplayEvidence.body.evidenceItems,
    portfolioReplaySourceEvidence.body.evidenceItems,
  );
  assert.deepEqual(
    portfolioReplayEvidence.body.requirements.map((requirement) => requirement.expectedAdapterRef),
    portfolioReplaySourceEvidence.body.requirements.map((requirement) => requirement.expectedAdapterRef),
  );
  assert.equal(portfolioReplayEvidence.body.coverage.adapterObservationVersion, "schedio-adapter-observation-v1");
  assert.ok(portfolioReplaySourceEvidence.body.coverage.adapterObservations.every((observation) => (
    observation.mode === "collected" && observation.sourceEvidenceSnapshotId === undefined
  )));
  assert.ok(portfolioReplayEvidence.body.coverage.adapterObservations.every((observation) => (
    observation.mode === "reused"
      && observation.sourceEvidenceSnapshotId === portfolioReplaySourceEvidence.body.lineage.evidenceSnapshot.id
      && observation.attemptCount === 0
      && observation.durationMs === null
  )));
  const comparableAdapterObservation = (observation) => ({
    adapterRef: observation.adapterRef,
    requirementId: observation.requirementId,
    inputAuthority: observation.inputAuthority,
    outcome: observation.outcome,
    itemCount: observation.itemCount,
    succeededItemCount: observation.succeededItemCount,
    failedItemCount: observation.failedItemCount,
    missingItemCount: observation.missingItemCount,
    freshnessCounts: observation.freshnessCounts,
    errorCodeCounts: observation.errorCodeCounts,
  });
  assert.deepEqual(
    portfolioReplayEvidence.body.coverage.adapterObservations.map(comparableAdapterObservation),
    portfolioReplaySourceEvidence.body.coverage.adapterObservations.map(comparableAdapterObservation),
  );
  const postReplayPortfolioPins = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT intent.id, intent.memory_snapshot_id, intent.domain_definition_version_id,
            intent.pack_ref_json, intent.compiled_prompt,
            intent.evidence_items_json, intent.evidence_coverage_json,
            run.id AS run_id, run.evidence_snapshot_id, run.parent_run_id,
            checkpoint.id AS checkpoint_id,
            checkpoint.evidence_snapshot_id AS checkpoint_evidence_snapshot_id,
            checkpoint.pack_ref_json AS checkpoint_pack_ref,
            evidence.items_json AS snapshot_items_json,
            evidence.coverage_json AS snapshot_coverage_json
     FROM run_intents AS intent
     JOIN execution_runs AS run ON run.run_intent_id=intent.id
     JOIN execution_checkpoints AS checkpoint ON checkpoint.run_intent_id=intent.id
     JOIN evidence_snapshots AS evidence ON evidence.run_id=run.id
     WHERE run.id='${portfolioRun.id.replaceAll("'", "''")}'`,
    "--json",
  ]))[0].results[0];
  assert.deepEqual(postReplayPortfolioPins, oldPortfolioPins);
  const portfolioExportJob = await request(`/api/automations/${portfolioId}/export`, {
    method: "POST",
    headers: { "idempotency-key": "integration-portfolio-export-1" },
  });
  assert.equal(portfolioExportJob.response.status, 202);
  assert.equal((await request("/internal/data-lifecycle/process", { method: "POST" })).response.status, 200);
  assert.equal((await request(`/api/exports/${portfolioExportJob.body.id}`)).body.status, "succeeded");
  const portfolioExport = await request(`/api/exports/${portfolioExportJob.body.id}/download`);
  assert.ok(portfolioExport.body.evidenceSnapshots[0].itemsJson.length >= 1);

  const clonedDomain = await request(`/api/automations/${portfolioId}/domain`, {
    method: "POST",
    body: JSON.stringify({
      expectedRevision: portfolioWorkspace.automation.revision,
      expectedMemoryVersion: portfolioWorkspace.automation.memoryVersion,
      expectedSchemaVersion: portfolioWorkspace.automation.memorySchemaVersion,
      kind: "user_defined",
      packId: "generic",
      name: "내 포트폴리오 규칙",
      description: "사전 정의 pack 계약을 복제한 선언형 도메인",
      memorySchemaMode: "json_schema",
      memorySchema: portfolioWorkspace.memorySchema.schema,
      memoryUiSchema: portfolioWorkspace.domainDefinition.memoryUiSchema,
      reportSchema: portfolioWorkspace.domainDefinition.reportSchema,
      promptFragment: "거래 사실과 사용자의 판단을 구분하세요.",
      dataRequirements: portfolioWorkspace.domainDefinition.dataRequirements,
      validationRules: [],
      migrationOperations: [],
      changeReason: "사전 정의 pack을 사용자 정의형으로 복제",
    }),
  });
  assert.equal(clonedDomain.response.status, 201);
  const cloneApproved = await request(
    `/api/automations/${portfolioId}/memory-mutations/${clonedDomain.body.id}/approve`,
    { method: "POST" },
  );
  assert.equal(cloneApproved.response.status, 200);
  portfolioWorkspace = (await request(`/api/automations/${portfolioId}`)).body;
  assert.equal(portfolioWorkspace.domainDefinition.kind, "user_defined");
  assert.equal(portfolioWorkspace.domainDefinition.packId, "generic");
  // Cloning a domain definition without changing the memory schema versions
  // only the domain contract; it must not manufacture a duplicate schema.
  assert.equal(portfolioWorkspace.memorySchemas.length, 1);
  assert.equal(portfolioWorkspace.domainDefinition.version, 2);

  // The Portfolio flow above intentionally records bounded live RSS payloads.
  // Remove that completed fixture through the product's explicit erasure
  // contract before the later SQL-file restore rehearsal, whose D1 CLI path has
  // a smaller per-statement ceiling than normal prepared-binding writes.
  await stopServer();
  await startServer({
    simulator: true,
    internalSecret: "integration-portfolio-erasure-secret-at-least-32-bytes",
  });
  const archivedPortfolioFixture = await request(`/api/automations/${portfolioId}/archive`, {
    method: "POST",
    body: JSON.stringify({ expectedRevision: portfolioWorkspace.automation.revision }),
  });
  assert.equal(archivedPortfolioFixture.response.status, 204);
  const portfolioErasurePreview = await request(`/api/automations/${portfolioId}/erasure/preview`, {
    method: "POST",
    body: JSON.stringify({
      expectedRevision: portfolioWorkspace.automation.revision + 1,
      confirmationName: portfolioWorkspace.automation.name,
    }),
  });
  assert.equal(portfolioErasurePreview.response.status, 200, JSON.stringify(portfolioErasurePreview.body));
  const erasedPortfolioFixture = await request(`/api/automations/${portfolioId}`, {
    method: "DELETE",
    body: JSON.stringify({
      expectedRevision: portfolioWorkspace.automation.revision + 1,
      confirmationName: portfolioWorkspace.automation.name,
      previewGuard: portfolioErasurePreview.body.previewGuard,
    }),
  });
  assert.equal(erasedPortfolioFixture.response.status, 204, JSON.stringify(erasedPortfolioFixture.body));
  await stopServer();
  await startServer({ simulator: true });

  // P0 closed loop: Run 1 -> persisted proposal -> feedback preview -> approval
  // -> Memory v2 -> exactly one scheduled Run 2 using the approved feedback.
  const closedLoopMarker = "feedback-marker-closed-loop-2026";
  const closedLoopDraft = {
    ...draft,
    name: `Closed Loop ${Date.now()}`,
    description: "두 실행 메모리 폐루프 통합 검증",
    initialMemoryRecords: [{
      namespace: "research",
      recordType: "note",
      key: "closed-loop-seed",
      label: "폐루프 기준 레코드",
      value: { observation: "run-1 baseline" },
      managementState: "tracking",
      priority: 80,
      tags: ["closed-loop"],
    }],
  };
  const closedLoopPreview = await request("/api/automations/preview", {
    method: "POST",
    body: JSON.stringify(closedLoopDraft),
  });
  const closedLoopCreated = await createAutomationFromExactPreview(closedLoopDraft, closedLoopPreview);
  assert.equal(closedLoopCreated.response.status, 201);
  let closedLoopWorkspace = closedLoopCreated.body;
  const closedLoopId = closedLoopWorkspace.automation.id;
  const safeClosedLoopId = closedLoopId.replaceAll("'", "''");
  const closedLoopRun1 = await request(`/api/automations/${closedLoopId}/runs`, {
    method: "POST",
    body: JSON.stringify({ variables: { phase: "run-1" } }),
  });
  assert.equal(closedLoopRun1.response.status, 201);
  assert.equal(closedLoopRun1.body.status, "succeeded");
  assert.equal(closedLoopRun1.body.memoryVersion, 1);
  assert.equal(closedLoopRun1.body.memorySchemaVersion, 1);
  assert.equal(closedLoopRun1.body.domainDefinitionVersion, 1);
  assert.ok(closedLoopRun1.body.promptVersionId);
  assert.ok(closedLoopRun1.body.memorySnapshotId);
  assert.ok(closedLoopRun1.body.evidenceSnapshotId);
  assert.ok(closedLoopRun1.body.checkpointId);
  assert.doesNotMatch(closedLoopRun1.body.compiledPrompt, new RegExp(closedLoopMarker));

  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE automation_triggers SET next_run_at='2000-01-01T00:00:00.000Z'
     WHERE automation_id='${safeClosedLoopId}' AND is_compatibility_primary=1;
     UPDATE automations SET next_run_at='2000-01-01T00:00:00.000Z'
     WHERE id='${safeClosedLoopId}'`,
  ]);
  const preApprovalDispatches = await Promise.all([
    request("/internal/scheduler/dispatch", { method: "POST" }),
    request("/internal/scheduler/dispatch", { method: "POST" }),
  ]);
  assert.ok(preApprovalDispatches.every(({ response }) => response.status === 200));
  const preApprovalScheduledPage = await request(`/api/automations/${closedLoopId}/runs`);
  const preApprovalScheduledRun = preApprovalScheduledPage.body.runs.find((run) => (
    run.trigger === "scheduled" && run.scheduledFor === "2000-01-01T00:00:00.000Z"
  ));
  assert.ok(preApprovalScheduledRun);
  assert.equal(preApprovalScheduledRun.memoryVersion, 1);
  const preApprovalIntentRows = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT intent.id, intent.trigger_definition_id, intent.trigger_version_id,
            intent.prompt_version_id, intent.memory_snapshot_id,
            intent.memory_schema_version_id, intent.domain_definition_version_id,
            intent.pack_ref_json, intent.evidence_requirements_json,
            intent.evidence_adapter_refs_json, intent.model_profile_json,
            intent.result_schema_ref_json, intent.result_validator_version,
            intent.quality_policy_ref_json, intent.context_variables_json,
            run.id AS run_id, checkpoint.id AS checkpoint_id
     FROM run_intents AS intent
     JOIN execution_runs AS run ON run.run_intent_id=intent.id
     JOIN execution_checkpoints AS checkpoint ON checkpoint.run_intent_id=intent.id
     WHERE intent.automation_id='${safeClosedLoopId}'
       AND intent.scheduled_for='2000-01-01T00:00:00.000Z'`,
    "--json",
  ]))[0].results;
  assert.equal(preApprovalIntentRows.length, 1);
  const preApprovalPins = preApprovalIntentRows[0];
  const closedLoopTriggers = await request(`/api/automations/${closedLoopId}/triggers`);
  const closedLoopPrimaryTrigger = closedLoopTriggers.body.items.find(
    (trigger) => trigger.isCompatibilityPrimary,
  );
  assert.ok(closedLoopPrimaryTrigger);
  assert.equal(closedLoopPrimaryTrigger.activeVersionId, preApprovalPins.trigger_version_id);
  let closedLoopTriggerV2;

  closedLoopWorkspace = (await request(`/api/automations/${closedLoopId}`)).body;
  const resultProposal = closedLoopWorkspace.memoryMutationProposals.find((proposal) => (
    proposal.runId === closedLoopRun1.body.id
      && proposal.resultItemId === closedLoopRun1.body.artifact.structuredResult.nextRunSuggestions[0].id
      && proposal.source === "result_suggestion"
  ));
  assert.ok(resultProposal);
  assert.equal(resultProposal.status, "pending");
  assert.equal(resultProposal.expectedMemoryVersion, 1);
  const proposalCountBefore = closedLoopWorkspace.memoryMutationProposals.filter((proposal) => (
    proposal.runId === closedLoopRun1.body.id && proposal.resultItemId === resultProposal.resultItemId
  )).length;
  assert.equal(proposalCountBefore, 1);
  const closedLoopApprovalInbox = await request("/api/approvals");
  assert.ok(closedLoopApprovalInbox.body.items.some((item) => (
    item.proposal.id === resultProposal.id
      && item.proposal.runId === closedLoopRun1.body.id
      && item.proposal.resultItemId === resultProposal.resultItemId
  )));

  const feedbackPreview = await request(`/api/runs/${closedLoopRun1.body.id}/feedback/preview`, {
    method: "POST",
    body: JSON.stringify({
      mode: "free_text",
      text: `${closedLoopMarker}: 다음 실행에서 원문을 그대로 반영`,
      resultItemId: closedLoopRun1.body.artifact.structuredResult.findings[0].id,
    }),
  });
  assert.equal(feedbackPreview.response.status, 201);
  assert.equal(feedbackPreview.body.status, "pending");
  assert.match(feedbackPreview.body.preview.promptImpact, new RegExp(closedLoopMarker));
  assert.equal(feedbackPreview.body.runId, closedLoopRun1.body.id);
  const unauthorizedFeedbackPreview = await request(
    `/api/runs/${closedLoopRun1.body.id}/feedback/preview`,
    {
      method: "POST",
      body: JSON.stringify({ mode: "free_text", text: "unauthorized" }),
    },
    { "oai-authenticated-user-email": otherEmail },
  );
  assert.equal(unauthorizedFeedbackPreview.response.status, 404);
  const beforeClosedLoopApproval = await request(`/api/automations/${closedLoopId}`);
  assert.equal(beforeClosedLoopApproval.body.automation.memoryVersion, 1);
  assert.equal(beforeClosedLoopApproval.body.memoryRecords.length, 1);

  const feedbackApproved = await request(
    `/api/automations/${closedLoopId}/memory-mutations/${feedbackPreview.body.id}/approve`,
    { method: "POST" },
  );
  assert.equal(feedbackApproved.response.status, 200);
  closedLoopWorkspace = (await request(`/api/automations/${closedLoopId}`)).body;
  assert.equal(closedLoopWorkspace.automation.memoryVersion, 2);
  assert.equal(closedLoopWorkspace.memoryRecords.length, 2);
  assert.ok(closedLoopWorkspace.memorySnapshots.some((snapshot) => snapshot.version === 2));
  const immutablePreApprovalPins = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT intent.id, intent.trigger_definition_id, intent.trigger_version_id,
            intent.prompt_version_id, intent.memory_snapshot_id,
            intent.memory_schema_version_id, intent.domain_definition_version_id,
            intent.pack_ref_json, intent.evidence_requirements_json,
            intent.evidence_adapter_refs_json, intent.model_profile_json,
            intent.result_schema_ref_json, intent.result_validator_version,
            intent.quality_policy_ref_json, intent.context_variables_json,
            run.id AS run_id, checkpoint.id AS checkpoint_id
     FROM run_intents AS intent
     JOIN execution_runs AS run ON run.run_intent_id=intent.id
     JOIN execution_checkpoints AS checkpoint ON checkpoint.run_intent_id=intent.id
     WHERE intent.id='${preApprovalPins.id.replaceAll("'", "''")}'`,
    "--json",
  ]))[0].results[0];
  assert.deepEqual(immutablePreApprovalPins, preApprovalPins);
  const feedbackUpdate = closedLoopWorkspace.userUpdates.find((update) => (
    update.value?.proposalId === feedbackPreview.body.id
  ));
  assert.equal(feedbackUpdate.action, "feedback");
  assert.ok(feedbackUpdate.memoryRecordEventIds.length >= 1);

  const rejectedFeedbackPreview = await request(`/api/runs/${closedLoopRun1.body.id}/feedback/preview`, {
    method: "POST",
    body: JSON.stringify({
      mode: "status_note",
      targetRecordId: closedLoopWorkspace.memoryRecords[0].id,
      managementNote: "이 변경은 거절되어야 함",
      resultItemId: closedLoopRun1.body.artifact.structuredResult.changes[0].id,
    }),
  });
  assert.equal(rejectedFeedbackPreview.response.status, 201);
  const rejectedFeedback = await request(
    `/api/automations/${closedLoopId}/memory-mutations/${rejectedFeedbackPreview.body.id}/reject`,
    { method: "POST" },
  );
  assert.equal(rejectedFeedback.body.status, "rejected");
  closedLoopWorkspace = (await request(`/api/automations/${closedLoopId}`)).body;
  assert.equal(closedLoopWorkspace.automation.memoryVersion, 2);
  assert.equal(closedLoopWorkspace.memoryRecords.length, 2);

  const staleResultApproval = await request(
    `/api/automations/${closedLoopId}/memory-mutations/${resultProposal.id}/approve`,
    { method: "POST" },
  );
  assert.equal(staleResultApproval.response.status, 409);
  closedLoopWorkspace = (await request(`/api/automations/${closedLoopId}`)).body;
  assert.equal(
    closedLoopWorkspace.memoryMutationProposals.find((proposal) => proposal.id === resultProposal.id).status,
    "conflicted",
  );
  assert.equal(closedLoopWorkspace.automation.memoryVersion, 2);

  // Miniflare closes the local connection after this terminal 401 response;
  // keep the negative signature check as the final request in this session.
  const badWebhook = await request(`/api/hooks/${webhookTrigger.body.id}`, {
    method: "POST",
    headers: { "x-schedio-webhook-secret": "incorrect-secret-value" },
    body: JSON.stringify({ variables: { source: "bad" } }),
  });
  assert.equal(badWebhook.response.status, 401);

  await stopServer();

  const dueTriggerIds = createdScheduleRows.map((row) => `'${row.id.replaceAll("'", "''")}'`).join(",");
  const retentionRunId = `retention-run-${Date.now()}`;
  const retentionArtifactId = `retention-artifact-${Date.now()}`;
  const legacyRunId = `legacy-result-run-${Date.now()}`;
  const legacyArtifactId = `legacy-result-artifact-${Date.now()}`;
  const rawGuardRunId = `raw-guard-run-${Date.now()}`;
  const rawGuardArtifactId = `raw-guard-artifact-${Date.now()}`;
  const r2CleanupRunId = `raw-r2-cleanup-run-${Date.now()}`;
  const r2CleanupArtifactId = `raw-r2-cleanup-artifact-${Date.now()}`;
  const r2CleanupJobId = `raw-r2-cleanup-job-${Date.now()}`;
  const legacyStructuredResult = JSON.stringify({
    envelopeVersion: "1.0",
    headline: "Historical result envelope",
    executiveSummary: "Stored before exact evidence-source provenance was required.",
    findings: [], changes: [], actionItems: [], nextRunSuggestions: [], claims: [], sources: [],
    domainData: { compatibility: "legacy" },
    detail: "This persisted envelope remains readable without claiming source verification.",
  });
  wranglerCommand([
    "d1",
    "execute",
    "site-creator-d1",
    "--local",
    "--config",
    config,
    "--command",
    `${cloneExecutionRunSql(successfulRun.id, retentionRunId, {
      idempotency_key: sqlLiteral(`retention:${retentionRunId}`),
      parent_run_id: sqlLiteral(successfulRun.id),
    })};
     INSERT INTO result_artifacts (
       id, run_id, raw_output, raw_output_ref, raw_output_bytes,
       structured_result_json, normalization_status, renderer_version,
       validation_summary_json, created_at
     )
     SELECT ${sqlLiteral(retentionArtifactId)}, ${sqlLiteral(retentionRunId)},
       raw_output, raw_output_ref, raw_output_bytes, structured_result_json,
       normalization_status, renderer_version, validation_summary_json,
       '2000-01-01T00:00:00.000Z'
     FROM result_artifacts WHERE run_id=${sqlLiteral(successfulRun.id)}`,
  ]);
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `${cloneExecutionRunSql(successfulRun.id, legacyRunId, {
      idempotency_key: sqlLiteral(`legacy-result:${legacyRunId}`),
      parent_run_id: sqlLiteral(successfulRun.id),
    })};
     INSERT INTO result_artifacts (
       id, run_id, raw_output, raw_output_ref, raw_output_bytes,
       structured_result_json, normalization_status, renderer_version,
       validation_summary_json, created_at
     ) VALUES (
       ${sqlLiteral(legacyArtifactId)}, ${sqlLiteral(legacyRunId)}, NULL, NULL, 0,
       ${sqlLiteral(legacyStructuredResult)}, 'strict', 'legacy-renderer-v1',
       ${sqlLiteral(JSON.stringify({ schemaValid: true, citationCoverage: 1 }))},
       '2026-01-01T00:00:00.000Z'
     )`,
  ]);
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `${cloneExecutionRunSql(successfulRun.id, rawGuardRunId, {
      idempotency_key: sqlLiteral(`raw-guard:${rawGuardRunId}`),
      parent_run_id: sqlLiteral(successfulRun.id),
    })};
     INSERT INTO result_artifacts (
       id, run_id, raw_output, raw_output_ref, raw_output_bytes,
       structured_result_json, normalization_status, renderer_version,
       validation_summary_json, created_at
     )
     SELECT ${sqlLiteral(rawGuardArtifactId)}, ${sqlLiteral(rawGuardRunId)},
       'raw guard original', NULL, 18, structured_result_json,
       normalization_status, renderer_version, validation_summary_json, CURRENT_TIMESTAMP
     FROM result_artifacts WHERE run_id=${sqlLiteral(successfulRun.id)};
     UPDATE result_artifacts
     SET raw_output=raw_output, raw_output_ref=raw_output_ref, raw_output_bytes=raw_output_bytes
     WHERE id=${sqlLiteral(rawGuardArtifactId)}`,
  ]);
  for (const forgedRawUpdate of [
    "raw_output='FORGED', raw_output_ref='key/forged', raw_output_bytes=999",
    "raw_output=NULL",
    "raw_output_ref='key/substituted'",
    "raw_output_bytes=raw_output_bytes+1",
  ]) {
    assert.match(wranglerFailure([
      "d1", "execute", "site-creator-d1", "--local", "--config", config,
      "--command",
      `UPDATE result_artifacts SET ${forgedRawUpdate}
       WHERE id=${sqlLiteral(rawGuardArtifactId)}`,
    ]), /result artifact raw output is purge-only/i);
  }
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE result_artifacts
     SET raw_output=NULL, raw_output_ref=NULL, raw_output_bytes=0
     WHERE id=${sqlLiteral(rawGuardArtifactId)}`,
  ]);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE result_artifacts SET raw_output='rehydrated', raw_output_bytes=10
     WHERE id=${sqlLiteral(rawGuardArtifactId)}`,
  ]), /result artifact raw output is purge-only/i);
  const rawGuardTerminal = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT raw_output, raw_output_ref, raw_output_bytes FROM result_artifacts
     WHERE id=${sqlLiteral(rawGuardArtifactId)}`,
    "--json",
  ]))[0].results[0];
  assert.deepEqual(rawGuardTerminal, {
    raw_output: null,
    raw_output_ref: null,
    raw_output_bytes: 0,
  });
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `DELETE FROM result_artifacts WHERE id=${sqlLiteral(rawGuardArtifactId)};
     DELETE FROM execution_runs WHERE id=${sqlLiteral(rawGuardRunId)}`,
  ]);
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `${cloneExecutionRunSql(successfulRun.id, r2CleanupRunId, {
      idempotency_key: sqlLiteral(`raw-r2-cleanup:${r2CleanupRunId}`),
      parent_run_id: sqlLiteral(successfulRun.id),
    })};
     INSERT INTO result_artifacts (
       id, run_id, raw_output, raw_output_ref, raw_output_bytes,
       structured_result_json, normalization_status, renderer_version,
       validation_summary_json, created_at
     )
     SELECT ${sqlLiteral(r2CleanupArtifactId)}, ${sqlLiteral(r2CleanupRunId)},
       NULL, 'r2-delete-fixture/missing.json', 123, structured_result_json,
       normalization_status, renderer_version, validation_summary_json, CURRENT_TIMESTAMP
     FROM result_artifacts WHERE run_id=${sqlLiteral(successfulRun.id)};
     INSERT INTO data_lifecycle_jobs (
       id, workspace_id, owner_id, automation_id, job_type, idempotency_key,
       status, payload_json, attempts, available_at, error_code, created_at
     )
     SELECT ${sqlLiteral(r2CleanupJobId)}, workspace_id, owner_id, id, 'r2_delete',
       ${sqlLiteral(`raw-r2-cleanup:${r2CleanupArtifactId}`)}, 'pending',
       ${sqlLiteral(JSON.stringify({
         refs: ["r2-delete-fixture/missing.json"],
         artifactId: r2CleanupArtifactId,
       }))}, 1, '2000-01-01T00:00:00.000Z', 'R2_BINDING_MISSING', CURRENT_TIMESTAMP
     FROM automations WHERE id=${sqlLiteral(automationId)}`,
  ]);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE result_artifacts SET structured_result_json='{}'
     WHERE run_id=${sqlLiteral(successfulRun.id)}`,
  ]), /result artifact content is immutable/i);
  const immutableArtifactRowsBefore = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT * FROM result_artifacts WHERE run_id=${sqlLiteral(successfulRun.id)}`,
    "--json",
  ]))[0].results;
  assert.equal(immutableArtifactRowsBefore.length, 1);
  const immutableArtifactBefore = immutableArtifactRowsBefore[0];
  const immutablePublicationOutcomeBefore = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT json_type(validation_summary_json, '$.publicationDecision.outcome') AS outcome_type,
            json_extract(validation_summary_json, '$.publicationDecision.outcome') AS outcome
     FROM result_artifacts WHERE run_id=${sqlLiteral(successfulRun.id)}`,
    "--json",
  ]))[0].results;
  assert.equal(immutablePublicationOutcomeBefore.length, 1);
  assert.deepEqual(immutablePublicationOutcomeBefore[0], {
    outcome_type: "text",
    outcome: "pass",
  });
  assert.doesNotThrow(() => JSON.parse(immutableArtifactBefore.validation_summary_json));
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE result_artifacts
     SET validation_summary_json=json_set(validation_summary_json, '$.publicationDecision.outcome', 'blocked')
     WHERE run_id=${sqlLiteral(successfulRun.id)}`,
  ]), /result artifact content is immutable/i);
  const immutableArtifactRowsAfter = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT * FROM result_artifacts WHERE run_id=${sqlLiteral(successfulRun.id)}`,
    "--json",
  ]))[0].results;
  assert.equal(immutableArtifactRowsAfter.length, 1);
  assert.deepEqual(immutableArtifactRowsAfter[0], immutableArtifactBefore);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE evidence_snapshots SET captured_at='2000-01-01T00:00:00.000Z'
     WHERE id=${sqlLiteral(successfulRun.evidenceSnapshotId)}`,
  ]), /evidence snapshots are immutable/i);
  wranglerCommand([
    "d1",
    "execute",
    "site-creator-d1",
    "--local",
    "--config",
    config,
    "--command",
    `SELECT COUNT(*) AS immutable_artifact_count FROM result_artifacts
     WHERE run_id=${sqlLiteral(successfulRun.id)}`,
  ]);

  const backupDir = path.join(root, "tests", ".tmp");
  const backupPath = path.join(backupDir, `schedio-backup-${Date.now()}.sql`);
  const restoreDataPath = path.join(backupDir, `schedio-restore-data-${Date.now()}.sql`);
  await mkdir(backupDir, { recursive: true });
  context.after(async () => {
    await rm(backupPath, { force: true });
    await rm(restoreDataPath, { force: true });
  });
  wranglerCommand([
    "d1",
    "export",
    "site-creator-d1",
    "--local",
    "--config",
    config,
    "--output",
    backupPath,
  ]);
  const backupSql = await readFile(backupPath, "utf8");
  const applicationTableDependencyOrder = [
    "automations",
    "automation_erasure_authorizations",
    "prompt_versions",
    "memory_schema_versions",
    "domain_definition_versions",
    "memory_items",
    "memory_records",
    "memory_mutation_proposals",
    "memory_snapshots",
    "automation_triggers",
    "schedule_trigger_definition_versions",
    "run_intents",
    "execution_runs",
    "evidence_snapshots",
    "execution_checkpoints",
    "result_artifacts",
    "replay_scenarios",
    "delivery_targets",
    "delivery_attempts",
    "evaluation_suites",
    "evaluation_runs",
    "memory_events",
    "memory_record_events",
    "user_updates",
    "user_update_memory_record_events",
    "attention_items",
    "operation_events",
    "scheduler_tick_observations",
    "data_lifecycle_jobs",
  ];
  const applicationTableAllowlist = new Set(applicationTableDependencyOrder);
  const infrastructureTableAllowlist = new Set([
    "_cf_METADATA",
    "d1_migrations",
    "schedio_migration_epochs",
    "sqlite_sequence",
  ]);
  assert.equal(applicationTableAllowlist.size, applicationTableDependencyOrder.length);
  assert.equal(applicationTableAllowlist.size, 29);
  assert.ok(applicationTableAllowlist.has("automation_erasure_authorizations"));
  assert.ok(applicationTableAllowlist.has("scheduler_tick_observations"));
  const tableCensusSql = "SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name";
  const sourceTableCensus = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", tableCensusSql,
    "--json",
  ]))[0].results.map((row) => row.name);
  assert.ok(sourceTableCensus.every((table) => (
    applicationTableAllowlist.has(table) || infrastructureTableAllowlist.has(table)
  )), `Unknown source table: ${sourceTableCensus.filter((table) => (
    !applicationTableAllowlist.has(table) && !infrastructureTableAllowlist.has(table)
  )).join(", ")}`);
  assert.deepEqual(
    sourceTableCensus.filter((table) => applicationTableAllowlist.has(table)).sort(),
    [...applicationTableAllowlist].sort(),
  );
  const backupInsertEntries = backupSql
    .split(/\r?\n/)
    .filter((line) => line.startsWith('INSERT INTO "'))
    .map((line) => {
      const table = line.match(/^INSERT INTO "([^"]+)"/)?.[1];
      assert.equal(typeof table, "string");
      return { line, table };
    });
  assert.equal(backupInsertEntries.length, (backupSql.match(/^INSERT INTO /gm) ?? []).length);
  assert.ok(backupInsertEntries.every(({ line }) => line.endsWith(";")));
  assert.ok(backupInsertEntries.every(({ table }) => (
    applicationTableAllowlist.has(table) || infrastructureTableAllowlist.has(table)
  )), `Unknown backup INSERT table: ${backupInsertEntries.filter(({ table }) => (
    !applicationTableAllowlist.has(table) && !infrastructureTableAllowlist.has(table)
  )).map(({ table }) => table).join(", ")}`);
  const applicationBackupEntries = backupInsertEntries.filter(({ table }) => (
    applicationTableAllowlist.has(table)
  ));
  assert.ok(applicationBackupEntries.length > 0);
  assert.ok(applicationBackupEntries.every(({ table }) => applicationTableAllowlist.has(table)));
  const applicationBackupTableSet = [...new Set(applicationBackupEntries.map(({ table }) => table))].sort();
  assert.ok(applicationBackupTableSet.every((table) => applicationTableAllowlist.has(table)));
  const applicationTableOrder = new Map(applicationTableDependencyOrder.map((table, index) => ([table, index])));
  const restoreEntries = [...applicationBackupEntries].sort((left, right) => (
    applicationTableOrder.get(left.table) - applicationTableOrder.get(right.table)
  ));
  assert.deepEqual(
    [...new Set(restoreEntries.map(({ table }) => table))].sort(),
    applicationBackupTableSet,
  );
  assert.ok(restoreEntries.every(({ table }) => (
    table !== "d1_migrations"
      && table !== "schedio_migration_epochs"
      && table !== "sqlite_sequence"
      && applicationTableAllowlist.has(table)
  )));
  const applicationRestoreInsertSql = restoreEntries.map(({ line }) => line).join("\n");
  wranglerCommand([
    "d1",
    "execute",
    "schedio-restore-rehearsal",
    "--local",
    "--config",
    restoreConfig,
    "--command",
    `PRAGMA foreign_keys=OFF;
     DROP TABLE IF EXISTS data_lifecycle_jobs;
     DROP TABLE IF EXISTS scheduler_tick_observations;
     DROP TABLE IF EXISTS operation_events;
     DROP TABLE IF EXISTS evaluation_runs;
     DROP TABLE IF EXISTS evaluation_suites;
     DROP TABLE IF EXISTS delivery_attempts;
     DROP TABLE IF EXISTS delivery_targets;
     DROP TABLE IF EXISTS replay_scenarios;
     DROP TABLE IF EXISTS execution_checkpoints;
     DROP TABLE IF EXISTS user_update_memory_record_events;
     DROP TABLE IF EXISTS user_updates;
     DROP TABLE IF EXISTS attention_items;
     DROP TABLE IF EXISTS result_artifacts;
     DROP TABLE IF EXISTS evidence_snapshots;
     DROP TABLE IF EXISTS execution_runs;
     DROP TABLE IF EXISTS run_intents;
     DROP TABLE IF EXISTS schedule_trigger_definition_versions;
     DROP TABLE IF EXISTS automation_triggers;
     DROP TABLE IF EXISTS memory_record_events;
     DROP TABLE IF EXISTS memory_mutation_proposals;
     DROP TABLE IF EXISTS memory_records;
     DROP TABLE IF EXISTS memory_events;
     DROP TABLE IF EXISTS memory_snapshots;
     DROP TABLE IF EXISTS memory_items;
     DROP TABLE IF EXISTS domain_definition_versions;
     DROP TABLE IF EXISTS memory_schema_versions;
     DROP TABLE IF EXISTS prompt_versions;
     DROP TABLE IF EXISTS automation_erasure_authorizations;
     DROP TABLE IF EXISTS automations;
     DROP TABLE IF EXISTS d1_migrations;`,
  ]);
  epochCommand(["migrate", "--local", "--ephemeral-empty-approved", "--restore-rehearsal"]);
  const targetTableCensus = JSON.parse(wranglerCommand([
    "d1", "execute", "schedio-restore-rehearsal", "--local", "--config", restoreConfig,
    "--command", tableCensusSql,
    "--json",
  ]))[0].results.map((row) => row.name);
  assert.ok(targetTableCensus.every((table) => (
    applicationTableAllowlist.has(table) || infrastructureTableAllowlist.has(table)
  )), `Unknown target table: ${targetTableCensus.filter((table) => (
    !applicationTableAllowlist.has(table) && !infrastructureTableAllowlist.has(table)
  )).join(", ")}`);
  assert.deepEqual(
    targetTableCensus.filter((table) => applicationTableAllowlist.has(table)).sort(),
    [...applicationTableAllowlist].sort(),
  );
  const migrationReceiptProjectionSql = `SELECT epoch_id, branch, phase_index, phase_name, manifest_digest,
    source_kind, source_schema_digest, state_schema_digest, state_ledger_digest,
    state_contract_hash, previous_contract_hash, tool_contract_version, applied_at
    FROM schedio_migration_epochs ORDER BY phase_index`;
  const migrationReceiptsBeforeApplicationRestore = JSON.parse(wranglerCommand([
    "d1",
    "execute",
    "schedio-restore-rehearsal",
    "--local",
    "--config",
    restoreConfig,
    "--command",
    migrationReceiptProjectionSql,
    "--json",
  ]))[0].results;
  assert.ok(migrationReceiptsBeforeApplicationRestore.length > 0);
  const migrationReceiptGuardProjectionSql = `SELECT name, tbl_name, sql
    FROM sqlite_schema
    WHERE type='trigger' AND tbl_name='schedio_migration_epochs'
    ORDER BY name`;
  const migrationReceiptGuardsBeforeApplicationRestore = JSON.parse(wranglerCommand([
    "d1",
    "execute",
    "schedio-restore-rehearsal",
    "--local",
    "--config",
    restoreConfig,
    "--command",
    migrationReceiptGuardProjectionSql,
    "--json",
  ]))[0].results;
  assert.deepEqual(
    migrationReceiptGuardsBeforeApplicationRestore.map((trigger) => trigger.name),
    ["schedio_migration_epochs_no_delete", "schedio_migration_epochs_no_update"],
  );
  const applicationTableSqlList = applicationTableDependencyOrder.map(sqlLiteral).join(",");
  const applicationTriggerProjectionSql = `SELECT name, tbl_name, sql
    FROM sqlite_schema
    WHERE type='trigger' AND tbl_name IN (${applicationTableSqlList})
    ORDER BY name`;
  const applicationTriggersBeforeRestore = JSON.parse(wranglerCommand([
    "d1",
    "execute",
    "schedio-restore-rehearsal",
    "--local",
    "--config",
    restoreConfig,
    "--command",
    applicationTriggerProjectionSql,
    "--json",
  ]))[0].results;
  assert.ok(applicationTriggersBeforeRestore.length > 0);
  assert.ok(applicationTriggersBeforeRestore.every((trigger) => (
    applicationTableAllowlist.has(trigger.tbl_name)
      && typeof trigger.name === "string"
      && typeof trigger.sql === "string"
  )));
  const applicationTriggerDrops = applicationTriggersBeforeRestore.map((trigger) => (
    `DROP TRIGGER IF EXISTS "${trigger.name.replaceAll('"', '""')}";`
  )).join("\n");
  await writeFile(
    restoreDataPath,
    `PRAGMA foreign_keys=OFF;\n${applicationRestoreInsertSql}\nPRAGMA foreign_keys=ON;\n`,
    "utf8",
  );
  wranglerCommand([
    "d1",
    "execute",
    "schedio-restore-rehearsal",
    "--local",
    "--config",
    restoreConfig,
    "--command",
    `PRAGMA foreign_keys=OFF;
     DELETE FROM data_lifecycle_jobs;
     DELETE FROM scheduler_tick_observations;
     DELETE FROM operation_events;
     DELETE FROM evaluation_runs;
     DELETE FROM evaluation_suites;
     DELETE FROM delivery_attempts;
     DELETE FROM delivery_targets;
     DELETE FROM replay_scenarios;
     DELETE FROM execution_checkpoints;
     DELETE FROM user_update_memory_record_events;
     DELETE FROM user_updates;
     DELETE FROM attention_items;
     DELETE FROM result_artifacts;
     DELETE FROM evidence_snapshots;
     DELETE FROM execution_runs;
     DELETE FROM run_intents;
     DELETE FROM schedule_trigger_definition_versions;
     DELETE FROM automation_triggers;
     DELETE FROM memory_record_events;
     DELETE FROM memory_mutation_proposals;
     DELETE FROM memory_records;
     DELETE FROM memory_events;
     DELETE FROM memory_snapshots;
     DELETE FROM memory_items;
     DELETE FROM domain_definition_versions;
     DELETE FROM memory_schema_versions;
     DELETE FROM prompt_versions;
     DELETE FROM automation_erasure_authorizations;
     DELETE FROM automations;
     PRAGMA foreign_keys=ON;`,
  ]);
  wranglerCommand([
    "d1",
    "execute",
    "schedio-restore-rehearsal",
    "--local",
    "--config",
    restoreConfig,
    "--command",
    applicationTriggerDrops,
  ]);
  wranglerCommand([
    "d1",
    "execute",
    "schedio-restore-rehearsal",
    "--local",
    "--config",
    restoreConfig,
    "--file",
    restoreDataPath,
  ]);
  for (const trigger of applicationTriggersBeforeRestore) {
    wranglerCommand([
      "d1",
      "execute",
      "schedio-restore-rehearsal",
      "--local",
      "--config",
      restoreConfig,
      "--command",
      trigger.sql,
    ]);
  }
  const migrationReceiptsAfterApplicationRestore = JSON.parse(wranglerCommand([
    "d1",
    "execute",
    "schedio-restore-rehearsal",
    "--local",
    "--config",
    restoreConfig,
    "--command",
    migrationReceiptProjectionSql,
    "--json",
  ]))[0].results;
  assert.deepEqual(
    migrationReceiptsAfterApplicationRestore,
    migrationReceiptsBeforeApplicationRestore,
  );
  const migrationReceiptGuardsAfterApplicationRestore = JSON.parse(wranglerCommand([
    "d1",
    "execute",
    "schedio-restore-rehearsal",
    "--local",
    "--config",
    restoreConfig,
    "--command",
    migrationReceiptGuardProjectionSql,
    "--json",
  ]))[0].results;
  assert.deepEqual(
    migrationReceiptGuardsAfterApplicationRestore,
    migrationReceiptGuardsBeforeApplicationRestore,
  );
  const applicationTriggersAfterRestore = JSON.parse(wranglerCommand([
    "d1",
    "execute",
    "schedio-restore-rehearsal",
    "--local",
    "--config",
    restoreConfig,
    "--command",
    applicationTriggerProjectionSql,
    "--json",
  ]))[0].results;
  assert.deepEqual(applicationTriggersAfterRestore, applicationTriggersBeforeRestore);
  const integrity = JSON.parse(wranglerCommand([
    "d1",
    "execute",
    "schedio-restore-rehearsal",
    "--local",
    "--config",
    restoreConfig,
    "--command",
    "PRAGMA foreign_key_check;",
    "--json",
  ]));
  assert.equal(integrity[0].results.length, 0);
  const restoredApplicationData = JSON.parse(wranglerCommand([
    "d1",
    "execute",
    "schedio-restore-rehearsal",
    "--local",
    "--config",
    restoreConfig,
    "--command",
    `SELECT
       EXISTS(SELECT 1 FROM automations WHERE id='${safeAutomationId}') AS automation_restored,
       EXISTS(SELECT 1 FROM execution_runs WHERE id=${sqlLiteral(successfulRun.id)}) AS run_restored,
       EXISTS(SELECT 1 FROM result_artifacts WHERE run_id=${sqlLiteral(successfulRun.id)}) AS artifact_restored,
       EXISTS(SELECT 1 FROM memory_records WHERE automation_id='${safeAutomationId}') AS memory_restored`,
    "--json",
  ]))[0].results;
  assert.deepEqual(restoredApplicationData, [{
    automation_restored: 1,
    run_restored: 1,
    artifact_restored: 1,
    memory_restored: 1,
  }]);

  const pendingHistoricScheduledFor = "1998-05-01T00:00:00.000Z";
  const safeClosedLoopPrimaryTriggerId = closedLoopPrimaryTrigger.id.replaceAll("'", "''");
  const pendingHistoricIdempotencyKey = `schedule:${preApprovalPins.trigger_version_id}:${pendingHistoricScheduledFor}`;
  const historicRunFaultTriggerName = "integration_historic_v1_run_insert_fault";
  const historicIntentPreserveTriggerName = "integration_historic_v1_intent_preserve_pending";
  const canonicalTriggerSchemaBeforeHistoricFault = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    "SELECT name, tbl_name, sql FROM sqlite_schema WHERE type='trigger' ORDER BY name",
    "--json",
  ]))[0].results;
  assert.ok(!canonicalTriggerSchemaBeforeHistoricFault.some(({ name }) => (
    name === historicRunFaultTriggerName || name === historicIntentPreserveTriggerName
  )));
  // The message deliberately contains "constraint" so insertQueuedRun follows its real
  // idempotency-conflict path after the exact occurrence's run insert is aborted.
  // The companion trigger models process loss before dispatch can quarantine that one
  // persisted pending intent; it ignores only pending -> failed for the same occurrence.
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE automation_triggers SET next_run_at='${pendingHistoricScheduledFor}'
     WHERE id='${safeClosedLoopPrimaryTriggerId}' AND automation_id='${safeClosedLoopId}';
     UPDATE automations SET next_run_at='${pendingHistoricScheduledFor}'
     WHERE id='${safeClosedLoopId}';
     CREATE TRIGGER ${historicRunFaultTriggerName}
       BEFORE INSERT ON execution_runs
       WHEN NEW.idempotency_key=${sqlLiteral(pendingHistoricIdempotencyKey)}
       BEGIN
         SELECT RAISE(ABORT, 'integration unique constraint fault: historic V1 run insert');
       END;
     CREATE TRIGGER ${historicIntentPreserveTriggerName}
       BEFORE UPDATE OF status, error_code ON run_intents
       WHEN OLD.idempotency_key=${sqlLiteral(pendingHistoricIdempotencyKey)}
         AND OLD.status='pending'
         AND NEW.status='failed'
         AND NEW.error_code='IDEMPOTENCY_CONFLICT'
       BEGIN
         SELECT RAISE(IGNORE);
       END;`,
  ]);
  let pendingHistoricDispatch;
  try {
    await startServer({ simulator: true });
    pendingHistoricDispatch = await request("/internal/scheduler/dispatch", { method: "POST" });
  } finally {
    await stopServer();
    wranglerCommand([
      "d1", "execute", "site-creator-d1", "--local", "--config", config,
      "--command",
      `DROP TRIGGER IF EXISTS ${historicRunFaultTriggerName};
       DROP TRIGGER IF EXISTS ${historicIntentPreserveTriggerName};`,
    ]);
  }
  assert.equal(pendingHistoricDispatch.response.status, 200, JSON.stringify(pendingHistoricDispatch.body));
  const pendingHistoricDispatchResults = pendingHistoricDispatch.body.results.filter((result) => (
    result.automationId === closedLoopId
      && result.triggerId === closedLoopPrimaryTrigger.id
      && result.scheduledFor === pendingHistoricScheduledFor
  ));
  assert.equal(pendingHistoricDispatchResults.length, 1, JSON.stringify(pendingHistoricDispatch.body));
  assert.equal(pendingHistoricDispatchResults[0].triggerVersionId, preApprovalPins.trigger_version_id);
  assert.equal(pendingHistoricDispatchResults[0].runId, undefined);
  assert.equal(pendingHistoricDispatchResults[0].duplicate, false);
  assert.equal(pendingHistoricDispatchResults[0].errorCode, "IDEMPOTENCY_CONFLICT");
  const canonicalTriggerSchemaAfterHistoricFault = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    "SELECT name, tbl_name, sql FROM sqlite_schema WHERE type='trigger' ORDER BY name",
    "--json",
  ]))[0].results;
  assert.deepEqual(canonicalTriggerSchemaAfterHistoricFault, canonicalTriggerSchemaBeforeHistoricFault);
  assert.equal(JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT COUNT(*) AS count FROM sqlite_schema
     WHERE type='trigger' AND name IN (
       '${historicRunFaultTriggerName}', '${historicIntentPreserveTriggerName}'
     )`,
    "--json",
  ]))[0].results[0].count, 0);
  const genuineHistoricIntentRows = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT intent.id, intent.status, intent.error_code, intent.run_id,
            intent.trigger_definition_id,
            intent.trigger_version_id, intent.prompt_version_id,
            intent.memory_snapshot_id, intent.memory_schema_version_id,
            intent.domain_definition_version_id, intent.pack_ref_json,
            intent.evidence_requirements_json, intent.evidence_adapter_refs_json,
            intent.model_profile_json, intent.result_schema_ref_json,
            intent.result_validator_version, intent.quality_policy_ref_json,
            (SELECT COUNT(*) FROM execution_runs WHERE run_intent_id=intent.id) AS run_count,
            (SELECT COUNT(*) FROM evidence_snapshots AS evidence
             JOIN execution_runs AS run ON run.id=evidence.run_id
             WHERE run.run_intent_id=intent.id) AS evidence_count,
            (SELECT COUNT(*) FROM execution_checkpoints
             WHERE run_intent_id=intent.id) AS checkpoint_count
     FROM run_intents AS intent
     WHERE intent.automation_id='${safeClosedLoopId}'
       AND intent.trigger_definition_id='${safeClosedLoopPrimaryTriggerId}'
       AND intent.scheduled_for='${pendingHistoricScheduledFor}'`,
    "--json",
  ]))[0].results;
  assert.equal(genuineHistoricIntentRows.length, 1);
  const genuineHistoricIntent = genuineHistoricIntentRows[0];
  assert.equal(genuineHistoricIntent.status, "pending");
  assert.equal(genuineHistoricIntent.error_code, null);
  assert.equal(genuineHistoricIntent.run_id, null);
  assert.equal(genuineHistoricIntent.trigger_definition_id, preApprovalPins.trigger_definition_id);
  assert.equal(genuineHistoricIntent.trigger_version_id, preApprovalPins.trigger_version_id);
  assert.equal(typeof genuineHistoricIntent.prompt_version_id, "string");
  assert.equal(typeof genuineHistoricIntent.memory_snapshot_id, "string");
  assert.equal(typeof genuineHistoricIntent.memory_schema_version_id, "string");
  assert.equal(typeof genuineHistoricIntent.domain_definition_version_id, "string");
  assert.equal(typeof genuineHistoricIntent.result_validator_version, "string");
  assert.ok(JSON.parse(genuineHistoricIntent.pack_ref_json).implementationDigest);
  assert.ok(Array.isArray(JSON.parse(genuineHistoricIntent.evidence_requirements_json)));
  assert.ok(Array.isArray(JSON.parse(genuineHistoricIntent.evidence_adapter_refs_json)));
  assert.ok(JSON.parse(genuineHistoricIntent.model_profile_json).model);
  const genuineHistoricResultSchemaRef = JSON.parse(genuineHistoricIntent.result_schema_ref_json);
  assert.equal(
    genuineHistoricResultSchemaRef.domainDefinitionVersionId,
    genuineHistoricIntent.domain_definition_version_id,
  );
  assert.ok(Object.hasOwn(genuineHistoricResultSchemaRef, "schema"));
  assert.ok(JSON.parse(genuineHistoricIntent.quality_policy_ref_json).policyDigest);
  assert.equal(genuineHistoricIntent.run_count, 0);
  assert.equal(genuineHistoricIntent.evidence_count, 0);
  assert.equal(genuineHistoricIntent.checkpoint_count, 0);
  const pendingHistoricIntentId = genuineHistoricIntent.id;
  const safePendingHistoricIntentId = pendingHistoricIntentId.replaceAll("'", "''");
  const pendingHistoricPinProjection = `SELECT id, automation_id, trigger_definition_id,
    trigger_version_id, trigger_type, scheduled_for, idempotency_key, status,
    missed_run_policy, payload_json, context_variables_json, prompt_version_id,
    prompt_compiler_version, memory_snapshot_id, memory_schema_version_id,
    memory_schema_version, domain_definition_version_id, domain_definition_version,
    pack_ref_json, evidence_requirements_json, evidence_adapter_refs_json,
    model_profile_json, result_schema_ref_json, result_validator_version,
    quality_policy_ref_json, publication_policy_ref_json, publication_pipeline_ref_json,
    evidence_quality_decision_json, execution_input_json, compiler_base_contract_json,
    compiler_base_fingerprint, compiler_derivation_json, compiler_derivation_fingerprint,
    evidence_items_json, evidence_coverage_json, compiled_prompt, input_hash,
    run_id, error_code, created_at, materialized_at
    FROM run_intents WHERE id='${safePendingHistoricIntentId}'`;
  const pendingHistoricPinsBeforeV2 = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", pendingHistoricPinProjection,
    "--json",
  ]))[0].results;
  assert.equal(pendingHistoricPinsBeforeV2.length, 1);
  assert.equal(pendingHistoricPinsBeforeV2[0].status, "pending");
  assert.equal(pendingHistoricPinsBeforeV2[0].run_id, null);
  assert.equal(pendingHistoricPinsBeforeV2[0].materialized_at, null);
  const pendingHistoricPinnedV1 = pendingHistoricPinsBeforeV2[0];
  const pendingHistoricBeforeV2 = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT intent.status, intent.trigger_version_id,
            (SELECT COUNT(*) FROM execution_runs WHERE run_intent_id=intent.id) AS run_count,
            (SELECT COUNT(*) FROM evidence_snapshots AS evidence
             JOIN execution_runs AS run ON run.id=evidence.run_id
             WHERE run.run_intent_id=intent.id) AS evidence_count,
            (SELECT COUNT(*) FROM execution_checkpoints WHERE run_intent_id=intent.id) AS checkpoint_count
     FROM run_intents AS intent WHERE intent.id='${safePendingHistoricIntentId}'`,
    "--json",
  ]))[0].results[0];
  assert.equal(pendingHistoricBeforeV2.status, "pending");
  assert.equal(pendingHistoricBeforeV2.trigger_version_id, preApprovalPins.trigger_version_id);
  assert.equal(pendingHistoricBeforeV2.run_count, 0);
  assert.equal(pendingHistoricBeforeV2.evidence_count, 0);
  assert.equal(pendingHistoricBeforeV2.checkpoint_count, 0);

  await startServer({ simulator: false });
  const closedLoopTriggersBeforeV2 = await request(`/api/automations/${closedLoopId}/triggers`);
  assert.equal(
    closedLoopTriggersBeforeV2.response.status,
    200,
    JSON.stringify(closedLoopTriggersBeforeV2.body),
  );
  const closedLoopPrimaryTriggerBeforeV2 = closedLoopTriggersBeforeV2.body.items.find(
    (trigger) => trigger.isCompatibilityPrimary,
  );
  assert.ok(closedLoopPrimaryTriggerBeforeV2);
  assert.equal(
    closedLoopPrimaryTriggerBeforeV2.activeVersionId,
    preApprovalPins.trigger_version_id,
  );
  assert.equal(closedLoopPrimaryTriggerBeforeV2.activeVersion.version, 1);

  closedLoopTriggerV2 = await request(`/api/automations/${closedLoopId}/triggers`, {
    method: "PATCH",
    body: JSON.stringify({
      triggerId: closedLoopPrimaryTriggerBeforeV2.id,
      expectedRevision: closedLoopPrimaryTriggerBeforeV2.revision,
      changeReason: "queued v1 intent 이후 active v2 전환",
    }),
  });
  assert.equal(closedLoopTriggerV2.response.status, 200);
  assert.equal(closedLoopTriggerV2.body.activeVersion.version, 2);
  assert.notEqual(closedLoopTriggerV2.body.activeVersionId, preApprovalPins.trigger_version_id);

  const pendingHistoricAfterV2BeforeConsume = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT intent.status, intent.trigger_version_id,
            (SELECT COUNT(*) FROM execution_runs WHERE run_intent_id=intent.id) AS run_count,
            (SELECT COUNT(*) FROM evidence_snapshots AS evidence
             JOIN execution_runs AS run ON run.id=evidence.run_id
             WHERE run.run_intent_id=intent.id) AS evidence_count,
            (SELECT COUNT(*) FROM execution_checkpoints WHERE run_intent_id=intent.id) AS checkpoint_count
     FROM run_intents AS intent WHERE intent.id='${safePendingHistoricIntentId}'`,
    "--json",
  ]))[0].results[0];
  assert.deepEqual(pendingHistoricAfterV2BeforeConsume, pendingHistoricBeforeV2);
  const pendingHistoricPinsAfterV2 = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", pendingHistoricPinProjection,
    "--json",
  ]))[0].results;
  assert.deepEqual(pendingHistoricPinsAfterV2, pendingHistoricPinsBeforeV2);
  await stopServer();
  const historicIntentMaterializationFaultTriggerName =
    "integration_historic_v1_intent_materialization_fault";
  const canonicalTriggerSchemaBeforeMaterializationFault = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    "SELECT name, tbl_name, sql FROM sqlite_schema WHERE type='trigger' ORDER BY name",
    "--json",
  ]))[0].results;
  assert.ok(!canonicalTriggerSchemaBeforeMaterializationFault.some(
    ({ name }) => name === historicIntentMaterializationFaultTriggerName,
  ));
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `CREATE TRIGGER ${historicIntentMaterializationFaultTriggerName}
       BEFORE UPDATE OF status, run_id, materialized_at ON run_intents
       WHEN OLD.id='${safePendingHistoricIntentId}'
         AND OLD.status='pending'
         AND NEW.status='materialized'
         AND NEW.run_id IS NOT NULL
       BEGIN
         SELECT RAISE(IGNORE);
       END;`,
  ]);
  let consumedHistoricIntent;
  try {
    await startServer({ simulator: true });
    consumedHistoricIntent = await request("/internal/executions/consume", {
      method: "POST",
      signal: AbortSignal.timeout(60_000),
    });
  } finally {
    await stopServer();
    wranglerCommand([
      "d1", "execute", "site-creator-d1", "--local", "--config", config,
      "--command", `DROP TRIGGER IF EXISTS ${historicIntentMaterializationFaultTriggerName}`,
    ]);
  }
  assert.equal(consumedHistoricIntent.response.status, 200);
  const canonicalTriggerSchemaAfterMaterializationFault = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    "SELECT name, tbl_name, sql FROM sqlite_schema WHERE type='trigger' ORDER BY name",
    "--json",
  ]))[0].results;
  assert.deepEqual(
    canonicalTriggerSchemaAfterMaterializationFault,
    canonicalTriggerSchemaBeforeMaterializationFault,
  );
  const recoverableHistoricMaterialization = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT intent.status, intent.run_id,
            (SELECT id FROM execution_runs
             WHERE run_intent_id=intent.id LIMIT 1) AS child_run_id,
            (SELECT evidence.id FROM evidence_snapshots AS evidence
             JOIN execution_runs AS run ON run.id=evidence.run_id
             WHERE run.run_intent_id=intent.id LIMIT 1) AS child_evidence_id,
            (SELECT id FROM execution_checkpoints
             WHERE run_intent_id=intent.id LIMIT 1) AS child_checkpoint_id,
            (SELECT COUNT(*) FROM execution_runs WHERE run_intent_id=intent.id) AS run_count,
            (SELECT COUNT(*) FROM evidence_snapshots AS evidence
             JOIN execution_runs AS run ON run.id=evidence.run_id
             WHERE run.run_intent_id=intent.id) AS evidence_count,
            (SELECT COUNT(*) FROM execution_checkpoints WHERE run_intent_id=intent.id) AS checkpoint_count
     FROM run_intents AS intent WHERE intent.id='${safePendingHistoricIntentId}'`,
    "--json",
  ]))[0].results[0];
  assert.equal(recoverableHistoricMaterialization.status, "pending");
  assert.equal(recoverableHistoricMaterialization.run_id, null);
  assert.equal(typeof recoverableHistoricMaterialization.child_run_id, "string");
  assert.equal(typeof recoverableHistoricMaterialization.child_evidence_id, "string");
  assert.equal(typeof recoverableHistoricMaterialization.child_checkpoint_id, "string");
  assert.equal(recoverableHistoricMaterialization.run_count, 1);
  assert.equal(recoverableHistoricMaterialization.evidence_count, 1);
  assert.equal(recoverableHistoricMaterialization.checkpoint_count, 1);
  await startServer({ simulator: true });
  const overlappingRecoveryConsumes = await Promise.all([
    request("/internal/executions/consume", { method: "POST", signal: AbortSignal.timeout(60_000) }),
    request("/internal/executions/consume", { method: "POST", signal: AbortSignal.timeout(60_000) }),
  ]);
  assert.ok(overlappingRecoveryConsumes.every(({ response }) => response.status === 200));
  await stopServer();
  const pendingHistoricMaterialized = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT intent.status, intent.trigger_definition_id, intent.trigger_version_id,
            intent.prompt_version_id, intent.memory_snapshot_id, intent.pack_ref_json,
            intent.context_variables_json, intent.evidence_adapter_refs_json,
            intent.model_profile_json AS intent_model_profile_json,
            run.id AS run_id, run.status AS run_status,
            run.trigger_definition_id AS run_trigger_definition_id,
            run.trigger_version_id AS run_trigger_version_id,
            run.prompt_version_id AS run_prompt_version_id,
            run.memory_snapshot_id AS run_memory_snapshot_id,
            run.pack_id AS run_pack_id, run.pack_version AS run_pack_version,
            run.pack_contract_version AS run_pack_contract_version,
            run.pack_implementation_digest AS run_pack_implementation_digest,
            run.context_variables_json AS run_context_variables_json,
            run.model_profile_json AS run_model_profile_json,
            run.input_json AS run_input_json, run.input_hash AS run_input_hash,
            run.compiled_prompt AS run_compiled_prompt,
            evidence.id AS evidence_id, evidence.items_json AS evidence_items_json,
            evidence.pack_ref_json AS evidence_pack_ref_json,
            checkpoint.id AS checkpoint_id,
            checkpoint.trigger_id AS checkpoint_trigger_definition_id,
            checkpoint.trigger_version_id AS checkpoint_trigger_version_id,
            checkpoint.prompt_version_id AS checkpoint_prompt_version_id,
            checkpoint.prompt_compiler_version AS checkpoint_prompt_compiler_version,
            checkpoint.memory_snapshot_id AS checkpoint_memory_snapshot_id,
            checkpoint.pack_ref_json AS checkpoint_pack_ref_json,
            checkpoint.context_variables_json AS checkpoint_context_variables_json,
            checkpoint.model_profile_json AS checkpoint_model_profile_json,
            checkpoint.evidence_adapter_refs_json AS checkpoint_evidence_adapter_refs_json
     FROM run_intents AS intent
     JOIN execution_runs AS run ON run.run_intent_id=intent.id
     JOIN evidence_snapshots AS evidence ON evidence.run_id=run.id
     JOIN execution_checkpoints AS checkpoint ON checkpoint.run_intent_id=intent.id
     WHERE intent.id='${safePendingHistoricIntentId}'`,
    "--json",
  ]))[0].results[0];
  assert.equal(pendingHistoricMaterialized.status, "materialized");
  assert.equal(pendingHistoricMaterialized.run_status, "succeeded");
  assert.equal(
    pendingHistoricMaterialized.trigger_definition_id,
    pendingHistoricPinnedV1.trigger_definition_id,
  );
  assert.equal(
    pendingHistoricMaterialized.run_trigger_definition_id,
    pendingHistoricPinnedV1.trigger_definition_id,
  );
  assert.equal(
    pendingHistoricMaterialized.checkpoint_trigger_definition_id,
    pendingHistoricPinnedV1.trigger_definition_id,
  );
  assert.equal(pendingHistoricMaterialized.trigger_version_id, pendingHistoricPinnedV1.trigger_version_id);
  assert.equal(pendingHistoricMaterialized.run_trigger_version_id, pendingHistoricPinnedV1.trigger_version_id);
  assert.equal(pendingHistoricMaterialized.checkpoint_trigger_version_id, pendingHistoricPinnedV1.trigger_version_id);
  assert.equal(pendingHistoricMaterialized.prompt_version_id, pendingHistoricPinnedV1.prompt_version_id);
  assert.equal(pendingHistoricMaterialized.run_prompt_version_id, pendingHistoricPinnedV1.prompt_version_id);
  assert.equal(
    pendingHistoricMaterialized.checkpoint_prompt_version_id,
    pendingHistoricPinnedV1.prompt_version_id,
  );
  assert.equal(
    pendingHistoricMaterialized.checkpoint_prompt_compiler_version,
    pendingHistoricPinnedV1.prompt_compiler_version,
  );
  assert.equal(pendingHistoricMaterialized.memory_snapshot_id, pendingHistoricPinnedV1.memory_snapshot_id);
  assert.equal(pendingHistoricMaterialized.run_memory_snapshot_id, pendingHistoricPinnedV1.memory_snapshot_id);
  assert.equal(
    pendingHistoricMaterialized.checkpoint_memory_snapshot_id,
    pendingHistoricPinnedV1.memory_snapshot_id,
  );
  const pendingHistoricPackRef = JSON.parse(pendingHistoricPinnedV1.pack_ref_json);
  assert.deepEqual(JSON.parse(pendingHistoricMaterialized.pack_ref_json), pendingHistoricPackRef);
  assert.deepEqual(
    JSON.parse(pendingHistoricMaterialized.evidence_pack_ref_json),
    pendingHistoricPackRef,
  );
  assert.deepEqual(
    JSON.parse(pendingHistoricMaterialized.checkpoint_pack_ref_json),
    pendingHistoricPackRef,
  );
  assert.deepEqual({
    id: pendingHistoricMaterialized.run_pack_id,
    version: pendingHistoricMaterialized.run_pack_version,
    contractVersion: pendingHistoricMaterialized.run_pack_contract_version,
    implementationDigest: pendingHistoricMaterialized.run_pack_implementation_digest,
  }, pendingHistoricPackRef);
  assert.deepEqual(
    JSON.parse(pendingHistoricMaterialized.context_variables_json),
    JSON.parse(pendingHistoricPinnedV1.context_variables_json),
  );
  assert.deepEqual(
    JSON.parse(pendingHistoricMaterialized.run_context_variables_json),
    JSON.parse(pendingHistoricPinnedV1.context_variables_json),
  );
  assert.deepEqual(
    JSON.parse(pendingHistoricMaterialized.checkpoint_context_variables_json),
    JSON.parse(pendingHistoricPinnedV1.context_variables_json),
  );
  assert.deepEqual(
    JSON.parse(pendingHistoricMaterialized.evidence_adapter_refs_json),
    JSON.parse(pendingHistoricPinnedV1.evidence_adapter_refs_json),
  );
  assert.deepEqual(
    JSON.parse(pendingHistoricMaterialized.checkpoint_evidence_adapter_refs_json),
    JSON.parse(pendingHistoricPinnedV1.evidence_adapter_refs_json),
  );
  const pendingHistoricModelProfile = JSON.parse(pendingHistoricPinnedV1.model_profile_json);
  assert.deepEqual(
    JSON.parse(pendingHistoricMaterialized.intent_model_profile_json),
    pendingHistoricModelProfile,
  );
  assert.deepEqual(
    JSON.parse(pendingHistoricMaterialized.run_model_profile_json),
    pendingHistoricModelProfile,
  );
  assert.deepEqual(
    JSON.parse(pendingHistoricMaterialized.checkpoint_model_profile_json),
    pendingHistoricModelProfile,
  );
  assert.equal(pendingHistoricModelProfile.provider, "simulator");
  assert.equal(pendingHistoricModelProfile.model, "schedio-deterministic-v1");
  assert.deepEqual(
    JSON.parse(pendingHistoricMaterialized.evidence_items_json),
    JSON.parse(pendingHistoricPinnedV1.evidence_items_json),
  );
  assert.deepEqual(
    JSON.parse(pendingHistoricMaterialized.run_input_json),
    JSON.parse(pendingHistoricPinnedV1.execution_input_json),
  );
  assert.equal(pendingHistoricMaterialized.run_input_hash, pendingHistoricPinnedV1.input_hash);
  assert.equal(
    pendingHistoricMaterialized.run_compiled_prompt,
    pendingHistoricPinnedV1.compiled_prompt,
  );
  assert.ok(pendingHistoricMaterialized.run_id);
  assert.ok(pendingHistoricMaterialized.evidence_id);
  assert.ok(pendingHistoricMaterialized.checkpoint_id);
  assert.equal(
    pendingHistoricMaterialized.run_id,
    recoverableHistoricMaterialization.child_run_id,
  );
  assert.equal(
    pendingHistoricMaterialized.evidence_id,
    recoverableHistoricMaterialization.child_evidence_id,
  );
  assert.equal(
    pendingHistoricMaterialized.checkpoint_id,
    recoverableHistoricMaterialization.child_checkpoint_id,
  );

  const recoveredHistoricMaterialization = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT intent.status, intent.run_id,
            (SELECT id FROM execution_runs
             WHERE run_intent_id=intent.id LIMIT 1) AS child_run_id,
            (SELECT evidence.id FROM evidence_snapshots AS evidence
             JOIN execution_runs AS run ON run.id=evidence.run_id
             WHERE run.run_intent_id=intent.id LIMIT 1) AS child_evidence_id,
            (SELECT id FROM execution_checkpoints
             WHERE run_intent_id=intent.id LIMIT 1) AS child_checkpoint_id,
            (SELECT COUNT(*) FROM execution_runs WHERE run_intent_id=intent.id) AS run_count,
            (SELECT COUNT(*) FROM evidence_snapshots AS evidence
             JOIN execution_runs AS run ON run.id=evidence.run_id
             WHERE run.run_intent_id=intent.id) AS evidence_count,
            (SELECT COUNT(*) FROM execution_checkpoints WHERE run_intent_id=intent.id) AS checkpoint_count
     FROM run_intents AS intent WHERE intent.id='${safePendingHistoricIntentId}'`,
    "--json",
  ]))[0].results[0];
  assert.deepEqual(recoveredHistoricMaterialization, {
    status: "materialized",
    run_id: pendingHistoricMaterialized.run_id,
    child_run_id: recoverableHistoricMaterialization.child_run_id,
    child_evidence_id: recoverableHistoricMaterialization.child_evidence_id,
    child_checkpoint_id: recoverableHistoricMaterialization.child_checkpoint_id,
    run_count: 1,
    evidence_count: 1,
    checkpoint_count: 1,
  });
  assert.equal(
    recoveredHistoricMaterialization.run_id,
    recoverableHistoricMaterialization.child_run_id,
  );

  await startServer({ simulator: false });

  const resumedR2Cleanup = await request("/internal/data-lifecycle/process", { method: "POST" });
  assert.equal(resumedR2Cleanup.response.status, 200);
  assert.ok(resumedR2Cleanup.body.succeeded >= 1);
  const resumedR2CleanupState = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT job.status, job.attempts, artifact.raw_output, artifact.raw_output_ref,
            artifact.raw_output_bytes
     FROM data_lifecycle_jobs AS job
     JOIN result_artifacts AS artifact
       ON artifact.id=${sqlLiteral(r2CleanupArtifactId)}
     WHERE job.id=${sqlLiteral(r2CleanupJobId)}`,
    "--json",
  ]))[0].results[0];
  assert.deepEqual(resumedR2CleanupState, {
    status: "succeeded",
    attempts: 2,
    raw_output: null,
    raw_output_ref: null,
    raw_output_bytes: 0,
  });

  const retention = await request("/internal/retention", { method: "POST" });
  assert.equal(retention.response.status, 200);
  assert.ok(retention.body.purgedRawOutputs >= 1);
  const retainedArtifact = await request(`/api/runs/${successfulRun.id}/artifact`);
  assert.equal(retainedArtifact.response.status, 200);
  assert.equal(retainedArtifact.body.rawOutput, undefined);
  assert.ok(retainedArtifact.body.structuredResult.headline);
  const legacyArtifact = await request(`/api/runs/${legacyRunId}/artifact`);
  assert.equal(legacyArtifact.response.status, 200);
  assert.equal(legacyArtifact.body.compatibility.mode, "legacy_unverified");
  assert.equal(legacyArtifact.body.provenance.verification, "legacy_unverified");
  assert.deepEqual(legacyArtifact.body.provenance.trigger.contextVariables, {});
  assert.ok(legacyArtifact.body.provenance.unavailable.includes("checkpoint"));
  assert.equal(legacyArtifact.body.provenance.compiler.version, null);
  assert.ok(legacyArtifact.body.provenance.unavailable.includes("compilerLineage"));
  assert.equal(legacyArtifact.body.validationSummary.citationState, "legacy_numeric");
  assert.equal(legacyArtifact.body.structuredResult.domainData.compatibility, "legacy");
  const legacyArtifactBytes = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", `SELECT structured_result_json FROM result_artifacts WHERE id=${sqlLiteral(legacyArtifactId)}`,
    "--json",
  ]))[0].results[0].structured_result_json;
  assert.equal(legacyArtifactBytes, legacyStructuredResult);
  const scheduledHistoricalArtifact = await request(
    `/api/runs/${pendingHistoricMaterialized.run_id}/artifact`,
  );
  assert.equal(
    scheduledHistoricalArtifact.response.status,
    200,
    JSON.stringify(scheduledHistoricalArtifact.body),
  );
  assert.equal(
    scheduledHistoricalArtifact.body.provenance.trigger.versionId,
    preApprovalPins.trigger_version_id,
  );
  assert.equal(
    scheduledHistoricalArtifact.body.provenance.trigger.scheduledFor,
    pendingHistoricScheduledFor,
  );
  assert.deepEqual(
    scheduledHistoricalArtifact.body.provenance.trigger.contextVariables,
    JSON.parse(pendingHistoricMaterialized.checkpoint_context_variables_json),
  );
  assert.equal(
    scheduledHistoricalArtifact.body.provenance.compiler.version,
    scheduledHistoricalArtifact.body.provenance.compiler.triggerVersion,
  );
  assert.equal(
    scheduledHistoricalArtifact.body.provenance.checkpointId,
    pendingHistoricMaterialized.checkpoint_id,
  );
  assert.notEqual(
    scheduledHistoricalArtifact.body.provenance.prompt.id,
    retainedArtifact.body.provenance.prompt.id,
  );
  assert.notEqual(
    scheduledHistoricalArtifact.body.provenance.memory.snapshotId,
    retainedArtifact.body.provenance.memory.snapshotId,
  );
  assert.notEqual(
    scheduledHistoricalArtifact.body.provenance.evidence.snapshotId,
    retainedArtifact.body.provenance.evidence.snapshotId,
  );
  assert.notDeepEqual(
    scheduledHistoricalArtifact.body.structuredResult,
    retainedArtifact.body.structuredResult,
  );

  const dataInsufficientPolicy = {
    contractVersion: "1.0",
    policyVersion: "v04-data-insufficient-v1",
    defaultMaxAgeMinutes: 60,
    actions: {
      missingRequired: "data_insufficient",
      failedRequired: "data_insufficient",
      staleRequired: "data_insufficient",
      unknownFreshness: "data_insufficient",
      adapterRefMismatch: "fail",
    },
  };
  const failedEvidenceRequirement = {
    id: "required-unavailable-source",
    adapterId: publicHttpAdapterDescriptor.id,
    adapterVersion: publicHttpAdapterDescriptor.version,
    title: "Required unavailable source",
    required: true,
    trustTier: "trusted",
    maxAgeMinutes: 60,
    query: "unavailable evidence",
    config: { url: "https://evidence-quality.invalid/v04.json" },
  };
  const qualityDraft = {
    ...draft,
    name: `Evidence Quality Gate ${Date.now()}`,
    scheduleTriggers: [{ ...draft.scheduleTriggers[0], label: "Quality schedule" }],
    initialMemoryRecords: [],
    domain: {
      kind: "user_defined",
      packId: "generic",
      name: "Evidence quality domain",
      description: "Declarative pre-model evidence-quality policy",
      memorySchemaMode: "schemaless",
      dataRequirements: ["required_external_evidence"],
      evidenceRequirements: [failedEvidenceRequirement],
      evidenceQualityPolicy: dataInsufficientPolicy,
      validationRules: [],
      feedbackMappings: [],
    },
  };
  const invalidQualityPreview = await request("/api/automations/preview", {
    method: "POST",
    body: JSON.stringify({
      ...qualityDraft,
      name: `${qualityDraft.name} invalid`,
      domain: {
        ...qualityDraft.domain,
        evidenceQualityPolicy: {
          ...dataInsufficientPolicy,
          actions: { ...dataInsufficientPolicy.actions, failedRequired: "silently_continue" },
        },
      },
    }),
  });
  assert.equal(invalidQualityPreview.response.status, 400, JSON.stringify(invalidQualityPreview.body));
  assert.equal(invalidQualityPreview.body.error.code, "EVIDENCE_QUALITY_POLICY_INVALID");

  const qualityPreview = await request("/api/automations/preview", {
    method: "POST",
    body: JSON.stringify(qualityDraft),
  });
  const qualityCreated = await createAutomationFromExactPreview(qualityDraft, qualityPreview);
  assert.equal(qualityCreated.response.status, 201, JSON.stringify(qualityCreated.body));
  const qualityAutomationId = qualityCreated.body.automation.id;
  const safeQualityAutomationId = qualityAutomationId.replaceAll("'", "''");
  assert.deepEqual(qualityCreated.body.domainDefinition.evidenceQualityPolicy, dataInsufficientPolicy);

  async function exerciseScheduledQualityDecisionIntegrity({
    sourceScheduledFor,
    fixtureId,
    expectedSourceOutcome,
    alteredDecisionExpression,
    includeExactClone = false,
  }) {
    await stopServer();
    const primaryTrigger = JSON.parse(wranglerCommand([
      "d1", "execute", "site-creator-d1", "--local", "--config", config,
      "--command",
      `SELECT id, active_version_id AS trigger_version_id
       FROM automation_triggers
       WHERE automation_id='${safeQualityAutomationId}'
         AND trigger_type='schedule' AND is_compatibility_primary=1`,
      "--json",
    ]))[0].results[0];
    assert.ok(primaryTrigger?.id);
    wranglerCommand([
      "d1", "execute", "site-creator-d1", "--local", "--config", config,
      "--command",
      `UPDATE automation_triggers
       SET enabled=1, next_run_at=${sqlLiteral(sourceScheduledFor)}
       WHERE id=${sqlLiteral(primaryTrigger.id)};
       UPDATE automations
       SET next_run_at=${sqlLiteral(sourceScheduledFor)},
           legacy_next_run_at=${sqlLiteral(sourceScheduledFor)}
       WHERE id='${safeQualityAutomationId}'`,
    ]);
    await startServer({ simulator: true });
    const dispatch = await request("/internal/scheduler/dispatch", { method: "POST" });
    assert.equal(dispatch.response.status, 200, JSON.stringify(dispatch.body));
    assert.ok(dispatch.body.results.some((result) => (
      result.triggerId === primaryTrigger.id
      && result.scheduledFor === sourceScheduledFor
      && result.runId
    )), JSON.stringify(dispatch.body));
    await stopServer();

    const source = JSON.parse(wranglerCommand([
      "d1", "execute", "site-creator-d1", "--local", "--config", config,
      "--command",
      `SELECT id, trigger_definition_id, trigger_version_id, prompt_version_id,
              memory_snapshot_id, execution_input_json, compiler_base_contract_json,
              model_profile_json,
              compiler_base_fingerprint, evidence_quality_decision_json AS decision
       FROM run_intents
       WHERE automation_id='${safeQualityAutomationId}'
         AND trigger_type='schedule'
         AND scheduled_for=${sqlLiteral(sourceScheduledFor)}`,
      "--json",
    ]))[0].results[0];
    assert.ok(source?.id);
    assert.equal(JSON.parse(source.decision).outcome, expectedSourceOutcome);

    const buildFixtureLineage = (scheduledFor, evidenceSnapshotId) => {
      const helperInput = {
        executionInputJson: source.execution_input_json,
        scheduledFor,
        evidenceSnapshotId,
        triggerDefinitionId: source.trigger_definition_id,
        triggerVersionId: source.trigger_version_id,
        promptVersionId: source.prompt_version_id,
        memorySnapshotId: source.memory_snapshot_id,
        compilerBaseFingerprint: source.compiler_base_fingerprint,
      };
      const rebuilt = rebuildScheduledCompilerLineage(helperInput);
      const independentlyRebuilt = rebuildScheduledCompilerLineage(helperInput);
      assert.deepEqual(independentlyRebuilt, rebuilt);
      assert.equal(rebuilt.compilerBaseFingerprint, source.compiler_base_fingerprint);
      return {
        ...rebuilt,
        modelProfileJson: rebindModelProfileJson(
          source.model_profile_json,
          rebuilt.compiledPrompt,
        ),
      };
    };

    const alteredIntentId = `${fixtureId}-altered`;
    const alteredScheduledFor = new Date(Date.parse(sourceScheduledFor) + 1_000).toISOString();
    const alteredEvidenceSnapshotId = `${fixtureId}-altered-evidence`;
    const alteredLineage = buildFixtureLineage(
      alteredScheduledFor,
      alteredEvidenceSnapshotId,
    );
    wranglerCommand([
      "d1", "execute", "site-creator-d1", "--local", "--config", config,
      "--command",
      cloneRunIntentSql(source.id, alteredIntentId, {
        scheduled_for: sqlLiteral(alteredScheduledFor),
        idempotency_key: sqlLiteral(`schedule:${source.trigger_version_id}:${alteredScheduledFor}`),
        status: sqlLiteral("pending"),
        evidence_quality_decision_json: alteredDecisionExpression,
        execution_input_json: sqlLiteral(alteredLineage.executionInputJson),
        compiler_derivation_json: sqlLiteral(alteredLineage.compilerDerivationJson),
        compiler_derivation_fingerprint: sqlLiteral(
          alteredLineage.compilerDerivationFingerprint,
        ),
        model_profile_json: sqlLiteral(alteredLineage.modelProfileJson),
        compiled_prompt: sqlLiteral(alteredLineage.compiledPrompt),
        input_hash: sqlLiteral(alteredLineage.inputHash),
        error_code: "NULL",
        created_at: sqlLiteral(alteredScheduledFor),
      }),
    ]);

    const exactIntentId = `${fixtureId}-exact`;
    let exactLineage;
    let exactScheduledFor;
    let exactEvidenceSnapshotId;
    if (includeExactClone) {
      exactScheduledFor = new Date(Date.parse(sourceScheduledFor) + 2_000).toISOString();
      exactEvidenceSnapshotId = `${fixtureId}-exact-evidence`;
      exactLineage = buildFixtureLineage(exactScheduledFor, exactEvidenceSnapshotId);
      wranglerCommand([
        "d1", "execute", "site-creator-d1", "--local", "--config", config,
        "--command",
        cloneRunIntentSql(source.id, exactIntentId, {
          scheduled_for: sqlLiteral(exactScheduledFor),
          idempotency_key: sqlLiteral(`schedule:${source.trigger_version_id}:${exactScheduledFor}`),
          status: sqlLiteral("pending"),
          execution_input_json: sqlLiteral(exactLineage.executionInputJson),
          compiler_derivation_json: sqlLiteral(exactLineage.compilerDerivationJson),
          compiler_derivation_fingerprint: sqlLiteral(
            exactLineage.compilerDerivationFingerprint,
          ),
          model_profile_json: sqlLiteral(exactLineage.modelProfileJson),
          compiled_prompt: sqlLiteral(exactLineage.compiledPrompt),
          input_hash: sqlLiteral(exactLineage.inputHash),
          error_code: "NULL",
          created_at: sqlLiteral(exactScheduledFor),
        }),
      ]);
    }

    const expectedFixtureLineage = new Map([
      [alteredIntentId, {
        scheduledFor: alteredScheduledFor,
        evidenceSnapshotId: alteredEvidenceSnapshotId,
        lineage: alteredLineage,
      }],
      ...(includeExactClone ? [[exactIntentId, {
        scheduledFor: exactScheduledFor,
        evidenceSnapshotId: exactEvidenceSnapshotId,
        lineage: exactLineage,
      }]] : []),
    ]);
    const persistedFixtureLineage = JSON.parse(wranglerCommand([
      "d1", "execute", "site-creator-d1", "--local", "--config", config,
      "--command",
      `SELECT id, scheduled_for, compiler_base_contract_json, compiler_base_fingerprint,
              model_profile_json,
              execution_input_json, compiler_derivation_json,
              compiler_derivation_fingerprint, compiled_prompt, input_hash
       FROM run_intents
       WHERE id IN (${[...expectedFixtureLineage.keys()].map(sqlLiteral).join(",")})
       ORDER BY id`,
      "--json",
    ]))[0].results;
    assert.equal(persistedFixtureLineage.length, expectedFixtureLineage.size);
    for (const persisted of persistedFixtureLineage) {
      const expected = expectedFixtureLineage.get(persisted.id);
      assert.ok(expected);
      assert.equal(persisted.scheduled_for, expected.scheduledFor);
      assert.equal(persisted.compiler_base_contract_json, source.compiler_base_contract_json);
      assert.equal(persisted.compiler_base_fingerprint, source.compiler_base_fingerprint);
      assert.equal(persisted.model_profile_json, expected.lineage.modelProfileJson);
      assert.equal(persisted.execution_input_json, expected.lineage.executionInputJson);
      assert.equal(persisted.compiler_derivation_json, expected.lineage.compilerDerivationJson);
      assert.equal(
        persisted.compiler_derivation_fingerprint,
        expected.lineage.compilerDerivationFingerprint,
      );
      assert.equal(persisted.compiled_prompt, expected.lineage.compiledPrompt);
      assert.equal(persisted.input_hash, expected.lineage.inputHash);
      const persistedExecutionInput = JSON.parse(persisted.execution_input_json);
      assert.equal(persistedExecutionInput.variables.scheduledFor, expected.scheduledFor);
      assert.equal(
        persistedExecutionInput.compilerInputContract.trigger.scheduledFor,
        expected.scheduledFor,
      );
      assert.equal(
        persistedExecutionInput.compilerInputContract.evidence.snapshotId,
        expected.evidenceSnapshotId,
      );
      assert.equal(
        persistedExecutionInput.compilerInputFingerprint,
        expected.lineage.compilerInputFingerprint,
      );
    }

    await startServer({ simulator: true });
    const firstConsume = await request("/internal/executions/consume", {
      method: "POST",
      signal: AbortSignal.timeout(60_000),
    });
    assert.equal(firstConsume.response.status, 200, JSON.stringify(firstConsume.body));
    const secondConsume = await request("/internal/executions/consume", {
      method: "POST",
      signal: AbortSignal.timeout(60_000),
    });
    assert.equal(secondConsume.response.status, 200, JSON.stringify(secondConsume.body));
    await stopServer();

    const quarantined = JSON.parse(wranglerCommand([
      "d1", "execute", "site-creator-d1", "--local", "--config", config,
      "--command",
      `SELECT intent.status, intent.error_code, intent.run_id,
              (SELECT COUNT(*) FROM execution_runs WHERE run_intent_id=intent.id) AS run_count,
              (SELECT COUNT(*) FROM evidence_snapshots AS snapshot
               JOIN execution_runs AS run ON run.id=snapshot.run_id
               WHERE run.run_intent_id=intent.id) AS snapshot_count,
              (SELECT COUNT(*) FROM execution_checkpoints WHERE run_intent_id=intent.id) AS checkpoint_count,
              (SELECT COUNT(*) FROM result_artifacts AS artifact
               JOIN execution_runs AS run ON run.id=artifact.run_id
               WHERE run.run_intent_id=intent.id) AS artifact_count,
              (SELECT COUNT(*) FROM execution_runs AS run
               WHERE run.run_intent_id=intent.id
                 AND (run.provider IS NOT NULL OR run.model IS NOT NULL OR run.usage_json IS NOT NULL)) AS provider_model_usage_count,
              (SELECT COUNT(*) FROM operation_events
               WHERE event_type='run_intent_materialization_failed'
                 AND json_extract(metadata_json, '$.intentId')=intent.id) AS audit_count
       FROM run_intents AS intent WHERE intent.id=${sqlLiteral(alteredIntentId)}`,
      "--json",
    ]))[0].results[0];
    assert.deepEqual(quarantined, {
      status: "failed",
      error_code: "EVIDENCE_QUALITY_DECISION_INTEGRITY_FAILED",
      run_id: null,
      run_count: 0,
      snapshot_count: 0,
      checkpoint_count: 0,
      artifact_count: 0,
      provider_model_usage_count: 0,
      audit_count: 1,
    });

    if (includeExactClone) {
      const exactClone = JSON.parse(wranglerCommand([
        "d1", "execute", "site-creator-d1", "--local", "--config", config,
        "--command",
        `SELECT intent.status, intent.error_code,
                intent.evidence_quality_decision_json AS intent_decision,
                source.evidence_quality_decision_json AS source_decision,
                snapshot.id AS exact_snapshot_id,
                source_snapshot.id AS source_snapshot_id,
                snapshot.items_json AS exact_items,
                source_snapshot.items_json AS source_items,
                checkpoint.evidence_quality_decision_json AS checkpoint_decision
         FROM run_intents AS intent
         JOIN execution_runs AS run ON run.run_intent_id=intent.id
         JOIN evidence_snapshots AS snapshot ON snapshot.run_id=run.id
         JOIN execution_checkpoints AS checkpoint ON checkpoint.run_intent_id=intent.id
         JOIN run_intents AS source ON source.id=${sqlLiteral(source.id)}
         JOIN execution_runs AS source_run ON source_run.run_intent_id=source.id
         JOIN evidence_snapshots AS source_snapshot ON source_snapshot.run_id=source_run.id
         WHERE intent.id=${sqlLiteral(exactIntentId)}`,
        "--json",
      ]))[0].results[0];
      assert.equal(exactClone.status, "materialized");
      assert.equal(exactClone.error_code, null);
      assert.equal(exactClone.intent_decision, exactClone.source_decision);
      assert.equal(exactClone.intent_decision, exactClone.checkpoint_decision);
      assert.equal(exactClone.exact_snapshot_id, exactEvidenceSnapshotId);
      assert.notEqual(exactClone.exact_snapshot_id, exactClone.source_snapshot_id);
      assert.equal(exactClone.exact_items, exactClone.source_items);
    }
    await startServer({ simulator: true });
  }

  const dataInsufficientRun = await request(`/api/automations/${qualityAutomationId}/runs`, {
    method: "POST",
    body: JSON.stringify({ variables: { phase: "quality-v1" } }),
    signal: AbortSignal.timeout(30_000),
  });
  assert.equal(dataInsufficientRun.response.status, 201, JSON.stringify(dataInsufficientRun.body));
  assert.equal(dataInsufficientRun.body.status, "review_required");
  assert.equal(dataInsufficientRun.body.evidenceQualityDecision.outcome, "data_insufficient");
  assert.equal(dataInsufficientRun.body.qualityPolicyRef.policyVersion, "v04-data-insufficient-v1");
  assert.equal(dataInsufficientRun.body.provider, undefined);
  assert.equal(dataInsufficientRun.body.model, undefined);
  assert.equal(dataInsufficientRun.body.usage, undefined);
  assert.equal(dataInsufficientRun.body.artifact.rendererVersion, "evidence-quality-data-insufficient-v1");
  assert.match(dataInsufficientRun.body.artifact.structuredResult.headline, /insufficient/i);
  const safeDataInsufficientRunId = dataInsufficientRun.body.id.replaceAll("'", "''");
  const dataInsufficientLineage = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT intent.id AS intent_id,
            intent.quality_policy_ref_json AS intent_ref,
            intent.evidence_quality_decision_json AS intent_decision,
            run.quality_policy_ref_json AS run_ref,
            run.evidence_quality_decision_json AS run_decision,
            run.provider, run.model, run.usage_json,
            snapshot.evidence_quality_decision_json AS snapshot_decision,
            snapshot.items_json AS snapshot_items,
            checkpoint.quality_policy_ref_json AS checkpoint_ref,
            checkpoint.evidence_quality_decision_json AS checkpoint_decision,
            artifact.structured_result_json AS artifact_result
     FROM execution_runs AS run
     JOIN run_intents AS intent ON intent.id=run.run_intent_id
     JOIN evidence_snapshots AS snapshot ON snapshot.run_id=run.id
     JOIN execution_checkpoints AS checkpoint ON checkpoint.run_id=run.id
     JOIN result_artifacts AS artifact ON artifact.run_id=run.id
     WHERE run.id='${safeDataInsufficientRunId}'`,
    "--json",
  ]))[0].results[0];
  assert.equal(dataInsufficientLineage.intent_ref, dataInsufficientLineage.run_ref);
  assert.equal(dataInsufficientLineage.intent_ref, dataInsufficientLineage.checkpoint_ref);
  assert.equal(dataInsufficientLineage.intent_decision, dataInsufficientLineage.run_decision);
  assert.equal(dataInsufficientLineage.intent_decision, dataInsufficientLineage.snapshot_decision);
  assert.equal(dataInsufficientLineage.intent_decision, dataInsufficientLineage.checkpoint_decision);
  assert.equal(dataInsufficientLineage.provider, null);
  assert.equal(dataInsufficientLineage.model, null);
  assert.equal(dataInsufficientLineage.usage_json, null);
  const sourceQualityIntentId = dataInsufficientLineage.intent_id;
  const forgedDigest = `sha256:${"0".repeat(64)}`;
  const forgedEvaluator = "schedio-evidence-quality-evaluator-forged";
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneRunIntentSql(sourceQualityIntentId, "v04-forged-digest", {
      idempotency_key: sqlLiteral("v04-forged-digest"),
      quality_policy_ref_json: `json_set(quality_policy_ref_json, '$.policyDigest', ${sqlLiteral(forgedDigest)})`,
    }),
  ]), /quality lineage is invalid/i);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneRunIntentSql(sourceQualityIntentId, "v04-forged-evaluator", {
      idempotency_key: sqlLiteral("v04-forged-evaluator"),
      quality_policy_ref_json: `json_set(quality_policy_ref_json, '$.evaluatorVersion', ${sqlLiteral(forgedEvaluator)})`,
    }),
  ]), /quality lineage is invalid/i);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneRunIntentSql(sourceQualityIntentId, "v04-forged-self-consistent", {
      idempotency_key: sqlLiteral("v04-forged-self-consistent"),
      quality_policy_ref_json: `json_set(json_set(quality_policy_ref_json, '$.policyDigest', ${sqlLiteral(forgedDigest)}), '$.evaluatorVersion', ${sqlLiteral(forgedEvaluator)})`,
      evidence_quality_decision_json: `json_set(json_set(evidence_quality_decision_json, '$.policyRef.policyDigest', ${sqlLiteral(forgedDigest)}), '$.policyRef.evaluatorVersion', ${sqlLiteral(forgedEvaluator)})`,
    }),
  ]), /quality lineage is invalid/i);
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneRunIntentSql(sourceQualityIntentId, "v04-valid-exact-lineage", {
      idempotency_key: sqlLiteral("v04-valid-exact-lineage"),
      status: sqlLiteral("failed"),
      error_code: sqlLiteral("INTEGRATION_EXACT_LINEAGE_FIXTURE"),
    }),
  ]);
  const exactIdentity = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT intent.quality_policy_ref_json AS intent_ref,
            domain.evidence_quality_policy_digest AS stored_digest,
            domain.evidence_quality_evaluator_version AS stored_evaluator
     FROM run_intents AS intent
     JOIN domain_definition_versions AS domain ON domain.id=intent.domain_definition_version_id
     WHERE intent.id='v04-valid-exact-lineage'`,
    "--json",
  ]))[0].results[0];
  const exactIdentityRef = JSON.parse(exactIdentity.intent_ref);
  assert.equal(exactIdentityRef.policyDigest, exactIdentity.stored_digest);
  assert.equal(exactIdentityRef.evaluatorVersion, exactIdentity.stored_evaluator);

  await exerciseScheduledQualityDecisionIntegrity({
    sourceScheduledFor: "2001-04-01T00:00:00.000Z",
    fixtureId: "v04-r2-data-insufficient-to-pass",
    expectedSourceOutcome: "data_insufficient",
    alteredDecisionExpression: "json_set(evidence_quality_decision_json, '$.outcome', 'pass', '$.violations', json('[]'))",
    includeExactClone: true,
  });

  let qualityWorkspace = (await request(`/api/automations/${qualityAutomationId}`)).body;
  const failPolicy = {
    ...dataInsufficientPolicy,
    policyVersion: "v04-fail-v2",
    actions: { ...dataInsufficientPolicy.actions, failedRequired: "fail" },
  };
  const failPolicyPreview = await request(`/api/automations/${qualityAutomationId}/domain`, {
    method: "POST",
    body: JSON.stringify({
      expectedRevision: qualityWorkspace.automation.revision,
      expectedMemoryVersion: qualityWorkspace.automation.memoryVersion,
      expectedSchemaVersion: qualityWorkspace.automation.memorySchemaVersion,
      kind: "user_defined",
      packId: "generic",
      name: qualityWorkspace.domainDefinition.name,
      description: qualityWorkspace.domainDefinition.description,
      memorySchemaMode: qualityWorkspace.memorySchema.mode,
      memorySchema: qualityWorkspace.memorySchema.schema,
      reportSchema: qualityWorkspace.domainDefinition.reportSchema,
      promptFragment: qualityWorkspace.domainDefinition.promptFragment,
      dataRequirements: qualityWorkspace.domainDefinition.dataRequirements,
      evidenceRequirements: qualityWorkspace.domainDefinition.evidenceRequirements,
      evidenceQualityPolicy: failPolicy,
      validationRules: qualityWorkspace.domainDefinition.validationRules,
      migrationOperations: [],
      changeReason: "Quality policy v2 fail action",
    }),
  });
  assert.equal(failPolicyPreview.response.status, 201, JSON.stringify(failPolicyPreview.body));
  assert.deepEqual(failPolicyPreview.body.proposedDomainDefinition.evidenceQualityPolicy, failPolicy);
  assert.equal(
    (await request(`/api/automations/${qualityAutomationId}`)).body.domainDefinition.version,
    1,
    "Domain policy preview must not mutate the active version before approval",
  );
  const failPolicyApproved = await request(
    `/api/automations/${qualityAutomationId}/memory-mutations/${failPolicyPreview.body.id}/approve`,
    { method: "POST" },
  );
  assert.equal(failPolicyApproved.response.status, 200, JSON.stringify(failPolicyApproved.body));
  qualityWorkspace = (await request(`/api/automations/${qualityAutomationId}`)).body;
  assert.equal(qualityWorkspace.domainDefinition.version, 2);
  assert.deepEqual(qualityWorkspace.domainDefinition.evidenceQualityPolicy, failPolicy);

  const qualityFailedRun = await request(`/api/automations/${qualityAutomationId}/runs`, {
    method: "POST",
    body: JSON.stringify({ variables: { phase: "quality-v2" } }),
    signal: AbortSignal.timeout(30_000),
  });
  assert.equal(qualityFailedRun.response.status, 201, JSON.stringify(qualityFailedRun.body));
  assert.equal(qualityFailedRun.body.status, "failed");
  assert.equal(qualityFailedRun.body.errorStage, "evidence_quality");
  assert.equal(qualityFailedRun.body.errorCode, "EVIDENCE_QUALITY_GATE_FAILED");
  assert.equal(qualityFailedRun.body.evidenceQualityDecision.outcome, "fail");
  assert.equal(qualityFailedRun.body.qualityPolicyRef.policyVersion, "v04-fail-v2");
  assert.equal(qualityFailedRun.body.artifact, undefined);
  assert.equal(qualityFailedRun.body.provider, undefined);
  assert.equal(qualityFailedRun.body.model, undefined);
  assert.equal(qualityFailedRun.body.usage, undefined);

  await exerciseScheduledQualityDecisionIntegrity({
    sourceScheduledFor: "2001-04-02T00:00:00.000Z",
    fixtureId: "v04-r2-fail-to-pass",
    expectedSourceOutcome: "fail",
    alteredDecisionExpression: "json_set(evidence_quality_decision_json, '$.outcome', 'pass', '$.violations', json('[]'))",
  });

  const backfilledPolicies = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN evidence_quality_policy_json IS NOT NULL
                     AND json_extract(evidence_quality_policy_json, '$.contractVersion')='1.0'
                     THEN 1 ELSE 0 END) AS valid
     FROM domain_definition_versions`,
    "--json",
  ]))[0].results[0];
  assert.equal(backfilledPolicies.valid, backfilledPolicies.total);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE domain_definition_versions SET evidence_quality_policy_json='{}'
     WHERE automation_id='${safeQualityAutomationId}' AND version=1`,
  ]), /immutable/i);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE domain_definition_versions
     SET evidence_quality_policy_digest='${forgedDigest}'
     WHERE automation_id='${safeQualityAutomationId}' AND version=1`,
  ]), /identity is immutable/i);

  let failed;
  await stopServer();
  await startServer({ simulator: true });

  const passPolicy = {
    ...dataInsufficientPolicy,
    policyVersion: "v04-pass-v3",
    actions: {
      missingRequired: "fail",
      failedRequired: "fail",
      staleRequired: "fail",
      unknownFreshness: "fail",
      adapterRefMismatch: "fail",
    },
  };
  const runtimeRequirement = {
    id: "required-runtime-context",
    adapterId: runtimeAdapterDescriptor.id,
    adapterVersion: runtimeAdapterDescriptor.version,
    title: "Required runtime context",
    required: true,
    trustTier: "primary",
    query: "runtime context",
    config: {},
  };
  const passPolicyPreview = await request(`/api/automations/${qualityAutomationId}/domain`, {
    method: "POST",
    body: JSON.stringify({
      expectedRevision: qualityWorkspace.automation.revision,
      expectedMemoryVersion: qualityWorkspace.automation.memoryVersion,
      expectedSchemaVersion: qualityWorkspace.automation.memorySchemaVersion,
      kind: "user_defined",
      packId: "generic",
      name: qualityWorkspace.domainDefinition.name,
      description: qualityWorkspace.domainDefinition.description,
      memorySchemaMode: qualityWorkspace.memorySchema.mode,
      memorySchema: qualityWorkspace.memorySchema.schema,
      reportSchema: qualityWorkspace.domainDefinition.reportSchema,
      promptFragment: qualityWorkspace.domainDefinition.promptFragment,
      dataRequirements: ["required_runtime_context"],
      evidenceRequirements: [runtimeRequirement],
      evidenceQualityPolicy: passPolicy,
      validationRules: qualityWorkspace.domainDefinition.validationRules,
      migrationOperations: [],
      changeReason: "Quality policy v3 pass action",
    }),
  });
  assert.equal(passPolicyPreview.response.status, 201, JSON.stringify(passPolicyPreview.body));
  const passPolicyApproved = await request(
    `/api/automations/${qualityAutomationId}/memory-mutations/${passPolicyPreview.body.id}/approve`,
    { method: "POST" },
  );
  assert.equal(passPolicyApproved.response.status, 200, JSON.stringify(passPolicyApproved.body));
  qualityWorkspace = (await request(`/api/automations/${qualityAutomationId}`)).body;
  assert.equal(qualityWorkspace.domainDefinition.version, 3);

  const qualityPassRun = await request(`/api/automations/${qualityAutomationId}/runs`, {
    method: "POST",
    body: JSON.stringify({ variables: { phase: "quality-v3" } }),
  });
  assert.equal(qualityPassRun.response.status, 201, JSON.stringify(qualityPassRun.body));
  assert.equal(qualityPassRun.body.status, "succeeded");
  assert.equal(qualityPassRun.body.evidenceQualityDecision.outcome, "pass");
  assert.equal(qualityPassRun.body.qualityPolicyRef.policyVersion, "v04-pass-v3");
  assert.equal(qualityPassRun.body.provider, "simulator");
  assert.notEqual(qualityPassRun.body.qualityPolicyRef.policyDigest, dataInsufficientRun.body.qualityPolicyRef.policyDigest);
  const qualityPassArtifact = await request(`/api/runs/${qualityPassRun.body.id}/artifact`);
  assert.equal(qualityPassArtifact.response.status, 200, JSON.stringify(qualityPassArtifact.body));
  assert.equal(qualityPassArtifact.body.structuredResult.sources.length, 1);
  const projectedSource = qualityPassArtifact.body.structuredResult.sources[0];
  const pinnedEvidence = qualityPassArtifact.body.evidenceItems.find((item) => (
    item.evidenceId === projectedSource.evidenceId
  ));
  assert.ok(pinnedEvidence);
  const pinnedEvidenceSnapshot = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT items_json FROM evidence_snapshots WHERE id=${sqlLiteral(qualityPassRun.body.evidenceSnapshotId)}`,
    "--json",
  ]))[0].results[0];
  const pinnedSnapshotItem = JSON.parse(pinnedEvidenceSnapshot.items_json).find((item) => (
    item.id === projectedSource.evidenceId
  ));
  assert.ok(pinnedSnapshotItem);
  assert.equal(projectedSource.url, pinnedSnapshotItem.sourceUrl ?? null);
  assert.equal(projectedSource.sourceRef, pinnedSnapshotItem.sourceRef ?? null);
  assert.equal(projectedSource.publisher, pinnedSnapshotItem.publisher ?? null);
  assert.equal(projectedSource.publishedAt, pinnedSnapshotItem.publishedAt ?? null);
  assert.equal(projectedSource.capturedAt, pinnedSnapshotItem.capturedAt);
  assert.equal(projectedSource.freshness, pinnedSnapshotItem.freshness ?? "unknown");
  assert.equal(pinnedEvidence.source, pinnedSnapshotItem.sourceUrl ?? pinnedSnapshotItem.sourceRef ?? null);
  assert.equal(projectedSource.fetchStatus, "succeeded");
  assert.equal(qualityPassArtifact.body.validationSummary.citationState, "measured");

  await exerciseScheduledQualityDecisionIntegrity({
    sourceScheduledFor: "2001-04-03T00:00:00.000Z",
    fixtureId: "v04-r2-pass-to-blocked",
    expectedSourceOutcome: "pass",
    alteredDecisionExpression: `json_set(
      evidence_quality_decision_json,
      '$.outcome', 'fail',
      '$.violations', json('[{"code":"REQUIRED_EVIDENCE_MISSING","action":"fail","requirementId":"required-runtime-context","evidenceItemIds":[]}]')
    )`,
  });

  const dataInsufficientReplay = await request(`/api/runs/${dataInsufficientRun.body.id}/replay`, {
    method: "POST",
    body: JSON.stringify({ mode: "same_evidence", name: "V04 pinned same-evidence replay" }),
  });
  assert.equal(dataInsufficientReplay.response.status, 201, JSON.stringify(dataInsufficientReplay.body));
  assert.equal(dataInsufficientReplay.body.run.status, "review_required");
  assert.deepEqual(dataInsufficientReplay.body.run.qualityPolicyRef, dataInsufficientRun.body.qualityPolicyRef);
  assert.deepEqual(dataInsufficientReplay.body.run.evidenceQualityDecision, dataInsufficientRun.body.evidenceQualityDecision);
  assert.equal(dataInsufficientReplay.body.run.provider, undefined);
  assert.equal(dataInsufficientReplay.body.run.model, undefined);
  const safeDataInsufficientReplayId = dataInsufficientReplay.body.run.id.replaceAll("'", "''");
  const replayLineage = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT run.quality_policy_ref_json AS run_ref,
            run.evidence_quality_decision_json AS run_decision,
            snapshot.items_json AS snapshot_items,
            checkpoint.quality_policy_ref_json AS checkpoint_ref,
            checkpoint.evidence_quality_decision_json AS checkpoint_decision
     FROM execution_runs AS run
     JOIN evidence_snapshots AS snapshot ON snapshot.run_id=run.id
     JOIN execution_checkpoints AS checkpoint ON checkpoint.run_id=run.id
     WHERE run.id='${safeDataInsufficientReplayId}'`,
    "--json",
  ]))[0].results[0];
  assert.equal(replayLineage.run_ref, dataInsufficientLineage.run_ref);
  assert.equal(replayLineage.run_ref, replayLineage.checkpoint_ref);
  assert.equal(replayLineage.run_decision, dataInsufficientLineage.run_decision);
  assert.equal(replayLineage.run_decision, replayLineage.checkpoint_decision);
  assert.equal(replayLineage.snapshot_items, dataInsufficientLineage.snapshot_items);

  const dataInsufficientRefresh = await request(`/api/runs/${dataInsufficientRun.body.id}/replay`, {
    method: "POST",
    body: JSON.stringify({ mode: "refresh_evidence", name: "V04 explicit evidence refresh" }),
    signal: AbortSignal.timeout(30_000),
  });
  assert.equal(dataInsufficientRefresh.response.status, 201, JSON.stringify(dataInsufficientRefresh.body));
  assert.equal(dataInsufficientRefresh.body.run.status, "review_required");
  assert.deepEqual(dataInsufficientRefresh.body.run.qualityPolicyRef, dataInsufficientRun.body.qualityPolicyRef);
  assert.equal(dataInsufficientRefresh.body.run.evidenceQualityDecision.outcome, "data_insufficient");
  assert.equal(dataInsufficientRefresh.body.run.provider, undefined);
  assert.equal(dataInsufficientRefresh.body.run.model, undefined);

  await stopServer();
  await startServer({ simulator: false });
  failed = await request(`/api/automations/${automationId}/runs`, {
    method: "POST",
    body: JSON.stringify({}),
  });
  assert.equal(failed.response.status, 201);
  assert.equal(failed.body.status, "failed");
  assert.equal(failed.body.errorCode, "MODEL_CREDENTIALS_MISSING");
  assert.equal(failed.body.retryable, false);

  const failedDashboard = await request(dashboardPath(automationId));
  workspace = failedDashboard.body.selected;
  const attention = failedDashboard.body.attentionItems.find(
    (item) => item.runId === failed.body.id,
  );
  assert.ok(attention);
  assert.equal(attention.errorStage, "model");
  assert.ok(attention.recoveryAction);

  const readiness = await request("/api/health/ready");
  assert.equal(readiness.response.status, 503);
  assert.equal(readiness.body.checks.model, "missing");

  await stopServer();
  await startServer({ simulator: true });
  const retried = await request(`/api/runs/${failed.body.id}/retry`, {
    method: "POST",
    body: JSON.stringify({}),
  });
  assert.equal(retried.response.status, 201);
  assert.equal(retried.body.status, "failed");
  assert.equal(retried.body.errorCode, "MODEL_CREDENTIALS_MISSING");
  assert.equal(retried.body.retryable, false);
  assert.equal(retried.body.trigger, "retry");
  assert.equal(retried.body.parentRunId, failed.body.id);
  assert.notEqual(retried.body.id, failed.body.id);
  await stopServer();
  const safePrimaryTriggerId = scheduleTrigger.id.replaceAll("'", "''");
  const safeNonPrimaryVersionId = nonPrimaryChanged.body.activeVersionId.replaceAll("'", "''");
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE automation_triggers SET active_version_id='${safeNonPrimaryVersionId}' WHERE id='${safePrimaryTriggerId}'`,
  ]), /belongs to another trigger/);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE automation_triggers SET active_version_id=NULL WHERE id='${safePrimaryTriggerId}'`,
  ]), /active version is required/);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE automation_triggers SET active_version_id='missing-version-pointer' WHERE id='${safePrimaryTriggerId}'`,
  ]), /FOREIGN KEY constraint failed/i);
  const safePreApprovalIntentId = preApprovalPins.id.replaceAll("'", "''");
  const safePreApprovalRunId = preApprovalPins.run_id.replaceAll("'", "''");
  const safePreApprovalCheckpointId = preApprovalPins.checkpoint_id.replaceAll("'", "''");
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE run_intents SET prompt_version_id='missing-prompt-version'
     WHERE id='${safePreApprovalIntentId}'`,
  ]), /pinned inputs are immutable/);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE execution_runs SET trigger_version_id='${safeNonPrimaryVersionId}'
     WHERE id='${safePreApprovalRunId}'`,
  ]), /execution run pinned inputs are immutable/);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE execution_checkpoints SET trigger_version_id='${safeNonPrimaryVersionId}'
     WHERE id='${safePreApprovalCheckpointId}'`,
  ]), /execution checkpoints are immutable/);
  const safePreApprovalTriggerVersionId = preApprovalPins.trigger_version_id.replaceAll("'", "''");
  assert.equal(closedLoopTriggerV2.body.activeVersionId === preApprovalPins.trigger_version_id, false);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneRunIntentSql(preApprovalPins.id, "invalid-historic-active-intent", {
      scheduled_for: sqlLiteral("1998-01-01T00:00:00.000Z"),
      idempotency_key: sqlLiteral(`schedule:${safePreApprovalTriggerVersionId}:1998-01-01T00:00:00.000Z`),
    }),
  ]), /active pinned lineage is invalid/);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneRunIntentSql(preApprovalPins.id, "invalid-null-trigger-version-intent", {
      trigger_version_id: "NULL",
      scheduled_for: sqlLiteral("1998-01-02T00:00:00.000Z"),
      idempotency_key: sqlLiteral("schedule:null:1998-01-02T00:00:00.000Z"),
    }),
  ]), /pinned inputs are required/);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneRunIntentSql(preApprovalPins.id, "invalid-missing-trigger-version-intent", {
      trigger_version_id: sqlLiteral("missing-trigger-version"),
      scheduled_for: sqlLiteral("1998-01-03T00:00:00.000Z"),
      idempotency_key: sqlLiteral("schedule:missing-trigger-version:1998-01-03T00:00:00.000Z"),
    }),
  ]), /active pinned lineage is invalid|FOREIGN KEY constraint failed/i);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneRunIntentSql(preApprovalPins.id, "invalid-cross-automation-intent", {
      automation_id: sqlLiteral(safeAutomationId),
      scheduled_for: sqlLiteral("1998-01-04T00:00:00.000Z"),
      idempotency_key: sqlLiteral(`schedule:${safePreApprovalTriggerVersionId}:1998-01-04T00:00:00.000Z`),
    }),
  ]), /PUBLICATION_EVALUATOR_AUTHORITY_MISMATCH/);
  for (const field of [
    "run_intent_id",
    "trigger_definition_id",
    "trigger_version_id",
    "scheduled_for",
    "evidence_snapshot_id",
    "checkpoint_id",
    "model_profile_json",
    "quality_policy_ref_json",
    "evidence_quality_decision_json",
    "context_variables_json",
    "input_json",
  ]) {
    assert.match(wranglerFailure([
      "d1", "execute", "site-creator-d1", "--local", "--config", config,
      "--command",
      cloneExecutionRunSql(preApprovalPins.run_id, `invalid-null-run-${field}`, {
        [field]: "NULL",
      }),
    ]), /scheduled execution run intent lineage is invalid|NOT NULL constraint failed/i, field);
  }
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneExecutionRunSql(preApprovalPins.run_id, "invalid-cross-trigger-run", {
      trigger_definition_id: sqlLiteral(safePrimaryTriggerId),
      trigger_version_id: sqlLiteral(safeNonPrimaryVersionId),
    }),
  ]), /scheduled execution run intent lineage is invalid/);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneExecutionRunSql(preApprovalPins.run_id, "invalid-cross-automation-run", {
      automation_id: sqlLiteral(safeAutomationId),
    }),
  ]), /scheduled execution run intent lineage is invalid|PUBLICATION_PIPELINE_RUN_DOMAIN_INVALID/);
  for (const field of [
    "run_intent_id",
    "trigger_id",
    "trigger_version_id",
    "scheduled_for",
    "context_variables_json",
    "prompt_version_id",
    "prompt_compiler_version",
    "memory_snapshot_id",
    "memory_schema_version",
    "domain_definition_version",
    "pack_ref_json",
    "evidence_requirements_json",
    "evidence_adapter_refs_json",
    "evidence_snapshot_id",
    "result_validator_version",
    "model",
    "model_profile_json",
    "result_schema_ref_json",
    "quality_policy_ref_json",
    "evidence_quality_decision_json",
  ]) {
    assert.match(wranglerFailure([
      "d1", "execute", "site-creator-d1", "--local", "--config", config,
      "--command",
      cloneCheckpointSql(preApprovalPins.checkpoint_id, `invalid-null-checkpoint-${field}`, {
        [field]: "NULL",
      }),
    ]), /scheduled checkpoint intent lineage is invalid|execution checkpoint quality lineage is invalid|PUBLICATION_PIPELINE_CHECKPOINT_(?:INVALID|PARENT_MISMATCH|INTENT_MISMATCH)|NOT NULL constraint failed/i, field);
  }
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneCheckpointSql(preApprovalPins.checkpoint_id, "invalid-cross-trigger-checkpoint", {
      trigger_id: sqlLiteral(safePrimaryTriggerId),
      trigger_version_id: sqlLiteral(safeNonPrimaryVersionId),
    }),
  ]), /scheduled checkpoint intent lineage is invalid|execution checkpoint quality lineage is invalid|PUBLICATION_PIPELINE_CHECKPOINT_(?:INVALID|PARENT_MISMATCH|INTENT_MISMATCH)/);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneCheckpointSql(preApprovalPins.checkpoint_id, "invalid-cross-automation-checkpoint", {
      automation_id: sqlLiteral(safeAutomationId),
    }),
  ]), /scheduled checkpoint intent lineage is invalid|execution checkpoint quality lineage is invalid|PUBLICATION_PIPELINE_CHECKPOINT_(?:INVALID|PARENT_MISMATCH|INTENT_MISMATCH)/);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneRunIntentSql(preApprovalPins.id, "invalid-cross-trigger-intent", {
      trigger_version_id: sqlLiteral(safeNonPrimaryVersionId),
      scheduled_for: sqlLiteral("1999-01-01T00:00:00.000Z"),
      idempotency_key: sqlLiteral(
        `schedule:${safeNonPrimaryVersionId}:1999-01-01T00:00:00.000Z`,
      ),
    }),
  ]), /pinned lineage is invalid/);
  const safeFailedRunId = failed.body.id.replaceAll("'", "''");
  const resolvedAttention = JSON.parse(wranglerCommand([
    "d1",
    "execute",
    "site-creator-d1",
    "--local",
    "--config",
    config,
    "--command",
    `SELECT status FROM attention_items WHERE run_id='${safeFailedRunId}'`,
    "--json",
  ]));
  assert.ok(resolvedAttention[0].results.every(
    (item) => item.status === "resolved",
  ));

  wranglerCommand([
    "d1",
    "execute",
    "site-creator-d1",
    "--local",
    "--config",
    config,
    "--command",
    `UPDATE automation_triggers
       SET next_run_at='2000-01-01T00:00:00.000Z'
     WHERE id IN (${dueTriggerIds});
     UPDATE automation_triggers
       SET next_run_at='2000-01-02T00:00:00.000Z'
     WHERE automation_id='${safeClosedLoopId}' AND is_compatibility_primary=1;
     UPDATE automations SET next_run_at='2000-01-01T00:00:00.000Z'
     WHERE id='${safeAutomationId}';
     UPDATE automations SET next_run_at='2000-01-02T00:00:00.000Z'
     WHERE id='${safeClosedLoopId}'`,
  ]);
  await startServer({ simulator: true });
  const dispatches = await Promise.all([
    request("/internal/scheduler/dispatch", { method: "POST" }),
    request("/internal/scheduler/dispatch", { method: "POST" }),
  ]);
  assert.ok(dispatches.every(({ response }) => response.status === 200));
  const runPage = await request(`/api/automations/${automationId}/runs`);
  const scheduledRuns = runPage.body.runs.filter(
    (run) => run.trigger === "scheduled"
      && run.scheduledFor === "2000-01-01T00:00:00.000Z",
  );
  assert.equal(scheduledRuns.length, 6);
  assert.equal(new Set(scheduledRuns.map((run) => run.runIntentId)).size, 6);
  assert.deepEqual(
    new Set(scheduledRuns.map((run) => run.triggerDefinitionId)),
    new Set(createdScheduleRows.map((row) => row.id)),
  );
  assert.deepEqual(
    new Set(scheduledRuns.map((run) => run.contextVariables.phase)),
    new Set(draft.scheduleTriggers.map((trigger) => trigger.contextVariables.phase)),
  );
  const scheduledLineage = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT intent.id AS intent_id, intent.trigger_definition_id, intent.trigger_version_id,
            intent.scheduled_for, intent.context_variables_json, intent.prompt_version_id,
            intent.memory_snapshot_id, intent.memory_schema_version,
            intent.domain_definition_version_id, intent.pack_ref_json,
            intent.evidence_requirements_json, intent.evidence_adapter_refs_json,
            intent.model_profile_json, intent.result_schema_ref_json,
            intent.result_validator_version, intent.quality_policy_ref_json,
            run.id AS run_id, run.trigger_definition_id AS run_trigger_id,
            run.trigger_version_id AS run_trigger_version_id,
            checkpoint.run_intent_id AS checkpoint_intent_id,
            checkpoint.trigger_id AS checkpoint_trigger_id,
            checkpoint.trigger_version_id AS checkpoint_trigger_version_id,
            checkpoint.scheduled_for AS checkpoint_scheduled_for,
            checkpoint.context_variables_json AS checkpoint_context_variables_json,
            checkpoint.prompt_version_id AS checkpoint_prompt_version_id,
            checkpoint.memory_snapshot_id AS checkpoint_memory_snapshot_id,
            checkpoint.memory_schema_version AS checkpoint_memory_schema_version,
            checkpoint.domain_definition_version AS checkpoint_domain_definition_version,
            checkpoint.pack_ref_json AS checkpoint_pack_ref_json,
            checkpoint.evidence_requirements_json AS checkpoint_evidence_requirements_json,
            checkpoint.evidence_adapter_refs_json AS checkpoint_evidence_adapter_refs_json,
            checkpoint.model_profile_json AS checkpoint_model_profile_json,
            checkpoint.result_schema_ref_json AS checkpoint_result_schema_ref_json,
            checkpoint.result_validator_version AS checkpoint_result_validator_version,
            checkpoint.quality_policy_ref_json AS checkpoint_quality_policy_ref_json
     FROM run_intents AS intent
     JOIN execution_runs AS run ON run.run_intent_id=intent.id
     JOIN execution_checkpoints AS checkpoint ON checkpoint.run_intent_id=intent.id
     WHERE intent.automation_id='${safeAutomationId}'
       AND intent.trigger_type='schedule'
       AND intent.scheduled_for='2000-01-01T00:00:00.000Z'`,
    "--json",
  ]))[0].results;
  assert.equal(scheduledLineage.length, 6);
  for (const row of scheduledLineage) {
    assert.equal(row.trigger_definition_id, row.run_trigger_id);
    assert.equal(row.trigger_definition_id, row.checkpoint_trigger_id);
    assert.equal(row.trigger_version_id, row.run_trigger_version_id);
    assert.equal(row.trigger_version_id, row.checkpoint_trigger_version_id);
    assert.equal(row.intent_id, row.checkpoint_intent_id);
    assert.equal(row.scheduled_for, row.checkpoint_scheduled_for);
    assert.equal(row.context_variables_json, row.checkpoint_context_variables_json);
    assert.equal(row.prompt_version_id, row.checkpoint_prompt_version_id);
    assert.equal(row.memory_snapshot_id, row.checkpoint_memory_snapshot_id);
    assert.equal(row.memory_schema_version, row.checkpoint_memory_schema_version);
    assert.equal(row.pack_ref_json, row.checkpoint_pack_ref_json);
    assert.equal(row.evidence_requirements_json, row.checkpoint_evidence_requirements_json);
    assert.equal(row.evidence_adapter_refs_json, row.checkpoint_evidence_adapter_refs_json);
    for (const adapterRef of JSON.parse(row.evidence_adapter_refs_json)) {
      assert.match(adapterRef.implementationDigest, /^sha256:[a-f0-9]{64}$/);
      assert.notEqual(
        adapterRef.implementationDigest,
        "sha256:7896a023952adbec170d607b355798b76b0336e6a79298d3608f34236442ac0b",
      );
      assert.notEqual(
        adapterRef.implementationDigest,
        "sha256:b8bfefdd5304e4755ecc62e577613c698edca92fbe2712318fcf68ee1049a2a4",
      );
    }
    assert.equal(row.model_profile_json, row.checkpoint_model_profile_json);
    assert.equal(row.result_schema_ref_json, row.checkpoint_result_schema_ref_json);
    assert.equal(row.result_validator_version, row.checkpoint_result_validator_version);
    assert.equal(row.quality_policy_ref_json, row.checkpoint_quality_policy_ref_json);
  }
  const safePostedScheduleId = postedSchedule.body.id.replaceAll("'", "''");
  const disabledSchedule = await request(`/api/automations/${automationId}/triggers`, {
    method: "PATCH",
    body: JSON.stringify({
      triggerId: postedSchedule.body.id,
      expectedRevision: postedSchedule.body.revision,
      enabled: false,
      changeReason: "disabled due starvation regression",
    }),
  });
  assert.equal(disabledSchedule.response.status, 200);
  assert.equal(disabledSchedule.body.enabled, false);
  assert.equal(disabledSchedule.body.nextRunAt, undefined);
  const staleDisabledSchedule = await request(`/api/automations/${automationId}/triggers`, {
    method: "PATCH",
    body: JSON.stringify({
      triggerId: postedSchedule.body.id,
      expectedRevision: postedSchedule.body.revision,
      enabled: false,
      changeReason: "stale duplicate disable",
    }),
  });
  assert.equal(staleDisabledSchedule.response.status, 409);
  await stopServer();
  const disabledApiState = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT trigger.enabled, trigger.next_run_at,
            (SELECT COUNT(*) FROM operation_events
             WHERE event_type='schedule_trigger_disabled'
               AND json_extract(metadata_json, '$.triggerId')='${safePostedScheduleId}') AS audit_count
     FROM automation_triggers AS trigger WHERE trigger.id='${safePostedScheduleId}'`,
    "--json",
  ]))[0].results[0];
  assert.equal(disabledApiState.enabled, 0);
  assert.equal(disabledApiState.next_run_at, null);
  assert.equal(disabledApiState.audit_count, 1);
  const safeEnabledStarvationTriggerId = nonPrimaryChanged.body.id.replaceAll("'", "''");
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `PRAGMA foreign_keys=OFF;
     WITH RECURSIVE sequence(value) AS (
       SELECT 1 UNION ALL SELECT value + 1 FROM sequence WHERE value < 55
     )
     INSERT INTO automation_triggers (
       id, automation_id, trigger_type, name, enabled, is_compatibility_primary,
       active_version_id, next_run_at, revision, missed_run_policy, config_json,
       created_at, updated_at
     )
     SELECT 'disabled-starve-' || value, '${safeAutomationId}', 'schedule',
       'Disabled starvation fixture ' || value, 0, 0,
       'disabled-starve-version-' || value, '1996-01-01T00:00:00.000Z', 1,
       'run_once', '{"scheduleKind":"daily","weekdays":[],"time":"00:00","timezone":"UTC","holidayPolicy":"run","holidays":[],"contextVariables":{}}',
       '1996-01-01T00:00:00.000Z', '1996-01-01T00:00:00.000Z'
     FROM sequence;
     WITH RECURSIVE sequence(value) AS (
       SELECT 1 UNION ALL SELECT value + 1 FROM sequence WHERE value < 55
     )
     INSERT INTO schedule_trigger_definition_versions (
       id, trigger_id, version, previous_version_id, created_by_id, created_at,
       change_reason, label, schedule_kind, time, timezone, weekdays_json,
       holiday_policy, holidays_json, missed_run_policy, context_variables_json,
       calendar_ref
     )
     SELECT 'disabled-starve-version-' || value, 'disabled-starve-' || value,
       1, NULL, 'integration-fixture', '1996-01-01T00:00:00.000Z',
       'disabled due starvation fixture', 'Disabled starvation fixture ' || value,
       'daily', '00:00', 'UTC', '[]', 'run', '[]', 'run_once', '{}', NULL
     FROM sequence;
     PRAGMA foreign_keys=ON;
     UPDATE automation_triggers
     SET enabled=0, next_run_at='1996-01-01T00:00:00.000Z'
     WHERE id='${safePostedScheduleId}';
     UPDATE automation_triggers
     SET enabled=1, next_run_at='1997-01-01T00:00:00.000Z'
     WHERE id='${safeEnabledStarvationTriggerId}'`,
  ]);
  const foreignKeyViolations = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", "PRAGMA foreign_key_check;",
    "--json",
  ]))[0].results;
  assert.deepEqual(foreignKeyViolations, []);
  const disabledRejectionsBefore = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT COUNT(*) AS count FROM operation_events
     WHERE event_type='schedule_dispatch_rejected'
       AND (json_extract(metadata_json, '$.triggerId')='${safePostedScheduleId}'
            OR json_extract(metadata_json, '$.triggerId') LIKE 'disabled-starve-%')`,
    "--json",
  ]))[0].results[0].count;
  await startServer({ simulator: true });
  const disabledDispatches = [
    await request("/internal/scheduler/dispatch", { method: "POST" }),
    await request("/internal/scheduler/dispatch", { method: "POST" }),
  ];
  assert.ok(disabledDispatches.every((dispatch) => dispatch.response.status === 200));
  assert.ok(disabledDispatches[0].body.results.some((result) => (
    result.triggerId === nonPrimaryChanged.body.id
      && result.scheduledFor === "1997-01-01T00:00:00.000Z"
  )));
  assert.ok(disabledDispatches.every((dispatch) => dispatch.body.results.every((result) => (
    result.triggerId !== postedSchedule.body.id
      && !result.triggerId.startsWith("disabled-starve-")
  ))));
  await stopServer();
  const disabledDispatchState = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT
       (SELECT COUNT(*) FROM run_intents
        WHERE trigger_definition_id='${safePostedScheduleId}'
           OR trigger_definition_id LIKE 'disabled-starve-%') AS disabled_intent_count,
       (SELECT COUNT(*) FROM execution_runs AS run
        JOIN run_intents AS intent ON intent.id=run.run_intent_id
        WHERE intent.trigger_definition_id='${safePostedScheduleId}'
           OR intent.trigger_definition_id LIKE 'disabled-starve-%') AS disabled_run_count,
       (SELECT COUNT(*) FROM run_intents
        WHERE trigger_definition_id='${safeEnabledStarvationTriggerId}'
          AND scheduled_for='1997-01-01T00:00:00.000Z') AS enabled_intent_count,
       (SELECT COUNT(*) FROM operation_events
        WHERE event_type='schedule_dispatch_rejected'
          AND (json_extract(metadata_json, '$.triggerId')='${safePostedScheduleId}'
               OR json_extract(metadata_json, '$.triggerId') LIKE 'disabled-starve-%')) AS rejection_count`,
    "--json",
  ]))[0].results[0];
  assert.equal(disabledDispatchState.disabled_intent_count, 0);
  assert.equal(disabledDispatchState.disabled_run_count, 0);
  assert.equal(disabledDispatchState.enabled_intent_count, 1);
  assert.equal(disabledDispatchState.rejection_count, disabledRejectionsBefore);
  const pinnedVersionBeforeFailure = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT prompt_version FROM automations WHERE id='${safeAutomationId}'`,
    "--json",
  ]))[0].results[0].prompt_version;
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE automation_triggers SET enabled=1 WHERE id='${safePostedScheduleId}';
     UPDATE automations SET prompt_version=999 WHERE id='${safeAutomationId}'`,
  ]);
  await startServer({ simulator: true });
  const missingPinDispatch = await request("/internal/scheduler/dispatch", { method: "POST" });
  assert.equal(missingPinDispatch.response.status, 200);
  assert.ok(missingPinDispatch.body.results.some((result) => (
    result.triggerId === postedSchedule.body.id
      && result.errorCode === "PINNED_CONTEXT_MISSING"
  )));
  await stopServer();
  const missingPinIntentCount = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT COUNT(*) AS count FROM run_intents
     WHERE trigger_definition_id='${safePostedScheduleId}'`,
    "--json",
  ]))[0].results[0].count;
  assert.equal(missingPinIntentCount, 0);
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE automations SET prompt_version=${Number(pinnedVersionBeforeFailure)}
     WHERE id='${safeAutomationId}';
     UPDATE automation_triggers
     SET enabled=0, next_run_at='2099-01-01T00:00:00.000Z'
     WHERE id='${safePostedScheduleId}'`,
  ]);
  await startServer({ simulator: true });
  const consumedScheduledRuns = await request("/internal/executions/consume", {
    method: "POST",
    signal: AbortSignal.timeout(60_000),
  });
  assert.equal(consumedScheduledRuns.response.status, 200);
  const closedLoopRunPage = await request(`/api/automations/${closedLoopId}/runs`);
  const closedLoopScheduledRuns = closedLoopRunPage.body.runs.filter(
    (run) => run.trigger === "scheduled"
      && run.scheduledFor === "2000-01-02T00:00:00.000Z",
  );
  assert.equal(closedLoopScheduledRuns.length, 1);
  const closedLoopRun2 = closedLoopScheduledRuns[0];
  assert.equal(closedLoopRun2.status, "succeeded");
  assert.equal(closedLoopRun2.memoryVersion, 2);
  assert.equal(closedLoopRun2.triggerVersionId, closedLoopTriggerV2.body.activeVersionId);
  assert.match(closedLoopRun2.compiledPrompt, new RegExp(closedLoopMarker));
  const closedLoopRun2Detail = await request(`/api/runs/${closedLoopRun2.id}`);
  assert.ok(closedLoopRun2Detail.body.artifact.structuredResult.changes.some((item) => (
    item.summary.includes(closedLoopMarker) || item.subject.includes(closedLoopMarker)
  )));
  const immutablePreApprovalRun = await request(`/api/runs/${preApprovalScheduledRun.id}`);
  assert.equal(immutablePreApprovalRun.body.status, "succeeded");
  assert.equal(immutablePreApprovalRun.body.memoryVersion, 1);
  assert.doesNotMatch(immutablePreApprovalRun.body.compiledPrompt, new RegExp(closedLoopMarker));
  const immutableRun1 = await request(`/api/runs/${closedLoopRun1.body.id}`);
  assert.equal(immutableRun1.body.memoryVersion, 1);
  assert.doesNotMatch(immutableRun1.body.compiledPrompt, new RegExp(closedLoopMarker));

  await stopServer();
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE domain_definition_versions
     SET memory_ui_schema_json=json_set(memory_ui_schema_json, '$.title', 'forged')
     WHERE automation_id='${safePortfolioAuthorityId}' AND version=1`,
  ]), /memory UI schema is immutable/i);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `UPDATE domain_definition_versions SET pack_contract_version='forged'
     WHERE automation_id='${safePortfolioAuthorityId}' AND version=1`,
  ]), /pack identity is immutable/i);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `INSERT INTO domain_definition_versions (
       id, automation_id, version, kind, pack_id, pack_version, pack_contract_version,
       pack_implementation_digest, name, description, memory_schema_version,
       report_schema_json, memory_ui_schema_json, prompt_fragment, data_requirements_json,
       evidence_requirements_json, evidence_quality_policy_json, evidence_quality_policy_digest,
       evidence_quality_evaluator_version, publication_evaluator_authority_json,
       validation_rules_json, feedback_mappings_json,
       previous_version_id, created_by_id, created_at
     ) SELECT 'v05-invalid-ui', automation_id, 999, kind, pack_id, pack_version,
       pack_contract_version, pack_implementation_digest, name, description,
       memory_schema_version, report_schema_json, NULL, prompt_fragment,
       data_requirements_json, evidence_requirements_json, evidence_quality_policy_json,
       evidence_quality_policy_digest, evidence_quality_evaluator_version,
       publication_evaluator_authority_json, validation_rules_json,
       feedback_mappings_json, id, created_by_id, CURRENT_TIMESTAMP
     FROM domain_definition_versions
     WHERE automation_id='${safePortfolioAuthorityId}' AND version=1`,
  ]), /memory UI schema (?:is invalid|violates contract v2)/i);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `INSERT INTO domain_definition_versions (
       id, automation_id, version, kind, pack_id, pack_version, pack_contract_version,
       pack_implementation_digest, name, description, memory_schema_version,
       report_schema_json, memory_ui_schema_json, prompt_fragment, data_requirements_json,
       evidence_requirements_json, evidence_quality_policy_json, evidence_quality_policy_digest,
       evidence_quality_evaluator_version, publication_evaluator_authority_json,
       validation_rules_json, feedback_mappings_json,
       previous_version_id, created_by_id, created_at
     ) SELECT 'v05-r2-invalid-ui-root', automation_id, 998, kind, pack_id, pack_version,
       pack_contract_version, pack_implementation_digest, name, description,
       memory_schema_version, report_schema_json,
       json_set(memory_ui_schema_json, '$.execute', 'forged'), prompt_fragment,
       data_requirements_json, evidence_requirements_json, evidence_quality_policy_json,
       evidence_quality_policy_digest, evidence_quality_evaluator_version,
       publication_evaluator_authority_json, validation_rules_json,
       feedback_mappings_json, id, created_by_id, CURRENT_TIMESTAMP
     FROM domain_definition_versions
     WHERE automation_id='${safePortfolioAuthorityId}' AND version=1`,
  ]), /violates contract v[23]/i);
  const cloneDomainDefinitionWithUi = (id, version, uiExpression, automationId = safePortfolioAuthorityId) => `
    INSERT INTO domain_definition_versions (
      id, automation_id, version, kind, pack_id, pack_version, pack_contract_version,
      pack_implementation_digest, name, description, memory_schema_version,
      report_schema_json, memory_ui_schema_json, prompt_fragment, data_requirements_json,
      evidence_requirements_json, evidence_quality_policy_json, evidence_quality_policy_digest,
      evidence_quality_evaluator_version, publication_evaluator_authority_json,
      validation_rules_json, feedback_mappings_json,
      previous_version_id, created_by_id, created_at
    ) SELECT '${id}', automation_id, ${version}, kind, pack_id, pack_version,
      pack_contract_version, pack_implementation_digest, name, description,
      memory_schema_version, report_schema_json, ${uiExpression}, prompt_fragment,
      data_requirements_json, evidence_requirements_json, evidence_quality_policy_json,
      evidence_quality_policy_digest, evidence_quality_evaluator_version,
      publication_evaluator_authority_json, validation_rules_json,
      feedback_mappings_json, id, created_by_id, CURRENT_TIMESTAMP
    FROM domain_definition_versions
    WHERE automation_id='${automationId}' ORDER BY version DESC LIMIT 1`;
  const assertMemoryUiSqlRejected = (id, version, uiExpression) => assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", cloneDomainDefinitionWithUi(id, version, uiExpression),
  ]), /violates contract v[345]/i);
  assertMemoryUiSqlRejected(
    "v05-r3-invalid-nested-column-member",
    1101,
    "json_set(memory_ui_schema_json, '$.recordViews[0].columns[0].execute', 'forged')",
  );
  assertMemoryUiSqlRejected(
    "v05-r3-invalid-unsafe-action-pointer",
    1102,
    "json_set(memory_ui_schema_json, '$.actions[0].fields[0].path', '/constructor')",
  );
  assertMemoryUiSqlRejected(
    "v05-r3-invalid-selector-member",
    1103,
    "json_set(memory_ui_schema_json, '$.recordViews[0].selector.execute', 'forged')",
  );
  assertMemoryUiSqlRejected(
    "v05-r3-invalid-column-format",
    1104,
    "json_set(memory_ui_schema_json, '$.recordViews[0].columns[0].format', 'currency')",
  );
  assertMemoryUiSqlRejected(
    "v05-r3-invalid-control-options",
    1105,
    "json_set(memory_ui_schema_json, '$.actions[0].fields[0].control', 'select')",
  );
  assertMemoryUiSqlRejected(
    "v05-r3-invalid-option-value",
    1106,
    "json_set(memory_ui_schema_json, '$.actions[0].fields[0].options', json_array(json_object('label','Bad','value',json_object('nested',1))))",
  );
  assertMemoryUiSqlRejected(
    "v05-r3-invalid-field-bound",
    1107,
    "json_set(memory_ui_schema_json, '$.actions[0].fields[0].step', 0)",
  );
  assertMemoryUiSqlRejected(
    "v05-r3-invalid-pointer-depth",
    1108,
    "json_set(memory_ui_schema_json, '$.actions[0].fields[0].path', '/a/b/c/d/e/f/g/h/i/j/k')",
  );
  assertMemoryUiSqlRejected(
    "v05-r3-invalid-schema-keyword",
    1109,
    "json_set(memory_ui_schema_json, '$.actions[0].inputSchema.execute', 'forged')",
  );
  assertMemoryUiSqlRejected(
    "v05-r3-invalid-schema-composition",
    1110,
    "json_set(memory_ui_schema_json, '$.actions[0].inputSchema.allOf', json_array(1))",
  );
  assertMemoryUiSqlRejected(
    "v05-r3-unresolved-action-pointer",
    1111,
    "json_set(memory_ui_schema_json, '$.actions[0].fields[0].path', '/notDeclared')",
  );
  const validLocalRefActionsSql = `json(${sqlLiteral(JSON.stringify(localRefMemoryUiSchema.actions))})`;
  const danglingLocalRefActionsSql = `json(${sqlLiteral(JSON.stringify(danglingRefMemoryUiSchema.actions))})`;
  assertMemoryUiSqlRejected(
    "v05-r3-dangling-local-ref",
    1114,
    `json_set(memory_ui_schema_json, '$.actions', ${danglingLocalRefActionsSql})`,
  );
  assertMemoryUiSqlRejected(
    "v05-r3-byte-overflow",
    1112,
    "json_set(memory_ui_schema_json, '$.description', lower(hex(zeroblob(25000))))",
  );
  assertMemoryUiSqlRejected(
    "v05-r3-depth-overflow",
    1113,
    `json_set(memory_ui_schema_json, '$.actions[0].inputSchema', (
      WITH RECURSIVE nested(level, value) AS (
        SELECT 0, json('{"type":"string"}')
        UNION ALL
        SELECT level + 1, json_object('type','object','properties',json_object('child',json(value)))
        FROM nested WHERE level < 34
      ) SELECT json(value) FROM nested WHERE level = 34
    ))`,
  );
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", cloneDomainDefinitionWithUi("v05-r3-valid-portfolio-ui", 1198, "memory_ui_schema_json"),
  ]);
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", cloneDomainDefinitionWithUi(
      "v05-r3-valid-generic-ui",
      1199,
      "memory_ui_schema_json",
      safeAutomationId,
    ),
  ]);
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", cloneDomainDefinitionWithUi(
      "v05-r3-valid-local-ref-ui",
      1200,
      `json_set(memory_ui_schema_json, '$.actions', ${validLocalRefActionsSql})`,
      safeAutomationId,
    ),
  ]);
  assert.equal(JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", "SELECT json_extract(memory_ui_schema_json, '$.actions[0].fields[0].path') AS path FROM domain_definition_versions WHERE id='v05-r3-valid-local-ref-ui'",
    "--json",
  ]))[0].results[0].path, "/order/amount");
  const actionsExpression = (uiSchema) => `json_set(memory_ui_schema_json, '$.actions', json(${sqlLiteral(JSON.stringify(uiSchema.actions))}))`;
  const assertMemoryUiSqlRefPatternRejected = (id, version, uiSchema, messagePattern = /violates contract v[45]/i) => assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", cloneDomainDefinitionWithUi(id, version, actionsExpression(uiSchema)),
  ]), messagePattern);

  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", cloneDomainDefinitionWithUi(
      "v05-r4-valid-safe-pattern-ui",
      1201,
      actionsExpression(validSafePatternMemoryUi),
      safeAutomationId,
    ),
  ]);
  assert.equal(JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", "SELECT json_extract(memory_ui_schema_json, '$.actions[0].inputSchema.properties.code.pattern') AS pattern FROM domain_definition_versions WHERE id='v05-r4-valid-safe-pattern-ui'",
    "--json",
  ]))[0].results[0].pattern, "^[A-Za-z0-9._-]{2}$");
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", cloneDomainDefinitionWithUi(
      "v05-r5-valid-empty-token-ref-ui",
      1202,
      actionsExpression(validEmptyTokenMemoryUi),
      safeAutomationId,
    ),
  ]);
  assert.equal(JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", "SELECT json_extract(memory_ui_schema_json, '$.actions[0].inputSchema.allOf[0].$ref') AS ref FROM domain_definition_versions WHERE id='v05-r5-valid-empty-token-ref-ui'",
    "--json",
  ]))[0].results[0].ref, "#/$defs/");
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", cloneDomainDefinitionWithUi(
      "v05-r5-valid-consecutive-empty-token-ref-ui",
      1203,
      actionsExpression(validConsecutiveEmptyTokenMemoryUi),
      safeAutomationId,
    ),
  ]);
  assert.equal(JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command", "SELECT json_extract(memory_ui_schema_json, '$.actions[0].inputSchema.allOf[0].$ref') AS ref FROM domain_definition_versions WHERE id='v05-r5-valid-consecutive-empty-token-ref-ui'",
    "--json",
  ]))[0].results[0].ref, "#/$defs/holder/const//");

  const r4InvalidDirectSchemas = [
    ["malformed-ref-escape", 1120, memoryUiWithActionSchema({ ...rootWithCode, $defs: { probe: { $ref: "#/$defs/ord~2er" } } }), /v[45]/i],
    ["trailing-ref-escape", 1121, memoryUiWithActionSchema({ ...rootWithCode, $defs: { probe: { $ref: "#/$defs/order~" } } }), /v[45]/i],
    ["external-ref", 1122, memoryUiWithActionSchema({ ...rootWithCode, $defs: { probe: { $ref: "https://example.test/schema" } } }), /v[345]/i],
    ["unsafe-ref-segment", 1123, memoryUiWithActionSchema({ ...rootWithCode, $defs: { probe: { $ref: "#/$defs/constructor" } } }), /v[345]/i],
    ["dangling-ref", 1124, memoryUiWithActionSchema({ ...rootWithCode, $defs: { probe: { $ref: "#/$defs/missing" } } }), /v[345]/i],
    ["direct-ref-cycle", 1125, memoryUiWithActionSchema({ ...rootWithCode, $defs: { loop: { $ref: "#/$defs/loop" } } }), /v[45]/i],
    ["composition-ref-cycle", 1126, memoryUiWithActionSchema({
      ...rootWithCode,
      $defs: {
        first: { allOf: [{ $ref: "#/$defs/second" }] },
        second: { anyOf: [{ $ref: "#/$defs/first" }] },
      },
    }), /v[45]/i],
    ["lookaround-pattern", 1127, memoryUiWithActionSchema(rootWithCode, "(?=a)"), /v4/i],
    ["nested-repetition-pattern", 1128, memoryUiWithActionSchema(rootWithCode, "(a+)+$"), /v4/i],
    ["backreference-pattern", 1129, memoryUiWithActionSchema(rootWithCode, "(a)\\1"), /v4/i],
    ["repeated-dot-wildcard-pattern", 1130, memoryUiWithActionSchema(rootWithCode, ".*.*"), /v4/i],
    ["overlength-pattern", 1131, memoryUiWithActionSchema(rootWithCode, "a".repeat(257)), /v[34]/i],
    ["malformed-pattern", 1132, memoryUiWithActionSchema(rootWithCode, "[z-a]"), /v4/i],
  ];
  for (const [label, version, uiSchema, messagePattern] of r4InvalidDirectSchemas) {
    assertMemoryUiSqlRefPatternRejected(`v05-r4-${label}`, version, uiSchema, messagePattern);
  }
  const r5InvalidDirectSchemas = [
    ["dangling-trailing-empty-ref", 1140, memoryUiWithActionSchema({
      ...rootWithCode,
      $defs: {
        group: { type: "object", properties: { x: { type: "string" } } },
        probe: { $ref: "#/$defs/group/" },
      },
    })],
    ["dangling-consecutive-empty-ref", 1141, memoryUiWithActionSchema({
      ...rootWithCode,
      $defs: { "": { type: "object" }, probe: { $ref: "#/$defs//" } },
    })],
    ...nulPatternCases.flatMap(([, pattern], index) => [
      [`nul-pattern-${index}`, 1142 + (index * 2), memoryUiWithActionSchema({
        ...rootWithCode,
        properties: { code: { type: "string", pattern } },
      })],
      [`nul-pattern-property-${index}`, 1143 + (index * 2), memoryUiWithActionSchema({
        ...rootWithCode,
        patternProperties: { [pattern]: { type: "string" } },
      })],
    ]),
  ];
  for (const [label, version, uiSchema] of r5InvalidDirectSchemas) {
    assertMemoryUiSqlRefPatternRejected(`v05-r5-${label}`, version, uiSchema, /violates contract v5/i);
  }
  const safeClosedLoopRun2Id = closedLoopRun2.id.replaceAll("'", "''");
  const scheduledQualityIntent = JSON.parse(wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    `SELECT id, trigger_definition_id, trigger_version_id, prompt_version_id,
            memory_snapshot_id, execution_input_json, compiler_base_fingerprint,
            model_profile_json
     FROM run_intents WHERE run_id='${safeClosedLoopRun2Id}'`,
    "--json",
  ]))[0].results[0];
  const scheduledQualityIntentId = scheduledQualityIntent.id;
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneRunIntentSql(scheduledQualityIntentId, "v04-scheduled-forged-digest", {
      scheduled_for: sqlLiteral("1999-01-01T00:00:00.000Z"),
      idempotency_key: sqlLiteral(`schedule:${closedLoopTriggerV2.body.activeVersionId}:1999-01-01T00:00:00.000Z`),
      status: sqlLiteral("failed"),
      quality_policy_ref_json: `json_set(quality_policy_ref_json, '$.policyDigest', ${sqlLiteral(forgedDigest)})`,
    }),
  ]), /quality lineage is invalid/i);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneRunIntentSql(scheduledQualityIntentId, "v04-scheduled-forged-evaluator", {
      scheduled_for: sqlLiteral("1999-01-02T00:00:00.000Z"),
      idempotency_key: sqlLiteral(`schedule:${closedLoopTriggerV2.body.activeVersionId}:1999-01-02T00:00:00.000Z`),
      status: sqlLiteral("failed"),
      quality_policy_ref_json: `json_set(quality_policy_ref_json, '$.evaluatorVersion', ${sqlLiteral(forgedEvaluator)})`,
    }),
  ]), /quality lineage is invalid/i);
  assert.match(wranglerFailure([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneRunIntentSql(scheduledQualityIntentId, "v04-scheduled-forged-self-consistent", {
      scheduled_for: sqlLiteral("1999-01-03T00:00:00.000Z"),
      idempotency_key: sqlLiteral(`schedule:${closedLoopTriggerV2.body.activeVersionId}:1999-01-03T00:00:00.000Z`),
      status: sqlLiteral("failed"),
      quality_policy_ref_json: `json_set(json_set(quality_policy_ref_json, '$.policyDigest', ${sqlLiteral(forgedDigest)}), '$.evaluatorVersion', ${sqlLiteral(forgedEvaluator)})`,
      evidence_quality_decision_json: `json_set(json_set(evidence_quality_decision_json, '$.policyRef.policyDigest', ${sqlLiteral(forgedDigest)}), '$.policyRef.evaluatorVersion', ${sqlLiteral(forgedEvaluator)})`,
    }),
  ]), /quality lineage is invalid/i);
  const exactScheduledQualityFor = "1999-01-04T00:00:00.000Z";
  const scheduledQualityExecutionInput = JSON.parse(scheduledQualityIntent.execution_input_json);
  const exactScheduledQualityLineage = rebuildScheduledCompilerLineage({
    executionInputJson: scheduledQualityIntent.execution_input_json,
    scheduledFor: exactScheduledQualityFor,
    evidenceSnapshotId: scheduledQualityExecutionInput.compilerInputContract.evidence.snapshotId,
    triggerDefinitionId: scheduledQualityIntent.trigger_definition_id,
    triggerVersionId: scheduledQualityIntent.trigger_version_id,
    promptVersionId: scheduledQualityIntent.prompt_version_id,
    memorySnapshotId: scheduledQualityIntent.memory_snapshot_id,
    compilerBaseFingerprint: scheduledQualityIntent.compiler_base_fingerprint,
  });
  wranglerCommand([
    "d1", "execute", "site-creator-d1", "--local", "--config", config,
    "--command",
    cloneRunIntentSql(scheduledQualityIntentId, "v04-scheduled-valid-exact", {
      scheduled_for: sqlLiteral(exactScheduledQualityFor),
      idempotency_key: sqlLiteral(
        `schedule:${closedLoopTriggerV2.body.activeVersionId}:${exactScheduledQualityFor}`,
      ),
      status: sqlLiteral("failed"),
      execution_input_json: sqlLiteral(exactScheduledQualityLineage.executionInputJson),
      compiler_derivation_json: sqlLiteral(exactScheduledQualityLineage.compilerDerivationJson),
      compiler_derivation_fingerprint: sqlLiteral(
        exactScheduledQualityLineage.compilerDerivationFingerprint,
      ),
      model_profile_json: sqlLiteral(rebindModelProfileJson(
        scheduledQualityIntent.model_profile_json,
        exactScheduledQualityLineage.compiledPrompt,
      )),
      compiled_prompt: sqlLiteral(exactScheduledQualityLineage.compiledPrompt),
      input_hash: sqlLiteral(exactScheduledQualityLineage.inputHash),
      error_code: sqlLiteral("INTEGRATION_EXACT_LINEAGE_FIXTURE"),
    }),
  ]);
  await startServer({
    simulator: true,
    internalSecret: "integration-erasure-hmac-secret-at-least-32-bytes",
  });

  closedLoopWorkspace = (await request(`/api/automations/${closedLoopId}`)).body;
  const archivedClosedLoop = await request(`/api/automations/${closedLoopId}/archive`, {
    method: "POST",
    body: JSON.stringify({ expectedRevision: closedLoopWorkspace.automation.revision }),
  });
  assert.equal(archivedClosedLoop.response.status, 204);
  const closedLoopErasurePreview = await request(
    `/api/automations/${closedLoopId}/erasure/preview`,
    {
      method: "POST",
      body: JSON.stringify({
        expectedRevision: closedLoopWorkspace.automation.revision + 1,
        confirmationName: closedLoopWorkspace.automation.name,
      }),
    },
  );
  assert.equal(closedLoopErasurePreview.response.status, 200);
  const deletedClosedLoop = await request(`/api/automations/${closedLoopId}`, {
    method: "DELETE",
    body: JSON.stringify({
      expectedRevision: closedLoopWorkspace.automation.revision + 1,
      confirmationName: closedLoopWorkspace.automation.name,
      previewGuard: closedLoopErasurePreview.body.previewGuard,
    }),
  });
  assert.equal(deletedClosedLoop.response.status, 204);

  const archived = await request(`/api/automations/${automationId}/archive`, {
    method: "POST",
    body: JSON.stringify({ expectedRevision: workspace.automation.revision }),
  });
  assert.equal(archived.response.status, 204);
  const erasurePreview = await request(`/api/automations/${automationId}/erasure/preview`, {
    method: "POST",
    body: JSON.stringify({
      expectedRevision: workspace.automation.revision + 1,
      confirmationName: workspace.automation.name,
    }),
  });
  assert.equal(erasurePreview.response.status, 200);
  const deleted = await request(`/api/automations/${automationId}`, {
    method: "DELETE",
    body: JSON.stringify({
      expectedRevision: workspace.automation.revision + 1,
      confirmationName: workspace.automation.name,
      previewGuard: erasurePreview.body.previewGuard,
    }),
  });
  assert.equal(
    deleted.response.status,
    204,
    `delete failed: ${JSON.stringify(deleted.body)}\n${serverOutput.slice(-4_000)}`,
  );
  const missing = await request(`/api/automations/${automationId}`);
  assert.equal(missing.response.status, 404);
});

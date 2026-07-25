import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  mkdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { once } from "node:events";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wrangler = path.join(root, "node_modules", "wrangler", "bin", "wrangler.js");
const config = path.join(root, "dist", "server", "wrangler.json");
const restoreConfig = path.join(root, "tests", "wrangler.restore.jsonc");
const baseUrl = "http://127.0.0.1:3221";
const ownerEmail = `integration-${Date.now()}@example.com`;
const otherEmail = `other-${Date.now()}@example.com`;
const ownerHeaders = {
  "oai-authenticated-user-email": ownerEmail,
  "oai-authenticated-user-full-name": "Integration User",
};
let server;
let serverOutput = "";

function wranglerCommand(args, options = {}) {
  const result = spawnSync(process.execPath, [wrangler, ...args], {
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

async function waitForServer() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/api/dashboard`, {
        headers: ownerHeaders,
      });
      if (response.ok) return;
    } catch {
      // The worker is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Wrangler preview did not start.\n${serverOutput}`);
}

async function startServer({ simulator }) {
  serverOutput = "";
  const args = [
    wrangler,
    "dev",
    "--local",
    "--port",
    "3221",
    "--config",
    config,
  ];
  if (simulator) {
    args.push("--var", "SCHEDIO_SIMULATOR_MODE:enabled");
  }
  server = spawn(process.execPath, args, {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (chunk) => { serverOutput += chunk.toString(); });
  server.stderr.on("data", (chunk) => { serverOutput += chunk.toString(); });
  await waitForServer();
}

async function stopServer() {
  if (!server || server.exitCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"], {
      cwd: root,
      stdio: "ignore",
    });
  } else {
    server.kill("SIGTERM");
  }
  await Promise.race([
    once(server, "exit"),
    new Promise((resolve) => setTimeout(resolve, 5_000)),
  ]);
  server = undefined;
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
  const body = text ? JSON.parse(text) : undefined;
  return { response, body };
}

test("D1 기반 코어 폐쇄 루프와 운영 정책", async (context) => {
  context.after(async () => {
    await stopServer();
  });

  wranglerCommand([
    "d1",
    "migrations",
    "apply",
    "site-creator-d1",
    "--local",
    "--config",
    config,
  ]);
  await startServer({ simulator: true });

  const draft = {
    name: `Integration Briefing ${Date.now()}`,
    description: "실제 D1 통합 검증",
    scheduleKind: "weekdays",
    weekdays: [1, 2, 3, 4, 5],
    time: "09:00",
    timezone: "Asia/Seoul",
    holidayPolicy: "skip",
    holidays: ["2026-08-17"],
    model: "gpt-4.1-mini",
    outputTemplate: "briefing",
    initialPromptInstruction: "AI 제품 변경을 공식 출처와 함께 분석하세요.",
    initialOutputInstruction: "결론, 변경점, 행동과 출처를 구조화하세요.",
    initialMemoryItems: [{
      subject: "기업용 AI 에이전트",
      status: "tracking",
      priority: 70,
      note: "운영 배포 사례 확인",
    }],
    activate: true,
  };

  const preview = await request("/api/automations/preview", {
    method: "POST",
    body: JSON.stringify(draft),
  });
  assert.equal(preview.response.status, 200);
  assert.match(preview.body.compiledPrompt, /\[현재 메모리 · v1\]/);
  assert.ok(Date.parse(preview.body.nextRunAt));

  const created = await request("/api/automations", {
    method: "POST",
    body: JSON.stringify(draft),
  });
  assert.equal(created.response.status, 201);
  let workspace = created.body;
  const automationId = workspace.automation.id;
  assert.equal(workspace.promptVersions.length, 1);
  assert.equal(workspace.memorySnapshots.length, 1);
  assert.equal(workspace.memoryItems.length, 1);

  const invalidUpdate = await request(`/api/automations/${automationId}`, {
    method: "PATCH",
    body: JSON.stringify({
      expectedRevision: workspace.automation.revision,
      timezone: "Mars/Olympus",
    }),
  });
  assert.equal(invalidUpdate.response.status, 400);
  assert.equal(invalidUpdate.body.error.code, "VALIDATION_ERROR");

  const dashboard = await request(`/api/dashboard?selected=${automationId}`);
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

  const memoryUpdated = await request(
    `/api/automations/${automationId}/memory-events`,
    {
      method: "POST",
      body: JSON.stringify({
        expectedRevision: workspace.automation.revision,
        expectedMemoryVersion: workspace.automation.memoryVersion,
        memoryItemId: workspace.memoryItems[0].id,
        nextStatus: "important",
        nextPriority: 95,
        nextNote: "운영 통제와 비용을 우선 확인",
        source: "user",
      }),
    },
  );
  assert.equal(memoryUpdated.response.status, 200);
  workspace = memoryUpdated.body;
  assert.equal(workspace.automation.memoryVersion, 2);
  assert.equal(workspace.memoryEvents[0].actorId, ownerEmail);
  assert.equal(workspace.memoryEvents[0].before.status, "tracking");
  assert.equal(workspace.memoryEvents[0].after.status, "important");

  const runResult = await request(`/api/automations/${automationId}/runs`, {
    method: "POST",
    body: JSON.stringify({ variables: { region: "KR" } }),
  });
  assert.equal(runResult.response.status, 201);
  const successfulRun = runResult.body;
  assert.equal(successfulRun.status, "succeeded");
  assert.equal(successfulRun.provider, "simulator");
  assert.equal(successfulRun.promptVersion, 2);
  assert.equal(successfulRun.memoryVersion, 2);
  assert.equal(successfulRun.artifact.normalizationStatus, "strict");
  assert.equal(successfulRun.input.variables.region, "KR");
  assert.match(successfulRun.artifact.structuredResult.headline, /우선 분석/);

  const artifact = await request(`/api/runs/${successfulRun.id}/artifact`);
  assert.equal(artifact.response.status, 200);
  assert.equal(artifact.body.normalizationStatus, "strict");
  assert.match(artifact.body.rawOutput, /기업용 AI 에이전트/);

  const metrics = await request("/api/operations/metrics");
  assert.equal(metrics.response.status, 200);
  assert.ok(metrics.body.totalRuns >= 1);
  assert.ok(metrics.body.estimatedCostMicros >= 0);

  const exportResult = await request(`/api/automations/${automationId}/export`);
  assert.equal(exportResult.response.status, 200);
  assert.equal(exportResult.body.automation.id, automationId);
  assert.ok(exportResult.body.resultArtifacts[0].rawOutput);

  await stopServer();

  const safeAutomationId = automationId.replaceAll("'", "''");
  wranglerCommand([
    "d1",
    "execute",
    "site-creator-d1",
    "--local",
    "--config",
    config,
    "--command",
    `UPDATE result_artifacts SET created_at='2000-01-01T00:00:00.000Z'
     WHERE run_id IN (
       SELECT id FROM execution_runs WHERE automation_id='${safeAutomationId}'
     )`,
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
  const dependencyOrder = [
    "automations",
    "prompt_versions",
    "memory_items",
    "memory_snapshots",
    "execution_runs",
    "result_artifacts",
    "memory_events",
    "user_updates",
    "attention_items",
    "operation_events",
  ];
  const restoreInserts = backupSql
    .split(/\r?\n/)
    .filter((line) => line.startsWith('INSERT INTO "'))
    .filter((line) => !line.startsWith('INSERT INTO "d1_migrations"'))
    .filter((line) => !line.startsWith('INSERT INTO "sqlite_sequence"'))
    .sort((left, right) => {
      const leftTable = left.match(/^INSERT INTO "([^"]+)"/)?.[1] ?? "";
      const rightTable = right.match(/^INSERT INTO "([^"]+)"/)?.[1] ?? "";
      return dependencyOrder.indexOf(leftTable) - dependencyOrder.indexOf(rightTable);
    });
  await writeFile(
    restoreDataPath,
    `${restoreInserts.join("\n")}\n`,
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
     DROP TABLE IF EXISTS user_updates;
     DROP TABLE IF EXISTS attention_items;
     DROP TABLE IF EXISTS result_artifacts;
     DROP TABLE IF EXISTS execution_runs;
     DROP TABLE IF EXISTS memory_events;
     DROP TABLE IF EXISTS memory_snapshots;
     DROP TABLE IF EXISTS memory_items;
     DROP TABLE IF EXISTS prompt_versions;
     DROP TABLE IF EXISTS operation_events;
     DROP TABLE IF EXISTS automations;
     DROP TABLE IF EXISTS d1_migrations;`,
  ]);
  wranglerCommand([
    "d1",
    "migrations",
    "apply",
    "schedio-restore-rehearsal",
    "--local",
    "--config",
    restoreConfig,
  ]);
  wranglerCommand([
    "d1",
    "execute",
    "schedio-restore-rehearsal",
    "--local",
    "--config",
    restoreConfig,
    "--command",
    `DELETE FROM user_updates;
     DELETE FROM attention_items;
     DELETE FROM result_artifacts;
     DELETE FROM execution_runs;
     DELETE FROM memory_events;
     DELETE FROM memory_snapshots;
     DELETE FROM memory_items;
     DELETE FROM prompt_versions;
     DELETE FROM operation_events;
     DELETE FROM automations;`,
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
  const restored = wranglerCommand([
    "d1",
    "execute",
    "schedio-restore-rehearsal",
    "--local",
    "--config",
    restoreConfig,
    "--command",
    `SELECT id FROM automations WHERE id='${safeAutomationId}'`,
  ]);
  assert.match(restored, new RegExp(automationId));

  await startServer({ simulator: false });

  const retention = await request("/internal/retention", { method: "POST" });
  assert.equal(retention.response.status, 200);
  assert.ok(retention.body.purgedRawOutputs >= 1);
  const retainedArtifact = await request(`/api/runs/${successfulRun.id}/artifact`);
  assert.equal(retainedArtifact.response.status, 200);
  assert.equal(retainedArtifact.body.rawOutput, undefined);
  assert.ok(retainedArtifact.body.structuredResult.headline);

  const failed = await request(`/api/automations/${automationId}/runs`, {
    method: "POST",
    body: JSON.stringify({}),
  });
  assert.equal(failed.response.status, 201);
  assert.equal(failed.body.status, "failed");
  assert.equal(failed.body.errorCode, "MODEL_CREDENTIALS_MISSING");
  assert.equal(failed.body.retryable, false);

  const failedDashboard = await request(`/api/dashboard?selected=${automationId}`);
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
  assert.equal(retried.body.status, "succeeded");
  assert.equal(retried.body.trigger, "retry");
  assert.equal(retried.body.parentRunId, failed.body.id);
  assert.notEqual(retried.body.id, failed.body.id);
  await stopServer();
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
    `UPDATE automations SET next_run_at='2000-01-01T00:00:00.000Z'
     WHERE id='${safeAutomationId}'`,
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
  assert.equal(scheduledRuns.length, 1);

  const archived = await request(`/api/automations/${automationId}/archive`, {
    method: "POST",
    body: JSON.stringify({ expectedRevision: workspace.automation.revision }),
  });
  assert.equal(archived.response.status, 204);
  const deleted = await request(`/api/automations/${automationId}`, {
    method: "DELETE",
    body: JSON.stringify({
      expectedRevision: workspace.automation.revision + 1,
      confirmationName: workspace.automation.name,
    }),
  });
  assert.equal(deleted.response.status, 204);
  const missing = await request(`/api/automations/${automationId}`);
  assert.equal(missing.response.status, 404);
});

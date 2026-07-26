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
  assert.equal(workspace.memoryRecords.length, 1);
  assert.equal(workspace.memoryRecords[0].recordType, "topic");
  assert.equal(workspace.domainDefinition.kind, "generic");
  assert.equal(workspace.memorySchema.mode, "schemaless");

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
  assert.equal(artifact.body.normalizationStatus, "strict");
  assert.match(artifact.body.rawOutput, /기업용 AI 에이전트/);
  assert.equal(artifact.body.structuredResult.envelopeVersion, "1.0");
  assert.equal(artifact.body.validationSummary.schemaValid, true);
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
  const scheduleTrigger = initialTriggers.body.items.find((trigger) => trigger.triggerType === "schedule");
  assert.ok(scheduleTrigger);
  const schedulePolicyChanged = await request(`/api/automations/${automationId}/triggers`, {
    method: "PATCH",
    body: JSON.stringify({ triggerId: scheduleTrigger.id, missedRunPolicy: "skip" }),
  });
  assert.equal(schedulePolicyChanged.body.missedRunPolicy, "skip");
  await request(`/api/automations/${automationId}/triggers`, {
    method: "PATCH",
    body: JSON.stringify({ triggerId: scheduleTrigger.id, missedRunPolicy: "run_once" }),
  });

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
  assert.equal(downloadedExport.body.schemaVersion, 4);

  assert.equal(downloadedExport.body.automation.id, automationId);
  assert.equal(downloadedExport.body.memoryRecords.length, 1);
  assert.equal(downloadedExport.body.domainDefinitionVersions.length, 3);
  assert.equal(downloadedExport.body.memorySchemaVersions.length, 3);
  assert.ok(downloadedExport.body.evidenceSnapshots.length >= 5);
  assert.ok(downloadedExport.body.executionCheckpoints.length >= 5);
  assert.ok(downloadedExport.body.automationTriggers.length >= 3);
  assert.ok(downloadedExport.body.replayScenarios.length >= 1);
  assert.ok(downloadedExport.body.deliveryAttempts.length >= 1);
  assert.ok(downloadedExport.body.evaluationRuns.length >= 1);
  assert.ok(downloadedExport.body.resultArtifacts[0].rawOutput);
  assert.ok(downloadedExport.body.userUpdateMemoryRecordEvents.length >= 1);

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
    initialMemoryRecords: [{
      namespace: "my-assets",
      recordType: "transaction",
      key: "order-1",
      label: "초기 매수",
      value: { symbol: "EXAMPLE", side: "buy", quantity: 3, price: 101.5 },
      managementState: "important",
      priority: 90,
      tags: ["verified"],
    }],
  };
  const portfolioCreated = await request("/api/automations", {
    method: "POST",
    body: JSON.stringify(portfolioDraft),
  });
  assert.equal(portfolioCreated.response.status, 201);
  let portfolioWorkspace = portfolioCreated.body;
  const portfolioId = portfolioWorkspace.automation.id;
  assert.equal(portfolioWorkspace.domainDefinition.kind, "predefined");
  assert.equal(portfolioWorkspace.domainDefinition.packId, "portfolio-tracker");
  assert.equal(portfolioWorkspace.memoryRecords[0].recordType, "transaction");
  const portfolioRun = await request(`/api/automations/${portfolioId}/runs`, {
    method: "POST",
    body: JSON.stringify({ variables: { market_context: "neutral" } }),
  });
  assert.equal(portfolioRun.response.status, 201);
  assert.equal(portfolioRun.body.status, "succeeded");
  assert.match(portfolioRun.body.compiledPrompt, /포트폴리오 추적 pack/);
  const portfolioFeedback = await request(`/api/runs/${portfolioRun.body.id}/feedback/preview`, {
    method: "POST",
    body: JSON.stringify({
      mode: "structured",
      resultItemId: portfolioRun.body.artifact.structuredResult.findings[0].id,
      input: {
        symbol: "EXAMPLE",
        side: "buy",
        quantity: 2,
        price: 103.25,
        executedAt: "2026-07-27T10:30:00+09:00",
      },
    }),
  });
  assert.equal(portfolioFeedback.response.status, 201);
  assert.equal(portfolioFeedback.body.operations[0].recordType, "transaction");
  assert.equal(
    (await request(`/api/automations/${portfolioId}`)).body.automation.memoryVersion,
    1,
  );
  const portfolioFeedbackApproved = await request(
    `/api/automations/${portfolioId}/memory-mutations/${portfolioFeedback.body.id}/approve`,
    { method: "POST" },
  );
  assert.equal(portfolioFeedbackApproved.response.status, 200);
  portfolioWorkspace = (await request(`/api/automations/${portfolioId}`)).body;
  assert.equal(portfolioWorkspace.automation.memoryVersion, 2);
  assert.equal(portfolioWorkspace.memoryRecords.filter((record) => record.recordType === "transaction").length, 2);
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
  const closedLoopCreated = await request("/api/automations", {
    method: "POST",
    body: JSON.stringify(closedLoopDraft),
  });
  assert.equal(closedLoopCreated.response.status, 201);
  let closedLoopWorkspace = closedLoopCreated.body;
  const closedLoopId = closedLoopWorkspace.automation.id;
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

  const safeAutomationId = automationId.replaceAll("'", "''");
  const safeClosedLoopId = closedLoopId.replaceAll("'", "''");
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
    "data_lifecycle_jobs",
    "automations",
    "prompt_versions",
    "memory_schema_versions",
    "domain_definition_versions",
    "memory_items",
    "memory_records",
    "memory_mutation_proposals",
    "memory_snapshots",
    "automation_triggers",
    "run_intents",
    "execution_runs",
    "execution_checkpoints",
    "evidence_snapshots",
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
     DROP TABLE IF EXISTS data_lifecycle_jobs;
     DROP TABLE IF EXISTS evaluation_runs;
     DROP TABLE IF EXISTS evaluation_suites;
     DROP TABLE IF EXISTS delivery_attempts;
     DROP TABLE IF EXISTS delivery_targets;
     DROP TABLE IF EXISTS replay_scenarios;
     DROP TABLE IF EXISTS execution_checkpoints;
     DROP TABLE IF EXISTS run_intents;
     DROP TABLE IF EXISTS automation_triggers;
     DROP TABLE IF EXISTS user_update_memory_record_events;
     DROP TABLE IF EXISTS user_updates;
     DROP TABLE IF EXISTS attention_items;
     DROP TABLE IF EXISTS result_artifacts;
     DROP TABLE IF EXISTS evidence_snapshots;
     DROP TABLE IF EXISTS execution_runs;
     DROP TABLE IF EXISTS memory_record_events;
     DROP TABLE IF EXISTS memory_mutation_proposals;
     DROP TABLE IF EXISTS memory_records;
     DROP TABLE IF EXISTS memory_events;
     DROP TABLE IF EXISTS memory_snapshots;
     DROP TABLE IF EXISTS memory_items;
     DROP TABLE IF EXISTS domain_definition_versions;
     DROP TABLE IF EXISTS memory_schema_versions;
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
    `DELETE FROM data_lifecycle_jobs;
     DELETE FROM evaluation_runs;
     DELETE FROM evaluation_suites;
     DELETE FROM delivery_attempts;
     DELETE FROM delivery_targets;
     DELETE FROM replay_scenarios;
     DELETE FROM execution_checkpoints;
     DELETE FROM run_intents;
     DELETE FROM automation_triggers;
     DELETE FROM user_update_memory_record_events;
     DELETE FROM user_updates;
     DELETE FROM attention_items;
     DELETE FROM result_artifacts;
     DELETE FROM evidence_snapshots;
     DELETE FROM execution_runs;
     DELETE FROM memory_record_events;
     DELETE FROM memory_mutation_proposals;
     DELETE FROM memory_records;
     DELETE FROM memory_events;
     DELETE FROM memory_snapshots;
     DELETE FROM memory_items;
     DELETE FROM domain_definition_versions;
     DELETE FROM memory_schema_versions;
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
     WHERE id IN ('${safeAutomationId}','${safeClosedLoopId}')`,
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
  const consumedScheduledRuns = await Promise.all([
    request("/internal/executions/consume", { method: "POST" }),
    request("/internal/executions/consume", { method: "POST" }),
  ]);
  assert.ok(consumedScheduledRuns.every(({ response }) => response.status === 200));
  const closedLoopRunPage = await request(`/api/automations/${closedLoopId}/runs`);
  const closedLoopScheduledRuns = closedLoopRunPage.body.runs.filter(
    (run) => run.trigger === "scheduled"
      && run.scheduledFor === "2000-01-01T00:00:00.000Z",
  );
  assert.equal(closedLoopScheduledRuns.length, 1);
  const closedLoopRun2 = closedLoopScheduledRuns[0];
  assert.equal(closedLoopRun2.status, "succeeded");
  assert.equal(closedLoopRun2.memoryVersion, 2);
  assert.match(closedLoopRun2.compiledPrompt, new RegExp(closedLoopMarker));
  const closedLoopRun2Detail = await request(`/api/runs/${closedLoopRun2.id}`);
  assert.ok(closedLoopRun2Detail.body.artifact.structuredResult.changes.some((item) => (
    item.summary.includes(closedLoopMarker) || item.subject.includes(closedLoopMarker)
  )));
  const immutableRun1 = await request(`/api/runs/${closedLoopRun1.body.id}`);
  assert.equal(immutableRun1.body.memoryVersion, 1);
  assert.doesNotMatch(immutableRun1.body.compiledPrompt, new RegExp(closedLoopMarker));

  closedLoopWorkspace = (await request(`/api/automations/${closedLoopId}`)).body;
  const archivedClosedLoop = await request(`/api/automations/${closedLoopId}/archive`, {
    method: "POST",
    body: JSON.stringify({ expectedRevision: closedLoopWorkspace.automation.revision }),
  });
  assert.equal(archivedClosedLoop.response.status, 204);
  const deletedClosedLoop = await request(`/api/automations/${closedLoopId}`, {
    method: "DELETE",
    body: JSON.stringify({
      expectedRevision: closedLoopWorkspace.automation.revision + 1,
      confirmationName: closedLoopWorkspace.automation.name,
    }),
  });
  assert.equal(deletedClosedLoop.response.status, 204);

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
  assert.equal(
    deleted.response.status,
    204,
    `delete failed: ${JSON.stringify(deleted.body)}\n${serverOutput.slice(-4_000)}`,
  );
  const missing = await request(`/api/automations/${automationId}`);
  assert.equal(missing.response.status, 404);
});

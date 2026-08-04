import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

const root = process.cwd();

test("the standard unit script assigns each test file once and uses the required loaders", () => {
  const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const commands = packageJson.scripts["test:unit"].split(/\s+&&\s+/);
  const testFiles = commands.flatMap((command) => (
    [...command.matchAll(/(?:^|\s)(tests\/[\w./-]+\.test\.(?:mjs|ts|tsx))(?=\s|$)/g)]
      .map((match) => match[1])
  ));
  assert.equal(new Set(testFiles).size, testFiles.length);
  assert.equal(testFiles.length, 39);
  for (const file of testFiles) assert.equal(existsSync(join(root, file)), true, file);

  const plainCommand = commands.find((command) => command.startsWith("node --test "));
  const stripCommand = commands.find((command) => command.includes("--experimental-strip-types"));
  const loaderCommand = commands.find((command) => command.includes("node-cloudflare-loader.mjs"));
  assert.ok(plainCommand);
  assert.ok(stripCommand);
  assert.ok(loaderCommand);
  for (const file of [
    "tests/automation-erasure-guard.test.ts",
    "tests/evidence-current-authoring.test.ts",
    "tests/memory-kernel.test.ts",
    "tests/portfolio-provider.test.ts",
    "tests/publication-pipeline-lineage.test.ts",
    "tests/schedule.test.ts",
  ]) {
    assert.equal(stripCommand.includes(file), false, file);
    assert.equal(loaderCommand.includes(file), true, file);
    assert.equal(testFiles.filter((candidate) => candidate === file).length, 1, file);
  }
  const governanceFile = "tests/prompt-version-governance.test.mjs";
  assert.equal(plainCommand.includes(governanceFile), true, governanceFile);
  assert.equal(stripCommand.includes(governanceFile), false, governanceFile);
  assert.equal(loaderCommand.includes(governanceFile), false, governanceFile);
  assert.equal(testFiles.filter((candidate) => candidate === governanceFile).length, 1, governanceFile);
  for (const file of [
    "tests/migration-epoch-manifest.test.mjs",
    "tests/migration-epoch-baseline.test.mjs",
    "tests/migration-epoch-runner.test.mjs",
  ]) {
    assert.equal(plainCommand.includes(file), true, file);
    assert.equal(stripCommand.includes(file), false, file);
    assert.equal(loaderCommand.includes(file), false, file);
    assert.equal(testFiles.filter((candidate) => candidate === file).length, 1, file);
  }
});

const expectedRoutes = new Map(Object.entries({
  "app/api/approvals/route.ts": ["GET"],
  "app/api/attention-items/[id]/actions/route.ts": ["POST"],
  "app/api/attention-items/route.ts": ["GET"],
  "app/api/automations/[id]/archive/route.ts": ["POST"],
  "app/api/automations/[id]/deliveries/route.ts": ["GET", "POST"],
  "app/api/automations/[id]/domain/route.ts": ["GET", "POST"],
  "app/api/automations/[id]/erasure/preview/route.ts": ["POST"],
  "app/api/automations/[id]/evaluations/route.ts": ["GET", "POST"],
  "app/api/automations/[id]/export/route.ts": ["POST"],
  "app/api/automations/[id]/memory-mutations/[proposalId]/approve/route.ts": ["POST"],
  "app/api/automations/[id]/memory-mutations/[proposalId]/rebase/route.ts": ["POST"],
  "app/api/automations/[id]/memory-mutations/[proposalId]/reject/route.ts": ["POST"],
  "app/api/automations/[id]/memory-mutations/[proposalId]/supersede/route.ts": ["POST"],
  "app/api/automations/[id]/memory-mutations/preview/route.ts": ["POST"],
  "app/api/automations/[id]/memory/restore/preview/route.ts": ["POST"],
  "app/api/automations/[id]/memory/route.ts": ["GET"],
  "app/api/automations/[id]/prompt-preview/route.ts": ["GET"],
  "app/api/automations/[id]/prompt-versions/route.ts": ["POST"],
  "app/api/automations/[id]/prompts/restore/route.ts": ["POST"],
  "app/api/automations/[id]/prompts/route.ts": ["GET"],
  "app/api/automations/[id]/route.ts": ["DELETE", "GET", "PATCH"],
  "app/api/automations/[id]/runs/route.ts": ["GET", "POST"],
  "app/api/automations/[id]/triggers/route.ts": ["GET", "PATCH", "POST"],
  "app/api/automations/[id]/triggers/preview/route.ts": ["POST"],
  "app/api/automations/preview/route.ts": ["POST"],
  "app/api/automations/route.ts": ["GET", "POST"],
  "app/api/calendar-providers/route.ts": ["GET"],
  "app/api/dashboard/route.ts": ["GET"],
  "app/api/domain-packs/route.ts": ["GET"],
  "app/api/evidence-adapters/route.ts": ["GET"],
  "app/api/evaluation-suites/[id]/run/route.ts": ["POST"],
  "app/api/exports/[id]/download/route.ts": ["GET"],
  "app/api/exports/[id]/route.ts": ["GET"],
  "app/api/health/ready/route.ts": ["GET"],
  "app/api/hooks/[triggerId]/route.ts": ["POST"],
  "app/api/internal/events/[triggerId]/route.ts": ["POST"],
  "app/api/operations/metrics/route.ts": ["GET"],
  "app/api/runs/[id]/artifact/route.ts": ["GET"],
  "app/api/runs/[id]/evidence/route.ts": ["GET"],
  "app/api/runs/[id]/cancel/route.ts": ["POST"],
  "app/api/runs/[id]/feedback/preview/route.ts": ["POST"],
  "app/api/runs/[id]/replay/route.ts": ["POST"],
  "app/api/runs/[id]/retry/route.ts": ["POST"],
  "app/api/runs/[id]/route.ts": ["GET"],
  "app/internal/data-lifecycle/process/route.ts": ["POST"],
  "app/internal/executions/consume/route.ts": ["POST"],
  "app/internal/executions/reconcile/route.ts": ["POST"],
  "app/internal/retention/route.ts": ["POST"],
  "app/internal/scheduler/dispatch/route.ts": ["POST"],
  "app/internal/scheduler/heartbeat/route.ts": ["GET"],
  "app/internal/scheduler/tick/route.ts": ["POST"],
}));

test("run evidence API is owner-scoped, artifact-independent, and private", () => {
  const route = readFileSync(join(root, "app/api/runs/[id]/evidence/route.ts"), "utf8");
  const client = readFileSync(join(root, "lib/client/schedioApi.ts"), "utf8");
  const execution = readFileSync(join(root, "lib/server/executionService.ts"), "utf8");
  const service = execution.slice(
    execution.indexOf("export async function getRunEvidence"),
    execution.indexOf("export async function getRunArtifact"),
  );
  assert.match(route, /actorFromRequest\(request\)/);
  assert.match(route, /getRunEvidence\(actor, id\)/);
  assert.match(route, /private, no-store/);
  assert.doesNotMatch(route, /getRunArtifact|resultArtifacts/);
  assert.match(client, /evidence\(runId: string\)/);
  assert.match(client, /\/api\/runs\/\$\{runId\}\/evidence/);
  assert.match(service, /readRunWithOwnership\(actor, runId\)/);
  assert.match(service, /RUN_EVIDENCE_NOT_FOUND/);
  assert.match(service, /RUN_EVIDENCE_LINEAGE_INTEGRITY_FAILED/);
  assert.doesNotMatch(service, /artifactReadContext|getRunArtifact/);
});

test("run artifact API returns the exact artifact identity and defaults to no raw output", () => {
  const route = readFileSync(join(root, "app/api/runs/[id]/artifact/route.ts"), "utf8");
  const client = readFileSync(join(root, "lib/client/schedioApi.ts"), "utf8");
  const execution = readFileSync(join(root, "lib/server/executionService.ts"), "utf8");
  const types = readFileSync(join(root, "types/automation.ts"), "utf8");
  const service = execution.slice(
    execution.indexOf("export async function getRunArtifact"),
    execution.indexOf("export async function dispatchDueAutomations"),
  );
  const payload = types.slice(
    types.indexOf("export interface RunArtifactPayload"),
    types.indexOf("export type RunEvidenceRequirementState"),
  );
  assert.match(route, /private, no-store/);
  assert.match(client, /artifact\(runId: string, includeRaw = false\)/);
  assert.match(service, /artifactId: artifact\.id/);
  assert.match(service, /runId,/);
  assert.match(service, /automationId: target\.automation\.id/);
  assert.match(payload, /artifactId: string/);
});

function routeFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = join(directory, entry.name);
    if (entry.isDirectory()) return routeFiles(target);
    return entry.name === "route.ts" ? [relative(root, target).replaceAll("\\", "/")] : [];
  });
}

function methodsFor(route) {
  const source = readFileSync(join(root, route), "utf8");
  return [...source.matchAll(/^export async function (GET|POST|PATCH|DELETE|PUT)\b/gm)]
    .map((match) => match[1])
    .sort();
}

test("공개·내부 API 라우트와 HTTP method 목록을 명시적으로 고정한다", () => {
  const actualRoutes = routeFiles(join(root, "app")).sort();
  assert.deepEqual(actualRoutes, [...expectedRoutes.keys()].sort());
  for (const [route, methods] of expectedRoutes) {
    assert.deepEqual(methodsFor(route), [...methods].sort(), route);
  }
});

test("제거된 일괄 변경·동기 export API가 다시 노출되지 않는다", () => {
  const removedRoutes = [
    "app/api/automations/[id]/memory-events/route.ts",
    "app/api/automations/[id]/memory/restore/route.ts",
    "app/api/runs/[id]/updates/route.ts",
  ];
  for (const route of removedRoutes) assert.equal(existsSync(join(root, route)), false, route);
  assert.deepEqual(methodsFor("app/api/automations/[id]/export/route.ts"), ["POST"]);
});

test("dashboard API와 client는 bounded from/to occurrence range를 전달한다", () => {
  const route = readFileSync(join(root, "app/api/dashboard/route.ts"), "utf8");
  const handler = readFileSync(join(root, "lib/server/dashboardRoute.ts"), "utf8");
  const client = readFileSync(join(root, "lib/client/schedioApi.ts"), "utf8");
  assert.match(route, /createDashboardGetHandler/);
  assert.match(handler, /resolveDashboardDateRange/);
  assert.match(handler, /params\.get\("from"\)/);
  assert.match(handler, /params\.get\("to"\)/);
  assert.match(handler, /DASHBOARD_RANGE_INVALID/);
  assert.match(client, /params\.set\("from", range\.from\)/);
  assert.match(client, /params\.set\("to", range\.to\)/);
});

test("adapter operations metrics reuse the owned 24h API without a domain-specific route", () => {
  const execution = readFileSync(join(root, "lib/server/executionService.ts"), "utf8");
  const client = readFileSync(join(root, "lib/client/schedioApi.ts"), "utf8");
  const dashboard = readFileSync(join(root, "components/SchedioDashboard.tsx"), "utf8");
  const metrics = execution.slice(
    execution.indexOf("export async function getOperationalMetrics"),
    execution.indexOf("export async function readiness"),
  );
  assert.match(metrics, /\.leftJoin\(evidenceSnapshots, and\(/);
  assert.match(metrics, /eq\(evidenceSnapshots\.runId, executionRuns\.id\)/);
  assert.match(metrics, /eq\(evidenceSnapshots\.automationId, executionRuns\.automationId\)/);
  assert.match(metrics, /eq\(automations\.ownerId, actor\.ownerId\)/);
  assert.match(metrics, /eq\(automations\.workspaceId, actor\.workspaceId\)/);
  assert.match(metrics, /summarizeAdapterOperationalMetrics/);
  assert.match(client, /operationalMetrics\(\)/);
  assert.match(client, /\/api\/operations\/metrics/);
  assert.match(dashboard, /schedioApi\.operationalMetrics\(\)/);
  assert.doesNotMatch(metrics, /finance|portfolio|technology|news/i);
});

test("schedule mutation preview is owner-scoped, read-only, and reuses exact normalization and calendar calculation", () => {
  const route = readFileSync(join(root, "app/api/automations/[id]/triggers/preview/route.ts"), "utf8");
  const repository = readFileSync(join(root, "lib/server/platformRepository.ts"), "utf8");
  const client = readFileSync(join(root, "lib/client/schedioApi.ts"), "utf8");
  for (const token of [
    "actorFromRequest(request)",
    "previewScheduleTriggerMutation",
    "readJson",
  ]) assert.ok(route.includes(token), `missing schedule preview route contract: ${token}`);

  const ownership = repository.slice(
    repository.indexOf("async function assertOwnedAutomationReadOnly"),
    repository.indexOf("function schedulePreviewState"),
  );
  for (const token of [
    "getDb().select",
    "eq(automations.id, automationId)",
    "eq(automations.ownerId, actor.ownerId)",
    "eq(automations.workspaceId, actor.workspaceId)",
  ]) assert.ok(ownership.includes(token), `missing read-only ownership contract: ${token}`);
  assert.equal(ownership.includes("claimLegacyRows"), false);

  const preview = repository.slice(
    repository.indexOf("export async function previewScheduleTriggerMutation"),
    repository.indexOf("export async function createTrigger"),
  );
  for (const token of [
    "assertOwnedAutomationReadOnly(actor, automationId)",
    "validateScheduleTriggerInput",
    "issueSchedulePreviewGuard",
    "projectedNextRunAt",
    'throw new AppError("VERSION_CONFLICT"',
    "normalizedDraft",
    "changeSummary",
  ]) assert.ok(preview.includes(token), `missing schedule preview service contract: ${token}`);
  for (const forbidden of ["getD1()", ".insert(", ".update(", "recordOperation(", "platformId("]) {
    assert.equal(preview.includes(forbidden), false, `schedule preview must not write: ${forbidden}`);
  }
  assert.ok(client.includes("/triggers/preview"));
  assert.ok(client.includes("ScheduleTriggerMutationPreview"));
});

test("guarded schedule saves fail closed before writes and direct API inputs keep the guard optional", () => {
  const repository = readFileSync(join(root, "lib/server/platformRepository.ts"), "utf8");
  const types = readFileSync(join(root, "types/platform.ts"), "utf8");
  const create = repository.slice(
    repository.indexOf("export async function createTrigger"),
    repository.indexOf("export async function updateTrigger"),
  );
  const update = repository.slice(
    repository.indexOf("export async function updateTrigger"),
    repository.indexOf("function mapDeliveryTarget"),
  );
  for (const source of [create, update]) {
    assert.ok(source.includes("schedulePreviewGuardMatches"));
    assert.ok(source.includes("throw previewStale()"));
    assert.ok(source.indexOf("schedulePreviewGuardMatches") < source.indexOf("getD1()"), "stale guard must fail before write access");
  }
  assert.match(types, /previewGuard\?: ScheduleTriggerPreviewGuard/);
  assert.match(repository, /"PREVIEW_STALE"[\s\S]*409/);
});

test("guarded schedule ownership is read-only before every validation and unguarded compatibility is preserved", () => {
  const repository = readFileSync(join(root, "lib/server/platformRepository.ts"), "utf8");
  const create = repository.slice(
    repository.indexOf("export async function createTrigger"),
    repository.indexOf("export async function updateTrigger"),
  );
  const update = repository.slice(
    repository.indexOf("export async function updateTrigger"),
    repository.indexOf("function mapDeliveryTarget"),
  );
  assert.match(create, /input\?\.triggerType === "schedule" && input\.previewGuard !== undefined/);
  assert.match(update, /input\?\.previewGuard !== undefined/);
  for (const source of [create, update]) {
    assert.match(source, /if \(guardedSchedule\) await assertOwnedAutomationReadOnly\(actor, automationId\)/);
    assert.match(source, /else await assertOwnedAutomation\(actor, automationId\)/);
    assert.ok(source.indexOf("assertOwnedAutomationReadOnly") < source.indexOf("schedulePreviewGuardMatches"));
  }
});

test("schedule capacity is enforced by the insert mutation and version insertion is existence-bound", () => {
  const repository = readFileSync(join(root, "lib/server/platformRepository.ts"), "utf8");
  const create = repository.slice(
    repository.indexOf("export async function createTrigger"),
    repository.indexOf("export async function updateTrigger"),
  );
  for (const token of [
    "INSERT INTO automation_triggers",
    "SELECT ?, ?, 'schedule'",
    "WHERE ${scheduleTriggerCapacityPredicateSql}",
    "FROM automation_triggers AS trigger",
    "trigger.active_version_id = ?",
    "results[0]?.meta.changes !== 1",
    "results[1]?.meta.changes !== 1",
  ]) assert.ok(create.includes(token), `missing atomic schedule capacity contract: ${token}`);
  assert.equal(create.includes("const existing = await getDb().select"), false);
});

test("schedule version authoring pins verified current compiler lineage and appends after MAX(version)", () => {
  const repository = readFileSync(join(root, "lib/server/platformRepository.ts"), "utf8");
  const create = repository.slice(
    repository.indexOf("export async function createTrigger"),
    repository.indexOf("export async function updateTrigger"),
  );
  const update = repository.slice(
    repository.indexOf("export async function updateTrigger"),
    repository.indexOf("function mapDeliveryTarget"),
  );

  for (const source of [create, update]) {
    for (const token of [
      "compilerSeedForSchedule",
      "deriveScheduleCompilerLineage",
      "prompt_compiler_version",
      "compiler_base_contract_json",
      "compiler_base_fingerprint",
      "PROMPT_COMPILER_VERSION",
      "compilerLineage.contract",
      "compilerLineage.fingerprint",
    ]) assert.ok(source.includes(token), `missing schedule compiler authoring contract: ${token}`);
    assert.ok(source.indexOf("deriveScheduleCompilerLineage") < source.indexOf("getD1()"));
  }
  assert.match(update, /SELECT COALESCE\(MAX\(version\), 0\) \+ 1/);
  assert.ok(
    update.indexOf("UPDATE automation_triggers")
      < update.indexOf("INSERT INTO schedule_trigger_definition_versions"),
    "CAS pointer update must gate the dependent immutable version insert",
  );
  assert.match(repository, /async function nextScheduleTriggerVersion[\s\S]*orderBy\(desc\(scheduleTriggerDefinitionVersions\.version\)\)/);
  assert.match(repository, /version: projectedVersion/);
  assert.match(repository, /TRIGGER_COMPILER_LINEAGE_UNAVAILABLE/);
  assert.match(repository, /TRIGGER_COMPILER_LINEAGE_INTEGRITY_FAILED/);
});

test("schedule preview reports unsupported event and webhook trigger types precisely", () => {
  const repository = readFileSync(join(root, "lib/server/platformRepository.ts"), "utf8");
  const preview = repository.slice(
    repository.indexOf("export async function previewScheduleTriggerMutation"),
    repository.indexOf("export async function createTrigger"),
  );
  assert.equal((preview.match(/"UNSUPPORTED_TRIGGER_TYPE"/g) ?? []).length, 2);
});

test("occurrence UI wires local dates, exact runs, and proposal lineage", () => {
  const today = readFileSync(join(root, "components/TodayOccurrencePanel.tsx"), "utf8");
  const dashboard = readFileSync(join(root, "components/SchedioDashboard.tsx"), "utf8");
  const detail = readFileSync(join(root, "components/AutomationDetailPanel.tsx"), "utf8");
  assert.match(today, /dashboardRangeToLocalCalendarDays/);
  assert.match(today, /localInclusiveCalendarDaysToDashboardRange/);
  assert.doesNotMatch(today, /range\.from\.slice\(0, 10\)/);
  assert.doesNotMatch(today, /T00:00:00\.000Z/);
  assert.match(today, /pending-approval-\$\{item\.proposalId\}/);
  assert.match(dashboard, /pendingApprovalDetailTarget\(item\)/);
  assert.match(detail, /resolveExactRunSelection\(\s*workspace\.runs/);
  assert.match(detail, /runSelection\.status === "loading"/);
  assert.match(detail, /runSelection\.status === "error"/);
  assert.match(detail, /explicitProposalId/);
});

test("dashboard attention query is owned, deterministic, and bounded at cap plus one", () => {
  const repository = readFileSync(join(root, "lib/server/schedioRepository.ts"), "utf8");
  const projection = repository.slice(
    repository.indexOf("async function dashboardAttentionProjection"),
    repository.indexOf("function mapDashboardTrigger"),
  );
  const dashboard = repository.slice(
    repository.indexOf("export async function getDashboard"),
    repository.indexOf("export async function recordOperation"),
  );

  assert.match(projection, /\.innerJoin\(automations, eq\(attentionItems\.automationId, automations\.id\)\)/);
  assert.match(projection, /eq\(automations\.ownerId, actor\.ownerId\)/);
  assert.match(projection, /eq\(automations\.workspaceId, actor\.workspaceId\)/);
  assert.match(projection, /eq\(attentionItems\.status, "open"\)/);
  assert.match(
    projection,
    /\.orderBy\(desc\(attentionItems\.createdAt\), desc\(attentionItems\.id\)\)/,
  );
  assert.match(projection, /\.limit\(DASHBOARD_ATTENTION_CAP \+ 1\)/);
  assert.equal((projection.match(/\.from\(attentionItems\)/g) ?? []).length, 1);
  assert.doesNotMatch(projection, /listAttentionItems/);
  assert.match(dashboard, /dashboardAttentionProjection\(actor\)/);
  assert.doesNotMatch(dashboard, /listAttentionItems\(actor/);
  assert.match(dashboard, /\.\.\.attention/);
});

test("제품 클라이언트와 UI는 canonical MemoryRecord·proposal API만 사용한다", () => {
  const clientAndUi = [
    "lib/client/schedioApi.ts",
    "components/AutomationDetailPanel.tsx",
    "components/CreateScheduleDialog.tsx",
    "components/ResultWorkspace.tsx",
  ].map((file) => readFileSync(join(root, file), "utf8")).join("\n");
  for (const forbidden of [
    "/memory-events",
    "/updates",
    "initialMemoryItems",
    "memoryItems",
    "exportUrl",
  ]) {
    assert.doesNotMatch(clientAndUi, new RegExp(forbidden));
  }
  assert.match(clientAndUi, /memory-mutations\/preview/);
  assert.match(clientAndUi, /feedback\/preview/);
  assert.match(clientAndUi, /memory\/restore\/preview/);
  assert.match(clientAndUi, /createExportJob/);
});

test("Workerd positive automation-create fixtures echo the exact server compiler preview", () => {
  const integration = readFileSync(join(root, "tests/api-integration.test.mjs"), "utf8");
  const directCreateRequests = integration.match(/request\("\/api\/automations", \{/g) ?? [];
  const helperCalls = integration.match(/await createAutomationFromExactPreview\(/g) ?? [];

  assert.equal(directCreateRequests.length, 1, "only the shared submit helper may issue automation create");
  assert.equal(helperCalls.length, 7, "every positive create fixture must use the exact-preview helper");
  assert.match(
    integration,
    /async function submitAutomationCreate\(input\)[\s\S]*request\("\/api\/automations", \{[\s\S]*body: JSON\.stringify\(input\)/,
  );
  assert.match(
    integration,
    /async function createAutomationFromExactPreview\(draft, preview\)[\s\S]*preview\.response\.status, 200[\s\S]*submitAutomationCreate\(\{[\s\S]*compilerPreview: preview\.body\.compilerPreview/,
  );

  for (const [draft, preview] of [
    ["draft", "preview"],
    ["registryDraft", "registryPreview"],
    ["approvalDraft", "approvalPreview"],
    ["portfolioDraft", "portfolioPreview"],
    ["explicitUiPortfolioDraft", "explicitUiPortfolioPreview"],
    ["closedLoopDraft", "closedLoopPreview"],
    ["qualityDraft", "qualityPreview"],
  ]) {
    assert.match(
      integration,
      new RegExp(`const ${preview} = await request\\(\"/api/automations/preview\"`),
    );
    assert.match(
      integration,
      new RegExp(`createAutomationFromExactPreview\\(\\s*${draft},\\s*${preview},?\\s*\\)`),
    );
  }
});

test("default-switch child harness reaches the current migration epoch before runtime import", () => {
  const child = readFileSync(
    join(root, "tests/evidence-registry-default-switch.integration.mjs"),
    "utf8",
  );

  for (const token of [
    "loadAndVerifyManifest()",
    "inspectSqliteFile(",
    "schedio-ephemeral-empty-backup-v1",
    "sourceDbIdentifier: snapshot.dbIdentifier",
    "createMigrationPlan(snapshot, manifest",
    "approvePlan: plan.planDigest",
    "new SqliteEpochAdapter(process.env.SCHEDIO_SQLITE_PATH, snapshot.dbIdentifier)",
    'assert.equal(migrated.kind, "epoch_current")',
    'database.prepare("PRAGMA foreign_key_check")',
  ]) assert.ok(child.includes(token), `missing child epoch contract: ${token}`);

  assert.doesNotMatch(child, /\breaddir\b|baselineMigrations|migrationFiles|path\.join\([^\n]*"drizzle"/);
  const migrationAppliedAt = child.indexOf("const migrated = await applyMigrationPlan");
  const runtimeImportedAt = child.indexOf('await import("../scripts/node-cloudflare-runtime.mjs")');
  assert.ok(migrationAppliedAt >= 0);
  assert.ok(runtimeImportedAt > migrationAppliedAt, "runtime must import only after epoch migration");
});

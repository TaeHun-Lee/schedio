import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

const root = process.cwd();

const expectedRoutes = new Map(Object.entries({
  "app/api/approvals/route.ts": ["GET"],
  "app/api/attention-items/[id]/actions/route.ts": ["POST"],
  "app/api/attention-items/route.ts": ["GET"],
  "app/api/automations/[id]/archive/route.ts": ["POST"],
  "app/api/automations/[id]/deliveries/route.ts": ["GET", "POST"],
  "app/api/automations/[id]/domain/route.ts": ["GET", "POST"],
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
  "app/api/automations/preview/route.ts": ["POST"],
  "app/api/automations/route.ts": ["GET", "POST"],
  "app/api/dashboard/route.ts": ["GET"],
  "app/api/domain-packs/route.ts": ["GET"],
  "app/api/evaluation-suites/[id]/run/route.ts": ["POST"],
  "app/api/exports/[id]/download/route.ts": ["GET"],
  "app/api/exports/[id]/route.ts": ["GET"],
  "app/api/health/ready/route.ts": ["GET"],
  "app/api/hooks/[triggerId]/route.ts": ["POST"],
  "app/api/internal/events/[triggerId]/route.ts": ["POST"],
  "app/api/operations/metrics/route.ts": ["GET"],
  "app/api/runs/[id]/artifact/route.ts": ["GET"],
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
}));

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

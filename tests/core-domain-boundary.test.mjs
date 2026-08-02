import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const roots = [
  "db/schema.ts",
  "types/automation.ts",
  "types/domain.ts",
  "types/platform.ts",
  "lib/server/auth.ts",
  "lib/server/dataLifecycle.ts",
  "lib/server/errors.ts",
  "lib/server/executionService.ts",
  "lib/server/inputAdapters.ts",
  "lib/server/memoryKernelRepository.ts",
  "lib/server/modelGateway.ts",
  "lib/server/platformRepository.ts",
  "lib/server/schedioRepository.ts",
  "lib/server/validation.ts",
  "lib/memoryKernel.ts",
  "lib/memoryUiSchema.ts",
  "lib/resultIntegrity.ts",
  "lib/reportProjection.ts",
  "lib/promptCompiler.ts",
  "lib/promptSerialization.ts",
  "lib/executionVariables.ts",
  "lib/compilerPreviewContract.ts",
  "components/AutomationDetailPanel.tsx",
  "components/CreateScheduleDialog.tsx",
  "components/MemorySchemaRenderer.tsx",
  "components/ReportDataRenderer.tsx",
  "components/ResultWorkspace.tsx",
  "components/SchedioDashboard.tsx",
];
const forbidden = /finance|financial|portfolio|market|technology|news|position|transaction|symbol|quantity|averageCost/i;
const allowedGenericUses = new Map([
  ["lib/memoryUiSchema.ts", [
    /함수, symbol, bigint, undefined를 포함하지 않는 JSON 값/,
    /Object\.getOwnPropertySymbols\(item\).*symbol 속성은 JSON 계약/,
  ]],
  ["lib/promptSerialization.ts", [
    /Object\.getOwnPropertySymbols\(value\)/,
    /cannot contain symbol properties/,
  ]],
]);

test("core renderer, server, schema, and shared types contain no business-domain branches", () => {
  const violations = roots.flatMap((path) => readFileSync(resolve(path), "utf8")
    .split(/\r?\n/)
    .map((line, index) => ({ path, line: index + 1, text: line.trim() }))
    .filter((entry) => forbidden.test(entry.text))
    .filter((entry) => !(allowedGenericUses.get(path) ?? []).some((pattern) => pattern.test(entry.text))));
  assert.deepEqual(violations, []);
});

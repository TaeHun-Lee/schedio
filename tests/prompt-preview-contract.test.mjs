import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function source(path) {
  return readFile(new URL(path, root), "utf8");
}

test("create preview API가 trigger별 v3 prompt DTO와 primary 호환 투영을 연결한다", async () => {
  const [types, repository, route, client] = await Promise.all([
    source("types/automation.ts"),
    source("lib/server/schedioRepository.ts"),
    source("app/api/automations/preview/route.ts"),
    source("lib/client/schedioApi.ts"),
  ]);

  assert.match(types, /interface AutomationScheduleFinalPreview extends ScheduleTriggerPreview/);
  assert.match(types, /triggerPreviewId: string;/);
  assert.match(types, /promptCompilerVersion: string;/);
  assert.match(types, /compiledPrompt: string;/);
  assert.match(types, /compilerInput: PromptCompilerInputContract;/);
  assert.match(types, /compilerInputFingerprint: string;/);
  assert.match(types, /compilerPreview: AutomationCreateCompilerPreview;/);
  assert.match(types, /interface CreateAutomationInput extends CreateAutomationDraftInput/);
  assert.match(types, /scheduleTriggers: AutomationScheduleFinalPreview\[\];/);
  assert.match(types, /Compatibility projection of the first schedule trigger's compiled prompt/);

  assert.match(repository, /compileScheduleTriggerPreviews\(\{/);
  assert.match(repository, /scheduleTriggers: draft\.scheduleFinalPreviews/);
  assert.match(repository, /compiledPrompt: scheduleFinalPreviews\[0\]\.compiledPrompt/);
  assert.match(repository, /const draft = await draftEntitiesForRequest\([\s\S]*submittedCompilerPreview\.scheduleTriggers/);
  assert.match(repository, /assertCompilerPreviewParity\(\{/);
  assert.match(repository, /assertCompilerPreviewParity\(\{[\s\S]*const \{ automation, promptVersion, kernel \} = draft;[\s\S]*const d1 = getD1\(\)/);
  assert.match(repository, /compilerPreviewFingerprint: createInputFingerprint/);
  assert.match(repository, /compilerPreview: submittedCompilerPreview/);
  assert.match(repository, /promptVersion\.instruction,[\s\S]*promptVersion\.outputInstruction/);
  assert.match(repository, /for \(const \[scheduleIndex, schedule\] of draft\.scheduleTriggers\.entries\(\)\)/);
  assert.match(repository, /JSON\.stringify\(schedule\.contextVariables\)/);
  assert.match(repository, /JSON\.stringify\(compilerBase\.compilerInput\)/);
  assert.match(repository, /compilerBase\.compilerInputFingerprint/);
  assert.match(repository, /initialMemoryKernelStatements\(d1, kernel\)/);
  assert.match(route, /validateAutomationPreview/);
  assert.match(route, /previewAutomation/);
  assert.match(client, /Promise<AutomationPreviewPayload>|api<AutomationPreviewPayload>/);
});

test("create final preview UI는 requirements, schedule prompts, memory를 human-first로 표시한다", async () => {
  const ui = await source("components/CreateScheduleDialog.tsx");
  assert.match(ui, /데이터·근거 요구사항/);
  assert.match(ui, /schedule\.triggerPreviewId/);
  assert.match(ui, /schedule\.promptCompilerVersion/);
  assert.match(ui, /schedule\.compiledPrompt/);
  assert.match(ui, /compilerPreview: preview\.compilerPreview/);
  assert.match(ui, /초기 MemorySnapshot 최종 미리보기/);
  assert.match(ui, /고급: 데이터·근거 계약 JSON/);
  assert.match(ui, /고급: 초기 MemorySnapshot JSON/);
});

test("scheduled label/context와 historical compiler identity가 pinned execution 경계로 전달된다", async () => {
  const execution = await source("lib/server/executionService.ts");
  assert.match(execution, /triggerLabel: version\.label/);
  assert.match(execution, /contextVariables: version\.contextVariablesJson/);
  assert.match(execution, /promptCompilerVersion: input\.mode === "same_evidence"/);
  assert.match(execution, /\? checkpoint\.promptCompilerVersion/);
  assert.match(execution, /: PROMPT_COMPILER_VERSION/);
  assert.match(execution, /const variableOverrides = sanitizeCallerVariables\(input\.variableOverrides\)/);
  assert.match(execution, /replayCompiledPrompt\(target\.run\.compiledPrompt, variableOverrides\)/);
  assert.match(execution, /buildPromptCompilerInput\(\{/);
  assert.match(execution, /fingerprintPromptCompilerInput\(compilerInputContract\)/);
  assert.match(execution, /assertPinnedCompilerInputContract\(\{/);
  assert.match(execution, /buildPromptCompilerDerivation\(\{/);
  assert.match(execution, /compilerBaseContract: version\.compilerBaseContractJson/);
  assert.match(execution, /LEGACY_COMPILER_INPUT_IDENTITIES/);
  assert.match(execution, /evidenceSnapshotId: intent\.executionInputJson\.compilerInputContract\?\.evidence\.snapshotId/);
});

test("server-owned execution variables are rejected before schedule writes", async () => {
  const [validation, adapters, variables] = await Promise.all([
    source("lib/server/validation.ts"),
    source("lib/server/inputAdapters.ts"),
    source("lib/executionVariables.ts"),
  ]);
  assert.match(validation, /isReservedExecutionVariableKey\(key\)/);
  assert.match(adapters, /isReservedExecutionVariableKey\(safeKey\)/);
  assert.match(adapters, /buildExecutionVariables\(\{/);
  assert.match(variables, /automationPurpose/);
  assert.match(variables, /scheduledFor/);
  assert.match(variables, /\.\.\.callerVariables,[\s\S]*automationPurpose:[\s\S]*scheduledFor/);
});

test("public create freshness, replay/evaluation no-write, and v3.1 lineage are fail-closed", async () => {
  const [validation, repository, execution, platform, evaluation, adapters, previewContract, schema, migration, guard] = await Promise.all([
    source("lib/server/validation.ts"),
    source("lib/server/schedioRepository.ts"),
    source("lib/server/executionService.ts"),
    source("lib/server/platformRepository.ts"),
    source("lib/server/evaluationService.ts"),
    source("lib/server/inputAdapters.ts"),
    source("lib/compilerPreviewContract.ts"),
    source("db/schema.ts"),
    source("drizzle/0024_compiler_input_lineage.sql"),
    source("drizzle/0025_compiler_input_lineage_guards.sql"),
  ]);
  assert.match(validation, /requireCompilerPreview && input\.compilerPreview === undefined/);
  assert.match(repository, /const serverNow = new Date\(\)[\s\S]*detachedCompilerPreview\(input\.compilerPreview, serverNow\)[\s\S]*const d1 = getD1\(\)/);
  assert.doesNotMatch(repository, /const now = submittedCompilerPreview\?\.capturedAt/);
  assert.ok(execution.indexOf("sanitizeCallerVariables(input.variableOverrides)") < execution.indexOf("insert(replayScenarios)"));
  assert.ok(platform.indexOf("sanitizeCallerVariables(fixture.variables)") < platform.indexOf("insert(evaluationSuites)"));
  assert.ok(evaluation.indexOf("sanitizeCallerVariables(fixture.variables)") < evaluation.indexOf("insert(evaluationRuns)"));
  assert.match(adapters, /\[\.\.\.safeKey\]\.length > MAX_VARIABLE_KEY_CODE_POINTS/);
  assert.match(adapters, /normalizedKeys\.has\(normalizedKey\)/);
  assert.doesNotMatch(adapters, /key\.trim\(\)\.slice\(0, 80\)/);
  assert.match(previewContract, /Reflect\.ownKeys\(value\)/);
  assert.match(previewContract, /CREATE_COMPILER_PREVIEW_KEYS/);
  assert.match(schema, /compilerBaseContractJson/);
  assert.match(schema, /compilerDerivationFingerprint/);
  assert.match(migration, /schedule_trigger_compiler_lineage_validate_insert/);
  assert.match(migration, /run_intent_compiler_lineage_validate_insert/);
  assert.match(migration, /schedio-prompt-compiler-v3\.1/);
  assert.match(guard, /run_intent_compiler_lineage_v31_required_insert/);
  assert.match(guard, /json_type\(NEW\.`execution_input_json`, '\$\.compilerInputContract'\) IS NULL/);
  assert.match(guard, /IS NOT NEW\.`prompt_version_id`/);
});

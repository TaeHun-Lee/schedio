import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = process.cwd();

test("run page validates after ownership and uses one owned composite artifact-marker query", () => {
  const route = readFileSync(join(root, "app/api/automations/[id]/runs/route.ts"), "utf8");
  const execution = readFileSync(join(root, "lib/server/executionService.ts"), "utf8");
  const service = execution.slice(
    execution.indexOf("export async function listRuns"),
    execution.indexOf("export async function actOnAttentionItem"),
  );
  const repository = readFileSync(join(root, "lib/server/schedioRepository.ts"), "utf8");
  const workspace = repository.slice(
    repository.indexOf("export async function getAutomationWorkspace"),
    repository.indexOf("export async function recordOperation"),
  );

  assert.match(route, /searchParams\.getAll\("cursor"\)/);
  assert.match(route, /searchParams\.getAll\("limit"\)/);
  assert.ok(service.indexOf("assertOwnedAutomation(actor, automationId)") < service.indexOf("parseRunPageQuery"));
  for (const token of [
    '"RUN_CURSOR_INVALID"',
    "error.code,",
    "400,",
    "eq(automations.ownerId, actor.ownerId)",
    "eq(automations.workspaceId, actor.workspaceId)",
    ".innerJoin(automations, eq(executionRuns.automationId, automations.id))",
    ".leftJoin(resultArtifacts, eq(resultArtifacts.runId, executionRuns.id))",
    "artifactId: resultArtifacts.id",
    ".orderBy(desc(executionRuns.createdAt), desc(executionRuns.id))",
    "lt(executionRuns.id, cursor.id)",
    ".limit(limit + 1)",
    "encodeRunCursor(lastRun)",
  ]) assert.ok(service.includes(token), `missing run page contract: ${token}`);
  assert.equal((service.match(/\.from\(executionRuns\)/g) ?? []).length, 1);
  assert.equal(service.includes("resultArtifacts.rawOutput"), false);
  assert.equal(service.includes("resultArtifacts.structuredResultJson"), false);
  assert.match(workspace, /\.orderBy\(desc\(executionRuns\.createdAt\), desc\(executionRuns\.id\)\)/);
  assert.match(workspace, /encodeRunCursor\(runPage\.at\(-1\)!\)/);
  assert.doesNotMatch(workspace, /rawOutput: resultArtifacts\.rawOutput[,\n]/);
});

test("client keeps cursor opaque and supports an optional bounded page size", () => {
  const client = readFileSync(join(root, "lib/client/schedioApi.ts"), "utf8");
  const method = client.slice(client.indexOf("runs(id: string"), client.indexOf("retry(runId: string)"));
  assert.match(method, /runs\(id: string, cursor\?: string, limit\?: number\)/);
  assert.match(method, /new URLSearchParams\(\)/);
  assert.match(method, /searchParams\.set\("cursor", cursor\)/);
  assert.match(method, /searchParams\.set\("limit", String\(limit\)\)/);
  assert.match(method, /api<RunPagePayload>/);
  assert.doesNotMatch(method, /decodeRunCursor|JSON\.parse|atob/);
});

test("history UI selects page-two artifacts exactly and rejects stale pagination responses", () => {
  const detail = readFileSync(join(root, "components/AutomationDetailPanel.tsx"), "utf8");
  const artifactCallIndex = detail.indexOf("schedioApi.artifact(runId)");
  const artifactEffect = detail.slice(
    detail.lastIndexOf("useEffect(() => {", artifactCallIndex),
    detail.indexOf("useEffect(() => {", artifactCallIndex),
  );
  const history = detail.slice(
    detail.indexOf("function RunHistoryTab"),
    detail.length,
  );
  for (const token of [
    "artifactIdForRun(selectedRun)",
    "artifactRequestSequence.current",
    "schedioApi.artifact(runId)",
    'status: "not_found"',
    'status: "integrity_error"',
    'status: "error"',
    'data-testid="run-artifact-not-found"',
    'data-testid="run-artifact-integrity-error"',
    'data-testid="run-artifact-error"',
    "다른 실행 결과로 대체하지 않습니다",
    "setArtifactRetryToken",
  ]) assert.ok(detail.includes(token), `missing exact artifact UI contract: ${token}`);
  assert.equal(artifactEffect.includes("latestResultRun"), false);
  for (const token of [
    "pageRequestSequence.current",
    "activeAutomationId.current !== automationId",
    "!mounted.current",
    "inFlight.current",
    "mergeUniqueRunsById(current, page.runs)",
    "page.nextCursor === requestedCursor",
    'data-testid="run-history-page-error"',
    "artifactIdForRun(run)",
  ]) assert.ok(history.includes(token), `missing history page state contract: ${token}`);
});

test("domainData renderer binds only the selected ready exact artifact data and schema", () => {
  const detail = readFileSync(join(root, "components/AutomationDetailPanel.tsx"), "utf8");
  const result = readFileSync(join(root, "components/ResultWorkspace.tsx"), "utf8");
  const exactPanel = result.slice(
    result.indexOf("export function ExactDomainDataPanel"),
    result.indexOf("function ResultItemCard"),
  );
  for (const token of [
    'state === "ready"',
    "artifact.runId !== runId",
    "artifact.structuredResult.domainData",
    "schema={artifact.reportSchema}",
    "compatibilityMode={artifact.compatibility.mode}",
    '"domain-data-loading"',
    '"domain-data-not-found"',
    '"domain-data-integrity-error"',
    '"domain-data-error"',
  ]) assert.ok(exactPanel.includes(token), `missing exact domainData contract: ${token}`);
  assert.equal(exactPanel.includes("latestResultRun"), false);
  assert.equal(result.includes("data={result.domainData}"), false);
  assert.match(detail, /artifactLoadState=\{selectedArtifactId/);
  assert.match(detail, /selectedArtifactState\?\.status \?\? "loading"/);
});

test("raw artifact output remains behind explicit disclosure", () => {
  const detail = readFileSync(join(root, "components/AutomationDetailPanel.tsx"), "utf8");
  const result = readFileSync(join(root, "components/ResultWorkspace.tsx"), "utf8");
  const loadRaw = detail.slice(detail.indexOf("async function loadRaw"), detail.indexOf("function retryEvidence"));
  assert.match(loadRaw, /schedioApi\.artifact\(runId, true\)/);
  assert.match(result, /event\.currentTarget\.open && !rawOutput/);
  assert.match(result, /onLoadRaw\?\.\(\)/);
});

test("artifact read revalidates and projects exact trigger and publication provenance", () => {
  const execution = readFileSync(join(root, "lib/server/executionService.ts"), "utf8");
  const artifactContext = execution.slice(
    execution.indexOf("function assertPinnedArtifactContext"),
    execution.indexOf("export async function getRun("),
  );
  const result = readFileSync(join(root, "components/ResultWorkspace.tsx"), "utf8");
  for (const token of [
    "sameJson(checkpoint.contextVariablesJson, run.contextVariablesJson)",
    "sameJson(checkpoint.contextVariablesJson, triggerVersion.contextVariablesJson)",
    "sameJson(compilerTrigger.contextVariables, checkpoint.contextVariablesJson)",
    "await assertPinnedCompilerInputContract",
    "allowLegacyAllAbsent: allowLegacyCompilerLineageForArtifact(compatibilityMode)",
    "contextVariables: checkpoint?.contextVariablesJson ?? {}",
    "scheduledFor: run.scheduledFor ?? null",
    "policyRef: checkpoint?.publicationPolicyRefJson ?? null",
    "decision: validationSummary?.publicationDecision ?? null",
    "assertExactCompilerLineageIdentity",
    "scheduledTriggerCompiler: triggerVersion ?",
    "version: checkpoint?.promptCompilerVersion ?? null",
    "baseInputFingerprint: run.inputJson.compilerBaseFingerprint ?? null",
    "resolvedInputFingerprint: run.inputJson.compilerInputFingerprint ?? null",
    "derivationFingerprint: run.inputJson.compilerDerivationFingerprint ?? null",
    "Verified artifact compiler lineage is unavailable.",
  ]) assert.ok(artifactContext.includes(token), `missing exact artifact provenance contract: ${token}`);
  for (const token of [
    "boundedArtifactContext",
    "ARTIFACT_CONTEXT_ITEM_LIMIT = 6",
    "ARTIFACT_CONTEXT_VALUE_LIMIT = 160",
    "artifact.provenance.trigger.scheduledFor",
    "publication.pipelineIdentity",
    "publication.policyRef?.policyVersion",
    "publication.decision?.outcome",
    "artifact.normalizationStatus",
    "artifact.provenance.checkpointId",
    "compiler.baseInputFingerprint",
    "compiler.resolvedInputFingerprint",
    "compiler.derivationFingerprint",
    "<DataInsufficientArtifactPanel",
  ]) assert.ok(result.includes(token), `missing artifact provenance UI contract: ${token}`);
  assert.equal(artifactContext.includes("latestResultRun"), false);
});

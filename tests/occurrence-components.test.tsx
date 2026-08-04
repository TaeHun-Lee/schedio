import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ReportHistoryPanel, TodayOccurrencePanel } from "../components/TodayOccurrencePanel.tsx";
import {
  ArtifactProvenancePanel,
  boundedArtifactContext,
  citationValidationPresentation,
  DataInsufficientArtifactPanel,
  ExactDomainDataPanel,
  RunEvidencePanel,
  runProviderPresentation,
  type ExactDomainDataState,
} from "../components/ResultWorkspace.tsx";
import { ReportDataRenderer } from "../components/ReportDataRenderer.tsx";
import { ScheduleChangePreview } from "../components/AutomationLab.tsx";
import type {
  DashboardPendingApproval,
  RunArtifactPayload,
  RunEvidencePayload,
  StructuredResultView,
} from "../types/automation.ts";
import type { JsonSchema, JsonValue } from "../types/domain.ts";
import type { ReportValidationSummary, ScheduleTriggerMutationPreview } from "../types/platform.ts";

function reportResult(
  domainData: JsonValue,
  envelopeVersion: "1.0" | "2.0" = "2.0",
): StructuredResultView {
  return {
    envelopeVersion,
    headline: "Exact report",
    executiveSummary: "Exact summary",
    changes: [],
    findings: [],
    actionItems: [],
    sources: [],
    nextRunSuggestions: [],
    claims: [],
    domainData,
    detail: "Exact detail",
  };
}

function reportArtifact(input: {
  runId: string;
  domainData: JsonValue;
  schema?: JsonSchema | null;
  legacy?: boolean;
}): Pick<RunArtifactPayload, "runId" | "structuredResult" | "reportSchema" | "compatibility"> {
  return {
    runId: input.runId,
    structuredResult: reportResult(input.domainData, input.legacy ? "1.0" : "2.0"),
    reportSchema: input.schema ?? null,
    compatibility: input.legacy
      ? { mode: "legacy_unverified", message: "Historical envelope." }
      : { mode: "current_verified", message: "Verified exact artifact." },
  };
}

test("artifact provenance renders bounded exact trigger and publication lineage", () => {
  const contextVariables = {
    a: "<script>alert('xss')</script>",
    b: { market: "KR", session: "pre_open" },
    c: true,
    d: 4,
    e: null,
    f: "x".repeat(220),
    g: "must-not-render",
  };
  const bounded = boundedArtifactContext(contextVariables);
  assert.equal(bounded.items.length, 6);
  assert.equal(bounded.omittedCount, 1);
  assert.equal(bounded.items.at(-1)?.value.endsWith("…"), true);

  const policyRef = {
    domainDefinitionVersionId: "domain-v3",
    domainDefinitionVersion: 3,
    contractVersion: "1.0" as const,
    policyVersion: "policy-v7",
    policyDigest: `sha256:${"a".repeat(64)}`,
    evaluatorVersion: "declarative-evaluator-v2",
  };
  const decision = {
    outcome: "blocked" as const,
    pipelineIdentity: "publication-pipeline-v9",
    genericEvaluatorRef: {
      id: "generic-publication",
      version: "9.0.0",
      implementationDigest: `sha256:${"b".repeat(64)}`,
    },
    declarativePolicyRef: policyRef,
    violations: [{
      code: "REVIEW_REQUIRED",
      message: "A reviewer must approve publication.",
      resultPaths: ["/domainData"],
      requirementIds: [],
      evidenceItemIds: [],
    }],
  };
  const artifact: RunArtifactPayload = {
    artifactId: "artifact-exact",
    runId: "run-exact",
    automationId: "automation-exact",
    structuredResult: reportResult({ exact: true }),
    normalizationStatus: "review_required",
    rawOutputBytes: 0,
    rendererVersion: "renderer-v2",
    validationSummary: {
      validatorVersion: "validator-v9",
      schemaValid: true,
      citationState: "measured",
      citationCoverage: 1,
      claimCount: 1,
      citedClaimCount: 1,
      missingEvidenceIds: [],
      staleEvidenceIds: [],
      warnings: [],
      publicationDecision: decision,
    },
    compatibility: { mode: "current_verified", message: "Verified exact artifact." },
    provenance: {
      verification: "verified",
      unavailable: [],
      dataCapturedAt: "2026-07-30T00:00:00.000Z",
      trigger: {
        label: "한국 장 시작 전",
        definitionId: "trigger-kr",
        versionId: "trigger-kr-v4",
        scheduledFor: "2026-07-30T23:00:00.000Z",
        contextVariables,
      },
      prompt: { version: 8, id: "prompt-v8" },
      memory: { version: 12, snapshotId: "memory-v12", schemaVersion: 3 },
      evidence: { snapshotId: "evidence-v5", capturedAt: "2026-07-30T22:59:00.000Z" },
      domain: {
        definitionVersion: 3,
        definitionVersionId: "domain-v3",
        kind: "user_defined",
        name: "시장 전략",
        packRef: {
          id: "generic",
          version: "1.0.0",
          contractVersion: "1.0",
          implementationDigest: `sha256:${"c".repeat(64)}`,
        },
      },
      reportSchema: { domainDefinitionVersionId: "domain-v3", schema: null },
      publication: {
        pipelineIdentity: "publication-pipeline-v9",
        policyRef,
        decision,
      },
      compiler: {
        version: "schedio-prompt-compiler-v3.1",
        triggerVersion: "schedio-prompt-compiler-v3.1",
        inputContractVersion: "schedio-prompt-input-v1",
        baseInputFingerprint: `sha256:${"d".repeat(64)}`,
        resolvedInputFingerprint: `sha256:${"e".repeat(64)}`,
        derivationFingerprint: `sha256:${"f".repeat(64)}`,
        derivation: {
          contractVersion: "schedio-prompt-derivation-v1",
          compilerVersion: "schedio-prompt-compiler-v3.1",
          baseCompilerInputFingerprint: `sha256:${"d".repeat(64)}`,
          resolvedCompilerInputFingerprint: `sha256:${"e".repeat(64)}`,
          triggerDefinitionId: "trigger-kr",
          triggerVersionId: "trigger-kr-v4",
          scheduledFor: "2026-07-30T23:00:00.000Z",
          promptVersionId: "prompt-v8",
          memorySnapshotId: "memory-v12",
          evidenceSnapshotId: "evidence-v5",
          previousResultArtifactId: "artifact-previous",
        },
      },
      checkpointId: "checkpoint-exact",
    },
    evidenceItems: [],
    reportSchema: null,
    createdAt: "2026-07-30T23:00:01.000Z",
  };

  const html = renderToStaticMarkup(<ArtifactProvenancePanel artifact={artifact} />);
  for (const token of [
    "2026-07-30T23:00:00.000Z",
    "policy-v7",
    "publication-pipeline-v9",
    "schedio-prompt-compiler-v3.1",
    "schedio-prompt-derivation-v1",
    "artifact-previous",
    "blocked",
    "review_required",
    "checkpoint-exact",
    "외 1개 항목",
  ]) assert.match(html, new RegExp(token));
  assert.doesNotMatch(html, /must-not-render|<script>/);
  assert.match(html, /&lt;script&gt;/);

  const dataInsufficientHtml = renderToStaticMarkup(
    <DataInsufficientArtifactPanel
      result={artifact.structuredResult}
      runId={artifact.runId}
      artifactLoadState="ready"
      artifactDetail={artifact}
    />,
  );
  assert.match(dataInsufficientHtml, /Data-insufficient artifact/);
  assert.match(dataInsufficientHtml, /artifact-provenance/);
  assert.match(dataInsufficientHtml, /checkpoint-exact/);

  const legacyArtifact: RunArtifactPayload = {
    ...artifact,
    artifactId: "artifact-legacy",
    runId: "run-legacy",
    compatibility: { mode: "legacy_unverified", message: "Historical metadata is unavailable." },
    provenance: {
      ...artifact.provenance,
      verification: "legacy_unverified",
      unavailable: ["checkpoint", "compilerLineage"],
      compiler: {
        version: null,
        triggerVersion: null,
        inputContractVersion: null,
        baseInputFingerprint: null,
        resolvedInputFingerprint: null,
        derivationFingerprint: null,
        derivation: null,
      },
      checkpointId: null,
    },
  };
  const legacyHtml = renderToStaticMarkup(<ArtifactProvenancePanel artifact={legacyArtifact} />);
  assert.match(legacyHtml, /과거 compiler 정보 없음/);
  assert.match(legacyHtml, /compilerLineage/);
  assert.doesNotMatch(legacyHtml, new RegExp(`sha256:${"d".repeat(64)}`));
});

test("citation presentation distinguishes measured, no-claim, and unverified historical numbers", () => {
  const base: ReportValidationSummary = {
    validatorVersion: "test-v1",
    schemaValid: true,
    citationState: "measured",
    citationCoverage: 0.5,
    claimCount: 2,
    citedClaimCount: 1,
    missingEvidenceIds: [],
    staleEvidenceIds: [],
    warnings: [],
  };
  assert.deepEqual(citationValidationPresentation(base), {
    title: "인용 커버리지 50%",
    detail: "1/2 claims",
  });
  assert.deepEqual(citationValidationPresentation({
    ...base,
    citationState: "not_applicable",
    citationCoverage: null,
    claimCount: 0,
    citedClaimCount: 0,
  }), {
    title: "검증할 claim 없음",
    detail: "claim 없음",
  });
  const historical = citationValidationPresentation({
    ...base,
    citationState: "legacy_numeric",
    citationCoverage: 1,
    claimCount: 0,
    citedClaimCount: 0,
  });
  assert.equal(historical.title, "과거 인용 수치 100%");
  assert.match(historical.detail, /claim 수 미보존/);
  assert.doesNotMatch(historical.detail, /0\/0/);
});

test("Today renders two identifiable pending approvals with distinct lineage", () => {
  const approval = (
    proposalId: string,
    runId: string,
    resultItemId: string,
    occurrenceIdentity: string,
  ): DashboardPendingApproval => ({
    id: `approval:${proposalId}`,
    proposalId,
    automationId: "automation-1",
    automationName: "Automation one",
    proposalType: "records",
    source: "result_suggestion",
    summary: `summary ${proposalId}`,
    runId,
    resultItemId,
    runIntentId: `intent-${proposalId}`,
    occurrenceId: `occurrence-${proposalId}`,
    occurrenceIdentity,
    createdAt: "2026-07-29T01:00:00.000Z",
    expiresAt: "2026-07-30T01:00:00.000Z",
  });
  const html = renderToStaticMarkup(
    <TodayOccurrencePanel
      occurrences={[]}
      generatedAt="2026-07-29T02:00:00.000Z"
      pendingApprovals={[
        approval("proposal-a", "run-a", "result-a", "schedule:trigger-v1:a"),
        approval("proposal-b", "run-b", "result-b", "schedule:trigger-v1:b"),
      ]}
      pendingApprovalCount={2}
      attentionCount={0}
      searchQuery=""
      onSelect={() => undefined}
      onSelectApproval={() => undefined}
      onOpenApprovals={() => undefined}
    />,
  );
  for (const value of [
    "pending-approval-proposal-a",
    "pending-approval-proposal-b",
    "schedule:trigger-v1:a",
    "schedule:trigger-v1:b",
    "result item result-a",
    "result item result-b",
  ]) assert.match(html, new RegExp(value));
});

test("run provider presentation distinguishes Codex CLI from OpenAI and the simulator", () => {
  assert.equal(runProviderPresentation("codex_cli", "gpt-5.6-sol"), "Codex CLI · gpt-5.6-sol");
  assert.equal(runProviderPresentation("openai", "gpt-4.1-mini"), "gpt-4.1-mini");
  assert.equal(runProviderPresentation("simulator", "schedio-deterministic-v1"), "명시적 시뮬레이터");
});

test("Reports exposes semantic date controls, quick ranges, and an actionable empty state", () => {
  const html = renderToStaticMarkup(
    <ReportHistoryPanel
      occurrences={[]}
      range={{
        from: "2026-08-03T15:00:00.000Z",
        to: "2026-08-04T15:00:00.000Z",
      }}
      onRangeChange={async () => undefined}
      onSelect={() => undefined}
    />,
  );

  assert.match(html, /aria-label="빠른 기간 선택"/);
  assert.match(html, />오늘</);
  assert.match(html, />최근 7일</);
  assert.match(html, />최근 30일</);
  assert.match(html, /<fieldset class="report-range-fields">/);
  assert.match(html, /검색 결과 없음/);
  assert.match(html, /최근 7일 보기/);
});

test("failed-run evidence renders exact lineage, requirement states, and item provenance without an artifact", () => {
  const evidence: RunEvidencePayload = {
    contractVersion: "schedio-run-evidence-v1",
    runId: "run-failed",
    automationId: "automation-1",
    runStatus: "failed",
    verification: "verified",
    lineage: {
      evidenceSnapshot: {
        id: "evidence-snapshot-failed",
        capturedAt: "2026-07-30T00:00:00.000Z",
        createdAt: "2026-07-30T00:00:01.000Z",
      },
      checkpointId: "checkpoint-failed",
      runIntentId: "intent-failed",
      domainDefinition: { id: "domain-v3", version: 3 },
      packRef: {
        id: "generic",
        version: "1.0.0",
        contractVersion: "1.0",
        implementationDigest: `sha256:${"a".repeat(64)}`,
      },
      qualityPolicyRef: {
        domainDefinitionVersionId: "domain-v3",
        domainDefinitionVersion: 3,
        contractVersion: "1.0",
        policyVersion: "strict-v3",
        policyDigest: `sha256:${"b".repeat(64)}`,
        evaluatorVersion: "schedio-evidence-quality-evaluator-v1",
      },
    },
    qualityDecision: {
      outcome: "fail",
      policyRef: {
        domainDefinitionVersionId: "domain-v3",
        domainDefinitionVersion: 3,
        contractVersion: "1.0",
        policyVersion: "strict-v3",
        policyDigest: `sha256:${"b".repeat(64)}`,
        evaluatorVersion: "schedio-evidence-quality-evaluator-v1",
      },
      violations: [{
        code: "REQUIRED_EVIDENCE_FAILED",
        action: "fail",
        requirementId: "market-context",
        evidenceItemIds: ["evidence-failed"],
      }],
      requirementIds: ["market-context"],
      evidenceItemIds: ["evidence-failed"],
    },
    coverage: {
      required: 1,
      satisfied: 0,
      missingRequirementIds: ["market-context"],
      adapterObservations: [],
    },
    requirements: [{
      id: "market-context",
      title: "Pinned context",
      required: true,
      expectedTrustTier: "trusted",
      maxAgeMinutes: 30,
      expectedAdapterRef: {
        adapterId: "public_http",
        version: "1.0.0",
        implementationDigest: `sha256:${"c".repeat(64)}`,
      },
      states: ["failed"],
      outcome: "failed",
      evidenceItemIds: ["evidence-failed"],
      violations: [{
        code: "REQUIRED_EVIDENCE_FAILED",
        action: "fail",
        requirementId: "market-context",
        evidenceItemIds: ["evidence-failed"],
      }],
    }],
    evidenceItems: [{
      evidenceId: "evidence-failed",
      sourceType: "public_http",
      title: "Failed source",
      source: "https://example.com/source",
      publisher: "Example publisher",
      publishedAt: "2026-07-29T23:50:00.000Z",
      capturedAt: "2026-07-30T00:00:00.000Z",
      freshness: "unknown",
      fetchStatus: "failed",
      trustTier: "trusted",
      requirementId: "market-context",
      errorCode: "UPSTREAM_UNAVAILABLE",
    }],
  };
  const html = renderToStaticMarkup(<RunEvidencePanel evidence={evidence} />);
  for (const value of [
    "run-evidence",
    "evidence-snapshot-failed",
    "checkpoint-failed",
    "intent-failed",
    "domain-v3",
    "strict-v3",
    "market-context",
    "REQUIRED_EVIDENCE_FAILED",
    "Example publisher",
    "published 2026-07-29T23:50:00.000Z",
    "captured 2026-07-30T00:00:00.000Z",
    "trust trusted",
    "UPSTREAM_UNAVAILABLE",
  ]) assert.match(html, new RegExp(value));
});

test("exact domainData binds data and schema from the same ready artifact and escapes model text", () => {
  const artifact = reportArtifact({
    runId: "run-exact",
    domainData: { exactField: "<img src=x onerror=alert(1)>" },
    schema: {
      type: "object",
      title: "Exact pinned schema",
      properties: { exactField: { type: "string", title: "Exact field" } },
    },
  });
  const html = renderToStaticMarkup(
    <ExactDomainDataPanel runId="run-exact" state="ready" artifact={artifact} />,
  );
  assert.match(html, /Exact pinned schema/);
  assert.match(html, /Exact field/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /role="region"/);
  assert.match(html, /tabindex="0"/);
  assert.doesNotMatch(html, /report-schema-warning/);
});

test("non-ready and cross-run domainData states never render a supplied stale artifact", () => {
  const stale = reportArtifact({
    runId: "run-stale",
    domainData: { marker: "STALE_DOMAIN_DATA_MUST_NOT_RENDER" },
  });
  const expected = new Map<ExactDomainDataState, string>([
    ["unavailable", "domain-data-unavailable"],
    ["loading", "domain-data-loading"],
    ["not_found", "domain-data-not-found"],
    ["integrity_error", "domain-data-integrity-error"],
    ["error", "domain-data-error"],
  ]);
  for (const [state, testId] of expected) {
    const html = renderToStaticMarkup(
      <ExactDomainDataPanel runId="run-selected" state={state} artifact={stale} />,
    );
    assert.match(html, new RegExp(`data-testid="${testId}"`));
    assert.doesNotMatch(html, /STALE_DOMAIN_DATA_MUST_NOT_RENDER/);
    assert.doesNotMatch(html, /domain-data-report/);
  }
  const crossRun = renderToStaticMarkup(
    <ExactDomainDataPanel runId="run-selected" state="ready" artifact={stale} />,
  );
  assert.match(crossRun, /data-testid="domain-data-integrity-error"/);
  assert.doesNotMatch(crossRun, /STALE_DOMAIN_DATA_MUST_NOT_RENDER/);
});

test("malformed schema and legacy envelopes use explicit bounded unverified generic views", () => {
  const malformedHtml = renderToStaticMarkup(
    <ReportDataRenderer
      data={{ safe: "<script>globalThis.compromised=true</script>" }}
      schema={{ $ref: 42 } as unknown as JsonSchema}
    />,
  );
  assert.match(malformedHtml, /data-testid="report-schema-warning"/);
  assert.match(malformedHtml, /제한된 범용 호환 보기/);
  assert.match(malformedHtml, /&lt;script&gt;globalThis\.compromised=true&lt;\/script&gt;/);
  assert.doesNotMatch(malformedHtml, /<script>globalThis/);

  const legacy = reportArtifact({
    runId: "run-legacy",
    domainData: { historicalField: "historical value" },
    schema: { type: "object", title: "Schema must not re-verify legacy data" },
    legacy: true,
  });
  const legacyHtml = renderToStaticMarkup(
    <ExactDomainDataPanel runId="run-legacy" state="ready" artifact={legacy} />,
  );
  assert.match(legacyHtml, /historical value/);
  assert.match(legacyHtml, /data-testid="legacy-domain-data-warning"/);
  assert.match(legacyHtml, /검증되지 않은 범용 보기/);
  assert.doesNotMatch(legacyHtml, /Schema must not re-verify legacy data/);
});

test("schedule change preview visibly compares exact local time, timezone, state, version and revision", () => {
  const preview: ScheduleTriggerMutationPreview = {
    operation: "update",
    normalizedDraft: {
      triggerId: "trigger-1",
      expectedRevision: 4,
      time: "09:30",
      previewGuard: {
        contract: "schedule-trigger-preview/v1",
        operation: "update",
        previewedAt: "2026-07-30T00:00:00.000Z",
        projectedNextRunAt: null,
        enabled: false,
        triggerId: "trigger-1",
        expectedRevision: 4,
        canonicalDraftDigest: "0".repeat(64),
      },
    },
    before: {
      triggerId: "trigger-1",
      name: "오전 일정",
      enabled: true,
      nextRunAt: "2026-07-30T00:00:00.000Z",
      revision: 4,
      version: 3,
      scheduleKind: "weekdays",
      weekdays: [1, 2, 3, 4, 5],
      time: "09:00",
      timezone: "Asia/Seoul",
      holidayPolicy: "run",
      holidays: [],
      missedRunPolicy: "run_once",
      contextVariables: { phase: "before" },
    },
    after: {
      triggerId: "trigger-1",
      name: "오전 일정",
      enabled: false,
      nextRunAt: null,
      revision: 5,
      version: 4,
      scheduleKind: "weekdays",
      weekdays: [1, 2, 3, 4, 5],
      time: "09:30",
      timezone: "Asia/Seoul",
      holidayPolicy: "run",
      holidays: [],
      missedRunPolicy: "run_once",
      contextVariables: { phase: "after" },
    },
    changeSummary: ["활성 상태 변경", "실행 시간 변경"],
    hasChanges: true,
    previewedAt: "2026-07-30T00:00:00.000Z",
  };
  const html = renderToStaticMarkup(<ScheduleChangePreview preview={preview} />);
  for (const value of [
    "저장 전 일정 변경 미리보기",
    "아직 저장되지 않음",
    "활성",
    "비활성",
    "Asia/Seoul",
    "v3/r4",
    "v4/r5",
    "활성 상태 변경",
    "실행 시간 변경",
  ]) assert.match(html, new RegExp(value));
});

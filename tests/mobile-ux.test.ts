import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  createNewArtifactDiscoverySession,
  dashboardArtifactDiscoveryScope,
  findExactPendingUnreadOccurrence,
  newArtifactAnnouncement,
  occurrenceRunSelectionMode,
  PRODUCT_NAVIGATION,
  projectMobileNavBadges,
  projectUnreadArtifactIdsAfterExactLoad,
  resolveExactRunSelection,
  type PendingUnreadArtifactIdentity,
} from "../lib/occurrenceShell.ts";
import type { DashboardOccurrence } from "../types/automation.ts";
import {
  canonicalCalendarProviderSelection,
  exactCalendarProviderValue,
} from "../lib/calendarProviderAuthoring.ts";

function occurrence(overrides: Partial<DashboardOccurrence> = {}): DashboardOccurrence {
  return {
    id: "occurrence-1",
    identity: "occurrence:1",
    kind: "intent",
    automationId: "automation-1",
    automationName: "Automation one",
    triggerType: "schedule",
    triggerLabel: "Morning",
    status: "succeeded",
    resultState: "available",
    rangeRelation: "in_range",
    evidenceStates: [],
    runId: "run-1",
    artifactId: "artifact-1",
    createdAt: "2026-07-30T00:00:00.000Z",
    completedAt: "2026-07-30T00:01:00.000Z",
    ...overrides,
  };
}

test("new artifact discovery is session-scoped and never re-announces missing, reordered, or duplicated IDs", () => {
  const discovery = createNewArtifactDiscoverySession();
  const scopeA = dashboardArtifactDiscoveryScope({
    from: "2026-07-30T00:00:00.000Z",
    to: "2026-07-31T00:00:00.000Z",
  });
  const scopeB = dashboardArtifactDiscoveryScope({
    from: "2026-07-31T00:00:00.000Z",
    to: "2026-08-01T00:00:00.000Z",
  });
  const baseline = [occurrence()];
  const next = [
    occurrence({ id: "occurrence-2", artifactId: "artifact-2", runId: "run-2" }),
    occurrence(),
    occurrence({ id: "occurrence-expected", kind: "expected", artifactId: "artifact-forged" }),
    occurrence({ id: "occurrence-missing", artifactId: "artifact-missing", resultState: "missing" }),
  ];
  assert.deepEqual(discovery.observe(scopeA, baseline), []);
  assert.deepEqual(discovery.observe(scopeA, next), ["artifact-2"]);
  assert.deepEqual(discovery.observe(scopeA, []), []);
  assert.deepEqual(discovery.observe(scopeA, [...next, ...next].reverse()), []);
  assert.deepEqual(discovery.observe(scopeA, [
    occurrence({ id: "occurrence-3", artifactId: "artifact-3", runId: "run-3" }),
  ]), ["artifact-3"]);
  assert.deepEqual(discovery.observe(scopeB, [
    occurrence({ id: "occurrence-4", artifactId: "artifact-4", runId: "run-4" }),
  ]), []);
  assert.deepEqual(discovery.observe(scopeB, [
    occurrence({ id: "occurrence-5", artifactId: "artifact-5", runId: "run-5" }),
  ]), ["artifact-5"]);
  assert.deepEqual(discovery.observe(scopeA, []), []);
  assert.deepEqual(discovery.observe(scopeA, [
    occurrence(),
    occurrence({ id: "occurrence-3", artifactId: "artifact-3", runId: "run-3" }),
  ]), []);
  assert.deepEqual(discovery.observe(scopeA, [
    occurrence({ id: "occurrence-6", artifactId: "artifact-6", runId: "run-6" }),
  ]), ["artifact-6"]);
});

test("bounded artifact discovery fails quiet instead of evicting and re-announcing IDs", () => {
  const discovery = createNewArtifactDiscoverySession(2);
  assert.deepEqual(discovery.observe("scope", [occurrence()]), []);
  assert.deepEqual(discovery.observe("scope", [
    occurrence({ artifactId: "artifact-2" }),
    occurrence({ artifactId: "artifact-3" }),
  ]), ["artifact-2"]);
  assert.deepEqual(discovery.observe("scope", [occurrence()]), []);
  assert.deepEqual(discovery.observe("scope", [occurrence({ artifactId: "artifact-4" })]), []);
});

test("every artifact batch produces distinct aria-live text even when counts repeat", () => {
  const first = newArtifactAnnouncement(1, 1);
  const second = newArtifactAnnouncement(1, 2);
  assert.notEqual(first, second);
  assert.match(first, /1건/);
  assert.match(second, /알림 2/);
  assert.equal(first.includes("artifact-"), false);
});

test("unread projection clears only after the exact occurrence and run load succeeds", () => {
  const pending: PendingUnreadArtifactIdentity = {
    automationId: "automation-1",
    occurrenceIdentity: "occurrence:1",
    runId: "run-1",
    artifactId: "artifact-1",
  };
  const unread = ["artifact-0", "artifact-1"];
  assert.deepEqual(projectUnreadArtifactIdsAfterExactLoad(unread, pending, {
    automationId: "automation-1",
    occurrenceIdentity: "occurrence:1",
    runId: "run-mismatch",
    artifactId: "artifact-1",
  }), unread);
  assert.deepEqual(projectUnreadArtifactIdsAfterExactLoad(unread, pending, {
    automationId: "automation-1",
    occurrenceIdentity: "occurrence:other",
    runId: "run-1",
    artifactId: "artifact-1",
  }), unread);
  assert.deepEqual(projectUnreadArtifactIdsAfterExactLoad(unread, pending, {
    automationId: "automation-1",
    occurrenceIdentity: "occurrence:1",
    runId: "run-1",
    artifactId: "artifact-wrong",
  }), unread);
  assert.deepEqual(projectUnreadArtifactIdsAfterExactLoad(unread, pending, {
    automationId: "automation-1",
    occurrenceIdentity: "occurrence:1",
    runId: "run-1",
    artifactId: "artifact-1",
  }), ["artifact-0"]);
});

test("fresh dashboard occurrence must preserve all four unread identities", () => {
  const pending: PendingUnreadArtifactIdentity = {
    automationId: "automation-1",
    occurrenceIdentity: "occurrence:1",
    runId: "run-1",
    artifactId: "artifact-1",
  };
  assert.equal(findExactPendingUnreadOccurrence([], pending), undefined);
  assert.equal(findExactPendingUnreadOccurrence([
    occurrence({ artifactId: "artifact-wrong" }),
  ], pending), undefined);
  assert.equal(findExactPendingUnreadOccurrence([
    occurrence({ runId: "run-wrong" }),
  ], pending), undefined);
  assert.equal(findExactPendingUnreadOccurrence([
    occurrence({ identity: "occurrence:wrong" }),
  ], pending), undefined);
  assert.equal(findExactPendingUnreadOccurrence([
    occurrence({ automationId: "automation-wrong" }),
  ], pending), undefined);
  assert.equal(findExactPendingUnreadOccurrence([occurrence()], pending)?.artifactId, "artifact-1");
});

test("a pre-run intent with evidence state carries explicit no-run selection", () => {
  const preRunIntent = occurrence({
    runId: undefined,
    artifactId: undefined,
    evidenceStates: ["missing"],
  });
  const selectionMode = occurrenceRunSelectionMode(preRunIntent);
  const selection = resolveExactRunSelection(
    [{ id: "latest-unrelated-run" }],
    preRunIntent.runId,
    undefined,
    selectionMode,
  );
  let evidenceFetches = 0;
  if (selection.run) evidenceFetches += 1;

  assert.equal(selectionMode, "none");
  assert.equal(selection.run, undefined);
  assert.equal(evidenceFetches, 0);
  assert.equal(occurrenceRunSelectionMode(occurrence({ runId: "run-exact" })), "exact");
  assert.equal(occurrenceRunSelectionMode(occurrence({ kind: "expected", runId: undefined })), undefined);
});

test("mobile navigation badges are domain-neutral bounded projections", () => {
  assert.deepEqual(projectMobileNavBadges({
    attentionItems: [
      { id: "attention-1", type: "execution_failed", title: "One", description: "", status: "open", retryable: false, recoveryAction: "review", dedupeKey: "1", createdAt: "2026-07-30T00:00:00.000Z" },
      { id: "attention-2", type: "execution_failed", title: "Two", description: "", status: "resolved", retryable: false, recoveryAction: "review", dedupeKey: "2", createdAt: "2026-07-30T00:00:00.000Z" },
    ],
    pendingApprovalCount: 3,
  }, ["artifact-1", "artifact-1", "artifact-2"]), {
    today: 1,
    reports: 2,
    automations: 0,
    approvals: 3,
  });
});

test("global navigation preserves exact product labels and stable route ids", () => {
  assert.deepEqual(PRODUCT_NAVIGATION, [
    { id: "today", label: "오늘" },
    { id: "reports", label: "리포트" },
    { id: "automations", label: "자동화" },
    { id: "approvals", label: "승인·주의 작업" },
  ]);
});

test("action sheet and approval components expose the required modal and request-state contracts", () => {
  const actionSheet = readFileSync(new URL("../components/AccessibleActionSheet.tsx", import.meta.url), "utf8");
  const approvals = readFileSync(new URL("../components/ApprovalInbox.tsx", import.meta.url), "utf8");
  const dashboard = readFileSync(new URL("../components/SchedioDashboard.tsx", import.meta.url), "utf8");
  for (const token of [
    'role="dialog"',
    'aria-modal="true"',
    'event.key === "Escape"',
    'event.key !== "Tab"',
    "node.inert = true",
    "previousFocus?.focus()",
    'document.body.style.overflow = "hidden"',
    "createPortal",
  ]) assert.ok(actionSheet.includes(token), `missing action-sheet contract: ${token}`);
  for (const token of [
    'data-testid="approval-loading"',
    'data-testid="approval-error"',
    'data-testid="approval-empty"',
    'data-testid="approval-populated"',
    'testId="approval-diff-sheet"',
    'className="approval-inbox-header"',
    'className="approval-request-state approval-request-empty"',
  ]) assert.ok(approvals.includes(token), `missing approval state: ${token}`);
  for (const token of [
    "artifactDiscoverySessionRef.current.observe",
    "dashboardArtifactDiscoveryScope(payload.range)",
    "artifactAnnouncementSequenceRef.current += 1",
    "newArtifactAnnouncement(",
    "confirmUnreadArtifactRead",
    "reportUnreadArtifactLoadFailure",
    "findExactPendingUnreadOccurrence(result.payload.occurrences, pendingUnreadArtifact)",
    "projectMobileNavBadges",
    'data-testid="new-artifact-notice"',
    'data-testid="memory-quick-action"',
    'data-testid="adapter-observability-loading"',
    'data-testid="adapter-observability-error"',
    'data-testid="adapter-observability-empty"',
    'className="panel approvals-heading"',
    'data-testid="adapter-observability-populated"',
    'type DashboardLoadResult =',
    'return { outcome: "superseded" }',
    'background: !rangeTransition',
    'controller.online()',
    'hasSuccessfulDashboardRef.current',
    'options.quiet && !options.background',
    'data-testid="background-refresh-status"',
    '마지막으로 확인한 내용을 유지합니다.',
  ]) assert.ok(dashboard.includes(token), `missing dashboard mobile contract: ${token}`);
  const polling = dashboard.slice(
    dashboard.indexOf("createVisibilityRefreshController({"),
    dashboard.indexOf("const workspace = dashboard?.selected"),
  );
  assert.ok(polling.includes("void loadAdapterMetrics()"));
  assert.ok(polling.includes("return result.outcome"));
  assert.equal(polling.includes("Promise.allSettled"), false);
  const loadDashboard = dashboard.slice(
    dashboard.indexOf("const loadDashboard = useCallback"),
    dashboard.indexOf("useEffect(() => {", dashboard.indexOf("const loadDashboard = useCallback")),
  );
  assert.ok(loadDashboard.indexOf("isCurrent(sequence)") < loadDashboard.indexOf("artifactDiscoverySessionRef.current.observe"));
  assert.ok(loadDashboard.indexOf("isCurrent(sequence)") < loadDashboard.indexOf("setUnreadArtifactIds"));
  const selectOccurrence = dashboard.slice(
    dashboard.indexOf("const selectOccurrence = useCallback"),
    dashboard.indexOf("const openUnreadReport = useCallback"),
  );
  assert.equal(selectOccurrence.includes("markArtifactRead"), false);
  assert.ok(selectOccurrence.indexOf("findExactPendingUnreadOccurrence") < selectOccurrence.indexOf("setDetailFocus"));
  assert.ok(selectOccurrence.includes("if (!freshOccurrence) return false"));
  const failedLoad = dashboard.slice(
    dashboard.indexOf("const reportUnreadArtifactLoadFailure"),
    dashboard.indexOf("const selectAutomation"),
  );
  assert.equal(failedLoad.includes("markArtifactRead"), false);
});

test("exact artifact open uses no-raw fetch, rejects mismatches, and exposes retry without fallback", () => {
  const detail = readFileSync(new URL("../components/AutomationDetailPanel.tsx", import.meta.url), "utf8");
  const artifactEffectStart = detail.lastIndexOf("useEffect(() => {", detail.indexOf("schedioApi.artifact(runId)"));
  const artifactEffectEnd = detail.indexOf("useEffect(() => {", detail.indexOf("schedioApi.artifact(runId)"));
  const effect = detail.slice(artifactEffectStart, artifactEffectEnd);
  for (const token of [
    "schedioApi.artifact(runId)",
    "artifact.runId !== runId",
    "artifact.automationId !== automationId",
    "artifact.artifactId !== selectedArtifactId",
    "onExactArtifactLoadFailed?.(exactLoadIdentity)",
    "onExactArtifactLoaded?.(exactLoadIdentity)",
    'status: "not_found", retryable: true',
  ]) assert.ok(effect.includes(token), `missing exact artifact contract: ${token}`);
  assert.equal(effect.includes("includeRaw"), false);
  assert.ok(effect.indexOf("artifact.runId !== runId") < effect.indexOf("onExactArtifactLoaded?."));
  assert.ok(effect.indexOf("artifactRequestSequence.current !== requestSequence") < effect.indexOf("onExactArtifactLoaded?."));
  assert.ok(detail.includes('data-testid="run-artifact-not-found"'));
  assert.ok(detail.includes("onClick={retryArtifact}"));
  for (const token of [
    "runDetailRetryToken",
    "setRunDetailRetryToken",
    "runDetailRequestSequence.current !== requestSequence",
    "run.id !== selectedRunId",
    'data-testid="run-detail-error"',
    "onClick={retryRunDetail}",
    "같은 실행 다시 시도",
  ]) assert.ok(detail.includes(token), `missing exact run retry contract: ${token}`);
});

test("no-run Today focus is explicit and cannot fetch or render an unrelated latest run", () => {
  const dashboard = readFileSync(new URL("../components/SchedioDashboard.tsx", import.meta.url), "utf8");
  const detail = readFileSync(new URL("../components/AutomationDetailPanel.tsx", import.meta.url), "utf8");
  const selectOccurrence = dashboard.slice(
    dashboard.indexOf("const selectOccurrence = useCallback"),
    dashboard.indexOf("const openUnreadReport = useCallback"),
  );
  for (const token of [
    "runSelectionMode: occurrenceRunSelectionMode(freshOccurrence)",
  ]) assert.ok(selectOccurrence.includes(token), `missing explicit no-run focus: ${token}`);
  for (const token of [
    'focus?.runSelectionMode ?? (focus?.runId ? "exact" : "default")',
    'runSelectionMode !== "exact" || !selectedRunId',
    'data-testid="explicit-no-run-result"',
    'data-testid={runSelection.explicit ? "explicit-no-run-evidence" : undefined}',
    "다른 최신 결과를 표시하지 않습니다",
    "다른 실행의 근거를 표시하지 않습니다",
  ]) assert.ok(detail.includes(token), `missing explicit no-run detail contract: ${token}`);
  const resultPanel = detail.slice(
    detail.indexOf('tab === "result"'),
    detail.indexOf('tab === "schedules"'),
  );
  assert.ok(resultPanel.indexOf('data-testid="explicit-no-run-result"') < resultPanel.indexOf("<ResultWorkspace"));
});

test("Today and Reports keep independent ranges and reject cross-range responses", () => {
  const dashboard = readFileSync(new URL("../components/SchedioDashboard.tsx", import.meta.url), "utf8");
  for (const token of [
    "todayRangeRef",
    "reportsRangeRef",
    "activeDashboardRangeRef",
    "appliedOccurrenceRangeIdentityRef",
    'area === "today"',
    "resolveLocalDashboardDateRange()",
    ": reportsRangeRef.current",
    "reportsRangeRef.current = normalized",
    "activateDashboardRange(normalized)",
    "rangeTransition: true",
    "activeProductAreaRef.current === \"today\"",
    "background: !rangeTransition",
    "occurrenceRangeApplied ? dashboard?.occurrences ?? [] : []",
    'data-testid="today-range-state"',
    "이전 기간의 occurrence는 표시하지 않습니다",
  ]) assert.ok(dashboard.includes(token), `missing split range contract: ${token}`);
  const loadDashboard = dashboard.slice(
    dashboard.indexOf("const loadDashboard = useCallback"),
    dashboard.indexOf("const commitProductArea"),
  );
  const requestGateIndex = loadDashboard.indexOf("isCurrent(sequence)");
  const activeRangeGateIndex = loadDashboard.indexOf("activeDashboardRangeRef.current");
  const payloadRangeGateIndex = loadDashboard.indexOf("payload.range");
  const observeIndex = loadDashboard.indexOf("artifactDiscoverySessionRef.current.observe");
  assert.ok(requestGateIndex >= 0 && requestGateIndex < observeIndex);
  assert.ok(activeRangeGateIndex >= 0 && activeRangeGateIndex < observeIndex);
  assert.ok(payloadRangeGateIndex >= 0 && payloadRangeGateIndex < observeIndex);
  assert.ok(loadDashboard.indexOf("setDashboard(payload)") > observeIndex);
});

test("calendar authoring selector canonicalizes legacy aliases without domain branches", () => {
  const providers = [{
    id: "fixture_calendar",
    version: "1.2.3",
    implementationDigest: `sha256:${"a".repeat(64)}`,
    sourcePackRef: { id: "fixture", version: "1.0.0", contractVersion: "1.0" as const, implementationDigest: `sha256:${"b".repeat(64)}` },
    label: "Fixture calendar",
    description: "Fixture",
    aliases: ["legacy/calendar/v1"],
    supportedTimezones: ["UTC"],
    coverage: { startDate: "2026-01-01", endDate: "2026-12-31", reviewedAt: "2026-07-30", sourceUrls: ["https://example.com"] },
  }];
  const exact = exactCalendarProviderValue(providers[0]);
  assert.equal(canonicalCalendarProviderSelection("legacy/calendar/v1", providers), exact);
  assert.equal(canonicalCalendarProviderSelection(exact, providers), exact);
  assert.equal(canonicalCalendarProviderSelection(undefined, providers), "");

  const selector = readFileSync(new URL("../components/CalendarProviderSelect.tsx", import.meta.url), "utf8");
  assert.ok(selector.includes("No provider — weekdays and user holidays"));
  assert.ok(selector.includes("Unavailable exact provider — update required"));
  assert.ok(selector.includes("supportedTimezones"));
  assert.equal(/xkrx|xnys|portfolio|market|finance|news/i.test(selector), false);
});

test("run evidence UI loads every selected run independently and fails closed without artifact fallback", () => {
  const detail = readFileSync(new URL("../components/AutomationDetailPanel.tsx", import.meta.url), "utf8");
  const effect = detail.slice(
    detail.lastIndexOf("useEffect(() => {", detail.indexOf("schedioApi.evidence(runId)")),
    detail.indexOf("}, [evidenceRetryToken, selectedRun?.id])") + 48,
  );
  for (const token of [
    "const runId = selectedRun?.id",
    "evidenceRequestSequence.current",
    "schedioApi.evidence(runId)",
    'status: "ready"',
    'status: "not_found"',
    'status: "integrity_error"',
    'status: "error"',
    "RUN_EVIDENCE_NOT_FOUND",
    "RUN_EVIDENCE_LINEAGE_INTEGRITY_FAILED",
  ]) assert.ok(effect.includes(token), `missing exact run evidence state contract: ${token}`);
  assert.equal(effect.includes("selectedArtifactId"), false);
  assert.equal(effect.includes("schedioApi.artifact"), false);
  for (const token of [
    'data-testid="run-evidence-loading"',
    'data-testid="run-evidence-not-found"',
    'data-testid="run-evidence-integrity-error"',
    'data-testid="run-evidence-error"',
    "setEvidenceRetryToken",
    'setEvidenceState({ runId: selectedRun.id, status: "loading" })',
    "다른 실행의 근거를 표시하지 않습니다",
    "<RunEvidencePanel evidence={selectedEvidenceState.value} />",
  ]) assert.ok(detail.includes(token), `missing run evidence UI contract: ${token}`);
});

test("domainData compatibility renderer stays keyboard reachable and single-column on narrow screens", () => {
  const renderer = readFileSync(new URL("../components/ReportDataRenderer.tsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  for (const token of [
    'role="region"',
    "tabIndex={0}",
    'role="status"',
    'data-testid="legacy-domain-data-warning"',
    'data-testid="report-schema-warning"',
  ]) assert.ok(renderer.includes(token), `missing domainData accessibility contract: ${token}`);

  const narrowReportStyles = styles.slice(
    styles.indexOf("@media (max-width: 700px)"),
    styles.indexOf("@media (max-width: 700px)") + 420,
  );
  assert.ok(narrowReportStyles.includes(".report-data-grid"));
  assert.ok(narrowReportStyles.includes("grid-template-columns: minmax(0, 1fr)"));
  assert.ok(styles.includes(".report-schema-warning"));
  assert.ok(styles.includes("overflow-wrap: anywhere"));
});

test("seven-tab detail navigation and schedule preview controls remain discoverable on mobile and keyboard", () => {
  const detail = readFileSync(new URL("../components/AutomationDetailPanel.tsx", import.meta.url), "utf8");
  const lab = readFileSync(new URL("../components/AutomationLab.tsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  for (const token of [
    'role="tablist"',
    'event.key === "ArrowRight"',
    'event.key === "ArrowLeft"',
    'event.key === "Home"',
    'event.key === "End"',
  ]) assert.ok(detail.includes(token), `missing detail keyboard contract: ${token}`);
  for (const token of [
    'aria-label="다음 실행 순 일정 타임라인"',
    'aria-label="저장 전 일정 변경 미리보기"',
    "schedule-preview-actions",
  ]) assert.ok(lab.includes(token), `missing mobile schedule contract: ${token}`);
  const tabStyles = styles.slice(styles.indexOf(".detail-tabs {"), styles.indexOf(".detail-tab-panel"));
  assert.ok(tabStyles.includes("overflow-x: auto"));
  assert.ok(tabStyles.includes("overscroll-behavior-inline: contain"));
  const mobileTouchStyles = styles.slice(styles.lastIndexOf("@media (max-width: 760px)"));
  assert.ok(mobileTouchStyles.includes(".detail-tabs button"));
  assert.ok(mobileTouchStyles.includes("min-height: 44px"));
});

test("today occurrence empty-state icons stay centered above their copy", () => {
  const styles = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const emptyStateStyles = styles.slice(
    styles.indexOf(".occurrence-empty-state {"),
    styles.indexOf(".occurrence-empty-state p"),
  );

  assert.ok(emptyStateStyles.includes("justify-items: center"));
});

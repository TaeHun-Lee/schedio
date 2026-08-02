import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("automation detail exposes exactly seven Korean-first tabs and merges overview into result", () => {
  const shell = readFileSync(new URL("../lib/occurrenceShell.ts", import.meta.url), "utf8");
  const detail = readFileSync(new URL("../components/AutomationDetailPanel.tsx", import.meta.url), "utf8");
  const sectionContract = shell.slice(
    shell.indexOf("export const AUTOMATION_DETAIL_SECTIONS"),
    shell.indexOf("export type AutomationDetailSection"),
  );
  for (const label of [
    "개요·최신 결과",
    "일정",
    "프롬프트",
    "메모리",
    "리포트·실행 이력",
    "근거",
    "고급",
  ]) assert.ok(sectionContract.includes(`label: "${label}"`), `missing detail tab: ${label}`);
  assert.equal((sectionContract.match(/\{ id:/g) ?? []).length, 7);
  assert.equal(sectionContract.includes('id: "overview"'), false);
  const resultPanel = detail.slice(detail.indexOf('tab === "result"'), detail.indexOf('tab === "schedules"'));
  assert.ok(resultPanel.indexOf("<OverviewTab") < resultPanel.indexOf('data-testid="result-selection-context"'));
});

test("schedule UI requires preview, saves only the normalized draft, and invalidates on edit", () => {
  const lab = readFileSync(new URL("../components/AutomationLab.tsx", import.meta.url), "utf8");
  for (const token of [
    "projectScheduleTimeline(triggers)",
    "formatLocalRunAt(nextRunAt, timezone)",
    'aria-label="다음 실행 순 일정 타임라인"',
    "Schedule v{trigger.activeVersion?.version",
    "Trigger r{trigger.revision}",
    "context {JSON.stringify(trigger.config.contextVariables",
    'onInput={() => invalidateSchedulePreview("create")}',
    "onInput={() => invalidateSchedulePreview(trigger.id)}",
    "schedulePreviewSequences.current[key] = (schedulePreviewSequences.current[key] ?? 0) + 1",
    "schedulePreviewSequences.current.create !== requestSequence",
    "schedulePreviewSequences.current[trigger.id] !== requestSequence",
    "preview.normalizedDraft",
    "미리 본 일정 저장",
    "미리 본 새 버전 저장",
  ]) assert.ok(lab.includes(token), `missing schedule UI contract: ${token}`);
  const createSave = lab.slice(
    lab.indexOf("async function saveCreatedSchedule"),
    lab.indexOf("async function updateScheduleTrigger"),
  );
  const updateSave = lab.slice(
    lab.indexOf("async function saveUpdatedSchedule"),
    lab.indexOf("function invalidateSchedulePreview"),
  );
  assert.ok(createSave.includes("preview.normalizedDraft"));
  assert.ok(updateSave.includes("preview.normalizedDraft"));
  assert.equal(createSave.includes("new FormData"), false);
  assert.equal(updateSave.includes("new FormData"), false);
});

test("schedule save recovers stale or CAS-conflicted previews and refreshes local and parent state", () => {
  const lab = readFileSync(new URL("../components/AutomationLab.tsx", import.meta.url), "utf8");
  const recovery = lab.slice(
    lab.indexOf("async function recoverScheduleSave"),
    lab.indexOf("async function createTrigger"),
  );
  for (const token of [
    "ClientApiError",
    '"PREVIEW_STALE"',
    '"VERSION_CONFLICT"',
    "invalidateSchedulePreview(key)",
    "Promise.allSettled([load(), onRefresh()])",
  ]) assert.ok(recovery.includes(token), `missing schedule recovery contract: ${token}`);
  assert.ok((lab.match(/Promise\.allSettled\(\[load\(\), onRefresh\(\)\]\)/g) ?? []).length >= 3);
  assert.ok((lab.match(/preview\.normalizedDraft\.previewGuard/g) ?? []).length >= 2);
  assert.ok(lab.includes("!preview?.hasChanges"));
  assert.ok(lab.includes("설정 변경이 없어 새 버전을 저장하지 않습니다."));
});

test("memory DOM puts readable state and proposal before audit, raw JSON, and Domain Studio", () => {
  const detail = readFileSync(new URL("../components/AutomationDetailPanel.tsx", import.meta.url), "utf8");
  const memory = detail.slice(detail.indexOf("function MemoryTab"), detail.indexOf("function PromptTab"));
  const ordered = [
    "<MemorySchemaRenderer",
    'testId="server-proposal-preview"',
    'className="version-audit-grid"',
    'className="advanced-memory-editor"',
    'className="domain-contract-card"',
  ].map((token) => memory.indexOf(token));
  assert.ok(ordered.every((index) => index >= 0), `missing memory section: ${ordered.join(",")}`);
  assert.deepEqual(ordered, [...ordered].sort((left, right) => left - right));
});

test("schedule E2E selectors use the schedule tab and preview-before-save controls", () => {
  const e2e = readFileSync(new URL("./e2e/dashboard.spec.ts", import.meta.url), "utf8");
  assert.equal(e2e.includes('getByRole("tab", { name: "Automation Lab"'), false);
  assert.ok(e2e.includes('getByRole("tab", { name: "일정", exact: true })'));
  assert.ok(e2e.includes('getByRole("button", { name: "변경 미리보기" })'));
  assert.ok(e2e.includes('getByRole("button", { name: "미리 본 새 버전 저장" })'));
});

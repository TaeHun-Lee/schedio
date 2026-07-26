import assert from "node:assert/strict";
import test from "node:test";
import {
  applyMemoryUpdate,
  compilePrompt,
  createMemoryUpdatePreview,
} from "../lib/promptCompiler.ts";
import {
  automationFixture,
  memoryFixtures,
  promptFixture,
} from "./fixtures.ts";

test("프롬프트 블록 순서와 실행 입력을 고정한다", () => {
  const prompt = compilePrompt({
    automation: automationFixture,
    promptVersion: promptFixture,
    memoryRecords: memoryFixtures,
    executionInput: {
      capturedAt: "2026-07-25T00:00:00.000Z",
      source: "manual",
      variables: { region: "KR" },
      previousRunSummary: "이전 요약",
    },
  });

  const systemIndex = prompt.indexOf("[시스템 지침]");
  const automationIndex = prompt.indexOf("[자동화 프롬프트]");
  const memoryIndex = prompt.indexOf("[현재 메모리 · v8]");
  const executionIndex = prompt.indexOf("[이번 실행 컨텍스트]");
  const outputIndex = prompt.indexOf("[출력 지침]");
  assert.ok(systemIndex < automationIndex);
  assert.ok(automationIndex < memoryIndex);
  assert.ok(memoryIndex < executionIndex);
  assert.ok(executionIndex < outputIndex);
  assert.match(prompt, /기업용 AI 에이전트 · 관리 상태: tracking/);
  assert.doesNotMatch(prompt, /암호화폐 관련 뉴스/);
  assert.match(prompt, /실행 변수: \{"region":"KR"\}/);
});

test("메모리 영향 미리보기 후 원본을 훼손하지 않고 변경한다", () => {
  const memoryRecord = memoryFixtures[0];
  const preview = createMemoryUpdatePreview({
    resultItemId: "change-1",
    memoryRecord,
    nextStatus: "important",
    nextNote: "운영 통제를 우선 확인",
  });
  const updated = applyMemoryUpdate(
    memoryFixtures,
    preview,
    "2026-07-25T01:00:00.000Z",
  );

  assert.equal(memoryRecord.managementState, "tracking");
  assert.equal(updated[0].managementState, "important");
  assert.equal(updated[0].priority, 90);
  assert.match(preview.promptImpact, /가장 높은 우선순위/);
  assert.match(updated[0].managementNote ?? "", /운영 통제/);
});

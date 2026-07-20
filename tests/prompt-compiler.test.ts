import assert from "node:assert/strict";
import test from "node:test";
import {
  applyMemoryUpdate,
  compilePrompt,
  createMemoryUpdatePreview,
} from "../lib/promptCompiler.ts";
import type { Automation, MemoryItem, PromptVersion } from "../types/automation.ts";

const automation: Automation = {
  id: "automation-1",
  name: "Morning Briefing",
  description: "테스트 자동화",
  scheduleLabel: "매일",
  time: "09:00",
  timezone: "Asia/Seoul",
  owner: "Alex",
  model: "test-model",
  status: "active",
  promptVersion: 3,
  memoryVersion: 8,
  nextRunAt: "2025-05-21 09:00",
};

const promptVersion: PromptVersion = {
  id: "prompt-3",
  automationId: automation.id,
  version: 3,
  instruction: "IT/AI 산업의 주요 변화를 분석하세요.",
  outputInstruction: "구조화 결과를 반환하세요.",
  createdBy: "user",
  createdAt: "2025-05-20T00:00:00.000Z",
};

const memoryItems: MemoryItem[] = [
  {
    id: "memory-agent",
    automationId: automation.id,
    subject: "기업용 AI 에이전트",
    status: "tracking",
    note: "실제 배포 사례 확인",
    priority: 60,
    updatedBy: "user",
    updatedAt: "2025-05-20T00:00:00.000Z",
  },
  {
    id: "memory-crypto",
    automationId: automation.id,
    subject: "암호화폐 관련 뉴스",
    status: "ignored",
    priority: 0,
    updatedBy: "user",
    updatedAt: "2025-05-20T00:00:00.000Z",
  },
];

test("compiles prompt with versioned memory state and notes", () => {
  const prompt = compilePrompt({
    automation,
    promptVersion,
    memoryItems,
  });

  assert.match(prompt, /현재 메모리 · v8/);
  assert.match(prompt, /기업용 AI 에이전트 · 계속 추적/);
  assert.match(prompt, /암호화폐 관련 뉴스 · 제외/);
  assert.match(prompt, /구조화 결과를 반환하세요/);
});

test("previews and applies a memory update without mutating the original state", () => {
  const memoryItem = memoryItems.find((item) => item.id === "memory-agent");
  assert.ok(memoryItem);

  const preview = createMemoryUpdatePreview({
    resultItemId: "change-agent-8",
    memoryItem,
    nextStatus: "important",
    nextNote: "실제 도입 사례와 운영 통제를 우선 확인",
  });
  const updated = applyMemoryUpdate(memoryItems, preview, "2025-05-20T01:00:00.000Z");
  const updatedItem = updated.find((item) => item.id === memoryItem.id);

  assert.equal(memoryItem.status, "tracking");
  assert.equal(updatedItem?.status, "important");
  assert.equal(updatedItem?.priority, 90);
  assert.match(preview.promptImpact, /가장 높은 우선순위/);
  assert.match(updatedItem?.note ?? "", /운영 통제/);
});

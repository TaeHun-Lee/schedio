import assert from "node:assert/strict";
import test from "node:test";
import { generateMockStructuredResult } from "../lib/mockModelGateway.ts";
import {
  createReviewRequiredResult,
  isStructuredResult,
  structuredResultJsonSchema,
} from "../lib/resultSchema.ts";
import type { MemoryItem } from "../types/automation.ts";

const memoryItems: MemoryItem[] = [
  {
    id: "memory-agent",
    automationId: "morning-briefing",
    subject: "기업용 AI 에이전트",
    status: "tracking",
    priority: 60,
    updatedBy: "user",
    updatedAt: "2025-05-20T00:00:00.000Z",
  },
  {
    id: "memory-regulation",
    automationId: "morning-briefing",
    subject: "생성형 AI 규제",
    status: "tracking",
    priority: 50,
    updatedBy: "user",
    updatedAt: "2025-05-20T00:00:00.000Z",
  },
];

test("accepts the deterministic gateway result and rejects incomplete output", () => {
  const valid = generateMockStructuredResult(memoryItems, 8);

  assert.equal(isStructuredResult(valid), true);
  assert.equal(isStructuredResult({ headline: "필드 누락" }), false);
});

test("review recovery preserves a useful structured contract", () => {
  const recovered = createReviewRequiredResult("not-json");

  assert.equal(isStructuredResult(recovered), true);
  assert.match(recovered.executiveSummary, /검토/);
  assert.equal(recovered.actionItems[0]?.priority, "high");
});

test("OpenAI schema is strict at the root and result item levels", () => {
  assert.equal(structuredResultJsonSchema.additionalProperties, false);
  assert.equal(structuredResultJsonSchema.properties.changes.items.additionalProperties, false);
  assert.ok(structuredResultJsonSchema.required.includes("nextRunSuggestions"));
});

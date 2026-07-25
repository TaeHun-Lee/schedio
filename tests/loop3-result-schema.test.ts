import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { isStructuredResult, createReviewRequiredResult, structuredResultJsonSchema } from "../lib/resultSchema.ts";
import type { StructuredResult, ResultItem, ActionItem, SourceItem, MemorySuggestion } from "../types/automation.ts";

// ---------------------------------------------------------------------------
// V3-2: 구조화 검증 — isStructuredResult()
// ---------------------------------------------------------------------------

describe("V3-2: isStructuredResult — 구조화 결과 스키마 검증", () => {
  // 유효한 StructuredResult
  const validResult: StructuredResult = {
    headline: "주간 리포트 요약",
    executiveSummary: "금주 주요 지표를 정리했습니다.",
    changes: [
      { id: "c1", subject: "지표 A", title: "변화 감지", summary: "10% 증가", tone: "positive", memoryStatus: "tracking" },
    ],
    findings: [
      { id: "f1", subject: "이슈 B", title: "이상 패턴", summary: "정상 범위 이탈", tone: "warning", memoryStatus: "in_progress" },
    ],
    actionItems: [
      { id: "a1", title: "재검토", description: "지표 A 원인 분석", priority: "high" },
    ],
    sources: [
      { id: "s1", publisher: "내부", title: "주간 데이터", publishedAt: "2025-07-25T09:00:00Z" },
    ],
    nextRunSuggestions: [
      { id: "n1", subject: "지표 C", recommendedStatus: "important", rationale: "주목 필요" },
    ],
    detail: "자세한 내용은 실행 기록을 확인하세요.",
  };

  it("✅ 유효한 StructuredResult를 정확히 식별해야 함", () => {
    assert.strictEqual(isStructuredResult(validResult), true, "유효한 결과는 true 반환해야 함");
  });

  it("✅ headline, executiveSummary, detail이 모두 문자열이어야 함", () => {
    const missingHeadline = { ...validResult, headline: 123 as any };
    assert.strictEqual(isStructuredResult(missingHeadline), false, "headline이 문자열 아니면 false");

    const missingSummary = { ...validResult, executiveSummary: null as any };
    assert.strictEqual(isStructuredResult(missingSummary), false, "executiveSummary가 null이면 false");

    const missingDetail = { ...validResult, detail: undefined as any };
    assert.strictEqual(isStructuredResult(missingDetail), false, "detail이 undefined면 false");
  });

  it("✅ changes 배열의 모든 항목이 ResultItem 스키마를 준수해야 함", () => {
    const invalidChanges = { ...validResult, changes: [{ id: "c1", subject: "X", title: "Y", summary: "Z", tone: "invalid_tone" as any, memoryStatus: "tracking" }] };
    assert.strictEqual(isStructuredResult(invalidChanges), false, "tone이 enum 밖이면 false");

    const missingSubject = { ...validResult, changes: [{ id: "c1", subject: "", title: "Y", summary: "Z", tone: "neutral", memoryStatus: "tracking" }] };
    assert.strictEqual(isStructuredResult(missingSubject), true, "subject가 빈 문자열이어도 string이므로 통과");
  });

  it("✅ findings 배열의 모든 항목이 ResultItem 스키마를 준수해야 함", () => {
    const invalidFindings = { ...validResult, findings: [{ id: "f1", subject: "X", title: "Y", summary: "Z", tone: "neutral", memoryStatus: "invalid_status" as any }] };
    assert.strictEqual(isStructuredResult(invalidFindings), false, "memoryStatus가 enum 밖이면 false");
  });

  it("✅ actionItems의 priority가 high/medium/low enum이어야 함", () => {
    const invalidPriority = { ...validResult, actionItems: [{ id: "a1", title: "X", description: "Y", priority: "critical" as any }] };
    assert.strictEqual(isStructuredResult(invalidPriority), false, "priority가 enum 밖이면 false");

    const missingId = { ...validResult, actionItems: [{ id: "", title: "X", description: "Y", priority: "high" }] };
    assert.strictEqual(isStructuredResult(missingId), false, "actionItem id가 빈 문자열이면 false");
  });

  it("✅ sources의 모든 필드가 문자열이어야 함", () => {
    const invalidSource = { ...validResult, sources: [{ id: "s1", publisher: "X", title: "Y", publishedAt: 123 as any }] };
    assert.strictEqual(isStructuredResult(invalidSource), false, "publishedAt이 숫자면 false");
  });

  it("✅ nextRunSuggestions의 recommendedStatus가 memoryStatuses enum이어야 함", () => {
    const invalidStatus = { ...validResult, nextRunSuggestions: [{ id: "n1", subject: "X", recommendedStatus: "unknown" as any, rationale: "Y" }] };
    assert.strictEqual(isStructuredResult(invalidStatus), false, "recommendedStatus가 enum 밖이면 false");
  });

  it("✅ 모든 필수 필드가 누락되면 false 반환", () => {
    const emptyObj = {};
    assert.strictEqual(isStructuredResult(emptyObj), false, "빈 객체는 false");

    const missingFields = { headline: "X" };
    assert.strictEqual(isStructuredResult(missingFields), false, "필수 필드 누락 시 false");
  });

  it("✅ changes/findings/actionItems/sources/nextRunSuggestions이 배열이 아니면 false", () => {
    assert.strictEqual(isStructuredResult({ ...validResult, changes: "not-an-array" as any }), false);
    assert.strictEqual(isStructuredResult({ ...validResult, findings: 123 as any }), false);
    assert.strictEqual(isStructuredResult({ ...validResult, actionItems: null as any }), false);
    assert.strictEqual(isStructuredResult({ ...validResult, sources: "str" as any }), false);
    assert.strictEqual(isStructuredResult({ ...validResult, nextRunSuggestions: {} as any }), false);
  });

  it("✅ changes나 findings 배열 내 항목 하나가 무효하면 전체가 false", () => {
    const mixedChanges = {
      ...validResult,
      changes: [
        { id: "c1", subject: "A", title: "B", summary: "C", tone: "neutral", memoryStatus: "tracking" },
        { id: "c2", subject: "X", title: "Y", summary: "Z", tone: "invalid" as any, memoryStatus: "tracking" },
      ],
    };
    assert.strictEqual(isStructuredResult(mixedChanges), false, "항목 하나가 무효하면 전체 false");
  });

  it("✅ sources 배열 내 항목 하나가 무효하면 전체가 false", () => {
    const mixedSources = {
      ...validResult,
      sources: [
        { id: "s1", publisher: "A", title: "B", publishedAt: "2025-01-01T00:00:00Z" },
        { id: "s2", publisher: "C", title: "D", publishedAt: 999 as any },
      ],
    };
    assert.strictEqual(isStructuredResult(mixedSources), false, "source 하나가 무효하면 전체 false");
  });

  it("✅ detail이 빈 문자열이어도 유효함 (schema상 문자열이기만 하면 됨)", () => {
    const emptyDetail = { ...validResult, detail: "" };
    assert.strictEqual(isStructuredResult(emptyDetail), true, "빈 문자열 detail도 유효");
  });

  it("✅ changes/findings가 빈 배열이어도 유효함", () => {
    const emptyArrays = { ...validResult, changes: [], findings: [], actionItems: [], sources: [], nextRunSuggestions: [] };
    assert.strictEqual(isStructuredResult(emptyArrays), true, "빈 배열도 유효");
  });

  it("✅ actionItems가 빈 배열이어도 유효함", () => {
    const emptyActions = { ...validResult, actionItems: [] };
    assert.strictEqual(isStructuredResult(emptyActions), true, "빈 actionItems 배열도 유효");
  });

  it("✅ sources가 빈 배열이어도 유효함", () => {
    const emptySources = { ...validResult, sources: [] };
    assert.strictEqual(isStructuredResult(emptySources), true, "빈 sources 배열도 유효");
  });

  it("✅ nextRunSuggestions이 빈 배열이어도 유효함", () => {
    const emptySuggestions = { ...validResult, nextRunSuggestions: [] };
    assert.strictEqual(isStructuredResult(emptySuggestions), true, "빈 nextRunSuggestions 배열도 유효");
  });

  it("✅ memoryStatuses 모든 값이 허용됨", () => {
    const allStatuses = ["tracking", "important", "in_progress", "blocked", "resolved", "ignored"];
    for (const status of allStatuses) {
      const result = { ...validResult, changes: [{ id: "c1", subject: "A", title: "B", summary: "C", tone: "neutral", memoryStatus: status }] };
      assert.strictEqual(isStructuredResult(result), true, `${status}는 유효한 memoryStatus여야 함`);
    }
  });

  it("✅ tone 모든 값이 허용됨", () => {
    const allTones = ["neutral", "positive", "warning"];
    for (const tone of allTones) {
      const result = { ...validResult, changes: [{ id: "c1", subject: "A", title: "B", summary: "C", tone, memoryStatus: "tracking" }] };
      assert.strictEqual(isStructuredResult(result), true, `${tone}는 유효한 tone이어야 함`);
    }
  });

  it("✅ priority 모든 값이 허용됨", () => {
    const allPriorities = ["high", "medium", "low"];
    for (const priority of allPriorities) {
      const result = { ...validResult, actionItems: [{ id: "a1", title: "X", description: "Y", priority }] };
      assert.strictEqual(isStructuredResult(result), true, `${priority}는 유효한 priority여야 함`);
    }
  });
});

// ---------------------------------------------------------------------------
// V3-3: 구조화 실패 처리 — createReviewRequiredResult()
// ---------------------------------------------------------------------------

describe("V3-3: createReviewRequiredResult — 구조화 실패 시 안전장치", () => {
  it("✅ rawOutput의 길이를 정확히 기록해야 함", () => {
    const raw = '{"malformed": json}';
    const result = createReviewRequiredResult(raw);
    assert.strictEqual(result.detail.includes("18자"), true, "원본 응답 길이가 detail에 기록되어야 함");
  });

  it("✅ headline이 고정되어야 함", () => {
    const result = createReviewRequiredResult("any raw output");
    assert.strictEqual(result.headline, "결과 형식을 자동으로 복구하지 못했습니다");
  });

  it("✅ executiveSummary가 고정되어야 함", () => {
    const result = createReviewRequiredResult("any raw output");
    assert.strictEqual(result.executiveSummary.includes("구조화 계약을 충족하지 않아"), true);
  });

  it("✅ changes와 findings가 빈 배열이어야 함", () => {
    const result = createReviewRequiredResult("any raw output");
    assert.strictEqual(result.changes.length, 0, "changes는 빈 배열");
    assert.strictEqual(result.findings.length, 0, "findings는 빈 배열");
  });

  it("✅ actionItems에 고우선순위 검토 액션이 포함되어야 함", () => {
    const result = createReviewRequiredResult("any raw output");
    assert.strictEqual(result.actionItems.length, 1, "actionItems는 1개");
    assert.strictEqual(result.actionItems[0].priority, "high", "actionItem priority는 high");
    assert.strictEqual(result.actionItems[0].title, "원본 응답 검토", "actionItem title은 고정");
  });

  it("✅ sources가 빈 배열이어야 함", () => {
    const result = createReviewRequiredResult("any raw output");
    assert.strictEqual(result.sources.length, 0, "sources는 빈 배열");
  });

  it("✅ nextRunSuggestions가 빈 배열이어야 함", () => {
    const result = createReviewRequiredResult("any raw output");
    assert.strictEqual(result.nextRunSuggestions.length, 0, "nextRunSuggestions는 빈 배열");
  });

  it("✅ detail이 원본 응답 길이를 포함해야 함 (로컬라이제이션 포함)", () => {
    const result = createReviewRequiredResult("short");
    assert.strictEqual(result.detail.includes("5자"), true, "짧은 원본의 길이가 detail에 기록");
  });

  it("✅ 빈 문자열 rawOutput도 처리해야 함", () => {
    const result = createReviewRequiredResult("");
    assert.strictEqual(result.detail.includes("0자"), true, "빈 원본의 길이가 detail에 기록");
    assert.strictEqual(result.headline, "결과 형식을 자동으로 복구하지 못했습니다");
  });

  it("✅ 생성된 결과가 StructuredResult 타입을 준수해야 함", () => {
    const raw = '{"broken": json';
    const result = createReviewRequiredResult(raw);
    // isStructuredResult로 재검증 — createReviewRequiredResult이 반환하는 객체도 스키마 준수
    assert.strictEqual(isStructuredResult(result), true, "createReviewRequiredResult 결과는 isStructuredResult 통과해야 함");
  });

  it("✅ 긴 rawOutput도 처리해야 함 (로컬라이제이션 포맷)", () => {
    const longRaw = "x".repeat(12345);
    const result = createReviewRequiredResult(longRaw);
    assert.strictEqual(result.detail.includes("12,345자"), true, "긴 원본의 천 단위 구분 포맷 확인");
  });
});

// ---------------------------------------------------------------------------
// 추가: isStructuredResult의 스키마 정의 자체 검증
// ---------------------------------------------------------------------------

describe("V3-2 추가: structuredResultJsonSchema 정의 검증", () => {
  it("✅ schema에 모든 필수 필드가 정의되어 있어야 함", () => {
    const requiredFields = structuredResultJsonSchema.required as unknown as string[];
    const expectedFields = ["headline", "executiveSummary", "changes", "findings", "actionItems", "sources", "nextRunSuggestions", "detail"];
    for (const field of expectedFields) {
      assert.ok(requiredFields.includes(field), `${field}가 schema.required에 포함되어야 함`);
    }
    assert.strictEqual(requiredFields.length, expectedFields.length, "필수 필드 수가 정확히 8개여야 함");
  });

  it("✅ actionItems 스키마 items가 id/title/description/priority를 요구한다", () => {
    const actionItemSchema = (structuredResultJsonSchema.properties as any).actionItems.items as any;
    const required = actionItemSchema.required as string[];
    assert.ok(required.includes("id"), "actionItem에 id 필수");
    assert.ok(required.includes("title"), "actionItem에 title 필수");
    assert.ok(required.includes("description"), "actionItem에 description 필수");
    assert.ok(required.includes("priority"), "actionItem에 priority 필수");
    assert.strictEqual(required.length, 4, "actionItem 필수 필드는 정확히 4개");
  });

  it("✅ source 스키마 items가 id/publisher/title/publishedAt를 요구한다", () => {
    const sourceSchema = (structuredResultJsonSchema.properties as any).sources.items as any;
    const required = sourceSchema.required as string[];
    assert.ok(required.includes("id"), "source에 id 필수");
    assert.ok(required.includes("publisher"), "source에 publisher 필수");
    assert.ok(required.includes("title"), "source에 title 필수");
    assert.ok(required.includes("publishedAt"), "source에 publishedAt 필수");
    assert.strictEqual(required.length, 4, "source 필수 필드는 정확히 4개");
  });

  it("✅ nextRunSuggestion 스키마 items가 id/subject/recommendedStatus/rationale를 요구한다", () => {
    const suggestionSchema = (structuredResultJsonSchema.properties as any).nextRunSuggestions.items as any;
    const required = suggestionSchema.required as string[];
    assert.ok(required.includes("id"), "suggestion에 id 필수");
    assert.ok(required.includes("subject"), "suggestion에 subject 필수");
    assert.ok(required.includes("recommendedStatus"), "suggestion에 recommendedStatus 필수");
    assert.ok(required.includes("rationale"), "suggestion에 rationale 필수");
    assert.strictEqual(required.length, 4, "suggestion 필수 필드는 정확히 4개");
  });
});

console.log("\n✅ Loop 3 검증 완료: V3-2 구조화 검증 + V3-3 구조화 실패 처리");

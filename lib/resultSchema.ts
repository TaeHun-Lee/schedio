import type { StructuredResult } from "@/types/automation";

const memoryStatuses = [
  "tracking",
  "important",
  "in_progress",
  "blocked",
  "resolved",
  "ignored",
] as const;

const resultItemSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "subject", "title", "summary", "tone", "memoryStatus"],
  properties: {
    id: { type: "string" },
    subject: { type: "string" },
    title: { type: "string" },
    summary: { type: "string" },
    tone: { type: "string", enum: ["neutral", "positive", "warning"] },
    memoryStatus: { type: "string", enum: memoryStatuses },
  },
} as const;

export const structuredResultJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "headline",
    "executiveSummary",
    "changes",
    "findings",
    "actionItems",
    "sources",
    "nextRunSuggestions",
    "detail",
  ],
  properties: {
    headline: { type: "string" },
    executiveSummary: { type: "string" },
    changes: { type: "array", items: resultItemSchema },
    findings: { type: "array", items: resultItemSchema },
    actionItems: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "title", "description", "priority"],
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          description: { type: "string" },
          priority: { type: "string", enum: ["high", "medium", "low"] },
        },
      },
    },
    sources: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "publisher", "title", "publishedAt"],
        properties: {
          id: { type: "string" },
          publisher: { type: "string" },
          title: { type: "string" },
          publishedAt: { type: "string" },
        },
      },
    },
    nextRunSuggestions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "subject", "recommendedStatus", "rationale"],
        properties: {
          id: { type: "string" },
          subject: { type: "string" },
          recommendedStatus: { type: "string", enum: memoryStatuses },
          rationale: { type: "string" },
        },
      },
    },
    detail: { type: "string" },
  },
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isEnum<T extends readonly string[]>(value: unknown, values: T): value is T[number] {
  return isString(value) && values.includes(value as T[number]);
}

function isResultItem(value: unknown) {
  if (!isRecord(value)) return false;
  return ["id", "subject", "title", "summary"].every((key) => isString(value[key]))
    && isEnum(value.tone, ["neutral", "positive", "warning"] as const)
    && isEnum(value.memoryStatus, memoryStatuses);
}

export function isStructuredResult(value: unknown): value is StructuredResult {
  if (!isRecord(value)) return false;
  if (!isString(value.headline) || !isString(value.executiveSummary) || !isString(value.detail)) return false;
  if (!Array.isArray(value.changes) || !value.changes.every(isResultItem)) return false;
  if (!Array.isArray(value.findings) || !value.findings.every(isResultItem)) return false;
  if (!Array.isArray(value.actionItems) || !value.actionItems.every((item) => (
    isRecord(item)
    && isString(item.id)
    && isString(item.title)
    && isString(item.description)
    && isEnum(item.priority, ["high", "medium", "low"] as const)
  ))) return false;
  if (!Array.isArray(value.sources) || !value.sources.every((source) => (
    isRecord(source)
    && isString(source.id)
    && isString(source.publisher)
    && isString(source.title)
    && isString(source.publishedAt)
  ))) return false;
  return Array.isArray(value.nextRunSuggestions) && value.nextRunSuggestions.every((suggestion) => (
    isRecord(suggestion)
    && isString(suggestion.id)
    && isString(suggestion.subject)
    && isEnum(suggestion.recommendedStatus, memoryStatuses)
    && isString(suggestion.rationale)
  ));
}

export function createReviewRequiredResult(rawOutput: string): StructuredResult {
  return {
    headline: "결과 형식을 자동으로 복구하지 못했습니다",
    executiveSummary: "모델 실행은 완료됐지만 결과가 Schedio의 구조화 계약을 충족하지 않아 사용자 검토가 필요합니다.",
    changes: [],
    findings: [],
    actionItems: [{
      id: "action-review-raw-output",
      title: "원본 응답 검토",
      description: "아래 상세 영역에서 원본 응답을 확인한 뒤 다시 실행하세요.",
      priority: "high",
    }],
    sources: [],
    nextRunSuggestions: [],
    detail: `구조화 검증에 실패했습니다. 원본 응답 ${rawOutput.length.toLocaleString("ko-KR")}자를 보존했습니다.`,
  };
}

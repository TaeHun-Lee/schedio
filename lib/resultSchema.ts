import type {
  NormalizationStatus,
  StructuredResult,
} from "@/types/automation";
import { validateJsonSchema } from "./memoryKernel.ts";
import type { JsonSchema } from "@/types/domain";

const memoryStatuses = [
  "tracking",
  "important",
  "in_progress",
  "blocked",
  "resolved",
  "ignored",
] as const;

const resultItemKeys = [
  "id",
  "memoryRecordId",
  "subject",
  "title",
  "summary",
  "tone",
  "memoryStatus",
] as const;
const actionItemKeys = ["id", "title", "description", "priority"] as const;
const sourceItemKeys = ["id", "publisher", "title", "publishedAt", "url"] as const;
const suggestionKeys = [
  "id",
  "memoryRecordId",
  "subject",
  "recommendedStatus",
  "rationale",
] as const;
const claimKeys = ["id", "statement", "evidenceIds", "inference"] as const;
const resultKeys = [
  "envelopeVersion",
  "headline",
  "executiveSummary",
  "changes",
  "findings",
  "actionItems",
  "sources",
  "nextRunSuggestions",
  "claims",
  "domainData",
  "detail",
] as const;

const nonEmptyStringSchema = { type: "string", minLength: 1 } as const;
const resultItemSchema = {
  type: "object",
  additionalProperties: false,
  required: resultItemKeys,
  properties: {
    id: nonEmptyStringSchema,
    memoryRecordId: nonEmptyStringSchema,
    subject: nonEmptyStringSchema,
    title: nonEmptyStringSchema,
    summary: nonEmptyStringSchema,
    tone: { type: "string", enum: ["neutral", "positive", "warning"] },
    memoryStatus: { type: "string", enum: memoryStatuses },
  },
} as const;

export const structuredResultJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: resultKeys,
  properties: {
    envelopeVersion: { type: "string", const: "1.0" },
    headline: nonEmptyStringSchema,
    executiveSummary: nonEmptyStringSchema,
    changes: { type: "array", items: resultItemSchema },
    findings: { type: "array", items: resultItemSchema },
    actionItems: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: actionItemKeys,
        properties: {
          id: nonEmptyStringSchema,
          memoryRecordId: nonEmptyStringSchema,
          title: nonEmptyStringSchema,
          description: nonEmptyStringSchema,
          priority: { type: "string", enum: ["high", "medium", "low"] },
        },
      },
    },
    sources: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: sourceItemKeys,
        properties: {
          id: nonEmptyStringSchema,
          publisher: nonEmptyStringSchema,
          title: nonEmptyStringSchema,
          publishedAt: nonEmptyStringSchema,
          url: nonEmptyStringSchema,
        },
      },
    },
    nextRunSuggestions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: suggestionKeys,
        properties: {
          id: nonEmptyStringSchema,
          subject: nonEmptyStringSchema,
          recommendedStatus: { type: "string", enum: memoryStatuses },
          rationale: nonEmptyStringSchema,
        },
      },
    },
    claims: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: claimKeys,
        properties: {
          id: nonEmptyStringSchema,
          statement: nonEmptyStringSchema,
          evidenceIds: { type: "array", items: nonEmptyStringSchema, uniqueItems: true },
          inference: { type: "boolean" },
        },
      },
    },
    domainData: {},
    detail: nonEmptyStringSchema,
  },
} as const;

export function createStructuredResultJsonSchema(reportSchema?: JsonSchema) {
  if (!reportSchema) return structuredResultJsonSchema;
  return {
    ...structuredResultJsonSchema,
    properties: {
      ...structuredResultJsonSchema.properties,
      domainData: reportSchema,
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isEnum<T extends readonly string[]>(
  value: unknown,
  values: T,
): value is T[number] {
  return typeof value === "string" && values.includes(value as T[number]);
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
) {
  return Object.keys(value).every((key) => keys.includes(key));
}

function isResultItem(value: unknown) {
  if (!isRecord(value) || !hasOnlyKeys(value, resultItemKeys)) return false;
  return ["id", "subject", "title", "summary"].every(
    (key) => isNonEmptyString(value[key]),
  )
    && isEnum(value.tone, ["neutral", "positive", "warning"] as const)
    && isEnum(value.memoryStatus, memoryStatuses)
    && isNonEmptyString(value.memoryRecordId);
}

function isHttpUrl(value: unknown) {
  if (!isNonEmptyString(value)) return false;
  try {
    return (["http:", "https:"] as string[]).includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

export function isStructuredResult(value: unknown): value is StructuredResult {
  if (!isRecord(value) || !hasOnlyKeys(value, resultKeys)) return false;
  if (
    value.envelopeVersion !== "1.0"
    || !isNonEmptyString(value.headline)
    || !isNonEmptyString(value.executiveSummary)
    || !isNonEmptyString(value.detail)
  ) return false;
  if (!Array.isArray(value.changes) || !value.changes.every(isResultItem)) return false;
  if (!Array.isArray(value.findings) || !value.findings.every(isResultItem)) return false;
  if (!Array.isArray(value.actionItems) || !value.actionItems.every((item) => (
    isRecord(item)
    && hasOnlyKeys(item, actionItemKeys)
    && isNonEmptyString(item.id)
    && isNonEmptyString(item.title)
    && isNonEmptyString(item.description)
    && isEnum(item.priority, ["high", "medium", "low"] as const)
  ))) return false;
  if (!Array.isArray(value.sources) || !value.sources.every((source) => (
    isRecord(source)
    && hasOnlyKeys(source, sourceItemKeys)
    && isNonEmptyString(source.id)
    && isNonEmptyString(source.publisher)
    && isNonEmptyString(source.title)
    && isNonEmptyString(source.publishedAt)
    && isHttpUrl(source.url)
  ))) return false;
  return Array.isArray(value.nextRunSuggestions)
    && value.nextRunSuggestions.every((suggestion) => (
      isRecord(suggestion)
      && hasOnlyKeys(suggestion, suggestionKeys)
      && isNonEmptyString(suggestion.id)
      && isNonEmptyString(suggestion.memoryRecordId)
      && isNonEmptyString(suggestion.subject)
      && isEnum(suggestion.recommendedStatus, memoryStatuses)
      && isNonEmptyString(suggestion.rationale)
    ))
    && Array.isArray(value.claims)
    && value.claims.every((claim) => (
      isRecord(claim)
      && hasOnlyKeys(claim, claimKeys)
      && isNonEmptyString(claim.id)
      && isNonEmptyString(claim.statement)
      && Array.isArray(claim.evidenceIds)
      && claim.evidenceIds.every(isNonEmptyString)
      && new Set(claim.evidenceIds).size === claim.evidenceIds.length
      && typeof claim.inference === "boolean"
    ))
    && value.domainData !== undefined;
}

function upgradeLegacyEnvelope(value: unknown) {
  if (!isRecord(value) || Object.hasOwn(value, "envelopeVersion")) return value;
  const withRecordIds = (items: unknown) => Array.isArray(items)
    ? items.map((item) => isRecord(item) && !Object.hasOwn(item, "memoryRecordId")
      ? { ...item, memoryRecordId: `legacy-subject:${String(item.subject ?? item.id ?? "unknown")}` }
      : item)
    : items;
  return {
    ...value,
    changes: withRecordIds(value.changes),
    findings: withRecordIds(value.findings),
    nextRunSuggestions: withRecordIds(value.nextRunSuggestions),
    envelopeVersion: "1.0",
    claims: [],
    domainData: null,
  };
}

export function parseStructuredResult(rawOutput: string, reportSchema?: JsonSchema): {
  value?: StructuredResult;
  normalizationStatus: NormalizationStatus;
} {
  const trimmed = rawOutput.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced?.[1] ?? trimmed;
  let parsed: unknown;
  try {
    parsed = upgradeLegacyEnvelope(JSON.parse(candidate));
  } catch {
    return { normalizationStatus: "review_required" };
  }
  if (!isStructuredResult(parsed) || validateJsonSchema(parsed.domainData, reportSchema).length) {
    return { normalizationStatus: "review_required" };
  }
  return {
    value: parsed,
    normalizationStatus: fenced ? "repaired" : "strict",
  };
}

export function createReviewRequiredResult(rawOutput: string): StructuredResult {
  return {
    envelopeVersion: "1.0",
    claims: [],
    domainData: null,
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

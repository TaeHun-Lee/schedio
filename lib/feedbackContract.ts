import { validateJsonSchema, validateSchemaDefinition } from "./memoryKernel.ts";
import type { FeedbackSubmission } from "@/types/automation";
import type {
  DeclarativeFeedbackMapping,
  JsonValue,
  MemoryMutationOperation,
  MemoryRecord,
} from "@/types/domain";

const SAFE_TEMPLATE = /{{\s*(feedback\.(?:text|structured(?:\.[A-Za-z0-9_-]+)*)|context\.(?:runId|resultItemId|capturedAt))\s*}}/g;
const FORBIDDEN_SEGMENTS = new Set(["__proto__", "prototype", "constructor"]);

export interface FeedbackAdapterContext {
  runId: string;
  resultItemId?: string;
  capturedAt: string;
  createKey: () => string;
  records: readonly MemoryRecord[];
}

export interface AdaptedFeedback {
  operations: MemoryMutationOperation[];
  normalizedFeedback: JsonValue;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonSize(value: unknown) {
  try {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? Number.POSITIVE_INFINITY : new TextEncoder().encode(serialized).byteLength;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

function cleanTemplate(value: unknown, path: string, required = true) {
  if (value === undefined && !required) return undefined;
  if (typeof value !== "string" || (required && !value.trim()) || value.length > 1_000) {
    throw new Error(`${path} 값은 ${required ? "1~" : ""}1,000자 문자열이어야 합니다.`);
  }
  const unknown = [...value.matchAll(/{{\s*([^}]+)\s*}}/g)]
    .map((match) => match[1].trim())
    .filter((expression) => !/^(feedback\.(?:text|structured(?:\.[A-Za-z0-9_-]+)*)|context\.(?:runId|resultItemId|capturedAt))$/.test(expression));
  if (unknown.length) throw new Error(`${path}에 허용되지 않는 template 표현식이 있습니다.`);
  return value.trim();
}

export function validateDeclarativeFeedbackMappings(rawMappings: readonly unknown[]) {
  const issues: Array<{ path: string; message: string }> = [];
  if (rawMappings.length > 20) {
    issues.push({ path: "/feedbackMappings", message: "피드백 mapping은 최대 20개입니다." });
  }
  const ids = new Set<string>();
  rawMappings.slice(0, 20).forEach((raw, index) => {
    const path = `/feedbackMappings/${index}`;
    if (!isObject(raw)) {
      issues.push({ path, message: "피드백 mapping은 객체여야 합니다." });
      return;
    }
    const mapping = raw as Partial<DeclarativeFeedbackMapping>;
    if (typeof mapping.id !== "string" || !/^[A-Za-z0-9._-]{1,80}$/.test(mapping.id)) {
      issues.push({ path: `${path}/id`, message: "mapping ID는 영문, 숫자, 점, 밑줄, 하이픈 1~80자여야 합니다." });
    } else if (ids.has(mapping.id)) {
      issues.push({ path: `${path}/id`, message: "mapping ID는 중복될 수 없습니다." });
    } else ids.add(mapping.id);
    if (mapping.operation !== "create") {
      issues.push({ path: `${path}/operation`, message: "선언형 mapping은 create 연산만 지원합니다." });
    }
    for (const [key, max] of [["label", 120], ["namespace", 120], ["recordType", 120]] as const) {
      const value = mapping[key];
      if (typeof value !== "string" || !value.trim() || value.length > max) {
        issues.push({ path: `${path}/${key}`, message: `${key} 값은 1~${max}자여야 합니다.` });
      }
    }
    try {
      cleanTemplate(mapping.labelTemplate, `${path}/labelTemplate`);
      cleanTemplate(mapping.keyTemplate, `${path}/keyTemplate`, false);
      cleanTemplate(mapping.managementNoteTemplate, `${path}/managementNoteTemplate`, false);
    } catch (error) {
      issues.push({ path, message: error instanceof Error ? error.message : "template이 올바르지 않습니다." });
    }
    if (mapping.valueTemplate === undefined || jsonSize(mapping.valueTemplate) > 16 * 1024) {
      issues.push({ path: `${path}/valueTemplate`, message: "valueTemplate은 16KB 이하 JSON이어야 합니다." });
    }
    if (mapping.inputSchema) {
      issues.push(...validateSchemaDefinition(mapping.inputSchema).map((issue) => ({
        path: `${path}/inputSchema${issue.path}`,
        message: issue.message,
      })));
    }
    if (mapping.priority !== undefined && (!Number.isInteger(mapping.priority) || mapping.priority < 0 || mapping.priority > 100)) {
      issues.push({ path: `${path}/priority`, message: "우선순위는 0~100 정수여야 합니다." });
    }
    if (mapping.tags && (mapping.tags.length > 20 || mapping.tags.some((tag) => typeof tag !== "string" || !tag.trim() || tag.length > 80))) {
      issues.push({ path: `${path}/tags`, message: "태그는 최대 20개, 각 1~80자여야 합니다." });
    }
  });
  return issues;
}

function readPath(root: unknown, segments: string[]) {
  let value = root;
  for (const segment of segments) {
    if (FORBIDDEN_SEGMENTS.has(segment) || !isObject(value) || !Object.hasOwn(value, segment)) return undefined;
    value = value[segment];
  }
  return value;
}

function resolveExpression(expression: string, input: JsonValue, context: FeedbackAdapterContext): JsonValue {
  if (expression === "context.runId") return context.runId;
  if (expression === "context.resultItemId") return context.resultItemId ?? "";
  if (expression === "context.capturedAt") return context.capturedAt;
  if (expression === "feedback.text") return typeof input === "string" ? input : "";
  const path = expression.split(".").slice(2);
  const value = readPath(input, path);
  return value === undefined ? null : structuredClone(value) as JsonValue;
}

function renderString(template: string, input: JsonValue, context: FeedbackAdapterContext): JsonValue {
  const exact = template.match(/^{{\s*(feedback\.(?:text|structured(?:\.[A-Za-z0-9_-]+)*)|context\.(?:runId|resultItemId|capturedAt))\s*}}$/);
  if (exact) return resolveExpression(exact[1], input, context);
  return template.replace(SAFE_TEMPLATE, (_match, expression: string) => {
    const value = resolveExpression(expression, input, context);
    return typeof value === "string" ? value : JSON.stringify(value);
  });
}

function renderTemplate(value: JsonValue, input: JsonValue, context: FeedbackAdapterContext): JsonValue {
  if (typeof value === "string") return renderString(value, input, context);
  if (Array.isArray(value)) return value.map((item) => renderTemplate(item, input, context));
  if (isObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key,
      renderTemplate(item as JsonValue, input, context),
    ]));
  }
  return value;
}

export function applyDeclarativeFeedbackMapping(
  mapping: DeclarativeFeedbackMapping,
  input: JsonValue,
  context: FeedbackAdapterContext,
): AdaptedFeedback {
  const issues = mapping.inputSchema ? validateJsonSchema(input, mapping.inputSchema) : [];
  if (issues.length) {
    throw new Error(issues.map((issue) => `${issue.path || "/"}: ${issue.message}`).join("\n"));
  }
  const label = String(renderString(mapping.labelTemplate, input, context)).trim();
  const key = mapping.keyTemplate
    ? String(renderString(mapping.keyTemplate, input, context)).trim() || undefined
    : undefined;
  const managementNote = mapping.managementNoteTemplate
    ? String(renderString(mapping.managementNoteTemplate, input, context)).trim() || undefined
    : undefined;
  return {
    normalizedFeedback: { mode: "structured", mappingId: mapping.id, input },
    operations: [{
      operation: "create",
      namespace: mapping.namespace,
      recordType: mapping.recordType,
      key,
      label,
      value: renderTemplate(mapping.valueTemplate, input, context),
      managementState: mapping.managementState ?? "tracking",
      managementNote,
      priority: mapping.priority ?? 50,
      tags: mapping.tags ?? [],
    }],
  };
}

export function adaptGenericFeedback(
  feedback: FeedbackSubmission,
  context: FeedbackAdapterContext,
): AdaptedFeedback {
  if (feedback.mode === "free_text") {
    const text = feedback.text.trim();
    if (!text || text.length > 4_000) throw new Error("자유형 피드백은 1~4,000자여야 합니다.");
    return {
      normalizedFeedback: { mode: feedback.mode, text },
      operations: [{
        operation: "create",
        namespace: "feedback",
        recordType: "user_feedback",
        key: context.createKey(),
        label: text.length > 80 ? `${text.slice(0, 77)}...` : text,
        value: {
          text,
          capturedAt: context.capturedAt,
          sourceRunId: context.runId,
          resultItemId: context.resultItemId ?? null,
        },
        managementState: "tracking",
        priority: 50,
        tags: ["user-feedback"],
      }],
    };
  }
  if (feedback.mode === "status_note") {
    if (!feedback.managementState && feedback.managementNote === undefined) {
      throw new Error("변경할 관리 상태 또는 관리 메모가 필요합니다.");
    }
    if (feedback.managementNote !== undefined && feedback.managementNote.length > 2_000) {
      throw new Error("관리 메모는 최대 2,000자입니다.");
    }
    const patch: NonNullable<MemoryMutationOperation["patch"]> = [];
    if (feedback.managementState) patch.push({ op: "replace", path: "/managementState", value: feedback.managementState });
    if (feedback.managementNote !== undefined) {
      patch.push({ op: "add", path: "/managementNote", value: feedback.managementNote.trim() });
    }
    return {
      normalizedFeedback: structuredClone(feedback) as unknown as JsonValue,
      operations: [{ operation: "patch", recordId: feedback.targetRecordId, patch }],
    };
  }
  if (feedback.mode === "patch_record") {
    if (!Array.isArray(feedback.patch) || !feedback.patch.length || feedback.patch.length > 50) {
      throw new Error("JSON Patch는 1~50개여야 합니다.");
    }
    return {
      normalizedFeedback: structuredClone(feedback) as unknown as JsonValue,
      operations: [{ operation: "patch", recordId: feedback.targetRecordId, patch: feedback.patch }],
    };
  }
  if (feedback.mode === "create_record") {
    return {
      normalizedFeedback: structuredClone(feedback) as unknown as JsonValue,
      operations: [{ operation: "create", ...feedback.record }],
    };
  }
  throw new Error("구조화 피드백에는 선언형 mapping 또는 trusted Domain Pack adapter가 필요합니다.");
}

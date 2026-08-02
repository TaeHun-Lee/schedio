import {
  validateJsonSchema,
  validateSchemaDefinition,
  type SchemaValidationIssue,
} from "./memoryKernel.ts";
import type {
  JsonPatchOperation,
  JsonPrimitive,
  JsonValue,
  MemoryRecord,
  MemoryUiAction,
  MemoryUiColumn,
  MemoryUiField,
  MemoryUiRecordView,
  MemoryUiSchema,
} from "@/types/domain";

const limits = {
  maxBytes: 48 * 1024,
  maxDepth: 32,
  maxNodes: 2_048,
  maxViews: 12,
  maxColumns: 16,
  maxFields: 16,
  maxActions: 8,
  maxOptions: 30,
  maxPointerDepth: 10,
} as const;

const forbiddenSegments = new Set(["__proto__", "prototype", "constructor"]);
const identifierPattern = /^[A-Za-z0-9._-]{1,80}$/;
const allowedRootKeys = new Set(["contractVersion", "title", "description", "recordViews", "actions"]);
const allowedViewKeys = new Set(["id", "title", "description", "selector", "columns", "editLabel", "editFields"]);
const allowedSelectorKeys = new Set(["namespace", "recordType"]);
const allowedColumnKeys = new Set(["id", "label", "path", "format"]);
const allowedFieldKeys = new Set(["id", "label", "path", "control", "required", "placeholder", "min", "max", "step", "options"]);
const allowedOptionKeys = new Set(["label", "value"]);
const allowedActionKeys = new Set(["id", "title", "description", "submitLabel", "mappingId", "inputSchema", "fields"]);
const allowedFormats = new Set(["text", "number", "date", "datetime", "json"]);
const allowedControls = new Set(["text", "number", "date", "datetime-local", "select", "textarea"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function unknownKeys(value: Record<string, unknown>, allowed: Set<string>, path: string) {
  return Object.keys(value)
    .filter((key) => !allowed.has(key))
    .map((key) => ({ path: `${path}/${key}`, message: `허용되지 않는 UI schema 속성입니다: ${key}` }));
}

function stringIssue(value: unknown, path: string, maxLength: number, required = true) {
  return typeof value !== "string" || (required && !value.trim()) || value.length > maxLength
    ? [{ path, message: `${path.split("/").at(-1)} 값은 ${required ? "1~" : "0~"}${maxLength}자 문자열이어야 합니다.` }]
    : [];
}

function pointerSegments(path: unknown, issuePath: string) {
  if (typeof path !== "string" || !path.startsWith("/") || path.length > 500) {
    return { segments: [] as string[], issues: [{ path: issuePath, message: "JSON Pointer는 /로 시작하는 500자 이하 문자열이어야 합니다." }] };
  }
  const rawSegments = path.slice(1).split("/");
  if (!rawSegments.length || rawSegments.length > limits.maxPointerDepth) {
    return { segments: [] as string[], issues: [{ path: issuePath, message: `JSON Pointer 깊이는 1~${limits.maxPointerDepth}단계여야 합니다.` }] };
  }
  try {
    const segments = rawSegments.map((segment) => {
      if (/~(?:[^01]|$)/.test(segment)) throw new Error("JSON Pointer escape가 올바르지 않습니다.");
      const decoded = segment.replaceAll("~1", "/").replaceAll("~0", "~");
      if (!decoded || forbiddenSegments.has(decoded)) throw new Error("허용되지 않는 JSON Pointer 구간입니다.");
      return decoded;
    });
    return { segments, issues: [] as SchemaValidationIssue[] };
  } catch (error) {
    return { segments: [] as string[], issues: [{ path: issuePath, message: error instanceof Error ? error.message : "JSON Pointer가 올바르지 않습니다." }] };
  }
}

function assertPlainJson(value: unknown, path: string, active = new WeakSet<object>()): SchemaValidationIssue[] {
  if (value === null || typeof value === "string" || typeof value === "boolean") return [];
  if (typeof value === "number") {
    return Number.isFinite(value) ? [] : [{ path, message: "유한한 JSON 숫자만 허용됩니다." }];
  }
  if (typeof value !== "object") return [{ path, message: "함수나 비-JSON 값을 포함하지 않는 JSON 값이어야 합니다." }];
  if (active.has(value as object)) return [{ path, message: "순환하는 UI schema는 허용되지 않습니다." }];
  active.add(value as object);
  const issues: SchemaValidationIssue[] = [];
  if (Array.isArray(value)) {
    value.forEach((item, index) => issues.push(...assertPlainJson(item, `${path}/${index}`, active)));
  } else if (isPlainObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      if (forbiddenSegments.has(key)) issues.push({ path: `${path}/${key}`, message: "보안상 허용되지 않는 속성 이름입니다." });
      issues.push(...assertPlainJson(item, `${path}/${key}`, active));
    }
  } else {
    issues.push({ path, message: "UI schema 객체는 plain JSON 객체여야 합니다." });
  }
  active.delete(value as object);
  return issues;
}

function escapedPathSegment(value: string) {
  return value.replaceAll("~", "~0").replaceAll("/", "~1");
}

/** Inspect own descriptors without reading accessors from untrusted data. */
function inspectBoundedPlainJson(value: unknown, rootPath: string): SchemaValidationIssue[] {
  const issues: SchemaValidationIssue[] = [];
  const encoder = new TextEncoder();
  const stack: Array<{ value: unknown; path: string; depth: number; ancestors: object[] }> = [{ value, path: rootPath, depth: 0, ancestors: [] }];
  let nodes = 0;
  let bytes = 0;

  const addBytes = (text: string, path: string) => {
    if (bytes > limits.maxBytes) return;
    bytes += text.length > limits.maxBytes ? limits.maxBytes + 1 : encoder.encode(text).byteLength;
    if (bytes > limits.maxBytes) issues.push({ path, message: `UI schema는 ${limits.maxBytes} bytes를 넘을 수 없습니다.` });
  };

  while (stack.length && issues.length < 100) {
    const entry = stack.pop()!;
    nodes += 1;
    if (nodes > limits.maxNodes) {
      issues.push({ path: entry.path, message: `UI schema는 ${limits.maxNodes}개보다 많은 JSON node를 포함할 수 없습니다.` });
      break;
    }
    if (entry.depth > limits.maxDepth) {
      issues.push({ path: entry.path, message: `UI schema 깊이는 ${limits.maxDepth}단계를 넘을 수 없습니다.` });
      continue;
    }
    const item = entry.value;
    if (item === null || typeof item === "boolean") {
      addBytes(String(item), entry.path);
      continue;
    }
    if (typeof item === "string") {
      addBytes(item.length > limits.maxBytes ? item : JSON.stringify(item), entry.path);
      continue;
    }
    if (typeof item === "number") {
      if (!Number.isFinite(item)) issues.push({ path: entry.path, message: "유한한 JSON 숫자만 허용합니다." });
      else addBytes(String(item), entry.path);
      continue;
    }
    if (typeof item !== "object") {
      issues.push({ path: entry.path, message: "함수, symbol, bigint, undefined를 포함하지 않는 JSON 값이어야 합니다." });
      continue;
    }
    if (entry.ancestors.includes(item)) {
      issues.push({ path: entry.path, message: "순환하는 UI schema는 허용하지 않습니다." });
      continue;
    }
    const ancestors = [...entry.ancestors, item];
    const array = Array.isArray(item);
    const prototype = Object.getPrototypeOf(item);
    if ((!array && prototype !== Object.prototype && prototype !== null) || (array && prototype !== Array.prototype)) {
      issues.push({ path: entry.path, message: "UI schema는 안전한 plain JSON 객체와 배열만 포함해야 합니다." });
      continue;
    }
    const descriptors = Object.getOwnPropertyDescriptors(item);
    if (Object.getOwnPropertySymbols(item).length) issues.push({ path: entry.path, message: "symbol 속성은 JSON 계약에 허용되지 않습니다." });
    if (array) {
      const length = item.length;
      if (!Number.isSafeInteger(length) || length > limits.maxNodes) {
        issues.push({ path: entry.path, message: "배열 길이가 허용된 범위를 벗어났습니다." });
        continue;
      }
      addBytes("[]", entry.path);
      for (const key of Object.keys(descriptors)) {
        if (key !== "length" && (!/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= length)) {
          issues.push({ path: `${entry.path}/${escapedPathSegment(key)}`, message: "배열에는 index 이외의 속성을 둘 수 없습니다." });
        }
      }
      for (let index = length - 1; index >= 0; index -= 1) {
        const descriptor = descriptors[String(index)];
        const itemPath = `${entry.path}/${index}`;
        if (!descriptor) issues.push({ path: itemPath, message: "sparse 배열은 JSON 계약에 허용되지 않습니다." });
        else if (!("value" in descriptor) || !descriptor.enumerable) issues.push({ path: itemPath, message: "배열 항목은 enumerable data property여야 합니다." });
        else stack.push({ value: descriptor.value, path: itemPath, depth: entry.depth + 1, ancestors });
      }
      continue;
    }
    addBytes("{}", entry.path);
    for (const [key, descriptor] of Object.entries(descriptors)) {
      const itemPath = `${entry.path}/${escapedPathSegment(key)}`;
      if (forbiddenSegments.has(key)) issues.push({ path: itemPath, message: "보안상 허용하지 않는 속성 이름입니다." });
      if (!("value" in descriptor)) {
        issues.push({ path: itemPath, message: "accessor 속성은 JSON 계약에 허용되지 않습니다." });
        continue;
      }
      if (!descriptor.enumerable) {
        issues.push({ path: itemPath, message: "non-enumerable 속성은 JSON 계약에 허용되지 않습니다." });
        continue;
      }
      addBytes(JSON.stringify(key), itemPath);
      stack.push({ value: descriptor.value, path: itemPath, depth: entry.depth + 1, ancestors });
    }
  }
  return issues;
}

export function snapshotStrictJsonData<T>(value: T, label = "declarative data"): T {
  const issues = inspectBoundedPlainJson(value, "");
  if (issues.length) throw new Error(`${label} is not bounded plain JSON: ${issues[0].path}: ${issues[0].message}`);
  return JSON.parse(JSON.stringify(value)) as T;
}

function validateColumn(raw: unknown, path: string): SchemaValidationIssue[] {
  if (!isPlainObject(raw)) return [{ path, message: "표 열은 객체여야 합니다." }];
  const issues = unknownKeys(raw, allowedColumnKeys, path);
  issues.push(...stringIssue(raw.id, `${path}/id`, 80));
  issues.push(...stringIssue(raw.label, `${path}/label`, 120));
  issues.push(...pointerSegments(raw.path, `${path}/path`).issues);
  if (raw.format !== undefined && (typeof raw.format !== "string" || !allowedFormats.has(raw.format))) {
    issues.push({ path: `${path}/format`, message: "지원하지 않는 표시 형식입니다." });
  }
  return issues;
}

function validateField(raw: unknown, path: string): SchemaValidationIssue[] {
  if (!isPlainObject(raw)) return [{ path, message: "입력 필드는 객체여야 합니다." }];
  const issues = unknownKeys(raw, allowedFieldKeys, path);
  issues.push(...stringIssue(raw.id, `${path}/id`, 80));
  issues.push(...stringIssue(raw.label, `${path}/label`, 120));
  issues.push(...pointerSegments(raw.path, `${path}/path`).issues);
  if (typeof raw.control !== "string" || !allowedControls.has(raw.control)) {
    issues.push({ path: `${path}/control`, message: "지원하지 않는 입력 control입니다." });
  }
  if (raw.required !== undefined && typeof raw.required !== "boolean") {
    issues.push({ path: `${path}/required`, message: "required는 boolean이어야 합니다." });
  }
  if (raw.placeholder !== undefined) issues.push(...stringIssue(raw.placeholder, `${path}/placeholder`, 240, false));
  for (const key of ["min", "max", "step"] as const) {
    if (raw[key] !== undefined && (typeof raw[key] !== "number" || !Number.isFinite(raw[key]))) {
      issues.push({ path: `${path}/${key}`, message: `${key}은 유한한 숫자여야 합니다.` });
    }
  }
  if (raw.min !== undefined && raw.max !== undefined && Number(raw.min) > Number(raw.max)) {
    issues.push({ path, message: "min은 max보다 클 수 없습니다." });
  }
  if (raw.step !== undefined && Number(raw.step) <= 0) issues.push({ path: `${path}/step`, message: "step은 0보다 커야 합니다." });
  if (raw.options !== undefined) {
    if (!Array.isArray(raw.options) || raw.options.length > limits.maxOptions) {
      issues.push({ path: `${path}/options`, message: `선택지는 최대 ${limits.maxOptions}개 배열이어야 합니다.` });
    } else {
      raw.options.forEach((option, index) => {
        const optionPath = `${path}/options/${index}`;
        if (!isPlainObject(option)) {
          issues.push({ path: optionPath, message: "선택지는 객체여야 합니다." });
          return;
        }
        issues.push(...unknownKeys(option, allowedOptionKeys, optionPath));
        issues.push(...stringIssue(option.label, `${optionPath}/label`, 120));
        if (!(option.value === null || ["string", "number", "boolean"].includes(typeof option.value))) {
          issues.push({ path: `${optionPath}/value`, message: "선택 값은 JSON primitive여야 합니다." });
        } else if (typeof option.value === "number" && !Number.isFinite(option.value)) {
          issues.push({ path: `${optionPath}/value`, message: "선택 값은 유한한 숫자여야 합니다." });
        }
      });
    }
  }
  if (raw.control === "select" && (!Array.isArray(raw.options) || !raw.options.length)) {
    issues.push({ path: `${path}/options`, message: "select control에는 한 개 이상의 선택지가 필요합니다." });
  }
  return issues;
}

function validateView(raw: unknown, path: string): SchemaValidationIssue[] {
  if (!isPlainObject(raw)) return [{ path, message: "레코드 view는 객체여야 합니다." }];
  const issues = unknownKeys(raw, allowedViewKeys, path);
  issues.push(...stringIssue(raw.id, `${path}/id`, 80));
  issues.push(...stringIssue(raw.title, `${path}/title`, 120));
  if (raw.description !== undefined) issues.push(...stringIssue(raw.description, `${path}/description`, 500, false));
  if (raw.editLabel !== undefined) issues.push(...stringIssue(raw.editLabel, `${path}/editLabel`, 120, false));
  if (raw.selector !== undefined) {
    if (!isPlainObject(raw.selector)) issues.push({ path: `${path}/selector`, message: "selector는 객체여야 합니다." });
    else {
      issues.push(...unknownKeys(raw.selector, allowedSelectorKeys, `${path}/selector`));
      if (raw.selector.namespace !== undefined) issues.push(...stringIssue(raw.selector.namespace, `${path}/selector/namespace`, 120));
      if (raw.selector.recordType !== undefined) issues.push(...stringIssue(raw.selector.recordType, `${path}/selector/recordType`, 120));
    }
  }
  if (!Array.isArray(raw.columns) || !raw.columns.length || raw.columns.length > limits.maxColumns) {
    issues.push({ path: `${path}/columns`, message: `표 열은 1~${limits.maxColumns}개여야 합니다.` });
  } else raw.columns.forEach((column, index) => issues.push(...validateColumn(column, `${path}/columns/${index}`)));
  if (raw.editFields !== undefined) {
    if (!Array.isArray(raw.editFields) || raw.editFields.length > limits.maxFields) {
      issues.push({ path: `${path}/editFields`, message: `편집 필드는 최대 ${limits.maxFields}개 배열이어야 합니다.` });
    } else raw.editFields.forEach((field, index) => {
      const fieldPath = `${path}/editFields/${index}`;
      issues.push(...validateField(field, fieldPath));
      if (isPlainObject(field)) {
        const parsed = pointerSegments(field.path, `${fieldPath}/path`);
        if (!parsed.issues.length && (parsed.segments.length < 2 || parsed.segments[0] !== "value")) {
          issues.push({ path: `${fieldPath}/path`, message: "record edit path는 /value/... 아래여야 합니다." });
        }
      }
    });
  }
  const ids = [...(Array.isArray(raw.columns) ? raw.columns : []), ...(Array.isArray(raw.editFields) ? raw.editFields : [])]
    .map((item) => isPlainObject(item) && typeof item.id === "string" ? item.id : "")
    .filter(Boolean);
  if (new Set(ids).size !== ids.length) issues.push({ path, message: "한 view 안의 열·필드 ID는 중복될 수 없습니다." });
  return issues;
}

function localSchemaRef(root: Record<string, unknown>, ref: unknown) {
  if (ref === "#") return root;
  if (typeof ref !== "string" || !ref.startsWith("#/")) return undefined;
  let current: unknown = root;
  for (const raw of ref.slice(2).split("/")) {
    if (/~(?:[^01]|$)/.test(raw)) return undefined;
    const segment = raw.replaceAll("~1", "/").replaceAll("~0", "~");
    if (!segment || forbiddenSegments.has(segment)) return undefined;
    if (!isPlainObject(current) || !Object.hasOwn(current, segment)) return undefined;
    current = current[segment];
  }
  return isPlainObject(current) ? current : undefined;
}

function schemaResolvesPointer(root: Record<string, unknown>, segments: string[]) {
  let candidates: Record<string, unknown>[] = [root];
  for (const segment of segments) {
    const next: Record<string, unknown>[] = [];
    const pending = [...candidates];
    const visited = new Set<Record<string, unknown>>();
    while (pending.length && visited.size < 128) {
      const candidate = pending.pop()!;
      if (visited.has(candidate)) continue;
      visited.add(candidate);
      const referenced = localSchemaRef(root, candidate.$ref);
      if (referenced) pending.push(referenced);
      for (const branchKey of ["allOf", "anyOf", "oneOf"] as const) {
        const branches = candidate[branchKey];
        if (Array.isArray(branches)) branches.forEach((branch) => { if (isPlainObject(branch)) pending.push(branch); });
      }
      if (isPlainObject(candidate.properties) && isPlainObject(candidate.properties[segment])) {
        next.push(candidate.properties[segment] as Record<string, unknown>);
      }
    }
    if (!next.length) return false;
    candidates = next;
  }
  return true;
}

function validateAction(raw: unknown, path: string): SchemaValidationIssue[] {
  if (!isPlainObject(raw)) return [{ path, message: "action은 객체여야 합니다." }];
  const issues = unknownKeys(raw, allowedActionKeys, path);
  issues.push(...stringIssue(raw.id, `${path}/id`, 80));
  issues.push(...stringIssue(raw.title, `${path}/title`, 120));
  issues.push(...stringIssue(raw.submitLabel, `${path}/submitLabel`, 120));
  if (raw.description !== undefined) issues.push(...stringIssue(raw.description, `${path}/description`, 500, false));
  if (raw.mappingId !== undefined && (typeof raw.mappingId !== "string" || !identifierPattern.test(raw.mappingId))) {
    issues.push({ path: `${path}/mappingId`, message: "mapping ID 형식이 올바르지 않습니다." });
  }
  if (!isPlainObject(raw.inputSchema)) issues.push({ path: `${path}/inputSchema`, message: "action inputSchema가 필요합니다." });
  else issues.push(...validateSchemaDefinition(raw.inputSchema).map((issue) => ({ path: `${path}/inputSchema${issue.path}`, message: issue.message })));
  if (!Array.isArray(raw.fields) || !raw.fields.length || raw.fields.length > limits.maxFields) {
    issues.push({ path: `${path}/fields`, message: `action 필드는 1~${limits.maxFields}개여야 합니다.` });
  } else raw.fields.forEach((field, index) => {
    const fieldPath = `${path}/fields/${index}`;
    issues.push(...validateField(field, fieldPath));
    if (isPlainObject(field) && isPlainObject(raw.inputSchema)) {
      const parsed = pointerSegments(field.path, `${fieldPath}/path`);
      if (!parsed.issues.length && !schemaResolvesPointer(raw.inputSchema, parsed.segments)) {
        issues.push({ path: `${fieldPath}/path`, message: "action field path가 inputSchema 속성으로 해석되지 않습니다." });
      }
    }
  });
  return issues;
}

export function validateMemoryUiSchema(raw: unknown): SchemaValidationIssue[] {
  const descriptorIssues = inspectBoundedPlainJson(raw, "");
  if (descriptorIssues.length) return descriptorIssues;
  const plainIssues = assertPlainJson(raw, "");
  if (plainIssues.length || !isPlainObject(raw)) return plainIssues.length ? plainIssues : [{ path: "", message: "UI schema는 객체여야 합니다." }];
  let byteLength = Number.POSITIVE_INFINITY;
  try { byteLength = new TextEncoder().encode(JSON.stringify(raw)).byteLength; } catch { /* reported below */ }
  const issues = unknownKeys(raw, allowedRootKeys, "");
  if (byteLength > limits.maxBytes) issues.push({ path: "", message: `UI schema는 ${limits.maxBytes} bytes를 넘을 수 없습니다.` });
  if (raw.contractVersion !== "1.0") issues.push({ path: "/contractVersion", message: "지원하는 UI schema contractVersion은 1.0입니다." });
  issues.push(...stringIssue(raw.title, "/title", 120));
  if (raw.description !== undefined) issues.push(...stringIssue(raw.description, "/description", 500, false));
  if (!Array.isArray(raw.recordViews) || raw.recordViews.length > limits.maxViews) {
    issues.push({ path: "/recordViews", message: `recordViews는 최대 ${limits.maxViews}개 배열이어야 합니다.` });
  } else raw.recordViews.forEach((view, index) => issues.push(...validateView(view, `/recordViews/${index}`)));
  if (!Array.isArray(raw.actions) || raw.actions.length > limits.maxActions) {
    issues.push({ path: "/actions", message: `actions는 최대 ${limits.maxActions}개 배열이어야 합니다.` });
  } else raw.actions.forEach((action, index) => issues.push(...validateAction(action, `/actions/${index}`)));
  const ids = [...(Array.isArray(raw.recordViews) ? raw.recordViews : []), ...(Array.isArray(raw.actions) ? raw.actions : [])]
    .map((item) => isPlainObject(item) && typeof item.id === "string" ? item.id : "")
    .filter(Boolean);
  if (ids.some((id) => !identifierPattern.test(id))) issues.push({ path: "", message: "view/action ID 형식이 올바르지 않습니다." });
  if (new Set(ids).size !== ids.length) issues.push({ path: "", message: "view/action ID는 중복될 수 없습니다." });
  return issues;
}

export function defaultMemoryUiSchema(): MemoryUiSchema {
  return {
    contractVersion: "1.0",
    title: "현재 메모리",
    description: "저장된 값을 사람이 읽는 형태로 표시합니다.",
    recordViews: [{
      id: "default-records",
      title: "메모리 레코드",
      columns: [
        { id: "label", label: "이름", path: "/label", format: "text" },
        { id: "state", label: "관리 상태", path: "/managementState", format: "text" },
      ],
    }],
    actions: [],
  };
}

export function recordMatchesMemoryUiView(record: MemoryRecord, view: MemoryUiRecordView) {
  return (!view.selector?.namespace || view.selector.namespace === record.namespace)
    && (!view.selector?.recordType || view.selector.recordType === record.recordType);
}

export function readMemoryUiPointer(root: unknown, path: string): JsonValue | undefined {
  const parsed = pointerSegments(path, path);
  if (parsed.issues.length) return undefined;
  let current = root;
  for (const segment of parsed.segments) {
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) return undefined;
      current = current[index];
    } else if (isPlainObject(current) && Object.hasOwn(current, segment)) current = current[segment];
    else return undefined;
  }
  return current as JsonValue;
}

function pointerExists(root: unknown, path: string) {
  return readMemoryUiPointer(root, path) !== undefined;
}

function setPointer(root: Record<string, JsonValue>, path: string, value: JsonValue) {
  const parsed = pointerSegments(path, path);
  if (parsed.issues.length) throw new Error(parsed.issues[0].message);
  let current: Record<string, JsonValue> = root;
  parsed.segments.forEach((segment, index) => {
    const last = index === parsed.segments.length - 1;
    if (last) current[segment] = value;
    else {
      const next = current[segment];
      if (!isPlainObject(next)) current[segment] = {};
      current = current[segment] as Record<string, JsonValue>;
    }
  });
}

export function formatMemoryUiValue(value: JsonValue | undefined, format: MemoryUiColumn["format"] = "text") {
  if (value === undefined || value === null) return "—";
  if (format === "json" || typeof value === "object") return JSON.stringify(value);
  if (format === "number" && typeof value === "number") return new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 8 }).format(value);
  if ((format === "date" || format === "datetime") && typeof value === "string") {
    const timestamp = Date.parse(value);
    if (Number.isFinite(timestamp)) return new Date(timestamp).toLocaleString("ko-KR");
  }
  return String(value);
}

export function fallbackMemoryUiFields(record: MemoryRecord): MemoryUiField[] {
  if (!isPlainObject(record.value)) {
    return [{ id: "value", label: "값", path: "/value", control: typeof record.value === "number" ? "number" : "textarea", required: true }];
  }
  return Object.entries(record.value).slice(0, limits.maxFields).flatMap(([key, value], index) => {
    if (!["string", "number", "boolean"].includes(typeof value)) return [];
    const escaped = key.replaceAll("~", "~0").replaceAll("/", "~1");
    return [{
      id: `value-${index + 1}`,
      label: key,
      path: `/value/${escaped}`,
      control: typeof value === "number" ? "number" as const : "text" as const,
      required: true,
    }];
  });
}

export function coerceMemoryUiInput(field: MemoryUiField, raw: string): JsonValue | undefined {
  if (!raw && !field.required) return undefined;
  if (!raw && field.required) throw new Error(`${field.label} 값이 필요합니다.`);
  if (field.control === "number") {
    const value = Number(raw);
    if (!Number.isFinite(value)) throw new Error(`${field.label} 값은 유한한 숫자여야 합니다.`);
    if (field.min !== undefined && value < field.min) throw new Error(`${field.label} 값은 ${field.min} 이상이어야 합니다.`);
    if (field.max !== undefined && value > field.max) throw new Error(`${field.label} 값은 ${field.max} 이하여야 합니다.`);
    return value;
  }
  if (field.control === "select") {
    const selected = field.options?.find((option) => String(option.value) === raw);
    if (!selected) throw new Error(`${field.label} 선택 값이 올바르지 않습니다.`);
    return structuredClone(selected.value) as JsonPrimitive;
  }
  return raw;
}

export function buildMemoryUiRecordPatch(
  record: MemoryRecord,
  fields: MemoryUiField[],
  rawValues: Record<string, string>,
): JsonPatchOperation[] {
  return fields.flatMap((field) => {
    const value = coerceMemoryUiInput(field, rawValues[field.id] ?? "");
    if (value === undefined) return [];
    return [{ op: pointerExists(record, field.path) ? "replace" as const : "add" as const, path: field.path, value }];
  });
}

export function buildMemoryUiActionInput(
  action: MemoryUiAction,
  rawValues: Record<string, string>,
) {
  const input: Record<string, JsonValue> = {};
  for (const field of action.fields) {
    const value = coerceMemoryUiInput(field, rawValues[field.id] ?? "");
    if (value !== undefined) setPointer(input, field.path, value);
  }
  const issues = validateJsonSchema(input, action.inputSchema);
  if (issues.length) throw new Error(issues.map((issue) => `${issue.path || "/"}: ${issue.message}`).join("\n"));
  return input;
}

function fieldsForRecord(record: MemoryRecord, schema?: MemoryUiSchema) {
  const view = schema?.recordViews.find((candidate) => recordMatchesMemoryUiView(record, candidate));
  const fields = [...(view?.columns ?? []), ...(view?.editFields ?? [])];
  if (fields.length) return [...new Map(fields.map((field) => [field.path, { label: field.label, path: field.path }])).values()];
  return fallbackMemoryUiFields(record).map((field) => ({ label: field.label, path: field.path }));
}

function sameJson(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function createHumanMemoryChanges(
  before: MemoryRecord[],
  after: MemoryRecord[],
  schema?: MemoryUiSchema,
) {
  const beforeById = new Map(before.map((record) => [record.id, record]));
  const afterById = new Map(after.map((record) => [record.id, record]));
  const ids = [...new Set([...beforeById.keys(), ...afterById.keys()])];
  return ids.flatMap((id) => {
    const previous = beforeById.get(id);
    const next = afterById.get(id);
    const record = next ?? previous;
    if (!record) return [];
    const fields = fieldsForRecord(record, schema);
    if (!previous || !next) {
      return [{
        recordId: id,
        recordLabel: record.label,
        fieldLabel: "레코드",
        path: "/",
        ...(previous ? { before: previous as unknown as JsonValue } : {}),
        ...(next ? { after: next as unknown as JsonValue } : {}),
      }];
    }
    return fields.flatMap((field) => {
      const previousValue = readMemoryUiPointer(previous, field.path);
      const nextValue = readMemoryUiPointer(next, field.path);
      if (sameJson(previousValue, nextValue)) return [];
      return [{
        recordId: id,
        recordLabel: next.label,
        fieldLabel: field.label,
        path: field.path,
        ...(previousValue !== undefined ? { before: previousValue } : {}),
        ...(nextValue !== undefined ? { after: nextValue } : {}),
      }];
    });
  });
}

export function applyMemoryPreviewContract(
  preview: import("@/types/domain").MemoryMutationPreview,
  before: MemoryRecord[],
  after: MemoryRecord[],
  expectedMemoryVersion: number,
  schema?: MemoryUiSchema,
) {
  preview.humanChanges = createHumanMemoryChanges(before, after, schema);
  preview.targetMemoryVersion = expectedMemoryVersion + 1;
  preview.applicationBoundary = `이미 생성되어 입력이 고정된 RunIntent는 Memory v${expectedMemoryVersion}을 유지합니다. 승인 후 새로 생성되는 RunIntent부터 Memory v${expectedMemoryVersion + 1}을 사용합니다.`;
  return preview;
}

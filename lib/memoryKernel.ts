import type {
  DeclarativeValidationRule,
  JsonPatchOperation,
  JsonSchema,
  JsonValue,
  MemoryManagementState,
  MemoryMutationOperation,
  MemoryMutationPreview,
  MemoryRecord,
} from "@/types/domain";

export interface SchemaValidationIssue {
  path: string;
  message: string;
}

const managementStates = new Set<MemoryManagementState>([
  "tracking",
  "important",
  "in_progress",
  "blocked",
  "resolved",
  "ignored",
]);

export const SCHEDIO_JSON_SCHEMA_DIALECT = "https://json-schema.org/draft/2020-12/schema";

const schemaLimits = {
  maxDepth: 32,
  maxNodes: 512,
  maxPropertiesPerObject: 200,
  maxCombinatorItems: 50,
  maxPatternLength: 256,
  maxValidationSteps: 10_000,
} as const;

const supportedSchemaKeywords = new Set([
  "$id", "$schema", "$ref", "$defs", "definitions", "title", "description",
  "type", "enum", "const", "properties", "patternProperties", "required",
  "additionalProperties", "items", "minItems", "maxItems", "uniqueItems",
  "minLength", "maxLength", "pattern", "minimum", "maximum",
  "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "allOf", "anyOf",
  "oneOf", "not", "if", "then", "else",
]);

const forbiddenObjectKeys = new Set(["__proto__", "prototype", "constructor"]);
const patchableRecordFields = new Set([
  "namespace", "recordType", "key", "label", "value", "managementState",
  "managementNote", "priority", "tags", "effectiveAt",
]);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepClone<T>(value: T): T {
  return structuredClone(value);
}

function sameJson(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}

type JsonSchemaType = "null" | "boolean" | "object" | "array" | "number" | "integer" | "string";

function typeMatches(value: unknown, type: JsonSchemaType) {
  if (type === "null") return value === null;
  if (type === "array") return Array.isArray(value);
  if (type === "object") return isObject(value);
  if (type === "integer") return typeof value === "number" && Number.isInteger(value);
  return typeof value === type;
}

function decodePointerToken(value: string) {
  if (/~(?:[^01]|$)/.test(value)) throw new Error("JSON Pointer escape가 올바르지 않습니다.");
  const decoded = value.replaceAll("~1", "/").replaceAll("~0", "~");
  if (forbiddenObjectKeys.has(decoded)) {
    throw new Error(`허용되지 않는 JSON Pointer 구간입니다: ${decoded}`);
  }
  return decoded;
}

function resolveLocalRef(root: JsonSchema, ref: string): JsonSchema | undefined {
  if (ref === "#") return root;
  if (!ref.startsWith("#/")) return undefined;
  let current: unknown = root;
  for (const token of ref.slice(2).split("/").map(decodePointerToken)) {
    if (!isObject(current) || !Object.hasOwn(current, token)) return undefined;
    current = current[token];
  }
  return isObject(current) ? current as JsonSchema : undefined;
}

interface ValidationContext {
  steps: number;
  activeRefs: Set<string>;
}

function validateNode(
  value: unknown,
  schema: JsonSchema,
  path: string,
  root: JsonSchema,
  context: ValidationContext,
): SchemaValidationIssue[] {
  context.steps += 1;
  if (context.steps > schemaLimits.maxValidationSteps) {
    return [{ path, message: "JSON Schema 검증 단계 상한을 초과했습니다." }];
  }
  if (schema.$ref) {
    let resolved: JsonSchema | undefined;
    try {
      resolved = resolveLocalRef(root, schema.$ref);
    } catch (error) {
      return [{ path, message: error instanceof Error ? error.message : "잘못된 $ref입니다." }];
    }
    if (!resolved) return [{ path, message: `지원하지 않거나 찾을 수 없는 $ref입니다: ${schema.$ref}` }];
    if (context.activeRefs.has(schema.$ref)) {
      return [{ path, message: `순환 $ref는 지원하지 않습니다: ${schema.$ref}` }];
    }
    context.activeRefs.add(schema.$ref);
    const resolvedIssues = validateNode(value, resolved, path, root, context);
    context.activeRefs.delete(schema.$ref);
    return resolvedIssues;
  }

  const issues: SchemaValidationIssue[] = [];
  const allowedTypes = Array.isArray(schema.type)
    ? schema.type
    : schema.type
      ? [schema.type]
      : [];
  if (allowedTypes.length && !allowedTypes.some((type) => typeMatches(value, type))) {
    return [{ path, message: `${allowedTypes.join(" 또는 ")} 형식이어야 합니다.` }];
  }
  if (schema.const !== undefined && !sameJson(value, schema.const)) {
    issues.push({ path, message: "고정 값과 일치하지 않습니다." });
  }
  if (schema.enum && !schema.enum.some((item) => sameJson(value, item))) {
    issues.push({ path, message: "허용된 값 중 하나여야 합니다." });
  }

  if (schema.allOf) {
    for (const item of schema.allOf) issues.push(...validateNode(value, item, path, root, context));
  }
  if (schema.anyOf) {
    if (!schema.anyOf.some((item) => validateNode(value, item, path, root, context).length === 0)) {
      issues.push({ path, message: "anyOf 조건 중 하나를 충족해야 합니다." });
    }
  }
  if (schema.oneOf) {
    const matches = schema.oneOf.filter(
      (item) => validateNode(value, item, path, root, context).length === 0,
    ).length;
    if (matches !== 1) issues.push({ path, message: "oneOf 조건 하나만 충족해야 합니다." });
  }
  if (schema.not && validateNode(value, schema.not, path, root, context).length === 0) {
    issues.push({ path, message: "금지된 스키마 조건과 일치합니다." });
  }
  if (schema.if) {
    const branch = validateNode(value, schema.if, path, root, context).length === 0
      ? schema.then
      : schema.else;
    if (branch) issues.push(...validateNode(value, branch, path, root, context));
  }

  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      issues.push({ path, message: `최소 ${schema.minLength}자여야 합니다.` });
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      issues.push({ path, message: `최대 ${schema.maxLength}자여야 합니다.` });
    }
    if (schema.pattern) {
      try {
        if (!new RegExp(schema.pattern).test(value)) {
          issues.push({ path, message: "문자열 패턴과 일치하지 않습니다." });
        }
      } catch {
        issues.push({ path, message: "스키마의 문자열 패턴이 올바르지 않습니다." });
      }
    }
  }

  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) {
      issues.push({ path, message: `${schema.minimum} 이상이어야 합니다.` });
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      issues.push({ path, message: `${schema.maximum} 이하여야 합니다.` });
    }
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) {
      issues.push({ path, message: `${schema.exclusiveMinimum}보다 커야 합니다.` });
    }
    if (schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum) {
      issues.push({ path, message: `${schema.exclusiveMaximum}보다 작아야 합니다.` });
    }
    if (schema.multipleOf !== undefined && value / schema.multipleOf % 1 !== 0) {
      issues.push({ path, message: `${schema.multipleOf}의 배수여야 합니다.` });
    }
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      issues.push({ path, message: `항목이 최소 ${schema.minItems}개 필요합니다.` });
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      issues.push({ path, message: `항목은 최대 ${schema.maxItems}개입니다.` });
    }
    if (schema.uniqueItems && new Set(value.map((item) => JSON.stringify(item))).size !== value.length) {
      issues.push({ path, message: "중복 배열 항목을 허용하지 않습니다." });
    }
    if (schema.items) {
      value.forEach((item, index) => {
        issues.push(...validateNode(item, schema.items as JsonSchema, `${path}/${index}`, root, context));
      });
    }
  }

  if (isObject(value)) {
    for (const required of schema.required ?? []) {
      if (!Object.hasOwn(value, required)) {
        issues.push({ path: `${path}/${required}`, message: "필수 값입니다." });
      }
    }
    const properties = schema.properties ?? {};
    const patterns = Object.entries(schema.patternProperties ?? {}).map(([pattern, item]) => {
      try {
        return [new RegExp(pattern), item] as const;
      } catch {
        issues.push({ path, message: `스키마의 속성 패턴이 올바르지 않습니다: ${pattern}` });
        return undefined;
      }
    }).filter((item): item is readonly [RegExp, JsonSchema] => Boolean(item));
    for (const [key, item] of Object.entries(value)) {
      const propertySchema = properties[key];
      if (propertySchema) {
        issues.push(...validateNode(item, propertySchema, `${path}/${key}`, root, context));
        continue;
      }
      const matchingPatterns = patterns.filter(([pattern]) => pattern.test(key));
      if (matchingPatterns.length) {
        for (const [, patternSchema] of matchingPatterns) {
          issues.push(...validateNode(item, patternSchema, `${path}/${key}`, root, context));
        }
        continue;
      }
      if (schema.additionalProperties === false) {
        issues.push({ path: `${path}/${key}`, message: "정의되지 않은 속성입니다." });
      } else if (isObject(schema.additionalProperties)) {
        issues.push(...validateNode(
          item,
          schema.additionalProperties as JsonSchema,
          `${path}/${key}`,
          root,
          context,
        ));
      }
    }
  }
  return issues;
}

export function validateJsonSchema(value: unknown, schema?: JsonSchema) {
  if (!schema) return [];
  const definitionIssues = validateSchemaDefinition(schema);
  if (definitionIssues.length) return definitionIssues;
  return validateNode(value, schema, "", schema, { steps: 0, activeRefs: new Set() });
}

export function validateSchemaDefinition(schema: JsonSchema) {
  const issues: SchemaValidationIssue[] = [];
  if (!isObject(schema)) return [{ path: "", message: "JSON Schema는 객체여야 합니다." }];
  const rootSchema = schema as JsonSchema;
  if (rootSchema.$schema && rootSchema.$schema !== SCHEDIO_JSON_SCHEMA_DIALECT) {
    issues.push({ path: "/$schema", message: `지원하는 JSON Schema dialect는 ${SCHEDIO_JSON_SCHEMA_DIALECT}입니다.` });
  }
  let nodeCount = 0;
  const visited = new WeakSet<object>();
  const active = new WeakSet<object>();
  const visit = (node: JsonSchema, path: string, depth: number) => {
    if (typeof node !== "object" || node === null || Array.isArray(node)) {
      issues.push({ path, message: "스키마 노드는 객체여야 합니다." });
      return;
    }
    if (depth > schemaLimits.maxDepth) {
      issues.push({ path, message: `스키마 깊이는 ${schemaLimits.maxDepth}단계를 넘을 수 없습니다.` });
      return;
    }
    nodeCount += 1;
    if (nodeCount > schemaLimits.maxNodes) {
      if (!issues.some((issue) => issue.message.includes("노드 수"))) {
        issues.push({ path, message: `스키마 노드 수는 ${schemaLimits.maxNodes}개를 넘을 수 없습니다.` });
      }
      return;
    }
    if (active.has(node)) {
      issues.push({ path, message: "순환하는 스키마 객체 또는 $ref는 지원하지 않습니다." });
      return;
    }
    if (visited.has(node)) return;
    visited.add(node);
    active.add(node);
    for (const key of Object.keys(node)) {
      if (!supportedSchemaKeywords.has(key)) {
        issues.push({ path: `${path}/${key}`, message: `지원하지 않는 JSON Schema 키워드입니다: ${key}` });
      }
    }
    if (node.type) {
      const values = Array.isArray(node.type) ? node.type : [node.type];
      const allowed = new Set(["null", "boolean", "object", "array", "number", "integer", "string"]);
      if (values.some((value) => !allowed.has(value))) {
        issues.push({ path, message: "지원하지 않는 JSON Schema type입니다." });
      }
    }
    if (node.pattern) {
      const patternIssue = validateSafePattern(node.pattern);
      if (patternIssue) issues.push({ path: `${path}/pattern`, message: patternIssue });
    }
    for (const [collectionName, collection] of [
      ["properties", node.properties],
      ["patternProperties", node.patternProperties],
      ["$defs", node.$defs],
      ["definitions", node.definitions],
    ] as const) {
      const entries = Object.entries(collection ?? {});
      if (entries.length > schemaLimits.maxPropertiesPerObject) {
        issues.push({ path: `${path}/${collectionName}`, message: `항목은 최대 ${schemaLimits.maxPropertiesPerObject}개까지 허용됩니다.` });
      }
      for (const [key, child] of entries.slice(0, schemaLimits.maxPropertiesPerObject)) {
        if (forbiddenObjectKeys.has(key)) {
          issues.push({ path: `${path}/${collectionName}/${key}`, message: "보안상 허용되지 않는 속성 이름입니다." });
          continue;
        }
        if (collectionName === "patternProperties") {
          const patternIssue = validateSafePattern(key);
          if (patternIssue) issues.push({ path: `${path}/patternProperties/${key}`, message: patternIssue });
        }
        visit(child, `${path}/${collectionName}/${key}`, depth + 1);
      }
    }
    if (node.$ref) {
      let resolved: JsonSchema | undefined;
      try { resolved = resolveLocalRef(rootSchema, node.$ref); } catch (error) {
        issues.push({ path: `${path}/$ref`, message: error instanceof Error ? error.message : "잘못된 $ref입니다." });
      }
      if (!resolved) issues.push({ path: `${path}/$ref`, message: `로컬 $ref를 찾을 수 없습니다: ${node.$ref}` });
      else visit(resolved, `${path}/$ref`, depth + 1);
    }
    if (isObject(node.additionalProperties)) visit(node.additionalProperties as JsonSchema, `${path}/additionalProperties`, depth + 1);
    if (node.items) visit(node.items, `${path}/items`, depth + 1);
    for (const [key, items] of [["allOf", node.allOf], ["anyOf", node.anyOf], ["oneOf", node.oneOf]] as const) {
      if ((items?.length ?? 0) > schemaLimits.maxCombinatorItems) {
        issues.push({ path: `${path}/${key}`, message: `${key} 항목은 최대 ${schemaLimits.maxCombinatorItems}개까지 허용됩니다.` });
      }
      items?.slice(0, schemaLimits.maxCombinatorItems).forEach((child, index) => visit(child, `${path}/${key}/${index}`, depth + 1));
    }
    if (node.not) visit(node.not, `${path}/not`, depth + 1);
    if (node.if) visit(node.if, `${path}/if`, depth + 1);
    if (node.then) visit(node.then, `${path}/then`, depth + 1);
    if (node.else) visit(node.else, `${path}/else`, depth + 1);
    active.delete(node);
  };
  visit(rootSchema, "", 0);
  return issues;
}

function asciiRangeCategory(value: string) {
  if (/^[0-9]$/.test(value)) return "digit";
  if (/^[A-Z]$/.test(value)) return "upper";
  if (/^[a-z]$/.test(value)) return "lower";
  return undefined;
}

function validatePortableCharacterClass(content: string) {
  const body = content.startsWith("^") ? content.slice(1) : content;
  if (!body || body.includes("[") || body.includes("]")) {
    return "문자 클래스가 올바르지 않습니다.";
  }
  for (let index = 0; index < body.length; index += 1) {
    if (body[index] !== "-" || index === 0 || index === body.length - 1) continue;
    const start = body[index - 1]!;
    const end = body[index + 1]!;
    const category = asciiRangeCategory(start);
    if (!category || category !== asciiRangeCategory(end) || start > end) {
      return "문자 클래스 범위는 오름차순 ASCII 영문자 또는 숫자여야 합니다.";
    }
  }
  return undefined;
}

/**
 * Portable persistence-boundary pattern subset shared with migration 0018.
 * It intentionally excludes escapes, groups, alternation and range quantifiers,
 * whose JavaScript semantics cannot be reproduced safely by SQLite. Literals,
 * dot, character classes, anchors, ?, *, + and exact {n} counts remain supported.
 */
function validateSafePattern(pattern: string) {
  if (pattern.includes("\u0000")) {
    return "U+0000 문자는 정규식에 사용할 수 없습니다.";
  }
  if ([...pattern].length > schemaLimits.maxPatternLength) {
    return `정규식은 ${schemaLimits.maxPatternLength}자를 넘을 수 없습니다.`;
  }
  if (pattern.includes("\\") || /[()|]/.test(pattern)) {
    return "이스케이프, 그룹 반복, lookaround, 역참조 및 alternation 정규식은 지원하지 않습니다.";
  }
  if ([".*.*", ".*.+", ".+.*", ".+.+"].some((value) => pattern.includes(value))) {
    return "반복된 dot-wildcard 정규식은 지원하지 않습니다.";
  }

  let canQuantify = false;
  for (let index = 0; index < pattern.length; index += 1) {
    const value = pattern[index]!;
    if (value === "^") {
      if (index !== 0) return "^ 앵커는 정규식 시작에만 사용할 수 있습니다.";
      canQuantify = false;
      continue;
    }
    if (value === "$") {
      if (index !== pattern.length - 1) return "$ 앵커는 정규식 끝에만 사용할 수 있습니다.";
      canQuantify = false;
      continue;
    }
    if (value === "[") {
      const end = pattern.indexOf("]", index + 1);
      if (end < 0) return "문자 클래스가 닫히지 않았습니다.";
      const issue = validatePortableCharacterClass(pattern.slice(index + 1, end));
      if (issue) return issue;
      index = end;
      canQuantify = true;
      continue;
    }
    if (value === "]" || value === "}") return "정규식 구분자가 올바르지 않습니다.";
    if (value === "*" || value === "+" || value === "?") {
      if (!canQuantify) return "반복 연산자의 위치가 올바르지 않습니다.";
      canQuantify = false;
      continue;
    }
    if (value === "{") {
      if (!canQuantify) return "반복 연산자의 위치가 올바르지 않습니다.";
      const end = pattern.indexOf("}", index + 1);
      if (end < 0) return "정확 반복 연산자가 닫히지 않았습니다.";
      const count = pattern.slice(index + 1, end);
      if (!/^(?:0|[1-9][0-9]{0,3})$/.test(count)) {
        return "정확 반복은 0부터 네 자리 정수인 {n} 형식이어야 합니다.";
      }
      index = end;
      canQuantify = false;
      continue;
    }
    canQuantify = true;
  }
  try {
    new RegExp(pattern, "u");
  } catch {
    return "정규식이 올바르지 않습니다.";
  }
  return undefined;
}

export function recordSchemaValue(record: MemoryRecord) {
  return {
    namespace: record.namespace,
    recordType: record.recordType,
    ...(record.key ? { key: record.key } : {}),
    label: record.label,
    value: record.value,
  } satisfies Record<string, JsonValue>;
}

export function validateMemoryRecord(record: MemoryRecord, schema?: JsonSchema) {
  const issues: SchemaValidationIssue[] = [];
  if (!record.namespace.trim() || record.namespace.length > 120) {
    issues.push({ path: "/namespace", message: "namespace는 1~120자여야 합니다." });
  }
  if (!record.recordType.trim() || record.recordType.length > 120) {
    issues.push({ path: "/recordType", message: "recordType은 1~120자여야 합니다." });
  }
  if (!record.label.trim() || record.label.length > 160) {
    issues.push({ path: "/label", message: "label은 1~160자여야 합니다." });
  }
  if (!managementStates.has(record.managementState)) {
    issues.push({ path: "/managementState", message: "관리 상태가 올바르지 않습니다." });
  }
  if (record.managementNote !== undefined && record.managementNote.length > 2_000) {
    issues.push({ path: "/managementNote", message: "관리 메모는 최대 2,000자입니다." });
  }
  if (!Number.isInteger(record.priority) || record.priority < 0 || record.priority > 100) {
    issues.push({ path: "/priority", message: "우선순위는 0~100 정수여야 합니다." });
  }
  if (record.tags.length > 20 || record.tags.some((tag) => !tag.trim() || tag.length > 80)) {
    issues.push({ path: "/tags", message: "태그는 최대 20개, 각 1~80자여야 합니다." });
  }
  try {
    const serialized = JSON.stringify(record.value);
    if (serialized === undefined || new TextEncoder().encode(serialized).byteLength > 32 * 1024) {
      issues.push({ path: "/value", message: "메모리 값은 유효한 32KB 이하 JSON이어야 합니다." });
    }
  } catch {
    issues.push({ path: "/value", message: "메모리 값은 순환 참조가 없는 JSON이어야 합니다." });
  }
  issues.push(...validateJsonSchema(recordSchemaValue(record), schema));
  return issues;
}

export interface DeclarativeRuleIssue extends SchemaValidationIssue {
  ruleId: string;
  severity: DeclarativeValidationRule["severity"];
}

function readJsonPointer(root: unknown, path: string) {
  if (!path.startsWith("/")) return { found: false, value: undefined };
  let current = root;
  for (const segment of path.slice(1).split("/").map(decodePointerToken)) {
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) {
        return { found: false, value: undefined };
      }
      current = current[index];
    } else if (isObject(current) && Object.hasOwn(current, segment)) {
      current = current[segment];
    } else {
      return { found: false, value: undefined };
    }
  }
  return { found: true, value: current };
}

export function validateDeclarativeRuleDefinitions(rules: readonly unknown[]) {
  const issues: SchemaValidationIssue[] = [];
  const ids = new Set<string>();
  if (rules.length > 50) {
    issues.push({ path: "/validationRules", message: "검증 규칙은 최대 50개입니다." });
  }
  rules.forEach((rawRule, index) => {
    const path = `/validationRules/${index}`;
    if (!isObject(rawRule)) {
      issues.push({ path, message: "검증 규칙은 객체여야 합니다." });
      return;
    }
    const rule = rawRule as Partial<DeclarativeValidationRule>;
    if (typeof rule.id !== "string" || !/^[A-Za-z0-9._-]{1,80}$/.test(rule.id)) {
      issues.push({ path: `${path}/id`, message: "규칙 ID는 영문, 숫자, 점, 밑줄, 하이픈 1~80자여야 합니다." });
    } else if (ids.has(rule.id)) {
      issues.push({ path: `${path}/id`, message: "규칙 ID는 중복될 수 없습니다." });
    }
    if (typeof rule.id === "string") ids.add(rule.id);
    if (typeof rule.description !== "string" || !rule.description.trim() || rule.description.length > 240) {
      issues.push({ path: `${path}/description`, message: "규칙 설명은 1~240자여야 합니다." });
    }
    if (rule.severity !== "error" && rule.severity !== "warning") {
      issues.push({ path: `${path}/severity`, message: "규칙 심각도가 올바르지 않습니다." });
    }
    if (typeof rule.jsonPointer !== "string" || !rule.jsonPointer.startsWith("/") || rule.jsonPointer.length > 300) {
      issues.push({ path: `${path}/jsonPointer`, message: "JSON Pointer는 /로 시작하는 300자 이하 경로여야 합니다." });
    }
    if (!rule.operator || !(["required", "equals", "not_equals", "contains"] as string[]).includes(rule.operator)) {
      issues.push({ path: `${path}/operator`, message: "지원하지 않는 검증 연산자입니다." });
    }
    if (rule.operator !== "required" && rule.value === undefined) {
      issues.push({ path: `${path}/value`, message: "이 검증 연산자에는 비교 값이 필요합니다." });
    }
  });
  return issues;
}

export function validateDeclarativeRules(
  record: MemoryRecord,
  rules: DeclarativeValidationRule[],
): DeclarativeRuleIssue[] {
  const envelope = recordSchemaValue(record);
  return rules.flatMap((rule) => {
    const resolved = readJsonPointer(envelope, rule.jsonPointer);
    let passes = false;
    if (rule.operator === "required") {
      passes = resolved.found;
    } else if (rule.operator === "equals") {
      passes = resolved.found && sameJson(resolved.value, rule.value);
    } else if (rule.operator === "not_equals") {
      passes = !resolved.found || !sameJson(resolved.value, rule.value);
    } else if (rule.operator === "contains" && resolved.found) {
      passes = typeof resolved.value === "string" && typeof rule.value === "string"
        ? resolved.value.includes(rule.value)
        : Array.isArray(resolved.value)
          ? resolved.value.some((item) => sameJson(item, rule.value))
          : isObject(resolved.value) && typeof rule.value === "string"
            ? Object.hasOwn(resolved.value, rule.value)
            : false;
    }
    return passes ? [] : [{
      ruleId: rule.id,
      severity: rule.severity,
      path: rule.jsonPointer,
      message: rule.description,
    }];
  });
}

function pointerSegments(path: string) {
  if (!path.startsWith("/")) throw new Error("JSON Patch 경로는 /로 시작해야 합니다.");
  if (path.length > 500) throw new Error("JSON Patch 경로가 너무 깁니다.");
  return path.slice(1).split("/").map(decodePointerToken);
}

function applyPatch(target: Record<string, unknown>, patch: JsonPatchOperation) {
  const segments = pointerSegments(patch.path);
  if (!segments.length) throw new Error("레코드 루트는 직접 변경할 수 없습니다.");
  if (!patchableRecordFields.has(segments[0])) {
    throw new Error(`${segments[0]} 필드는 JSON Patch로 변경할 수 없습니다.`);
  }
  if ((patch.op === "add" || patch.op === "replace") && patch.value === undefined) {
    throw new Error(`${patch.op} 연산에는 value가 필요합니다.`);
  }
  let parent: unknown = target;
  for (const segment of segments.slice(0, -1)) {
    if (Array.isArray(parent)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= parent.length) throw new Error("배열 경로가 올바르지 않습니다.");
      parent = parent[index];
    } else if (isObject(parent)) {
      if (!Object.hasOwn(parent, segment)) throw new Error("변경할 상위 경로가 없습니다.");
      parent = parent[segment];
    } else {
      throw new Error("변경할 경로가 객체나 배열이 아닙니다.");
    }
  }
  const key = segments.at(-1) as string;
  if (Array.isArray(parent)) {
    const index = key === "-" ? parent.length : Number(key);
    if (!Number.isInteger(index) || index < 0 || index > parent.length) throw new Error("배열 인덱스가 올바르지 않습니다.");
    if (patch.op !== "add" && (key === "-" || index >= parent.length)) throw new Error("변경할 배열 항목이 없습니다.");
    if (patch.op === "remove") parent.splice(index, 1);
    else if (patch.op === "add") parent.splice(index, 0, deepClone(patch.value));
    else parent[index] = deepClone(patch.value);
  } else if (isObject(parent)) {
    const exists = Object.hasOwn(parent, key);
    if (patch.op !== "add" && !exists) throw new Error("변경할 경로가 없습니다.");
    if (patch.op === "remove") delete parent[key];
    else parent[key] = deepClone(patch.value);
  } else {
    throw new Error("변경할 상위 경로가 객체나 배열이 아닙니다.");
  }
}

export interface ReduceMemoryInput {
  automationId: string;
  records: MemoryRecord[];
  operations: MemoryMutationOperation[];
  schemaVersion: number;
  schema?: JsonSchema;
  actorId: string;
  now: string;
  createId: () => string;
  source: MemoryRecord["provenance"]["source"];
  sourceRunId?: string;
}

export interface ReducedMemory {
  records: MemoryRecord[];
  changes: Array<{ operation: MemoryMutationOperation["operation"]; before?: MemoryRecord; after?: MemoryRecord }>;
}

export function reduceMemory(input: ReduceMemoryInput): ReducedMemory {
  const records = input.records.map(deepClone);
  const changes: ReducedMemory["changes"] = [];
  for (const operation of input.operations) {
    const index = operation.recordId
      ? records.findIndex((record) => record.id === operation.recordId)
      : -1;
    if (operation.operation === "create") {
      const record: MemoryRecord = {
        id: operation.recordId ?? input.createId(),
        automationId: input.automationId,
        namespace: operation.namespace?.trim() || "general",
        recordType: operation.recordType?.trim() || "note",
        key: operation.key?.trim() || undefined,
        label: operation.label?.trim() || operation.key?.trim() || "새 메모리",
        value: deepClone(operation.value ?? null),
        managementState: operation.managementState ?? "tracking",
        managementNote: operation.managementNote?.trim() || undefined,
        priority: operation.priority ?? 50,
        tags: [...new Set((operation.tags ?? []).map((tag) => tag.trim()).filter(Boolean))],
        schemaVersion: input.schemaVersion,
        provenance: {
          source: input.source,
          actorId: input.actorId,
          sourceRunId: input.sourceRunId,
        },
        updatedBy: input.source === "system" ? "system" : "user",
        updatedById: input.actorId,
        updatedAt: input.now,
      };
      const issues = validateMemoryRecord(record, input.schema);
      if (issues.length) throw new Error(issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"));
      if (record.key && records.some((item) => item.namespace === record.namespace && item.recordType === record.recordType && item.key === record.key)) {
        throw new Error("같은 namespace, recordType, key를 가진 메모리가 있습니다.");
      }
      records.push(record);
      changes.push({ operation: "create", after: deepClone(record) });
      continue;
    }
    if (index < 0) throw new Error("변경할 메모리 레코드를 찾을 수 없습니다.");
    const before = deepClone(records[index]);
    if (operation.operation === "remove") {
      records.splice(index, 1);
      changes.push({ operation: "remove", before });
      continue;
    }
    let after = deepClone(before);
    if (operation.operation === "replace" || operation.operation === "restore") {
      after = {
        ...after,
        namespace: operation.namespace?.trim() || after.namespace,
        recordType: operation.recordType?.trim() || after.recordType,
        key: operation.key === undefined ? after.key : operation.key.trim() || undefined,
        label: operation.label?.trim() || after.label,
        value: operation.value === undefined ? after.value : deepClone(operation.value),
        managementState: operation.managementState ?? after.managementState,
        managementNote: operation.managementNote === undefined
          ? after.managementNote
          : operation.managementNote.trim() || undefined,
        priority: operation.priority ?? after.priority,
        tags: operation.tags
          ? [...new Set(operation.tags.map((tag) => tag.trim()).filter(Boolean))]
          : after.tags,
      };
    } else {
      const mutable = after as unknown as Record<string, unknown>;
      for (const patch of operation.patch ?? []) applyPatch(mutable, patch);
    }
    after.schemaVersion = input.schemaVersion;
    after.updatedBy = input.source === "system" ? "system" : "user";
    after.updatedById = input.actorId;
    after.updatedAt = input.now;
    after.provenance = {
      source: input.source,
      actorId: input.actorId,
      sourceRunId: input.sourceRunId ?? before.provenance.sourceRunId,
    };
    const issues = validateMemoryRecord(after, input.schema);
    if (issues.length) throw new Error(issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"));
    if (after.key && records.some((item, itemIndex) => itemIndex !== index && item.namespace === after.namespace && item.recordType === after.recordType && item.key === after.key)) {
      throw new Error("같은 namespace, recordType, key를 가진 메모리가 있습니다.");
    }
    records[index] = after;
    changes.push({ operation: operation.operation, before, after: deepClone(after) });
  }
  records.sort((left, right) => right.priority - left.priority || left.label.localeCompare(right.label));
  return { records, changes };
}

function displayValue(value: JsonValue) {
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

export function projectMemoryRecords(
  records: MemoryRecord[],
  options: { maxCharacters?: number; maxRecords?: number } = {},
) {
  const maxCharacters = options.maxCharacters ?? 24_000;
  const maxRecords = options.maxRecords ?? 100;
  const visible = records
    .filter((record) => record.managementState !== "ignored")
    .sort((left, right) => right.priority - left.priority || left.label.localeCompare(right.label))
    .slice(0, maxRecords);
  if (!visible.length) return "- 저장된 활성 메모리가 없습니다.";
  const lines: string[] = [];
  let used = 0;
  for (const record of visible) {
    const note = record.managementNote ? `\n  관리 메모: ${record.managementNote}` : "";
    const line = `- [${record.namespace}/${record.recordType}] ${record.label} · 관리 상태: ${record.managementState} · 우선순위: ${record.priority}\n  값: ${displayValue(record.value)}${note}`;
    if (used + line.length > maxCharacters) {
      lines.push(`- [투영 제한] ${records.length - lines.length}개 레코드는 프롬프트 예산 때문에 제외되었습니다.`);
      break;
    }
    lines.push(line);
    used += line.length;
  }
  return lines.join("\n");
}

export function createMutationPreview(before: MemoryRecord[], after: MemoryRecord[]): MemoryMutationPreview {
  const beforeById = new Map(before.map((record) => [record.id, record]));
  const afterById = new Map(after.map((record) => [record.id, record]));
  const created = after.filter((record) => !beforeById.has(record.id));
  const removed = before.filter((record) => !afterById.has(record.id));
  const changed = after.filter((record) => {
    const previous = beforeById.get(record.id);
    return previous && !sameJson(previous, record);
  });
  const parts = [
    created.length ? `추가 ${created.length}건` : "",
    changed.length ? `변경 ${changed.length}건` : "",
    removed.length ? `제거 ${removed.length}건` : "",
  ].filter(Boolean);
  return {
    summary: parts.join(" · ") || "실질적인 변경 없음",
    promptImpact: projectMemoryRecords(after),
    before: before.map(deepClone),
    after: after.map(deepClone),
    warnings: [],
  };
}

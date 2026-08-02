import type { JsonSchema, JsonValue } from "@/types/domain";
import { validateSchemaDefinition } from "./memoryKernel.ts";

export interface ReportProjectionNode {
  kind: "object" | "array" | "value" | "truncated";
  label: string;
  path: string;
  value?: string;
  valueType?: "string" | "number" | "boolean" | "null";
  children?: ReportProjectionNode[];
}

export interface ReportProjection {
  nodes: ReportProjectionNode[];
  schemaDriven: boolean;
  schemaStatus: "schema_driven" | "generic" | "invalid_fallback";
  schemaWarning?: string;
  truncated: boolean;
}

export const REPORT_PROJECTION_LIMITS = {
  maxDepth: 8,
  maxNodes: 256,
  maxArrayItems: 50,
  maxObjectItems: 100,
  maxTextLength: 2_000,
} as const;

const REPORT_SCHEMA_SHAPE_LIMITS = {
  maxDepth: 32,
  maxNodes: 512,
  maxCollectionItems: 200,
  maxCombinatorItems: 50,
  maxRefLength: 2_000,
} as const;

const INVALID_SCHEMA_WARNING = "고정된 리포트 Schema를 안전하게 해석할 수 없어 제한된 범용 보기로 표시합니다.";
const forbiddenPointerTokens = new Set(["__proto__", "prototype", "constructor"]);

type RuntimeSchema = Record<string, unknown>;

function isJsonObject(value: unknown): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSchemaObject(value: unknown): value is RuntimeSchema {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function decodePointerToken(value: string) {
  if (/~(?:[^01]|$)/.test(value)) return undefined;
  const decoded = value.replaceAll("~1", "/").replaceAll("~0", "~");
  return forbiddenPointerTokens.has(decoded) ? undefined : decoded;
}

function resolveLocalSchemaRef(root: RuntimeSchema, ref: string) {
  if (ref === "#") return root;
  if (!ref.startsWith("#/") || ref.length > REPORT_SCHEMA_SHAPE_LIMITS.maxRefLength) return undefined;
  let current: unknown = root;
  for (const encodedToken of ref.slice(2).split("/")) {
    const token = decodePointerToken(encodedToken);
    if (token === undefined) return undefined;
    if (Array.isArray(current)) {
      if (!/^(?:0|[1-9][0-9]*)$/.test(token)) return undefined;
      const index = Number(token);
      if (!Number.isSafeInteger(index) || index >= current.length) return undefined;
      current = current[index];
      continue;
    }
    if (!isSchemaObject(current) || !Object.hasOwn(current, token)) return undefined;
    current = current[token];
  }
  return isSchemaObject(current) ? current : undefined;
}

function rendererSchemaShapeIsSafe(schema: unknown): schema is JsonSchema & RuntimeSchema {
  if (!isSchemaObject(schema)) return false;
  const root = schema;
  const visited = new WeakSet<object>();
  const active = new WeakSet<object>();
  let nodeCount = 0;

  const visit = (node: unknown, depth: number): boolean => {
    if (!isSchemaObject(node) || depth > REPORT_SCHEMA_SHAPE_LIMITS.maxDepth) return false;
    if (active.has(node)) return false;
    if (visited.has(node)) return true;
    nodeCount += 1;
    if (nodeCount > REPORT_SCHEMA_SHAPE_LIMITS.maxNodes) return false;
    visited.add(node);
    active.add(node);
    try {
      if (Object.hasOwn(node, "title") && typeof node.title !== "string") return false;

      if (Object.hasOwn(node, "$ref")) {
        if (
          typeof node.$ref !== "string"
          || !node.$ref.trim()
          || (node.$ref !== "#" && !node.$ref.startsWith("#/"))
        ) return false;
        const resolved = resolveLocalSchemaRef(root, node.$ref);
        if (!resolved || !visit(resolved, depth + 1)) return false;
      }

      for (const collectionName of ["properties", "patternProperties", "$defs", "definitions"] as const) {
        if (!Object.hasOwn(node, collectionName)) continue;
        const collection = node[collectionName];
        if (!isSchemaObject(collection)) return false;
        const children = Object.values(collection);
        if (children.length > REPORT_SCHEMA_SHAPE_LIMITS.maxCollectionItems) return false;
        for (const child of children) {
          if (!visit(child, depth + 1)) return false;
        }
      }

      if (Object.hasOwn(node, "items") && !visit(node.items, depth + 1)) return false;
      if (Object.hasOwn(node, "additionalProperties")) {
        const additional = node.additionalProperties;
        if (typeof additional !== "boolean" && !visit(additional, depth + 1)) return false;
      }

      for (const collectionName of ["allOf", "anyOf", "oneOf"] as const) {
        if (!Object.hasOwn(node, collectionName)) continue;
        const collection = node[collectionName];
        if (!Array.isArray(collection) || collection.length > REPORT_SCHEMA_SHAPE_LIMITS.maxCombinatorItems) {
          return false;
        }
        for (const child of collection) {
          if (!visit(child, depth + 1)) return false;
        }
      }

      for (const childName of ["not", "if", "then", "else"] as const) {
        if (Object.hasOwn(node, childName) && !visit(node[childName], depth + 1)) return false;
      }
      return true;
    } finally {
      active.delete(node);
    }
  };

  return visit(root, 0);
}

function schemaTitle(schema: RuntimeSchema | undefined) {
  const title = schema?.title;
  return typeof title === "string" && title.trim() ? title.trim() : undefined;
}

function schemaRef(schema: RuntimeSchema | undefined) {
  const ref = schema?.$ref;
  return typeof ref === "string" && ref ? ref : undefined;
}

function schemaCollection(schema: RuntimeSchema | undefined, key: string) {
  const value = schema?.[key];
  return isSchemaObject(value) ? value : undefined;
}

function resolveSchema(root: RuntimeSchema | undefined, schema: RuntimeSchema | undefined) {
  if (!root || !schema) return schema;
  const ref = schemaRef(schema);
  if (!ref) return schema;
  return resolveLocalSchemaRef(root, ref);
}

function boundedText(
  value: string,
  maxLength: number = REPORT_PROJECTION_LIMITS.maxTextLength,
) {
  if (value.length <= maxLength) return value;
  const payloadLimit = Math.max(0, maxLength - 1);
  let end = payloadLimit;
  const lastCodeUnit = value.charCodeAt(end - 1);
  const nextCodeUnit = value.charCodeAt(end);
  if (
    end > 0
    && lastCodeUnit >= 0xd800
    && lastCodeUnit <= 0xdbff
    && nextCodeUnit >= 0xdc00
    && nextCodeUnit <= 0xdfff
  ) {
    end -= 1;
  }
  return `${value.slice(0, end)}…`;
}

function labelFor(key: string, schema: RuntimeSchema | undefined) {
  const title = schemaTitle(schema);
  return title
    ? boundedText(title, 160)
    : boundedText(key, 160);
}

function scalar(value: JsonValue) {
  if (value === null) return { value: "null", valueType: "null" as const };
  if (typeof value === "string") {
    return {
      value: boundedText(value),
      valueType: "string" as const,
    };
  }
  return { value: String(value), valueType: typeof value as "number" | "boolean" };
}

export function projectReportData(
  data: JsonValue,
  schema?: JsonSchema | null,
): ReportProjection {
  let root: RuntimeSchema | undefined;
  let schemaWarning: string | undefined;
  if (schema !== undefined && schema !== null) {
    try {
      if (!rendererSchemaShapeIsSafe(schema)) {
        schemaWarning = INVALID_SCHEMA_WARNING;
      } else {
        const issues = validateSchemaDefinition(schema);
        if (issues.length) schemaWarning = INVALID_SCHEMA_WARNING;
        else root = schema;
      }
    } catch {
      schemaWarning = INVALID_SCHEMA_WARNING;
    }
  }
  let nodeCount = 0;
  let truncated = false;

  const reserveNode = () => {
    if (nodeCount >= REPORT_PROJECTION_LIMITS.maxNodes) {
      truncated = true;
      return false;
    }
    nodeCount += 1;
    return true;
  };

  const truncationNode = (
    label: string,
    path: string,
  ): ReportProjectionNode | undefined => {
    truncated = true;
    if (!reserveNode()) return undefined;
    return {
      kind: "truncated",
      label: boundedText(label, 160),
      path,
      value: boundedText("표시 한도에 도달했습니다."),
    };
  };

  const walk = (
    value: JsonValue,
    currentSchema: RuntimeSchema | undefined,
    key: string,
    path: string,
    depth: number,
  ): ReportProjectionNode | undefined => {
    const resolved = resolveSchema(root, currentSchema);
    const label = labelFor(key, resolved);
    if (depth > REPORT_PROJECTION_LIMITS.maxDepth) return truncationNode(label, path);
    if (!reserveNode()) return undefined;
    if (Array.isArray(value)) {
      const items = value.slice(0, REPORT_PROJECTION_LIMITS.maxArrayItems);
      const children: ReportProjectionNode[] = [];
      let visited = 0;
      for (let index = 0; index < items.length; index += 1) {
        if (nodeCount >= REPORT_PROJECTION_LIMITS.maxNodes) {
          truncated = true;
          break;
        }
        const child = walk(
          items[index],
          isSchemaObject(resolved?.items) ? resolved.items : undefined,
          `${index + 1}`,
          `${path}/${index}`,
          depth + 1,
        );
        if (!child) break;
        children.push(child);
        visited += 1;
      }
      if (visited < value.length) {
        const marker = truncationNode("추가 항목", `${path}/~truncated`);
        if (marker) children.push(marker);
      }
      return {
        kind: "array",
        label,
        path,
        children,
      };
    }
    if (isJsonObject(value)) {
      const propertySchemas = schemaCollection(resolved, "properties") ?? {};
      const schemaKeys = Object.keys(propertySchemas).filter((item) => Object.hasOwn(value, item));
      const otherKeys = Object.keys(value)
        .filter((item) => !schemaKeys.includes(item))
        .sort((left, right) => left.localeCompare(right));
      const keys = [...schemaKeys, ...otherKeys].slice(0, REPORT_PROJECTION_LIMITS.maxObjectItems);
      const children: ReportProjectionNode[] = [];
      let visited = 0;
      for (const item of keys) {
        if (nodeCount >= REPORT_PROJECTION_LIMITS.maxNodes) {
          truncated = true;
          break;
        }
        const child = walk(
          value[item],
          isSchemaObject(propertySchemas[item])
            ? propertySchemas[item]
            : isSchemaObject(resolved?.additionalProperties)
              ? resolved.additionalProperties
              : undefined,
          item,
          `${path}/${item.replaceAll("~", "~0").replaceAll("/", "~1")}`,
          depth + 1,
        );
        if (!child) break;
        children.push(child);
        visited += 1;
      }
      if (visited < Object.keys(value).length) {
        const marker = truncationNode("추가 속성", `${path}/~truncated`);
        if (marker) children.push(marker);
      }
      return {
        kind: "object",
        label,
        path,
        children,
      };
    }
    return { kind: "value", label, path, ...scalar(value) };
  };

  const rootNode = walk(data, root, schemaTitle(root) ?? "도메인 데이터", "", 0);

  return {
    nodes: rootNode ? [rootNode] : [],
    schemaDriven: Boolean(root),
    schemaStatus: root
      ? "schema_driven"
      : schemaWarning
        ? "invalid_fallback"
        : "generic",
    ...(schemaWarning ? { schemaWarning } : {}),
    truncated,
  };
}

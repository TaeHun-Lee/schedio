import type { JsonValue } from "@/types/domain";

export const PROMPT_DATA_LIMITS = {
  maxDepth: 24,
  maxNodes: 4_096,
  maxArrayItems: 512,
  maxObjectKeys: 512,
  maxStringCodePoints: 32_000,
  maxTotalBytes: 192 * 1_024,
  maxCompiledPromptBytes: 256 * 1_024,
} as const;

export type PromptDataErrorCode =
  | "PROMPT_DATA_ACCESSOR"
  | "PROMPT_DATA_BUDGET"
  | "PROMPT_DATA_CYCLE"
  | "PROMPT_DATA_NON_JSON"
  | "PROMPT_DATA_UNICODE"
  | "PROMPT_DATA_UNSAFE_GRAPH";

export class PromptDataSerializationError extends Error {
  constructor(
    readonly code: PromptDataErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PromptDataSerializationError";
  }
}

const encoder = new TextEncoder();
const forbiddenKeys = new Set(["__proto__", "prototype", "constructor"]);

function fail(code: PromptDataErrorCode, message: string): never {
  throw new PromptDataSerializationError(code, message);
}

export function assertValidUnicode(value: string, path = "$") {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        fail("PROMPT_DATA_UNICODE", `${path} contains an unpaired high surrogate.`);
      }
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      fail("PROMPT_DATA_UNICODE", `${path} contains an unpaired low surrogate.`);
    }
  }
}

/** Unicode scalar-value lexical order; independent of locale/ICU collation. */
export function compareUnicodeCodePoints(left: string, right: string) {
  const leftPoints = Array.from(left, (value) => value.codePointAt(0)!);
  const rightPoints = Array.from(right, (value) => value.codePointAt(0)!);
  const length = Math.min(leftPoints.length, rightPoints.length);
  for (let index = 0; index < length; index += 1) {
    if (leftPoints[index] !== rightPoints[index]) {
      return leftPoints[index] - rightPoints[index];
    }
  }
  return leftPoints.length - rightPoints.length;
}

type Budget = {
  nodes: number;
  bytes: number;
};

function addBytes(budget: Budget, value: string, path: string) {
  budget.bytes += encoder.encode(value).byteLength;
  if (budget.bytes > PROMPT_DATA_LIMITS.maxTotalBytes) {
    fail(
      "PROMPT_DATA_BUDGET",
      `${path} exceeds the ${PROMPT_DATA_LIMITS.maxTotalBytes}-byte prompt-data budget.`,
    );
  }
}

function dataProperty(
  descriptors: Record<string, PropertyDescriptor>,
  key: string,
  path: string,
) {
  const descriptor = descriptors[key];
  if (!descriptor || !("value" in descriptor)) {
    fail("PROMPT_DATA_ACCESSOR", `${path} must be an own data property.`);
  }
  if (!descriptor.enumerable) {
    fail("PROMPT_DATA_UNSAFE_GRAPH", `${path} must be enumerable.`);
  }
  return descriptor.value;
}

function normalize(
  value: unknown,
  path: string,
  depth: number,
  budget: Budget,
  ancestors: readonly object[],
): JsonValue {
  budget.nodes += 1;
  if (budget.nodes > PROMPT_DATA_LIMITS.maxNodes) {
    fail(
      "PROMPT_DATA_BUDGET",
      `${path} exceeds the ${PROMPT_DATA_LIMITS.maxNodes}-node prompt-data budget.`,
    );
  }
  if (depth > PROMPT_DATA_LIMITS.maxDepth) {
    fail(
      "PROMPT_DATA_BUDGET",
      `${path} exceeds the ${PROMPT_DATA_LIMITS.maxDepth}-level prompt-data depth budget.`,
    );
  }

  if (value === null) {
    addBytes(budget, "null", path);
    return null;
  }
  if (typeof value === "boolean") {
    addBytes(budget, value ? "true" : "false", path);
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) fail("PROMPT_DATA_NON_JSON", `${path} must be finite.`);
    addBytes(budget, JSON.stringify(value), path);
    return value;
  }
  if (typeof value === "string") {
    assertValidUnicode(value, path);
    if (Array.from(value).length > PROMPT_DATA_LIMITS.maxStringCodePoints) {
      fail(
        "PROMPT_DATA_BUDGET",
        `${path} exceeds the ${PROMPT_DATA_LIMITS.maxStringCodePoints}-code-point string budget.`,
      );
    }
    addBytes(budget, JSON.stringify(value), path);
    return value;
  }
  if (typeof value !== "object") {
    fail("PROMPT_DATA_NON_JSON", `${path} contains a non-JSON value.`);
  }
  if (ancestors.includes(value)) fail("PROMPT_DATA_CYCLE", `${path} contains a cycle.`);

  const array = Array.isArray(value);
  const prototype = Object.getPrototypeOf(value);
  if ((array && prototype !== Array.prototype) || (!array && prototype !== Object.prototype && prototype !== null)) {
    fail("PROMPT_DATA_UNSAFE_GRAPH", `${path} must use a safe JSON prototype.`);
  }
  if (Object.getOwnPropertySymbols(value).length) {
    fail("PROMPT_DATA_UNSAFE_GRAPH", `${path} cannot contain symbol properties.`);
  }
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const nextAncestors = [...ancestors, value];

  if (array) {
    if (!Number.isSafeInteger(value.length) || value.length > PROMPT_DATA_LIMITS.maxArrayItems) {
      fail(
        "PROMPT_DATA_BUDGET",
        `${path} exceeds the ${PROMPT_DATA_LIMITS.maxArrayItems}-item array budget.`,
      );
    }
    for (const key of Object.keys(descriptors)) {
      if (key !== "length" && (!/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length)) {
        fail("PROMPT_DATA_UNSAFE_GRAPH", `${path} contains a non-index array property.`);
      }
    }
    const result: JsonValue[] = [];
    for (let index = 0; index < value.length; index += 1) {
      result.push(normalize(
        dataProperty(descriptors, String(index), `${path}[${index}]`),
        `${path}[${index}]`,
        depth + 1,
        budget,
        nextAncestors,
      ));
    }
    return result;
  }

  const keys = Object.keys(descriptors);
  if (keys.length > PROMPT_DATA_LIMITS.maxObjectKeys) {
    fail(
      "PROMPT_DATA_BUDGET",
      `${path} exceeds the ${PROMPT_DATA_LIMITS.maxObjectKeys}-key object budget.`,
    );
  }
  for (const key of keys) {
    assertValidUnicode(key, `${path} key`);
    if (Array.from(key).length > PROMPT_DATA_LIMITS.maxStringCodePoints) {
      fail(
        "PROMPT_DATA_BUDGET",
        `${path} key exceeds the ${PROMPT_DATA_LIMITS.maxStringCodePoints}-code-point string budget.`,
      );
    }
    if (forbiddenKeys.has(key)) {
      fail("PROMPT_DATA_UNSAFE_GRAPH", `${path}.${key} is not allowed.`);
    }
  }
  const result: Record<string, JsonValue> = Object.create(null) as Record<string, JsonValue>;
  for (const key of keys.sort(compareUnicodeCodePoints)) {
    addBytes(budget, JSON.stringify(key), `${path}.${key}`);
    result[key] = normalize(
      dataProperty(descriptors, key, `${path}.${key}`),
      `${path}.${key}`,
      depth + 1,
      budget,
      nextAncestors,
    );
  }
  return result;
}

/**
 * Detaches a JSON graph without invoking accessors. Structural or budget
 * violations fail closed; values are never silently truncated.
 */
export function snapshotPromptData(value: unknown): JsonValue {
  const normalized = normalize(value, "$", 0, { nodes: 0, bytes: 0 }, []);
  const exactBytes = encoder.encode(stringifyNormalized(normalized)).byteLength;
  if (exactBytes > PROMPT_DATA_LIMITS.maxTotalBytes) {
    fail(
      "PROMPT_DATA_BUDGET",
      `Canonical prompt data exceeds ${PROMPT_DATA_LIMITS.maxTotalBytes} bytes.`,
    );
  }
  return normalized;
}

function stringifyNormalized(value: JsonValue): string {
  if (value === null || typeof value === "boolean" || typeof value === "number") {
    return JSON.stringify(value);
  }
  if (typeof value === "string") {
    return JSON.stringify(value)
      .replaceAll("\u2028", "\\u2028")
      .replaceAll("\u2029", "\\u2029");
  }
  if (Array.isArray(value)) return `[${value.map(stringifyNormalized).join(",")}]`;
  return `{${Object.keys(value).map((key) => `${stringifyNormalized(key)}:${stringifyNormalized(value[key])}`).join(",")}}`;
}

export function canonicalPromptJson(value: unknown) {
  return stringifyNormalized(snapshotPromptData(value));
}

export function assertCompiledPromptBudget(prompt: string) {
  assertValidUnicode(prompt, "compiled prompt");
  const bytes = encoder.encode(prompt).byteLength;
  if (bytes > PROMPT_DATA_LIMITS.maxCompiledPromptBytes) {
    fail(
      "PROMPT_DATA_BUDGET",
      `Compiled prompt exceeds ${PROMPT_DATA_LIMITS.maxCompiledPromptBytes} bytes.`,
    );
  }
}

export async function promptDataFingerprint(value: unknown) {
  const serialized = canonicalPromptJson(value);
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(serialized));
  return `sha256:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

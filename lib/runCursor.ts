export const RUN_PAGE_DEFAULT_LIMIT = 20;
export const RUN_PAGE_MAX_LIMIT = 50;

export interface RunCursorKey {
  createdAt: string;
  id: string;
}

export type DecodedRunCursor =
  | ({ kind: "v1" } & RunCursorKey)
  | { kind: "legacy"; createdAt: string };

export class RunCursorValidationError extends Error {
  readonly code: "RUN_CURSOR_INVALID" | "RUN_LIMIT_INVALID";

  constructor(code: "RUN_CURSOR_INVALID" | "RUN_LIMIT_INVALID") {
    super(code);
    this.name = "RunCursorValidationError";
    this.code = code;
  }
}

function isCanonicalIsoTimestamp(value: unknown) {
  if (
    typeof value !== "string"
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  ) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}

function encodeBase64Url(value: string) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function decodeBase64Url(value: string) {
  if (!/^[A-Za-z0-9_-]+$/u.test(value)) throw new Error("invalid base64url");
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/") + padding);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

export function encodeRunCursor(key: RunCursorKey) {
  if (!isCanonicalIsoTimestamp(key.createdAt) || !key.id || key.id.length > 512) {
    throw new RunCursorValidationError("RUN_CURSOR_INVALID");
  }
  const canonical = JSON.stringify({ version: 1, createdAt: key.createdAt, id: key.id });
  return `run1.${encodeBase64Url(canonical)}`;
}

export function decodeRunCursor(value: string): DecodedRunCursor {
  if (isCanonicalIsoTimestamp(value)) return { kind: "legacy", createdAt: value };
  if (!value.startsWith("run1.") || value.length > 1_024) {
    throw new RunCursorValidationError("RUN_CURSOR_INVALID");
  }
  try {
    const encoded = value.slice("run1.".length);
    const parsed = JSON.parse(decodeBase64Url(encoded)) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid payload");
    const record = parsed as Record<string, unknown>;
    if (
      Object.keys(record).sort().join(",") !== "createdAt,id,version"
      || record.version !== 1
      || typeof record.createdAt !== "string"
      || !isCanonicalIsoTimestamp(record.createdAt)
      || typeof record.id !== "string"
      || record.id.length === 0
      || record.id.length > 512
    ) throw new Error("invalid payload");
    const decoded = { kind: "v1" as const, createdAt: record.createdAt, id: record.id };
    if (encodeRunCursor(decoded) !== value) throw new Error("non-canonical cursor");
    return decoded;
  } catch (error) {
    if (error instanceof RunCursorValidationError) throw error;
    throw new RunCursorValidationError("RUN_CURSOR_INVALID");
  }
}

export function parseRunPageLimit(value: string | undefined) {
  if (value === undefined) return RUN_PAGE_DEFAULT_LIMIT;
  if (!/^(?:[1-9]|[1-4][0-9]|50)$/u.test(value)) {
    throw new RunCursorValidationError("RUN_LIMIT_INVALID");
  }
  return Number(value);
}

export function parseRunPageQuery(input: {
  cursorValues?: string[];
  limitValues?: string[];
}) {
  const cursorValues = input.cursorValues ?? [];
  const limitValues = input.limitValues ?? [];
  if (cursorValues.length > 1) {
    throw new RunCursorValidationError("RUN_CURSOR_INVALID");
  }
  if (limitValues.length > 1) {
    throw new RunCursorValidationError("RUN_LIMIT_INVALID");
  }
  return {
    cursor: cursorValues.length ? decodeRunCursor(cursorValues[0]!) : undefined,
    limit: parseRunPageLimit(limitValues[0]),
  };
}

/** True when a run belongs after the cursor in newest-first keyset order. */
export function isRunPastCursor(candidate: RunCursorKey, cursor: DecodedRunCursor) {
  if (candidate.createdAt < cursor.createdAt) return true;
  if (candidate.createdAt > cursor.createdAt || cursor.kind === "legacy") return false;
  return candidate.id < cursor.id;
}

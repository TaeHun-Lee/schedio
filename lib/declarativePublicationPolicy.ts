import type { StructuredResult } from "../types/automation.ts";
import type {
  DeclarativePublicationOverflowOutcome,
  DeclarativePublicationPolicy,
  ExactPublicationPolicyRef,
  EvidenceItem,
  JsonValue,
  PublicationOutcome,
  PublicationViolation,
} from "../types/domain.ts";
import type { ReportValidationSummary } from "../types/platform.ts";

export const DECLARATIVE_PUBLICATION_EVALUATOR_VERSION =
  "schedio-declarative-publication-evaluator-v1";

export const DEFAULT_DECLARATIVE_PUBLICATION_POLICY: DeclarativePublicationPolicy = (() => {
  const value: DeclarativePublicationPolicy = {
    contractVersion: "1.0",
    policyVersion: "safe-generic-v1",
    minimumCitationCoverage: 1,
    maximumStaleEvidenceCount: 100,
    staleEvidenceOverflowOutcome: "data_insufficient",
    maximumUnknownEvidenceCount: 100,
    unknownEvidenceOverflowOutcome: "data_insufficient",
    minimumClaimCount: 0,
    maximumClaimCount: 100,
    requiredSections: [],
  };
  Object.freeze(value.requiredSections);
  return Object.freeze(value);
})();

const LIMITS = Object.freeze({ bytes: 16_384, depth: 8, nodes: 128, arrayItems: 20, pointerDepth: 16, pointerBytes: 1_024 });
const ROOT_KEYS = new Set([
  "contractVersion", "policyVersion", "minimumCitationCoverage", "maximumStaleEvidenceCount",
  "staleEvidenceOverflowOutcome", "maximumUnknownEvidenceCount", "unknownEvidenceOverflowOutcome",
  "minimumClaimCount", "maximumClaimCount", "requiredSections",
]);
const SECTION_KEYS = new Set(["pointer", "operator", "minItems"]);
const OUTCOMES = new Set<DeclarativePublicationOverflowOutcome>(["data_insufficient", "blocked"]);
const OPERATORS = new Set(["exists", "non_empty", "min_items"]);
const UNSAFE_POINTER_SEGMENTS = new Set(["__proto__", "prototype", "constructor"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function compareCodePoints(left: string, right: string) {
  const a = [...left];
  const b = [...right];
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const difference = a[index].codePointAt(0)! - b[index].codePointAt(0)!;
    if (difference) return difference;
  }
  return a.length - b.length;
}

function hasInvalidUnicode(value: string) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function inspectStrictJson(value: unknown): string[] {
  const issues: string[] = [];
  const seen = new WeakSet<object>();
  let nodes = 0;
  const visit = (current: unknown, path: string, depth: number) => {
    nodes += 1;
    if (nodes > LIMITS.nodes) { issues.push("policy exceeds the node budget"); return; }
    if (depth > LIMITS.depth) { issues.push(`${path} exceeds the depth budget`); return; }
    if (current === null || typeof current === "boolean") return;
    if (typeof current === "string") { if (hasInvalidUnicode(current)) issues.push(`${path} contains invalid Unicode`); return; }
    if (typeof current === "number") { if (!Number.isFinite(current)) issues.push(`${path} must be finite`); return; }
    if (typeof current !== "object") { issues.push(`${path} must contain JSON data only`); return; }
    const object = current as object;
    if (seen.has(object)) { issues.push(`${path} must not be cyclic`); return; }
    seen.add(object);
    const prototype = Object.getPrototypeOf(object);
    if (Array.isArray(object)) {
      if (prototype !== Array.prototype || object.length > LIMITS.arrayItems) { issues.push(`${path} has an unsupported array shape`); return; }
      const descriptors = Object.getOwnPropertyDescriptors(object);
      if (Object.getOwnPropertySymbols(object).length
        || Object.keys(descriptors).some((key) => key !== "length" && !/^(0|[1-9][0-9]*)$/.test(key))) {
        issues.push(`${path} has unsupported array state`);
        return;
      }
      for (let index = 0; index < object.length; index += 1) {
        const descriptor = descriptors[String(index)];
        if (!descriptor || !descriptor.enumerable || !("value" in descriptor)) {
          issues.push(`${path} must not be sparse or contain accessors`); return;
        }
        visit(descriptor.value, `${path}/${index}`, depth + 1);
      }
      return;
    }
    if (prototype !== Object.prototype && prototype !== null) { issues.push(`${path} has an unsafe prototype`); return; }
    if (Object.getOwnPropertySymbols(object).length) issues.push(`${path} must not contain symbols`);
    for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(object))) {
      if (hasInvalidUnicode(key)) { issues.push(`${path} contains an invalid Unicode key`); continue; }
      if (!descriptor.enumerable || !("value" in descriptor)) { issues.push(`${path}/${key} must be an enumerable data property`); continue; }
      visit(descriptor.value, `${path}/${key}`, depth + 1);
    }
  };
  visit(value, "$", 0);
  if (issues.length) return issues;
  try {
    const json = JSON.stringify(value);
    if (json === undefined || new TextEncoder().encode(json).byteLength > LIMITS.bytes) issues.push("policy exceeds the byte budget");
  } catch { issues.push("policy is not serializable JSON"); }
  return issues;
}

function decodePointer(pointer: string): string[] | undefined {
  if (pointer === "") return [];
  if (!pointer.startsWith("/") || new TextEncoder().encode(pointer).byteLength > LIMITS.pointerBytes) return undefined;
  const tokens = pointer.slice(1).split("/");
  if (tokens.length > LIMITS.pointerDepth) return undefined;
  const decoded: string[] = [];
  for (const token of tokens) {
    if (/~(?:[^01]|$)/.test(token)) return undefined;
    const value = token.replace(/~1/g, "/").replace(/~0/g, "~");
    if (UNSAFE_POINTER_SEGMENTS.has(value)) return undefined;
    decoded.push(value);
  }
  return decoded;
}

export function validateDeclarativePublicationPolicy(value: unknown): string[] {
  const issues = inspectStrictJson(value);
  if (!isPlainObject(value)) return [...issues, "policy must be a JSON object"];
  // Descriptor inspection must finish before reading any caller-owned value.
  if (issues.length) return [...new Set(issues)];
  for (const key of Object.keys(value)) if (!ROOT_KEYS.has(key)) issues.push(`unsupported policy field: ${key}`);
  for (const key of ROOT_KEYS) if (!Object.hasOwn(value, key)) issues.push(`missing policy field: ${key}`);
  if (value.contractVersion !== "1.0") issues.push("contractVersion must be 1.0");
  if (typeof value.policyVersion !== "string" || !/^[A-Za-z0-9._-]{1,80}$/.test(value.policyVersion)) issues.push("policyVersion must be a stable 1-80 character identifier");
  if (typeof value.minimumCitationCoverage !== "number" || value.minimumCitationCoverage < 0 || value.minimumCitationCoverage > 1) issues.push("minimumCitationCoverage must be between 0 and 1");
  for (const key of ["maximumStaleEvidenceCount", "maximumUnknownEvidenceCount", "minimumClaimCount", "maximumClaimCount"] as const) {
    if (!Number.isInteger(value[key]) || Number(value[key]) < 0 || Number(value[key]) > 100) issues.push(`${key} must be an integer from 0 to 100`);
  }
  if (Number(value.minimumClaimCount) > Number(value.maximumClaimCount)) issues.push("minimumClaimCount must not exceed maximumClaimCount");
  for (const key of ["staleEvidenceOverflowOutcome", "unknownEvidenceOverflowOutcome"] as const) {
    if (!OUTCOMES.has(value[key] as DeclarativePublicationOverflowOutcome)) issues.push(`${key} is invalid`);
  }
  if (!Array.isArray(value.requiredSections)) return [...issues, "requiredSections must be an array"];
  for (const [index, section] of value.requiredSections.entries()) {
    const path = `requiredSections[${index}]`;
    if (!isPlainObject(section)) { issues.push(`${path} must be an object`); continue; }
    for (const key of Object.keys(section)) if (!SECTION_KEYS.has(key)) issues.push(`${path} has unsupported field: ${key}`);
    if (typeof section.pointer !== "string" || /[<>]/.test(section.pointer) || decodePointer(section.pointer) === undefined) issues.push(`${path}.pointer must be a safe bounded RFC 6901 pointer`);
    if (!OPERATORS.has(section.operator as string)) issues.push(`${path}.operator is invalid`);
    if (section.operator === "min_items") {
      if (!Number.isInteger(section.minItems) || Number(section.minItems) < 1 || Number(section.minItems) > 100) issues.push(`${path}.minItems must be an integer from 1 to 100`);
    } else if (Object.hasOwn(section, "minItems")) issues.push(`${path}.minItems is allowed only for min_items`);
  }
  return [...new Set(issues)];
}

export function assertDeclarativePublicationPolicy(value: unknown): asserts value is DeclarativePublicationPolicy {
  const issues = validateDeclarativePublicationPolicy(value);
  if (issues.length) throw new Error(issues.join("; "));
}

function canonicalJson(value: JsonValue): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).sort(compareCodePoints).map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function snapshotDeclarativePublicationPolicy(value: unknown): DeclarativePublicationPolicy {
  assertDeclarativePublicationPolicy(value);
  return JSON.parse(canonicalJson(value as unknown as JsonValue)) as DeclarativePublicationPolicy;
}

export async function createDeclarativePublicationPolicyIdentity(policy: DeclarativePublicationPolicy) {
  const snapshot = snapshotDeclarativePublicationPolicy(policy);
  return { policy: snapshot, policyDigest: `sha256:${await sha256(canonicalJson(snapshot as unknown as JsonValue))}`, evaluatorVersion: DECLARATIVE_PUBLICATION_EVALUATOR_VERSION };
}

export async function createTrustedPublicationPolicyRef(input: {
  domainDefinitionVersionId: string;
  domainDefinitionVersion: number;
  policy: DeclarativePublicationPolicy;
  storedPolicyDigest?: string;
  storedEvaluatorVersion?: string;
}): Promise<ExactPublicationPolicyRef> {
  const identity = await createDeclarativePublicationPolicyIdentity(input.policy);
  if (input.storedPolicyDigest !== identity.policyDigest || input.storedEvaluatorVersion !== identity.evaluatorVersion) throw new Error("Stored declarative publication policy identity is unavailable or mismatched.");
  return {
    domainDefinitionVersionId: input.domainDefinitionVersionId,
    domainDefinitionVersion: input.domainDefinitionVersion,
    contractVersion: identity.policy.contractVersion,
    policyVersion: identity.policy.policyVersion,
    policyDigest: identity.policyDigest,
    evaluatorVersion: identity.evaluatorVersion,
  };
}

export async function resolveHistoricalDeclarativePublicationPolicy(input: {
  domainDefinitionVersionId: string;
  domainDefinitionVersion: number;
  policy?: DeclarativePublicationPolicy | null;
  storedPolicyDigest?: string | null;
  storedEvaluatorVersion?: string | null;
}): Promise<{
  policy: DeclarativePublicationPolicy;
  policyRef?: ExactPublicationPolicyRef;
  compatibility: "exact" | "legacy_default";
}> {
  const storedPolicyDigest = input.storedPolicyDigest;
  const storedEvaluatorVersion = input.storedEvaluatorVersion;
  const hasStoredPolicyDigest = storedPolicyDigest !== null && storedPolicyDigest !== undefined;
  const hasStoredEvaluatorVersion = storedEvaluatorVersion !== null
    && storedEvaluatorVersion !== undefined;
  if (input.policy === undefined || input.policy === null) {
    if (hasStoredPolicyDigest || hasStoredEvaluatorVersion) {
      throw new Error("Historical declarative publication policy identity is incomplete.");
    }
    return {
      policy: snapshotDeclarativePublicationPolicy(DEFAULT_DECLARATIVE_PUBLICATION_POLICY),
      compatibility: "legacy_default",
    };
  }
  if (!hasStoredPolicyDigest || !hasStoredEvaluatorVersion) {
    throw new Error("Historical declarative publication policy identity is incomplete.");
  }
  const policy = snapshotDeclarativePublicationPolicy(input.policy);
  const policyRef = await createTrustedPublicationPolicyRef({
    domainDefinitionVersionId: input.domainDefinitionVersionId,
    domainDefinitionVersion: input.domainDefinitionVersion,
    policy,
    storedPolicyDigest,
    storedEvaluatorVersion,
  });
  return { policy, policyRef, compatibility: "exact" };
}

export function isExactPublicationPolicyRef(value: unknown): value is ExactPublicationPolicyRef {
  return isPlainObject(value) && typeof value.domainDefinitionVersionId === "string"
    && Number.isInteger(value.domainDefinitionVersion) && value.contractVersion === "1.0"
    && typeof value.policyVersion === "string" && /^sha256:[a-f0-9]{64}$/.test(String(value.policyDigest))
    && value.evaluatorVersion === DECLARATIVE_PUBLICATION_EVALUATOR_VERSION;
}

function pointerValue(root: unknown, pointer: string): { exists: boolean; value?: unknown } {
  const tokens = decodePointer(pointer);
  if (!tokens) return { exists: false };
  let current = root;
  for (const token of tokens) {
    if (!current || typeof current !== "object" || !Object.hasOwn(current, token)) return { exists: false };
    current = (current as Record<string, unknown>)[token];
  }
  return { exists: true, value: current };
}

function nonEmpty(value: unknown) {
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (isPlainObject(value)) return Object.keys(value).length > 0;
  return value !== null && value !== undefined;
}

export function evaluateDeclarativePublicationPolicy(input: {
  policy: DeclarativePublicationPolicy;
  policyRef: ExactPublicationPolicyRef;
  result: StructuredResult;
  evidenceItems: EvidenceItem[];
  genericSummary: ReportValidationSummary;
}): { outcome: PublicationOutcome; violations: PublicationViolation[] } {
  assertDeclarativePublicationPolicy(input.policy);
  let outcome: PublicationOutcome = "pass";
  const violations: PublicationViolation[] = [];
  const add = (next: PublicationOutcome, violation: PublicationViolation) => {
    if (next === "blocked" || (next === "data_insufficient" && outcome === "pass")) outcome = next;
    violations.push(violation);
  };
  if (input.genericSummary.citationCoverage !== null && input.genericSummary.citationCoverage < input.policy.minimumCitationCoverage) add("blocked", {
    code: "DECLARATIVE_MINIMUM_CITATION_COVERAGE", message: "The result does not meet the declarative minimum citation coverage.",
    resultPaths: ["/claims"], requirementIds: [], evidenceItemIds: [], details: { minimum: input.policy.minimumCitationCoverage, actual: input.genericSummary.citationCoverage },
  });
  const stale = input.evidenceItems.filter((item) => item.freshness === "stale");
  const unknown = input.evidenceItems.filter((item) => item.freshness === "unknown");
  if (stale.length > input.policy.maximumStaleEvidenceCount) add(input.policy.staleEvidenceOverflowOutcome, {
    code: "DECLARATIVE_STALE_EVIDENCE_LIMIT", message: "The stale evidence count exceeds the declarative limit.", resultPaths: ["/sources"], requirementIds: [], evidenceItemIds: stale.map((item) => item.id), details: { maximum: input.policy.maximumStaleEvidenceCount, actual: stale.length },
  });
  if (unknown.length > input.policy.maximumUnknownEvidenceCount) add(input.policy.unknownEvidenceOverflowOutcome, {
    code: "DECLARATIVE_UNKNOWN_EVIDENCE_LIMIT", message: "The unknown-freshness evidence count exceeds the declarative limit.", resultPaths: ["/sources"], requirementIds: [], evidenceItemIds: unknown.map((item) => item.id), details: { maximum: input.policy.maximumUnknownEvidenceCount, actual: unknown.length },
  });
  if (input.result.claims.length < input.policy.minimumClaimCount) add("blocked", { code: "DECLARATIVE_MINIMUM_CLAIM_COUNT", message: "The result has fewer claims than the declarative minimum.", resultPaths: ["/claims"], requirementIds: [], evidenceItemIds: [] });
  if (input.result.claims.length > input.policy.maximumClaimCount) add("blocked", { code: "DECLARATIVE_MAXIMUM_CLAIM_COUNT", message: "The result has more claims than the declarative maximum.", resultPaths: ["/claims"], requirementIds: [], evidenceItemIds: [] });
  for (const section of input.policy.requiredSections) {
    const target = pointerValue(input.result, section.pointer);
    const accepted = section.operator === "exists" ? target.exists
      : section.operator === "non_empty" ? target.exists && nonEmpty(target.value)
      : target.exists && Array.isArray(target.value) && target.value.length >= section.minItems!;
    if (!accepted) add("blocked", {
      code: "DECLARATIVE_REQUIRED_RESULT_SECTION", message: "A declaratively required result section is missing or invalid.", resultPaths: [section.pointer], requirementIds: [], evidenceItemIds: [], details: { operator: section.operator, ...(section.minItems ? { minItems: section.minItems } : {}) },
    });
  }
  return { outcome, violations };
}

import { AppError } from "./server/errors.ts";
import type {
  EvidenceAdapterRef,
  EvidenceItem,
  EvidenceQualityAction,
  EvidenceQualityDecision,
  EvidenceQualityPolicy,
  EvidenceQualityViolation,
  EvidenceRequirement,
  ExactQualityPolicyRef,
  JsonValue,
} from "@/types/domain";

export const EVIDENCE_QUALITY_EVALUATOR_VERSION = "schedio-evidence-quality-evaluator-v1";

export const DEFAULT_EVIDENCE_QUALITY_POLICY: EvidenceQualityPolicy = Object.freeze({
  contractVersion: "1.0",
  policyVersion: "safe-default-v1",
  actions: Object.freeze({
    missingRequired: "data_insufficient",
    failedRequired: "data_insufficient",
    staleRequired: "data_insufficient",
    unknownFreshness: "data_insufficient",
    adapterRefMismatch: "fail",
  }),
});

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value)
    && typeof value === "object"
    && !Array.isArray(value)
    && Object.getPrototypeOf(value) === Object.prototype;
}

function canonicalJson(value: JsonValue): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => (
    `${JSON.stringify(key)}:${canonicalJson(value[key])}`
  )).join(",")}}`;
}

function canonicalJsonDocument(value: unknown): string | undefined {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) return undefined;
    return canonicalJson(JSON.parse(serialized) as JsonValue);
  } catch {
    return undefined;
  }
}

export function evidenceQualityDecisionsEqual(
  expected: EvidenceQualityDecision,
  stored: unknown,
): stored is EvidenceQualityDecision {
  const expectedCanonical = canonicalJsonDocument(expected);
  const storedCanonical = canonicalJsonDocument(stored);
  return expectedCanonical !== undefined && expectedCanonical === storedCanonical;
}

export function assertEvidenceQualityDecisionIntegrity(
  expected: EvidenceQualityDecision,
  stored: unknown,
): asserts stored is EvidenceQualityDecision {
  if (!evidenceQualityDecisionsEqual(expected, stored)) {
    throw new AppError(
      "EVIDENCE_QUALITY_DECISION_INTEGRITY_FAILED",
      "The pinned evidence quality decision does not match its deterministic inputs.",
      409,
    );
  }
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

const ACTIONS = new Set<EvidenceQualityAction>(["allow", "fail", "data_insufficient"]);
const POLICY_KEYS = new Set(["contractVersion", "policyVersion", "defaultMaxAgeMinutes", "actions"]);
const ACTION_KEYS = new Set([
  "missingRequired",
  "failedRequired",
  "staleRequired",
  "unknownFreshness",
  "adapterRefMismatch",
]);

export function validateEvidenceQualityPolicy(value: unknown): string[] {
  if (!isPlainRecord(value)) return ["policy must be a JSON object"];
  const issues: string[] = [];
  for (const key of Object.keys(value)) {
    if (!POLICY_KEYS.has(key)) issues.push(`unsupported policy field: ${key}`);
  }
  if (value.contractVersion !== "1.0") issues.push("contractVersion must be 1.0");
  if (typeof value.policyVersion !== "string" || !/^[A-Za-z0-9._-]{1,80}$/.test(value.policyVersion)) {
    issues.push("policyVersion must be a stable 1-80 character identifier");
  }
  if (
    value.defaultMaxAgeMinutes !== undefined
    && (!Number.isInteger(value.defaultMaxAgeMinutes)
      || Number(value.defaultMaxAgeMinutes) < 1
      || Number(value.defaultMaxAgeMinutes) > 525_600)
  ) {
    issues.push("defaultMaxAgeMinutes must be an integer from 1 to 525600");
  }
  if (!isPlainRecord(value.actions)) {
    issues.push("actions must be a JSON object");
    return issues;
  }
  for (const key of Object.keys(value.actions)) {
    if (!ACTION_KEYS.has(key)) issues.push(`unsupported action field: ${key}`);
  }
  for (const key of ACTION_KEYS) {
    const action = value.actions[key];
    if (!ACTIONS.has(action as EvidenceQualityAction)) issues.push(`${key} action is invalid`);
  }
  if (value.actions.adapterRefMismatch !== "fail") {
    issues.push("adapterRefMismatch must fail closed");
  }
  return issues;
}

export function assertEvidenceQualityPolicy(value: unknown): asserts value is EvidenceQualityPolicy {
  const issues = validateEvidenceQualityPolicy(value);
  if (issues.length) {
    throw new AppError("EVIDENCE_QUALITY_POLICY_INVALID", issues.join("; "), 400);
  }
}

export async function createQualityPolicyRef(input: {
  domainDefinitionVersionId: string;
  domainDefinitionVersion: number;
  policy: EvidenceQualityPolicy;
}): Promise<ExactQualityPolicyRef> {
  const identity = await createEvidenceQualityPolicyIdentity(input.policy);
  return {
    domainDefinitionVersionId: input.domainDefinitionVersionId,
    domainDefinitionVersion: input.domainDefinitionVersion,
    contractVersion: input.policy.contractVersion,
    policyVersion: input.policy.policyVersion,
    policyDigest: identity.policyDigest,
    evaluatorVersion: identity.evaluatorVersion,
  };
}

export async function createEvidenceQualityPolicyIdentity(
  policy: EvidenceQualityPolicy,
): Promise<{ policyDigest: string; evaluatorVersion: string }> {
  assertEvidenceQualityPolicy(policy);
  return {
    policyDigest: `sha256:${await sha256(canonicalJson(policy as unknown as JsonValue))}`,
    evaluatorVersion: EVIDENCE_QUALITY_EVALUATOR_VERSION,
  };
}

export async function createTrustedQualityPolicyRef(input: {
  domainDefinitionVersionId: string;
  domainDefinitionVersion: number;
  policy: EvidenceQualityPolicy;
  storedPolicyDigest?: string;
  storedEvaluatorVersion?: string;
}): Promise<ExactQualityPolicyRef> {
  const ref = await createQualityPolicyRef(input);
  if (
    !input.storedPolicyDigest
    || !input.storedEvaluatorVersion
    || input.storedPolicyDigest !== ref.policyDigest
    || input.storedEvaluatorVersion !== ref.evaluatorVersion
  ) {
    throw new AppError(
      "EVIDENCE_QUALITY_POLICY_IDENTITY_UNTRUSTED",
      "The stored evidence quality policy identity is unavailable or does not match the validated policy.",
      409,
    );
  }
  return ref;
}

export function isExactQualityPolicyRef(value: unknown): value is ExactQualityPolicyRef {
  if (!isPlainRecord(value)) return false;
  return typeof value.domainDefinitionVersionId === "string"
    && Number.isInteger(value.domainDefinitionVersion)
    && value.contractVersion === "1.0"
    && typeof value.policyVersion === "string"
    && typeof value.policyDigest === "string"
    && /^sha256:[a-f0-9]{64}$/.test(value.policyDigest)
    && value.evaluatorVersion === EVIDENCE_QUALITY_EVALUATOR_VERSION;
}

function sameRef(left: EvidenceAdapterRef | undefined, right: EvidenceAdapterRef | undefined) {
  return Boolean(left && right)
    && left?.adapterId === right?.adapterId
    && left?.version === right?.version
    && left?.implementationDigest === right?.implementationDigest;
}

function expectedRefFor(
  requirement: EvidenceRequirement,
  adapterRefs: EvidenceAdapterRef[],
) {
  const matches = adapterRefs.filter((ref) => (
    ref.adapterId === requirement.adapterId
    && (requirement.adapterVersion === undefined || ref.version === requirement.adapterVersion)
  ));
  return matches.length === 1 ? matches[0] : undefined;
}

function itemFreshness(
  item: EvidenceItem,
  requirement: EvidenceRequirement,
  policy: EvidenceQualityPolicy,
) {
  const maxAgeMinutes = requirement.maxAgeMinutes ?? policy.defaultMaxAgeMinutes;
  if (maxAgeMinutes === undefined) return item.freshness;
  if (item.freshness === "stale" || item.freshness === "unknown") return item.freshness;
  const capturedAt = Date.parse(item.capturedAt);
  const publishedAt = item.publishedAt ? Date.parse(item.publishedAt) : Number.NaN;
  if (Number.isFinite(capturedAt) && Number.isFinite(publishedAt)) {
    return capturedAt - publishedAt > maxAgeMinutes * 60_000 ? "stale" : "fresh";
  }
  return item.freshness === "fresh" ? "fresh" : "unknown";
}

export function evaluateEvidenceQuality(input: {
  policy: EvidenceQualityPolicy;
  policyRef: ExactQualityPolicyRef;
  requirements: EvidenceRequirement[];
  evidenceItems: EvidenceItem[];
  evidenceAdapterRefs: EvidenceAdapterRef[];
}): EvidenceQualityDecision {
  assertEvidenceQualityPolicy(input.policy);
  const violations: EvidenceQualityViolation[] = [];
  const sortedRequirements = [...input.requirements].sort((a, b) => a.id.localeCompare(b.id));
  for (const requirement of sortedRequirements) {
    const items = input.evidenceItems
      .filter((item) => item.requirementId === requirement.id)
      .sort((a, b) => a.id.localeCompare(b.id));
    const expectedRef = expectedRefFor(requirement, input.evidenceAdapterRefs);
    for (const item of items) {
      if (!sameRef(item.adapterRef, expectedRef)) {
        violations.push({
          code: "EVIDENCE_ADAPTER_REF_MISMATCH",
          action: "fail",
          requirementId: requirement.id,
          evidenceItemIds: [item.id],
          expectedAdapterRef: expectedRef,
          actualAdapterRef: item.adapterRef,
        });
      }
    }
    if (!requirement.required) continue;
    const succeeded = items.filter((item) => item.fetchStatus === "succeeded");
    const missing = items.filter((item) => item.fetchStatus === "missing");
    const failed = items.filter((item) => item.fetchStatus === "failed");
    if (!items.length || missing.length) {
      violations.push({
        code: "REQUIRED_EVIDENCE_MISSING",
        action: input.policy.actions.missingRequired,
        requirementId: requirement.id,
        evidenceItemIds: missing.map((item) => item.id),
      });
    }
    if (failed.length) {
      violations.push({
        code: "REQUIRED_EVIDENCE_FAILED",
        action: input.policy.actions.failedRequired,
        requirementId: requirement.id,
        evidenceItemIds: failed.map((item) => item.id),
      });
    }
    if (!succeeded.length) {
      continue;
    }
    const stale = succeeded.filter((item) => itemFreshness(item, requirement, input.policy) === "stale");
    const unknown = succeeded.filter((item) => (
      (requirement.maxAgeMinutes ?? input.policy.defaultMaxAgeMinutes) !== undefined
      && itemFreshness(item, requirement, input.policy) === "unknown"
    ));
    if (stale.length) {
      violations.push({
        code: "REQUIRED_EVIDENCE_STALE",
        action: input.policy.actions.staleRequired,
        requirementId: requirement.id,
        evidenceItemIds: stale.map((item) => item.id),
      });
    }
    if (unknown.length) {
      violations.push({
        code: "REQUIRED_EVIDENCE_FRESHNESS_UNKNOWN",
        action: input.policy.actions.unknownFreshness,
        requirementId: requirement.id,
        evidenceItemIds: unknown.map((item) => item.id),
      });
    }
  }
  const outcome = violations.some((item) => item.action === "fail")
    ? "fail" as const
    : violations.some((item) => item.action === "data_insufficient")
      ? "data_insufficient" as const
      : "pass" as const;
  return {
    outcome,
    policyRef: structuredClone(input.policyRef),
    violations,
    requirementIds: sortedRequirements.map((item) => item.id),
    evidenceItemIds: [...input.evidenceItems].sort((a, b) => a.id.localeCompare(b.id)).map((item) => item.id),
  };
}

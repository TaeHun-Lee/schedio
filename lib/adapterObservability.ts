import type {
  EvidenceAdapterInputAuthority,
  EvidenceAdapterObservation,
  EvidenceAdapterRef,
  EvidenceCollectionCoverage,
  EvidenceItem,
} from "@/types/domain";
import {
  isCanonicalSha256Digest,
  isEvidenceAdapterVersion,
  isEvidenceIdentifier,
} from "./evidenceIdentity.ts";

export const ADAPTER_OBSERVATION_VERSION = "schedio-adapter-observation-v1" as const;

export interface EvidenceObservationClock {
  now(): number;
}

export const serverMonotonicEvidenceClock: EvidenceObservationClock = Object.freeze({
  now: () => performance.now(),
});

export interface AdapterOperationalMetric {
  adapterId: string;
  version: string;
  implementationDigest: string;
  collectedAttempts: number;
  reusedCount: number;
  outcomes: {
    succeeded: number;
    partial: number;
    failed: number;
  };
  latencyMs: {
    p50: number | null;
    p95: number | null;
  };
  itemCount: number;
  freshness: {
    fresh: number;
    stale: number;
    unknown: number;
  };
  errors: Array<{
    code: string;
    count: number;
  }>;
}

export interface AdapterOperationalMetrics {
  unobservedSnapshotCount: number;
  adapters: AdapterOperationalMetric[];
}

const SAFE_ERROR_CODE = /^[A-Z][A-Z0-9_]{0,63}$/u;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/u;
const INVALID_ERROR_CODE = "INVALID_ERROR_CODE";

type UnknownRecord = Record<string, unknown>;

type CoverageBase = Pick<EvidenceCollectionCoverage,
  "required" | "satisfied" | "missingRequirementIds"
>;

function lexical(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: UnknownRecord, keys: readonly string[]) {
  const allowed = new Set(keys);
  return Object.keys(value).every((key) => allowed.has(key));
}

function isBoundedText(value: unknown, maxLength: number): value is string {
  return typeof value === "string"
    && value.length > 0
    && value.length <= maxLength
    && value.trim() === value
    && !CONTROL_CHARACTERS.test(value);
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

export function normalizeEvidenceErrorCode(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return typeof value === "string" && SAFE_ERROR_CODE.test(value)
    ? value
    : INVALID_ERROR_CODE;
}

function parseAdapterRef(value: unknown): EvidenceAdapterRef | undefined {
  if (!isRecord(value)
    || !hasOnlyKeys(value, ["adapterId", "version", "implementationDigest"])
    || !isEvidenceIdentifier(value.adapterId)
    || !isEvidenceAdapterVersion(value.version)
    || !isCanonicalSha256Digest(value.implementationDigest)) {
    return undefined;
  }
  return {
    adapterId: value.adapterId,
    version: value.version,
    implementationDigest: value.implementationDigest,
  };
}

function parseInputAuthority(value: unknown): EvidenceAdapterInputAuthority | undefined {
  if (!isRecord(value) || typeof value.kind !== "string") return undefined;
  if (value.kind === "caller_controlled" || value.kind === "public_resource") {
    return hasOnlyKeys(value, ["kind"]) ? { kind: value.kind } : undefined;
  }
  if (value.kind !== "server_owned"
    || !hasOnlyKeys(value, ["kind", "namespace", "publisher"])
    || !isEvidenceIdentifier(value.namespace)
    || !isBoundedText(value.publisher, 160)) {
    return undefined;
  }
  return {
    kind: "server_owned",
    namespace: value.namespace,
    publisher: value.publisher,
  };
}

function parseErrorCodeCounts(value: unknown) {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const parsed: Array<{ code: string; count: number }> = [];
  for (const entry of value) {
    if (!isRecord(entry)
      || !hasOnlyKeys(entry, ["code", "count"])
      || typeof entry.code !== "string"
      || !SAFE_ERROR_CODE.test(entry.code)
      || !isCount(entry.count)
      || entry.count === 0
      || seen.has(entry.code)) {
      return undefined;
    }
    seen.add(entry.code);
    parsed.push({ code: entry.code, count: entry.count });
  }
  return parsed.sort((left, right) => lexical(left.code, right.code));
}

function parseObservation(value: unknown): EvidenceAdapterObservation | undefined {
  if (!isRecord(value)
    || !hasOnlyKeys(value, [
      "adapterRef",
      "requirementId",
      "inputAuthority",
      "mode",
      "sourceEvidenceSnapshotId",
      "attemptCount",
      "outcome",
      "durationMs",
      "itemCount",
      "succeededItemCount",
      "failedItemCount",
      "missingItemCount",
      "freshnessCounts",
      "errorCodeCounts",
    ])) {
    return undefined;
  }
  const adapterRef = parseAdapterRef(value.adapterRef);
  const inputAuthority = parseInputAuthority(value.inputAuthority);
  const errorCodeCounts = parseErrorCodeCounts(value.errorCodeCounts);
  if (!adapterRef
    || !inputAuthority
    || !isEvidenceIdentifier(value.requirementId)
    || !(value.mode === "collected" || value.mode === "reused")
    || !(value.outcome === "succeeded" || value.outcome === "partial" || value.outcome === "failed")
    || !isCount(value.itemCount)
    || !isCount(value.succeededItemCount)
    || !isCount(value.failedItemCount)
    || !isCount(value.missingItemCount)
    || !isRecord(value.freshnessCounts)
    || !hasOnlyKeys(value.freshnessCounts, ["fresh", "stale", "unknown"])
    || !isCount(value.freshnessCounts.fresh)
    || !isCount(value.freshnessCounts.stale)
    || !isCount(value.freshnessCounts.unknown)
    || !errorCodeCounts) {
    return undefined;
  }
  if (value.succeededItemCount + value.failedItemCount + value.missingItemCount !== value.itemCount
    || value.freshnessCounts.fresh + value.freshnessCounts.stale + value.freshnessCounts.unknown !== value.itemCount
    || errorCodeCounts.reduce((sum, entry) => sum + entry.count, 0) > value.failedItemCount + value.missingItemCount) {
    return undefined;
  }
  const expectedOutcome = value.succeededItemCount === value.itemCount && value.itemCount > 0
    ? "succeeded"
    : value.succeededItemCount > 0
      ? "partial"
      : "failed";
  if (value.outcome !== expectedOutcome) return undefined;
  if (value.mode === "collected") {
    if (value.attemptCount !== 1
      || !isCount(value.durationMs)
      || value.sourceEvidenceSnapshotId !== undefined) {
      return undefined;
    }
  } else if (value.attemptCount !== 0
    || value.durationMs !== null
    || !isBoundedText(value.sourceEvidenceSnapshotId, 200)) {
    return undefined;
  }
  return {
    adapterRef,
    requirementId: value.requirementId,
    inputAuthority,
    mode: value.mode,
    ...(value.mode === "reused" ? { sourceEvidenceSnapshotId: value.sourceEvidenceSnapshotId } : {}),
    attemptCount: value.attemptCount,
    outcome: value.outcome,
    durationMs: value.durationMs,
    itemCount: value.itemCount,
    succeededItemCount: value.succeededItemCount,
    failedItemCount: value.failedItemCount,
    missingItemCount: value.missingItemCount,
    freshnessCounts: {
      fresh: value.freshnessCounts.fresh,
      stale: value.freshnessCounts.stale,
      unknown: value.freshnessCounts.unknown,
    },
    errorCodeCounts,
  };
}

function parseCoverageBase(value: unknown): CoverageBase | undefined {
  if (!isRecord(value)
    || !isCount(value.required)
    || !isCount(value.satisfied)
    || value.satisfied > value.required
    || !Array.isArray(value.missingRequirementIds)
    || value.missingRequirementIds.some((item) => !isEvidenceIdentifier(item))) {
    return undefined;
  }
  if (value.missingRequirementIds.length !== value.required - value.satisfied
    || new Set(value.missingRequirementIds).size !== value.missingRequirementIds.length) {
    return undefined;
  }
  return {
    required: value.required,
    satisfied: value.satisfied,
    missingRequirementIds: [...value.missingRequirementIds],
  };
}

function unobservedCoverage(base: CoverageBase): EvidenceCollectionCoverage {
  return { ...base, adapterObservations: [] };
}

function countCodes(items: readonly EvidenceItem[]) {
  const counts = new Map<string, number>();
  for (const item of items) {
    if (item.fetchStatus === "succeeded") continue;
    const code = normalizeEvidenceErrorCode(item.errorCode);
    if (!code) continue;
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([left], [right]) => lexical(left, right))
    .map(([code, count]) => ({ code, count }));
}

export function measuredEvidenceDurationMs(startedAt: number, completedAt: number) {
  if (!Number.isFinite(startedAt) || !Number.isFinite(completedAt) || completedAt < startedAt) {
    throw new TypeError("Evidence adapter monotonic timestamps are invalid.");
  }
  return Math.round(completedAt - startedAt);
}

export function createCollectedAdapterObservation(input: {
  adapterRef: EvidenceAdapterRef;
  requirementId: string;
  inputAuthority: EvidenceAdapterInputAuthority;
  items: readonly EvidenceItem[];
  durationMs: number;
}): EvidenceAdapterObservation {
  if (!Array.isArray(input.items) || !isCount(input.durationMs)) {
    throw new TypeError("Evidence adapter duration must be a non-negative integer.");
  }
  const succeededItemCount = input.items.filter((item) => item.fetchStatus === "succeeded").length;
  const failedItemCount = input.items.filter((item) => item.fetchStatus === "failed").length;
  const missingItemCount = input.items.length - succeededItemCount - failedItemCount;
  const outcome = succeededItemCount === input.items.length && input.items.length > 0
    ? "succeeded"
    : succeededItemCount > 0
      ? "partial"
      : "failed";
  const observation = parseObservation({
    adapterRef: { ...input.adapterRef },
    requirementId: input.requirementId,
    inputAuthority: { ...input.inputAuthority },
    mode: "collected",
    attemptCount: 1,
    outcome,
    durationMs: input.durationMs,
    itemCount: input.items.length,
    succeededItemCount,
    failedItemCount,
    missingItemCount,
    freshnessCounts: {
      fresh: input.items.filter((item) => item.freshness === "fresh").length,
      stale: input.items.filter((item) => item.freshness === "stale").length,
      unknown: input.items.filter((item) => item.freshness !== "fresh" && item.freshness !== "stale").length,
    },
    errorCodeCounts: countCodes(input.items),
  });
  if (!observation) throw new TypeError("Evidence adapter observation is invalid.");
  return observation;
}

/**
 * Internal fail-closed read adapter. Any malformed v1 entry downgrades the
 * whole snapshot to unobserved; no partially trusted metrics are emitted.
 */
export function adaptStoredEvidenceCollectionCoverage(
  coverage: unknown,
): EvidenceCollectionCoverage | undefined {
  const base = parseCoverageBase(coverage);
  if (!base || !isRecord(coverage)) return undefined;
  if (coverage.adapterObservationVersion !== ADAPTER_OBSERVATION_VERSION
    || !Array.isArray(coverage.adapterObservations)) {
    return unobservedCoverage(base);
  }
  const adapterObservations: EvidenceAdapterObservation[] = [];
  for (const entry of coverage.adapterObservations) {
    const observation = parseObservation(entry);
    if (!observation) return unobservedCoverage(base);
    adapterObservations.push(observation);
  }
  return {
    ...base,
    adapterObservationVersion: ADAPTER_OBSERVATION_VERSION,
    adapterObservations,
  };
}

export function reuseEvidenceCollectionCoverage(
  coverage: unknown,
  sourceEvidenceSnapshotId: string,
): EvidenceCollectionCoverage | undefined {
  if (!isBoundedText(sourceEvidenceSnapshotId, 200)) {
    throw new TypeError("Source evidence snapshot ID is invalid.");
  }
  const stored = adaptStoredEvidenceCollectionCoverage(coverage);
  if (!stored) return undefined;
  if (stored.adapterObservationVersion !== ADAPTER_OBSERVATION_VERSION) return stored;
  const adapterObservations = stored.adapterObservations.map((observation) => parseObservation({
    ...observation,
    mode: "reused",
    sourceEvidenceSnapshotId,
    attemptCount: 0,
    durationMs: null,
  }));
  if (adapterObservations.some((observation) => !observation)) {
    throw new TypeError("Reused evidence adapter observation is invalid.");
  }
  return {
    ...stored,
    adapterObservations: adapterObservations as EvidenceAdapterObservation[],
  };
}

function percentile(values: readonly number[], fraction: number) {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)] ?? null;
}

export function summarizeAdapterOperationalMetrics(
  coverages: readonly unknown[],
): AdapterOperationalMetrics {
  const groups = new Map<string, {
    metric: AdapterOperationalMetric;
    durations: number[];
    errors: Map<string, number>;
  }>();
  let unobservedSnapshotCount = 0;

  for (const rawCoverage of coverages) {
    const coverage = adaptStoredEvidenceCollectionCoverage(rawCoverage);
    if (!coverage || coverage.adapterObservationVersion !== ADAPTER_OBSERVATION_VERSION) {
      unobservedSnapshotCount += 1;
      continue;
    }
    for (const observation of coverage.adapterObservations) {
      const ref = observation.adapterRef;
      const key = `${ref.adapterId}\u0000${ref.version}\u0000${ref.implementationDigest}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          metric: {
            adapterId: ref.adapterId,
            version: ref.version,
            implementationDigest: ref.implementationDigest,
            collectedAttempts: 0,
            reusedCount: 0,
            outcomes: { succeeded: 0, partial: 0, failed: 0 },
            latencyMs: { p50: null, p95: null },
            itemCount: 0,
            freshness: { fresh: 0, stale: 0, unknown: 0 },
            errors: [],
          },
          durations: [],
          errors: new Map(),
        };
        groups.set(key, group);
      }
      if (observation.mode === "reused") {
        group.metric.reusedCount += 1;
        continue;
      }
      group.metric.collectedAttempts += observation.attemptCount;
      group.metric.outcomes[observation.outcome] += 1;
      group.metric.itemCount += observation.itemCount;
      group.metric.freshness.fresh += observation.freshnessCounts.fresh;
      group.metric.freshness.stale += observation.freshnessCounts.stale;
      group.metric.freshness.unknown += observation.freshnessCounts.unknown;
      if (observation.durationMs !== null) group.durations.push(observation.durationMs);
      for (const { code, count } of observation.errorCodeCounts) {
        group.errors.set(code, (group.errors.get(code) ?? 0) + count);
      }
    }
  }

  const adapters = [...groups.values()].map((group) => ({
    ...group.metric,
    latencyMs: {
      p50: percentile(group.durations, 0.5),
      p95: percentile(group.durations, 0.95),
    },
    errors: [...group.errors.entries()]
      .sort(([left], [right]) => lexical(left, right))
      .map(([code, count]) => ({ code, count })),
  })).sort((left, right) => (
    lexical(left.adapterId, right.adapterId)
    || lexical(left.version, right.version)
    || lexical(left.implementationDigest, right.implementationDigest)
  ));

  return { unobservedSnapshotCount, adapters };
}

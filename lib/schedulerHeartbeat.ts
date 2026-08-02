import type {
  SchedulerHeartbeatObservation,
  SchedulerTickCounts,
  SchedulerTickObservation,
  SchedulerTickOutcome,
  SchedulerTickRuntime,
} from "../types/platform.ts";

export const DEFAULT_SCHEDULER_FRESHNESS_SECONDS = 180;
export const MIN_SCHEDULER_FRESHNESS_SECONDS = 60;
export const MAX_SCHEDULER_FRESHNESS_SECONDS = 86_400;
export const MAX_SELF_HOST_TICK_PAST_SKEW_MS = 120_000;
export const MAX_SELF_HOST_TICK_FUTURE_SKEW_MS = 30_000;
export const MAX_SCHEDULER_TICK_COUNT = 1_000_000;

export interface SchedulerTickAttemptInput {
  scheduledAt: string;
  runtime: SchedulerTickRuntime;
  driverId: string;
}

export type SchedulerTickObservationDraft = Omit<SchedulerTickObservation, "id">;

const EMPTY_COUNTS: SchedulerTickCounts = {
  dispatched: 0,
  reconciled: 0,
  retriedDeliveries: 0,
  consumed: 0,
};

export class SchedulerTickValidationError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = "SchedulerTickValidationError";
    this.code = code;
  }
}

function canonicalInstant(value: string, code: string) {
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime()) || instant.toISOString() !== value) {
    throw new SchedulerTickValidationError(code);
  }
  return instant.getTime();
}

export function schedulerFreshnessSeconds(value: string | undefined) {
  if (value === undefined || value.trim() === "") {
    return DEFAULT_SCHEDULER_FRESHNESS_SECONDS;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return DEFAULT_SCHEDULER_FRESHNESS_SECONDS;
  return Math.min(
    MAX_SCHEDULER_FRESHNESS_SECONDS,
    Math.max(MIN_SCHEDULER_FRESHNESS_SECONDS, parsed),
  );
}

export function assertSchedulerTickIdentity(input: SchedulerTickAttemptInput) {
  canonicalInstant(input.scheduledAt, "SCHEDULER_TICK_SCHEDULED_AT_INVALID");
  if (input.runtime !== "cloudflare_scheduled" && input.runtime !== "self_host_internal") {
    throw new SchedulerTickValidationError("SCHEDULER_TICK_RUNTIME_INVALID");
  }
  if (!/^[a-z0-9][a-z0-9._:-]{0,63}$/.test(input.driverId)) {
    throw new SchedulerTickValidationError("SCHEDULER_TICK_DRIVER_INVALID");
  }
}

export function assertSelfHostSchedulerTickTime(
  input: SchedulerTickAttemptInput,
  serverNow = new Date().toISOString(),
) {
  assertSchedulerTickIdentity(input);
  if (input.runtime !== "self_host_internal") {
    throw new SchedulerTickValidationError("SCHEDULER_TICK_RUNTIME_INVALID");
  }
  const scheduledAtMs = canonicalInstant(input.scheduledAt, "SCHEDULER_TICK_SCHEDULED_AT_INVALID");
  const serverNowMs = canonicalInstant(serverNow, "SCHEDULER_TICK_SERVER_TIME_INVALID");
  const skewMs = scheduledAtMs - serverNowMs;
  if (skewMs < -MAX_SELF_HOST_TICK_PAST_SKEW_MS
    || skewMs > MAX_SELF_HOST_TICK_FUTURE_SKEW_MS) {
    throw new SchedulerTickValidationError("SCHEDULER_TICK_SCHEDULED_AT_SKEW");
  }
}

export async function executeValidatedSelfHostSchedulerTick<T>(input: {
  attempt: SchedulerTickAttemptInput;
  serverNow: string;
  execute: () => Promise<T>;
}) {
  assertSelfHostSchedulerTickTime(input.attempt, input.serverNow);
  return input.execute();
}

/** Cloudflare ScheduledController time is a trusted runtime input, not HTTP JSON. */
export function assertTrustedCloudflareSchedulerTick(input: SchedulerTickAttemptInput) {
  assertSchedulerTickIdentity(input);
  if (input.runtime !== "cloudflare_scheduled") {
    throw new SchedulerTickValidationError("SCHEDULER_TICK_RUNTIME_INVALID");
  }
}

export function assertSchedulerTickObservationDraft(draft: SchedulerTickObservationDraft) {
  assertSchedulerTickIdentity(draft);
  const scheduledAtMs = canonicalInstant(draft.scheduledAt, "SCHEDULER_TICK_SCHEDULED_AT_INVALID");
  const startedAtMs = canonicalInstant(draft.startedAt, "SCHEDULER_TICK_STARTED_AT_INVALID");
  const completedAtMs = canonicalInstant(draft.completedAt, "SCHEDULER_TICK_COMPLETED_AT_INVALID");
  if (startedAtMs > completedAtMs
    || (draft.runtime === "cloudflare_scheduled" && scheduledAtMs > completedAtMs)
    || (draft.runtime === "self_host_internal"
      && (scheduledAtMs < startedAtMs - MAX_SELF_HOST_TICK_PAST_SKEW_MS
        || scheduledAtMs > startedAtMs + MAX_SELF_HOST_TICK_FUTURE_SKEW_MS))) {
    throw new SchedulerTickValidationError("SCHEDULER_TICK_TIME_ORDER_INVALID");
  }
  const counts = [draft.dispatched, draft.reconciled, draft.retriedDeliveries, draft.consumed];
  if (counts.some((count) => !Number.isSafeInteger(count) || count < 0 || count > MAX_SCHEDULER_TICK_COUNT)) {
    throw new SchedulerTickValidationError("SCHEDULER_TICK_COUNTS_INVALID");
  }
  if ((draft.outcome === "success" && draft.errorCode !== undefined)
    || (draft.outcome === "failure" && !/^[A-Z][A-Z0-9_]{0,63}$/.test(draft.errorCode ?? ""))) {
    throw new SchedulerTickValidationError("SCHEDULER_TICK_OUTCOME_INVALID");
  }
}

export function schedulerTickErrorCode(error: unknown) {
  const candidate = error && typeof error === "object" && "code" in error
    ? String((error as { code?: unknown }).code ?? "")
    : "";
  return /^[A-Z][A-Z0-9_]{0,63}$/.test(candidate)
    ? candidate
    : "SCHEDULER_TICK_FAILED";
}

export async function executeObservedSchedulerTick(input: {
  attempt: SchedulerTickAttemptInput;
  execute: () => Promise<SchedulerTickCounts>;
  record: (draft: SchedulerTickObservationDraft) => Promise<SchedulerTickObservation>;
  onRecordFailure?: (failure: {
    outcome: SchedulerTickOutcome;
    executionErrorCode?: string;
    observationErrorCode: string;
  }) => void | Promise<void>;
  now?: () => string;
}) {
  assertSchedulerTickIdentity(input.attempt);
  const now = input.now ?? (() => new Date().toISOString());
  const startedAt = now();
  let counts = EMPTY_COUNTS;
  let outcome: SchedulerTickOutcome = "success";
  let errorCode: string | undefined;
  let executionError: unknown;
  let executionFailed = false;
  try {
    counts = await input.execute();
  } catch (error) {
    executionFailed = true;
    outcome = "failure";
    errorCode = schedulerTickErrorCode(error);
    executionError = error;
  }
  let observation: SchedulerTickObservation;
  try {
    const draft: SchedulerTickObservationDraft = {
      ...input.attempt,
      ...counts,
      startedAt,
      completedAt: now(),
      outcome,
      errorCode,
    };
    assertSchedulerTickObservationDraft(draft);
    observation = await input.record(draft);
  } catch (observationError) {
    try {
      await input.onRecordFailure?.({
        outcome,
        executionErrorCode: errorCode,
        observationErrorCode: schedulerTickErrorCode(observationError),
      });
    } catch {
      // Observation failure reporting must never replace the scheduler failure.
    }
    if (executionFailed) throw executionError;
    throw observationError;
  }
  if (executionFailed) throw executionError;
  return { counts, observation };
}

export function schedulerHeartbeatObservation(input: {
  latest?: SchedulerTickObservation;
  now: string;
  freshnessThresholdSeconds: number;
}): SchedulerHeartbeatObservation {
  if (!input.latest) {
    return {
      state: "missing",
      freshnessThresholdSeconds: input.freshnessThresholdSeconds,
    };
  }
  if (input.latest.outcome === "failure") {
    return {
      state: "failed",
      freshnessThresholdSeconds: input.freshnessThresholdSeconds,
      latest: input.latest,
    };
  }
  const ageMs = new Date(input.now).getTime() - new Date(input.latest.completedAt).getTime();
  return {
    state: ageMs > input.freshnessThresholdSeconds * 1_000 ? "stale" : "fresh",
    freshnessThresholdSeconds: input.freshnessThresholdSeconds,
    latest: input.latest,
  };
}

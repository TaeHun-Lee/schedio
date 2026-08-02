import type { RunStatus } from "@/types/automation";
import type { MissedRunPolicy } from "@/types/schedule";

export function scheduledIdempotencyKey(
  triggerVersionId: string,
  scheduledFor: string,
) {
  return `schedule:${triggerVersionId}:${new Date(scheduledFor).toISOString()}`;
}

export function scheduleDispatchDecision(
  missedRunPolicy: MissedRunPolicy,
  scheduledFor: string,
  nowIso: string,
  graceMs = 60_000,
) {
  const scheduledAt = new Date(scheduledFor).getTime();
  const now = new Date(nowIso).getTime();
  if (!Number.isFinite(scheduledAt) || !Number.isFinite(now)) {
    throw new Error("INVALID_SCHEDULE_OCCURRENCE");
  }
  const missed = now - scheduledAt > graceMs;
  return {
    action: missedRunPolicy === "skip" && missed ? "skip" as const : "execute" as const,
    // run_once is the existing coalescing policy: one run now, without replaying
    // every elapsed occurrence. catch_up advances from the exact occurrence.
    nextRunBase: missedRunPolicy === "catch_up" ? new Date(scheduledAt).toISOString() : new Date(now).toISOString(),
    missed,
  };
}

export function scheduleTriggerDispatchError(input: {
  enabled: boolean;
  triggerId: string;
  activeVersionId?: string | null;
  version?: { id: string; triggerId: string } | null;
  nextRunAt?: string | null;
}) {
  if (!input.enabled) return "SCHEDULE_TRIGGER_DISABLED" as const;
  if (
    !input.nextRunAt
    || !input.activeVersionId
    || !input.version
    || input.version.id !== input.activeVersionId
    || input.version.triggerId !== input.triggerId
  ) {
    return "SCHEDULE_TRIGGER_ACTIVE_VERSION_INVALID" as const;
  }
  return undefined;
}

export function retryBackoffMs(attempt: number) {
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new Error("INVALID_ATTEMPT");
  }
  return 2 ** (attempt - 1) * 30_000;
}

export function isLeaseExpired(
  status: RunStatus,
  leaseUntil: string | undefined,
  nowIso: string,
) {
  return status === "running"
    && Boolean(leaseUntil)
    && new Date(leaseUntil ?? 0).getTime() <= new Date(nowIso).getTime();
}

export function isTerminalRunStatus(status: RunStatus) {
  return [
    "succeeded",
    "failed",
    "review_required",
    "canceled",
  ].includes(status);
}

import type { RunStatus } from "@/types/automation";

export function scheduledIdempotencyKey(
  automationId: string,
  scheduledFor: string,
) {
  return `${automationId}:${new Date(scheduledFor).toISOString()}`;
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

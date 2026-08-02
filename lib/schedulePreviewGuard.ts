import { calculateNextRunAt } from "./schedule.ts";
import type { ScheduleTriggerPreviewGuard } from "@/types/platform";
import type { ScheduleTriggerInput } from "@/types/schedule";

type GuardOperationIdentity =
  | { operation: "create" }
  | { operation: "update"; triggerId: string; expectedRevision: number };

interface SchedulePreviewGuardValues {
  previewedAt: string;
  schedule: ScheduleTriggerInput;
  enabled: boolean;
  canonicalDraft: unknown;
}

export type SchedulePreviewGuardIssueInput = GuardOperationIdentity & SchedulePreviewGuardValues;

export type SchedulePreviewGuardVerificationInput = GuardOperationIdentity
  & Omit<SchedulePreviewGuardValues, "previewedAt">
  & {
    guard: unknown;
    evaluatedAt: string;
  };

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean" || typeof value === "number") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(",")}}`;
  }
  return JSON.stringify(null);
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function projectedNextRunAt(evaluatedAt: string, enabled: boolean, schedule: ScheduleTriggerInput) {
  return enabled ? calculateNextRunAt(evaluatedAt, schedule) : null;
}

export function issueSchedulePreviewGuard(
  input: Extract<SchedulePreviewGuardIssueInput, { operation: "create" }>,
): Promise<Extract<ScheduleTriggerPreviewGuard, { operation: "create" }>>;
export function issueSchedulePreviewGuard(
  input: Extract<SchedulePreviewGuardIssueInput, { operation: "update" }>,
): Promise<Extract<ScheduleTriggerPreviewGuard, { operation: "update" }>>;
export async function issueSchedulePreviewGuard(
  input: SchedulePreviewGuardIssueInput,
): Promise<ScheduleTriggerPreviewGuard> {
  const base = {
    contract: "schedule-trigger-preview/v1" as const,
    previewedAt: input.previewedAt,
    projectedNextRunAt: projectedNextRunAt(input.previewedAt, input.enabled, input.schedule),
    enabled: input.enabled,
    canonicalDraftDigest: await sha256(canonicalJson(input.canonicalDraft)),
  };
  return input.operation === "create"
    ? { ...base, operation: "create" }
    : {
        ...base,
        operation: "update",
        triggerId: input.triggerId,
        expectedRevision: input.expectedRevision,
      };
}

export async function schedulePreviewGuardMatches(
  input: SchedulePreviewGuardVerificationInput,
) {
  if (!input.guard || typeof input.guard !== "object" || Array.isArray(input.guard)) return false;
  const guard = input.guard as Record<string, unknown>;
  if (guard.contract !== "schedule-trigger-preview/v1"
    || guard.operation !== input.operation
    || typeof guard.enabled !== "boolean"
    || guard.enabled !== input.enabled
    || typeof guard.previewedAt !== "string"
    || guard.previewedAt.length > 64
    || !Number.isFinite(Date.parse(guard.previewedAt))
    || !(guard.projectedNextRunAt === null || (
      typeof guard.projectedNextRunAt === "string"
      && guard.projectedNextRunAt.length <= 64
      && Number.isFinite(Date.parse(guard.projectedNextRunAt))
    ))
    || typeof guard.canonicalDraftDigest !== "string"
    || !/^[a-f0-9]{64}$/.test(guard.canonicalDraftDigest)) {
    return false;
  }
  if (input.operation === "update" && (
    typeof guard.triggerId !== "string"
    || !guard.triggerId
    || guard.triggerId.length > 200
    || guard.triggerId !== input.triggerId
    || !Number.isInteger(guard.expectedRevision)
    || (guard.expectedRevision as number) < 1
    || guard.expectedRevision !== input.expectedRevision
  )) {
    return false;
  }
  const currentProjection = projectedNextRunAt(input.evaluatedAt, input.enabled, input.schedule);
  if (guard.projectedNextRunAt !== currentProjection) return false;
  return guard.canonicalDraftDigest === await sha256(canonicalJson(input.canonicalDraft));
}

import assert from "node:assert/strict";
import test from "node:test";
import {
  issueSchedulePreviewGuard,
  schedulePreviewGuardMatches,
} from "../lib/schedulePreviewGuard.ts";
import type { ScheduleTriggerInput } from "../types/schedule.ts";

const schedule: ScheduleTriggerInput = {
  label: "장 시작 전",
  scheduleKind: "daily",
  weekdays: [],
  time: "09:00",
  timezone: "UTC",
  holidayPolicy: "run",
  holidays: [],
  missedRunPolicy: "run_once",
  contextVariables: {},
};

const createDraft = {
  triggerType: "schedule" as const,
  enabled: true,
  ...schedule,
};

test("create preview guard succeeds in the same occurrence boundary and fails closed after crossing it", async () => {
  const guard = await issueSchedulePreviewGuard({
    operation: "create",
    previewedAt: "2026-07-30T08:59:59.000Z",
    schedule,
    enabled: true,
    canonicalDraft: createDraft,
  });
  assert.equal(guard.projectedNextRunAt, "2026-07-30T09:00:00.000Z");
  assert.equal(await schedulePreviewGuardMatches({
    guard,
    operation: "create",
    evaluatedAt: "2026-07-30T08:59:59.999Z",
    schedule,
    enabled: true,
    canonicalDraft: createDraft,
  }), true);
  assert.equal(await schedulePreviewGuardMatches({
    guard,
    operation: "create",
    evaluatedAt: "2026-07-30T09:00:00.000Z",
    schedule,
    enabled: true,
    canonicalDraft: createDraft,
  }), false);
});

test("update preview guard binds revision identity and boundary while disabled schedules remain exactly null", async () => {
  const updateDraft = {
    triggerId: "trigger-1",
    expectedRevision: 7,
    enabled: true,
    ...schedule,
  };
  const guard = await issueSchedulePreviewGuard({
    operation: "update",
    triggerId: "trigger-1",
    expectedRevision: 7,
    previewedAt: "2026-07-30T08:59:59.000Z",
    schedule,
    enabled: true,
    canonicalDraft: updateDraft,
  });
  assert.equal(await schedulePreviewGuardMatches({
    guard,
    operation: "update",
    triggerId: "trigger-1",
    expectedRevision: 7,
    evaluatedAt: "2026-07-30T08:59:59.500Z",
    schedule,
    enabled: true,
    canonicalDraft: updateDraft,
  }), true);
  assert.equal(await schedulePreviewGuardMatches({
    guard,
    operation: "update",
    triggerId: "trigger-1",
    expectedRevision: 8,
    evaluatedAt: "2026-07-30T08:59:59.500Z",
    schedule,
    enabled: true,
    canonicalDraft: updateDraft,
  }), false);

  const disabledDraft = { ...createDraft, enabled: false };
  const disabledGuard = await issueSchedulePreviewGuard({
    operation: "create",
    previewedAt: "2026-07-30T08:59:59.000Z",
    schedule,
    enabled: false,
    canonicalDraft: disabledDraft,
  });
  assert.equal(disabledGuard.projectedNextRunAt, null);
  assert.equal(await schedulePreviewGuardMatches({
    guard: disabledGuard,
    operation: "create",
    evaluatedAt: "2027-07-30T09:00:00.000Z",
    schedule,
    enabled: false,
    canonicalDraft: disabledDraft,
  }), true);
});

test("untrusted malformed guards never throw and always fail closed", async () => {
  const malformed = [
    null,
    [],
    {},
    { contract: "schedule-trigger-preview/v1", operation: "create", previewedAt: 1 },
    {
      contract: "schedule-trigger-preview/v1",
      operation: "create",
      previewedAt: "2026-07-30T08:59:59.000Z",
      projectedNextRunAt: "not-a-date",
      enabled: true,
      canonicalDraftDigest: "a".repeat(65_536),
    },
    {
      contract: "schedule-trigger-preview/v1",
      operation: "update",
      previewedAt: "2026-07-30T08:59:59.000Z",
      projectedNextRunAt: "2026-07-30T09:00:00.000Z",
      enabled: true,
      triggerId: "x".repeat(201),
      expectedRevision: Number.NaN,
      canonicalDraftDigest: "0".repeat(64),
    },
  ];
  for (const guard of malformed) {
    await assert.doesNotReject(async () => {
      assert.equal(await schedulePreviewGuardMatches({
        guard,
        operation: "create",
        evaluatedAt: "2026-07-30T08:59:59.500Z",
        schedule,
        enabled: true,
        canonicalDraft: createDraft,
      }), false);
    });
  }
});

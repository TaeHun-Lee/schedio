import assert from "node:assert/strict";
import test from "node:test";
import {
  isLeaseExpired,
  isTerminalRunStatus,
  retryBackoffMs,
  scheduleDispatchDecision,
  scheduleTriggerDispatchError,
  scheduledIdempotencyKey,
} from "../lib/executionReliability.ts";

test("예약 실행 키는 trigger version과 정규화된 occurrence 시각에 대해 결정적이다", () => {
  const first = scheduledIdempotencyKey(
    "schedule-version-1",
    "2026-07-25T09:00:00+09:00",
  );
  const second = scheduledIdempotencyKey(
    "schedule-version-1",
    "2026-07-25T00:00:00.000Z",
  );
  assert.equal(first, second);
  assert.notEqual(
    first,
    scheduledIdempotencyKey("schedule-version-2", "2026-07-25T00:00:00.000Z"),
  );
  assert.equal(first, "schedule:schedule-version-1:2026-07-25T00:00:00.000Z");
});

test("missed policy는 skip, coalescing run_once, catch_up 전진 기준을 결정한다", () => {
  const scheduledFor = "2026-07-25T00:00:00.000Z";
  const now = "2026-07-25T00:05:00.000Z";
  assert.deepEqual(scheduleDispatchDecision("skip", scheduledFor, now), {
    action: "skip",
    nextRunBase: now,
    missed: true,
  });
  assert.deepEqual(scheduleDispatchDecision("run_once", scheduledFor, now), {
    action: "execute",
    nextRunBase: now,
    missed: true,
  });
  assert.deepEqual(scheduleDispatchDecision("catch_up", scheduledFor, now), {
    action: "execute",
    nextRunBase: scheduledFor,
    missed: true,
  });
  assert.throws(
    () => scheduleDispatchDecision("run_once", "invalid", now),
    /INVALID_SCHEDULE_OCCURRENCE/,
  );
});

test("disabled와 stale active pointer schedule trigger는 fail closed다", () => {
  const base = {
    enabled: true,
    triggerId: "trigger-1",
    activeVersionId: "version-1",
    version: { id: "version-1", triggerId: "trigger-1" },
    nextRunAt: "2026-07-25T00:00:00.000Z",
  };
  assert.equal(scheduleTriggerDispatchError(base), undefined);
  assert.equal(
    scheduleTriggerDispatchError({ ...base, enabled: false }),
    "SCHEDULE_TRIGGER_DISABLED",
  );
  assert.equal(
    scheduleTriggerDispatchError({
      ...base,
      version: { id: "version-2", triggerId: "trigger-2" },
    }),
    "SCHEDULE_TRIGGER_ACTIVE_VERSION_INVALID",
  );
});

test("재시도 지수 백오프는 30초, 60초, 120초다", () => {
  assert.equal(retryBackoffMs(1), 30_000);
  assert.equal(retryBackoffMs(2), 60_000);
  assert.equal(retryBackoffMs(3), 120_000);
  assert.throws(() => retryBackoffMs(0), /INVALID_ATTEMPT/);
});

test("실행 lease 만료와 종료 상태를 명시적으로 판정한다", () => {
  assert.equal(
    isLeaseExpired(
      "running",
      "2026-07-25T00:00:00.000Z",
      "2026-07-25T00:00:01.000Z",
    ),
    true,
  );
  assert.equal(
    isLeaseExpired(
      "queued",
      "2026-07-25T00:00:00.000Z",
      "2026-07-25T00:00:01.000Z",
    ),
    false,
  );
  assert.equal(isTerminalRunStatus("review_required"), true);
  assert.equal(isTerminalRunStatus("running"), false);
});

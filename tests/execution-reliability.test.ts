import assert from "node:assert/strict";
import test from "node:test";
import {
  isLeaseExpired,
  isTerminalRunStatus,
  retryBackoffMs,
  scheduledIdempotencyKey,
} from "../lib/executionReliability.ts";

test("예약 실행 키는 자동화와 정규화된 예약 시각에 대해 결정적이다", () => {
  const first = scheduledIdempotencyKey(
    "automation-1",
    "2026-07-25T09:00:00+09:00",
  );
  const second = scheduledIdempotencyKey(
    "automation-1",
    "2026-07-25T00:00:00.000Z",
  );
  assert.equal(first, second);
  assert.notEqual(
    first,
    scheduledIdempotencyKey("automation-2", "2026-07-25T00:00:00.000Z"),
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

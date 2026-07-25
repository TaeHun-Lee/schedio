import assert from "node:assert/strict";
import test from "node:test";
import { calculateNextRunAt } from "../lib/schedule.ts";

test("평일, 휴일 제외와 월말을 현지 날짜 기준으로 계산한다", () => {
  assert.equal(
    calculateNextRunAt("2026-07-24T00:01:00.000Z", {
      scheduleKind: "weekdays",
      time: "09:00",
      timezone: "Asia/Seoul",
    }),
    "2026-07-27T00:00:00.000Z",
  );
  assert.equal(
    calculateNextRunAt("2026-07-24T00:01:00.000Z", {
      scheduleKind: "weekdays",
      time: "09:00",
      timezone: "Asia/Seoul",
      holidayPolicy: "skip",
      holidays: ["2026-07-27"],
    }),
    "2026-07-28T00:00:00.000Z",
  );
  assert.equal(
    calculateNextRunAt("2026-07-25T00:00:00.000Z", {
      scheduleKind: "monthly_last_day",
      time: "09:00",
      timezone: "Asia/Seoul",
    }),
    "2026-07-31T00:00:00.000Z",
  );
});

test("DST spring gap은 첫 유효 분으로 이동한다", () => {
  assert.equal(
    calculateNextRunAt("2026-03-07T12:00:00.000Z", {
      scheduleKind: "daily",
      time: "02:30",
      timezone: "America/New_York",
    }),
    "2026-03-08T07:00:00.000Z",
  );
});

test("DST fall 중복 시각은 현재 시각 이후 가장 이른 인스턴스를 선택한다", () => {
  const definition = {
    scheduleKind: "daily" as const,
    time: "01:30",
    timezone: "America/New_York",
  };
  assert.equal(
    calculateNextRunAt("2026-11-01T04:00:00.000Z", definition),
    "2026-11-01T05:30:00.000Z",
  );
  assert.equal(
    calculateNextRunAt("2026-11-01T05:45:00.000Z", definition),
    "2026-11-01T06:30:00.000Z",
  );
});

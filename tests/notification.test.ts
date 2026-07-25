import assert from "node:assert/strict";
import test from "node:test";
import { notifyBestEffort } from "../lib/server/notificationService.ts";

const notification = {
  automationId: "automation-1",
  runId: "run-1",
  status: "succeeded" as const,
  title: "Morning Briefing",
};

test("외부 알림 실패가 실행 결과 흐름으로 전파되지 않는다", async () => {
  const result = await notifyBestEffort(notification, {
    async send() {
      throw new Error("adapter unavailable");
    },
  });
  assert.deepEqual(result, {
    delivered: false,
    reason: "delivery_failed",
  });
});

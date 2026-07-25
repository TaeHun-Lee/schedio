import assert from "node:assert";
import { describe, test } from "node:test";
import { createId } from "../lib/server/workspaceRepository";
import { generateIdempotencyKey } from "../lib/server/cronDispatcher";

// Mock DB for testing pre-filter logic
interface MockExecutionRun {
  id: string;
  automationId: string;
  scheduledFor: string;
  createdAt: string;
}

const MOCK_EXECUTION_RUNS: MockExecutionRun[] = [
  {
    id: "existing-run-1",
    automationId: "test-automation",
    scheduledFor: "2026-07-25T09:00:00Z",
    createdAt: new Date("2026-07-24T10:00:00Z").toISOString(),
  },
  {
    id: "existing-run-2",
    automationId: "test-automation",
    scheduledFor: "2026-07-25T09:00:00Z",
    createdAt: new Date("2026-07-23T10:00:00Z").toISOString(),
  },
];

function findUniqueByAutomationAndScheduledFor(
  automationId: string,
  scheduledFor: string
): MockExecutionRun[] {
  const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  return MOCK_EXECUTION_RUNS.filter(
    (run) =>
      run.automationId === automationId &&
      run.scheduledFor === scheduledFor &&
      run.createdAt >= twentyFourHoursAgo
  );
}

describe("Loop 5: 예약 실행 중복 방지", () => {
  describe("createId 고유성", () => {
    test("createId는 호출할 때마다 다른 UUID를 반환한다", () => {
      const ids = new Set<string>();
      for (let i = 0; i < 10; i++) {
        const id = createId("test-");
        assert.ok(id.startsWith("test-"), `ID가 prefix로 시작하지 않습니다: ${id}`);
        assert.ok(id.length > 5, `ID가 너무 짧습니다: ${id}`);
        assert.ok(!ids.has(id), `중복 ID 발견: ${id}`);
        ids.add(id);
      }
    });
  });

  describe("generateIdempotencyKey 일관성", () => {
    test("같은 automationId와 scheduledFor에 대해 일관된 키를 생성한다", () => {
      const key1 = generateIdempotencyKey("automation-1", "2026-07-25T09:00:00Z");
      const key2 = generateIdempotencyKey("automation-1", "2026-07-25T09:00:00Z");
      assert.strictEqual(key1, key2, "같은 입력에 대해 다른 키가 생성되었습니다");
    });

    test("다른 automationId에 대해 다른 키를 생성한다", () => {
      const key1 = generateIdempotencyKey("automation-1", "2026-07-25T09:00:00Z");
      const key2 = generateIdempotencyKey("automation-2", "2026-07-25T09:00:00Z");
      assert.notStrictEqual(key1, key2, "다른 automationId에 대해 같은 키가 생성되었습니다");
    });

    test("다른 scheduledFor에 대해 다른 키를 생성한다", () => {
      const key1 = generateIdempotencyKey("automation-1", "2026-07-25T09:00:00Z");
      const key2 = generateIdempotencyKey("automation-1", "2026-07-25T10:00:00Z");
      assert.notStrictEqual(key1, key2, "다른 scheduledFor에 대해 같은 키가 생성되었습니다");
    });
  });

  describe("사전 필터 로직", () => {
    test("24시간 이내의 중복 실행을 감지한다", () => {
      const recentRuns = findUniqueByAutomationAndScheduledFor(
        "test-automation",
        "2026-07-25T09:00:00Z"
      );
      assert.strictEqual(
        recentRuns.length,
        1,
        "24시간 이내의 중복 실행은 1개여야 합니다"
      );
    });

    test("24시간 이전의 실행은 중복으로 간주하지 않는다", () => {
      const recentRuns = findUniqueByAutomationAndScheduledFor(
        "test-automation",
        "2026-07-25T09:00:00Z"
      );
      const twoDaysAgo = new Date("2026-07-23T10:00:00Z");
      for (const run of recentRuns) {
        assert.ok(
          new Date(run.createdAt) > twoDaysAgo,
          "24시간 이전 실행은 필터링되어야 합니다"
        );
      }
    });
  });
});

import { and, eq, lte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { automations, executionRuns } from "@/db/schema";
import { createId } from "@/lib/server/workspaceRepository";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** @see SCHEDIO_CORE_DESIGN.md §3.2, §12.4 */
export interface ScheduledRunInput {
  automationId: string;
  scheduledFor: string;      // "2025-07-25T09:00:00Z"
  nextRunAt: string;
  trigger: "scheduled";
  promptVersion: number;
  memoryVersion: number;
  compiledPrompt: string;
}

export interface DispatchResult {
  automationId: string;
  scheduledFor: string;
  idempotencyKey: string;
  runId: string;
  status: "created" | "duplicate_skipped";
  nextRunAt: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** §9.2, §12.4: idempotencyKey = ${automationId}_${scheduledFor:YYYY-MM-DDTHH:mm:ssZ} */
export function generateIdempotencyKey(automationId: string, scheduledFor: string): string {
  const d = new Date(scheduledFor);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${automationId}_${y}-${m}-${day}T${hh}:${mm}:${ss}Z`;
}

/** §3.1: scheduleLabel → nextRunAt 계산 (문서 명세 그대로 구현) */
export function calculateNextRunAt(
  lastRunAt: string,
  scheduleLabel: string,
  time: string,
  timeZone: string,
): string {
  const [tH, tM] = time.split(":").map(Number);
  const then = new Date(lastRunAt);
  switch (scheduleLabel) {
    case "매일": {
      then.setUTCHours(tH, tM, 0, 0);
      return new Date(then.getTime() + 86_400_000).toISOString();
    }
    case "매일 · 평일": {
      if (new Date(lastRunAt).getUTCDay() < 5) {
        then.setUTCHours(tH, tM, 0, 0);
        return new Date(then.getTime() + 86_400_000).toISOString();
      }
      // 주말 → 다음 월요일 09:00
      then.setUTCDate(then.getUTCDate() + ((8 - then.getUTCDay()) % 7 || 7));
      then.setUTCHours(9, 0, 0, 0);
      return then.toISOString();
    }
    case "매주 · 월요일": {
      const daysUntilMon =
        then.getUTCDay() === 1
          ? 7
          : ((8 - then.getUTCDay()) % 7) || 7;
      then.setUTCDate(then.getUTCDate() + daysUntilMon);
      then.setUTCHours(9, 0, 0, 0);
      return then.toISOString();
    }
    case "매주 · 금요일": {
      const daysUntilFri =
        then.getUTCDay() === 5
          ? 7
          : ((12 - then.getUTCDay()) % 7) || 7;
      then.setUTCDate(then.getUTCDate() + daysUntilFri);
      then.setUTCHours(9, 0, 0, 0);
      return then.toISOString();
    }
    default:
      throw new Error(`지원하지 않는 scheduleLabel: "${scheduleLabel}"`);
  }
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** §3.2, §12.4: nextRunAt <= CURRENT_TIMESTAMP 인 활성 자동화 일괄 조회 */
export async function getDueAutomations(): Promise<
  Array<{
    id: string;
    scheduleLabel: string;
    time: string;
    timezone: string;
    promptVersion: number;
    memoryVersion: number;
    nextRunAt: string;
  }>
> {
  const db = getDb();
  // §9.2: nextRunAt <= CURRENT_TIMESTAMP  (문자열 비교로 ISO-8601 정렬 보장)
  return db
    .select({
      id: automations.id,
      scheduleLabel: automations.scheduleLabel,
      time: automations.time,
      timezone: automations.timezone,
      promptVersion: automations.promptVersion,
      memoryVersion: automations.memoryVersion,
      nextRunAt: automations.nextRunAt,
    })
    .from(automations)
    .where(and(eq(automations.status, "active"), lte(automations.nextRunAt, sql`CURRENT_TIMESTAMP`)))
    .limit(50);
}

// ---------------------------------------------------------------------------
// Dispatch
// ---------------------------------------------------------------------------

/** §12.4: 스케줄드 실행 생성 (idempotencyKey 기반 중복 방지 포함) */
export async function createScheduledRun(input: ScheduledRunInput): Promise<DispatchResult> {
  const idempotencyKey = generateIdempotencyKey(input.automationId, input.scheduledFor);
  const runId = createId("run-scheduled");

  const db = getDb();
  try {
    // §3.2: status="queued", trigger="scheduled"
    await db.insert(executionRuns).values({
      id: runId,
      automationId: input.automationId,
      trigger: "scheduled" as const,
      status: "queued" as const,
      promptVersion: input.promptVersion,
      memoryVersion: input.memoryVersion,
      parentRunId: null,
      idempotencyKey,
      compiledPrompt: input.compiledPrompt,
      scheduledFor: input.scheduledFor,
      startedAt: null,
      completedAt: null,
      durationMs: null,
      provider: null,
      model: null,
      errorCode: null,
      errorMessage: null,
    });

    return { automationId: input.automationId, scheduledFor: input.scheduledFor, idempotencyKey, runId, status: "created", nextRunAt: input.nextRunAt };
  } catch (e) {
    const err = e as Record<string, unknown>;
    const code = (err.code as string) ?? (err.constraint as string) ?? (err.detail as string) ?? "";
    if (code.toLowerCase().includes("unique") || code.toLowerCase().includes("duplicate")) {
      return { automationId: input.automationId, scheduledFor: input.scheduledFor, idempotencyKey, runId: "", status: "duplicate_skipped", nextRunAt: input.nextRunAt };
    }
    throw e;
  }
}

/** §12.4: Due 자동화 전체에 대해 스케줄드 실행 생성 (디스패처 핵심) */
export async function dispatchDueAutomations(): Promise<DispatchResult[]> {
  const due = await getDueAutomations();
  const results: DispatchResult[] = [];

  for (const automation of due) {
    const scheduledFor = automation.nextRunAt;
    const idempotencyKey = generateIdempotencyKey(automation.id, scheduledFor);

    // 루프 5: 이미 동일한 idempotencyKey 가 존재하면 건너뛰기 (중복 방지)
    const dbForCheck = getDb();
    const existingRun = await dbForCheck
      .select({ id: executionRuns.id })
      .from(executionRuns)
      .where(eq(executionRuns.idempotencyKey, idempotencyKey))
      .limit(1);
    if (existingRun.length > 0) {
      results.push({
        automationId: automation.id,
        scheduledFor,
        idempotencyKey,
        runId: "",
        status: "duplicate_skipped",
        nextRunAt: "",
      });
      continue;
    }

    const input: ScheduledRunInput = {
      automationId: automation.id,
      scheduledFor,
      nextRunAt: "",
      trigger: "scheduled",
      promptVersion: automation.promptVersion,
      memoryVersion: automation.memoryVersion,
      compiledPrompt: `Prompt v${automation.promptVersion} · Memory v${automation.memoryVersion}`,
    };
    const result = await createScheduledRun(input);
    results.push(result);

    // §12.4: nextRunAt 갱신 (scheduleLabel 기반)
    result.nextRunAt = calculateNextRunAt(scheduledFor, automation.scheduleLabel, automation.time, automation.timezone);
    await getDb()
      .update(automations)
      .set({ nextRunAt: result.nextRunAt })
      .where(eq(automations.id, automation.id));
  }

  return results;
}
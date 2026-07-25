import { and, desc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { calculateNextRunAt, createScheduledRun } from "@/lib/server/cronDispatcher";
import { automations, memoryEvents, memoryItems, memorySnapshots, promptVersions, userUpdates } from "@/db/schema";
import { compilePrompt } from "@/lib/promptCompiler";
import { createId } from "@/lib/server/workspaceRepository";
import type { Automation, MemoryItem, MemorySnapshot, PromptVersion, UserUpdate } from "@/types/automation";
import { MemoryStatus } from "@/types/automation";

export interface CreateAutomationRequest {
  name: string;
  description?: string;
  scheduleLabel: string;
  time: string;
  timezone: string;
  owner: string;
  model: string;
  initialPromptInstruction: string;
  initialOutputInstruction: string;
  initialMemoryItems?: Array<{ subject: string; status: MemoryStatus; priority?: number; note?: string }>;
}

export interface CreateAutomationResponse {
  automation: Automation;
  promptVersion: PromptVersion;
  promptVersions: PromptVersion[];
  memoryItems: MemoryItem[];
  memorySnapshots: MemorySnapshot[];
  runs: unknown[];
  memoryEvents: unknown[];
  userUpdates: UserUpdate[];
  compiledPrompt: string;
}

const DEFAULT_MODEL = "gpt-5.6-sol";
const DEFAULT_TIMEZONE = "Asia/Seoul";
const DEFAULT_SCHEDULE_LABEL = "매일";

function mapAutomation(row: typeof automations.$inferSelect): Automation {
  return {
    id: row.id, name: row.name, description: row.description, scheduleLabel: row.scheduleLabel,
    time: row.time, timezone: row.timezone, owner: row.owner, model: row.model,
    status: row.status, promptVersion: row.promptVersion, memoryVersion: row.memoryVersion,
    nextRunAt: row.nextRunAt,
  };
}

function mapPromptVersion(row: typeof promptVersions.$inferSelect) {
  return {
    id: row.id, automationId: row.automationId, version: row.version,
    instruction: row.instruction, outputInstruction: row.outputInstruction,
    changeReason: row.changeReason ?? undefined, previousVersionId: row.previousVersionId ?? undefined,
    createdBy: row.createdBy, createdAt: row.createdAt,
  };
}

function mapMemoryItem(row: typeof memoryItems.$inferSelect): MemoryItem {
  return {
    id: row.id, automationId: row.automationId, subject: row.subject, status: row.status,
    note: row.note ?? undefined, priority: row.priority, sourceRunId: row.sourceRunId ?? undefined,
    updatedBy: row.updatedBy, updatedAt: row.updatedAt,
  };
}

function mapMemorySnapshot(row: typeof memorySnapshots.$inferSelect): MemorySnapshot {
  return { id: row.id, automationId: row.automationId, version: row.version, items: row.itemsJson, createdAt: row.createdAt };
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as CreateAutomationRequest;
    const name = body.name.trim();
    const description = (body.description ?? "").trim();
    const scheduleLabel = body.scheduleLabel.trim() || DEFAULT_SCHEDULE_LABEL;
    const time = body.time.trim();
    const timezone = body.timezone.trim() || DEFAULT_TIMEZONE;
    const owner = body.owner.trim();
    const model = body.model.trim() || DEFAULT_MODEL;
    const initialPromptInstruction = body.initialPromptInstruction.trim();
    const initialOutputInstruction = body.initialOutputInstruction.trim();
    const initialMemoryItems = (body.initialMemoryItems ?? []) as Array<{ subject: string; status: MemoryStatus; priority?: number; note?: string }>;

    if (!name) return Response.json({ error: "자동화 이름이 필요합니다" }, { status: 400 });
    if (!time) return Response.json({ error: "실행 시간이 필요합니다" }, { status: 400 });
    if (!initialPromptInstruction) return Response.json({ error: "기본 프롬프트 지침이 필요합니다" }, { status: 400 });
    if (!initialOutputInstruction) return Response.json({ error: "출력 계약 지침이 필요합니다" }, { status: 400 });
    if (initialMemoryItems.length > 0) {
      const subjects = new Set(initialMemoryItems.map((item) => item.subject.trim().toLowerCase()));
      if (subjects.size !== initialMemoryItems.length) {
        return Response.json({ error: "초기 메모리 항목의 주제가 중복됩니다" }, { status: 400 });
      }
    }

    const now = new Date().toISOString();
    const automationId = createId("automation");
    const promptVersionId = createId("prompt-version");
    const memoryVersion = 1;
    const promptVersion = 1;
    const db = getDb();

    // 🔧 Loop 2: 예약 실행 디스패처 - 첫 번째 실행 시간 계산
    const initialNextRunAt = calculateNextRunAt(new Date(0).toISOString(), scheduleLabel, time, timezone);

    // 모든 메모리 항목의 ID를 사전에 생성
    const allMemoryItemIds = initialMemoryItems.length > 0
      ? initialMemoryItems.map(() => createId("memory-item"))
      : [createId("memory-item")];

    // 메모리 항목 값 구성 (D1 INSERT용)
    const memoryItemValues: Array<typeof memoryItems.$inferInsert> = (initialMemoryItems.length > 0
      ? initialMemoryItems
      : [{ subject: "모니터링 시작", status: "tracking" as const, priority: 50, note: undefined }]
    ).map((item, idx) => ({
      id: allMemoryItemIds[idx]!,
      automationId,
      subject: item.subject.trim(),
      status: item.status,
      note: item.note?.trim() ?? null,
      priority: item.priority ?? 50,
      sourceRunId: null,
      updatedBy: "user" as const,
      updatedAt: now,
    }));

    // 응답용 MemoryItem[] (note와 sourceRunId는 null을 undefined로 변환, priority는 기본값 보장)
    const effectiveMemoryItems: MemoryItem[] = memoryItemValues.map((item) => ({
      id: item.id, automationId: item.automationId, subject: item.subject, status: item.status,
      note: item.note ?? undefined, priority: item.priority ?? 50, sourceRunId: item.sourceRunId ?? undefined,
      updatedBy: item.updatedBy, updatedAt: item.updatedAt!,
    }));

    // 🔧 FIX: `memorySnapshotId` 를 `db.transaction` 블록 **외부**에서 선언
    const memorySnapshotId = createId("memory-snapshot");

    // 1단계: 자동화, 프롬프트 버전, 메모리 항목, 메모리 스냅샷 삽입 (D1 트랜잭션)
    await db.transaction(async (tx) => {
      await tx.insert(automations).values({
        id: automationId, name, description: description || "", scheduleLabel, time, timezone,
        owner, model, status: "active" as const, promptVersion, memoryVersion,
        nextRunAt: initialNextRunAt, // ✅ Loop 2: Correctly calculated initial next run
        createdAt: now, updatedAt: now,
      });

      await tx.insert(promptVersions).values({
        id: promptVersionId, automationId, version: promptVersion,
        instruction: initialPromptInstruction, outputInstruction: initialOutputInstruction,
        changeReason: "초기 프롬프트 생성", createdBy: "user" as const, createdAt: now,
      });

      await tx.insert(memoryItems).values(memoryItemValues);

      await tx.insert(memorySnapshots).values({
        id: memorySnapshotId, automationId, version: memoryVersion, itemsJson: effectiveMemoryItems, createdAt: now,
      });
    });

    // 2단계: 조회 및 응답 구성
    const automationRows = await db.select().from(automations).where(eq(automations.id, automationId)).limit(1);
    const automationRow = automationRows[0];
    if (!automationRow) return Response.json({ error: "자동화 생성 후 조회에 실패했습니다" }, { status: 500 });

    const automation = mapAutomation(automationRow);

    const promptRows = await db.select().from(promptVersions).where(eq(promptVersions.automationId, automationId)).orderBy(desc(promptVersions.version));
    const promptRow = promptRows.find((p) => p.version === automation.promptVersion) ?? promptRows[0];
    if (!promptRow) return Response.json({ error: "프롬프트 버전 조회에 실패했습니다" }, { status: 500 });

    const memoryRows = await db.select().from(memoryItems).where(eq(memoryItems.automationId, automationId)).orderBy(desc(memoryItems.priority), memoryItems.subject);
    const mappedMemoryItems: MemoryItem[] = memoryRows.map((row) => ({
      id: row.id, automationId: row.automationId, subject: row.subject, status: row.status,
      note: row.note ?? undefined, priority: row.priority, sourceRunId: row.sourceRunId ?? undefined,
      updatedBy: row.updatedBy, updatedAt: row.updatedAt,
    }));

    const initialCompiledPrompt = compilePrompt({
      automation,
      promptVersion: mapPromptVersion(promptRow),
      memoryItems: mappedMemoryItems,
    });

    // 🔧 Loop 2: 최초 스케줄드 실행 등록
    await createScheduledRun({
      automationId,
      scheduledFor: initialNextRunAt,
      nextRunAt: initialNextRunAt,
      trigger: "scheduled" as const,
      promptVersion: 1,
      memoryVersion: 1,
      compiledPrompt: initialCompiledPrompt,
    });

    return Response.json({
      automation, promptVersion: mapPromptVersion(promptRow), promptVersions: promptRows.map(mapPromptVersion),
      memoryItems: mappedMemoryItems,
      memorySnapshots: [mapMemorySnapshot({ id: memorySnapshotId, automationId, version: memoryVersion, itemsJson: effectiveMemoryItems, createdAt: now })],
      runs: [], memoryEvents: [], userUpdates: [], compiledPrompt: initialCompiledPrompt,
    }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "자동화 생성에 실패했습니다";
    console.error("Automation creation error:", error);
    return Response.json({ error: message }, { status: 500 });
  }
}

import { and, desc, eq, inArray } from "drizzle-orm";
import { getD1, getDb } from "@/db";
import {
  automations,
  automationTriggers,
  deliveryAttempts,
  deliveryTargets,
  evaluationRuns,
  evaluationSuites,
  memoryMutationProposals,
  scheduleTriggerDefinitionVersions,
} from "@/db/schema";
import type { RequestActor } from "@/lib/server/auth";
import type { JsonValue } from "@/types/domain";
import { assertSafePublicUrl } from "@/lib/evidenceFabric";
import { calculateNextRunAt, scheduleLabelFor } from "@/lib/schedule";
import {
  compilePromptContract,
  fingerprintPromptCompilerInput,
  PROMPT_COMPILER_VERSION,
} from "@/lib/promptCompiler";
import { canonicalPromptJson, snapshotPromptData } from "@/lib/promptSerialization";
import { issueSchedulePreviewGuard, schedulePreviewGuardMatches } from "@/lib/schedulePreviewGuard";
import { scheduleTriggerCapacityPredicateSql } from "@/lib/scheduleTriggerCapacity";
import { AppError } from "@/lib/server/errors";
import { sanitizeCallerVariables } from "@/lib/server/inputAdapters";
import { mapMemoryMutationProposal } from "@/lib/server/memoryKernelRepository";
import { assertOwnedAutomation } from "@/lib/server/schedioRepository";
import { validateScheduleTriggerInput } from "@/lib/server/validation";
import type {
  ApprovalInboxItem,
  CreateTriggerInput,
  DeliveryAttempt,
  DeliveryTarget,
  ScheduleTriggerCreateDraft,
  ScheduleTriggerDefinitionVersion,
  ScheduleTriggerMutationPreview,
  ScheduleTriggerPreviewInput,
  ScheduleTriggerPreviewState,
  TriggerDefinition,
  UpdateTriggerInput,
  EvaluationFixture,
  EvaluationRun,
  EvaluationSuite,
} from "@/types/platform";
import type { PromptCompilerInputContract } from "@/types/automation";

function platformId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function mapEvaluationSuite(row: typeof evaluationSuites.$inferSelect): EvaluationSuite {
  return {
    id: row.id,
    automationId: row.automationId,
    name: row.name,
    version: row.version,
    fixtures: row.fixturesJson,
    createdById: row.createdById,
    createdAt: row.createdAt,
  };
}

function mapEvaluationRun(row: typeof evaluationRuns.$inferSelect): EvaluationRun {
  return {
    id: row.id,
    suiteId: row.suiteId,
    status: row.status,
    evaluatorVersion: row.evaluatorVersion,
    model: row.model,
    promptVersion: row.promptVersion,
    results: row.resultsJson,
    regressionCount: row.regressionCount,
    startedAt: row.startedAt,
    completedAt: row.completedAt ?? undefined,
  };
}

export async function listEvaluationHarness(actor: RequestActor, automationId: string) {
  await assertOwnedAutomation(actor, automationId);
  const suites = await getDb().select().from(evaluationSuites)
    .where(eq(evaluationSuites.automationId, automationId))
    .orderBy(desc(evaluationSuites.createdAt));
  const suiteIds = suites.map((suite) => suite.id);
  const runs = suiteIds.length
    ? await getDb().select().from(evaluationRuns)
        .where(inArray(evaluationRuns.suiteId, suiteIds))
        .orderBy(desc(evaluationRuns.startedAt)).limit(100)
    : [];
  return { suites: suites.map(mapEvaluationSuite), runs: runs.map(mapEvaluationRun) };
}

export async function createEvaluationSuite(actor: RequestActor, automationId: string, input: {
  name: string;
  fixtures: EvaluationFixture[];
}) {
  await assertOwnedAutomation(actor, automationId);
  const name = input.name?.trim();
  if (!name || name.length > 120) throw new AppError("VALIDATION_ERROR", "평가 suite 이름은 1~120자여야 합니다.", 400);
  if (!Array.isArray(input.fixtures) || !input.fixtures.length || input.fixtures.length > 20) {
    throw new AppError("VALIDATION_ERROR", "평가 fixture는 1~20개여야 합니다.", 400);
  }
  const fixtures = input.fixtures.map((fixture) => {
    if (!/^[A-Za-z0-9._-]{1,80}$/.test(fixture.id) || !fixture.name?.trim()) {
      throw new AppError("VALIDATION_ERROR", "평가 fixture가 올바르지 않습니다.", 400);
    }
    return {
      ...fixture,
      variables: sanitizeCallerVariables(fixture.variables),
    };
  });
  const previous = await getDb().select().from(evaluationSuites).where(and(
    eq(evaluationSuites.automationId, automationId),
    eq(evaluationSuites.name, name),
  )).orderBy(desc(evaluationSuites.version)).limit(1);
  const id = platformId("evaluation-suite");
  await getDb().insert(evaluationSuites).values({
    id,
    automationId,
    name,
    version: (previous[0]?.version ?? 0) + 1,
    fixturesJson: fixtures,
    createdById: actor.ownerId,
    createdAt: new Date().toISOString(),
  });
  const rows = await getDb().select().from(evaluationSuites).where(eq(evaluationSuites.id, id)).limit(1);
  return mapEvaluationSuite(rows[0]);
}

export async function ownedEvaluationSuite(actor: RequestActor, suiteId: string) {
  const rows = await getDb().select({ suite: evaluationSuites, automation: automations })
    .from(evaluationSuites)
    .innerJoin(automations, eq(evaluationSuites.automationId, automations.id))
    .where(and(
      eq(evaluationSuites.id, suiteId),
      eq(automations.ownerId, actor.ownerId),
      eq(automations.workspaceId, actor.workspaceId),
    )).limit(1);
  if (!rows[0]) throw new AppError("EVALUATION_SUITE_NOT_FOUND", "평가 suite를 찾을 수 없습니다.", 404);
  return rows[0];
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: string, right: unknown) {
  const normalizedRight = typeof right === "string" ? right : "";
  const length = Math.max(left.length, normalizedRight.length);
  let mismatch = left.length ^ normalizedRight.length;
  for (let index = 0; index < length; index += 1) {
    mismatch |= (left.charCodeAt(index) || 0) ^ (normalizedRight.charCodeAt(index) || 0);
  }
  return mismatch === 0;
}

export async function listApprovalInbox(
  actor: RequestActor,
  statuses: Array<"pending" | "applying" | "conflicted" | "expired"> = ["pending", "conflicted", "expired"],
): Promise<ApprovalInboxItem[]> {
  const now = new Date().toISOString();
  await getD1().prepare(
    `UPDATE memory_mutation_proposals
     SET status = 'expired', resolved_at = ?, conflict_reason = '승인 유효 기간이 만료되었습니다.'
     WHERE status = 'pending' AND expires_at <= ?
       AND automation_id IN (
         SELECT id FROM automations WHERE owner_id = ? AND workspace_id = ?
       )`,
  ).bind(now, now, actor.ownerId, actor.workspaceId).run();
  const rows = await getDb()
    .select({ proposal: memoryMutationProposals, automation: automations })
    .from(memoryMutationProposals)
    .innerJoin(automations, eq(memoryMutationProposals.automationId, automations.id))
    .where(and(
      eq(automations.ownerId, actor.ownerId),
      eq(automations.workspaceId, actor.workspaceId),
      inArray(memoryMutationProposals.status, statuses),
    ))
    .orderBy(desc(memoryMutationProposals.createdAt))
    .limit(100);
  return rows.map((row) => ({
    automationId: row.automation.id,
    automationName: row.automation.name,
    proposal: mapMemoryMutationProposal(row.proposal),
  }));
}

function mapScheduleTriggerVersion(
  row: typeof scheduleTriggerDefinitionVersions.$inferSelect,
): ScheduleTriggerDefinitionVersion {
  return {
    id: row.id,
    triggerId: row.triggerId,
    version: row.version,
    previousVersionId: row.previousVersionId ?? undefined,
    createdById: row.createdById,
    createdAt: row.createdAt,
    changeReason: row.changeReason,
    label: row.label,
    scheduleKind: row.scheduleKind,
    time: row.time,
    timezone: row.timezone,
    weekdays: row.weekdaysJson,
    holidayPolicy: row.holidayPolicy,
    holidays: row.holidaysJson,
    missedRunPolicy: row.missedRunPolicy,
    contextVariables: row.contextVariablesJson,
    calendarRef: row.calendarRef ?? undefined,
    promptCompilerVersion: row.promptCompilerVersion,
    compilerBaseContract: row.compilerBaseContractJson ?? undefined,
    compilerBaseFingerprint: row.compilerBaseFingerprint ?? undefined,
  };
}

function mapTrigger(
  row: typeof automationTriggers.$inferSelect,
  activeVersion?: typeof scheduleTriggerDefinitionVersions.$inferSelect,
): TriggerDefinition {
  const scheduleVersion = activeVersion
    ? mapScheduleTriggerVersion(activeVersion)
    : undefined;
  return {
    id: row.id,
    automationId: row.automationId,
    triggerType: row.triggerType,
    name: scheduleVersion?.label ?? row.name,
    enabled: row.enabled,
    isCompatibilityPrimary: row.isCompatibilityPrimary,
    activeVersionId: row.activeVersionId ?? undefined,
    nextRunAt: row.nextRunAt ?? undefined,
    revision: row.revision,
    missedRunPolicy: scheduleVersion?.missedRunPolicy ?? row.missedRunPolicy,
    config: scheduleVersion ? {
      scheduleKind: scheduleVersion.scheduleKind,
      weekdays: scheduleVersion.weekdays,
      time: scheduleVersion.time,
      timezone: scheduleVersion.timezone,
      holidayPolicy: scheduleVersion.holidayPolicy,
      holidays: scheduleVersion.holidays,
      contextVariables: scheduleVersion.contextVariables,
      calendarRef: scheduleVersion.calendarRef,
    } : row.configJson as TriggerDefinition["config"],
    activeVersion: scheduleVersion,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listTriggers(actor: RequestActor, automationId: string) {
  await assertOwnedAutomation(actor, automationId);
  const rows = await getDb().select().from(automationTriggers)
    .where(eq(automationTriggers.automationId, automationId))
    .orderBy(desc(automationTriggers.createdAt));
  const activeVersionIds = rows
    .map((row) => row.activeVersionId)
    .filter((id): id is string => Boolean(id));
  const versions = activeVersionIds.length
    ? await getDb().select().from(scheduleTriggerDefinitionVersions)
        .where(inArray(scheduleTriggerDefinitionVersions.id, activeVersionIds))
    : [];
  const versionsById = new Map(versions.map((version) => [version.id, version]));
  return rows.map((row) => mapTrigger(
    row,
    row.activeVersionId ? versionsById.get(row.activeVersionId) : undefined,
  ));
}

async function readTrigger(
  automationId: string,
  triggerId: string,
) {
  const rows = await getDb().select().from(automationTriggers).where(and(
    eq(automationTriggers.id, triggerId),
    eq(automationTriggers.automationId, automationId),
  )).limit(1);
  const trigger = rows[0];
  if (!trigger) throw new AppError("TRIGGER_NOT_FOUND", "Trigger를 찾을 수 없습니다.", 404);
  const versionRows = trigger.activeVersionId
    ? await getDb().select().from(scheduleTriggerDefinitionVersions)
        .where(eq(scheduleTriggerDefinitionVersions.id, trigger.activeVersionId)).limit(1)
    : [];
  return { trigger, activeVersion: versionRows[0] };
}

type ScheduleTriggerVersionRow = typeof scheduleTriggerDefinitionVersions.$inferSelect;

function compilerLineageError(
  code: "TRIGGER_COMPILER_LINEAGE_UNAVAILABLE" | "TRIGGER_COMPILER_LINEAGE_INTEGRITY_FAILED",
  message: string,
) {
  return new AppError(code, message, 409);
}

async function verifiedCurrentCompilerSeed(row: ScheduleTriggerVersionRow) {
  if (
    row.promptCompilerVersion !== PROMPT_COMPILER_VERSION
    || !row.compilerBaseContractJson
    || !row.compilerBaseFingerprint
  ) {
    throw compilerLineageError(
      "TRIGGER_COMPILER_LINEAGE_INTEGRITY_FAILED",
      "현재 일정 Trigger의 compiler base 계보가 완전하지 않습니다.",
    );
  }
  try {
    const contract = row.compilerBaseContractJson;
    if (
      contract.contractVersion !== "schedio-prompt-input-v1"
      || contract.compilerVersion !== PROMPT_COMPILER_VERSION
      || contract.trigger.label !== row.label
      || canonicalPromptJson(contract.trigger.contextVariables)
        !== canonicalPromptJson(row.contextVariablesJson)
      || await fingerprintPromptCompilerInput(contract) !== row.compilerBaseFingerprint
    ) {
      throw new Error("Compiler base identity mismatch.");
    }
    compilePromptContract(contract);
    return {
      contract,
      fingerprint: row.compilerBaseFingerprint,
    };
  } catch {
    throw compilerLineageError(
      "TRIGGER_COMPILER_LINEAGE_INTEGRITY_FAILED",
      "일정 Trigger의 compiler base 계보 무결성 검증에 실패했습니다.",
    );
  }
}

async function latestCurrentCompilerVersionForTrigger(triggerId: string) {
  const rows = await getDb().select().from(scheduleTriggerDefinitionVersions).where(and(
    eq(scheduleTriggerDefinitionVersions.triggerId, triggerId),
    eq(scheduleTriggerDefinitionVersions.promptCompilerVersion, PROMPT_COMPILER_VERSION),
  )).orderBy(
    desc(scheduleTriggerDefinitionVersions.version),
    desc(scheduleTriggerDefinitionVersions.createdAt),
  ).limit(1);
  return rows[0];
}

async function compilerSeedForScheduleUpdate(
  activeVersion: ScheduleTriggerVersionRow,
) {
  if (activeVersion.promptCompilerVersion === PROMPT_COMPILER_VERSION) {
    return verifiedCurrentCompilerSeed(activeVersion);
  }
  const genuineLegacy = (
    activeVersion.promptCompilerVersion === "schedio-prompt-compiler-v2"
    || activeVersion.promptCompilerVersion === "schedio-prompt-compiler-v3"
  ) && activeVersion.compilerBaseContractJson === null
    && activeVersion.compilerBaseFingerprint === null;
  if (!genuineLegacy) {
    throw compilerLineageError(
      "TRIGGER_COMPILER_LINEAGE_INTEGRITY_FAILED",
      "일정 Trigger의 legacy compiler 계보가 유효하지 않습니다.",
    );
  }
  const seed = await latestCurrentCompilerVersionForTrigger(activeVersion.triggerId);
  if (!seed) {
    throw compilerLineageError(
      "TRIGGER_COMPILER_LINEAGE_UNAVAILABLE",
      "이 legacy 일정 Trigger에는 검증 가능한 current compiler base 계보가 없습니다.",
    );
  }
  return verifiedCurrentCompilerSeed(seed);
}

async function compilerSeedForScheduleCreate(automationId: string) {
  const rows = await getDb().select({ version: scheduleTriggerDefinitionVersions })
    .from(scheduleTriggerDefinitionVersions)
    .innerJoin(automationTriggers, and(
      eq(automationTriggers.id, scheduleTriggerDefinitionVersions.triggerId),
      eq(automationTriggers.automationId, automationId),
      eq(automationTriggers.isCompatibilityPrimary, true),
    ))
    .where(eq(scheduleTriggerDefinitionVersions.promptCompilerVersion, PROMPT_COMPILER_VERSION))
    .orderBy(
      desc(scheduleTriggerDefinitionVersions.version),
      desc(scheduleTriggerDefinitionVersions.createdAt),
    )
    .limit(1);
  if (!rows[0]) {
    throw compilerLineageError(
      "TRIGGER_COMPILER_LINEAGE_UNAVAILABLE",
      "새 일정 Trigger를 위한 검증 가능한 current compiler base 계보가 없습니다.",
    );
  }
  return verifiedCurrentCompilerSeed(rows[0].version);
}

async function deriveScheduleCompilerLineage(
  seed: Awaited<ReturnType<typeof verifiedCurrentCompilerSeed>>,
  schedule: ReturnType<typeof validateScheduleTriggerInput>,
) {
  const contextVariables = schedule.contextVariables ?? {};
  if (
    seed.contract.trigger.label === schedule.label
    && canonicalPromptJson(seed.contract.trigger.contextVariables)
      === canonicalPromptJson(contextVariables)
  ) {
    return seed;
  }
  try {
    const contract = snapshotPromptData({
      ...seed.contract,
      trigger: {
        ...seed.contract.trigger,
        label: schedule.label,
        contextVariables,
      },
    }) as unknown as PromptCompilerInputContract;
    compilePromptContract(contract);
    return {
      contract,
      fingerprint: await fingerprintPromptCompilerInput(contract),
    };
  } catch {
    throw compilerLineageError(
      "TRIGGER_COMPILER_LINEAGE_INTEGRITY_FAILED",
      "변경된 일정 Trigger의 compiler base 계보를 생성할 수 없습니다.",
    );
  }
}

async function nextScheduleTriggerVersion(triggerId: string) {
  const rows = await getDb().select({ version: scheduleTriggerDefinitionVersions.version })
    .from(scheduleTriggerDefinitionVersions)
    .where(eq(scheduleTriggerDefinitionVersions.triggerId, triggerId))
    .orderBy(desc(scheduleTriggerDefinitionVersions.version))
    .limit(1);
  return (rows[0]?.version ?? 0) + 1;
}

async function assertOwnedAutomationReadOnly(actor: RequestActor, automationId: string) {
  const rows = await getDb().select({ id: automations.id }).from(automations).where(and(
    eq(automations.id, automationId),
    eq(automations.ownerId, actor.ownerId),
    eq(automations.workspaceId, actor.workspaceId),
  )).limit(1);
  if (!rows[0]) throw new AppError("AUTOMATION_NOT_FOUND", "자동화를 찾을 수 없습니다.", 404);
}

function schedulePreviewState(input: {
  triggerId?: string;
  enabled: boolean;
  nextRunAt: string | null;
  revision: number;
  version: number;
  schedule: ReturnType<typeof validateScheduleTriggerInput>;
}): ScheduleTriggerPreviewState {
  return {
    ...(input.triggerId ? { triggerId: input.triggerId } : {}),
    name: input.schedule.label,
    enabled: input.enabled,
    nextRunAt: input.nextRunAt,
    revision: input.revision,
    version: input.version,
    scheduleKind: input.schedule.scheduleKind,
    weekdays: input.schedule.weekdays ?? [],
    time: input.schedule.time,
    timezone: input.schedule.timezone,
    holidayPolicy: input.schedule.holidayPolicy,
    holidays: input.schedule.holidays ?? [],
    missedRunPolicy: input.schedule.missedRunPolicy ?? "run_once",
    contextVariables: input.schedule.contextVariables ?? {},
    ...(input.schedule.calendarRef ? { calendarRef: input.schedule.calendarRef } : {}),
  };
}

function scheduleChangeSummary(
  before: ScheduleTriggerPreviewState | null,
  after: ScheduleTriggerPreviewState,
) {
  if (!before) return ["새 일정을 생성합니다."];
  const labels: Array<[keyof ScheduleTriggerPreviewState, string]> = [
    ["name", "이름"],
    ["enabled", "활성 상태"],
    ["scheduleKind", "반복 규칙"],
    ["weekdays", "실행 요일"],
    ["time", "실행 시간"],
    ["timezone", "시간대"],
    ["holidayPolicy", "휴일 정책"],
    ["holidays", "제외 날짜"],
    ["missedRunPolicy", "누락 실행 정책"],
    ["contextVariables", "실행 context"],
    ["calendarRef", "Calendar provider"],
  ];
  const changes = labels.flatMap(([key, label]) => (
    JSON.stringify(before[key] ?? null) === JSON.stringify(after[key] ?? null) ? [] : [label]
  ));
  return changes.length ? changes.map((label) => `${label} 변경`) : ["설정 값 변경 없음"];
}

function normalizedCreateScheduleDraft(
  schedule: ReturnType<typeof validateScheduleTriggerInput>,
  enabled: boolean,
): ScheduleTriggerCreateDraft {
  return {
    triggerType: "schedule",
    enabled,
    ...schedule,
  };
}

function normalizedUpdateScheduleDraft(
  triggerId: string,
  expectedRevision: number,
  schedule: ReturnType<typeof validateScheduleTriggerInput>,
  enabled: boolean,
): UpdateTriggerInput {
  return {
    triggerId,
    expectedRevision,
    enabled,
    label: schedule.label,
    scheduleKind: schedule.scheduleKind,
    weekdays: schedule.weekdays ?? [],
    time: schedule.time,
    timezone: schedule.timezone,
    holidayPolicy: schedule.holidayPolicy,
    holidays: schedule.holidays ?? [],
    missedRunPolicy: schedule.missedRunPolicy ?? "run_once",
    contextVariables: schedule.contextVariables ?? {},
    calendarRef: schedule.calendarRef ?? "",
    changeReason: schedule.changeReason,
  };
}

function scheduleConfigHasChanges(before: ScheduleTriggerPreviewState, after: ScheduleTriggerPreviewState) {
  const keys: Array<keyof ScheduleTriggerPreviewState> = [
    "name",
    "enabled",
    "scheduleKind",
    "weekdays",
    "time",
    "timezone",
    "holidayPolicy",
    "holidays",
    "missedRunPolicy",
    "contextVariables",
    "calendarRef",
  ];
  return keys.some((key) => JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null));
}

function previewStale() {
  return new AppError(
    "PREVIEW_STALE",
    "일정 조건 또는 다음 실행 시각이 달라졌습니다. 최신 상태로 다시 미리 보세요.",
    409,
  );
}

export async function previewScheduleTriggerMutation(
  actor: RequestActor,
  automationId: string,
  input: ScheduleTriggerPreviewInput,
  previewedAt = new Date().toISOString(),
): Promise<ScheduleTriggerMutationPreview> {
  await assertOwnedAutomationReadOnly(actor, automationId);
  if (!input || !["create", "update"].includes(input.operation) || !input.draft) {
    throw new AppError("VALIDATION_ERROR", "일정 변경 미리보기 입력이 필요합니다.", 400);
  }

  if (input.operation === "create") {
    if (input.draft.triggerType !== "schedule") {
      throw new AppError("UNSUPPORTED_TRIGGER_TYPE", "일정 Trigger만 이 경계에서 미리 볼 수 있습니다.", 400);
    }
    if (input.draft.enabled !== undefined && typeof input.draft.enabled !== "boolean") {
      throw new AppError("VALIDATION_ERROR", "Trigger 활성 상태가 올바르지 않습니다.", 400);
    }
    const existing = await getDb().select({ id: automationTriggers.id }).from(automationTriggers).where(and(
      eq(automationTriggers.automationId, automationId),
      eq(automationTriggers.triggerType, "schedule"),
    ));
    if (existing.length >= 20) {
      throw new AppError("VALIDATION_ERROR", "일정 Trigger는 최대 20개입니다.", 400);
    }
    const schedule = validateScheduleTriggerInput(input.draft);
    await deriveScheduleCompilerLineage(
      await compilerSeedForScheduleCreate(automationId),
      schedule,
    );
    const enabled = input.draft.enabled ?? true;
    const normalizedDraft = normalizedCreateScheduleDraft(schedule, enabled);
    const previewGuard = await issueSchedulePreviewGuard({
      operation: "create",
      previewedAt,
      schedule,
      enabled,
      canonicalDraft: normalizedDraft,
    });
    const after = schedulePreviewState({
      enabled,
      nextRunAt: previewGuard.projectedNextRunAt,
      revision: 1,
      version: 1,
      schedule,
    });
    return {
      operation: "create",
      normalizedDraft: {
        ...normalizedDraft,
        previewGuard,
      },
      before: null,
      after,
      changeSummary: scheduleChangeSummary(null, after),
      hasChanges: true,
      previewedAt,
    };
  }

  const draft = input.draft;
  if (!Number.isInteger(draft.expectedRevision) || draft.expectedRevision < 1) {
    throw new AppError("VALIDATION_ERROR", "현재 Trigger revision 값이 필요합니다.", 400);
  }
  if (typeof draft.triggerId !== "string" || !draft.triggerId.trim() || draft.triggerId.length > 200) {
    throw new AppError("VALIDATION_ERROR", "Trigger ID가 올바르지 않습니다.", 400);
  }
  if (draft.enabled !== undefined && typeof draft.enabled !== "boolean") {
    throw new AppError("VALIDATION_ERROR", "Trigger 활성 상태가 올바르지 않습니다.", 400);
  }
  const { trigger: current, activeVersion } = await readTrigger(automationId, draft.triggerId);
  if (current.revision !== draft.expectedRevision) {
    throw new AppError("VERSION_CONFLICT", "Trigger 변경이 충돌했습니다.", 409);
  }
  if (current.triggerType !== "schedule") {
    throw new AppError("UNSUPPORTED_TRIGGER_TYPE", "일정 Trigger만 이 경계에서 미리 볼 수 있습니다.", 400);
  }
  if (!activeVersion) {
    throw new AppError("TRIGGER_VERSION_MISSING", "활성 일정 버전을 찾을 수 없습니다.", 409);
  }
  const schedule = validateScheduleTriggerInput({
    label: draft.label ?? activeVersion.label,
    scheduleKind: draft.scheduleKind ?? activeVersion.scheduleKind,
    weekdays: draft.weekdays ?? activeVersion.weekdaysJson,
    time: draft.time ?? activeVersion.time,
    timezone: draft.timezone ?? activeVersion.timezone,
    holidayPolicy: draft.holidayPolicy ?? activeVersion.holidayPolicy,
    holidays: draft.holidays ?? activeVersion.holidaysJson,
    missedRunPolicy: draft.missedRunPolicy ?? activeVersion.missedRunPolicy,
    contextVariables: draft.contextVariables ?? activeVersion.contextVariablesJson,
    calendarRef: draft.calendarRef === undefined ? activeVersion.calendarRef ?? undefined : draft.calendarRef,
    changeReason: draft.changeReason,
  });
  const enabled = draft.enabled ?? current.enabled;
  const projectedVersion = await nextScheduleTriggerVersion(current.id);
  await deriveScheduleCompilerLineage(
    await compilerSeedForScheduleUpdate(activeVersion),
    schedule,
  );
  const normalizedDraft = normalizedUpdateScheduleDraft(current.id, current.revision, schedule, enabled);
  const previewGuard = await issueSchedulePreviewGuard({
    operation: "update",
    previewedAt,
    schedule,
    enabled,
    canonicalDraft: normalizedDraft,
    triggerId: current.id,
    expectedRevision: current.revision,
  });
  const beforeSchedule = validateScheduleTriggerInput({
    label: activeVersion.label,
    scheduleKind: activeVersion.scheduleKind,
    weekdays: activeVersion.weekdaysJson,
    time: activeVersion.time,
    timezone: activeVersion.timezone,
    holidayPolicy: activeVersion.holidayPolicy,
    holidays: activeVersion.holidaysJson,
    missedRunPolicy: activeVersion.missedRunPolicy,
    contextVariables: activeVersion.contextVariablesJson,
    calendarRef: activeVersion.calendarRef ?? undefined,
    changeReason: activeVersion.changeReason,
  });
  const before = schedulePreviewState({
    triggerId: current.id,
    enabled: current.enabled,
    nextRunAt: current.nextRunAt,
    revision: current.revision,
    version: activeVersion.version,
    schedule: beforeSchedule,
  });
  const projectedAfter = schedulePreviewState({
    triggerId: current.id,
    enabled,
    nextRunAt: previewGuard.projectedNextRunAt,
    revision: current.revision + 1,
    version: projectedVersion,
    schedule,
  });
  const hasChanges = scheduleConfigHasChanges(before, projectedAfter);
  const after = hasChanges ? projectedAfter : {
    ...projectedAfter,
    revision: before.revision,
    version: before.version,
  };
  const changeSummary = scheduleChangeSummary(before, after);
  return {
    operation: "update",
    normalizedDraft: {
      ...normalizedDraft,
      previewGuard,
    },
    before,
    after,
    changeSummary,
    hasChanges,
    previewedAt,
  };
}

export async function createTrigger(
  actor: RequestActor,
  automationId: string,
  input: CreateTriggerInput,
  evaluatedAt = new Date().toISOString(),
) {
  const guardedSchedule = input?.triggerType === "schedule" && input.previewGuard !== undefined;
  if (guardedSchedule) await assertOwnedAutomationReadOnly(actor, automationId);
  else await assertOwnedAutomation(actor, automationId);
  if (!input || !["schedule", "event", "webhook"].includes(input.triggerType)) {
    throw new AppError("VALIDATION_ERROR", "Trigger 종류가 올바르지 않습니다.", 400);
  }
  if (
    input.missedRunPolicy !== undefined
    && !(["skip", "run_once", "catch_up"] as string[]).includes(input.missedRunPolicy)
  ) {
    throw new AppError("VALIDATION_ERROR", "Missed-run policy가 올바르지 않습니다.", 400);
  }
  if (input.triggerType === "schedule" && input.enabled !== undefined && typeof input.enabled !== "boolean") {
    throw new AppError("VALIDATION_ERROR", "Trigger 활성 상태가 올바르지 않습니다.", 400);
  }
  const now = evaluatedAt;
  const id = platformId("trigger");
  if (input.triggerType === "schedule") {
    const schedule = validateScheduleTriggerInput(input);
    const versionId = platformId("schedule-version");
    const enabled = input.enabled ?? true;
    const nextRunAt = enabled ? calculateNextRunAt(now, schedule) : null;
    const normalizedDraft = normalizedCreateScheduleDraft(schedule, enabled);
    if (input.previewGuard !== undefined && !(await schedulePreviewGuardMatches({
      guard: input.previewGuard,
      operation: "create",
      evaluatedAt: now,
      schedule,
      enabled,
      canonicalDraft: normalizedDraft,
    }))) {
      throw previewStale();
    }
    const compilerLineage = await deriveScheduleCompilerLineage(
      await compilerSeedForScheduleCreate(automationId),
      schedule,
    );
    const config = {
      scheduleKind: schedule.scheduleKind,
      weekdays: schedule.weekdays ?? [],
      time: schedule.time,
      timezone: schedule.timezone,
      holidayPolicy: schedule.holidayPolicy,
      holidays: schedule.holidays ?? [],
      contextVariables: schedule.contextVariables ?? {},
      ...(schedule.calendarRef ? { calendarRef: schedule.calendarRef } : {}),
    };
    const d1 = getD1();
    const results = await d1.batch([
      d1.prepare(
        `INSERT INTO automation_triggers (
          id, automation_id, trigger_type, name, enabled, is_compatibility_primary, active_version_id,
          next_run_at, revision, missed_run_policy, config_json, created_at, updated_at
        )
        SELECT ?, ?, 'schedule', ?, ?, 0, ?, ?, 1, ?, ?, ?, ?
        WHERE ${scheduleTriggerCapacityPredicateSql}`,
      ).bind(
        id,
        automationId,
        schedule.label,
        enabled,
        versionId,
        nextRunAt,
        schedule.missedRunPolicy ?? "run_once",
        JSON.stringify(config),
        now,
        now,
        automationId,
      ),
      d1.prepare(
        `INSERT INTO schedule_trigger_definition_versions (
          id, trigger_id, version, previous_version_id, created_by_id, created_at,
          change_reason, label, schedule_kind, time, timezone, weekdays_json,
          holiday_policy, holidays_json, missed_run_policy,
          context_variables_json, calendar_ref, prompt_compiler_version,
          compiler_base_contract_json, compiler_base_fingerprint
        )
        SELECT ?, trigger.id, 1, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        FROM automation_triggers AS trigger
        WHERE trigger.id = ? AND trigger.automation_id = ?
          AND trigger.trigger_type = 'schedule' AND trigger.active_version_id = ?`,
      ).bind(
        versionId,
        actor.ownerId,
        now,
        schedule.changeReason ?? "일정 Trigger 생성",
        schedule.label,
        schedule.scheduleKind,
        schedule.time,
        schedule.timezone,
        JSON.stringify(schedule.weekdays ?? []),
        schedule.holidayPolicy,
        JSON.stringify(schedule.holidays ?? []),
        schedule.missedRunPolicy ?? "run_once",
        JSON.stringify(schedule.contextVariables ?? {}),
        schedule.calendarRef ?? null,
        PROMPT_COMPILER_VERSION,
        JSON.stringify(compilerLineage.contract),
        compilerLineage.fingerprint,
        id,
        automationId,
        versionId,
      ),
    ]);
    if (results[0]?.meta.changes !== 1) {
      throw new AppError("VALIDATION_ERROR", "일정 Trigger는 최대 20개입니다.", 400);
    }
    if (results[1]?.meta.changes !== 1) {
      throw new AppError("TRIGGER_VERSION_MISSING", "일정 버전을 원자적으로 생성하지 못했습니다.", 409);
    }
    const created = await readTrigger(automationId, id);
    return mapTrigger(created.trigger, created.activeVersion);
  }

  const name = input.name?.trim();
  if (!name || name.length > 120) throw new AppError("VALIDATION_ERROR", "Trigger 이름은 1~120자여야 합니다.", 400);
  if (input.triggerType === "event" && !/^[A-Za-z0-9._-]{1,120}$/.test(input.eventName ?? "")) {
    throw new AppError("VALIDATION_ERROR", "이벤트 이름이 올바르지 않습니다.", 400);
  }
  if (input.triggerType === "webhook" && (!input.webhookSecret || input.webhookSecret.length < 16 || input.webhookSecret.length > 200)) {
    throw new AppError("VALIDATION_ERROR", "Webhook secret은 16~200자여야 합니다.", 400);
  }
  const config: Record<string, JsonValue> = input.triggerType === "event"
    ? { eventName: input.eventName as string }
    : { webhookSecretDigest: await sha256(input.webhookSecret as string) };
  await getDb().insert(automationTriggers).values({
    id,
    automationId,
    triggerType: input.triggerType,
    name,
    enabled: true,
    revision: 1,
    missedRunPolicy: input.missedRunPolicy ?? "run_once",
    configJson: config,
    createdAt: now,
    updatedAt: now,
  });
  const rows = await getDb().select().from(automationTriggers).where(eq(automationTriggers.id, id)).limit(1);
  return mapTrigger(rows[0]);
}

export async function updateTrigger(
  actor: RequestActor,
  automationId: string,
  input: UpdateTriggerInput,
  evaluatedAt = new Date().toISOString(),
) {
  const guardedSchedule = input?.previewGuard !== undefined;
  if (guardedSchedule) await assertOwnedAutomationReadOnly(actor, automationId);
  else await assertOwnedAutomation(actor, automationId);
  if (!input || !Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) {
    throw new AppError("VALIDATION_ERROR", "현재 Trigger revision 값이 필요합니다.", 400);
  }
  if (typeof input.triggerId !== "string" || !input.triggerId.trim() || input.triggerId.length > 200) {
    throw new AppError("VALIDATION_ERROR", "Trigger ID가 올바르지 않습니다.", 400);
  }
  if (input.enabled !== undefined && typeof input.enabled !== "boolean") {
    throw new AppError("VALIDATION_ERROR", "Trigger 활성 상태가 올바르지 않습니다.", 400);
  }
  const { trigger: current, activeVersion } = await readTrigger(automationId, input.triggerId);
  if (current.revision !== input.expectedRevision) {
    throw new AppError("VERSION_CONFLICT", "Trigger 변경이 충돌했습니다.", 409);
  }
  if (guardedSchedule && current.triggerType !== "schedule") {
    throw new AppError("UNSUPPORTED_TRIGGER_TYPE", "일정 Trigger만 미리보기 확인 정보로 변경할 수 있습니다.", 400);
  }
  if (input.missedRunPolicy !== undefined && !(["skip", "run_once", "catch_up"] as string[]).includes(input.missedRunPolicy)) {
    throw new AppError("VALIDATION_ERROR", "Missed-run policy가 올바르지 않습니다.", 400);
  }
  const now = evaluatedAt;
  if (current.triggerType === "schedule") {
    if (!activeVersion) {
      throw new AppError("TRIGGER_VERSION_MISSING", "활성 일정 버전을 찾을 수 없습니다.", 409);
    }
    const schedule = validateScheduleTriggerInput({
      label: input.label ?? activeVersion.label,
      scheduleKind: input.scheduleKind ?? activeVersion.scheduleKind,
      weekdays: input.weekdays ?? activeVersion.weekdaysJson,
      time: input.time ?? activeVersion.time,
      timezone: input.timezone ?? activeVersion.timezone,
      holidayPolicy: input.holidayPolicy ?? activeVersion.holidayPolicy,
      holidays: input.holidays ?? activeVersion.holidaysJson,
      missedRunPolicy: input.missedRunPolicy ?? activeVersion.missedRunPolicy,
      contextVariables: input.contextVariables ?? activeVersion.contextVariablesJson,
      calendarRef: input.calendarRef === undefined ? activeVersion.calendarRef ?? undefined : input.calendarRef,
      changeReason: input.changeReason,
    });
    const enabled = input.enabled ?? current.enabled;
    const nextRunAt = enabled ? calculateNextRunAt(now, schedule) : null;
    const normalizedDraft = normalizedUpdateScheduleDraft(current.id, current.revision, schedule, enabled);
    if (input.previewGuard !== undefined && !(await schedulePreviewGuardMatches({
      guard: input.previewGuard,
      operation: "update",
      evaluatedAt: now,
      schedule,
      enabled,
      canonicalDraft: normalizedDraft,
      triggerId: current.id,
      expectedRevision: current.revision,
    }))) {
      throw previewStale();
    }
    const nextVersion = await nextScheduleTriggerVersion(current.id);
    if (input.previewGuard !== undefined) {
      const beforeState = schedulePreviewState({
        triggerId: current.id,
        enabled: current.enabled,
        nextRunAt: current.nextRunAt,
        revision: current.revision,
        version: activeVersion.version,
        schedule: validateScheduleTriggerInput({
          label: activeVersion.label,
          scheduleKind: activeVersion.scheduleKind,
          weekdays: activeVersion.weekdaysJson,
          time: activeVersion.time,
          timezone: activeVersion.timezone,
          holidayPolicy: activeVersion.holidayPolicy,
          holidays: activeVersion.holidaysJson,
          missedRunPolicy: activeVersion.missedRunPolicy,
          contextVariables: activeVersion.contextVariablesJson,
          calendarRef: activeVersion.calendarRef ?? undefined,
          changeReason: activeVersion.changeReason,
        }),
      });
      const afterState = schedulePreviewState({
        triggerId: current.id,
        enabled,
        nextRunAt,
        revision: current.revision + 1,
        version: nextVersion,
        schedule,
      });
      if (!scheduleConfigHasChanges(beforeState, afterState)) {
        throw new AppError("NO_CHANGES", "저장할 일정 설정 변경이 없습니다.", 400);
      }
    }
    const compilerLineage = await deriveScheduleCompilerLineage(
      await compilerSeedForScheduleUpdate(activeVersion),
      schedule,
    );
    const versionId = platformId("schedule-version");
    const config = {
      scheduleKind: schedule.scheduleKind,
      weekdays: schedule.weekdays ?? [],
      time: schedule.time,
      timezone: schedule.timezone,
      holidayPolicy: schedule.holidayPolicy,
      holidays: schedule.holidays ?? [],
      contextVariables: schedule.contextVariables ?? {},
      ...(schedule.calendarRef ? { calendarRef: schedule.calendarRef } : {}),
    };
    const d1 = getD1();
    const statements = [
      d1.prepare(
        `UPDATE automation_triggers
         SET name = ?, enabled = ?, active_version_id = ?, next_run_at = ?,
             missed_run_policy = ?, config_json = ?, revision = revision + 1,
             updated_at = ?
         WHERE id = ? AND automation_id = ? AND revision = ? AND active_version_id = ?`,
      ).bind(
        schedule.label,
        enabled,
        versionId,
        nextRunAt,
        schedule.missedRunPolicy ?? "run_once",
        JSON.stringify(config),
        now,
        current.id,
        automationId,
        input.expectedRevision,
        activeVersion.id,
      ),
      d1.prepare(
        `INSERT INTO schedule_trigger_definition_versions (
          id, trigger_id, version, previous_version_id, created_by_id, created_at,
          change_reason, label, schedule_kind, time, timezone, weekdays_json,
          holiday_policy, holidays_json, missed_run_policy,
          context_variables_json, calendar_ref, prompt_compiler_version,
          compiler_base_contract_json, compiler_base_fingerprint
        )
        SELECT ?, trigger.id,
          (SELECT COALESCE(MAX(version), 0) + 1
           FROM schedule_trigger_definition_versions WHERE trigger_id = trigger.id),
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        FROM automation_triggers AS trigger
        WHERE trigger.id = ? AND trigger.automation_id = ?
          AND trigger.revision = ? AND trigger.active_version_id = ?`,
      ).bind(
        versionId,
        activeVersion.id,
        actor.ownerId,
        now,
        schedule.changeReason ?? "일정 Trigger 변경",
        schedule.label,
        schedule.scheduleKind,
        schedule.time,
        schedule.timezone,
        JSON.stringify(schedule.weekdays ?? []),
        schedule.holidayPolicy,
        JSON.stringify(schedule.holidays ?? []),
        schedule.missedRunPolicy ?? "run_once",
        JSON.stringify(schedule.contextVariables ?? {}),
        schedule.calendarRef ?? null,
        PROMPT_COMPILER_VERSION,
        JSON.stringify(compilerLineage.contract),
        compilerLineage.fingerprint,
        current.id,
        automationId,
        input.expectedRevision + 1,
        versionId,
      ),
    ];
    if (current.isCompatibilityPrimary) {
      statements.push(
        d1.prepare(
          `UPDATE automations
           SET schedule_label = ?, schedule_kind = ?, weekdays_json = ?, time = ?,
               timezone = ?, holiday_policy = ?, holidays_json = ?,
               legacy_next_run_at = COALESCE(?, legacy_next_run_at), next_run_at = ?,
               updated_at = ?
           WHERE id = ? AND owner_id = ? AND workspace_id = ?
             AND EXISTS (
               SELECT 1 FROM automation_triggers AS trigger
               WHERE trigger.id = ? AND trigger.automation_id = automations.id
                 AND trigger.is_compatibility_primary = 1
                 AND trigger.active_version_id = ?
             )`,
        ).bind(
          scheduleLabelFor(schedule.scheduleKind, schedule.weekdays),
          schedule.scheduleKind,
          JSON.stringify(schedule.weekdays ?? []),
          schedule.time,
          schedule.timezone,
          schedule.holidayPolicy,
          JSON.stringify(schedule.holidays ?? []),
          nextRunAt,
          nextRunAt,
          now,
          automationId,
          actor.ownerId,
          actor.workspaceId,
          current.id,
          versionId,
        ),
      );
    }
    if (current.enabled && !enabled) {
      statements.push(
        d1.prepare(
          `INSERT INTO operation_events (
             id, workspace_id, owner_id, automation_id, run_id, event_type,
             outcome, duration_ms, metadata_json, created_at
           )
           SELECT ?,?,?,?,?,?,?,NULL,?,?
           WHERE EXISTS (
             SELECT 1 FROM automation_triggers
             WHERE id = ? AND automation_id = ? AND revision = ?
               AND active_version_id = ? AND enabled = 0 AND next_run_at IS NULL
           )`,
        ).bind(
          platformId("operation"),
          actor.workspaceId,
          actor.ownerId,
          automationId,
          null,
          "schedule_trigger_disabled",
          "success",
          JSON.stringify({
            triggerId: current.id,
            previousNextRunAt: current.nextRunAt ?? null,
          }),
          now,
          current.id,
          automationId,
          input.expectedRevision + 1,
          versionId,
        ),
      );
    }
    const results = await d1.batch(statements);
    if (results.some((result) => result.meta.changes !== 1)) {
      throw new AppError("VERSION_CONFLICT", "Trigger 변경이 충돌했습니다.", 409);
    }
    const updated = await readTrigger(automationId, current.id);
    return mapTrigger(updated.trigger, updated.activeVersion);
  }
  const result = await getD1().prepare(
    `UPDATE automation_triggers
     SET missed_run_policy = ?, enabled = ?, revision = revision + 1, updated_at = ?
     WHERE id = ? AND automation_id = ? AND revision = ?`,
  ).bind(
    input.missedRunPolicy ?? current.missedRunPolicy,
    input.enabled ?? current.enabled,
    now,
    current.id,
    automationId,
    input.expectedRevision,
  ).run();
  if (!result.meta.changes) {
    throw new AppError("VERSION_CONFLICT", "Trigger 변경이 충돌했습니다.", 409);
  }
  const updated = await readTrigger(automationId, current.id);
  return mapTrigger(updated.trigger);
}

function mapDeliveryTarget(row: typeof deliveryTargets.$inferSelect): DeliveryTarget {
  return {
    id: row.id,
    automationId: row.automationId,
    channel: row.channel,
    name: row.name,
    enabled: row.enabled,
    config: row.configJson,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapDeliveryAttempt(row: typeof deliveryAttempts.$inferSelect): DeliveryAttempt {
  return {
    id: row.id,
    targetId: row.targetId,
    runId: row.runId,
    status: row.status,
    attempt: row.attempt,
    idempotencyKey: row.idempotencyKey,
    responseCode: row.responseCode ?? undefined,
    errorCode: row.errorCode ?? undefined,
    nextAttemptAt: row.nextAttemptAt ?? undefined,
    createdAt: row.createdAt,
    completedAt: row.completedAt ?? undefined,
  };
}

export async function listDeliveries(actor: RequestActor, automationId: string) {
  await assertOwnedAutomation(actor, automationId);
  const targets = await getDb().select().from(deliveryTargets)
    .where(eq(deliveryTargets.automationId, automationId)).orderBy(desc(deliveryTargets.createdAt));
  const targetIds = targets.map((target) => target.id);
  const attempts = targetIds.length
    ? await getDb().select().from(deliveryAttempts)
        .where(inArray(deliveryAttempts.targetId, targetIds))
        .orderBy(desc(deliveryAttempts.createdAt)).limit(100)
    : [];
  return { targets: targets.map(mapDeliveryTarget), attempts: attempts.map(mapDeliveryAttempt) };
}

export async function createDeliveryTarget(actor: RequestActor, automationId: string, input: {
  channel: DeliveryTarget["channel"];
  name: string;
  url?: string;
  destination?: string;
}) {
  await assertOwnedAutomation(actor, automationId);
  const name = input.name?.trim();
  if (!name || name.length > 120) throw new AppError("VALIDATION_ERROR", "Delivery 이름은 1~120자여야 합니다.", 400);
  if (!(["in_app", "webhook", "email", "slack", "notion"] as string[]).includes(input.channel)) {
    throw new AppError("VALIDATION_ERROR", "Delivery channel이 올바르지 않습니다.", 400);
  }
  const config: DeliveryTarget["config"] = {};
  if (input.channel === "webhook") config.url = assertSafePublicUrl(input.url ?? "").toString();
  if (["email", "slack", "notion"].includes(input.channel)) config.destination = input.destination?.trim();
  const now = new Date().toISOString();
  const id = platformId("delivery-target");
  await getDb().insert(deliveryTargets).values({
    id,
    automationId,
    channel: input.channel,
    name,
    enabled: true,
    configJson: config,
    createdAt: now,
    updatedAt: now,
  });
  const rows = await getDb().select().from(deliveryTargets).where(eq(deliveryTargets.id, id)).limit(1);
  return mapDeliveryTarget(rows[0]);
}

export async function resolveExternalTrigger(triggerId: string, secret?: string) {
  const rows = await getDb().select({ trigger: automationTriggers, automation: automations })
    .from(automationTriggers)
    .innerJoin(automations, eq(automationTriggers.automationId, automations.id))
    .where(and(eq(automationTriggers.id, triggerId), eq(automationTriggers.enabled, true)))
    .limit(1);
  const target = rows[0];
  if (!target) throw new AppError("TRIGGER_NOT_FOUND", "Trigger를 찾을 수 없습니다.", 404);
  if (target.trigger.triggerType === "webhook") {
    const digest = await sha256(secret ?? "");
    if (!constantTimeEqual(digest, target.trigger.configJson.webhookSecretDigest)) {
      throw new AppError("TRIGGER_SIGNATURE_INVALID", "Webhook 서명이 올바르지 않습니다.", 401);
    }
  }
  return target;
}

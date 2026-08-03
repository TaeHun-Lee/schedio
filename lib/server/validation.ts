import { AppError } from "@/lib/server/errors";
import { validateScheduleDefinition } from "@/lib/schedule";
import { canonicalizeCalendarProviderReference } from "@/lib/domainRegistry";
import {
  validateDeclarativeRuleDefinitions,
  validateSchemaDefinition,
} from "@/lib/memoryKernel";
import {
  validateCurrentEvidenceRequirements,
} from "@/lib/evidenceFabric";
import { assertEvidenceQualityPolicy } from "@/lib/evidenceQuality";
import {
  assertDeclarativePublicationPolicy,
  snapshotDeclarativePublicationPolicy,
} from "@/lib/declarativePublicationPolicy";
import { validateDeclarativeFeedbackMappings } from "@/lib/feedbackContract";
import { isReservedExecutionVariableKey } from "@/lib/executionVariables";
import type {
  AutomationPreviewInput,
  CreateAutomationDraftInput,
  CreateAutomationInput,
  MemoryStatus,
  OutputTemplateType,
  ScheduleKind,
  UpdateAutomationInput,
} from "@/types/automation";
import type {
  DeclarativeValidationRule,
  JsonValue,
  MemoryManagementState,
} from "@/types/domain";
import type { ScheduleTriggerInput } from "@/types/schedule";

const MAX_JSON_BYTES = 64 * 1024;
const scheduleKinds = new Set<ScheduleKind>([
  "daily",
  "weekdays",
  "weekly",
  "monthly_last_day",
]);
const memoryStatuses = new Set<MemoryStatus>([
  "tracking",
  "important",
  "in_progress",
  "blocked",
  "resolved",
  "ignored",
]);
const managementStates = memoryStatuses as Set<MemoryManagementState>;
const outputTemplates = new Set<OutputTemplateType>([
  "briefing",
  "report",
  "checklist",
]);
const missedRunPolicies = new Set(["skip", "run_once", "catch_up"] as const);

export async function readJson<T>(request: Request, maxBytes = MAX_JSON_BYTES): Promise<T> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > maxBytes) {
    throw new AppError("PAYLOAD_TOO_LARGE", "요청 크기가 너무 큽니다.", 413);
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new AppError("PAYLOAD_TOO_LARGE", "요청 크기가 너무 큽니다.", 413);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AppError("INVALID_JSON", "올바른 JSON 요청이 아닙니다.", 400);
  }
}

function cleanText(value: unknown, field: string, maxLength: number) {
  if (typeof value !== "string") {
    throw new AppError("VALIDATION_ERROR", `${field} 값이 필요합니다.`, 400);
  }
  const cleaned = value.trim();
  if (!cleaned || cleaned.length > maxLength) {
    throw new AppError(
      "VALIDATION_ERROR",
      `${field} 값은 1~${maxLength}자여야 합니다.`,
      400,
    );
  }
  return cleaned;
}

function cleanOptionalText(value: unknown, field: string, maxLength: number) {
  if (value === undefined || value === null || value === "") return undefined;
  return cleanText(value, field, maxLength);
}

function assertJsonValue(value: unknown, field: string): asserts value is JsonValue {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined || new TextEncoder().encode(serialized).byteLength > 32 * 1024) {
      throw new Error("invalid");
    }
  } catch {
    throw new AppError("VALIDATION_ERROR", `${field} 값은 32KB 이하 JSON이어야 합니다.`, 400);
  }
}

export function validateScheduleTriggerInput(
  value: unknown,
): ScheduleTriggerInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AppError("VALIDATION_ERROR", "일정 Trigger 입력이 필요합니다.", 400);
  }
  const input = value as Partial<ScheduleTriggerInput>;
  if (!input.scheduleKind || !scheduleKinds.has(input.scheduleKind)) {
    throw new AppError("VALIDATION_ERROR", "지원하지 않는 반복 규칙입니다.", 400);
  }
  if (!input.holidayPolicy || !["run", "skip"].includes(input.holidayPolicy)) {
    throw new AppError("VALIDATION_ERROR", "휴일 정책이 올바르지 않습니다.", 400);
  }
  const missedRunPolicy = input.missedRunPolicy ?? "run_once";
  if (!missedRunPolicies.has(missedRunPolicy)) {
    throw new AppError("VALIDATION_ERROR", "Missed-run policy가 올바르지 않습니다.", 400);
  }
  const weekdays = [...new Set(input.weekdays ?? [])].sort((left, right) => left - right);
  if (weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) {
    throw new AppError("VALIDATION_ERROR", "실행 요일이 올바르지 않습니다.", 400);
  }
  const holidays = [...new Set(input.holidays ?? [])].sort();
  const submittedCalendarRef = cleanOptionalText(input.calendarRef, "calendarRef", 320);
  let calendarRef: string | undefined;
  try {
    calendarRef = submittedCalendarRef
      ? canonicalizeCalendarProviderReference(submittedCalendarRef)
      : undefined;
    validateScheduleDefinition({
      scheduleKind: input.scheduleKind,
      weekdays,
      time: input.time ?? "",
      timezone: input.timezone ?? "",
      holidayPolicy: input.holidayPolicy,
      holidays,
      calendarRef,
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : "INVALID_SCHEDULE";
    throw new AppError("VALIDATION_ERROR", `일정 설정이 올바르지 않습니다: ${code}`, 400);
  }
  const contextVariables = input.contextVariables ?? {};
  if (
    !contextVariables
    || typeof contextVariables !== "object"
    || Array.isArray(contextVariables)
  ) {
    throw new AppError("VALIDATION_ERROR", "실행 변수는 JSON 객체여야 합니다.", 400);
  }
  const contextEntries = Object.entries(contextVariables);
  if (contextEntries.length > 50) {
    throw new AppError("VALIDATION_ERROR", "실행 변수는 최대 50개입니다.", 400);
  }
  for (const [key, item] of contextEntries) {
    if (!/^[A-Za-z0-9._-]{1,120}$/.test(key)) {
      throw new AppError("VALIDATION_ERROR", "실행 변수 이름이 올바르지 않습니다.", 400);
    }
    if (isReservedExecutionVariableKey(key)) {
      throw new AppError(
        "INPUT_SERVER_VARIABLE_RESERVED",
        `실행 변수 ${key}는 서버가 소유하므로 사용할 수 없습니다.`,
        400,
      );
    }
    assertJsonValue(item, `실행 변수 ${key}`);
  }
  return {
    label: cleanText(input.label, "일정 이름", 120),
    scheduleKind: input.scheduleKind,
    weekdays,
    time: input.time as string,
    timezone: input.timezone as string,
    holidayPolicy: input.holidayPolicy,
    holidays,
    missedRunPolicy,
    contextVariables: Object.fromEntries(contextEntries),
    calendarRef,
    changeReason: cleanOptionalText(input.changeReason, "변경 이유", 500),
  };
}

function validateAutomationDraft(
  value: unknown,
  requireCompilerPreview: boolean,
): CreateAutomationDraftInput & { compilerPreview?: CreateAutomationInput["compilerPreview"] } {
  if (!value || typeof value !== "object") {
    throw new AppError("VALIDATION_ERROR", "자동화 입력이 필요합니다.", 400);
  }
  const input = value as Partial<CreateAutomationInput> & { initialMemoryItems?: unknown };
  if (Object.prototype.hasOwnProperty.call(input, "initialMemoryItems")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "initialMemoryItems는 제거되었습니다. initialMemoryRecords를 사용하세요.",
      400,
    );
  }
  if (!input.outputTemplate || !outputTemplates.has(input.outputTemplate)) {
    throw new AppError("VALIDATION_ERROR", "지원하지 않는 결과 형식입니다.", 400);
  }
  if (
    (requireCompilerPreview && input.compilerPreview === undefined)
    || (input.compilerPreview !== undefined
      && (!input.compilerPreview || typeof input.compilerPreview !== "object" || Array.isArray(input.compilerPreview)))
  ) {
    throw new AppError("COMPILER_PREVIEW_INVALID", "최종 컴파일 미리보기 계약이 올바르지 않습니다.", 400);
  }
  let scheduleTriggers: ScheduleTriggerInput[];
  if (input.scheduleTriggers !== undefined) {
    if (!Array.isArray(input.scheduleTriggers) || input.scheduleTriggers.length < 1 || input.scheduleTriggers.length > 20) {
      throw new AppError("VALIDATION_ERROR", "일정 Trigger는 1~20개여야 합니다.", 400);
    }
    scheduleTriggers = input.scheduleTriggers.map(validateScheduleTriggerInput);
  } else {
    scheduleTriggers = [validateScheduleTriggerInput({
      label: "기본 일정",
      scheduleKind: input.scheduleKind,
      weekdays: input.weekdays,
      time: input.time,
      timezone: input.timezone,
      holidayPolicy: input.holidayPolicy,
      holidays: input.holidays,
      missedRunPolicy: "run_once",
      contextVariables: {},
      changeReason: "기존 단일 일정 생성",
    })];
  }
  const primarySchedule = scheduleTriggers[0];

  const initialMemoryRecords = Array.isArray(input.initialMemoryRecords)
    ? input.initialMemoryRecords
    : [];
  if (initialMemoryRecords.length > 50) {
    throw new AppError("VALIDATION_ERROR", "초기 메모리 레코드는 최대 50개입니다.", 400);
  }
  const recordIdentities = new Set<string>();
  const memoryRecords = initialMemoryRecords.map((record) => {
    const namespace = cleanText(record.namespace, "메모리 namespace", 120);
    const recordType = cleanText(record.recordType, "메모리 recordType", 120);
    const key = cleanOptionalText(record.key, "메모리 key", 160);
    const label = cleanText(record.label, "메모리 label", 160);
    if (!managementStates.has(record.managementState)) {
      throw new AppError("VALIDATION_ERROR", "메모리 관리 상태가 올바르지 않습니다.", 400);
    }
    const priority = Number(record.priority);
    if (!Number.isInteger(priority) || priority < 0 || priority > 100) {
      throw new AppError("VALIDATION_ERROR", "우선순위는 0~100 정수여야 합니다.", 400);
    }
    assertJsonValue(record.value, "메모리");
    const tags = Array.isArray(record.tags)
      ? [...new Set(record.tags.map((tag) => cleanText(tag, "태그", 80)))]
      : [];
    if (tags.length > 20) throw new AppError("VALIDATION_ERROR", "태그는 최대 20개입니다.", 400);
    if (key) {
      const identity = `${namespace}\u0000${recordType}\u0000${key}`.toLocaleLowerCase();
      if (recordIdentities.has(identity)) {
        throw new AppError("VALIDATION_ERROR", "메모리 namespace, recordType, key가 중복되었습니다.", 400);
      }
      recordIdentities.add(identity);
    }
    return {
      namespace,
      recordType,
      key,
      label,
      value: record.value,
      managementState: record.managementState,
      priority,
      tags,
    };
  });

  const domainInput = input.domain;
  let domain: CreateAutomationInput["domain"];
  if (domainInput) {
    if (!["generic", "user_defined", "predefined"].includes(domainInput.kind)) {
      throw new AppError("VALIDATION_ERROR", "도메인 제공 형태가 올바르지 않습니다.", 400);
    }
    if (!["schemaless", "json_schema"].includes(domainInput.memorySchemaMode)) {
      throw new AppError("VALIDATION_ERROR", "메모리 스키마 모드가 올바르지 않습니다.", 400);
    }
    if (domainInput.memorySchemaMode === "json_schema" && domainInput.kind !== "predefined") {
      if (!domainInput.memorySchema || typeof domainInput.memorySchema !== "object") {
        throw new AppError("VALIDATION_ERROR", "JSON Schema가 필요합니다.", 400);
      }
      const issues = validateSchemaDefinition(domainInput.memorySchema);
      if (issues.length) {
        throw new AppError("VALIDATION_ERROR", issues.map((issue) => issue.message).join(" "), 400);
      }
    }
    if (domainInput.reportSchema) {
      const issues = validateSchemaDefinition(domainInput.reportSchema);
      if (issues.length) throw new AppError("VALIDATION_ERROR", "결과 JSON Schema가 올바르지 않습니다.", 400);
    }
    const dataRequirements = Array.isArray(domainInput.dataRequirements)
      ? [...new Set(domainInput.dataRequirements.map((item) => cleanText(item, "데이터 요구사항", 120)))]
      : [];
    if (dataRequirements.length > 20) throw new AppError("VALIDATION_ERROR", "데이터 요구사항은 최대 20개입니다.", 400);
    if (domainInput.validationRules !== undefined && !Array.isArray(domainInput.validationRules)) {
      throw new AppError("VALIDATION_ERROR", "검증 규칙은 배열이어야 합니다.", 400);
    }
    const validationRules = (domainInput.validationRules ?? []) as DeclarativeValidationRule[];
    const ruleIssues = validateDeclarativeRuleDefinitions(validationRules);
    if (ruleIssues.length) {
      throw new AppError(
        "VALIDATION_ERROR",
        ruleIssues.map((issue) => `${issue.path}: ${issue.message}`).join(" "),
        400,
      );
    }
    const evidenceRequirements = domainInput.evidenceRequirements;
    const evidenceIssues = evidenceRequirements === undefined
      ? []
      : validateCurrentEvidenceRequirements(evidenceRequirements);
    if (evidenceIssues.length) {
      throw new AppError("VALIDATION_ERROR", evidenceIssues.join(" "), 400);
    }
    const evidenceQualityPolicy = domainInput.evidenceQualityPolicy;
    if (evidenceQualityPolicy !== undefined) {
      assertEvidenceQualityPolicy(evidenceQualityPolicy);
    }
    const declarativePublicationPolicy = domainInput.declarativePublicationPolicy;
    if (declarativePublicationPolicy !== undefined) {
      try {
        assertDeclarativePublicationPolicy(declarativePublicationPolicy);
      } catch (error) {
        throw new AppError(
          "DECLARATIVE_PUBLICATION_POLICY_INVALID",
          error instanceof Error ? error.message : "게시 정책이 올바르지 않습니다.",
          400,
        );
      }
    }
    const feedbackMappings = domainInput.feedbackMappings ?? [];
    if (!Array.isArray(feedbackMappings)) {
      throw new AppError("VALIDATION_ERROR", "피드백 mapping은 배열이어야 합니다.", 400);
    }
    const feedbackIssues = validateDeclarativeFeedbackMappings(feedbackMappings);
    if (feedbackIssues.length) {
      throw new AppError(
        "VALIDATION_ERROR",
        feedbackIssues.map((issue) => `${issue.path}: ${issue.message}`).join(" "),
        400,
      );
    }
    domain = {
      kind: domainInput.kind,
      packId: cleanText(domainInput.packId, "도메인 pack", 120),
      name: cleanText(domainInput.name, "도메인 이름", 120),
      description: cleanOptionalText(domainInput.description, "도메인 설명", 1_000),
      memorySchemaMode: domainInput.memorySchemaMode,
      memorySchema: domainInput.memorySchema,
      reportSchema: domainInput.reportSchema,
      promptFragment: cleanOptionalText(domainInput.promptFragment, "도메인 프롬프트", 8_000),
      dataRequirements,
      ...(evidenceRequirements === undefined ? {} : { evidenceRequirements }),
      evidenceQualityPolicy,
      declarativePublicationPolicy: declarativePublicationPolicy === undefined
        ? undefined
        : snapshotDeclarativePublicationPolicy(declarativePublicationPolicy),
      validationRules,
      feedbackMappings,
    };
  }

  return {
    name: cleanText(input.name, "이름", 120),
    description: typeof input.description === "string"
      ? input.description.trim().slice(0, 1_000)
      : "",
    scheduleKind: primarySchedule.scheduleKind,
    weekdays: primarySchedule.weekdays ?? [],
    time: primarySchedule.time,
    timezone: primarySchedule.timezone,
    holidayPolicy: primarySchedule.holidayPolicy,
    holidays: primarySchedule.holidays ?? [],
    scheduleTriggers,
    model: cleanText(input.model, "모델", 100),
    outputTemplate: input.outputTemplate,
    initialPromptInstruction: cleanText(
      input.initialPromptInstruction,
      "기본 프롬프트",
      20_000,
    ),
    initialOutputInstruction: cleanText(
      input.initialOutputInstruction,
      "출력 지침",
      8_000,
    ),
    domain,
    initialMemoryRecords: memoryRecords,
    activate: Boolean(input.activate),
    compilerPreview: input.compilerPreview,
  };
}

export function validateCreateAutomation(value: unknown): CreateAutomationInput {
  const input = validateAutomationDraft(value, true);
  return {
    ...input,
    compilerPreview: input.compilerPreview!,
  };
}

export function validateAutomationPreview(
  value: unknown,
): AutomationPreviewInput {
  if (
    value
    && typeof value === "object"
    && Object.prototype.hasOwnProperty.call(value, "compilerPreview")
  ) {
    throw new AppError("COMPILER_PREVIEW_INVALID", "미리보기 요청에는 이전 컴파일 계약을 보낼 수 없습니다.", 400);
  }
  const input = validateAutomationDraft(value, false);
  const maybeNow = (value as { now?: unknown }).now;
  return {
    ...input,
    now: typeof maybeNow === "string" ? maybeNow : undefined,
  };
}

export function validateUpdateAutomation(value: unknown): UpdateAutomationInput {
  if (!value || typeof value !== "object") {
    throw new AppError("VALIDATION_ERROR", "자동화 변경 입력이 필요합니다.", 400);
  }
  const input = value as Partial<UpdateAutomationInput>;
  if (!Number.isInteger(input.expectedRevision) || Number(input.expectedRevision) < 0) {
    throw new AppError("VALIDATION_ERROR", "현재 revision 값이 필요합니다.", 400);
  }
  if (input.scheduleKind !== undefined && !scheduleKinds.has(input.scheduleKind)) {
    throw new AppError("VALIDATION_ERROR", "지원하지 않는 반복 규칙입니다.", 400);
  }
  if (input.outputTemplate !== undefined && !outputTemplates.has(input.outputTemplate)) {
    throw new AppError("VALIDATION_ERROR", "지원하지 않는 결과 형식입니다.", 400);
  }
  if (
    input.holidayPolicy !== undefined
    && !["run", "skip"].includes(input.holidayPolicy)
  ) {
    throw new AppError("VALIDATION_ERROR", "휴일 정책이 올바르지 않습니다.", 400);
  }
  if (input.status !== undefined && !["active", "paused"].includes(input.status)) {
    throw new AppError("VALIDATION_ERROR", "자동화 상태가 올바르지 않습니다.", 400);
  }

  return {
    expectedRevision: input.expectedRevision as number,
    name: input.name === undefined ? undefined : cleanText(input.name, "이름", 120),
    description: input.description === undefined
      ? undefined
      : typeof input.description === "string"
        ? input.description.trim().slice(0, 1_000)
        : (() => {
            throw new AppError("VALIDATION_ERROR", "설명은 문자열이어야 합니다.", 400);
          })(),
    scheduleKind: input.scheduleKind,
    weekdays: input.weekdays,
    time: input.time,
    timezone: input.timezone,
    holidayPolicy: input.holidayPolicy,
    holidays: input.holidays,
    model: input.model === undefined ? undefined : cleanText(input.model, "모델", 100),
    outputTemplate: input.outputTemplate,
    status: input.status,
  };
}

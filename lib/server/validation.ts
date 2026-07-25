import { AppError } from "@/lib/server/errors";
import { validateScheduleDefinition } from "@/lib/schedule";
import type {
  AutomationPreviewInput,
  CreateAutomationInput,
  MemoryStatus,
  OutputTemplateType,
  ScheduleKind,
  UpdateAutomationInput,
} from "@/types/automation";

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
const outputTemplates = new Set<OutputTemplateType>([
  "briefing",
  "report",
  "checklist",
]);

export async function readJson<T>(request: Request): Promise<T> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_JSON_BYTES) {
    throw new AppError("PAYLOAD_TOO_LARGE", "요청 크기가 너무 큽니다.", 413);
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_JSON_BYTES) {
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

export function validateCreateAutomation(
  value: unknown,
): CreateAutomationInput {
  if (!value || typeof value !== "object") {
    throw new AppError("VALIDATION_ERROR", "자동화 입력이 필요합니다.", 400);
  }
  const input = value as Partial<CreateAutomationInput>;
  if (!input.scheduleKind || !scheduleKinds.has(input.scheduleKind)) {
    throw new AppError("VALIDATION_ERROR", "지원하지 않는 반복 규칙입니다.", 400);
  }
  if (!input.outputTemplate || !outputTemplates.has(input.outputTemplate)) {
    throw new AppError("VALIDATION_ERROR", "지원하지 않는 결과 형식입니다.", 400);
  }
  if (!["run", "skip"].includes(input.holidayPolicy ?? "")) {
    throw new AppError("VALIDATION_ERROR", "휴일 정책이 올바르지 않습니다.", 400);
  }
  try {
    validateScheduleDefinition({
      scheduleKind: input.scheduleKind,
      weekdays: input.weekdays,
      time: input.time ?? "",
      timezone: input.timezone ?? "",
      holidayPolicy: input.holidayPolicy,
      holidays: input.holidays,
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : "INVALID_SCHEDULE";
    throw new AppError("VALIDATION_ERROR", `일정 설정이 올바르지 않습니다: ${code}`, 400);
  }

  const initialMemoryItems = Array.isArray(input.initialMemoryItems)
    ? input.initialMemoryItems
    : [];
  if (initialMemoryItems.length > 50) {
    throw new AppError("VALIDATION_ERROR", "초기 메모리는 최대 50개입니다.", 400);
  }
  const subjects = new Set<string>();
  const memoryItems = initialMemoryItems.map((item) => {
    const subject = cleanText(item.subject, "메모리 주제", 160);
    const normalized = subject.toLocaleLowerCase();
    if (subjects.has(normalized)) {
      throw new AppError("VALIDATION_ERROR", "메모리 주제가 중복되었습니다.", 400);
    }
    subjects.add(normalized);
    if (!memoryStatuses.has(item.status)) {
      throw new AppError("VALIDATION_ERROR", "메모리 상태가 올바르지 않습니다.", 400);
    }
    const priority = Number(item.priority);
    if (!Number.isInteger(priority) || priority < 0 || priority > 100) {
      throw new AppError("VALIDATION_ERROR", "우선순위는 0~100 정수여야 합니다.", 400);
    }
    return {
      subject,
      status: item.status,
      priority,
      note: typeof item.note === "string"
        ? item.note.trim().slice(0, 1_000) || undefined
        : undefined,
    };
  });

  return {
    name: cleanText(input.name, "이름", 120),
    description: typeof input.description === "string"
      ? input.description.trim().slice(0, 1_000)
      : "",
    scheduleKind: input.scheduleKind,
    weekdays: input.weekdays ?? [],
    time: input.time ?? "",
    timezone: input.timezone ?? "",
    holidayPolicy: input.holidayPolicy as "run" | "skip",
    holidays: [...new Set(input.holidays ?? [])].sort(),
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
    initialMemoryItems: memoryItems,
    activate: Boolean(input.activate),
  };
}

export function validateAutomationPreview(
  value: unknown,
): AutomationPreviewInput {
  const input = validateCreateAutomation(value);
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

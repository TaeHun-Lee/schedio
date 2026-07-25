import { AppError } from "@/lib/server/errors";
import type {
  Automation,
  ExecutionInput,
  RunTrigger,
} from "@/types/automation";

const MAX_VARIABLES = 20;
const MAX_VARIABLE_LENGTH = 2_000;

function sanitizeVariables(value?: Record<string, string>) {
  const entries = Object.entries(value ?? {});
  if (entries.length > MAX_VARIABLES) {
    throw new AppError(
      "INPUT_LIMIT_EXCEEDED",
      `실행 변수는 최대 ${MAX_VARIABLES}개입니다.`,
      400,
    );
  }
  return Object.fromEntries(entries.map(([key, item]) => {
    const safeKey = key.trim().slice(0, 80);
    if (!safeKey || typeof item !== "string" || item.length > MAX_VARIABLE_LENGTH) {
      throw new AppError(
        "INPUT_VALIDATION_FAILED",
        "실행 변수 형식이 올바르지 않습니다.",
        400,
      );
    }
    return [safeKey, item.trim()];
  }));
}

export async function collectExecutionInput(input: {
  automation: Automation;
  trigger: RunTrigger;
  scheduledFor?: string;
  variables?: Record<string, string>;
  previousRunSummary?: string;
}): Promise<ExecutionInput> {
  // The core MVP's prompt-input adapter captures immutable run variables. New
  // external connectors must implement the same contract without changing the
  // execution pipeline.
  const capturedAt = new Date().toISOString();
  return {
    capturedAt,
    source: input.trigger === "scheduled"
      ? "scheduled"
      : input.trigger === "retry"
        ? "retry"
        : "manual",
    variables: {
      automationPurpose: input.automation.description,
      outputTemplate: input.automation.outputTemplate,
      timezone: input.automation.timezone,
      ...(input.scheduledFor ? { scheduledFor: input.scheduledFor } : {}),
      ...sanitizeVariables(input.variables),
    },
    previousRunSummary: input.previousRunSummary?.slice(0, 4_000),
  };
}

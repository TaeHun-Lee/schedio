import { canonicalPromptJson } from "./promptSerialization.ts";
import type { JsonValue } from "@/types/domain";

export const RESERVED_SERVER_INPUT_PREFIX = "__schedio_server.";

export const SERVER_OWNED_EXECUTION_VARIABLES = [
  "automationPurpose",
  "capturedAt",
  "domainDefinitionVersionId",
  "evidenceSnapshotId",
  "memorySnapshotId",
  "outputTemplate",
  "promptVersionId",
  "scheduledFor",
  "timezone",
  "triggerDefinitionId",
  "triggerLabel",
  "triggerVersionId",
] as const;

const reservedNames = new Set(SERVER_OWNED_EXECUTION_VARIABLES.map((key) => key.toLowerCase()));

export function isReservedExecutionVariableKey(key: string) {
  const normalized = key.trim().toLowerCase();
  return normalized.startsWith(RESERVED_SERVER_INPUT_PREFIX)
    || reservedNames.has(normalized);
}

export function assertCallerExecutionVariableKey(key: string) {
  if (isReservedExecutionVariableKey(key)) {
    throw new Error(`Execution variable '${key}' is server-owned.`);
  }
}

export function stringifyExecutionContextVariables(
  contextVariables: Record<string, JsonValue>,
) {
  return Object.fromEntries(Object.entries(contextVariables).map(([key, value]) => {
    assertCallerExecutionVariableKey(key);
    return [key, typeof value === "string" ? value : canonicalPromptJson(value)];
  }));
}

export function buildExecutionVariables(input: {
  automationPurpose: string;
  outputTemplate: string;
  timezone: string;
  scheduledFor?: string;
  callerVariables?: Record<string, string>;
}) {
  const callerVariables = Object.fromEntries(Object.entries(input.callerVariables ?? {}).map(([key, value]) => {
    assertCallerExecutionVariableKey(key);
    return [key, value];
  }));
  // Server fields are deliberately written last as a second defensive layer.
  return {
    ...callerVariables,
    automationPurpose: input.automationPurpose,
    outputTemplate: input.outputTemplate,
    timezone: input.timezone,
    ...(input.scheduledFor ? { scheduledFor: input.scheduledFor } : {}),
  };
}

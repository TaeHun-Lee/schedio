import { AppError } from "@/lib/server/errors";
import { resolveDomainPack } from "@/lib/domainRegistry";
import { collectEvidence } from "@/lib/evidenceFabric";
import {
  acquirePackProviderInputs,
  assertPackEvidenceProviderRefs,
} from "@/lib/trustedEvidenceProviderRuntime";
import { evidenceProviderCredential } from "@/lib/server/evidenceProviderCredentials";
import {
  buildExecutionVariables,
  isReservedExecutionVariableKey,
} from "@/lib/executionVariables";
import type {
  Automation,
  ExecutionInput,
  RunTrigger,
} from "@/types/automation";
import type {
  DomainPackRef,
  EvidenceCollectionCoverage,
  EvidenceRequirement,
  JsonValue,
  MemoryRecord,
} from "@/types/domain";

const MAX_VARIABLES = 20;
const MAX_VARIABLE_KEY_CODE_POINTS = 80;
const MAX_VARIABLE_LENGTH = 2_000;
export { RESERVED_SERVER_INPUT_PREFIX } from "@/lib/executionVariables";

export function sanitizeCallerVariables(value?: Record<string, string>) {
  const entries = Object.entries(value ?? {});
  if (entries.length > MAX_VARIABLES) {
    throw new AppError(
      "INPUT_LIMIT_EXCEEDED",
      `실행 변수는 최대 ${MAX_VARIABLES}개입니다.`,
      400,
    );
  }
  const normalizedKeys = new Set<string>();
  return Object.fromEntries(entries.map(([key, item]) => {
    const safeKey = key.trim();
    const normalizedKey = safeKey.toLowerCase();
    if (isReservedExecutionVariableKey(safeKey)) {
      throw new AppError(
        "INPUT_SERVER_NAMESPACE_RESERVED",
        "Execution variables cannot use the reserved server-input namespace.",
        400,
      );
    }
    if (
      !safeKey
      || [...safeKey].length > MAX_VARIABLE_KEY_CODE_POINTS
      || normalizedKeys.has(normalizedKey)
      || typeof item !== "string"
      || item.length > MAX_VARIABLE_LENGTH
    ) {
      throw new AppError(
        "INPUT_VALIDATION_FAILED",
        "실행 변수 형식이 올바르지 않습니다.",
        400,
      );
    }
    normalizedKeys.add(normalizedKey);
    return [safeKey, item.trim()];
  }));
}

export async function collectExecutionInput(input: {
  automation: Automation;
  trigger: RunTrigger;
  scheduledFor?: string;
  timezone?: string;
  variables?: Record<string, string>;
  previousRunSummary?: string;
  previousRunDomainData?: JsonValue;
}): Promise<ExecutionInput> {
  // The core MVP's prompt-input adapter captures immutable run variables. New
  // external connectors must implement the same contract without changing the
  // execution pipeline.
  const capturedAt = new Date().toISOString();
  return {
    capturedAt,
    source: input.trigger,
    variables: buildExecutionVariables({
      callerVariables: sanitizeCallerVariables(input.variables),
      automationPurpose: input.automation.description,
      outputTemplate: input.automation.outputTemplate,
      timezone: input.timezone ?? input.automation.timezone,
      scheduledFor: input.scheduledFor,
    }),
    previousRunSummary: input.previousRunSummary?.slice(0, 4_000),
    ...(input.previousRunDomainData === undefined
      ? {}
      : { previousRunDomainData: structuredClone(input.previousRunDomainData) }),
  };
}

export async function collectExecutionContext(input: {
  automation: Automation;
  trigger: RunTrigger;
  scheduledFor?: string;
  timezone?: string;
  variables?: Record<string, string>;
  previousRunSummary?: string;
  previousRunDomainData?: JsonValue;
  evidenceRequirements?: EvidenceRequirement[];
  packRef?: DomainPackRef;
  /** Exact pinned Memory data; provider inputs are derived only inside trusted Pack code. */
  memoryRecords?: readonly MemoryRecord[];
}) {
  const executionInput = await collectExecutionInput(input);
  const pack = resolveDomainPack(input.packRef ?? input.automation.domainPackId);
  const requirements = input.evidenceRequirements?.length
    ? input.evidenceRequirements
    : pack.evidenceRequirements;
  const serverInputs = pack.evidenceProviderRefs?.length
    ? await acquirePackProviderInputs({
        pack,
        expectedRefs: pack.evidenceProviderRefs,
        memoryRecords: input.memoryRecords ?? [],
        capturedAt: executionInput.capturedAt,
        credentialFor: evidenceProviderCredential,
      })
    : [];
  const collected = await collectEvidence({
    requirements,
    variables: executionInput.variables,
    capturedAt: executionInput.capturedAt,
    serverInputs,
  });
  assertPackEvidenceProviderRefs({
    pack,
    expectedRefs: pack.evidenceProviderRefs ?? [],
    items: collected.items,
  });
  const evidenceCoverage: EvidenceCollectionCoverage = collected.coverage;
  return {
    executionInput: {
      ...executionInput,
      ...(pack.evidenceProviderRefs?.length
        ? { evidenceProviderRefs: pack.evidenceProviderRefs }
        : {}),
    },
    evidenceItems: collected.items,
    evidenceCoverage,
    evidenceAdapterRefs: collected.adapterRefs,
  };
}

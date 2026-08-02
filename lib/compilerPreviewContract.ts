import {
  compilePromptContract,
  fingerprintPromptCompilerInput,
} from "./promptCompiler.ts";
import {
  canonicalPromptJson,
  promptDataFingerprint,
  snapshotPromptData,
} from "./promptSerialization.ts";
import type {
  AutomationCreateCompilerPreview,
  AutomationScheduleFinalPreview,
} from "@/types/automation";
import type { JsonValue } from "@/types/domain";

export type CompilerPreviewContractErrorCode =
  | "COMPILER_PREVIEW_INVALID"
  | "COMPILER_PREVIEW_MISMATCH"
  | "COMPILER_PREVIEW_STALE";

export class CompilerPreviewContractError extends Error {
  constructor(readonly code: CompilerPreviewContractErrorCode, message: string) {
    super(message);
    this.name = "CompilerPreviewContractError";
  }
}

/** Public create previews are short-lived, server-clock checked capabilities. */
export const COMPILER_PREVIEW_MAX_AGE_MS = 10 * 60 * 1_000;
export const COMPILER_PREVIEW_MAX_FUTURE_SKEW_MS = 30 * 1_000;

const CREATE_COMPILER_PREVIEW_KEYS = [
  "contractVersion",
  "capturedAt",
  "normalizedCreateInputFingerprint",
  "scheduleTriggers",
] as const;

function exactCreateCompilerPreviewData(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new CompilerPreviewContractError(
      "COMPILER_PREVIEW_INVALID",
      "The create compiler preview contract must be an ordinary data object.",
    );
  }
  const prototype = Object.getPrototypeOf(value);
  const ownKeys = Reflect.ownKeys(value);
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (
    (prototype !== Object.prototype && prototype !== null)
    || ownKeys.length !== CREATE_COMPILER_PREVIEW_KEYS.length
    || ownKeys.some((key) => typeof key !== "string" || !CREATE_COMPILER_PREVIEW_KEYS.includes(
      key as (typeof CREATE_COMPILER_PREVIEW_KEYS)[number],
    ))
    || CREATE_COMPILER_PREVIEW_KEYS.some((key) => {
      const descriptor = descriptors[key];
      return !descriptor
        || !descriptor.enumerable
        || !("value" in descriptor)
        || typeof descriptor.get === "function"
        || typeof descriptor.set === "function";
    })
  ) {
    throw new CompilerPreviewContractError(
      "COMPILER_PREVIEW_INVALID",
      "The create compiler preview contract must contain exactly four enumerable data fields.",
    );
  }
  return Object.fromEntries(CREATE_COMPILER_PREVIEW_KEYS.map((key) => [
    key,
    descriptors[key]!.value,
  ]));
}

export function snapshotCreateCompilerPreview(value: unknown, serverNow = new Date()) {
  const preview = snapshotPromptData(
    exactCreateCompilerPreviewData(value),
  ) as unknown as AutomationCreateCompilerPreview;
  const capturedAtMs = typeof preview.capturedAt === "string"
    ? new Date(preview.capturedAt).getTime()
    : Number.NaN;
  if (
    preview.contractVersion !== "schedio-create-compiler-preview-v1"
    || typeof preview.capturedAt !== "string"
    || Number.isNaN(capturedAtMs)
    || new Date(capturedAtMs).toISOString() !== preview.capturedAt
    || typeof preview.normalizedCreateInputFingerprint !== "string"
    || !Array.isArray(preview.scheduleTriggers)
    || preview.scheduleTriggers.length < 1
    || preview.scheduleTriggers.length > 20
  ) {
    throw new CompilerPreviewContractError(
      "COMPILER_PREVIEW_INVALID",
      "The create compiler preview contract is invalid.",
    );
  }
  const serverNowMs = serverNow.getTime();
  if (
    Number.isNaN(serverNowMs)
    || capturedAtMs < serverNowMs - COMPILER_PREVIEW_MAX_AGE_MS
    || capturedAtMs > serverNowMs + COMPILER_PREVIEW_MAX_FUTURE_SKEW_MS
  ) {
    throw new CompilerPreviewContractError(
      "COMPILER_PREVIEW_STALE",
      "The create compiler preview is outside the allowed server-clock window.",
    );
  }
  return snapshotPromptData({
    contractVersion: preview.contractVersion,
    capturedAt: preview.capturedAt,
    normalizedCreateInputFingerprint: preview.normalizedCreateInputFingerprint,
    scheduleTriggers: preview.scheduleTriggers,
  }) as unknown as AutomationCreateCompilerPreview;
}

export function fingerprintNormalizedCreateInput(normalizedCreateInput: JsonValue) {
  return promptDataFingerprint(normalizedCreateInput);
}

export async function buildCreateCompilerPreview(input: {
  capturedAt: string;
  normalizedCreateInput: JsonValue;
  scheduleTriggers: AutomationScheduleFinalPreview[];
}): Promise<AutomationCreateCompilerPreview> {
  return {
    contractVersion: "schedio-create-compiler-preview-v1",
    capturedAt: input.capturedAt,
    normalizedCreateInputFingerprint: await fingerprintNormalizedCreateInput(input.normalizedCreateInput),
    scheduleTriggers: JSON.parse(JSON.stringify(input.scheduleTriggers)) as AutomationScheduleFinalPreview[],
  };
}

export async function assertCreateCompilerPreviewParity(input: {
  submitted: AutomationCreateCompilerPreview;
  normalizedCreateInput: JsonValue;
  regeneratedSchedules: AutomationScheduleFinalPreview[];
  serverNow?: Date;
}) {
  const submitted = snapshotCreateCompilerPreview(input.submitted, input.serverNow);
  const expectedInputFingerprint = await fingerprintNormalizedCreateInput(input.normalizedCreateInput);
  if (submitted.normalizedCreateInputFingerprint !== expectedInputFingerprint) {
    throw new CompilerPreviewContractError(
      "COMPILER_PREVIEW_STALE",
      "The normalized create input changed after final preview.",
    );
  }
  if (submitted.scheduleTriggers.length !== input.regeneratedSchedules.length) {
    throw new CompilerPreviewContractError(
      "COMPILER_PREVIEW_MISMATCH",
      "The schedule compiler input count changed after final preview.",
    );
  }
  for (const [index, submittedSchedule] of submitted.scheduleTriggers.entries()) {
    const regenerated = input.regeneratedSchedules[index];
    const fingerprint = await fingerprintPromptCompilerInput(regenerated.compilerInput);
    if (
      submittedSchedule.compilerInputFingerprint !== fingerprint
      || submittedSchedule.compilerInputFingerprint !== regenerated.compilerInputFingerprint
      || compilePromptContract(submittedSchedule.compilerInput) !== submittedSchedule.compiledPrompt
      || canonicalPromptJson(submittedSchedule) !== canonicalPromptJson(regenerated)
    ) {
      throw new CompilerPreviewContractError(
        "COMPILER_PREVIEW_MISMATCH",
        `Schedule ${index + 1} changed after final preview.`,
      );
    }
  }
  return submitted;
}

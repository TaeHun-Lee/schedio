import type {
  ExecutionInput,
  PromptCompilerInputContract,
} from "@/types/automation";
import { canonicalPromptJson } from "./promptSerialization.ts";

export class CompilerLineageIntegrityError extends Error {
  readonly code = "PINNED_COMPILER_INPUT_MISMATCH";

  constructor(message: string) {
    super(message);
    this.name = "CompilerLineageIntegrityError";
  }
}

export interface ScheduledTriggerCompilerLineage {
  promptCompilerVersion: string;
  compilerBaseContract: PromptCompilerInputContract | null;
  compilerBaseFingerprint: string | null;
}

export function allowLegacyCompilerLineageForArtifact(
  compatibilityMode: "current_verified" | "legacy_unverified",
) {
  return compatibilityMode === "legacy_unverified";
}

export function assertExactCompilerLineageIdentity(input: {
  checkpointCompilerVersion: string;
  executionInput: ExecutionInput;
  scheduledTrigger?: ScheduledTriggerCompilerLineage;
  allowLegacyAllAbsent: boolean;
}): "verified" | "legacy_all_absent" {
  const lineage = [
    input.executionInput.compilerInputContract,
    input.executionInput.compilerInputFingerprint,
    input.executionInput.compilerBaseContract,
    input.executionInput.compilerBaseFingerprint,
    input.executionInput.compilerDerivation,
    input.executionInput.compilerDerivationFingerprint,
  ];
  if (lineage.every((value) => value === undefined)) {
    if (input.allowLegacyAllAbsent) {
      if (input.scheduledTrigger && (
        input.scheduledTrigger.promptCompilerVersion !== input.checkpointCompilerVersion
        || input.scheduledTrigger.compilerBaseContract !== null
        || input.scheduledTrigger.compilerBaseFingerprint !== null
      )) {
        throw new CompilerLineageIntegrityError(
          "Legacy all-absent lineage does not match the scheduled trigger compiler identity.",
        );
      }
      return "legacy_all_absent";
    }
    throw new CompilerLineageIntegrityError("Current compiler input lineage is missing.");
  }
  if (lineage.some((value) => value === undefined)) {
    throw new CompilerLineageIntegrityError("Pinned compiler input lineage is incomplete.");
  }

  const contract = input.executionInput.compilerInputContract!;
  const resolvedFingerprint = input.executionInput.compilerInputFingerprint!;
  const baseContract = input.executionInput.compilerBaseContract!;
  const baseFingerprint = input.executionInput.compilerBaseFingerprint!;
  const derivation = input.executionInput.compilerDerivation!;
  if (
    contract.compilerVersion !== input.checkpointCompilerVersion
    || baseContract.compilerVersion !== input.checkpointCompilerVersion
    || derivation.compilerVersion !== input.checkpointCompilerVersion
    || derivation.baseCompilerInputFingerprint !== baseFingerprint
    || derivation.resolvedCompilerInputFingerprint !== resolvedFingerprint
  ) {
    throw new CompilerLineageIntegrityError(
      "Checkpoint, resolved input, base input, and derivation compiler identities do not match.",
    );
  }

  if (input.scheduledTrigger && (
    input.scheduledTrigger.promptCompilerVersion !== input.checkpointCompilerVersion
    || !input.scheduledTrigger.compilerBaseContract
    || !input.scheduledTrigger.compilerBaseFingerprint
    || input.scheduledTrigger.compilerBaseFingerprint !== baseFingerprint
    || canonicalPromptJson(input.scheduledTrigger.compilerBaseContract)
      !== canonicalPromptJson(baseContract)
  )) {
    throw new CompilerLineageIntegrityError(
      "The scheduled trigger compiler base lineage does not match the execution checkpoint.",
    );
  }
  return "verified";
}

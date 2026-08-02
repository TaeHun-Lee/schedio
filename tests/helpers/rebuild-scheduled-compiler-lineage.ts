import { createHash } from "node:crypto";
import process from "node:process";
import {
  buildPromptCompilerDerivation,
  compilePromptContract,
  fingerprintPromptCompilerDerivation,
  fingerprintPromptCompilerInput,
} from "../../lib/promptCompiler.ts";
import type { ExecutionInput } from "../../types/automation.ts";

type Request = {
  executionInputJson: string;
  scheduledFor: string;
  evidenceSnapshotId: string;
  triggerDefinitionId: string;
  triggerVersionId: string;
  promptVersionId: string;
  memorySnapshotId: string;
  compilerBaseFingerprint: string;
};

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
const request = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Request;
const executionInput = JSON.parse(request.executionInputJson) as ExecutionInput;
if (!executionInput.compilerInputContract || !executionInput.compilerBaseContract) {
  throw new Error("Scheduled execution input is missing its compiler contracts.");
}
const compilerInputContract = executionInput.compilerInputContract;
const compilerBaseContract = executionInput.compilerBaseContract;

executionInput.variables.scheduledFor = request.scheduledFor;
compilerInputContract.trigger.scheduledFor = request.scheduledFor;
compilerInputContract.evidence.snapshotId = request.evidenceSnapshotId;

const compilerInputFingerprint = await fingerprintPromptCompilerInput(
  compilerInputContract,
);
const compilerBaseFingerprint = await fingerprintPromptCompilerInput(
  compilerBaseContract,
);
if (compilerBaseFingerprint !== request.compilerBaseFingerprint) {
  throw new Error(
    `Stored compiler base fingerprint does not match its authoritative contract: ${request.compilerBaseFingerprint} !== ${compilerBaseFingerprint}`,
  );
}
const compilerDerivation = buildPromptCompilerDerivation({
  baseCompilerInputFingerprint: compilerBaseFingerprint,
  resolvedCompilerInputFingerprint: compilerInputFingerprint,
  triggerDefinitionId: request.triggerDefinitionId,
  triggerVersionId: request.triggerVersionId,
  scheduledFor: request.scheduledFor,
  promptVersionId: request.promptVersionId,
  memorySnapshotId: request.memorySnapshotId,
  evidenceSnapshotId: request.evidenceSnapshotId,
  previousResultArtifactId:
    compilerInputContract.previousRun.resultArtifactId,
});
const compilerDerivationFingerprint = await fingerprintPromptCompilerDerivation(
  compilerDerivation,
);

executionInput.compilerInputFingerprint = compilerInputFingerprint;
executionInput.compilerBaseFingerprint = compilerBaseFingerprint;
executionInput.compilerDerivation = compilerDerivation;
executionInput.compilerDerivationFingerprint = compilerDerivationFingerprint;

const compiledPrompt = compilePromptContract(compilerInputContract);
const executionInputJson = JSON.stringify(executionInput);
const inputHash = createHash("sha256").update(executionInputJson).digest("hex");

process.stdout.write(JSON.stringify({
  executionInputJson,
  compilerInputFingerprint,
  compilerBaseFingerprint,
  compilerDerivationJson: JSON.stringify(compilerDerivation),
  compilerDerivationFingerprint,
  compiledPrompt,
  inputHash,
}));

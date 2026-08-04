import {
  and,
  asc,
  desc,
  eq,
  inArray,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { getD1, getDb } from "@/db";
import {
  attentionItems,
  automations,
  automationTriggers,
  domainDefinitionVersions,
  evidenceSnapshots,
  executionCheckpoints,
  executionRuns,
  memorySchemaVersions,
  memoryMutationProposals,
  memorySnapshots,
  promptVersions,
  replayScenarios,
  resultArtifacts,
  runIntents,
  scheduleTriggerDefinitionVersions,
} from "@/db/schema";
import { listDomainPacks, resolveDomainPack } from "@/lib/domainRegistry";
import {
  allowLegacyCompilerLineageForArtifact,
  assertExactCompilerLineageIdentity,
} from "@/lib/compilerLineage";
import {
  assertEvidenceInputAuthorities,
  evidenceAdapterFailureIdentity,
  resolveEvidenceAdapterRefs,
} from "@/lib/evidenceFabric";
import {
  assertEvidenceQualityDecisionIntegrity,
  createTrustedQualityPolicyRef,
  evaluateEvidenceQuality,
  isExactQualityPolicyRef,
} from "@/lib/evidenceQuality";
import {
  createTrustedPublicationPolicyRef,
  isExactPublicationPolicyRef,
} from "@/lib/declarativePublicationPolicy";
import {
  buildPromptCompilerInput,
  buildPromptCompilerDerivation,
  compilePromptContract,
  fingerprintPromptCompilerDerivation,
  fingerprintPromptCompilerInput,
  PROMPT_COMPILER_VERSION,
  promptTriggerLabel,
  replayCompiledPrompt,
} from "@/lib/promptCompiler";
import { validateJsonSchema } from "@/lib/memoryKernel";
import { evaluateResult } from "@/lib/resultEvaluator";
import {
  assertPinnedPublicationPipeline,
  assertStoredPublicationDecision,
  evaluatePublication,
  publicationPipelineIdentity,
  PublicationEvaluatorError,
} from "@/lib/publicationEvaluator";
import {
  adaptValidationSummary,
  evidenceItemsForArtifact,
  projectStructuredResultSources,
  ResultIntegrityError,
} from "@/lib/resultIntegrity";
import { adaptStoredStructuredResult } from "@/lib/resultSchema";
import {
  assertPinnedRunEvidenceLineage,
  assertPinnedRunIntentEvidenceLineage,
  projectRunEvidenceRequirements,
  RunEvidenceIntegrityError,
} from "@/lib/runEvidence";
import {
  retryBackoffMs,
  scheduleDispatchDecision,
  scheduleTriggerDispatchError,
  scheduledIdempotencyKey,
} from "@/lib/executionReliability";
import { calculateNextRunAt } from "@/lib/schedule";
import { canonicalPromptJson } from "@/lib/promptSerialization";
import {
  encodeRunCursor,
  parseRunPageQuery,
  RunCursorValidationError,
} from "@/lib/runCursor";
import {
  createPinnedModelProfile,
  evaluatePinnedModelCostLimit,
  pinModelCostEnvelope,
  summarizeModelCostObservations,
  type ModelCostGateDecision,
} from "@/lib/modelPricing";
import {
  reuseEvidenceCollectionCoverage,
  summarizeAdapterOperationalMetrics,
} from "@/lib/adapterObservability";
import {
  PRE_SNAPSHOT_FAILURE_EVENT_TYPE,
  withPreSnapshotFailureObservation,
  type PreSnapshotFailureStage,
} from "@/lib/preSnapshotFailureObservation";
import {
  buildExecutionVariables,
  isReservedExecutionVariableKey,
  stringifyExecutionContextVariables,
} from "@/lib/executionVariables";
import { CalendarProviderRegistryError } from "@/lib/calendarProviderRegistry";
import {
  assertPackEvidenceProviderRefs,
  evidenceProviderReadiness,
} from "@/lib/trustedEvidenceProviderRuntime";
import type { RequestActor } from "@/lib/server/auth";
import { AppError } from "@/lib/server/errors";
import { deliverRunResults, retryDueDeliveries } from "@/lib/server/deliveryService";
import {
  collectExecutionContext,
  sanitizeCallerVariables,
} from "@/lib/server/inputAdapters";
import {
  mapDomainDefinitionVersion,
  mapMemorySchemaVersion,
  mapMemorySnapshot,
  persistResultSuggestionProposals,
} from "@/lib/server/memoryKernelRepository";
import {
  assertModelExecutionCost,
  executeModel,
  ModelGatewayError,
} from "@/lib/server/modelGateway";
import { notifyBestEffort } from "@/lib/server/notificationService";
import {
  assertOwnedAutomation,
  createId,
  mapAutomation,
  mapEvidenceCollectionCoverage,
  mapRun,
  recordOperation,
} from "@/lib/server/schedioRepository";
import {
  rawOutputStorageKey,
  redactSensitiveText,
  safeErrorMessage,
} from "@/lib/server/security";
import { getRuntimeEnv } from "@/lib/server/runtimeEnv";
import { evidenceProviderCredentialConfigured } from "@/lib/server/evidenceProviderCredentials";
import { executeObservedSchedulerTick } from "@/lib/schedulerHeartbeat";
import { appendSchedulerTickObservation } from "@/lib/server/schedulerTickRepository";
import type {
  ArtifactCompatibility,
  ErrorStage,
  ExecutionInput,
  PromptCompilerInputContract,
  PromptVersion,
  ResultArtifactProvenance,
  RunEvidencePayload,
  RunPagePayload,
  RunTrigger,
  StructuredResult,
  StructuredResultView,
} from "@/types/automation";
import type {
  DomainPackRef,
  EvidenceCollectionCoverage,
  EvidenceItem,
  EvidenceQualityDecision,
  EvidenceRequirement,
  ExactPublicationPolicyRef,
  JsonValue,
  PublicationPipelineRef,
} from "@/types/domain";
import type {
  EvidenceAdapterRef,
  ModelProfileRef,
  QualityPolicyRef,
  ReportValidationSummary,
  ResultSchemaRef,
} from "@/types/platform";

const LEASE_MS = 90_000;
const MODEL_TIMEOUT_MS = 45_000;
const MAX_ATTEMPTS = 3;
const MAX_DAILY_RUNS = 50;
const LEGACY_COMPILER_INPUT_IDENTITIES = new Set([
  "schedio-prompt-compiler-v2",
  "schedio-prompt-compiler-v3",
]);

function isConstraintError(error: unknown) {
  const message = error && typeof error === "object" && "message" in error
    ? String((error as { message: unknown }).message)
    : String(error);
  return /unique|constraint/i.test(message);
}
const MAX_CONCURRENT_RUNS = 1;
const RAW_OUTPUT_R2_THRESHOLD = 64 * 1024;
/** Read compatibility identity for pre-publication-pipeline checkpoints. */
export const RESULT_VALIDATOR_VERSION = "schedio-result-validator-v2";
const CURRENT_PUBLICATION_PIPELINE_PREFIX = "schedio-publication-pipeline-v2:";

type PublicationLineageVerification = "exact" | "historical_null" | "legacy";

export function projectPublicationLineageReadVerification(
  lineage: PublicationLineageVerification,
): "verified" | "legacy_unverified" {
  return lineage === "exact" ? "verified" : "legacy_unverified";
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function sameJson(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function exactObjectKeys(value: unknown, keys: readonly string[]) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length
    && keys.every((key) => Object.hasOwn(value, key)));
}

/** Build the only structured ref accepted for a current publication pipeline. */
export function buildPublicationPipelineRef(
  pack: ReturnType<typeof resolveDomainPack>,
  policyRef: ExactPublicationPolicyRef,
): PublicationPipelineRef {
  const identity = publicationPipelineIdentity(pack, policyRef);
  if (!identity.startsWith(CURRENT_PUBLICATION_PIPELINE_PREFIX)) {
    throw new PublicationEvaluatorError(
      "PUBLICATION_PIPELINE_REF_INVALID",
      "The current publication pipeline identity is unavailable.",
    );
  }
  const payload = JSON.parse(identity.slice(CURRENT_PUBLICATION_PIPELINE_PREFIX.length)) as Omit<
    PublicationPipelineRef,
    "contractVersion" | "identity"
  >;
  const ref: PublicationPipelineRef = {
    contractVersion: "schedio-publication-pipeline-ref-v1",
    identity,
    genericEvaluatorRef: payload.genericEvaluatorRef,
    declarativePolicyRef: payload.declarativePolicyRef,
    packRef: payload.packRef,
    packEvaluatorRef: payload.packEvaluatorRef,
  };
  assertExactPublicationPipelineRef({ pack, policyRef, identity, ref });
  return structuredClone(ref);
}

export function assertExactPublicationPipelineRef(input: {
  pack: ReturnType<typeof resolveDomainPack>;
  policyRef: ExactPublicationPolicyRef;
  identity: string;
  ref: PublicationPipelineRef | null | undefined;
}) {
  const expectedIdentity = publicationPipelineIdentity(input.pack, input.policyRef);
  const value = input.ref;
  if (!value
    || !exactObjectKeys(value, [
      "contractVersion", "identity", "genericEvaluatorRef",
      "declarativePolicyRef", "packRef", "packEvaluatorRef",
    ])
    || value.contractVersion !== "schedio-publication-pipeline-ref-v1"
    || value.identity !== input.identity
    || value.identity !== expectedIdentity) {
    throw new PublicationEvaluatorError(
      "PUBLICATION_PIPELINE_REF_MISMATCH",
      "The structured publication pipeline reference does not match its validator identity.",
    );
  }
  const expected = {
    contractVersion: "schedio-publication-pipeline-ref-v1",
    identity: expectedIdentity,
    ...JSON.parse(expectedIdentity.slice(CURRENT_PUBLICATION_PIPELINE_PREFIX.length)),
  };
  if (!sameJson(value, expected)) {
    throw new PublicationEvaluatorError(
      "PUBLICATION_PIPELINE_REF_MISMATCH",
      "The structured publication pipeline reference does not match the exact policy, Pack, or evaluator refs.",
    );
  }
}

export function resolvePublicationPipelineRefForWrite(input: {
  pack: ReturnType<typeof resolveDomainPack>;
  policyRef?: ExactPublicationPolicyRef;
  identity: string;
  pinnedHistoricalInput: boolean;
  ref?: PublicationPipelineRef;
}) {
  if (!input.identity.startsWith(CURRENT_PUBLICATION_PIPELINE_PREFIX)) {
    if (input.ref) {
      throw new PublicationEvaluatorError(
        "PUBLICATION_PIPELINE_REF_MISMATCH",
        "A historical validator cannot carry a current publication pipeline reference.",
      );
    }
    return undefined;
  }
  if (!input.policyRef) {
    throw new PublicationEvaluatorError(
      "PUBLICATION_PIPELINE_POLICY_REF_MISSING",
      "A current publication pipeline requires its exact policy reference.",
    );
  }
  if (input.pinnedHistoricalInput && !input.ref) {
    throw new PublicationEvaluatorError(
      "PUBLICATION_PIPELINE_REF_MISSING",
      "A current write cannot synthesize a missing historical publication pipeline reference.",
    );
  }
  const ref = input.ref ?? buildPublicationPipelineRef(input.pack, input.policyRef);
  assertExactPublicationPipelineRef({
    pack: input.pack,
    policyRef: input.policyRef,
    identity: input.identity,
    ref,
  });
  return structuredClone(ref);
}

async function trustedPublicationPolicyRef(
  domainDefinition: ReturnType<typeof mapDomainDefinitionVersion>,
) {
  try {
    return await createTrustedPublicationPolicyRef({
      domainDefinitionVersionId: domainDefinition.id,
      domainDefinitionVersion: domainDefinition.version,
      policy: domainDefinition.declarativePublicationPolicy,
      storedPolicyDigest: domainDefinition.declarativePublicationPolicyDigest,
      storedEvaluatorVersion: domainDefinition.declarativePublicationEvaluatorVersion,
    });
  } catch (error) {
    throw new AppError(
      "PINNED_PUBLICATION_POLICY_MISMATCH",
      error instanceof Error ? error.message : "Pinned publication policy is unavailable.",
      409,
    );
  }
}

function runPackRef(row: typeof executionRuns.$inferSelect): DomainPackRef {
  return {
    id: row.packId,
    version: row.packVersion,
    contractVersion: row.packContractVersion as "1.0",
    implementationDigest: row.packImplementationDigest,
  };
}

function mapRunWithPublicationPipeline(
  row: typeof executionRuns.$inferSelect,
  artifact?: typeof resultArtifacts.$inferSelect,
  artifactId?: string,
  publicationLineage: PublicationLineageVerification = "legacy",
) {
  return {
    ...mapRun(row, artifact, artifactId),
    publicationPipelineRef: row.publicationPipelineRefJson ?? undefined,
    publicationVerification: projectPublicationLineageReadVerification(publicationLineage),
  };
}

function assertPinnedEvidenceContext(input: {
  run: typeof executionRuns.$inferSelect;
  checkpoint: typeof executionCheckpoints.$inferSelect | undefined;
  evidence: typeof evidenceSnapshots.$inferSelect | undefined;
  domainDefinition: ReturnType<typeof mapDomainDefinitionVersion>;
}) {
  const { run, checkpoint, evidence, domainDefinition } = input;
  if (!checkpoint || !evidence) {
    throw new RunEvidenceIntegrityError("Pinned evidence records are incomplete.");
  }
  assertPinnedRunEvidenceLineage({
    run: {
      id: run.id,
      automationId: run.automationId,
      checkpointId: run.checkpointId,
      evidenceSnapshotId: run.evidenceSnapshotId,
      domainDefinitionVersion: run.domainDefinitionVersion,
      packRef: runPackRef(run),
      qualityPolicyRef: run.qualityPolicyRefJson,
      qualityDecision: run.evidenceQualityDecisionJson,
    },
    checkpoint: {
      id: checkpoint.id,
      runId: checkpoint.runId,
      automationId: checkpoint.automationId,
      evidenceSnapshotId: checkpoint.evidenceSnapshotId,
      domainDefinitionVersion: checkpoint.domainDefinitionVersion,
      packRef: checkpoint.packRefJson,
      requirements: checkpoint.evidenceRequirementsJson,
      qualityPolicyRef: checkpoint.qualityPolicyRefJson,
      qualityDecision: checkpoint.evidenceQualityDecisionJson,
    },
    evidence: {
      id: evidence.id,
      runId: evidence.runId,
      automationId: evidence.automationId,
      domainDefinitionVersion: evidence.domainDefinitionVersion,
      packRef: evidence.packRefJson,
      qualityDecision: evidence.evidenceQualityDecisionJson,
    },
    domain: {
      version: domainDefinition.version,
      packRef: domainDefinition.packRef,
      requirements: domainDefinition.evidenceRequirements,
    },
  });
}

function assertPinnedPublicationLineage(input: {
  run: typeof executionRuns.$inferSelect;
  checkpoint: typeof executionCheckpoints.$inferSelect;
  evidence: typeof evidenceSnapshots.$inferSelect;
  intent?: typeof runIntents.$inferSelect;
  domainDefinition: ReturnType<typeof mapDomainDefinitionVersion>;
  allowHistoricalNull: boolean;
}): PublicationLineageVerification {
  const { run, checkpoint, evidence, intent, domainDefinition } = input;
  if (
    checkpoint.runId !== run.id
    || checkpoint.automationId !== run.automationId
    || evidence.runId !== run.id
    || evidence.automationId !== run.automationId
    || (run.runIntentId
      ? !intent
        || intent.id !== run.runIntentId
        || checkpoint.runIntentId !== intent.id
        || intent.automationId !== run.automationId
      : checkpoint.runIntentId !== null)
  ) {
    throw new ResultIntegrityError(
      "PUBLICATION_PIPELINE_PARENT_MISMATCH",
      "Publication pipeline parents do not match the immutable run lineage.",
    );
  }

  const identity = checkpoint.resultValidatorVersion;
  const current = identity.startsWith(CURRENT_PUBLICATION_PIPELINE_PREFIX);
  const refs = [
    run.publicationPipelineRefJson,
    checkpoint.publicationPipelineRefJson,
    evidence.publicationPipelineRefJson,
    ...(intent ? [intent.publicationPipelineRefJson] : []),
  ];
  const presentRefs = refs.filter((value) => value !== null);
  if (!current) {
    if (presentRefs.length) {
      throw new ResultIntegrityError(
        "PUBLICATION_PIPELINE_REF_MISMATCH",
        "A historical validator cannot carry a current publication pipeline reference.",
      );
    }
    const pack = resolveDomainPack(runPackRef(run));
    assertPinnedPublicationPipeline(pack, identity, { allowLegacyGeneric: true });
    return "legacy";
  }
  if (!presentRefs.length) {
    if (!input.allowHistoricalNull) {
      throw new ResultIntegrityError(
        "PUBLICATION_PIPELINE_REF_MISSING",
        "Current writes require the exact structured publication pipeline reference.",
      );
    }
    if (!checkpoint.publicationPolicyRefJson
      || !sameJson(run.publicationPolicyRefJson, checkpoint.publicationPolicyRefJson)
      || (intent && !sameJson(intent.publicationPolicyRefJson, checkpoint.publicationPolicyRefJson))) {
      throw new ResultIntegrityError(
        "PUBLICATION_POLICY_REF_MISMATCH",
        "Historical publication policy lineage is incomplete.",
      );
    }
    const pack = resolveDomainPack(runPackRef(run));
    assertPinnedPublicationPipeline(pack, identity, {
      policyRef: checkpoint.publicationPolicyRefJson,
    });
    return "historical_null";
  }
  if (presentRefs.length !== refs.length) {
    throw new ResultIntegrityError(
      "PUBLICATION_PIPELINE_REF_MISMATCH",
      "Publication pipeline lineage is only partially stored.",
    );
  }

  const ref = checkpoint.publicationPipelineRefJson!;
  const policyRef = checkpoint.publicationPolicyRefJson;
  const pack = resolveDomainPack(runPackRef(run));
  if (!isExactPublicationPolicyRef(policyRef)
    || !sameJson(run.publicationPolicyRefJson, policyRef)
    || !sameJson(evidence.publicationPolicyRefJson, policyRef)
    || (intent && !sameJson(intent.publicationPolicyRefJson, policyRef))
    || !sameJson(run.publicationPipelineRefJson, ref)
    || !sameJson(evidence.publicationPipelineRefJson, ref)
    || (intent && !sameJson(intent.publicationPipelineRefJson, ref))
    || !sameJson(ref.packRef, runPackRef(run))
    || !sameJson(ref.packRef, checkpoint.packRefJson)
    || !sameJson(ref.packRef, evidence.packRefJson)
    || (intent && !sameJson(ref.packRef, intent.packRefJson))
    || ref.identity !== identity
    || (intent && intent.resultValidatorVersion !== identity)
    || policyRef.domainDefinitionVersionId !== domainDefinition.id
    || policyRef.domainDefinitionVersion !== domainDefinition.version
    || policyRef.contractVersion !== domainDefinition.declarativePublicationPolicy.contractVersion
    || policyRef.policyVersion !== domainDefinition.declarativePublicationPolicy.policyVersion
    || policyRef.policyDigest !== domainDefinition.declarativePublicationPolicyDigest
    || policyRef.evaluatorVersion !== domainDefinition.declarativePublicationEvaluatorVersion) {
    throw new ResultIntegrityError(
      "PUBLICATION_PIPELINE_LINEAGE_MISMATCH",
      "Intent, Run, EvidenceSnapshot, and Checkpoint publication lineage does not match.",
    );
  }
  assertExactPublicationPipelineRef({ pack, policyRef, identity, ref });
  return "exact";
}

function assertPinnedArtifactContext(input: {
  run: typeof executionRuns.$inferSelect;
  checkpoint: typeof executionCheckpoints.$inferSelect | undefined;
  evidence: typeof evidenceSnapshots.$inferSelect | undefined;
  intent?: typeof runIntents.$inferSelect;
  domainDefinition: ReturnType<typeof mapDomainDefinitionVersion>;
  triggerVersion: typeof scheduleTriggerDefinitionVersions.$inferSelect | undefined;
  allowHistoricalPublicationPipeline?: boolean;
}): PublicationLineageVerification {
  const { run, checkpoint, domainDefinition, triggerVersion } = input;
  const compilerTrigger = run.inputJson.compilerInputContract?.trigger;
  const expectedTriggerLabel = run.trigger === "scheduled"
    ? triggerVersion?.label ?? triggerLabels[run.trigger]
    : triggerLabels[run.trigger];
  assertPinnedEvidenceContext(input);
  if (
    !checkpoint
    || checkpoint.promptVersionId !== run.promptVersionId
    || checkpoint.memorySnapshotId !== run.memorySnapshotId
    || checkpoint.memorySchemaVersion !== run.memorySchemaVersion
    || !sameJson(checkpoint.contextVariablesJson, run.contextVariablesJson)
    || (compilerTrigger && (
      compilerTrigger.label !== expectedTriggerLabel
      || compilerTrigger.scheduledFor !== (checkpoint.scheduledFor ?? null)
      || !sameJson(compilerTrigger.contextVariables, checkpoint.contextVariablesJson)
    ))
    || checkpoint.resultSchemaRefJson?.domainDefinitionVersionId !== domainDefinition.id
    || !sameJson(checkpoint.resultSchemaRefJson?.schema ?? null, domainDefinition.reportSchema ?? null)
    || (checkpoint.resultValidatorVersion.startsWith("schedio-publication-pipeline-v2:") && (
      !checkpoint.publicationPolicyRefJson
      || !sameJson(checkpoint.publicationPolicyRefJson, run.publicationPolicyRefJson)
      || checkpoint.publicationPolicyRefJson.domainDefinitionVersionId !== domainDefinition.id
      || checkpoint.publicationPolicyRefJson.domainDefinitionVersion !== domainDefinition.version
      || checkpoint.publicationPolicyRefJson.contractVersion !== domainDefinition.declarativePublicationPolicy.contractVersion
      || checkpoint.publicationPolicyRefJson.policyVersion !== domainDefinition.declarativePublicationPolicy.policyVersion
      || checkpoint.publicationPolicyRefJson.policyDigest !== domainDefinition.declarativePublicationPolicyDigest
      || checkpoint.publicationPolicyRefJson.evaluatorVersion !== domainDefinition.declarativePublicationEvaluatorVersion
    ))
    || (run.trigger === "scheduled" && (
      !run.triggerDefinitionId
      || !run.triggerVersionId
      || checkpoint.triggerId !== run.triggerDefinitionId
      || checkpoint.triggerVersionId !== run.triggerVersionId
      || checkpoint.scheduledFor !== run.scheduledFor
      || !triggerVersion
      || !sameJson(checkpoint.contextVariablesJson, triggerVersion.contextVariablesJson)
    ))
  ) {
    throw new ResultIntegrityError(
      "RESULT_PINNED_CONTEXT_MISMATCH",
      "Run, Checkpoint, EvidenceSnapshot, and DomainDefinition lineage do not match.",
    );
  }
  try {
    return assertPinnedPublicationLineage({
      run,
      checkpoint,
      evidence: input.evidence!,
      intent: input.intent,
      domainDefinition,
      allowHistoricalNull: input.allowHistoricalPublicationPipeline ?? false,
    });
  } catch {
    throw new ResultIntegrityError(
      "RESULT_PINNED_PACK_UNAVAILABLE",
      "The exact pinned publication pipeline is unavailable or mismatched.",
    );
  }
}

async function assertReadablePublicationLineage(
  run: typeof executionRuns.$inferSelect,
): Promise<PublicationLineageVerification> {
  const checkpointRows = await getDb().select().from(executionCheckpoints)
    .where(eq(executionCheckpoints.runId, run.id)).limit(1);
  const checkpoint = checkpointRows[0];
  if (!checkpoint) {
    if (run.publicationPipelineRefJson) {
      throw new AppError(
        "RUN_PUBLICATION_LINEAGE_INVALID",
        "A stored publication pipeline ref has no immutable checkpoint.",
        409,
      );
    }
    return "legacy";
  }
  if (!checkpoint.resultValidatorVersion.startsWith(CURRENT_PUBLICATION_PIPELINE_PREFIX)
    && !run.publicationPipelineRefJson
    && !checkpoint.publicationPipelineRefJson) return "legacy";
  const [evidenceRows, intentRows, domainRows] = await Promise.all([
    getDb().select().from(evidenceSnapshots)
      .where(eq(evidenceSnapshots.runId, run.id)).limit(1),
    run.runIntentId
      ? getDb().select().from(runIntents).where(eq(runIntents.id, run.runIntentId)).limit(1)
      : Promise.resolve([]),
    getDb().select().from(domainDefinitionVersions).where(and(
      eq(domainDefinitionVersions.automationId, run.automationId),
      eq(domainDefinitionVersions.version, run.domainDefinitionVersion),
    )).limit(1),
  ]);
  if (!evidenceRows[0] || !domainRows[0]) {
    throw new AppError(
      "RUN_PUBLICATION_LINEAGE_INVALID",
      "Stored publication lineage is incomplete.",
      409,
    );
  }
  try {
    return assertPinnedPublicationLineage({
      run,
      checkpoint,
      evidence: evidenceRows[0],
      intent: intentRows[0],
      domainDefinition: mapDomainDefinitionVersion(domainRows[0]),
      allowHistoricalNull: true,
    });
  } catch (error) {
    throw new AppError(
      "RUN_PUBLICATION_LINEAGE_INVALID",
      error instanceof Error ? error.message : "Stored publication lineage is invalid.",
      409,
    );
  }
}

function systemActor(row: typeof automations.$inferSelect): RequestActor {
  return {
    ownerId: row.ownerId,
    workspaceId: row.workspaceId,
    displayName: row.owner,
  };
}

async function currentPinnedContext(automationRow: typeof automations.$inferSelect) {
  const db = getDb();
  const [promptRows, snapshotRows, schemaRows, domainRows, previousResultRows] = await Promise.all([
    db.select().from(promptVersions).where(and(
      eq(promptVersions.automationId, automationRow.id),
      eq(promptVersions.version, automationRow.promptVersion),
    )).limit(1),
    db.select().from(memorySnapshots).where(and(
      eq(memorySnapshots.automationId, automationRow.id),
      eq(memorySnapshots.version, automationRow.memoryVersion),
    )).limit(1),
    db.select().from(memorySchemaVersions).where(and(
      eq(memorySchemaVersions.automationId, automationRow.id),
      eq(memorySchemaVersions.version, automationRow.memorySchemaVersion),
    )).limit(1),
    db.select().from(domainDefinitionVersions).where(and(
      eq(domainDefinitionVersions.automationId, automationRow.id),
      eq(domainDefinitionVersions.version, automationRow.domainDefinitionVersion),
    )).limit(1),
    db.select({ id: resultArtifacts.id, result: resultArtifacts.structuredResultJson })
      .from(resultArtifacts)
      .innerJoin(executionRuns, eq(resultArtifacts.runId, executionRuns.id))
      .where(and(
        eq(executionRuns.automationId, automationRow.id),
        eq(executionRuns.status, "succeeded"),
      ))
      .orderBy(desc(executionRuns.completedAt), desc(executionRuns.id))
      .limit(1),
  ]);
  const prompt = promptRows[0];
  const snapshot = snapshotRows[0];
  const memorySchema = schemaRows[0];
  const domainDefinition = domainRows[0];
  if (
    !prompt
    || !snapshot
    || !memorySchema
    || !domainDefinition
    || snapshot.schemaVersion !== memorySchema.version
    || snapshot.domainDefinitionVersion !== domainDefinition.version
    || domainDefinition.memorySchemaVersion !== memorySchema.version
  ) {
    throw new AppError(
      "PINNED_CONTEXT_MISSING",
      "실행할 프롬프트 또는 메모리 버전이 없습니다.",
      409,
    );
  }
  return {
    prompt,
    snapshot,
    memorySchema,
    domainDefinition,
    previousResultArtifactId: previousResultRows[0]?.id,
    previousRunSummary: previousResultRows[0]?.result.executiveSummary,
    previousRunDomainData: previousResultRows[0]?.result.domainData,
  };
}

async function verifiedPreviousArtifactContext(
  automationId: string,
  executionInput: ExecutionInput,
): Promise<import("@/lib/publicationEvaluator").PackPublicationEvaluationInput["previousArtifact"]> {
  const artifactId = executionInput.compilerInputContract?.previousRun.resultArtifactId ?? null;
  if (!artifactId) {
    if (executionInput.previousRunDomainData !== undefined) {
      throw new AppError("PREVIOUS_ARTIFACT_CONTEXT_MISMATCH", "Prior domain data exists without a pinned artifact id.", 409);
    }
    return undefined;
  }
  const rows = await getDb().select({
    id: resultArtifacts.id,
    runId: resultArtifacts.runId,
    domainData: resultArtifacts.structuredResultJson,
    validationSummary: resultArtifacts.validationSummaryJson,
    automationId: executionRuns.automationId,
    status: executionRuns.status,
    packId: executionRuns.packId,
    packVersion: executionRuns.packVersion,
    packContractVersion: executionRuns.packContractVersion,
    packImplementationDigest: executionRuns.packImplementationDigest,
  }).from(resultArtifacts)
    .innerJoin(executionRuns, eq(resultArtifacts.runId, executionRuns.id))
    .where(eq(resultArtifacts.id, artifactId))
    .limit(1);
  const row = rows[0];
  if (!row || row.automationId !== automationId || row.status !== "succeeded") {
    throw new AppError("PREVIOUS_ARTIFACT_CONTEXT_MISMATCH", "The pinned prior artifact is unavailable or belongs to another automation.", 409);
  }
  if (executionInput.previousRunDomainData !== undefined
    && !sameJson(row.domainData.domainData, executionInput.previousRunDomainData)) {
    throw new AppError("PREVIOUS_ARTIFACT_CONTEXT_MISMATCH", "The pinned prior artifact domain data does not match the immutable run input.", 409);
  }
  const evidenceRows = await getDb().select({ items: evidenceSnapshots.itemsJson })
    .from(evidenceSnapshots)
    .where(eq(evidenceSnapshots.runId, row.runId))
    .limit(1);
  return {
    id: row.id,
    packRef: {
      id: row.packId,
      version: row.packVersion,
      contractVersion: row.packContractVersion as "1.0",
      implementationDigest: row.packImplementationDigest,
    },
    domainData: structuredClone(row.domainData.domainData),
    evidenceItems: structuredClone(evidenceRows[0]?.items ?? []),
    publicationOutcome: row.validationSummary?.publicationDecision?.outcome,
  };
}

type PinnedExecutionContext = {
  prompt: typeof promptVersions.$inferSelect;
  snapshot: typeof memorySnapshots.$inferSelect;
  memorySchema: typeof memorySchemaVersions.$inferSelect;
  domainDefinition: typeof domainDefinitionVersions.$inferSelect;
  executionInput: ExecutionInput;
  evidenceItems: EvidenceItem[];
  evidenceCoverage: EvidenceCollectionCoverage;
  compiledPrompt: string;
  inputHash: string;
  packRef: DomainPackRef;
  evidenceRequirements: EvidenceRequirement[];
  evidenceAdapterRefs: EvidenceAdapterRef[];
  modelProfile: ModelProfileRef;
  resultSchemaRef: ResultSchemaRef;
  qualityPolicyRef: QualityPolicyRef;
  publicationPolicyRef?: ExactPublicationPolicyRef;
  publicationPipelineRef?: PublicationPipelineRef;
  evidenceQualityDecision: EvidenceQualityDecision;
  contextVariables: Record<string, import("@/types/domain").JsonValue>;
  promptCompilerVersion: string;
  evidenceSnapshotId: string;
  resultValidatorVersion: string;
  attempt?: number;
  availableAt?: string;
  refreshEvidence?: boolean;
  reusedEvidenceFromSnapshotId?: string;
};

type PinnedCompilerInputLineage = Pick<PinnedExecutionContext,
  | "compiledPrompt"
  | "contextVariables"
  | "domainDefinition"
  | "evidenceSnapshotId"
  | "executionInput"
  | "prompt"
  | "promptCompilerVersion"
  | "snapshot"
>;

async function assertPinnedCompilerInputContract(input: {
  pinned: PinnedCompilerInputLineage;
  allowLegacyAllAbsent: boolean;
  expectedSource?: ExecutionInput["source"];
  scheduledFor?: string;
  timezone?: string;
  triggerDefinitionId?: string;
  triggerVersionId?: string;
  scheduledTriggerCompiler?: {
    promptCompilerVersion: string;
    compilerBaseContract: PromptCompilerInputContract | null;
    compilerBaseFingerprint: string | null;
  };
}) {
  let identity: "verified" | "legacy_all_absent";
  try {
    identity = assertExactCompilerLineageIdentity({
      checkpointCompilerVersion: input.pinned.promptCompilerVersion,
      executionInput: input.pinned.executionInput,
      scheduledTrigger: input.scheduledTriggerCompiler,
      allowLegacyAllAbsent: input.allowLegacyAllAbsent
        && LEGACY_COMPILER_INPUT_IDENTITIES.has(input.pinned.promptCompilerVersion),
    });
  } catch (error) {
    throw new AppError(
      "PINNED_COMPILER_INPUT_MISMATCH",
      error instanceof Error ? error.message : "Pinned compiler lineage is invalid.",
      409,
    );
  }
  if (identity === "legacy_all_absent") return;
  const contract = input.pinned.executionInput.compilerInputContract;
  const fingerprint = input.pinned.executionInput.compilerInputFingerprint;
  const baseContract = input.pinned.executionInput.compilerBaseContract;
  const baseFingerprint = input.pinned.executionInput.compilerBaseFingerprint;
  const derivation = input.pinned.executionInput.compilerDerivation;
  const derivationFingerprint = input.pinned.executionInput.compilerDerivationFingerprint;
  const exactContract = contract!;
  const exactFingerprint = fingerprint!;
  const exactBaseContract = baseContract!;
  const exactBaseFingerprint = baseFingerprint!;
  const exactDerivation = derivation!;
  const exactDerivationFingerprint = derivationFingerprint!;
  const nullableLinkageValues: unknown[] = [
    exactContract.prompt.id,
    exactContract.domain.definitionVersionId,
    exactContract.memory.snapshotId,
    exactContract.evidence.snapshotId,
    exactContract.trigger.scheduledFor,
    exactContract.previousRun.resultArtifactId,
    exactBaseContract.prompt.id,
    exactBaseContract.domain.definitionVersionId,
    exactBaseContract.memory.snapshotId,
    exactBaseContract.evidence.snapshotId,
    exactBaseContract.trigger.scheduledFor,
    exactBaseContract.previousRun.resultArtifactId,
    exactDerivation.triggerDefinitionId,
    exactDerivation.triggerVersionId,
    exactDerivation.scheduledFor,
    exactDerivation.previousResultArtifactId,
  ];
  const expectedServerVariables = input.timezone
    ? Object.fromEntries(Object.entries(buildExecutionVariables({
        automationPurpose: exactContract.automation.description,
        outputTemplate: exactContract.automation.outputTemplate,
        timezone: input.timezone,
        scheduledFor: input.scheduledFor,
      })).filter(([key]) => isReservedExecutionVariableKey(key)))
    : undefined;
  const actualServerVariables = Object.fromEntries(
    Object.entries(input.pinned.executionInput.variables)
      .filter(([key]) => isReservedExecutionVariableKey(key)),
  );
  const regeneratedFingerprint = await fingerprintPromptCompilerInput(exactContract);
  const regeneratedBaseFingerprint = await fingerprintPromptCompilerInput(exactBaseContract);
  const expectedDerivation = buildPromptCompilerDerivation({
    baseCompilerInputFingerprint: exactBaseFingerprint,
    resolvedCompilerInputFingerprint: exactFingerprint,
    triggerDefinitionId: input.triggerDefinitionId,
    triggerVersionId: input.triggerVersionId,
    scheduledFor: input.scheduledFor,
    promptVersionId: input.pinned.prompt.id,
    memorySnapshotId: input.pinned.snapshot.id,
    evidenceSnapshotId: input.pinned.evidenceSnapshotId,
    previousResultArtifactId: exactContract.previousRun.resultArtifactId,
  });
  if (
    regeneratedFingerprint !== exactFingerprint
    || regeneratedBaseFingerprint !== exactBaseFingerprint
    || await fingerprintPromptCompilerDerivation(exactDerivation) !== exactDerivationFingerprint
    || canonicalPromptJson(exactDerivation) !== canonicalPromptJson(expectedDerivation)
    || compilePromptContract(exactContract) !== input.pinned.compiledPrompt
    || input.pinned.executionInput.capturedAt !== exactContract.trigger.capturedAt
    || input.pinned.executionInput.source !== exactContract.trigger.source
    || (input.expectedSource !== undefined
      && (input.pinned.executionInput.source !== input.expectedSource
        || exactContract.trigger.source !== input.expectedSource))
    || nullableLinkageValues.some((value) => (
      value !== null && (typeof value !== "string" || value.length === 0)
    ))
    || (expectedServerVariables !== undefined
      && canonicalPromptJson(actualServerVariables) !== canonicalPromptJson(expectedServerVariables))
    || exactContract.prompt.state !== "pinned"
    || exactContract.prompt.id !== input.pinned.prompt.id
    || exactContract.memory.state !== "pinned"
    || exactContract.memory.snapshotId !== input.pinned.snapshot.id
    || exactContract.domain.state !== "pinned"
    || exactContract.domain.definitionVersionId !== input.pinned.domainDefinition.id
    || exactContract.evidence.state !== "pinned"
    || exactContract.evidence.snapshotId !== input.pinned.evidenceSnapshotId
    || exactContract.trigger.scheduledFor !== (input.scheduledFor ?? null)
    || canonicalPromptJson(exactContract.trigger.contextVariables)
      !== canonicalPromptJson(input.pinned.contextVariables)
  ) {
    throw new AppError(
      "PINNED_COMPILER_INPUT_MISMATCH",
      "Pinned compiler input does not reproduce the stored prompt and lineage.",
      409,
    );
  }
}

function resolvePinnedModelProfile(
  automationRow: typeof automations.$inferSelect,
  compiledPrompt: string,
): ModelProfileRef {
  const bindings = getRuntimeEnv();
  if (bindings.SCHEDIO_MODEL_GATEWAY === "codex_cli") {
    return createPinnedModelProfile(
      "codex_cli",
      bindings.SCHEDIO_CODEX_MODEL?.trim() || automationRow.model || "gpt-5.5",
      compiledPrompt,
    );
  }
  if (!bindings.OPENAI_API_KEY?.trim() && bindings.SCHEDIO_SIMULATOR_MODE === "enabled") {
    return createPinnedModelProfile("simulator", "schedio-deterministic-v1", compiledPrompt);
  }
  return createPinnedModelProfile(
    "openai",
    bindings.OPENAI_MODEL?.trim() || automationRow.model || "gpt-5.6-sol",
    compiledPrompt,
  );
}

export type RetryModelCostGatePath = "manual_retry" | "replay" | "automatic_retry";

type PinnedRetryModelProfileInput<T> = {
  path: RetryModelCostGatePath;
  sourceRunProfile: ModelProfileRef | null;
  sourceCheckpointProfile: ModelProfileRef | null;
  compiledPrompt: string;
  observe: (input: {
    path: RetryModelCostGatePath;
    decision: ModelCostGateDecision;
  }) => Promise<void>;
  continueWithProfile: (profile: ModelProfileRef) => Promise<T>;
};

export async function withPinnedRetryModelProfile<T>(
  input: PinnedRetryModelProfileInput<T> & { onBlocked?: "throw" },
): Promise<T>;
export async function withPinnedRetryModelProfile<T>(
  input: PinnedRetryModelProfileInput<T> & { onBlocked: "return" },
): Promise<T | undefined>;
export async function withPinnedRetryModelProfile<T>(
  input: PinnedRetryModelProfileInput<T> & { onBlocked?: "throw" | "return" },
): Promise<T | undefined> {
  if (input.sourceRunProfile && input.sourceCheckpointProfile
    && !sameJson(input.sourceRunProfile, input.sourceCheckpointProfile)) {
    throw new AppError(
      "PINNED_MODEL_PROFILE_MISMATCH",
      "Source Run and Checkpoint model profiles do not match.",
      409,
    );
  }
  const sourceProfile = input.sourceRunProfile && input.sourceCheckpointProfile
    ? input.sourceCheckpointProfile
    : undefined;
  const reboundProfile = sourceProfile
    ? pinModelCostEnvelope(sourceProfile, input.compiledPrompt)
    : undefined;
  const decision = evaluatePinnedModelCostLimit({
    profile: reboundProfile,
    compiledPrompt: input.compiledPrompt,
  });
  if (reboundProfile && decision.status === "allowed") {
    return input.continueWithProfile(reboundProfile);
  }
  await input.observe({ path: input.path, decision });
  if (input.onBlocked === "return") return undefined;
  const code = decision.status === "pricing_unknown"
    ? "MODEL_PRICING_UNKNOWN"
    : decision.status === "limit_exceeded"
      ? "MODEL_COST_LIMIT_EXCEEDED"
      : "MODEL_COST_POLICY_UNVERIFIED";
  throw new AppError(
    code,
    decision.reason === "legacy_unverified"
      ? "Source Run model cost policy is legacy_unverified."
      : "Source Run model cost policy is missing or unverifiable.",
    409,
    false,
  );
}

async function executeObservedPreSnapshot<T>(input: {
  actor: RequestActor;
  automationId: string;
  stage: PreSnapshotFailureStage;
  triggerType: RunTrigger;
  triggerDefinitionId?: string;
  triggerVersionId?: string;
  scheduledFor?: string;
  operation: () => Promise<T>;
}) {
  return withPreSnapshotFailureObservation({
    operation: input.operation,
    context: {
      stage: input.stage,
      triggerType: input.triggerType,
      triggerDefinitionId: input.triggerDefinitionId,
      triggerVersionId: input.triggerVersionId,
      scheduledFor: input.scheduledFor,
    },
    describeFailure: (error) => ({
      errorCode: error instanceof AppError
        ? error.code
        : error instanceof CalendarProviderRegistryError
          ? error.code
          : "INTERNAL_ERROR",
      retryable: error instanceof AppError ? error.retryable : !(error instanceof CalendarProviderRegistryError),
      evidenceIdentity: evidenceAdapterFailureIdentity(error),
    }),
    observe: (metadata) => recordOperation(input.actor, {
      automationId: input.automationId,
      eventType: PRE_SNAPSHOT_FAILURE_EVENT_TYPE,
      outcome: "failure",
      metadata: { ...metadata },
    }),
    onObservationFailure: () => {
      console.error(JSON.stringify({
        level: "error",
        event: "execution_pre_snapshot_observation_write_failed",
        automationId: input.automationId,
        triggerType: input.triggerType,
      }));
    },
  });
}

type PreparePinnedExecutionInput = {
  actor: RequestActor;
  automationRow: typeof automations.$inferSelect;
  trigger: RunTrigger;
  triggerLabel?: string;
  scheduledFor?: string;
  timezone?: string;
  variables?: Record<string, string>;
  contextVariables?: Record<string, import("@/types/domain").JsonValue>;
  triggerDefinitionId?: string;
  triggerVersionId?: string;
  triggerCompilerVersion?: string;
  compilerBaseContract?: import("@/types/automation").PromptCompilerInputContract;
  compilerBaseFingerprint?: string;
};

async function preparePinnedExecution(input: PreparePinnedExecutionInput) {
  return executeObservedPreSnapshot({
    actor: input.actor,
    automationId: input.automationRow.id,
    stage: "prepare_pinned_execution",
    triggerType: input.trigger,
    triggerDefinitionId: input.triggerDefinitionId,
    triggerVersionId: input.triggerVersionId,
    scheduledFor: input.scheduledFor,
    operation: () => preparePinnedExecutionUnobserved(input),
  });
}

async function preparePinnedExecutionUnobserved(
  input: Omit<PreparePinnedExecutionInput, "actor">,
): Promise<PinnedExecutionContext> {
  const context = await currentPinnedContext(input.automationRow);
  const automation = mapAutomation(input.automationRow);
  const domainDefinition = mapDomainDefinitionVersion(context.domainDefinition);
  let pack;
  try {
    pack = domainDefinition.packRef.implementationDigest === "sha256:legacy"
      ? resolveDomainPack(domainDefinition.packId)
      : resolveDomainPack(domainDefinition.packRef);
  } catch {
    throw new AppError("PINNED_DOMAIN_PACK_MISMATCH", "Pinned Domain pack is unavailable.", 409);
  }
  const packRef: DomainPackRef = {
    id: pack.manifest.id,
    version: pack.manifest.version,
    contractVersion: pack.manifest.contractVersion,
    implementationDigest: pack.manifest.implementationDigest,
  };
  const memorySnapshot = mapMemorySnapshot(context.snapshot);
  const collected = await collectExecutionContext({
    automation,
    trigger: input.trigger,
    scheduledFor: input.scheduledFor,
    timezone: input.timezone,
    variables: input.variables,
    previousRunSummary: context.previousRunSummary,
    previousRunDomainData: context.previousRunDomainData,
    evidenceRequirements: domainDefinition.evidenceRequirements,
    packRef,
    memoryRecords: memorySnapshot.records,
  });
  const qualityPolicyRef = await createTrustedQualityPolicyRef({
    domainDefinitionVersionId: domainDefinition.id,
    domainDefinitionVersion: domainDefinition.version,
    policy: domainDefinition.evidenceQualityPolicy,
    storedPolicyDigest: domainDefinition.evidenceQualityPolicyDigest,
    storedEvaluatorVersion: domainDefinition.evidenceQualityEvaluatorVersion,
  });
  const publicationPolicyRef = await trustedPublicationPolicyRef(domainDefinition);
  const publicationPipelineRef = buildPublicationPipelineRef(pack, publicationPolicyRef);
  const evidenceQualityDecision = evaluateEvidenceQuality({
    policy: domainDefinition.evidenceQualityPolicy,
    policyRef: qualityPolicyRef,
    requirements: domainDefinition.evidenceRequirements,
    evidenceItems: collected.evidenceItems,
    evidenceAdapterRefs: collected.evidenceAdapterRefs,
  });
  const evidenceSnapshotId = createId("evidence-snapshot");
  const compilerInputContract = buildPromptCompilerInput({
    automation,
    promptVersion: {
      id: context.prompt.id,
      automationId: context.prompt.automationId,
      version: context.prompt.version,
      instruction: context.prompt.instruction,
      outputInstruction: context.prompt.outputInstruction,
      changeReason: context.prompt.changeReason ?? undefined,
      previousVersionId: context.prompt.previousVersionId ?? undefined,
      createdBy: context.prompt.createdBy,
      createdById: context.prompt.createdById,
      createdAt: context.prompt.createdAt,
    },
    memoryRecords: memorySnapshot.records,
    domainDefinition,
    evidenceItems: collected.evidenceItems,
    executionInput: collected.executionInput,
    triggerLabel: input.triggerLabel,
    contextVariables: input.contextVariables ?? input.variables ?? {},
    scheduledFor: input.scheduledFor,
    memorySnapshotId: context.snapshot.id,
    evidenceSnapshotId,
    previousResultArtifactId: context.previousResultArtifactId ?? null,
  });
  const compilerInputFingerprint = await fingerprintPromptCompilerInput(compilerInputContract);
  if (
    (input.compilerBaseContract && !input.compilerBaseFingerprint)
    || (!input.compilerBaseContract && input.compilerBaseFingerprint)
    || (input.triggerCompilerVersion === PROMPT_COMPILER_VERSION
      && (!input.compilerBaseContract || !input.compilerBaseFingerprint))
  ) {
    throw new AppError("PINNED_COMPILER_BASE_MISSING", "The exact trigger compiler base lineage is incomplete.", 409);
  }
  const compilerBaseContract = input.compilerBaseContract ?? compilerInputContract;
  const compilerBaseFingerprint = input.compilerBaseFingerprint ?? compilerInputFingerprint;
  if (
    await fingerprintPromptCompilerInput(compilerBaseContract) !== compilerBaseFingerprint
    || compilerBaseContract.compilerVersion !== PROMPT_COMPILER_VERSION
  ) {
    throw new AppError("PINNED_COMPILER_BASE_MISMATCH", "The exact trigger compiler base lineage is invalid.", 409);
  }
  const compilerDerivation = buildPromptCompilerDerivation({
    baseCompilerInputFingerprint: compilerBaseFingerprint,
    resolvedCompilerInputFingerprint: compilerInputFingerprint,
    triggerDefinitionId: input.triggerDefinitionId,
    triggerVersionId: input.triggerVersionId,
    scheduledFor: input.scheduledFor,
    promptVersionId: context.prompt.id,
    memorySnapshotId: context.snapshot.id,
    evidenceSnapshotId,
    previousResultArtifactId: context.previousResultArtifactId ?? null,
  });
  const compilerDerivationFingerprint = await fingerprintPromptCompilerDerivation(compilerDerivation);
  const executionInput: ExecutionInput = {
    ...collected.executionInput,
    compilerInputContract,
    compilerInputFingerprint,
    compilerBaseContract,
    compilerBaseFingerprint,
    compilerDerivation,
    compilerDerivationFingerprint,
  };
  const compiledPrompt = compilePromptContract(compilerInputContract);
  return {
    prompt: context.prompt,
    snapshot: context.snapshot,
    memorySchema: context.memorySchema,
    domainDefinition: context.domainDefinition,
    executionInput,
    evidenceItems: collected.evidenceItems,
    evidenceCoverage: collected.evidenceCoverage,
    compiledPrompt,
    inputHash: await sha256(JSON.stringify(executionInput)),
    packRef,
    evidenceRequirements: domainDefinition.evidenceRequirements,
    evidenceAdapterRefs: collected.evidenceAdapterRefs,
    modelProfile: resolvePinnedModelProfile(input.automationRow, compiledPrompt),
    resultSchemaRef: {
      domainDefinitionVersionId: context.domainDefinition.id,
      schema: domainDefinition.reportSchema ?? null,
    },
    qualityPolicyRef,
    publicationPolicyRef,
    publicationPipelineRef,
    evidenceQualityDecision,
    contextVariables: input.contextVariables ?? input.variables ?? {},
    promptCompilerVersion: PROMPT_COMPILER_VERSION,
    evidenceSnapshotId,
    resultValidatorVersion: publicationPipelineRef.identity,
  };
}

async function enforceRunLimits(
  automationId: string,
  allowExistingQueued = false,
) {
  const db = getDb();
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  const [dailyRows, activeRows] = await Promise.all([
    db.select({ count: sql<number>`count(*)` })
      .from(executionRuns)
      .where(and(
        eq(executionRuns.automationId, automationId),
        sql`${executionRuns.createdAt} >= ${dayStart.toISOString()}`,
      )),
    db.select({ count: sql<number>`count(*)` })
      .from(executionRuns)
      .where(and(
        eq(executionRuns.automationId, automationId),
        inArray(executionRuns.status, ["queued", "running"]),
      )),
  ]);
  if (Number(dailyRows[0]?.count ?? 0) >= MAX_DAILY_RUNS) {
    throw new AppError(
      "DAILY_RUN_LIMIT",
      "자동화의 일일 실행 한도에 도달했습니다.",
      429,
      false,
    );
  }
  if (
    !allowExistingQueued
    && Number(activeRows[0]?.count ?? 0) >= MAX_CONCURRENT_RUNS
  ) {
    throw new AppError(
      "CONCURRENT_RUN_LIMIT",
      "이미 대기 중이거나 실행 중인 작업이 있습니다.",
      409,
      true,
    );
  }
}

async function insertQueuedRun(input: {
  actor: RequestActor;
  automationRow: typeof automations.$inferSelect;
  trigger: RunTrigger;
  scheduledFor?: string;
  parentRunId?: string;
  variables?: Record<string, string>;
  idempotencyKey?: string;
  runIntentId?: string;
  triggerDefinitionId?: string;
  triggerVersionId?: string;
  timezone?: string;
  pinned?: {
    prompt: typeof promptVersions.$inferSelect;
    snapshot: typeof memorySnapshots.$inferSelect;
    memorySchema?: typeof memorySchemaVersions.$inferSelect;
    domainDefinition: typeof domainDefinitionVersions.$inferSelect;
    executionInput: ExecutionInput;
    evidenceItems: EvidenceItem[];
    evidenceCoverage?: EvidenceCollectionCoverage;
    compiledPrompt: string;
    inputHash: string;
    attempt: number;
    availableAt: string;
    modelProfile: ModelProfileRef;
    refreshEvidence?: boolean;
    reusedEvidenceFromSnapshotId?: string;
  } & Partial<Pick<PinnedExecutionContext,
    | "packRef"
    | "evidenceRequirements"
    | "evidenceAdapterRefs"
    | "resultSchemaRef"
    | "qualityPolicyRef"
    | "publicationPolicyRef"
    | "publicationPipelineRef"
    | "evidenceQualityDecision"
    | "contextVariables"
    | "evidenceSnapshotId"
    | "promptCompilerVersion"
    | "resultValidatorVersion"
  >>;
}) {
  const automation = mapAutomation(input.automationRow);
  const context = input.pinned
    ? undefined
    : await currentPinnedContext(input.automationRow);
  const prompt = input.pinned?.prompt ?? context?.prompt;
  const snapshot = input.pinned?.snapshot ?? context?.snapshot;
  const domainDefinitionRow = input.pinned?.domainDefinition ?? context?.domainDefinition;
  if (!prompt || !snapshot || !domainDefinitionRow) {
    throw new AppError("PINNED_CONTEXT_MISSING", "실행 컨텍스트가 없습니다.", 409);
  }
  const domainDefinition = mapDomainDefinitionVersion(domainDefinitionRow);
  let pack;
  try {
    pack = domainDefinition.packRef.implementationDigest === "sha256:legacy"
      ? resolveDomainPack(domainDefinition.packId)
      : resolveDomainPack(domainDefinition.packRef);
  } catch {
    throw new AppError("PINNED_DOMAIN_PACK_MISMATCH", "고정된 Domain pack 버전 또는 다이제스트를 사용할 수 없습니다.", 409);
  }
  const packRef = input.pinned?.packRef ?? {
    id: pack.manifest.id,
    version: pack.manifest.version,
    contractVersion: pack.manifest.contractVersion,
    implementationDigest: pack.manifest.implementationDigest,
  } as const;
  const expectedPublicationPolicyRef = await trustedPublicationPolicyRef(domainDefinition);
  const pinnedValidatorIdentity = input.pinned?.resultValidatorVersion;
  const historicalPublicationPipeline = Boolean(
    pinnedValidatorIdentity && !pinnedValidatorIdentity.startsWith("schedio-publication-pipeline-v2:"),
  );
  const publicationPolicyRef = historicalPublicationPipeline
    ? input.pinned?.publicationPolicyRef
    : input.pinned?.publicationPolicyRef ?? expectedPublicationPolicyRef;
  if (!historicalPublicationPipeline && (!isExactPublicationPolicyRef(publicationPolicyRef)
    || JSON.stringify(publicationPolicyRef) !== JSON.stringify(expectedPublicationPolicyRef))) {
    throw new AppError("PINNED_PUBLICATION_POLICY_MISMATCH", "Pinned publication policy is unavailable.", 409);
  }
  const resultValidatorVersion = input.pinned?.resultValidatorVersion
    ?? publicationPipelineIdentity(pack, publicationPolicyRef);
  assertPinnedPublicationPipeline(pack, resultValidatorVersion, {
    allowLegacyGeneric: true,
    policyRef: historicalPublicationPipeline ? undefined : publicationPolicyRef,
  });
  let publicationPipelineRef: PublicationPipelineRef | undefined;
  try {
    publicationPipelineRef = resolvePublicationPipelineRefForWrite({
      pack,
      policyRef: historicalPublicationPipeline ? undefined : publicationPolicyRef,
      identity: resultValidatorVersion,
      pinnedHistoricalInput: Boolean(input.pinned),
      ref: input.pinned?.publicationPipelineRef,
    });
  } catch (error) {
    throw new AppError(
      error instanceof PublicationEvaluatorError ? error.code : "PINNED_PUBLICATION_PIPELINE_REF_MISMATCH",
      error instanceof Error ? error.message : "Pinned publication pipeline reference is invalid.",
      409,
    );
  }
  const recompilePinnedEvidence = Boolean(input.pinned?.reusedEvidenceFromSnapshotId);
  if (input.pinned && !input.pinned.refreshEvidence && !recompilePinnedEvidence) {
    await assertPinnedCompilerInputContract({
      pinned: input.pinned as PinnedExecutionContext,
      allowLegacyAllAbsent: true,
      expectedSource: input.runIntentId ? input.trigger : undefined,
      scheduledFor: input.scheduledFor,
      timezone: input.timezone ?? (input.runIntentId ? automation.timezone : undefined),
      triggerDefinitionId: input.triggerDefinitionId,
      triggerVersionId: input.triggerVersionId,
    });
  }
  const evidenceSnapshotId = input.pinned?.evidenceSnapshotId ?? createId("evidence-snapshot");
  const memorySnapshot = mapMemorySnapshot(snapshot);
  const collected = input.pinned && !input.pinned.refreshEvidence
    ? {
        executionInput: input.pinned.executionInput,
        evidenceItems: input.pinned.evidenceItems,
        evidenceCoverage: input.pinned.evidenceCoverage ?? {
          required: 0,
          satisfied: 0,
          missingRequirementIds: [],
          adapterObservations: [],
        },
        evidenceAdapterRefs: input.pinned.evidenceAdapterRefs
          ?? await resolveEvidenceAdapterRefs(input.pinned.evidenceRequirements ?? domainDefinition.evidenceRequirements),
      }
    : await executeObservedPreSnapshot({
      actor: input.actor,
      automationId: automation.id,
      stage: "collect_execution_context",
      triggerType: input.trigger,
      triggerDefinitionId: input.triggerDefinitionId,
      triggerVersionId: input.triggerVersionId,
      scheduledFor: input.scheduledFor,
      operation: () => collectExecutionContext({
        automation,
        trigger: input.trigger,
        scheduledFor: input.scheduledFor,
        timezone: input.pinned?.executionInput.variables.timezone,
        variables: input.variables,
        previousRunSummary: input.pinned?.executionInput.previousRunSummary ?? context?.previousRunSummary,
        previousRunDomainData: input.pinned?.executionInput.previousRunDomainData ?? context?.previousRunDomainData,
        evidenceRequirements: domainDefinition.evidenceRequirements,
        packRef,
        memoryRecords: memorySnapshot.records,
      }),
    });
  let executionInput = collected.executionInput;
  const evidenceItems = collected.evidenceItems;
  const evidenceCoverage = collected.evidenceCoverage;
  assertPackEvidenceProviderRefs({
    pack,
    expectedRefs: collected.executionInput.evidenceProviderRefs ?? pack.evidenceProviderRefs ?? [],
    items: evidenceItems,
  });
  const promptVersion: PromptVersion = {
      id: prompt.id,
      automationId: prompt.automationId,
      version: prompt.version,
      instruction: prompt.instruction,
      outputInstruction: prompt.outputInstruction,
      changeReason: prompt.changeReason ?? undefined,
      previousVersionId: prompt.previousVersionId ?? undefined,
      createdBy: prompt.createdBy,
      createdById: prompt.createdById,
      createdAt: prompt.createdAt,
  };
  let compiledPrompt: string;
  if (input.pinned && !input.pinned.refreshEvidence && !recompilePinnedEvidence) {
    compiledPrompt = input.pinned.compiledPrompt;
  } else {
    const compilerInputContract = buildPromptCompilerInput({
      automation,
      promptVersion,
      memoryRecords: memorySnapshot.records,
      domainDefinition,
      evidenceItems,
      executionInput,
      triggerLabel: (input.pinned?.refreshEvidence || recompilePinnedEvidence)
        ? promptTriggerLabel(executionInput.source)
        : input.pinned?.executionInput.compilerInputContract?.trigger.label
          ?? promptTriggerLabel(executionInput.source),
      contextVariables: input.pinned?.contextVariables ?? input.variables ?? {},
      scheduledFor: input.scheduledFor,
      memorySnapshotId: snapshot.id,
      evidenceSnapshotId,
      previousResultArtifactId: input.pinned?.executionInput.compilerInputContract?.previousRun.resultArtifactId
        ?? context?.previousResultArtifactId
        ?? null,
    });
    const compilerInputFingerprint = await fingerprintPromptCompilerInput(compilerInputContract);
    const compilerBaseContract = executionInput.compilerBaseContract ?? compilerInputContract;
    const compilerBaseFingerprint = executionInput.compilerBaseFingerprint
      ?? await fingerprintPromptCompilerInput(compilerBaseContract);
    const compilerDerivation = buildPromptCompilerDerivation({
      baseCompilerInputFingerprint: compilerBaseFingerprint,
      resolvedCompilerInputFingerprint: compilerInputFingerprint,
      triggerDefinitionId: input.triggerDefinitionId,
      triggerVersionId: input.triggerVersionId,
      scheduledFor: input.scheduledFor,
      promptVersionId: prompt.id,
      memorySnapshotId: snapshot.id,
      evidenceSnapshotId,
      previousResultArtifactId: compilerInputContract.previousRun.resultArtifactId,
    });
    executionInput = {
      ...executionInput,
      compilerInputContract,
      compilerInputFingerprint,
      compilerBaseContract,
      compilerBaseFingerprint,
      compilerDerivation,
      compilerDerivationFingerprint: await fingerprintPromptCompilerDerivation(compilerDerivation),
    };
    compiledPrompt = compilePromptContract(compilerInputContract);
  }
  const inputHash = input.pinned && !input.pinned.refreshEvidence && !recompilePinnedEvidence
    ? input.pinned.inputHash
    : await sha256(JSON.stringify(executionInput));
  const evidenceRequirements = input.pinned && !input.pinned.refreshEvidence
    ? input.pinned.evidenceRequirements ?? domainDefinition.evidenceRequirements
    : domainDefinition.evidenceRequirements;
  const adapterRefs = collected.evidenceAdapterRefs;
  assertEvidenceInputAuthorities({
    requirements: evidenceRequirements,
    evidenceItems,
    adapterRefs,
  });
  const modelProfile = input.pinned
    ? pinModelCostEnvelope(input.pinned.modelProfile, compiledPrompt)
    : resolvePinnedModelProfile(input.automationRow, compiledPrompt);
  const resultSchemaRef = input.pinned?.resultSchemaRef ?? {
    domainDefinitionVersionId: domainDefinitionRow.id,
    schema: domainDefinition.reportSchema ?? null,
  };
  const expectedQualityPolicyRef = await createTrustedQualityPolicyRef({
    domainDefinitionVersionId: domainDefinition.id,
    domainDefinitionVersion: domainDefinition.version,
    policy: domainDefinition.evidenceQualityPolicy,
    storedPolicyDigest: domainDefinition.evidenceQualityPolicyDigest,
    storedEvaluatorVersion: domainDefinition.evidenceQualityEvaluatorVersion,
  });
  const preservePinnedQuality = Boolean(input.pinned && !input.pinned.refreshEvidence);
  const qualityPolicyRef = preservePinnedQuality && input.pinned?.qualityPolicyRef
    ? input.pinned.qualityPolicyRef
    : expectedQualityPolicyRef;
  if (
    !isExactQualityPolicyRef(qualityPolicyRef)
    || JSON.stringify(qualityPolicyRef) !== JSON.stringify(expectedQualityPolicyRef)
  ) {
    throw new AppError("PINNED_QUALITY_POLICY_MISMATCH", "Pinned evidence quality policy is unavailable.", 409);
  }
  const expectedEvidenceQualityDecision = evaluateEvidenceQuality({
    policy: domainDefinition.evidenceQualityPolicy,
    policyRef: qualityPolicyRef,
    requirements: evidenceRequirements,
    evidenceItems,
    evidenceAdapterRefs: adapterRefs,
  });
  let evidenceQualityDecision = expectedEvidenceQualityDecision;
  if (preservePinnedQuality) {
    assertEvidenceQualityDecisionIntegrity(
      expectedEvidenceQualityDecision,
      input.pinned?.evidenceQualityDecision,
    );
    evidenceQualityDecision = input.pinned.evidenceQualityDecision;
  }
  const contextVariables = input.pinned?.contextVariables ?? input.variables ?? {};
  const runId = createId("run");
  const checkpointId = createId("checkpoint");
  const now = new Date().toISOString();
  const idempotencyKey = input.idempotencyKey
    ?? `${automation.id}:${input.trigger}:${runId}`;
  const availableAt = input.pinned?.availableAt ?? now;
  const attempt = input.pinned?.attempt ?? 1;

  try {
    const d1 = getD1();
    await d1.batch([
      d1.prepare(
        `INSERT INTO execution_runs (
          id, automation_id, trigger, status, prompt_version, prompt_version_id,
          memory_version, memory_snapshot_id, memory_schema_version,
          domain_definition_version, evidence_snapshot_id, checkpoint_id,
          run_intent_id, trigger_definition_id, trigger_version_id,
          context_variables_json, model_profile_json, quality_policy_ref_json,
          publication_policy_ref_json, publication_pipeline_ref_json,
          evidence_quality_decision_json,
          pack_id, pack_version, pack_contract_version,
          pack_implementation_digest, parent_run_id, idempotency_key, input_json,
          input_hash, compiled_prompt, scheduled_for, available_at, attempt,
          max_attempts, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).bind(
        runId,
        automation.id,
        input.trigger,
        "queued",
        prompt.version,
        prompt.id,
        snapshot.version,
        snapshot.id,
        snapshot.schemaVersion,
        snapshot.domainDefinitionVersion,
        evidenceSnapshotId,
        checkpointId,
        input.runIntentId ?? null,
        input.triggerDefinitionId ?? null,
        input.triggerVersionId ?? null,
        JSON.stringify(contextVariables),
        JSON.stringify(modelProfile),
        JSON.stringify(qualityPolicyRef),
        publicationPolicyRef ? JSON.stringify(publicationPolicyRef) : null,
        publicationPipelineRef ? JSON.stringify(publicationPipelineRef) : null,
        evidenceQualityDecision ? JSON.stringify(evidenceQualityDecision) : null,
        packRef.id,
        packRef.version,
        packRef.contractVersion,
        packRef.implementationDigest,
        input.parentRunId ?? null,
        idempotencyKey,
        JSON.stringify(executionInput),
        inputHash,
        compiledPrompt,
        input.scheduledFor ?? null,
        availableAt,
        attempt,
        MAX_ATTEMPTS,
        now,
      ),
      d1.prepare(
        `INSERT INTO evidence_snapshots (
          id, automation_id, run_id, domain_definition_version, items_json,
          pack_ref_json, coverage_json, evidence_quality_decision_json,
          publication_policy_ref_json, publication_pipeline_ref_json,
          captured_at, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).bind(
        evidenceSnapshotId,
        automation.id,
        runId,
        domainDefinition.version,
        JSON.stringify(evidenceItems),
        JSON.stringify(packRef),
        JSON.stringify(evidenceCoverage),
        evidenceQualityDecision ? JSON.stringify(evidenceQualityDecision) : null,
        publicationPolicyRef ? JSON.stringify(publicationPolicyRef) : null,
        publicationPipelineRef ? JSON.stringify(publicationPipelineRef) : null,
        executionInput.capturedAt,
        now,
      ),
      d1.prepare(
        `INSERT INTO execution_checkpoints (
          id, run_id, automation_id, run_intent_id, trigger_id,
          trigger_version_id, scheduled_for, context_variables_json,
          prompt_version_id, prompt_compiler_version,
          memory_snapshot_id, memory_schema_version, domain_definition_version,
          pack_ref_json, evidence_requirements_json, evidence_adapter_refs_json,
          evidence_snapshot_id, result_validator_version, model,
          model_profile_json, result_schema_ref_json, quality_policy_ref_json,
          publication_policy_ref_json, publication_pipeline_ref_json,
          evidence_quality_decision_json, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).bind(
        checkpointId,
        runId,
        automation.id,
        input.runIntentId ?? null,
        input.triggerDefinitionId ?? null,
        input.triggerVersionId ?? null,
        input.scheduledFor ?? null,
        JSON.stringify(contextVariables),
        prompt.id,
        input.pinned?.promptCompilerVersion ?? PROMPT_COMPILER_VERSION,
        snapshot.id,
        snapshot.schemaVersion,
        domainDefinition.version,
        JSON.stringify(packRef),
        JSON.stringify(evidenceRequirements),
        JSON.stringify(adapterRefs),
        evidenceSnapshotId,
        resultValidatorVersion,
        modelProfile.model,
        JSON.stringify(modelProfile),
        JSON.stringify(resultSchemaRef),
        JSON.stringify(qualityPolicyRef),
        publicationPolicyRef ? JSON.stringify(publicationPolicyRef) : null,
        publicationPipelineRef ? JSON.stringify(publicationPipelineRef) : null,
        evidenceQualityDecision ? JSON.stringify(evidenceQualityDecision) : null,
        now,
      ),
      d1.prepare(
        `INSERT INTO operation_events (
          id, workspace_id, owner_id, automation_id, run_id, event_type,
          outcome, duration_ms, metadata_json, created_at
        ) VALUES (?, ?, ?, ?, ?, 'run_queued', 'success', NULL, ?, ?)`,
      ).bind(
        createId("operation"),
        input.actor.workspaceId,
        input.actor.ownerId,
        automation.id,
        runId,
        JSON.stringify({
          trigger: input.trigger,
          promptVersion: prompt.version,
          memoryVersion: snapshot.version,
          attempt,
        }),
        now,
      ),
    ]);
  } catch (error) {
    if (isConstraintError(error)) {
      const rows = await getDb().select().from(executionRuns)
        .where(eq(executionRuns.idempotencyKey, idempotencyKey))
        .limit(1);
      if (rows[0]) return rows[0];
      throw new AppError("IDEMPOTENCY_CONFLICT", "중복 실행 요청입니다.", 409);
    }
    throw error;
  }
  const rows = await getDb().select().from(executionRuns)
    .where(eq(executionRuns.id, runId))
    .limit(1);
  return rows[0];
}

export async function enqueueExecution(
  actor: RequestActor,
  automationId: string,
  input: {
    trigger: "manual" | "retry";
    parentRunId?: string;
    variables?: Record<string, string>;
    idempotencyKey?: string;
  },
) {
  const automationRow = await assertOwnedAutomation(actor, automationId);
  if (automationRow.status === "archived") {
    throw new AppError("AUTOMATION_ARCHIVED", "보관된 자동화는 실행할 수 없습니다.", 409);
  }
  await enforceRunLimits(automationId);
  return insertQueuedRun({
    actor,
    automationRow,
    trigger: input.trigger,
    parentRunId: input.parentRunId,
    variables: input.variables,
    idempotencyKey: input.idempotencyKey,
  });
}

async function readRunWithOwnership(actor: RequestActor, runId: string) {
  const rows = await getDb()
    .select({ run: executionRuns, automation: automations })
    .from(executionRuns)
    .innerJoin(automations, eq(executionRuns.automationId, automations.id))
    .where(and(
      eq(executionRuns.id, runId),
      eq(automations.ownerId, actor.ownerId),
      eq(automations.workspaceId, actor.workspaceId),
    ))
    .limit(1);
  if (!rows[0]) {
    throw new AppError("RUN_NOT_FOUND", "실행을 찾을 수 없습니다.", 404);
  }
  return rows[0];
}

async function upsertAttention(input: {
  automationRow: typeof automations.$inferSelect;
  runId: string;
  type: "execution_failed" | "review_required" | "worker_orphaned";
  stage: ErrorStage;
  code: string;
  retryable: boolean;
  recoveryAction: "retry" | "review";
}) {
  const dedupeKey = `${input.automationRow.id}:${input.code}`;
  const openRows = await getDb().select().from(attentionItems).where(and(
    eq(attentionItems.dedupeKey, dedupeKey),
    inArray(attentionItems.status, ["open", "processing"]),
  )).limit(1);
  const description = `${safeErrorMessage(input.code)} 단계: ${input.stage}.`;
  if (openRows[0]) {
    await getDb().update(attentionItems).set({
      runId: input.runId,
      description,
      status: "open",
      retryable: input.retryable,
      recoveryAction: input.recoveryAction,
      resolvedAt: null,
    }).where(eq(attentionItems.id, openRows[0].id));
    return;
  }
  await getDb().insert(attentionItems).values({
    id: createId("attention"),
    automationId: input.automationRow.id,
    runId: input.runId,
    type: input.type,
    title: `${input.automationRow.name} — ${safeErrorMessage(input.code)}`,
    description,
    status: "open",
    errorStage: input.stage,
    errorCode: input.code,
    retryable: input.retryable,
    recoveryAction: input.recoveryAction,
    dedupeKey,
    createdAt: new Date().toISOString(),
  });
}

async function resolveExecutionAttention(automationId: string, completedAt: string) {
  await getD1().prepare(
    `UPDATE attention_items
     SET status = 'resolved', resolved_at = ?
     WHERE automation_id = ? AND status IN ('open','processing')
       AND type IN ('execution_failed','worker_orphaned')`,
  ).bind(completedAt, automationId).run();
}

async function persistRawOutput(input: {
  workspaceId: string;
  automationId: string;
  runId: string;
  rawOutput: string;
}) {
  const redacted = redactSensitiveText(input.rawOutput);
  const bytes = new TextEncoder().encode(redacted).byteLength;
  const r2 = getRuntimeEnv().ARTIFACTS;
  if (bytes > RAW_OUTPUT_R2_THRESHOLD && r2) {
    const key = rawOutputStorageKey(
      input.workspaceId,
      input.automationId,
      input.runId,
    );
    await r2.put(key, redacted, {
      httpMetadata: { contentType: "text/plain; charset=utf-8" },
      customMetadata: {
        automationId: input.automationId,
        runId: input.runId,
      },
    });
    return { rawOutput: null, rawOutputRef: key, bytes };
  }
  return { rawOutput: redacted, rawOutputRef: null, bytes };
}

async function scheduleAutomaticRetry(
  actor: RequestActor,
  automationRow: typeof automations.$inferSelect,
  failedRun: typeof executionRuns.$inferSelect,
) {
  if (!failedRun.retryable || failedRun.attempt >= failedRun.maxAttempts) return;
  const [promptRows, snapshotRows, domainRows, evidenceRows, checkpointRows] = await Promise.all([
    getDb().select().from(promptVersions)
      .where(eq(promptVersions.id, failedRun.promptVersionId)).limit(1),
    getDb().select().from(memorySnapshots)
      .where(eq(memorySnapshots.id, failedRun.memorySnapshotId)).limit(1),
    getDb().select().from(domainDefinitionVersions).where(and(
      eq(domainDefinitionVersions.automationId, failedRun.automationId),
      eq(domainDefinitionVersions.version, failedRun.domainDefinitionVersion),
    )).limit(1),
    failedRun.evidenceSnapshotId
      ? getDb().select().from(evidenceSnapshots)
          .where(eq(evidenceSnapshots.id, failedRun.evidenceSnapshotId)).limit(1)
      : Promise.resolve([]),
    getDb().select().from(executionCheckpoints)
      .where(eq(executionCheckpoints.runId, failedRun.id)).limit(1),
  ]);
  if (!promptRows[0] || !snapshotRows[0] || !domainRows[0] || !evidenceRows[0] || !checkpointRows[0]) return;
  const checkpoint = checkpointRows[0];
  const availableAt = new Date(
    Date.now() + retryBackoffMs(failedRun.attempt),
  ).toISOString();
  await withPinnedRetryModelProfile({
    path: "automatic_retry",
    sourceRunProfile: failedRun.modelProfileJson,
    sourceCheckpointProfile: checkpoint.modelProfileJson,
    compiledPrompt: failedRun.compiledPrompt,
    onBlocked: "return",
    observe: ({ path, decision }) => observeModelCostGateFailure({
      actor,
      automationId: automationRow.id,
      runId: failedRun.id,
      decision,
      retryPath: path,
    }),
    continueWithProfile: (modelProfile) => insertQueuedRun({
      actor,
      automationRow,
      trigger: "retry",
      parentRunId: failedRun.id,
      idempotencyKey: `${failedRun.id}:auto-retry:${failedRun.attempt + 1}`,
      pinned: {
        prompt: promptRows[0],
        snapshot: snapshotRows[0],
        domainDefinition: domainRows[0],
        executionInput: { ...failedRun.inputJson, source: "retry" },
        evidenceItems: evidenceRows[0].itemsJson,
        evidenceCoverage: reuseEvidenceCollectionCoverage(
          mapEvidenceCollectionCoverage(evidenceRows[0].coverageJson),
          evidenceRows[0].id,
        ),
        evidenceRequirements: checkpoint.evidenceRequirementsJson,
        evidenceAdapterRefs: checkpoint.evidenceAdapterRefsJson,
        packRef: checkpoint.packRefJson,
        compiledPrompt: failedRun.compiledPrompt,
        inputHash: failedRun.inputHash,
        modelProfile,
        resultSchemaRef: checkpoint.resultSchemaRefJson ?? undefined,
        qualityPolicyRef: checkpoint.qualityPolicyRefJson ?? undefined,
        publicationPolicyRef: checkpoint.publicationPolicyRefJson ?? undefined,
        publicationPipelineRef: checkpoint.publicationPipelineRefJson ?? undefined,
        evidenceQualityDecision: checkpoint.evidenceQualityDecisionJson ?? undefined,
        contextVariables: checkpoint.contextVariablesJson,
        promptCompilerVersion: checkpoint.promptCompilerVersion,
        resultValidatorVersion: checkpoint.resultValidatorVersion,
        attempt: failedRun.attempt + 1,
        availableAt,
        reusedEvidenceFromSnapshotId: evidenceRows[0]?.id,
      },
    }),
  });
}

function dataInsufficientResult(decision: EvidenceQualityDecision): StructuredResult {
  return {
    envelopeVersion: "2.0",
    headline: "Evidence data is insufficient",
    executiveSummary: "The run stopped before model execution because required evidence did not satisfy the pinned quality policy.",
    changes: [],
    findings: [],
    actionItems: [],
    sources: [],
    nextRunSuggestions: [],
    claims: [],
    domainData: JSON.parse(JSON.stringify({
      artifactKind: "evidence_quality_data_insufficient",
      outcome: decision.outcome,
      policyRef: decision.policyRef,
      violations: decision.violations,
    })) as JsonValue,
    detail: "No model-generated report was produced. Review the evidence quality violations and retry with refreshed evidence.",
  };
}

async function persistBlockedEvidenceQualityRun(input: {
  actor: RequestActor;
  automationRow: typeof automations.$inferSelect;
  runId: string;
  leaseToken: string;
  started: number;
  decision: EvidenceQualityDecision;
}) {
  const completedAt = new Date().toISOString();
  const isFailure = input.decision.outcome === "fail";
  const status = isFailure ? "failed" : "review_required";
  const errorCode = isFailure
    ? "EVIDENCE_QUALITY_GATE_FAILED"
    : "EVIDENCE_QUALITY_DATA_INSUFFICIENT";
  const d1 = getD1();
  const statements: D1PreparedStatement[] = [];
  if (!isFailure) {
    statements.push(d1.prepare(
      `INSERT INTO result_artifacts (
        id, run_id, raw_output, raw_output_ref, raw_output_bytes,
        structured_result_json, normalization_status, renderer_version,
        validation_summary_json, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    ).bind(
      createId("artifact"),
      input.runId,
      null,
      null,
      0,
      JSON.stringify(dataInsufficientResult(input.decision)),
      "review_required",
      "evidence-quality-data-insufficient-v1",
      null,
      completedAt,
    ));
  }
  statements.push(d1.prepare(
    `UPDATE execution_runs SET
      status = ?, completed_at = ?, duration_ms = ?, provider = NULL,
      model = NULL, usage_json = NULL, heartbeat_at = ?, lease_token = NULL,
      lease_until = NULL, error_stage = 'evidence_quality', error_code = ?,
      error_message = ?, retryable = 0, recovery_action = ?
     WHERE id = ? AND lease_token = ?`,
  ).bind(
    status,
    completedAt,
    Date.now() - input.started,
    completedAt,
    errorCode,
    isFailure
      ? "Pinned evidence failed the evidence quality policy."
      : "Required evidence is insufficient; no model report was generated.",
    "Review evidence and explicitly refresh or retry",
    input.runId,
    input.leaseToken,
  ));
  await d1.batch(statements);
  await upsertAttention({
    automationRow: input.automationRow,
    runId: input.runId,
    type: isFailure ? "execution_failed" : "review_required",
    stage: "evidence_quality",
    code: errorCode,
    retryable: false,
    recoveryAction: "review",
  });
  await recordOperation(input.actor, {
    automationId: input.automationRow.id,
    runId: input.runId,
    eventType: isFailure ? "evidence_quality_failed" : "evidence_quality_data_insufficient",
    outcome: isFailure ? "failure" : "info",
    durationMs: Date.now() - input.started,
    metadata: {
      policyRef: JSON.stringify(input.decision.policyRef),
      violationCodes: input.decision.violations.map((item) => item.code).join(","),
      modelInvoked: false,
    },
  });
  await notifyBestEffort({
    automationId: input.automationRow.id,
    runId: input.runId,
    status,
    title: input.automationRow.name,
  });
  const rows = await getDb().select().from(executionRuns)
    .where(eq(executionRuns.id, input.runId)).limit(1);
  return rows[0];
}

export const MODEL_COST_GATE_BLOCKED_EVENT_TYPE = "model_cost_gate_blocked";

async function observeModelCostGateFailure(input: {
  actor: RequestActor;
  automationId: string;
  runId: string;
  decision: ModelCostGateDecision;
  retryPath?: RetryModelCostGatePath;
}) {
  try {
    await recordOperation(input.actor, {
      automationId: input.automationId,
      runId: input.runId,
      eventType: MODEL_COST_GATE_BLOCKED_EVENT_TYPE,
      outcome: "failure",
      metadata: {
        contractVersion: input.decision.contractVersion,
        status: input.decision.status,
        reason: input.decision.reason,
        verification: input.decision.verification,
        policyId: input.decision.policyId,
        policyVersion: input.decision.policyVersion,
        policyImplementationDigest: input.decision.policyImplementationDigest,
        maxCostMicros: input.decision.maxCostMicros,
        inputTokenLimit: input.decision.inputTokenLimit,
        outputTokenLimit: input.decision.outputTokenLimit,
        worstCaseCostMicros: input.decision.worstCaseCostMicros,
        pricingStatus: input.decision.pricingStatus,
        modelInvoked: false,
        ...(input.retryPath ? { retryPath: input.retryPath } : {}),
      },
    });
  } catch {
    console.error(JSON.stringify({
      level: "error",
      event: "model_cost_gate_observation_write_failed",
      automationId: input.automationId,
      runId: input.runId,
      status: input.decision.status,
    }));
  }
}

export async function processExecutionRun(runId: string) {
  const now = new Date();
  const leaseToken = crypto.randomUUID();
  const leaseUntil = new Date(now.getTime() + LEASE_MS).toISOString();
  const claim = await getD1().prepare(
    `UPDATE execution_runs SET
      status = 'running', lease_token = ?, lease_until = ?,
      heartbeat_at = ?, started_at = COALESCE(started_at, ?)
     WHERE id = ? AND status = 'queued' AND available_at <= ?
       AND cancel_requested_at IS NULL`,
  ).bind(
    leaseToken,
    leaseUntil,
    now.toISOString(),
    now.toISOString(),
    runId,
    now.toISOString(),
  ).run();
  if (!claim.meta.changes) {
    const rows = await getDb().select().from(executionRuns)
      .where(eq(executionRuns.id, runId)).limit(1);
    return rows[0];
  }

  const rows = await getDb()
    .select({ run: executionRuns, automation: automations })
    .from(executionRuns)
    .innerJoin(automations, eq(executionRuns.automationId, automations.id))
    .where(eq(executionRuns.id, runId))
    .limit(1);
  const joined = rows[0];
  if (!joined) throw new AppError("RUN_NOT_FOUND", "실행을 찾을 수 없습니다.", 404);
  const actor = systemActor(joined.automation);
  const [snapshotRows, domainRows, evidenceRows, schemaRows, checkpointRows, triggerVersionRows, intentRows] = await Promise.all([
    getDb().select().from(memorySnapshots)
      .where(eq(memorySnapshots.id, joined.run.memorySnapshotId)).limit(1),
    getDb().select().from(domainDefinitionVersions).where(and(
      eq(domainDefinitionVersions.automationId, joined.run.automationId),
      eq(domainDefinitionVersions.version, joined.run.domainDefinitionVersion),
    )).limit(1),
    getDb().select().from(evidenceSnapshots)
      .where(eq(evidenceSnapshots.runId, runId)).limit(1),
    getDb().select().from(memorySchemaVersions).where(and(
      eq(memorySchemaVersions.automationId, joined.run.automationId),
      eq(memorySchemaVersions.version, joined.run.memorySchemaVersion),
    )).limit(1),
    getDb().select().from(executionCheckpoints)
      .where(eq(executionCheckpoints.runId, runId)).limit(1),
    joined.run.triggerVersionId
      ? getDb().select().from(scheduleTriggerDefinitionVersions)
          .where(eq(scheduleTriggerDefinitionVersions.id, joined.run.triggerVersionId)).limit(1)
      : Promise.resolve([]),
    joined.run.runIntentId
      ? getDb().select().from(runIntents)
          .where(eq(runIntents.id, joined.run.runIntentId)).limit(1)
      : Promise.resolve([]),
  ]);
  const snapshot = snapshotRows[0];
  const domainDefinitionRow = domainRows[0];
  const memorySchemaRow = schemaRows[0];
  if (!snapshot || !domainDefinitionRow || !memorySchemaRow) {
    throw new AppError("MEMORY_SNAPSHOT_MISSING", "실행 메모리가 없습니다.", 500);
  }
  const memorySnapshot = mapMemorySnapshot(snapshot);
  const domainDefinition = mapDomainDefinitionVersion(domainDefinitionRow);
  const started = Date.now();
  try {
    assertPinnedArtifactContext({
      run: joined.run,
      checkpoint: checkpointRows[0],
      evidence: evidenceRows[0],
      intent: intentRows[0],
      domainDefinition,
      triggerVersion: triggerVersionRows[0],
    });
    const qualityDecision = joined.run.evidenceQualityDecisionJson;
    if (!qualityDecision) {
      throw new ResultIntegrityError(
        "PINNED_EVIDENCE_QUALITY_DECISION_MISSING",
        "The exact pinned evidence quality decision is unavailable.",
      );
    }
    if (qualityDecision && qualityDecision.outcome !== "pass") {
      return persistBlockedEvidenceQualityRun({
        actor,
        automationRow: joined.automation,
        runId,
        leaseToken,
        started,
        decision: qualityDecision,
      });
    }
    const previousArtifact = await verifiedPreviousArtifactContext(
      joined.run.automationId,
      joined.run.inputJson,
    );
    const pinnedModelProfile = joined.run.modelProfileJson ?? undefined;
    assertModelExecutionCost({
      compiledPrompt: joined.run.compiledPrompt,
      pinnedProfile: pinnedModelProfile,
    });
    const modelResult = await executeModel({
      compiledPrompt: joined.run.compiledPrompt,
      memoryRecords: memorySnapshot.records,
      memoryVersion: snapshot.version,
      evidenceItems: evidenceRows[0]?.itemsJson ?? [],
      reportSchema: domainDefinition.reportSchema,
      pinnedProfile: pinnedModelProfile,
      timeoutMs: MODEL_TIMEOUT_MS,
    });
    const structuredResult = projectStructuredResultSources({
      result: modelResult.structuredResult,
      evidenceItems: evidenceRows[0]?.itemsJson ?? [],
    });
    const pack = resolveDomainPack(runPackRef(joined.run));
    const legacyGenericPipeline = checkpointRows[0]?.resultValidatorVersion === RESULT_VALIDATOR_VERSION
      && !pack.publicationEvaluatorRef;
    const validationSummary = legacyGenericPipeline
      ? evaluateResult({
          result: structuredResult,
          evidenceItems: evidenceRows[0]?.itemsJson ?? [],
          schemaValid: !modelResult.needsReview,
        })
      : evaluatePublication({
          pack,
          result: structuredResult,
          evidenceItems: evidenceRows[0]?.itemsJson ?? [],
          schemaValid: !modelResult.needsReview,
          evidenceQualityDecision: qualityDecision,
          declarativePolicy: domainDefinition.declarativePublicationPolicy,
          declarativePolicyRef: checkpointRows[0]?.publicationPolicyRefJson ?? undefined,
          previousDomainData: joined.run.inputJson.previousRunDomainData,
          evidenceAdapterRefs: checkpointRows[0]?.evidenceAdapterRefsJson ?? [],
          previousArtifact,
        });
    const latestRows = await getDb().select({
      cancelRequestedAt: executionRuns.cancelRequestedAt,
    }).from(executionRuns).where(eq(executionRuns.id, runId)).limit(1);
    const completedAt = new Date().toISOString();
    if (latestRows[0]?.cancelRequestedAt) {
      await getD1().prepare(
        `UPDATE execution_runs SET
          status = 'canceled', completed_at = ?, duration_ms = ?,
          lease_token = NULL, lease_until = NULL
         WHERE id = ? AND lease_token = ?`,
      ).bind(completedAt, Date.now() - started, runId, leaseToken).run();
      return;
    }
    const storedRaw = await persistRawOutput({
      workspaceId: joined.automation.workspaceId,
      automationId: joined.automation.id,
      runId,
      rawOutput: modelResult.rawOutput,
    });
    const publicationPassed = validationSummary.publicationDecision?.outcome === "pass";
    const status = modelResult.needsReview || !publicationPassed ? "review_required" : "succeeded";
    const publicationSideEffectsAllowed = status === "succeeded" && publicationPassed;
    const d1 = getD1();
    await d1.batch([
      d1.prepare(
        `INSERT INTO result_artifacts (
          id, run_id, raw_output, raw_output_ref, raw_output_bytes,
          structured_result_json, normalization_status, renderer_version,
          validation_summary_json, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      ).bind(
        createId("artifact"),
        runId,
        storedRaw.rawOutput,
        storedRaw.rawOutputRef,
        storedRaw.bytes,
        JSON.stringify(structuredResult),
        modelResult.normalizationStatus,
        "result-blocks-v1",
        JSON.stringify(validationSummary),
        completedAt,
      ),
      d1.prepare(
        `UPDATE execution_runs SET
          status = ?, completed_at = ?, duration_ms = ?, provider = ?,
          model = ?, usage_json = ?, heartbeat_at = ?, lease_token = NULL,
          lease_until = NULL, error_stage = NULL, error_code = NULL,
          error_message = NULL, retryable = NULL, recovery_action = NULL
         WHERE id = ? AND lease_token = ?`,
      ).bind(
        status,
        completedAt,
        Date.now() - started,
        modelResult.provider,
        modelResult.model,
        JSON.stringify(modelResult.usage),
        completedAt,
        runId,
        leaseToken,
      ),
    ]);
    if (publicationSideEffectsAllowed) {
      try {
        const freshAutomationRows = await getDb().select().from(automations)
          .where(eq(automations.id, joined.automation.id)).limit(1);
        const proposalResult = await persistResultSuggestionProposals({
          actor,
          automationRow: freshAutomationRows[0] ?? joined.automation,
          run: mapRunWithPublicationPipeline(joined.run),
          result: structuredResult,
          memorySnapshot,
          memorySchema: mapMemorySchemaVersion(memorySchemaRow),
          domainDefinition,
        });
        await recordOperation(actor, {
          automationId: joined.automation.id,
          runId,
          eventType: proposalResult.failures.length
            ? "result_proposals_partially_persisted"
            : "result_proposals_persisted",
          outcome: proposalResult.failures.length ? "failure" : "success",
          metadata: {
            proposalCount: proposalResult.proposals.length,
            failureCount: proposalResult.failures.length,
          },
        });
      } catch (error) {
        await recordOperation(actor, {
          automationId: joined.automation.id,
          runId,
          eventType: "result_proposals_persist_failed",
          outcome: "failure",
          metadata: {
            code: error instanceof AppError ? error.code : "RESULT_PROPOSAL_PERSIST_FAILED",
          },
        });
      }
    }
    if (modelResult.needsReview || !publicationPassed) {
      await upsertAttention({
        automationRow: joined.automation,
        runId,
        type: "review_required",
        stage: "validation",
        code: modelResult.needsReview ? "RESULT_VALIDATION_FAILED" : "PUBLICATION_QUALITY_BLOCKED",
        retryable: modelResult.needsReview,
        recoveryAction: "review",
      });
    } else {
      await resolveExecutionAttention(joined.automation.id, completedAt);
    }
    await recordOperation(actor, {
      automationId: joined.automation.id,
      runId,
      eventType: modelResult.needsReview || !publicationPassed ? "run_review_required" : "run_succeeded",
      outcome: modelResult.needsReview || !publicationPassed ? "info" : "success",
      durationMs: Date.now() - started,
      metadata: {
        provider: modelResult.provider,
        model: modelResult.model,
        totalTokens: modelResult.usage.totalTokens,
        estimatedCostMicros: modelResult.usage.estimatedCostMicros,
        normalizationStatus: modelResult.normalizationStatus,
      },
    });
    await notifyBestEffort({
      automationId: joined.automation.id,
      runId,
      status,
      title: joined.automation.name,
    });
    if (publicationSideEffectsAllowed) await deliverRunResults(joined.automation.id, runId);
  } catch (error) {
    const integrityError = error instanceof ResultIntegrityError || error instanceof PublicationEvaluatorError
      ? error
      : undefined;
    const gatewayError = !integrityError && error instanceof ModelGatewayError
      ? error
      : !integrityError
        ? new ModelGatewayError("Worker execution failed", "MODEL_CALL_FAILED", true)
        : undefined;
    const errorStage: ErrorStage = integrityError ? "validation" : "model";
    const errorCode = integrityError?.code ?? gatewayError!.code;
    const retryable = integrityError ? false : gatewayError!.retryable;
    const completedAt = new Date().toISOString();
    const errorMessage = integrityError?.message ?? safeErrorMessage(errorCode);
    await getD1().prepare(
      `UPDATE execution_runs SET
        status = 'failed', completed_at = ?, duration_ms = ?,
        error_stage = ?, error_code = ?, error_message = ?,
        retryable = ?, recovery_action = ?, heartbeat_at = ?,
        lease_token = NULL, lease_until = NULL
       WHERE id = ? AND lease_token = ?`,
    ).bind(
      completedAt,
      Date.now() - started,
      errorStage,
      errorCode,
      errorMessage,
      retryable ? 1 : 0,
      retryable ? "다시 실행" : "검증 결과 확인",
      completedAt,
      runId,
      leaseToken,
    ).run();
    await upsertAttention({
      automationRow: joined.automation,
      runId,
      type: "execution_failed",
      stage: errorStage,
      code: errorCode,
      retryable,
      recoveryAction: retryable ? "retry" : "review",
    });
    if (gatewayError?.costGateDecision) {
      await observeModelCostGateFailure({
        actor,
        automationId: joined.automation.id,
        runId,
        decision: gatewayError.costGateDecision,
      });
    }
    await recordOperation(actor, {
      automationId: joined.automation.id,
      runId,
      eventType: "run_failed",
      outcome: "failure",
      durationMs: Date.now() - started,
      metadata: {
        stage: errorStage,
        code: errorCode,
        retryable,
      },
    });
    await notifyBestEffort({
      automationId: joined.automation.id,
      runId,
      status: "failed",
      title: joined.automation.name,
    });
    const failedRows = await getDb().select().from(executionRuns)
      .where(eq(executionRuns.id, runId)).limit(1);
    if (failedRows[0] && retryable) {
      await scheduleAutomaticRetry(actor, joined.automation, failedRows[0]);
    }
  }
  const finalRows = await getDb().select().from(executionRuns)
    .where(eq(executionRuns.id, runId)).limit(1);
  return finalRows[0];
}

export async function runNow(
  actor: RequestActor,
  automationId: string,
  variables?: Record<string, string>,
  requestedIdempotencyKey?: string,
) {
  const automationRow = await assertOwnedAutomation(actor, automationId);
  const intentKey = requestedIdempotencyKey?.trim()
    ? `manual:${automationId}:${requestedIdempotencyKey.trim().slice(0, 128)}`
    : `manual:${automationId}:${crypto.randomUUID()}`;
  const existingIntent = await getDb().select().from(runIntents)
    .where(eq(runIntents.idempotencyKey, intentKey)).limit(1);
  if (existingIntent[0]?.runId) return getRun(actor, existingIntent[0].runId);
  if (existingIntent[0]) {
    throw new AppError("RUN_INTENT_IN_PROGRESS", "같은 실행 요청을 이미 처리 중입니다.", 409, true);
  }
  const intentId = createId("run-intent");
  const now = new Date().toISOString();
  const pinned = await preparePinnedExecution({
    actor,
    automationRow,
    trigger: "manual",
    variables,
  });
  try {
    await getDb().insert(runIntents).values({
      id: intentId,
      automationId,
      triggerType: "manual",
      idempotencyKey: intentKey,
      status: "pending",
      missedRunPolicy: "run_once",
      payloadJson: variables ?? {},
      contextVariablesJson: pinned.contextVariables,
      promptVersionId: pinned.prompt.id,
      promptCompilerVersion: PROMPT_COMPILER_VERSION,
      memorySnapshotId: pinned.snapshot.id,
      memorySchemaVersionId: pinned.memorySchema.id,
      memorySchemaVersion: pinned.memorySchema.version,
      domainDefinitionVersionId: pinned.domainDefinition.id,
      domainDefinitionVersion: pinned.domainDefinition.version,
      packRefJson: pinned.packRef,
      evidenceRequirementsJson: pinned.evidenceRequirements,
      evidenceAdapterRefsJson: pinned.evidenceAdapterRefs,
      modelProfileJson: pinned.modelProfile,
      resultSchemaRefJson: pinned.resultSchemaRef,
      resultValidatorVersion: pinned.resultValidatorVersion,
      qualityPolicyRefJson: pinned.qualityPolicyRef,
      publicationPolicyRefJson: pinned.publicationPolicyRef,
      publicationPipelineRefJson: pinned.publicationPipelineRef,
      evidenceQualityDecisionJson: pinned.evidenceQualityDecision,
      executionInputJson: pinned.executionInput,
      compilerBaseContractJson: JSON.parse(canonicalPromptJson(pinned.executionInput.compilerBaseContract)),
      compilerBaseFingerprint: pinned.executionInput.compilerBaseFingerprint,
      compilerDerivationJson: JSON.parse(canonicalPromptJson(pinned.executionInput.compilerDerivation)),
      compilerDerivationFingerprint: pinned.executionInput.compilerDerivationFingerprint,
      evidenceItemsJson: pinned.evidenceItems,
      evidenceCoverageJson: pinned.evidenceCoverage,
      compiledPrompt: pinned.compiledPrompt,
      inputHash: pinned.inputHash,
      createdAt: now,
    });
  } catch (error) {
    if (!isConstraintError(error)) throw error;
    const existing = await getDb().select().from(runIntents).where(eq(runIntents.idempotencyKey, intentKey)).limit(1);
    if (existing[0]?.runId) return getRun(actor, existing[0].runId);
    throw new AppError("RUN_INTENT_IN_PROGRESS", "같은 실행 요청이 이미 처리 중입니다.", 409, true);
  }
  const queued = await insertQueuedRun({
    actor,
    automationRow,
    trigger: "manual",
    variables,
    idempotencyKey: intentKey,
    runIntentId: intentId,
    pinned: { ...pinned, attempt: 1, availableAt: now },
  });
  await getDb().update(runIntents).set({
    status: "materialized",
    runId: queued.id,
    materializedAt: new Date().toISOString(),
  }).where(eq(runIntents.id, intentId));
  await processExecutionRun(queued.id);
  return getRun(actor, queued.id);
}

export async function runTriggered(input: {
  actor: RequestActor;
  automationId: string;
  trigger: "event" | "webhook";
  triggerDefinitionId: string;
  variables?: Record<string, string>;
  idempotencyKey: string;
  missedRunPolicy: "skip" | "run_once" | "catch_up";
}) {
  const automationRow = await assertOwnedAutomation(input.actor, input.automationId);
  const key = `${input.trigger}:${input.triggerDefinitionId}:${input.idempotencyKey.slice(0, 128)}`;
  const existingIntent = await getDb().select().from(runIntents)
    .where(eq(runIntents.idempotencyKey, key)).limit(1);
  if (existingIntent[0]?.runId) return getRun(input.actor, existingIntent[0].runId);
  if (existingIntent[0]) {
    const materialized = await getDb().select({ id: executionRuns.id }).from(executionRuns)
      .where(eq(executionRuns.idempotencyKey, key)).limit(1);
    if (materialized[0]?.id) return getRun(input.actor, materialized[0].id);
    throw new AppError("RUN_INTENT_IN_PROGRESS", "같은 trigger 요청이 이미 처리 중입니다.", 409, true);
  }
  const intentId = createId("run-intent");
  const now = new Date().toISOString();
  const pinned = await preparePinnedExecution({
    actor: input.actor,
    automationRow,
    trigger: input.trigger,
    triggerDefinitionId: input.triggerDefinitionId,
    variables: input.variables,
  });
  try {
    await getDb().insert(runIntents).values({
      id: intentId,
      automationId: input.automationId,
      triggerDefinitionId: input.triggerDefinitionId,
      triggerType: input.trigger,
      idempotencyKey: key,
      status: "pending",
      missedRunPolicy: input.missedRunPolicy,
      payloadJson: input.variables ?? {},
      contextVariablesJson: pinned.contextVariables,
      promptVersionId: pinned.prompt.id,
      promptCompilerVersion: PROMPT_COMPILER_VERSION,
      memorySnapshotId: pinned.snapshot.id,
      memorySchemaVersionId: pinned.memorySchema.id,
      memorySchemaVersion: pinned.memorySchema.version,
      domainDefinitionVersionId: pinned.domainDefinition.id,
      domainDefinitionVersion: pinned.domainDefinition.version,
      packRefJson: pinned.packRef,
      evidenceRequirementsJson: pinned.evidenceRequirements,
      evidenceAdapterRefsJson: pinned.evidenceAdapterRefs,
      modelProfileJson: pinned.modelProfile,
      resultSchemaRefJson: pinned.resultSchemaRef,
      resultValidatorVersion: pinned.resultValidatorVersion,
      qualityPolicyRefJson: pinned.qualityPolicyRef,
      publicationPolicyRefJson: pinned.publicationPolicyRef,
      publicationPipelineRefJson: pinned.publicationPipelineRef,
      evidenceQualityDecisionJson: pinned.evidenceQualityDecision,
      executionInputJson: pinned.executionInput,
      compilerBaseContractJson: JSON.parse(canonicalPromptJson(pinned.executionInput.compilerBaseContract)),
      compilerBaseFingerprint: pinned.executionInput.compilerBaseFingerprint,
      compilerDerivationJson: JSON.parse(canonicalPromptJson(pinned.executionInput.compilerDerivation)),
      compilerDerivationFingerprint: pinned.executionInput.compilerDerivationFingerprint,
      evidenceItemsJson: pinned.evidenceItems,
      evidenceCoverageJson: pinned.evidenceCoverage,
      compiledPrompt: pinned.compiledPrompt,
      inputHash: pinned.inputHash,
      createdAt: now,
    });
  } catch (error) {
    if (!isConstraintError(error)) throw error;
    const existing = await getDb().select().from(runIntents).where(eq(runIntents.idempotencyKey, key)).limit(1);
    if (existing[0]?.runId) return getRun(input.actor, existing[0].runId);
    const materialized = await getDb().select({ id: executionRuns.id }).from(executionRuns)
      .where(eq(executionRuns.idempotencyKey, key)).limit(1);
    if (materialized[0]?.id) return getRun(input.actor, materialized[0].id);
    throw new AppError("RUN_INTENT_IN_PROGRESS", "같은 trigger 요청이 이미 처리 중입니다.", 409, true);
  }
  const queued = await insertQueuedRun({
    actor: input.actor,
    automationRow,
    trigger: input.trigger,
    variables: input.variables,
    idempotencyKey: key,
    runIntentId: intentId,
    triggerDefinitionId: input.triggerDefinitionId,
    pinned: { ...pinned, attempt: 1, availableAt: now },
  });
  await getDb().update(runIntents).set({ status: "materialized", runId: queued.id, materializedAt: new Date().toISOString() })
    .where(eq(runIntents.id, intentId));
  return getRun(input.actor, queued.id);
}

export async function retryRun(actor: RequestActor, runId: string) {
  const target = await readRunWithOwnership(actor, runId);
  if (!["failed", "review_required", "canceled"].includes(target.run.status)) {
    throw new AppError(
      "RUN_NOT_RETRYABLE",
      "실패·검토 필요·취소 실행만 다시 실행할 수 있습니다.",
      409,
    );
  }
  await enforceRunLimits(target.automation.id);
  const [promptRows, snapshotRows, domainRows, evidenceRows, checkpointRows] = await Promise.all([
    getDb().select().from(promptVersions)
      .where(eq(promptVersions.id, target.run.promptVersionId)).limit(1),
    getDb().select().from(memorySnapshots)
      .where(eq(memorySnapshots.id, target.run.memorySnapshotId)).limit(1),
    getDb().select().from(domainDefinitionVersions).where(and(
      eq(domainDefinitionVersions.automationId, target.run.automationId),
      eq(domainDefinitionVersions.version, target.run.domainDefinitionVersion),
    )).limit(1),
    target.run.evidenceSnapshotId
      ? getDb().select().from(evidenceSnapshots)
          .where(eq(evidenceSnapshots.id, target.run.evidenceSnapshotId)).limit(1)
      : Promise.resolve([]),
    getDb().select().from(executionCheckpoints)
      .where(eq(executionCheckpoints.runId, target.run.id)).limit(1),
  ]);
  if (!promptRows[0] || !snapshotRows[0] || !domainRows[0] || !evidenceRows[0] || !checkpointRows[0]) {
    throw new AppError("RETRY_CHECKPOINT_INCOMPLETE", "Retry evidence context is incomplete.", 409);
  }
  const checkpoint = checkpointRows[0];
  const availableAt = new Date().toISOString();
  return withPinnedRetryModelProfile({
    path: "manual_retry",
    sourceRunProfile: target.run.modelProfileJson,
    sourceCheckpointProfile: checkpoint.modelProfileJson,
    compiledPrompt: target.run.compiledPrompt,
    observe: ({ path, decision }) => observeModelCostGateFailure({
      actor,
      automationId: target.automation.id,
      runId: target.run.id,
      decision,
      retryPath: path,
    }),
    continueWithProfile: async (modelProfile) => {
      const queued = await insertQueuedRun({
        actor,
        automationRow: target.automation,
        trigger: "retry",
        parentRunId: target.run.id,
        idempotencyKey: `${target.run.id}:manual-retry:${crypto.randomUUID()}`,
        pinned: {
          prompt: promptRows[0],
          snapshot: snapshotRows[0],
          domainDefinition: domainRows[0],
          executionInput: { ...target.run.inputJson, source: "retry" },
          evidenceItems: evidenceRows[0].itemsJson,
          evidenceCoverage: reuseEvidenceCollectionCoverage(
            mapEvidenceCollectionCoverage(evidenceRows[0].coverageJson),
            evidenceRows[0].id,
          ),
          evidenceRequirements: checkpoint.evidenceRequirementsJson,
          evidenceAdapterRefs: checkpoint.evidenceAdapterRefsJson,
          packRef: checkpoint.packRefJson,
          modelProfile,
          resultSchemaRef: checkpoint.resultSchemaRefJson ?? undefined,
          qualityPolicyRef: checkpoint.qualityPolicyRefJson ?? undefined,
          publicationPolicyRef: checkpoint.publicationPolicyRefJson ?? undefined,
          publicationPipelineRef: checkpoint.publicationPipelineRefJson ?? undefined,
          evidenceQualityDecision: checkpoint.evidenceQualityDecisionJson ?? undefined,
          contextVariables: checkpoint.contextVariablesJson,
          promptCompilerVersion: checkpoint.promptCompilerVersion,
          resultValidatorVersion: checkpoint.resultValidatorVersion,
          compiledPrompt: target.run.compiledPrompt,
          inputHash: target.run.inputHash,
          attempt: 1,
          availableAt,
          reusedEvidenceFromSnapshotId: evidenceRows[0].id,
        },
      });
      await processExecutionRun(queued.id);
      await getD1().prepare(
        `UPDATE attention_items SET
          status = 'resolved', resolved_at = ?
         WHERE run_id = ? AND status IN ('open','processing')`,
      ).bind(new Date().toISOString(), target.run.id).run();
      return getRun(actor, queued.id);
    },
  });
}

export async function replayRun(
  actor: RequestActor,
  sourceRunId: string,
  input: {
    mode: "same_evidence" | "refresh_evidence";
    name?: string;
    variableOverrides?: Record<string, string>;
  },
) {
  if (!(input.mode === "same_evidence" || input.mode === "refresh_evidence")) {
    throw new AppError("VALIDATION_ERROR", "Replay mode가 올바르지 않습니다.", 400);
  }
  // Detach and reject reserved/bounded caller values before any replay write.
  const variableOverrides = sanitizeCallerVariables(input.variableOverrides);
  const target = await readRunWithOwnership(actor, sourceRunId);
  const [promptRows, snapshotRows, domainRows, evidenceRows, checkpointRows, intentRows] = await Promise.all([
    getDb().select().from(promptVersions).where(eq(promptVersions.id, target.run.promptVersionId)).limit(1),
    getDb().select().from(memorySnapshots).where(eq(memorySnapshots.id, target.run.memorySnapshotId)).limit(1),
    getDb().select().from(domainDefinitionVersions).where(and(
      eq(domainDefinitionVersions.automationId, target.run.automationId),
      eq(domainDefinitionVersions.version, target.run.domainDefinitionVersion),
    )).limit(1),
    getDb().select().from(evidenceSnapshots).where(eq(evidenceSnapshots.runId, sourceRunId)).limit(1),
    getDb().select().from(executionCheckpoints).where(eq(executionCheckpoints.runId, sourceRunId)).limit(1),
    target.run.runIntentId
      ? getDb().select().from(runIntents).where(eq(runIntents.id, target.run.runIntentId)).limit(1)
      : Promise.resolve([]),
  ]);
  if (!promptRows[0] || !snapshotRows[0] || !domainRows[0] || !evidenceRows[0] || !checkpointRows[0]) {
    throw new AppError("REPLAY_CHECKPOINT_INCOMPLETE", "Replay에 필요한 고정 체크포인트가 없습니다.", 409);
  }
  const prompt = promptRows[0];
  const snapshot = snapshotRows[0];
  const domainDefinitionRow = domainRows[0];
  const evidence = evidenceRows[0];
  const checkpoint = checkpointRows[0];
  if (
    checkpoint.runId !== target.run.id
    || checkpoint.automationId !== target.run.automationId
    || evidence.runId !== target.run.id
    || evidence.automationId !== target.run.automationId
    || target.run.evidenceSnapshotId !== evidence.id
    || checkpoint.evidenceSnapshotId !== evidence.id
    || checkpoint.promptVersionId !== prompt.id
    || checkpoint.memorySnapshotId !== snapshot.id
    || checkpoint.domainDefinitionVersion !== domainDefinitionRow.version
  ) {
    throw new AppError("REPLAY_CHECKPOINT_INCOMPLETE", "Replay source lineage does not match its checkpoint.", 409);
  }
  try {
    assertPinnedPublicationLineage({
      run: target.run,
      checkpoint,
      evidence,
      intent: intentRows[0],
      domainDefinition: mapDomainDefinitionVersion(domainDefinitionRow),
      allowHistoricalNull: false,
    });
  } catch (error) {
    throw new AppError(
      "REPLAY_PUBLICATION_LINEAGE_INVALID",
      error instanceof Error ? error.message : "Replay publication lineage is invalid.",
      409,
    );
  }
  await assertPinnedCompilerInputContract({
    pinned: {
      prompt,
      snapshot,
      domainDefinition: domainDefinitionRow,
      executionInput: target.run.inputJson,
      compiledPrompt: target.run.compiledPrompt,
      contextVariables: checkpoint.contextVariablesJson,
      promptCompilerVersion: checkpoint.promptCompilerVersion,
      evidenceSnapshotId: evidence.id,
    },
    allowLegacyAllAbsent: true,
    scheduledFor: checkpoint.scheduledFor ?? undefined,
    triggerDefinitionId: checkpoint.triggerId ?? undefined,
    triggerVersionId: checkpoint.triggerVersionId ?? undefined,
  });
  const now = new Date().toISOString();
  const scenarioId = createId("scenario");
  const isCurrentCompiler = checkpoint.promptCompilerVersion === PROMPT_COMPILER_VERSION;
  const sourceCallerVariables = isCurrentCompiler
    ? sanitizeCallerVariables(Object.fromEntries(
        Object.entries(target.run.inputJson.variables)
          .filter(([key]) => !isReservedExecutionVariableKey(key)),
      ))
    : {};
  const callerVariables = isCurrentCompiler
    ? sanitizeCallerVariables({ ...sourceCallerVariables, ...variableOverrides })
    : variableOverrides;
  const variables = { ...target.run.inputJson.variables, ...callerVariables };
  const contextVariables = isCurrentCompiler
    ? { ...checkpoint.contextVariablesJson, ...variableOverrides }
    : checkpoint.contextVariablesJson;
  const replayEvidenceSnapshotId = createId("evidence-snapshot");
  let replayInput: ExecutionInput;
  let compiledPrompt: string;
  let compilerBaseContract = target.run.inputJson.compilerBaseContract;
  let compilerBaseFingerprint = target.run.inputJson.compilerBaseFingerprint;
  let compilerDerivation = target.run.inputJson.compilerDerivation;
  let compilerDerivationFingerprint = target.run.inputJson.compilerDerivationFingerprint;

  if (input.mode === "same_evidence" && isCurrentCompiler) {
    const sourceContract = target.run.inputJson.compilerInputContract!;
    const automation = {
      ...mapAutomation(target.automation),
      name: sourceContract.automation.name,
      description: sourceContract.automation.description,
      model: sourceContract.automation.model,
      outputTemplate: sourceContract.automation.outputTemplate,
      promptVersion: prompt.version,
      memoryVersion: snapshot.version,
      memorySchemaVersion: snapshot.schemaVersion,
      domainDefinitionVersion: domainDefinitionRow.version,
    };
    const executionInput: ExecutionInput = {
      capturedAt: now,
      source: "replay",
      variables,
      ...(sourceContract.previousRun.summary
        ? { previousRunSummary: sourceContract.previousRun.summary }
        : {}),
      ...(target.run.inputJson.previousRunDomainData === undefined
        ? {}
        : { previousRunDomainData: structuredClone(target.run.inputJson.previousRunDomainData) }),
    };
    const compilerInputContract = buildPromptCompilerInput({
      automation,
      promptVersion: {
        id: prompt.id,
        automationId: prompt.automationId,
        version: prompt.version,
        instruction: prompt.instruction,
        outputInstruction: prompt.outputInstruction,
        changeReason: prompt.changeReason ?? undefined,
        previousVersionId: prompt.previousVersionId ?? undefined,
        createdBy: prompt.createdBy,
        createdById: prompt.createdById,
        createdAt: prompt.createdAt,
      },
      memoryRecords: mapMemorySnapshot(snapshot).records,
      domainDefinition: mapDomainDefinitionVersion(domainDefinitionRow),
      evidenceItems: evidence.itemsJson,
      executionInput,
      triggerLabel: promptTriggerLabel("replay"),
      contextVariables,
      scheduledFor: checkpoint.scheduledFor ?? undefined,
      memorySnapshotId: snapshot.id,
      evidenceSnapshotId: replayEvidenceSnapshotId,
      previousResultArtifactId: sourceContract.previousRun.resultArtifactId,
    });
    const compilerInputFingerprint = await fingerprintPromptCompilerInput(compilerInputContract);
    compilerBaseContract = target.run.inputJson.compilerBaseContract!;
    compilerBaseFingerprint = target.run.inputJson.compilerBaseFingerprint!;
    compilerDerivation = buildPromptCompilerDerivation({
      baseCompilerInputFingerprint: compilerBaseFingerprint,
      resolvedCompilerInputFingerprint: compilerInputFingerprint,
      triggerDefinitionId: checkpoint.triggerId,
      triggerVersionId: checkpoint.triggerVersionId,
      scheduledFor: checkpoint.scheduledFor,
      promptVersionId: prompt.id,
      memorySnapshotId: snapshot.id,
      evidenceSnapshotId: replayEvidenceSnapshotId,
      previousResultArtifactId: compilerInputContract.previousRun.resultArtifactId,
    });
    compilerDerivationFingerprint = await fingerprintPromptCompilerDerivation(compilerDerivation);
    replayInput = {
      ...executionInput,
      compilerInputContract,
      compilerInputFingerprint,
      compilerBaseContract,
      compilerBaseFingerprint,
      compilerDerivation,
      compilerDerivationFingerprint,
    };
    compiledPrompt = compilePromptContract(compilerInputContract);
    await assertPinnedCompilerInputContract({
      pinned: {
        prompt,
        snapshot,
        domainDefinition: domainDefinitionRow,
        executionInput: replayInput,
        compiledPrompt,
        contextVariables,
        promptCompilerVersion: checkpoint.promptCompilerVersion,
        evidenceSnapshotId: replayEvidenceSnapshotId,
      },
      allowLegacyAllAbsent: false,
      scheduledFor: checkpoint.scheduledFor ?? undefined,
      triggerDefinitionId: checkpoint.triggerId ?? undefined,
      triggerVersionId: checkpoint.triggerVersionId ?? undefined,
    });
  } else {
    replayInput = {
      ...target.run.inputJson,
      source: "replay",
      capturedAt: now,
      variables,
    };
    compiledPrompt = replayCompiledPrompt(target.run.compiledPrompt, variableOverrides);
  }

  return withPinnedRetryModelProfile({
    path: "replay",
    sourceRunProfile: target.run.modelProfileJson,
    sourceCheckpointProfile: checkpoint.modelProfileJson,
    compiledPrompt,
    observe: ({ path, decision }) => observeModelCostGateFailure({
      actor,
      automationId: target.automation.id,
      runId: target.run.id,
      decision,
      retryPath: path,
    }),
    continueWithProfile: async (modelProfile) => {
      // All caller-input, source/current lineage, and model-cost validation above
      // is complete before the first replay-scenario write or evidence refresh.
      await getDb().insert(replayScenarios).values({
        id: scenarioId,
        automationId: target.run.automationId,
        sourceRunId,
        mode: input.mode,
        name: input.name?.trim().slice(0, 120) || `Replay ${now}`,
        variableOverridesJson: variableOverrides,
        status: "queued",
        createdById: actor.ownerId,
        createdAt: now,
      });
      try {
        const queued = await insertQueuedRun({
          actor,
          automationRow: target.automation,
          trigger: "replay",
          parentRunId: sourceRunId,
          scheduledFor: checkpoint.scheduledFor ?? undefined,
          variables: callerVariables,
          idempotencyKey: `replay:${scenarioId}`,
          triggerDefinitionId: checkpoint.triggerId ?? undefined,
          triggerVersionId: checkpoint.triggerVersionId ?? undefined,
          pinned: {
            prompt,
            snapshot,
            domainDefinition: domainDefinitionRow,
            executionInput: replayInput,
            evidenceItems: evidence.itemsJson,
            evidenceCoverage: input.mode === "same_evidence"
              ? reuseEvidenceCollectionCoverage(
                  mapEvidenceCollectionCoverage(evidence.coverageJson),
                  evidence.id,
                )
              : mapEvidenceCollectionCoverage(evidence.coverageJson),
            evidenceRequirements: checkpoint.evidenceRequirementsJson,
            evidenceAdapterRefs: checkpoint.evidenceAdapterRefsJson,
            packRef: checkpoint.packRefJson,
            modelProfile,
            resultSchemaRef: checkpoint.resultSchemaRefJson ?? undefined,
            qualityPolicyRef: checkpoint.qualityPolicyRefJson ?? undefined,
            publicationPolicyRef: checkpoint.publicationPolicyRefJson ?? undefined,
            publicationPipelineRef: checkpoint.publicationPipelineRefJson ?? undefined,
            evidenceQualityDecision: checkpoint.evidenceQualityDecisionJson ?? undefined,
            contextVariables,
            evidenceSnapshotId: replayEvidenceSnapshotId,
            promptCompilerVersion: input.mode === "same_evidence"
              ? checkpoint.promptCompilerVersion
              : PROMPT_COMPILER_VERSION,
            resultValidatorVersion: checkpoint.resultValidatorVersion,
            compiledPrompt,
            inputHash: await sha256(JSON.stringify(replayInput)),
            attempt: 1,
            availableAt: now,
            refreshEvidence: input.mode === "refresh_evidence",
          },
        });
        await processExecutionRun(queued.id);
        const [source, result] = await Promise.all([getRun(actor, sourceRunId), getRun(actor, queued.id)]);
        const [sourceProposalRows, resultProposalRows] = await Promise.all([
          getDb().select().from(memoryMutationProposals).where(and(
            eq(memoryMutationProposals.runId, sourceRunId),
            eq(memoryMutationProposals.source, "result_suggestion"),
          )),
          getDb().select().from(memoryMutationProposals).where(and(
            eq(memoryMutationProposals.runId, queued.id),
            eq(memoryMutationProposals.source, "result_suggestion"),
          )),
        ]);
        const comparison = {
          sourceRunId,
          resultRunId: queued.id,
          sourceStatus: source.status,
          resultStatus: result.status,
          headlineChanged: source.artifact?.structuredResult.headline !== result.artifact?.structuredResult.headline,
          sourceCitationCoverage: source.artifact?.validationSummary?.citationCoverage ?? null,
          resultCitationCoverage: result.artifact?.validationSummary?.citationCoverage ?? null,
          sourceProposalCount: source.artifact?.structuredResult.nextRunSuggestions.length ?? 0,
          resultProposalCount: result.artifact?.structuredResult.nextRunSuggestions.length ?? 0,
          sourcePersistedProposals: sourceProposalRows.map((proposal) => ({
            id: proposal.id,
            resultItemId: proposal.resultItemId,
            status: proposal.status,
          })),
          resultPersistedProposals: resultProposalRows.map((proposal) => ({
            id: proposal.id,
            resultItemId: proposal.resultItemId,
            status: proposal.status,
          })),
          sourceProposalsUnchanged: sourceProposalRows.every((proposal) => proposal.runId === sourceRunId),
        };
        await getDb().update(replayScenarios).set({
          resultRunId: queued.id,
          status: result.status === "failed" ? "failed" : "completed",
          comparisonJson: comparison,
          completedAt: new Date().toISOString(),
        }).where(eq(replayScenarios.id, scenarioId));
        return { scenarioId, run: result, comparison };
      } catch (error) {
        await getDb().update(replayScenarios).set({ status: "failed", completedAt: new Date().toISOString() })
          .where(eq(replayScenarios.id, scenarioId));
        throw error;
      }
    },
  });
}

export async function cancelRun(actor: RequestActor, runId: string) {
  const target = await readRunWithOwnership(actor, runId);
  if (!["queued", "running"].includes(target.run.status)) {
    throw new AppError("RUN_NOT_CANCELABLE", "취소할 수 없는 실행입니다.", 409);
  }
  const now = new Date().toISOString();
  if (target.run.status === "queued") {
    await getDb().update(executionRuns).set({
      status: "canceled",
      cancelRequestedAt: now,
      completedAt: now,
    }).where(eq(executionRuns.id, runId));
  } else {
    await getDb().update(executionRuns).set({
      cancelRequestedAt: now,
    }).where(eq(executionRuns.id, runId));
  }
  await recordOperation(actor, {
    automationId: target.automation.id,
    runId,
    eventType: "run_cancel_requested",
    outcome: "info",
    metadata: { previousStatus: target.run.status },
  });
  return getRun(actor, runId);
}

const triggerLabels: Record<RunTrigger, string> = {
  scheduled: "Scheduled run",
  manual: "Manual run",
  retry: "Retry run",
  event: "Event run",
  webhook: "Webhook run",
  replay: "Replay run",
  evaluation: "Evaluation run",
};

async function artifactReadContext(
  run: typeof executionRuns.$inferSelect,
  storedCompatibility: ArtifactCompatibility,
  validationSummary?: ReportValidationSummary,
  structuredResult?: StructuredResult,
  normalizationStatus?: "strict" | "repaired" | "review_required",
): Promise<{
  compatibility: ArtifactCompatibility;
  provenance: ResultArtifactProvenance;
  evidenceItems: ReturnType<typeof evidenceItemsForArtifact>;
}> {
  const [checkpointRows, evidenceRows, promptRows, snapshotRows, domainRows, triggerRows, intentRows] = await Promise.all([
    getDb().select().from(executionCheckpoints)
      .where(eq(executionCheckpoints.runId, run.id)).limit(1),
    getDb().select().from(evidenceSnapshots)
      .where(eq(evidenceSnapshots.runId, run.id)).limit(1),
    getDb().select().from(promptVersions)
      .where(eq(promptVersions.id, run.promptVersionId)).limit(1),
    getDb().select().from(memorySnapshots)
      .where(eq(memorySnapshots.id, run.memorySnapshotId)).limit(1),
    getDb().select().from(domainDefinitionVersions).where(and(
      eq(domainDefinitionVersions.automationId, run.automationId),
      eq(domainDefinitionVersions.version, run.domainDefinitionVersion),
    )).limit(1),
    run.triggerVersionId
      ? getDb().select().from(scheduleTriggerDefinitionVersions)
          .where(eq(scheduleTriggerDefinitionVersions.id, run.triggerVersionId)).limit(1)
      : Promise.resolve([]),
    run.runIntentId
      ? getDb().select().from(runIntents)
          .where(eq(runIntents.id, run.runIntentId)).limit(1)
      : Promise.resolve([]),
  ]);
  const checkpoint = checkpointRows[0];
  const evidence = evidenceRows[0];
  const prompt = promptRows[0];
  const snapshot = snapshotRows[0];
  const domainRow = domainRows[0];
  const triggerVersion = triggerRows[0];
  const intent = intentRows[0];
  const compatibilityMode = storedCompatibility.mode;
  const strictEnvelope = compatibilityMode === "current_verified";
  let publicationLineage: PublicationLineageVerification = "legacy";
  const unavailable: string[] = [];
  if (!checkpoint) unavailable.push("checkpoint");
  if (!evidence) unavailable.push("evidenceSnapshot");
  if (!prompt) unavailable.push("promptVersion");
  if (!snapshot) unavailable.push("memorySnapshot");
  if (!domainRow) unavailable.push("domainDefinition");
  if (run.trigger === "scheduled" && !triggerVersion) unavailable.push("triggerVersion");
  if (checkpoint?.resultValidatorVersion.startsWith(CURRENT_PUBLICATION_PIPELINE_PREFIX)
    && !checkpoint.publicationPipelineRefJson) {
    unavailable.push("publicationPipelineRef");
  }
  const domainDefinition = domainRow ? mapDomainDefinitionVersion(domainRow) : undefined;
  if (strictEnvelope) {
    if (
      !prompt
      || prompt.version !== run.promptVersion
      || !snapshot
      || snapshot.version !== run.memoryVersion
      || snapshot.schemaVersion !== run.memorySchemaVersion
      || !domainDefinition
      || (run.trigger === "scheduled" && (
        !triggerVersion
        || triggerVersion.triggerId !== run.triggerDefinitionId
      ))
    ) {
      throw new AppError(
        "ARTIFACT_PROVENANCE_INTEGRITY_FAILED",
        "Pinned artifact provenance is missing or mismatched.",
        409,
      );
    }
    try {
      publicationLineage = assertPinnedArtifactContext({
        run,
        checkpoint,
        evidence,
        intent,
        domainDefinition,
        triggerVersion,
        allowHistoricalPublicationPipeline: true,
      });
      await assertPinnedCompilerInputContract({
        pinned: {
          prompt: prompt!,
          snapshot: snapshot!,
          domainDefinition: domainRow!,
          executionInput: run.inputJson,
          compiledPrompt: run.compiledPrompt,
          contextVariables: checkpoint!.contextVariablesJson,
          promptCompilerVersion: checkpoint!.promptCompilerVersion,
          evidenceSnapshotId: evidence!.id,
        },
        allowLegacyAllAbsent: allowLegacyCompilerLineageForArtifact(compatibilityMode),
        expectedSource: run.trigger,
        scheduledFor: checkpoint!.scheduledFor ?? undefined,
        triggerDefinitionId: checkpoint!.triggerId ?? undefined,
        triggerVersionId: checkpoint!.triggerVersionId ?? undefined,
        scheduledTriggerCompiler: triggerVersion ? {
          promptCompilerVersion: triggerVersion.promptCompilerVersion,
          compilerBaseContract: triggerVersion.compilerBaseContractJson,
          compilerBaseFingerprint: triggerVersion.compilerBaseFingerprint,
        } : undefined,
      });
      const pack = resolveDomainPack(runPackRef(run));
      const qualityDecision = run.evidenceQualityDecisionJson;
      const previousArtifact = await verifiedPreviousArtifactContext(run.automationId, run.inputJson);
      const expectedSummary = qualityDecision && structuredResult
        ? evaluatePublication({
            pack,
            result: structuredResult,
            evidenceItems: evidence!.itemsJson,
            schemaValid: normalizationStatus !== "review_required"
              && validateJsonSchema(structuredResult.domainData, domainDefinition.reportSchema).length === 0,
            evidenceQualityDecision: qualityDecision,
            declarativePolicy: domainDefinition.declarativePublicationPolicy,
            declarativePolicyRef: checkpoint!.publicationPolicyRefJson ?? undefined,
            previousDomainData: run.inputJson.previousRunDomainData,
            evidenceAdapterRefs: checkpoint!.evidenceAdapterRefsJson,
            previousArtifact,
          })
        : undefined;
      const exactDataInsufficientArtifact = qualityDecision?.outcome === "data_insufficient"
        && structuredResult !== undefined
        && validationSummary === undefined
        && JSON.stringify(structuredResult) === JSON.stringify(dataInsufficientResult(qualityDecision));
      if (!exactDataInsufficientArtifact) {
        assertStoredPublicationDecision({
          pack,
          pinnedIdentity: checkpoint!.resultValidatorVersion,
          summary: validationSummary,
          expectedSummary,
          declarativePolicyRef: checkpoint!.publicationPolicyRefJson ?? undefined,
        });
      }
    } catch (error) {
      throw new AppError(
        "ARTIFACT_PROVENANCE_INTEGRITY_FAILED",
        error instanceof Error ? error.message : "Pinned artifact provenance is invalid.",
        409,
      );
    }
  }
  const reportSchemaRef = checkpoint?.resultSchemaRefJson;
  const compilerLineageComplete = [
    checkpoint?.promptCompilerVersion,
    run.inputJson.compilerInputContract,
    run.inputJson.compilerInputFingerprint,
    run.inputJson.compilerBaseContract,
    run.inputJson.compilerBaseFingerprint,
    run.inputJson.compilerDerivation,
    run.inputJson.compilerDerivationFingerprint,
  ].every((value) => value !== undefined && value !== null);
  if (!compilerLineageComplete) {
    if (strictEnvelope) {
      throw new AppError(
        "ARTIFACT_PROVENANCE_INTEGRITY_FAILED",
        "Verified artifact compiler lineage is unavailable.",
        409,
      );
    }
    unavailable.push("compilerLineage");
  }
  const verification = strictEnvelope
    ? projectPublicationLineageReadVerification(publicationLineage)
    : "legacy_unverified";
  const compatibility: ArtifactCompatibility = verification === "verified"
    ? storedCompatibility
    : storedCompatibility.mode === "legacy_unverified"
      ? storedCompatibility
      : {
          mode: "legacy_unverified",
          message: "이 결과는 publication pipeline 구조화 계보 도입 전 기록이므로 검증된 현재 결과로 표시하지 않습니다.",
        };
  return {
    compatibility,
    provenance: {
      verification,
      unavailable,
      dataCapturedAt: run.inputJson.capturedAt ?? null,
      trigger: {
        label: run.trigger === "scheduled"
          ? triggerVersion?.label ?? triggerLabels[run.trigger]
          : triggerLabels[run.trigger],
        definitionId: run.triggerDefinitionId ?? null,
        versionId: run.triggerVersionId ?? null,
        scheduledFor: run.scheduledFor ?? null,
        contextVariables: checkpoint?.contextVariablesJson ?? {},
      },
      prompt: { version: run.promptVersion, id: prompt?.id ?? null },
      memory: {
        version: run.memoryVersion,
        snapshotId: snapshot?.id ?? null,
        schemaVersion: run.memorySchemaVersion,
      },
      evidence: {
        snapshotId: evidence?.id ?? null,
        capturedAt: evidence?.capturedAt ?? null,
      },
      domain: {
        definitionVersion: run.domainDefinitionVersion,
        definitionVersionId: domainRow?.id ?? null,
        kind: domainDefinition?.kind ?? null,
        name: domainDefinition?.name ?? null,
        packRef: domainDefinition?.packRef ?? null,
      },
      reportSchema: {
        domainDefinitionVersionId: reportSchemaRef?.domainDefinitionVersionId ?? null,
        schema: reportSchemaRef?.schema ?? null,
      },
      publication: {
        pipelineIdentity: checkpoint?.resultValidatorVersion ?? null,
        pipelineRef: checkpoint?.publicationPipelineRefJson ?? null,
        policyRef: checkpoint?.publicationPolicyRefJson ?? null,
        decision: validationSummary?.publicationDecision ?? null,
      },
      compiler: {
        version: checkpoint?.promptCompilerVersion ?? null,
        triggerVersion: triggerVersion?.promptCompilerVersion ?? null,
        inputContractVersion: run.inputJson.compilerInputContract?.contractVersion ?? null,
        baseInputFingerprint: run.inputJson.compilerBaseFingerprint ?? null,
        resolvedInputFingerprint: run.inputJson.compilerInputFingerprint ?? null,
        derivationFingerprint: run.inputJson.compilerDerivationFingerprint ?? null,
        derivation: run.inputJson.compilerDerivation ?? null,
      },
      checkpointId: checkpoint?.id ?? null,
    },
    evidenceItems: evidenceItemsForArtifact(evidence?.itemsJson ?? []),
  };
}

export async function getRun(actor: RequestActor, runId: string) {
  await readRunWithOwnership(actor, runId);
  const runRows = await getDb().select().from(executionRuns)
    .where(eq(executionRuns.id, runId)).limit(1);
  const artifactRows = await getDb().select().from(resultArtifacts)
    .where(eq(resultArtifacts.runId, runId)).limit(1);
  if (!runRows[0]) throw new AppError("RUN_NOT_FOUND", "실행이 없습니다.", 404);
  const publicationLineage = await assertReadablePublicationLineage(runRows[0]);
  return mapRunWithPublicationPipeline(runRows[0], artifactRows[0], undefined, publicationLineage);
}

export async function getRunEvidence(
  actor: RequestActor,
  runId: string,
): Promise<RunEvidencePayload> {
  const target = await readRunWithOwnership(actor, runId);
  const run = target.run;
  const [checkpointRows, evidenceRows, intentRows] = await Promise.all([
    getDb().select().from(executionCheckpoints)
      .where(eq(executionCheckpoints.runId, run.id)).limit(1),
    getDb().select().from(evidenceSnapshots)
      .where(eq(evidenceSnapshots.runId, run.id)).limit(1),
    run.runIntentId
      ? getDb().select().from(runIntents)
          .where(eq(runIntents.id, run.runIntentId)).limit(1)
      : Promise.resolve([]),
  ]);
  const checkpoint = checkpointRows[0];
  const evidence = evidenceRows[0];
  const intent = intentRows[0];
  const noDeclaredEvidence = !run.checkpointId
    && !run.evidenceSnapshotId
    && !run.runIntentId
    && !checkpoint
    && !evidence;
  if (noDeclaredEvidence) {
    throw new AppError(
      "RUN_EVIDENCE_NOT_FOUND",
      "This run has no pinned evidence lineage.",
      404,
    );
  }

  try {
    if (
      !checkpoint
      || !evidence
      || !evidence.coverageJson
      || !run.evidenceQualityDecisionJson
      || !checkpoint.evidenceQualityDecisionJson
      || !evidence.evidenceQualityDecisionJson
      || !isExactQualityPolicyRef(checkpoint.qualityPolicyRefJson)
      || (run.runIntentId ? !intent : checkpoint.runIntentId !== null)
    ) {
      throw new RunEvidenceIntegrityError("Pinned evidence records are incomplete.");
    }
    const qualityPolicyRef = checkpoint.qualityPolicyRefJson;
    const domainRows = await getDb().select().from(domainDefinitionVersions).where(and(
      eq(domainDefinitionVersions.id, qualityPolicyRef.domainDefinitionVersionId),
      eq(domainDefinitionVersions.automationId, run.automationId),
    )).limit(1);
    if (!domainRows[0]) {
      throw new RunEvidenceIntegrityError("The exact pinned DomainDefinition is unavailable.");
    }
    const domainDefinition = mapDomainDefinitionVersion(domainRows[0]);
    assertPinnedEvidenceContext({ run, checkpoint, evidence, domainDefinition });
    const publicationLineage = assertPinnedPublicationLineage({
      run,
      checkpoint,
      evidence,
      intent,
      domainDefinition,
      allowHistoricalNull: true,
    });
    if (
      qualityPolicyRef.domainDefinitionVersion !== domainDefinition.version
      || domainDefinition.version !== run.domainDefinitionVersion
    ) {
      throw new RunEvidenceIntegrityError("The pinned DomainDefinition version does not match.");
    }
    const expectedPolicyRef = await createTrustedQualityPolicyRef({
      domainDefinitionVersionId: domainDefinition.id,
      domainDefinitionVersion: domainDefinition.version,
      policy: domainDefinition.evidenceQualityPolicy,
      storedPolicyDigest: domainDefinition.evidenceQualityPolicyDigest,
      storedEvaluatorVersion: domainDefinition.evidenceQualityEvaluatorVersion,
    });
    if (
      !sameJson(qualityPolicyRef, expectedPolicyRef)
      || !sameJson(run.qualityPolicyRefJson, expectedPolicyRef)
      || !sameJson(run.evidenceQualityDecisionJson.policyRef, expectedPolicyRef)
    ) {
      throw new RunEvidenceIntegrityError("The pinned evidence quality policy does not match.");
    }
    const expectedDecision = evaluateEvidenceQuality({
      policy: domainDefinition.evidenceQualityPolicy,
      policyRef: expectedPolicyRef,
      requirements: checkpoint.evidenceRequirementsJson,
      evidenceItems: evidence.itemsJson,
      evidenceAdapterRefs: checkpoint.evidenceAdapterRefsJson,
    });
    assertEvidenceQualityDecisionIntegrity(expectedDecision, run.evidenceQualityDecisionJson);
    assertEvidenceQualityDecisionIntegrity(expectedDecision, checkpoint.evidenceQualityDecisionJson);
    assertEvidenceQualityDecisionIntegrity(expectedDecision, evidence.evidenceQualityDecisionJson);

    assertPinnedRunIntentEvidenceLineage({
      run: {
        id: run.id,
        automationId: run.automationId,
        runIntentId: run.runIntentId,
      },
      checkpoint: {
        runIntentId: checkpoint.runIntentId,
        packRef: checkpoint.packRefJson,
        requirements: checkpoint.evidenceRequirementsJson,
        adapterRefs: checkpoint.evidenceAdapterRefsJson,
        qualityPolicyRef: expectedPolicyRef,
        qualityDecision: expectedDecision,
      },
      evidence: {
        items: evidence.itemsJson,
        coverage: evidence.coverageJson,
      },
      intent: intent ? {
        id: intent.id,
        runId: intent.runId,
        automationId: intent.automationId,
        status: intent.status,
        domainDefinitionVersionId: intent.domainDefinitionVersionId,
        domainDefinitionVersion: intent.domainDefinitionVersion,
        packRef: intent.packRefJson,
        requirements: intent.evidenceRequirementsJson,
        adapterRefs: intent.evidenceAdapterRefsJson,
        items: intent.evidenceItemsJson,
        coverage: intent.evidenceCoverageJson,
        qualityPolicyRef: intent.qualityPolicyRefJson,
        qualityDecision: intent.evidenceQualityDecisionJson,
      } : undefined,
      domain: { id: domainDefinition.id, version: domainDefinition.version },
    });

    const requirements = projectRunEvidenceRequirements({
      requirements: checkpoint.evidenceRequirementsJson,
      adapterRefs: checkpoint.evidenceAdapterRefsJson,
      evidenceItems: evidence.itemsJson,
      qualityDecision: expectedDecision,
    });
    return {
      contractVersion: "schedio-run-evidence-v1",
      runId: run.id,
      automationId: run.automationId,
      runStatus: run.status,
      verification: projectPublicationLineageReadVerification(publicationLineage),
      lineage: {
        evidenceSnapshot: {
          id: evidence.id,
          capturedAt: evidence.capturedAt,
          createdAt: evidence.createdAt,
        },
        checkpointId: checkpoint.id,
        runIntentId: intent?.id ?? null,
        domainDefinition: {
          id: domainDefinition.id,
          version: domainDefinition.version,
        },
        packRef: runPackRef(run),
        qualityPolicyRef: expectedPolicyRef,
      },
      qualityDecision: expectedDecision,
      coverage: evidence.coverageJson,
      requirements,
      evidenceItems: evidenceItemsForArtifact(evidence.itemsJson),
    };
  } catch (error) {
    if (
      !(error instanceof RunEvidenceIntegrityError)
      && !(error instanceof ResultIntegrityError)
      && !(error instanceof AppError)
    ) {
      throw error;
    }
    if (error instanceof AppError && error.status >= 500) throw error;
    throw new AppError(
      "RUN_EVIDENCE_LINEAGE_INTEGRITY_FAILED",
      error instanceof Error ? error.message : "Pinned evidence lineage is invalid.",
      409,
    );
  }
}

export async function getRunArtifact(
  actor: RequestActor,
  runId: string,
  options: { includeRaw?: boolean } = {},
) {
  const target = await readRunWithOwnership(actor, runId);
  const rows = await getDb().select().from(resultArtifacts)
    .where(eq(resultArtifacts.runId, runId)).limit(1);
  const artifact = rows[0];
  if (!artifact) {
    throw new AppError("ARTIFACT_NOT_FOUND", "실행 결과가 없습니다.", 404);
  }
  const stored = adaptStoredStructuredResult(artifact.structuredResultJson);
  const validationSummary = adaptValidationSummary(artifact.validationSummaryJson);
  const context = await artifactReadContext(
    target.run,
    stored.compatibility,
    validationSummary,
    stored.compatibility.mode === "current_verified" ? stored.result as StructuredResult : undefined,
    artifact.normalizationStatus,
  );
  const structuredResult: StructuredResultView = context.compatibility.mode === "current_verified"
    ? stored.result
    : {
        ...stored.result,
        sources: stored.result.sources.map((source) => ({
          ...source,
          verification: "legacy_unverified" as const,
        })),
      };
  let rawOutput = options.includeRaw ? artifact.rawOutput ?? undefined : undefined;
  if (options.includeRaw && !rawOutput && artifact.rawOutputRef) {
    const object = await getRuntimeEnv().ARTIFACTS?.get(artifact.rawOutputRef);
    rawOutput = object ? await object.text() : undefined;
  }
  return {
    artifactId: artifact.id,
    runId,
    automationId: target.automation.id,
    structuredResult,
    normalizationStatus: artifact.normalizationStatus,
    rawOutput,
    rawOutputBytes: artifact.rawOutputBytes,
    rendererVersion: artifact.rendererVersion,
    validationSummary,
    compatibility: context.compatibility,
    provenance: context.provenance,
    evidenceItems: context.evidenceItems,
    reportSchema: context.provenance.reportSchema.schema,
    createdAt: artifact.createdAt,
  };
}

export async function dispatchDueAutomations(nowIso = new Date().toISOString()) {
  const due = await getDb().select({
    automation: automations,
    trigger: automationTriggers,
    version: scheduleTriggerDefinitionVersions,
  }).from(automationTriggers)
    .innerJoin(automations, eq(automationTriggers.automationId, automations.id))
    .leftJoin(
      scheduleTriggerDefinitionVersions,
      eq(automationTriggers.activeVersionId, scheduleTriggerDefinitionVersions.id),
    )
    .where(and(
      eq(automations.status, "active"),
      eq(automationTriggers.triggerType, "schedule"),
      eq(automationTriggers.enabled, true),
      lte(automationTriggers.nextRunAt, nowIso),
    ))
    .orderBy(asc(automationTriggers.nextRunAt), asc(automationTriggers.id))
    .limit(50);
  const results: Array<{
    automationId: string;
    triggerId: string;
    triggerVersionId?: string;
    scheduledFor?: string;
    runId?: string;
    duplicate: boolean;
    errorCode?: string;
  }> = [];
  for (const candidate of due) {
    const { automation: automationRow, trigger, version } = candidate;
    const actor = systemActor(automationRow);
    const scheduledFor = trigger.nextRunAt ?? undefined;
    const reject = async (errorCode: string) => {
      await recordOperation(actor, {
        automationId: automationRow.id,
        eventType: "schedule_dispatch_rejected",
        outcome: "failure",
        metadata: { triggerId: trigger.id, errorCode },
      });
      results.push({
        automationId: automationRow.id,
        triggerId: trigger.id,
        triggerVersionId: version?.id,
        scheduledFor,
        duplicate: false,
        errorCode,
      });
    };
    const eligibilityError = scheduleTriggerDispatchError({
      enabled: trigger.enabled,
      triggerId: trigger.id,
      activeVersionId: trigger.activeVersionId,
      version,
      nextRunAt: scheduledFor,
    });
    if (eligibilityError) {
      await reject(eligibilityError);
      continue;
    }
    if (!scheduledFor || !version) continue;
    const key = scheduledIdempotencyKey(version.id, scheduledFor);
    const intentId = createId("run-intent");
    try {
      const decision = scheduleDispatchDecision(version.missedRunPolicy, scheduledFor, nowIso);
      const nextRunAt = calculateNextRunAt(decision.nextRunBase, {
        scheduleKind: version.scheduleKind,
        weekdays: version.weekdaysJson,
        time: version.time,
        timezone: version.timezone,
        holidayPolicy: version.holidayPolicy,
        holidays: version.holidaysJson,
        calendarRef: version.calendarRef ?? undefined,
      });
      const pinned = await preparePinnedExecution({
        actor,
        automationRow,
        trigger: "scheduled",
        triggerLabel: version.label,
        triggerDefinitionId: trigger.id,
        triggerVersionId: version.id,
        triggerCompilerVersion: version.promptCompilerVersion,
        compilerBaseContract: version.compilerBaseContractJson ?? undefined,
        compilerBaseFingerprint: version.compilerBaseFingerprint ?? undefined,
        scheduledFor,
        timezone: version.timezone,
        variables: stringifyExecutionContextVariables(version.contextVariablesJson),
        contextVariables: version.contextVariablesJson,
      });
      const status = decision.action === "skip" ? "superseded" : "pending";
      const errorCode = decision.action === "skip" ? "MISSED_RUN_SKIPPED" : null;
      const d1 = getD1();
      const batch = await d1.batch([
        d1.prepare(
          `INSERT INTO run_intents (
            id, automation_id, trigger_definition_id, trigger_version_id,
            trigger_type, scheduled_for, idempotency_key, status,
            missed_run_policy, payload_json, context_variables_json,
            prompt_version_id, prompt_compiler_version, memory_snapshot_id,
            memory_schema_version_id, memory_schema_version,
            domain_definition_version_id, domain_definition_version,
            pack_ref_json, evidence_requirements_json, evidence_adapter_refs_json,
            model_profile_json, result_schema_ref_json, result_validator_version,
            quality_policy_ref_json, publication_policy_ref_json,
            publication_pipeline_ref_json, evidence_quality_decision_json,
            execution_input_json, compiler_base_contract_json,
            compiler_base_fingerprint, compiler_derivation_json,
            compiler_derivation_fingerprint, evidence_items_json,
            evidence_coverage_json, compiled_prompt, input_hash, error_code, created_at
          )
          SELECT
            ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?
          WHERE EXISTS (
            SELECT 1 FROM automation_triggers
            WHERE id = ? AND automation_id = ? AND trigger_type = 'schedule'
              AND enabled = 1 AND active_version_id = ? AND next_run_at = ?
              AND revision = ?
          )`,
        ).bind(
          intentId,
          automationRow.id,
          trigger.id,
          version.id,
          "schedule",
          scheduledFor,
          key,
          status,
          version.missedRunPolicy,
          JSON.stringify(stringifyExecutionContextVariables(version.contextVariablesJson)),
          JSON.stringify(version.contextVariablesJson),
          pinned.prompt.id,
          PROMPT_COMPILER_VERSION,
          pinned.snapshot.id,
          pinned.memorySchema.id,
          pinned.memorySchema.version,
          pinned.domainDefinition.id,
          pinned.domainDefinition.version,
          JSON.stringify(pinned.packRef),
          JSON.stringify(pinned.evidenceRequirements),
          JSON.stringify(pinned.evidenceAdapterRefs),
          JSON.stringify(pinned.modelProfile),
          JSON.stringify(pinned.resultSchemaRef),
          pinned.resultValidatorVersion,
          JSON.stringify(pinned.qualityPolicyRef),
          JSON.stringify(pinned.publicationPolicyRef),
          JSON.stringify(pinned.publicationPipelineRef),
          JSON.stringify(pinned.evidenceQualityDecision),
           JSON.stringify(pinned.executionInput),
           JSON.stringify(pinned.executionInput.compilerBaseContract),
           pinned.executionInput.compilerBaseFingerprint,
           JSON.stringify(pinned.executionInput.compilerDerivation),
           pinned.executionInput.compilerDerivationFingerprint,
           JSON.stringify(pinned.evidenceItems),
          JSON.stringify(pinned.evidenceCoverage),
          pinned.compiledPrompt,
          pinned.inputHash,
          errorCode,
          nowIso,
          trigger.id,
          automationRow.id,
          version.id,
          scheduledFor,
          trigger.revision,
        ),
        d1.prepare(
          `UPDATE automation_triggers
           SET next_run_at = ?, revision = revision + 1, updated_at = ?
           WHERE id = ? AND automation_id = ? AND trigger_type = 'schedule'
             AND enabled = 1 AND active_version_id = ? AND next_run_at = ?
             AND revision = ?
             AND EXISTS (SELECT 1 FROM run_intents WHERE id = ?)`,
        ).bind(
          nextRunAt,
          nowIso,
          trigger.id,
          automationRow.id,
          version.id,
          scheduledFor,
          trigger.revision,
          intentId,
        ),
        d1.prepare(
          `UPDATE automations
           SET legacy_next_run_at = ?, next_run_at = ?, updated_at = ?
           WHERE id = ? AND EXISTS (
             SELECT 1 FROM automation_triggers
             WHERE id = ? AND automation_id = automations.id
               AND is_compatibility_primary = 1 AND next_run_at = ?
               AND revision = ?
           )`,
        ).bind(nextRunAt, nextRunAt, nowIso, automationRow.id, trigger.id, nextRunAt, trigger.revision + 1),
        d1.prepare(
          `INSERT INTO operation_events (
             id, workspace_id, owner_id, automation_id, run_id, event_type,
             outcome, duration_ms, metadata_json, created_at
           )
           SELECT ?,?,?,?,?,?,?,NULL,?,?
           WHERE EXISTS (SELECT 1 FROM run_intents WHERE id = ?)`,
        ).bind(
          createId("operation"),
          actor.workspaceId,
          actor.ownerId,
          automationRow.id,
          null,
          decision.action === "skip" ? "schedule_occurrence_skipped" : "run_intent_created",
          decision.action === "skip" ? "info" : "success",
          JSON.stringify({ triggerId: trigger.id, triggerVersionId: version.id, scheduledFor }),
          nowIso,
          intentId,
        ),
      ]);
      if (!batch[0]?.meta.changes || !batch[1]?.meta.changes) {
        results.push({
          automationId: automationRow.id,
          triggerId: trigger.id,
          triggerVersionId: version.id,
          scheduledFor,
          duplicate: true,
        });
        continue;
      }
      if (decision.action === "skip") {
        results.push({
          automationId: automationRow.id,
          triggerId: trigger.id,
          triggerVersionId: version.id,
          scheduledFor,
          duplicate: false,
          errorCode: "MISSED_RUN_SKIPPED",
        });
        continue;
      }
      await enforceRunLimits(automationRow.id, true);
      const queued = await insertQueuedRun({
        actor,
        automationRow,
        trigger: "scheduled",
        scheduledFor,
        idempotencyKey: key,
        runIntentId: intentId,
        triggerDefinitionId: trigger.id,
        triggerVersionId: version.id,
        timezone: version.timezone,
        pinned: { ...pinned, attempt: 1, availableAt: nowIso },
      });
      await getDb().update(runIntents).set({
        status: "materialized",
        runId: queued.id,
        materializedAt: nowIso,
      }).where(eq(runIntents.id, intentId));
      results.push({
        automationId: automationRow.id,
        triggerId: trigger.id,
        triggerVersionId: version.id,
        scheduledFor,
        runId: queued.id,
        duplicate: false,
      });
    } catch (error) {
      if (isConstraintError(error)) {
        const existing = await getDb().select().from(runIntents)
          .where(eq(runIntents.idempotencyKey, key)).limit(1);
        results.push({
          automationId: automationRow.id,
          triggerId: trigger.id,
          triggerVersionId: version.id,
          scheduledFor,
          runId: existing[0]?.runId ?? undefined,
          duplicate: true,
        });
        continue;
      }
      const errorCode = error instanceof AppError
        ? error.code
        : error instanceof CalendarProviderRegistryError
          ? error.code
          : "RUN_INTENT_FAILED";
      await getDb().update(runIntents).set({ status: "failed", errorCode })
        .where(eq(runIntents.id, intentId));
      await reject(errorCode);
    }
  }
  return results;
}

async function recoverMaterializedScheduleRunIntent(
  intent: typeof runIntents.$inferSelect,
) {
  const existingRows = await getDb().select({ id: executionRuns.id })
    .from(executionRuns)
    .where(and(
      eq(executionRuns.runIntentId, intent.id),
      eq(executionRuns.idempotencyKey, intent.idempotencyKey),
    ))
    .limit(1);
  if (!existingRows[0]) return undefined;
  await getDb().update(runIntents).set({
    status: "materialized",
    runId: existingRows[0].id,
    materializedAt: new Date().toISOString(),
    errorCode: null,
  }).where(and(
    eq(runIntents.id, intent.id),
    eq(runIntents.status, "pending"),
  ));
  return existingRows[0];
}

async function quarantineRunIntentMaterializationFailure(input: {
  actor: RequestActor;
  automationId: string;
  intentId: string;
  errorCode: string;
}) {
  const now = new Date().toISOString();
  const d1 = getD1();
  const batch = await d1.batch([
    d1.prepare(
      `UPDATE run_intents
       SET status = 'failed', error_code = ?
       WHERE id = ? AND status = 'pending'`,
    ).bind(input.errorCode, input.intentId),
    d1.prepare(
      `INSERT INTO operation_events (
         id, workspace_id, owner_id, automation_id, run_id, event_type,
         outcome, duration_ms, metadata_json, created_at
       )
       SELECT ?,?,?,?,?, 'run_intent_materialization_failed',
         'failure', NULL, ?, ?
       WHERE changes() = 1`,
    ).bind(
      createId("operation"),
      input.actor.workspaceId,
      input.actor.ownerId,
      input.automationId,
      null,
      JSON.stringify({ intentId: input.intentId, errorCode: input.errorCode }),
      now,
    ),
  ]);
  return Number(batch[0]?.meta.changes ?? 0) === 1;
}

async function materializePendingScheduleRunIntents(limit: number) {
  const candidates = await getDb()
    .select({ intent: runIntents, automation: automations })
    .from(runIntents)
    .innerJoin(automations, eq(runIntents.automationId, automations.id))
    .where(and(
      eq(runIntents.triggerType, "schedule"),
      eq(runIntents.status, "pending"),
    ))
    .orderBy(asc(runIntents.createdAt), asc(runIntents.id))
    .limit(limit);
  for (const { intent, automation } of candidates) {
    const actor = systemActor(automation);
    try {
      if (await recoverMaterializedScheduleRunIntent(intent)) continue;
      if (
        !intent.triggerDefinitionId
        || !intent.triggerVersionId
        || !intent.scheduledFor
        || !intent.promptVersionId
        || !intent.promptCompilerVersion
        || !intent.memorySnapshotId
        || !intent.memorySchemaVersionId
        || intent.memorySchemaVersion === null
        || !intent.domainDefinitionVersionId
        || intent.domainDefinitionVersion === null
        || !intent.packRefJson
        || !intent.modelProfileJson
        || !intent.resultSchemaRefJson
        || !intent.resultValidatorVersion
        || !intent.qualityPolicyRefJson
        || (intent.resultValidatorVersion.startsWith("schedio-publication-pipeline-v2:")
          && (!intent.publicationPolicyRefJson || !intent.publicationPipelineRefJson))
        || !intent.evidenceQualityDecisionJson
        || !intent.executionInputJson
        || !intent.compilerBaseContractJson
        || !intent.compilerBaseFingerprint
        || !intent.compilerDerivationJson
        || !intent.compilerDerivationFingerprint
        || !intent.evidenceCoverageJson
        || !intent.compiledPrompt
        || !intent.inputHash
      ) {
        throw new AppError("PINNED_CONTEXT_MISSING", "Pinned RunIntent inputs are incomplete.", 409);
      }
      if (
        canonicalPromptJson(intent.compilerBaseContractJson)
          !== canonicalPromptJson(intent.executionInputJson.compilerBaseContract)
        || intent.compilerBaseFingerprint !== intent.executionInputJson.compilerBaseFingerprint
        || canonicalPromptJson(intent.compilerDerivationJson)
          !== canonicalPromptJson(intent.executionInputJson.compilerDerivation)
        || intent.compilerDerivationFingerprint !== intent.executionInputJson.compilerDerivationFingerprint
      ) {
        throw new AppError("PINNED_COMPILER_INPUT_MISMATCH", "RunIntent compiler lineage is inconsistent.", 409);
      }
      const [promptRows, snapshotRows, schemaRows, domainRows, triggerVersionRows] = await Promise.all([
        getDb().select().from(promptVersions).where(eq(promptVersions.id, intent.promptVersionId)).limit(1),
        getDb().select().from(memorySnapshots).where(eq(memorySnapshots.id, intent.memorySnapshotId)).limit(1),
        getDb().select().from(memorySchemaVersions).where(eq(memorySchemaVersions.id, intent.memorySchemaVersionId)).limit(1),
        getDb().select().from(domainDefinitionVersions)
          .where(eq(domainDefinitionVersions.id, intent.domainDefinitionVersionId)).limit(1),
        getDb().select().from(scheduleTriggerDefinitionVersions)
          .where(eq(scheduleTriggerDefinitionVersions.id, intent.triggerVersionId)).limit(1),
      ]);
      if (!promptRows[0] || !snapshotRows[0] || !schemaRows[0] || !domainRows[0] || !triggerVersionRows[0]) {
        throw new AppError("PINNED_CONTEXT_MISSING", "Pinned RunIntent records are unavailable.", 409);
      }
      await enforceRunLimits(automation.id, true);
      const queued = await insertQueuedRun({
        actor,
        automationRow: automation,
        trigger: "scheduled",
        scheduledFor: intent.scheduledFor,
        variables: intent.payloadJson,
        idempotencyKey: intent.idempotencyKey,
        runIntentId: intent.id,
        triggerDefinitionId: intent.triggerDefinitionId,
        triggerVersionId: intent.triggerVersionId,
        timezone: triggerVersionRows[0].timezone,
        pinned: {
          prompt: promptRows[0],
          snapshot: snapshotRows[0],
          memorySchema: schemaRows[0],
          domainDefinition: domainRows[0],
          executionInput: intent.executionInputJson,
          evidenceSnapshotId: intent.executionInputJson.compilerInputContract?.evidence.snapshotId ?? undefined,
          evidenceItems: intent.evidenceItemsJson,
          evidenceCoverage: mapEvidenceCollectionCoverage(intent.evidenceCoverageJson),
          compiledPrompt: intent.compiledPrompt,
          inputHash: intent.inputHash,
          packRef: intent.packRefJson,
          evidenceRequirements: intent.evidenceRequirementsJson,
          evidenceAdapterRefs: intent.evidenceAdapterRefsJson,
          modelProfile: intent.modelProfileJson,
          resultSchemaRef: intent.resultSchemaRefJson,
          qualityPolicyRef: intent.qualityPolicyRefJson,
          publicationPolicyRef: intent.publicationPolicyRefJson ?? undefined,
          publicationPipelineRef: intent.publicationPipelineRefJson ?? undefined,
          evidenceQualityDecision: intent.evidenceQualityDecisionJson,
          contextVariables: intent.contextVariablesJson,
          promptCompilerVersion: intent.promptCompilerVersion,
          resultValidatorVersion: intent.resultValidatorVersion,
          attempt: 1,
          availableAt: intent.createdAt,
          refreshEvidence: false,
        },
      });
      await getDb().update(runIntents).set({
        status: "materialized",
        runId: queued.id,
        materializedAt: new Date().toISOString(),
      }).where(and(
        eq(runIntents.id, intent.id),
        eq(runIntents.status, "pending"),
      ));
    } catch (error) {
      if (await recoverMaterializedScheduleRunIntent(intent)) continue;
      const errorCode = error instanceof AppError ? error.code : "RUN_INTENT_MATERIALIZATION_FAILED";
      await quarantineRunIntentMaterializationFailure({
        actor,
        automationId: automation.id,
        intentId: intent.id,
        errorCode,
      });
    }
  }
}

export async function consumeQueuedRuns(limit = 10) {
  await materializePendingScheduleRunIntents(limit);
  const rows = await getDb().select({ id: executionRuns.id })
    .from(executionRuns)
    .where(and(
      eq(executionRuns.status, "queued"),
      lte(executionRuns.availableAt, new Date().toISOString()),
    ))
    .orderBy(asc(executionRuns.availableAt))
    .limit(limit);
  const results = [];
  for (const row of rows) {
    results.push(await processExecutionRun(row.id));
  }
  return results;
}

export async function reconcileExpiredRuns(nowIso = new Date().toISOString()) {
  const expired = await getDb()
    .select({ run: executionRuns, automation: automations })
    .from(executionRuns)
    .innerJoin(automations, eq(executionRuns.automationId, automations.id))
    .where(and(
      eq(executionRuns.status, "running"),
      lte(executionRuns.leaseUntil, nowIso),
    ))
    .limit(50);
  for (const { run, automation } of expired) {
    const actor = systemActor(automation);
    await getDb().update(executionRuns).set({
      status: "failed",
      completedAt: nowIso,
      errorStage: "worker",
      errorCode: "WORKER_LEASE_EXPIRED",
      errorMessage: safeErrorMessage("WORKER_LEASE_EXPIRED"),
      retryable: true,
      recoveryAction: "자동 재시도",
      leaseToken: null,
      leaseUntil: null,
    }).where(and(
      eq(executionRuns.id, run.id),
      eq(executionRuns.status, "running"),
    ));
    await upsertAttention({
      automationRow: automation,
      runId: run.id,
      type: "worker_orphaned",
      stage: "worker",
      code: "WORKER_LEASE_EXPIRED",
      retryable: true,
      recoveryAction: "retry",
    });
    const updatedRows = await getDb().select().from(executionRuns)
      .where(eq(executionRuns.id, run.id)).limit(1);
    if (updatedRows[0]) {
      await scheduleAutomaticRetry(actor, automation, updatedRows[0]);
    }
  }
  const retriedDeliveries = await retryDueDeliveries(nowIso);
  return { reconciled: expired.length, retriedDeliveries };
}

export async function schedulerTick(nowIso = new Date().toISOString()) {
  const dispatched = await dispatchDueAutomations(nowIso);
  const reconciled = await reconcileExpiredRuns(nowIso);
  const consumed = await consumeQueuedRuns(10);
  return {
    dispatched: dispatched.length,
    reconciled: reconciled.reconciled,
    retriedDeliveries: reconciled.retriedDeliveries,
    consumed: consumed.length,
  };
}

export async function observedSchedulerTick(input: {
  scheduledAt: string;
  runtime: "cloudflare_scheduled" | "self_host_internal";
  driverId: string;
}) {
  return executeObservedSchedulerTick({
    attempt: input,
    execute: () => schedulerTick(input.scheduledAt),
    record: appendSchedulerTickObservation,
    onRecordFailure: (failure) => {
      console.error(JSON.stringify({
        event: "scheduler_tick_observation_write_failed",
        ...failure,
      }));
    },
  });
}

export async function listRuns(
  actor: RequestActor,
  automationId: string,
  query: string | {
    cursorValues?: string[];
    limitValues?: string[];
  } = {},
): Promise<RunPagePayload> {
  // Preserve 404 isolation before revealing query validation details.
  await assertOwnedAutomation(actor, automationId);
  let cursor;
  let limit;
  try {
    ({ cursor, limit } = parseRunPageQuery(
      typeof query === "string" ? { cursorValues: [query] } : query,
    ));
  } catch (error) {
    if (!(error instanceof RunCursorValidationError)) throw error;
    throw new AppError(
      error.code,
      error.code === "RUN_CURSOR_INVALID"
        ? "실행 이력 커서가 올바르지 않습니다."
        : "실행 이력 개수는 1부터 50 사이의 정수여야 합니다.",
      400,
    );
  }
  const filters = [
    eq(executionRuns.automationId, automationId),
    eq(automations.id, automationId),
    eq(automations.ownerId, actor.ownerId),
    eq(automations.workspaceId, actor.workspaceId),
  ];
  if (cursor?.kind === "legacy") {
    filters.push(lt(executionRuns.createdAt, cursor.createdAt));
  } else if (cursor) {
    filters.push(or(
      lt(executionRuns.createdAt, cursor.createdAt),
      and(
        eq(executionRuns.createdAt, cursor.createdAt),
        lt(executionRuns.id, cursor.id),
      ),
    )!);
  }
  const rows = await getDb().select({
    run: executionRuns,
    artifactId: resultArtifacts.id,
  }).from(executionRuns)
    .innerJoin(automations, eq(executionRuns.automationId, automations.id))
    .leftJoin(resultArtifacts, eq(resultArtifacts.runId, executionRuns.id))
    .where(and(...filters))
    .orderBy(desc(executionRuns.createdAt), desc(executionRuns.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const lastRun = page.at(-1)?.run;
  return {
    runs: page.map(({ run, artifactId }) => mapRun(run, undefined, artifactId ?? undefined)),
    nextCursor: rows.length > limit && lastRun ? encodeRunCursor(lastRun) : undefined,
  };
}

export async function actOnAttentionItem(
  actor: RequestActor,
  attentionId: string,
  action: "retry" | "review" | "ignore" | "reconnect",
) {
  const rows = await getDb()
    .select({ attention: attentionItems, automation: automations })
    .from(attentionItems)
    .innerJoin(automations, eq(attentionItems.automationId, automations.id))
    .where(and(
      eq(attentionItems.id, attentionId),
      eq(automations.ownerId, actor.ownerId),
      eq(automations.workspaceId, actor.workspaceId),
    ))
    .limit(1);
  const target = rows[0];
  if (!target) {
    throw new AppError("ATTENTION_NOT_FOUND", "확인할 작업이 없습니다.", 404);
  }
  if (!["open", "processing"].includes(target.attention.status)) {
    throw new AppError("ATTENTION_ALREADY_RESOLVED", "이미 처리된 작업입니다.", 409);
  }
  const now = new Date().toISOString();
  if (action === "retry") {
    if (!target.attention.retryable || !target.attention.runId) {
      throw new AppError("ATTENTION_NOT_RETRYABLE", "재시도할 수 없는 작업입니다.", 409);
    }
    await getDb().update(attentionItems).set({ status: "processing" })
      .where(eq(attentionItems.id, attentionId));
    const run = await retryRun(actor, target.attention.runId);
    await getDb().update(attentionItems).set({
      status: run.status === "succeeded" ? "resolved" : "open",
      resolvedAt: run.status === "succeeded" ? now : null,
    }).where(eq(attentionItems.id, attentionId));
    return run;
  }
  const status = action === "ignore" ? "ignored" : "resolved";
  await getDb().update(attentionItems).set({
    status,
    resolvedAt: now,
  }).where(eq(attentionItems.id, attentionId));
  await recordOperation(actor, {
    automationId: target.automation.id,
    runId: target.attention.runId ?? undefined,
    eventType: `attention_${action}`,
    outcome: "success",
    metadata: {
      attentionType: target.attention.type,
      previousStatus: target.attention.status,
    },
  });
  return { id: attentionId, status };
}

export async function getOperationalMetrics(actor: RequestActor) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1_000).toISOString();
  const rows = await getDb()
    .select({
      run: executionRuns,
      evidenceSnapshotId: evidenceSnapshots.id,
      evidenceCoverage: evidenceSnapshots.coverageJson,
    })
    .from(executionRuns)
    .innerJoin(automations, eq(executionRuns.automationId, automations.id))
    .leftJoin(evidenceSnapshots, and(
      eq(evidenceSnapshots.runId, executionRuns.id),
      eq(evidenceSnapshots.automationId, executionRuns.automationId),
    ))
    .where(and(
      eq(automations.ownerId, actor.ownerId),
      eq(automations.workspaceId, actor.workspaceId),
      sql`${executionRuns.createdAt} >= ${since}`,
    ));
  const completed = rows.filter(({ run }) => (
    ["succeeded", "failed", "review_required", "canceled"].includes(run.status)
  ));
  const succeeded = rows.filter(({ run }) => run.status === "succeeded");
  const reviewRequired = rows.filter(({ run }) => run.status === "review_required");
  const retries = rows.filter(({ run }) => run.trigger === "retry");
  const queued = rows.filter(({ run }) => run.status === "queued");
  const durations = completed
    .map(({ run }) => run.durationMs)
    .filter((value): value is number => typeof value === "number");
  const modelCosts = summarizeModelCostObservations(rows.map(({ run }) => ({
    provider: run.provider,
    model: run.model,
    usage: run.usageJson,
  })));
  const adapterMetrics = summarizeAdapterOperationalMetrics(rows
    .filter(({ evidenceSnapshotId }) => Boolean(evidenceSnapshotId))
    .map(({ evidenceCoverage }) => mapEvidenceCollectionCoverage(evidenceCoverage)));
  return {
    window: "24h",
    totalRuns: rows.length,
    successRate: completed.length ? succeeded.length / completed.length : 0,
    schemaFailureRate: completed.length
      ? reviewRequired.length / completed.length
      : 0,
    averageLatencyMs: durations.length
      ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length)
      : 0,
    queueDepth: queued.length,
    retryCount: retries.length,
    estimatedCostMicros: modelCosts.knownEstimatedCostMicros,
    knownCostObservationCount: modelCosts.knownCount,
    unknownCostObservationCount: modelCosts.unknownCount,
    notApplicableCostObservationCount: modelCosts.notApplicableCount,
    modelCostObservations: modelCosts.byProviderModel,
    adapterMetrics,
    generatedAt: new Date().toISOString(),
  };
}

export async function readiness() {
  const started = Date.now();
  const d1Result = await getD1().prepare(
    "SELECT COUNT(*) AS count FROM automations",
  ).first<{ count: number }>();
  const queueResult = await getD1().prepare(
    `SELECT COUNT(*) AS count FROM execution_runs
     WHERE status IN ('queued','running')`,
  ).first<{ count: number }>();
  const env = getRuntimeEnv();
  const simulatorEnabled = env.SCHEDIO_SIMULATOR_MODE === "enabled";
  const codexCliEnabled = env.SCHEDIO_MODEL_GATEWAY === "codex_cli";
  const codexCliReady = codexCliEnabled
    && Boolean(env.SCHEDIO_CODEX_CLI_PATH?.trim())
    && typeof env.SCHEDIO_CODEX_CLI_EXECUTOR === "function";
  const modelReady = codexCliEnabled
    ? codexCliReady
    : Boolean(env.OPENAI_API_KEY || simulatorEnabled);
  const internalAuthReady = Boolean(env.SCHEDIO_INTERNAL_SECRET) || simulatorEnabled;
  const providerBindings = evidenceProviderReadiness(
    listDomainPacks(),
    (binding) => evidenceProviderCredentialConfigured(binding, env),
  );
  return {
    ready: Boolean(d1Result)
      && modelReady
      && internalAuthReady,
    checks: {
      d1: Boolean(d1Result),
      model: codexCliEnabled
        ? codexCliReady ? "codex_cli" : "missing"
        : env.OPENAI_API_KEY
          ? "openai"
          : simulatorEnabled
            ? "simulator"
            : "missing",
      internalAuth: internalAuthReady ? "configured" : "missing",
      r2: Boolean(env.ARTIFACTS),
      queueDepth: Number(queueResult?.count ?? 0),
      evidenceProviders: providerBindings,
    },
    latencyMs: Date.now() - started,
  };
}

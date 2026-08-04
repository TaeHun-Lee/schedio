import type {
  DomainPackRef,
  EvidenceAdapterRef as DomainEvidenceAdapterRef,
  EvidenceCollectionCoverage,
  EvidenceItem,
  EvidenceQualityDecision,
  EvidenceRequirement,
  JsonSchema,
  JsonValue,
  MemoryMutationProposal,
} from "./domain";
import type {
  ExecutionInput,
  ModelCostEnvelope,
  ModelCostPolicyRef,
  ModelPricingRef,
} from "./automation";
import type {
  HolidayPolicy,
  MissedRunPolicy,
  ScheduleKind,
  ScheduleTriggerInput,
} from "./schedule";

export type { MissedRunPolicy } from "./schedule";

export interface ApprovalInboxItem {
  automationId: string;
  automationName: string;
  proposal: MemoryMutationProposal;
}

export interface ScheduleTriggerDefinitionVersion {
  id: string;
  triggerId: string;
  version: number;
  previousVersionId?: string;
  createdById: string;
  createdAt: string;
  changeReason: string;
  label: string;
  scheduleKind: ScheduleKind;
  time: string;
  timezone: string;
  weekdays: number[];
  holidayPolicy: HolidayPolicy;
  holidays: string[];
  missedRunPolicy: MissedRunPolicy;
  contextVariables: Record<string, JsonValue>;
  calendarRef?: string;
  promptCompilerVersion?: string;
  compilerBaseContract?: import("./automation").PromptCompilerInputContract;
  compilerBaseFingerprint?: string;
}

export interface TriggerDefinition {
  id: string;
  automationId: string;
  triggerType: "schedule" | "event" | "webhook";
  name: string;
  enabled: boolean;
  isCompatibilityPrimary: boolean;
  activeVersionId?: string;
  nextRunAt?: string;
  revision: number;
  missedRunPolicy: MissedRunPolicy;
  config: {
    scheduleKind?: "daily" | "weekdays" | "weekly" | "monthly_last_day";
    weekdays?: number[];
    time?: string;
    timezone?: string;
    holidayPolicy?: HolidayPolicy;
    holidays?: string[];
    contextVariables?: Record<string, JsonValue>;
    calendarRef?: string;
    eventName?: string;
    webhookSecretDigest?: string;
  };
  activeVersion?: ScheduleTriggerDefinitionVersion;
  createdAt: string;
  updatedAt: string;
}

export type ScheduleTriggerPreviewGuard =
  | {
      contract: "schedule-trigger-preview/v1";
      operation: "create";
      previewedAt: string;
      projectedNextRunAt: string | null;
      enabled: boolean;
      canonicalDraftDigest: string;
    }
  | {
      contract: "schedule-trigger-preview/v1";
      operation: "update";
      previewedAt: string;
      projectedNextRunAt: string | null;
      enabled: boolean;
      triggerId: string;
      expectedRevision: number;
      canonicalDraftDigest: string;
    };

export type CreateTriggerInput =
  | ({
      triggerType: "schedule";
      enabled?: boolean;
      previewGuard?: ScheduleTriggerPreviewGuard;
    } & ScheduleTriggerInput)
  | {
      triggerType: "event" | "webhook";
      name: string;
      missedRunPolicy?: MissedRunPolicy;
      eventName?: string;
      webhookSecret?: string;
    };

export interface UpdateTriggerInput extends Partial<ScheduleTriggerInput> {
  triggerId: string;
  expectedRevision: number;
  enabled?: boolean;
  previewGuard?: ScheduleTriggerPreviewGuard;
}

export type ScheduleTriggerCreateDraft = Extract<CreateTriggerInput, { triggerType: "schedule" }>;

export type ScheduleTriggerPreviewInput =
  | { operation: "create"; draft: ScheduleTriggerCreateDraft }
  | { operation: "update"; draft: UpdateTriggerInput };

export interface ScheduleTriggerPreviewState {
  triggerId?: string;
  name: string;
  enabled: boolean;
  nextRunAt: string | null;
  revision: number;
  version: number;
  scheduleKind: ScheduleKind;
  weekdays: number[];
  time: string;
  timezone: string;
  holidayPolicy: HolidayPolicy;
  holidays: string[];
  missedRunPolicy: MissedRunPolicy;
  contextVariables: Record<string, JsonValue>;
  calendarRef?: string;
}

export type ScheduleTriggerMutationPreview =
  | {
      operation: "create";
      normalizedDraft: ScheduleTriggerCreateDraft & { previewGuard: Extract<ScheduleTriggerPreviewGuard, { operation: "create" }> };
      before: null;
      after: ScheduleTriggerPreviewState;
      changeSummary: string[];
      hasChanges: true;
      previewedAt: string;
    }
  | {
      operation: "update";
      normalizedDraft: UpdateTriggerInput & { previewGuard: Extract<ScheduleTriggerPreviewGuard, { operation: "update" }> };
      before: ScheduleTriggerPreviewState;
      after: ScheduleTriggerPreviewState;
      changeSummary: string[];
      hasChanges: boolean;
      previewedAt: string;
    };

export interface RunIntent {
  id: string;
  automationId: string;
  triggerDefinitionId?: string;
  triggerVersionId?: string;
  triggerType: "schedule" | "event" | "webhook" | "manual" | "replay" | "evaluation";
  scheduledFor?: string;
  idempotencyKey: string;
  status: "pending" | "materialized" | "failed" | "superseded";
  missedRunPolicy: MissedRunPolicy;
  payload: Record<string, string>;
  contextVariables: Record<string, JsonValue>;
  promptVersionId?: string;
  promptCompilerVersion?: string;
  memorySnapshotId?: string;
  memorySchemaVersionId?: string;
  memorySchemaVersion?: number;
  domainDefinitionVersionId?: string;
  domainDefinitionVersion?: number;
  packRef?: DomainPackRef;
  evidenceRequirements: EvidenceRequirement[];
  evidenceAdapterRefs: EvidenceAdapterRef[];
  modelProfile?: ModelProfileRef;
  resultSchemaRef?: ResultSchemaRef;
  resultValidatorVersion?: string;
  qualityPolicyRef?: QualityPolicyRef;
  publicationPolicyRef?: import("./domain").ExactPublicationPolicyRef;
  executionInput?: ExecutionInput;
  compilerBaseContract?: import("./automation").PromptCompilerInputContract;
  compilerBaseFingerprint?: string;
  compilerDerivation?: import("./automation").PromptCompilerDerivationContract;
  compilerDerivationFingerprint?: string;
  evidenceItems: EvidenceItem[];
  evidenceCoverage?: EvidenceCollectionCoverage;
  evidenceQualityDecision?: EvidenceQualityDecision;
  compiledPrompt?: string;
  inputHash?: string;
  runId?: string;
  errorCode?: string;
  createdAt: string;
  materializedAt?: string;
}

export type EvidenceAdapterRef = DomainEvidenceAdapterRef;

export interface ModelProfileRef {
  provider: "openai" | "codex_cli" | "simulator";
  model: string;
  /** Present on newly materialized runs; historical checkpoints remain readable without it. */
  pricingRef?: ModelPricingRef;
  /** Server-owned hard limit identity. Absence is read-only legacy compatibility. */
  costPolicyRef?: ModelCostPolicyRef;
  /** Exact per-request upper bound derived from the immutable compiled prompt. */
  costEnvelope?: ModelCostEnvelope;
}

export interface ResultSchemaRef {
  domainDefinitionVersionId: string;
  schema: JsonSchema | null;
}

export type QualityPolicyRef = import("./domain").QualityPolicyRef;

export interface ReportValidationSummary {
  validatorVersion: string;
  schemaValid: boolean;
  citationState: "measured" | "not_applicable" | "legacy_numeric";
  citationCoverage: number | null;
  claimCount: number;
  citedClaimCount: number;
  missingEvidenceIds: string[];
  staleEvidenceIds: string[];
  warnings: string[];
  publicationDecision?: import("./domain").PublicationDecision;
}

export interface ReplayScenario {
  id: string;
  automationId: string;
  sourceRunId: string;
  resultRunId?: string;
  mode: "same_evidence" | "refresh_evidence";
  name: string;
  variableOverrides: Record<string, string>;
  status: "queued" | "completed" | "failed";
  comparison?: JsonValue;
  createdById: string;
  createdAt: string;
  completedAt?: string;
}

export interface DeliveryTarget {
  id: string;
  automationId: string;
  channel: "in_app" | "webhook" | "email" | "slack" | "notion";
  name: string;
  enabled: boolean;
  config: { url?: string; destination?: string };
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryAttempt {
  id: string;
  targetId: string;
  runId: string;
  status: "pending" | "succeeded" | "retrying" | "failed" | "unsupported";
  attempt: number;
  idempotencyKey: string;
  responseCode?: number;
  errorCode?: string;
  nextAttemptAt?: string;
  createdAt: string;
  completedAt?: string;
}

export interface EvaluationFixture {
  id: string;
  name: string;
  variables: Record<string, string>;
  expected: {
    minimumCitationCoverage?: number;
    schemaMustPass?: boolean;
    maximumLatencyMs?: number;
  };
}

export interface EvaluationSuite {
  id: string;
  automationId: string;
  name: string;
  version: number;
  fixtures: EvaluationFixture[];
  createdById: string;
  createdAt: string;
}

export interface EvaluationRun {
  id: string;
  suiteId: string;
  status: "running" | "completed" | "failed";
  evaluatorVersion: string;
  model: string;
  promptVersion: number;
  results: JsonValue;
  regressionCount: number;
  startedAt: string;
  completedAt?: string;
}

export interface DataLifecycleJob {
  id: string;
  automationId?: string;
  jobType: "automation_export" | "r2_delete";
  status: "pending" | "running" | "succeeded" | "failed";
  resultRef?: string;
  contentHash?: string;
  attempts: number;
  errorCode?: string;
  createdAt: string;
  completedAt?: string;
}

export interface SchedulerTickCounts {
  dispatched: number;
  reconciled: number;
  retriedDeliveries: number;
  consumed: number;
}

export type SchedulerTickRuntime = "cloudflare_scheduled" | "self_host_internal";
export type SchedulerTickOutcome = "success" | "failure";
export type SchedulerHeartbeatState = "missing" | "fresh" | "stale" | "failed";

export interface SchedulerTickObservation extends SchedulerTickCounts {
  id: string;
  scheduledAt: string;
  startedAt: string;
  completedAt: string;
  runtime: SchedulerTickRuntime;
  driverId: string;
  outcome: SchedulerTickOutcome;
  errorCode?: string;
}

export interface SchedulerHeartbeatObservation {
  state: SchedulerHeartbeatState;
  freshnessThresholdSeconds: number;
  latest?: SchedulerTickObservation;
}

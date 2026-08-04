import type {
  ScheduleTriggerInput,
  ScheduleTriggerPreview,
} from "./schedule";

export type { HolidayPolicy, ScheduleKind } from "./schedule";
import type { HolidayPolicy, ScheduleKind } from "./schedule";

export type AutomationStatus = "active" | "paused" | "archived";
export type OutputTemplateType = "briefing" | "report" | "checklist";

export type RunStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "review_required"
  | "canceled";

export type RunTrigger = "scheduled" | "manual" | "retry" | "event" | "webhook" | "replay" | "evaluation";
export type ErrorStage =
  | "input"
  | "prompt"
  | "evidence_quality"
  | "model"
  | "validation"
  | "storage"
  | "worker";
export type NormalizationStatus = "strict" | "repaired" | "review_required";

/** @deprecated Use MemoryManagementState for kernel records. */
export type MemoryStatus = MemoryManagementState;

export interface Automation {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  scheduleLabel: string;
  scheduleKind: ScheduleKind;
  weekdays: number[];
  time: string;
  timezone: string;
  holidayPolicy: HolidayPolicy;
  holidays: string[];
  owner: string;
  model: string;
  outputTemplate: OutputTemplateType;
  status: AutomationStatus;
  promptVersion: number;
  memoryVersion: number;
  domainPackId: string;
  domainDefinitionVersion: number;
  memorySchemaVersion: number;
  revision: number;
  nextRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PromptVersion {
  id: string;
  automationId: string;
  version: number;
  instruction: string;
  outputInstruction: string;
  changeReason?: string;
  previousVersionId?: string;
  createdBy: "user" | "system_proposal";
  createdById: string;
  createdAt: string;
}

export interface MemoryItem {
  id: string;
  automationId: string;
  subject: string;
  status: MemoryStatus;
  note?: string;
  priority: number;
  sourceRunId?: string;
  updatedBy: "user" | "system";
  updatedById: string;
  updatedAt: string;
}

/** Legacy item shape retained only for API and import compatibility. */
export interface LegacyMemoryEvent {
  id: string;
  automationId: string;
  memoryItemId?: string;
  eventType:
    | "create"
    | "status_change"
    | "note"
    | "priority"
    | "remove"
    | "restore";
  before?: Partial<MemoryItem>;
  after: Partial<MemoryItem>;
  source: "user" | "result_suggestion" | "system";
  actorId: string;
  createdAt: string;
}

/** Legacy snapshot shape retained for migration compatibility. */
export interface LegacyMemorySnapshot {
  id: string;
  automationId: string;
  version: number;
  items: MemoryItem[];
  createdById: string;
  createdAt: string;
}

export type MemoryEvent = KernelMemoryEvent;
export type MemorySnapshot = KernelMemorySnapshot;

export interface ResultItem {
  id: string;
  memoryRecordId: string;
  subject: string;
  title: string;
  summary: string;
  tone: "neutral" | "positive" | "warning";
  memoryStatus: MemoryStatus;
}

export interface ActionItem {
  id: string;
  title: string;
  description: string;
  priority: "high" | "medium" | "low";
}

/** Model-authored source selection. Provenance fields are attached by the server. */
export interface ModelSourceItem {
  id: string;
  evidenceId: string;
  title: string;
}

/** Current immutable artifact source projected from the pinned EvidenceSnapshot. */
export interface SourceItem extends ModelSourceItem {
  publisher: string | null;
  publishedAt: string | null;
  url: string | null;
  capturedAt: string;
  freshness: "fresh" | "stale" | "unknown";
  fetchStatus: "succeeded";
  trustTier: "primary" | "trusted" | "unverified";
  sourceType: string;
  sourceRef: string | null;
  requirementId: string | null;
  contentHash: string | null;
}

export interface LegacySourceItem {
  id: string;
  publisher: string;
  title: string;
  publishedAt: string;
  url: string;
}

export interface MemorySuggestion {
  id: string;
  memoryRecordId: string;
  subject: string;
  recommendedStatus: MemoryStatus;
  rationale: string;
}

export interface ResultClaim {
  id: string;
  statement: string;
  evidenceIds: string[];
  inference: boolean;
}

interface StructuredResultBase {
  headline: string;
  executiveSummary: string;
  changes: ResultItem[];
  findings: ResultItem[];
  actionItems: ActionItem[];
  nextRunSuggestions: MemorySuggestion[];
  claims: ResultClaim[];
  domainData: JsonValue;
  detail: string;
}

/** The strict current model-write contract. */
export interface ModelStructuredResult extends StructuredResultBase {
  envelopeVersion: "2.0";
  sources: ModelSourceItem[];
}

/** The strict current persisted contract after server source projection. */
export interface StructuredResult extends StructuredResultBase {
  envelopeVersion: "2.0";
  sources: SourceItem[];
}

export type ResultSourceView =
  | (SourceItem & { verification: "verified" | "legacy_unverified" })
  | (LegacySourceItem & { verification: "legacy_unverified" });

/** Read-only compatibility view; never accepted by the current write path. */
export interface StructuredResultView extends StructuredResultBase {
  envelopeVersion: "1.0" | "2.0";
  sources: ResultSourceView[];
}

export interface ArtifactCompatibility {
  mode: "current_verified" | "legacy_unverified";
  message: string;
}

export interface ArtifactEvidenceItem {
  evidenceId: string;
  sourceType: string;
  title: string;
  source: string | null;
  publisher: string | null;
  publishedAt: string | null;
  capturedAt: string | null;
  freshness: "fresh" | "stale" | "unknown";
  fetchStatus: "succeeded" | "failed" | "missing" | "unknown";
  trustTier: "primary" | "trusted" | "unverified";
  requirementId: string | null;
  errorCode: string | null;
}

export interface ResultArtifactProvenance {
  verification: "verified" | "legacy_unverified";
  unavailable: string[];
  dataCapturedAt: string | null;
  trigger: {
    label: string;
    definitionId: string | null;
    versionId: string | null;
    scheduledFor: string | null;
    contextVariables: Record<string, import("./domain").JsonValue>;
  };
  prompt: { version: number; id: string | null };
  memory: { version: number; snapshotId: string | null; schemaVersion: number };
  evidence: { snapshotId: string | null; capturedAt: string | null };
  domain: {
    definitionVersion: number;
    definitionVersionId: string | null;
    kind: import("./domain").DomainDefinitionKind | null;
    name: string | null;
    packRef: DomainPackRef | null;
  };
  reportSchema: {
    domainDefinitionVersionId: string | null;
    schema: JsonSchema | null;
  };
  publication: {
    pipelineIdentity: string | null;
    pipelineRef?: import("./domain").PublicationPipelineRef | null;
    policyRef: import("./domain").ExactPublicationPolicyRef | null;
    decision: import("./domain").PublicationDecision | null;
  };
  compiler: {
    version: string | null;
    triggerVersion: string | null;
    inputContractVersion: PromptCompilerInputContract["contractVersion"] | null;
    baseInputFingerprint: string | null;
    resolvedInputFingerprint: string | null;
    derivationFingerprint: string | null;
    derivation: PromptCompilerDerivationContract | null;
  };
  checkpointId: string | null;
}

export interface PromptCompilerInputContract {
  contractVersion: "schedio-prompt-input-v1";
  compilerVersion: string;
  automation: {
    name: string;
    description: string;
    model: string;
    outputTemplate: OutputTemplateType;
  };
  prompt: {
    state: "future" | "pinned";
    id: string | null;
    version: number;
    instruction: string;
    outputInstruction: string;
  };
  domain: {
    state: "future" | "pinned";
    definitionVersionId: string | null;
    definitionVersion: number;
    kind: import("./domain").DomainDefinitionKind;
    name: string;
    packRef: import("./domain").DomainPackRef | null;
    promptFragment: string | null;
    dataRequirements: string[];
    evidenceRequirements: import("./domain").EvidenceRequirement[];
    evidenceQualityPolicy: import("./domain").EvidenceQualityPolicy;
    validationRules: import("./domain").DeclarativeValidationRule[];
  };
  memory: {
    state: "future" | "pinned";
    snapshotId: string | null;
    version: number;
    schemaVersion: number;
    domainDefinitionVersion: number;
    projection: string;
  };
  evidence: {
    state: "unavailable_until_execution" | "pinned";
    snapshotId: string | null;
    items: import("./domain").EvidenceItem[];
  };
  trigger: {
    source: RunTrigger;
    label: string;
    scheduledFor: string | null;
    capturedAt: string;
    contextVariables: Record<string, import("./domain").JsonValue>;
  };
  previousRun: {
    state: "unavailable_until_execution" | "pinned";
    resultArtifactId: string | null;
    summary: string | null;
  };
  reportSchema: import("./domain").JsonSchema | null;
}

/**
 * Immutable link from a preview/base compiler input to the resolved runtime
 * input. The fingerprints are over the exact detached contracts, not an
 * assertion that preview placeholders equal runtime evidence or memory.
 */
export interface PromptCompilerDerivationContract {
  contractVersion: "schedio-prompt-derivation-v1";
  compilerVersion: string;
  baseCompilerInputFingerprint: string;
  resolvedCompilerInputFingerprint: string;
  triggerDefinitionId: string | null;
  triggerVersionId: string | null;
  scheduledFor: string | null;
  promptVersionId: string;
  memorySnapshotId: string;
  evidenceSnapshotId: string;
  previousResultArtifactId: string | null;
}

export interface ExecutionInput {
  capturedAt: string;
  source: "manual" | "scheduled" | "retry" | "event" | "webhook" | "replay" | "evaluation";
  variables: Record<string, string>;
  /** Exact provider implementations selected by the pinned Pack for this input. */
  evidenceProviderRefs?: import("./domain").TrustedEvidenceProviderRef[];
  previousRunSummary?: string;
  /** Exact prior artifact domain data used by trusted Pack comparison evaluators. */
  previousRunDomainData?: import("./domain").JsonValue;
  /** Present for compiler-v3+ runs; historical inputs remain readable without it. */
  compilerInputContract?: PromptCompilerInputContract;
  compilerInputFingerprint?: string;
  compilerBaseContract?: PromptCompilerInputContract;
  compilerBaseFingerprint?: string;
  compilerDerivation?: PromptCompilerDerivationContract;
  compilerDerivationFingerprint?: string;
}

export interface ModelCostEstimatorRef {
  id: string;
  version: string;
  implementationDigest: string;
}

export interface ModelCostPolicyRef {
  id: string;
  version: string;
  implementationDigest: string;
  maxCostMicros: number;
  maxInputTokens: number;
  maxOutputTokens: number;
  inputTokenAccounting: "utf8_bytes_upper_bound";
}

export interface ModelCostEnvelope {
  inputTokenLimit: number;
  outputTokenLimit: number;
}

export interface ModelPricingRates {
  unit: "usd_per_million_tokens";
  input: number;
  cachedInput: number;
  output: number;
}

export type ModelPricingStatus = "known" | "unknown" | "not_applicable";
export type ModelPricingUnknownReason =
  | "unsupported_model"
  | "historical_unpinned"
  | "pricing_ref_mismatch";

export interface ModelPricingRef {
  status: ModelPricingStatus;
  provider: "openai" | "codex_cli" | "simulator";
  model: string;
  serviceTier: "default" | null;
  catalogVersion: string;
  catalogDigest: string;
  pricingDigest: string;
  sourceUrl: string | null;
  effectiveDate: string | null;
  retrievedDate: string;
  rates: ModelPricingRates | null;
  reason?: ModelPricingUnknownReason | "external_subscription" | "simulator";
}

export type ModelCostUnknownReason =
  | ModelPricingUnknownReason
  | "response_model_missing"
  | "response_model_mismatch"
  | "service_tier_missing"
  | "service_tier_mismatch"
  | "usage_missing"
  | "token_details_missing"
  | "token_values_invalid";

export interface ModelUsage {
  inputTokens: number | null;
  cachedInputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  costStatus: "known" | "unknown" | "not_applicable";
  estimatedCostMicros: number | null;
  costUnknownReason?: ModelCostUnknownReason;
  actualServiceTier: string | null;
  estimatorRef: ModelCostEstimatorRef;
  pricingRef: ModelPricingRef;
}

export interface ResultArtifact {
  id: string;
  runId: string;
  rawOutput?: string;
  rawOutputRef?: string;
  rawOutputBytes: number;
  structuredResult: StructuredResultView;
  normalizationStatus: NormalizationStatus;
  rendererVersion: string;
  validationSummary?: ReportValidationSummary;
  compatibility: ArtifactCompatibility;
  createdAt: string;
}

export interface ExecutionRun {
  id: string;
  automationId: string;
  trigger: RunTrigger;
  status: RunStatus;
  promptVersion: number;
  promptVersionId: string;
  memoryVersion: number;
  memorySnapshotId: string;
  memorySchemaVersion: number;
  domainDefinitionVersion: number;
  evidenceSnapshotId?: string;
  checkpointId?: string;
  runIntentId?: string;
  triggerDefinitionId?: string;
  triggerVersionId?: string;
  contextVariables?: Record<string, import("./domain").JsonValue>;
  packRef?: DomainPackRef;
  parentRunId?: string;
  idempotencyKey: string;
  input: ExecutionInput;
  inputHash: string;
  compiledPrompt?: string;
  scheduledFor?: string;
  availableAt?: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  provider?: "openai" | "codex_cli" | "simulator";
  model?: string;
  usage?: ModelUsage;
  attempt: number;
  maxAttempts: number;
  leaseUntil?: string;
  heartbeatAt?: string;
  cancelRequestedAt?: string;
  /** Stable marker used to fetch the exact immutable artifact without embedding it. */
  artifactId?: string;
  artifact?: ResultArtifact;
  qualityPolicyRef?: import("./domain").QualityPolicyRef;
  publicationPolicyRef?: import("./domain").ExactPublicationPolicyRef;
  publicationPipelineRef?: import("./domain").PublicationPipelineRef;
  publicationVerification?: "verified" | "legacy_unverified";
  evidenceQualityDecision?: import("./domain").EvidenceQualityDecision;
  errorStage?: ErrorStage;
  errorCode?: string;
  errorMessage?: string;
  retryable?: boolean;
  recoveryAction?: string;
  createdAt: string;
}

export interface RunPagePayload {
  runs: ExecutionRun[];
  nextCursor?: string;
}

export interface PendingMemoryUpdate {
  resultItemId: string;
  memoryRecordId: string;
  subject: string;
  previousStatus: MemoryStatus;
  nextStatus: MemoryStatus;
  previousNote?: string;
  nextNote?: string;
  promptImpact: string;
  expectedMemoryVersion: number;
}

export interface UserUpdate {
  id: string;
  automationId: string;
  runId?: string;
  resultItemId?: string;
  action:
    | "track"
    | "prioritize"
    | "progress"
    | "resolve"
    | "block"
    | "ignore"
    | "note"
    | "prompt_change"
    | "feedback"
    | "create"
    | "patch"
    | "remove"
    | "approve_proposal";
  value?: unknown;
  memoryEventId?: string;
  memoryRecordEventIds: string[];
  actorId: string;
  createdAt: string;
}

export type AttentionType =
  | "execution_failed"
  | "connection_expired"
  | "review_required"
  | "worker_orphaned";
export type AttentionStatus = "open" | "processing" | "resolved" | "ignored";

export interface AttentionItem {
  id: string;
  automationId?: string;
  runId?: string;
  type: AttentionType;
  title: string;
  description: string;
  status: AttentionStatus;
  errorStage?: ErrorStage;
  errorCode?: string;
  retryable: boolean;
  recoveryAction: "retry" | "reconnect" | "review" | "ignore";
  dedupeKey: string;
  lastSuccessAt?: string;
  createdAt: string;
  resolvedAt?: string;
}

export interface AutomationWorkspacePayload {
  automation: Automation;
  promptVersion: PromptVersion;
  promptVersions: PromptVersion[];
  domainDefinition: DomainDefinitionVersion;
  domainDefinitions: DomainDefinitionVersion[];
  memorySchema: MemorySchemaVersion;
  memorySchemas: MemorySchemaVersion[];
  memoryRecords: MemoryRecord[];
  memoryMutationProposals: MemoryMutationProposal[];
  domainPacks: DomainPackDescriptor[];
  memorySnapshots: MemorySnapshot[];
  runs: ExecutionRun[];
  runsNextCursor?: string;
  memoryEvents: MemoryEvent[];
  userUpdates: UserUpdate[];
  attentionItems: AttentionItem[];
  compiledPrompt: string;
}

export interface DashboardPayload {
  viewer: {
    displayName: string;
    ownerId: string;
  };
  automations: Automation[];
  triggerDefinitions: import("./platform").TriggerDefinition[];
  occurrences: DashboardOccurrence[];
  pendingApprovals: DashboardPendingApproval[];
  pendingApprovalCount: number;
  range: DashboardDateRange;
  selected?: AutomationWorkspacePayload;
  attentionItems: AttentionItem[];
  /** True when the owned open-attention query found at least one row beyond the response cap. */
  attentionItemsHasMore: boolean;
  generatedAt: string;
}

export interface DashboardDateRange {
  from: string;
  to: string;
}

export type DashboardOccurrenceStatus =
  | "scheduled"
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "data_insufficient"
  | "canceled";

export type DashboardEvidenceState = "missing" | "failed" | "stale" | "unknown";

export interface DashboardPendingApproval {
  id: string;
  proposalId: string;
  automationId: string;
  automationName: string;
  proposalType: MemoryMutationProposal["proposalType"];
  source: MemoryMutationProposal["source"];
  summary: string;
  runId?: string;
  resultItemId?: string;
  runIntentId?: string;
  occurrenceId?: string;
  occurrenceIdentity?: string;
  createdAt: string;
  expiresAt: string;
}

/**
 * Domain-neutral Today projection. Current occurrences are keyed by RunIntent;
 * the next expected occurrence is keyed by the scheduler idempotency identity.
 * `legacy_run` is read-only compatibility for historical runs without an intent.
 */
export interface DashboardOccurrence {
  id: string;
  identity: string;
  kind: "intent" | "expected" | "legacy_run";
  automationId: string;
  automationName: string;
  triggerType: "schedule" | "event" | "webhook" | "manual" | "replay" | "evaluation";
  triggerDefinitionId?: string;
  triggerVersionId?: string;
  triggerLabel: string;
  scheduledFor?: string;
  status: DashboardOccurrenceStatus;
  resultState: "available" | "missing" | "pending" | "not_applicable";
  rangeRelation: "in_range" | "next_boundary" | "active_boundary";
  evidenceStates: DashboardEvidenceState[];
  runIntentId?: string;
  runId?: string;
  artifactId?: string;
  headline?: string;
  startedAt?: string;
  completedAt?: string;
  createdAt: string;
}

/** Shared normalized draft used by preview and the explicit internal adapter. */
export interface CreateAutomationDraftInput {
  name: string;
  description: string;
  scheduleKind: ScheduleKind;
  weekdays?: number[];
  time: string;
  timezone: string;
  holidayPolicy: HolidayPolicy;
  holidays?: string[];
  /**
   * Canonical multi-schedule input. Legacy callers may omit this and the
   * top-level schedule fields are promoted to one schedule trigger.
   */
  scheduleTriggers?: ScheduleTriggerInput[];
  model: string;
  outputTemplate: OutputTemplateType;
  initialPromptInstruction: string;
  initialOutputInstruction: string;
  domain?: {
    kind: "generic" | "user_defined" | "predefined";
    packId: string;
    name: string;
    description?: string;
    memorySchemaMode: MemorySchemaMode;
    memorySchema?: JsonSchema;
    reportSchema?: JsonSchema;
    promptFragment?: string;
    dataRequirements?: string[];
    evidenceRequirements?: EvidenceRequirement[];
    evidenceQualityPolicy?: import("./domain").EvidenceQualityPolicy;
    declarativePublicationPolicy?: import("./domain").DeclarativePublicationPolicy;
    validationRules?: DeclarativeValidationRule[];
    feedbackMappings?: DeclarativeFeedbackMapping[];
    memoryUiSchema?: import("./domain").MemoryUiSchema;
  };
  initialMemoryRecords: Array<{
    namespace: string;
    recordType: string;
    key?: string;
    label: string;
    value: JsonValue;
    managementState: MemoryManagementState;
    priority: number;
    tags?: string[];
  }>;
  activate: boolean;
}

/** Public create contract: a fresh final compiler preview must be echoed. */
export interface CreateAutomationInput extends CreateAutomationDraftInput {
  compilerPreview: AutomationCreateCompilerPreview;
}

export interface PreviewMemoryMutationInput {
  expectedRevision: number;
  expectedMemoryVersion: number;
  expectedSchemaVersion: number;
  operations: MemoryMutationOperation[];
  source?: "user" | "result_suggestion";
  runId?: string;
  resultItemId?: string;
  feedback?: JsonValue;
  evidenceIds?: string[];
}

export type FeedbackSubmission =
  | {
      mode: "free_text";
      text: string;
      resultItemId?: string;
    }
  | {
      mode: "status_note";
      targetRecordId: string;
      managementState?: MemoryManagementState;
      managementNote?: string;
      resultItemId?: string;
    }
  | {
      mode: "patch_record";
      targetRecordId: string;
      patch: MemoryMutationOperation["patch"];
      resultItemId?: string;
    }
  | {
      mode: "create_record";
      record: Omit<MemoryMutationOperation, "operation" | "recordId" | "patch">;
      resultItemId?: string;
    }
  | {
      mode: "structured";
      mappingId?: string;
      input: JsonValue;
      resultItemId?: string;
    };

export interface PreviewDomainChangeInput {
  expectedRevision: number;
  expectedMemoryVersion: number;
  expectedSchemaVersion: number;
  kind: "generic" | "user_defined" | "predefined";
  packId: string;
  name: string;
  description?: string;
  memorySchemaMode: MemorySchemaMode;
  memorySchema?: JsonSchema;
  reportSchema?: JsonSchema;
  promptFragment?: string;
  dataRequirements?: string[];
  evidenceRequirements?: EvidenceRequirement[];
  evidenceQualityPolicy?: import("./domain").EvidenceQualityPolicy;
  declarativePublicationPolicy?: import("./domain").DeclarativePublicationPolicy;
  validationRules?: DeclarativeValidationRule[];
  feedbackMappings?: DeclarativeFeedbackMapping[];
  memoryUiSchema?: import("./domain").MemoryUiSchema;
  migrationOperations?: MemoryMutationOperation[];
  changeReason: string;
}

export interface AutomationPreviewInput extends CreateAutomationDraftInput {
  now?: string;
}

export interface AutomationScheduleFinalPreview extends ScheduleTriggerPreview {
  /** Deterministic identity for this not-yet-persisted trigger in one preview payload. */
  triggerPreviewId: string;
  promptCompilerVersion: string;
  compiledPrompt: string;
  compilerInput: PromptCompilerInputContract;
  compilerInputFingerprint: string;
}

export interface AutomationCreateCompilerPreview {
  contractVersion: "schedio-create-compiler-preview-v1";
  capturedAt: string;
  normalizedCreateInputFingerprint: string;
  scheduleTriggers: AutomationScheduleFinalPreview[];
}

export interface AutomationPreviewPayload {
  nextRunAt: string;
  scheduleTriggers: AutomationScheduleFinalPreview[];
  /** Compatibility projection of the first schedule trigger's compiled prompt. */
  compiledPrompt: string;
  compilerPreview: AutomationCreateCompilerPreview;
  scheduleLabel: string;
  domainDefinition: DomainDefinitionVersion;
  memorySchema: MemorySchemaVersion;
  initialMemorySnapshot: MemorySnapshot;
  validation: {
    valid: boolean;
    recordCount: number;
    schemaMode: "schemaless" | "json_schema";
  };
}

export interface UpdateAutomationInput {
  expectedRevision: number;
  name?: string;
  description?: string;
  scheduleKind?: ScheduleKind;
  weekdays?: number[];
  time?: string;
  timezone?: string;
  holidayPolicy?: HolidayPolicy;
  holidays?: string[];
  model?: string;
  outputTemplate?: OutputTemplateType;
  status?: Exclude<AutomationStatus, "archived">;
}

export interface AutomationErasurePreviewInput {
  expectedRevision: number;
  confirmationName: string;
}

export interface AutomationErasurePreviewGuard {
  contract: "automation-erasure-preview/v1";
  automationId: string;
  expectedRevision: number;
  confirmationNameDigest: string;
  previewedAt: string;
  expiresAt: string;
  guardDigest: string;
}

export interface AutomationErasurePreviewPayload {
  automationId: string;
  automationName: string;
  revision: number;
  dataRemoval: "all_automation_data";
  previewGuard: AutomationErasurePreviewGuard;
}

export interface AutomationErasureConfirmationInput extends AutomationErasurePreviewInput {
  previewGuard: AutomationErasurePreviewGuard;
}

export interface RunArtifactPayload {
  artifactId: string;
  runId: string;
  automationId: string;
  structuredResult: StructuredResultView;
  normalizationStatus: NormalizationStatus;
  rawOutput?: string;
  rawOutputBytes: number;
  rendererVersion: string;
  validationSummary?: ReportValidationSummary;
  compatibility: ArtifactCompatibility;
  provenance: ResultArtifactProvenance;
  evidenceItems: ArtifactEvidenceItem[];
  reportSchema: JsonSchema | null;
  createdAt: string;
}

export type RunEvidenceRequirementState =
  | "missing"
  | "failed"
  | "stale"
  | "unknown"
  | "adapter_mismatch";

export interface RunEvidenceRequirementView {
  id: string;
  title: string;
  required: boolean;
  expectedTrustTier: "primary" | "trusted" | "unverified";
  maxAgeMinutes: number | null;
  expectedAdapterRef: import("./domain").EvidenceAdapterRef;
  states: RunEvidenceRequirementState[];
  outcome: "satisfied" | "allowed" | "data_insufficient" | "failed";
  evidenceItemIds: string[];
  violations: import("./domain").EvidenceQualityViolation[];
}

export interface RunEvidencePayload {
  contractVersion: "schedio-run-evidence-v1";
  runId: string;
  automationId: string;
  runStatus: RunStatus;
  verification: "verified" | "legacy_unverified";
  lineage: {
    evidenceSnapshot: {
      id: string;
      capturedAt: string;
      createdAt: string;
    };
    checkpointId: string;
    runIntentId: string | null;
    domainDefinition: {
      id: string;
      version: number;
    };
    packRef: DomainPackRef;
    qualityPolicyRef: import("./domain").ExactQualityPolicyRef;
  };
  qualityDecision: import("./domain").EvidenceQualityDecision;
  coverage: import("./domain").EvidenceCollectionCoverage;
  requirements: RunEvidenceRequirementView[];
  evidenceItems: ArtifactEvidenceItem[];
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    retryable: boolean;
    requestId: string;
    details?: unknown;
  };
}
import type {
  DeclarativeFeedbackMapping,
  DeclarativeValidationRule,
  DomainDefinitionVersion,
  DomainPackDescriptor,
  DomainPackRef,
  EvidenceRequirement,
  JsonSchema,
  JsonValue,
  MemoryEvent as KernelMemoryEvent,
  MemoryManagementState,
  MemoryMutationOperation,
  MemoryMutationProposal,
  MemoryRecord,
  MemorySchemaMode,
  MemorySchemaVersion,
  MemorySnapshot as KernelMemorySnapshot,
} from "./domain";
import type { ReportValidationSummary } from "./platform";

export type {
  DeclarativeFeedbackMapping,
  DeclarativeValidationRule,
  DomainDefinitionVersion,
  DomainPackDescriptor,
  JsonSchema,
  JsonValue,
  MemoryManagementState,
  MemoryMutationOperation,
  MemoryMutationProposal,
  MemoryRecord,
  MemorySchemaMode,
  MemorySchemaVersion,
} from "./domain";

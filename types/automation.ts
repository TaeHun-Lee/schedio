export type AutomationStatus = "active" | "paused" | "archived";
export type OutputTemplateType = "briefing" | "report" | "checklist";
export type ScheduleKind =
  | "daily"
  | "weekdays"
  | "weekly"
  | "monthly_last_day";
export type HolidayPolicy = "run" | "skip";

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
  nextRunAt: string;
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

export interface SourceItem {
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

export interface StructuredResult {
  envelopeVersion: "1.0";
  headline: string;
  executiveSummary: string;
  changes: ResultItem[];
  findings: ResultItem[];
  actionItems: ActionItem[];
  sources: SourceItem[];
  nextRunSuggestions: MemorySuggestion[];
  claims: ResultClaim[];
  domainData: JsonValue;
  detail: string;
}

export interface ExecutionInput {
  capturedAt: string;
  source: "manual" | "scheduled" | "retry" | "event" | "webhook" | "replay" | "evaluation";
  variables: Record<string, string>;
  previousRunSummary?: string;
}

export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostMicros: number;
}

export interface ResultArtifact {
  id: string;
  runId: string;
  rawOutput?: string;
  rawOutputRef?: string;
  rawOutputBytes: number;
  structuredResult: StructuredResult;
  normalizationStatus: NormalizationStatus;
  rendererVersion: string;
  validationSummary?: ReportValidationSummary;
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
  provider?: "openai" | "simulator";
  model?: string;
  usage?: ModelUsage;
  attempt: number;
  maxAttempts: number;
  leaseUntil?: string;
  heartbeatAt?: string;
  cancelRequestedAt?: string;
  artifact?: ResultArtifact;
  errorStage?: ErrorStage;
  errorCode?: string;
  errorMessage?: string;
  retryable?: boolean;
  recoveryAction?: string;
  createdAt: string;
}

export interface PendingMemoryUpdate {
  resultItemId: string;
  memoryItemId: string;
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
  /** @deprecated Compatibility projection of memoryRecords. */
  memoryItems: MemoryItem[];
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
  selected?: AutomationWorkspacePayload;
  attentionItems: AttentionItem[];
  generatedAt: string;
}

export interface CreateAutomationInput {
  name: string;
  description: string;
  scheduleKind: ScheduleKind;
  weekdays?: number[];
  time: string;
  timezone: string;
  holidayPolicy: HolidayPolicy;
  holidays?: string[];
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
    validationRules?: DeclarativeValidationRule[];
    feedbackMappings?: DeclarativeFeedbackMapping[];
  };
  initialMemoryRecords?: Array<{
    namespace: string;
    recordType: string;
    key?: string;
    label: string;
    value: JsonValue;
    managementState: MemoryManagementState;
    priority: number;
    tags?: string[];
  }>;
  /** @deprecated Compatibility input converted to generic note records. */
  initialMemoryItems: Array<{
    subject: string;
    status: MemoryStatus;
    priority: number;
    note?: string;
  }>;
  activate: boolean;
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
  validationRules?: DeclarativeValidationRule[];
  feedbackMappings?: DeclarativeFeedbackMapping[];
  migrationOperations?: MemoryMutationOperation[];
  changeReason: string;
}

export interface AutomationPreviewInput extends CreateAutomationInput {
  now?: string;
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

export interface RunArtifactPayload {
  runId: string;
  automationId: string;
  structuredResult: StructuredResult;
  normalizationStatus: NormalizationStatus;
  rawOutput?: string;
  rawOutputBytes: number;
  rendererVersion: string;
  validationSummary?: ReportValidationSummary;
  createdAt: string;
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

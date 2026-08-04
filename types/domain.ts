import type { ScheduleTriggerInput } from "./schedule";

export type JsonPrimitive = string | number | boolean | null;

export type JsonValue =
  | JsonPrimitive
  | JsonValue[]
  | { [key: string]: JsonValue };

export interface JsonSchema {
  $id?: string;
  $schema?: string;
  title?: string;
  description?: string;
  type?: "null" | "boolean" | "object" | "array" | "number" | "integer" | "string"
    | Array<"null" | "boolean" | "object" | "array" | "number" | "integer" | "string">;
  enum?: JsonValue[];
  const?: JsonValue;
  properties?: Record<string, JsonSchema>;
  patternProperties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean | JsonSchema;
  items?: JsonSchema;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  multipleOf?: number;
  allOf?: JsonSchema[];
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  not?: JsonSchema;
  if?: JsonSchema;
  then?: JsonSchema;
  else?: JsonSchema;
  $defs?: Record<string, JsonSchema>;
  definitions?: Record<string, JsonSchema>;
  $ref?: string;
}

export type DomainDefinitionKind = "generic" | "user_defined" | "predefined";
export type MemorySchemaMode = "schemaless" | "json_schema";

export interface DomainPackManifest {
  id: string;
  version: string;
  contractVersion: "1.0";
  implementationDigest: string;
  capabilities: Array<
    | "validator"
    | "reducer"
    | "projector"
    | "input_adapter"
    | "report_schema"
    | "feedback_adapter"
    | "evaluator"
  >;
}

export interface DomainPackRef {
  id: string;
  version: string;
  contractVersion: "1.0";
  implementationDigest: string;
}

/** Exact immutable schedule-calendar implementation identity. */
export interface CalendarProviderRef {
  id: string;
  version: string;
  implementationDigest: string;
}

/** Declarative, human-readable coverage; executable rules remain trusted Pack code. */
export interface CalendarProviderDescriptor extends CalendarProviderRef {
  sourcePackRef: DomainPackRef;
  label: string;
  description: string;
  aliases: string[];
  supportedTimezones: string[];
  coverage: {
    startDate: string;
    endDate: string;
    reviewedAt: string;
    sourceUrls: string[];
  };
}

export interface PublicationEvaluatorImplementationRef {
  id: string;
  version: string;
  implementationDigest: string;
}

/** Exact trusted evaluator identity, bound to one immutable Domain Pack. */
export interface PackPublicationEvaluatorRef extends PublicationEvaluatorImplementationRef {
  packRef: DomainPackRef;
}

/**
 * Server-owned evaluator authority pinned when an immutable DomainDefinitionVersion is written.
 * An absent authority marks a historical row as legacy_unverified; a present authority may
 * intentionally pin a null evaluator for a Pack that has no trusted evaluator.
 */
export interface DomainPublicationEvaluatorAuthority {
  contractVersion: "schedio-domain-publication-evaluator-authority-v1";
  packRef: DomainPackRef;
  packEvaluatorRef: PackPublicationEvaluatorRef | null;
}

/**
 * Exact, immutable identity of the complete current publication pipeline.
 * Historical rows that predate this contract remain readable with a null ref;
 * current writes must never synthesize one from newer registry state.
 */
export interface PublicationPipelineRef {
  contractVersion: "schedio-publication-pipeline-ref-v1";
  identity: string;
  genericEvaluatorRef: PublicationEvaluatorImplementationRef;
  declarativePolicyRef: ExactPublicationPolicyRef;
  packRef: DomainPackRef;
  packEvaluatorRef: PackPublicationEvaluatorRef | null;
}

export type PublicationOutcome = "pass" | "blocked" | "data_insufficient";

export interface PublicationViolation {
  code: string;
  message: string;
  resultPaths: string[];
  requirementIds: string[];
  evidenceItemIds: string[];
  details?: Record<string, JsonValue>;
}

export interface PublicationDecision {
  outcome: PublicationOutcome;
  pipelineIdentity: string;
  genericEvaluatorRef: PublicationEvaluatorImplementationRef;
  declarativePolicyRef?: ExactPublicationPolicyRef;
  packEvaluatorRef?: PackPublicationEvaluatorRef;
  violations: PublicationViolation[];
}

export interface EvidenceRequirement {
  id: string;
  /** Trusted registry identifier. User-defined domains can only select installed IDs. */
  adapterId: string;
  /** Omitted only for legacy rows; the registry resolves a deterministic default version. */
  adapterVersion?: string;
  title: string;
  required: boolean;
  trustTier: "primary" | "trusted" | "unverified";
  maxAgeMinutes?: number;
  query?: string;
  config?: Record<string, JsonValue>;
}

export interface EvidenceAdapterTrustPolicy {
  description: string;
  allowedTrustTiers: Array<"primary" | "trusted" | "unverified">;
  networkAccess: "none" | "public_http";
  codePolicy: "trusted_server_only";
}

export type EvidenceAdapterInputAuthority =
  | { kind: "caller_controlled" }
  | { kind: "public_resource" }
  | {
      kind: "server_owned";
      namespace: string;
      publisher: string;
    };

export interface EvidenceAdapterDescriptor {
  id: string;
  version: string;
  defaultVersion: string;
  implementationDigest: string;
  configSchema: JsonSchema;
  outputSchema: JsonSchema;
  trustPolicy: EvidenceAdapterTrustPolicy;
  /** Origin of values made visible to the trusted adapter implementation. */
  inputAuthority: EvidenceAdapterInputAuthority;
}

export interface EvidenceAdapterRef {
  adapterId: string;
  version: string;
  implementationDigest: string;
}

/**
 * Server-owned operational measurement for one exact adapter invocation.
 * It is stored beside evidence coverage and is never part of EvidenceItem,
 * prompt compilation, content hashing, or evidence-quality decisions.
 */
export interface EvidenceAdapterObservation {
  adapterRef: EvidenceAdapterRef;
  requirementId: string;
  inputAuthority: EvidenceAdapterInputAuthority;
  mode: "collected" | "reused";
  sourceEvidenceSnapshotId?: string;
  attemptCount: number;
  outcome: "succeeded" | "failed" | "partial";
  durationMs: number | null;
  itemCount: number;
  succeededItemCount: number;
  failedItemCount: number;
  missingItemCount: number;
  freshnessCounts: {
    fresh: number;
    stale: number;
    unknown: number;
  };
  errorCodeCounts: Array<{
    code: string;
    count: number;
  }>;
}

export interface EvidenceCollectionCoverage {
  required: number;
  satisfied: number;
  missingRequirementIds: string[];
  /** Absent only after adapting a historical snapshot that predates observation v1. */
  adapterObservationVersion?: "schedio-adapter-observation-v1";
  adapterObservations: EvidenceAdapterObservation[];
}

export interface TrustedEvidenceProviderRef {
  providerId: string;
  version: string;
  implementationDigest: string;
  configDigest: string;
  packRef: DomainPackRef;
}

export type EvidenceQualityAction = "allow" | "fail" | "data_insufficient";

export interface EvidenceQualityPolicy {
  contractVersion: "1.0";
  policyVersion: string;
  /** Optional default; a requirement-level maxAgeMinutes takes precedence. */
  defaultMaxAgeMinutes?: number;
  actions: {
    missingRequired: EvidenceQualityAction;
    failedRequired: EvidenceQualityAction;
    staleRequired: EvidenceQualityAction;
    unknownFreshness: EvidenceQualityAction;
    /** Exact pinned adapter provenance is never safe to downgrade. */
    adapterRefMismatch: "fail";
  };
}

export type DeclarativePublicationOverflowOutcome = "data_insufficient" | "blocked";

export interface DeclarativePublicationSectionRequirement {
  /** RFC 6901 pointer into the complete ResultEnvelope. */
  pointer: string;
  operator: "exists" | "non_empty" | "min_items";
  /** Required only for min_items. */
  minItems?: number;
}

/** Strict JSON-only publication constraints owned by one DomainDefinitionVersion. */
export interface DeclarativePublicationPolicy {
  contractVersion: "1.0";
  policyVersion: string;
  minimumCitationCoverage: number;
  maximumStaleEvidenceCount: number;
  staleEvidenceOverflowOutcome: DeclarativePublicationOverflowOutcome;
  maximumUnknownEvidenceCount: number;
  unknownEvidenceOverflowOutcome: DeclarativePublicationOverflowOutcome;
  minimumClaimCount: number;
  maximumClaimCount: number;
  requiredSections: DeclarativePublicationSectionRequirement[];
}

export interface ExactPublicationPolicyRef {
  domainDefinitionVersionId: string;
  domainDefinitionVersion: number;
  contractVersion: "1.0";
  policyVersion: string;
  policyDigest: string;
  evaluatorVersion: string;
}

export interface ExactQualityPolicyRef {
  domainDefinitionVersionId: string;
  domainDefinitionVersion: number;
  contractVersion: "1.0";
  policyVersion: string;
  policyDigest: string;
  evaluatorVersion: string;
}

export interface LegacyQualityPolicyRef {
  evaluatorVersion: string;
}

export type QualityPolicyRef = ExactQualityPolicyRef | LegacyQualityPolicyRef;

export type EvidenceQualityViolationCode =
  | "REQUIRED_EVIDENCE_MISSING"
  | "REQUIRED_EVIDENCE_FAILED"
  | "REQUIRED_EVIDENCE_STALE"
  | "REQUIRED_EVIDENCE_FRESHNESS_UNKNOWN"
  | "EVIDENCE_ADAPTER_REF_MISMATCH";

export interface EvidenceQualityViolation {
  code: EvidenceQualityViolationCode;
  action: EvidenceQualityAction;
  requirementId: string;
  evidenceItemIds: string[];
  expectedAdapterRef?: EvidenceAdapterRef;
  actualAdapterRef?: EvidenceAdapterRef;
}

export interface EvidenceQualityDecision {
  outcome: "pass" | "fail" | "data_insufficient";
  policyRef: ExactQualityPolicyRef;
  violations: EvidenceQualityViolation[];
  requirementIds: string[];
  evidenceItemIds: string[];
}

export type MemoryManagementState =
  | "tracking"
  | "important"
  | "in_progress"
  | "blocked"
  | "resolved"
  | "ignored";

export interface MemoryProvenance {
  source: "user" | "result_suggestion" | "external_input" | "system";
  actorId: string;
  sourceRunId?: string;
  sourceRef?: string;
}

/**
 * The memory kernel intentionally does not interpret namespace, recordType, key,
 * or value. Domain packs and per-automation schemas own their semantics.
 */
export interface MemoryRecord {
  id: string;
  automationId: string;
  namespace: string;
  recordType: string;
  key?: string;
  label: string;
  value: JsonValue;
  managementState: MemoryManagementState;
  managementNote?: string;
  priority: number;
  tags: string[];
  schemaVersion: number;
  provenance: MemoryProvenance;
  effectiveAt?: string;
  updatedBy: "user" | "system";
  updatedById: string;
  updatedAt: string;
}

export interface MemorySchemaVersion {
  id: string;
  automationId: string;
  version: number;
  mode: MemorySchemaMode;
  schema?: JsonSchema;
  changeReason?: string;
  previousVersionId?: string;
  createdById: string;
  createdAt: string;
}

export interface DeclarativeValidationRule {
  id: string;
  description: string;
  severity: "error" | "warning";
  jsonPointer: string;
  operator: "required" | "equals" | "not_equals" | "contains";
  value?: JsonValue;
}

export interface DeclarativeFeedbackMapping {
  id: string;
  label: string;
  description?: string;
  inputSchema?: JsonSchema;
  operation: "create";
  namespace: string;
  recordType: string;
  keyTemplate?: string;
  labelTemplate: string;
  valueTemplate: JsonValue;
  managementState?: MemoryManagementState;
  managementNoteTemplate?: string;
  priority?: number;
  tags?: string[];
}

export type MemoryUiFieldFormat = "text" | "number" | "date" | "datetime" | "json";
export type MemoryUiFieldControl = "text" | "number" | "date" | "datetime-local" | "select" | "textarea";

export interface MemoryUiOption {
  label: string;
  value: JsonPrimitive;
}

export interface MemoryUiColumn {
  id: string;
  label: string;
  /** JSON Pointer into the canonical MemoryRecord envelope. */
  path: string;
  format?: MemoryUiFieldFormat;
}

export interface MemoryUiField {
  id: string;
  label: string;
  /** JSON Pointer into a MemoryRecord for edits, or into action input for actions. */
  path: string;
  control: MemoryUiFieldControl;
  required?: boolean;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: MemoryUiOption[];
}

export interface MemoryUiRecordView {
  id: string;
  title: string;
  description?: string;
  selector?: {
    namespace?: string;
    recordType?: string;
  };
  columns: MemoryUiColumn[];
  editLabel?: string;
  editFields?: MemoryUiField[];
}

export interface MemoryUiAction {
  id: string;
  title: string;
  description?: string;
  submitLabel: string;
  /** Optional declarative mapping for User-defined domains; absent for trusted Pack adapters. */
  mappingId?: string;
  inputSchema: JsonSchema;
  fields: MemoryUiField[];
}

export interface MemoryUiSchema {
  contractVersion: "1.0";
  title: string;
  description?: string;
  recordViews: MemoryUiRecordView[];
  actions: MemoryUiAction[];
}

export interface DomainDefinitionVersion {
  id: string;
  automationId: string;
  version: number;
  kind: DomainDefinitionKind;
  packId: string;
  packRef: DomainPackRef;
  name: string;
  description: string;
  memorySchemaVersion: number;
  reportSchema?: JsonSchema;
  promptFragment?: string;
  dataRequirements: string[];
  evidenceRequirements: EvidenceRequirement[];
  evidenceQualityPolicy: EvidenceQualityPolicy;
  /** Absent only on historical rows whose policy identity was not trusted at migration time. */
  evidenceQualityPolicyDigest?: string;
  /** Absent only on historical rows whose evaluator identity was not trusted at migration time. */
  evidenceQualityEvaluatorVersion?: string;
  declarativePublicationPolicy: DeclarativePublicationPolicy;
  /** Absent only on historical rows that predate this contract. */
  declarativePublicationPolicyDigest?: string;
  /** Absent only on historical rows that predate this contract. */
  declarativePublicationEvaluatorVersion?: string;
  /** Absent only on historical rows that predate trusted evaluator authority. */
  publicationEvaluatorAuthority?: DomainPublicationEvaluatorAuthority;
  /** Server projection; absent only on in-memory compatibility fixtures. */
  publicationEvaluatorAuthorityVerification?: "current_verified" | "legacy_unverified";
  validationRules: DeclarativeValidationRule[];
  feedbackMappings: DeclarativeFeedbackMapping[];
  memoryUiSchema?: MemoryUiSchema;
  previousVersionId?: string;
  createdById: string;
  createdAt: string;
}

export interface JsonPatchOperation {
  op: "add" | "replace" | "remove";
  path: string;
  value?: JsonValue;
}

export type MemoryMutationOperationType =
  | "create"
  | "patch"
  | "replace"
  | "remove"
  | "restore";

export interface MemoryMutationOperation {
  operation: MemoryMutationOperationType;
  recordId?: string;
  namespace?: string;
  recordType?: string;
  key?: string;
  label?: string;
  value?: JsonValue;
  managementState?: MemoryManagementState;
  managementNote?: string;
  priority?: number;
  tags?: string[];
  patch?: JsonPatchOperation[];
}

export interface MemoryMutationPreview {
  summary: string;
  promptImpact: string;
  before: MemoryRecord[];
  after: MemoryRecord[];
  warnings: string[];
  humanChanges?: Array<{
    recordId?: string;
    recordLabel: string;
    fieldLabel: string;
    path: string;
    before?: JsonValue;
    after?: JsonValue;
  }>;
  targetMemoryVersion?: number;
  applicationBoundary?: string;
}

export type MemoryMutationProposalStatus =
  | "pending"
  | "applying"
  | "approved"
  | "rejected"
  | "expired"
  | "conflicted"
  | "superseded";

export interface MemoryMutationProposal {
  id: string;
  automationId: string;
  proposalType: "records" | "schema_migration" | "domain_change";
  status: MemoryMutationProposalStatus;
  expectedRevision: number;
  expectedMemoryVersion: number;
  expectedSchemaVersion: number;
  operations: MemoryMutationOperation[];
  preview: MemoryMutationPreview;
  proposedDomainDefinition?: Omit<
    DomainDefinitionVersion,
    "id" | "automationId" | "version" | "previousVersionId" | "createdById" | "createdAt"
  > & {
    memorySchema?: JsonSchema;
    memorySchemaMode: MemorySchemaMode;
    changeReason: string;
  };
  source: "user" | "result_suggestion" | "system";
  runId?: string;
  resultItemId?: string;
  feedback?: JsonValue;
  evidenceIds: string[];
  proposedById: string;
  resolvedById?: string;
  createdAt: string;
  resolvedAt?: string;
  expiresAt: string;
  conflictReason?: string;
  supersededBy?: string;
}

export interface MemoryEvent {
  id: string;
  automationId: string;
  memoryRecordId?: string;
  proposalId?: string;
  eventType:
    | MemoryMutationOperationType
    | "schema_migration"
    | "domain_change";
  before?: MemoryRecord;
  after?: MemoryRecord;
  schemaVersion: number;
  source: "user" | "result_suggestion" | "system";
  actorId: string;
  createdAt: string;
}

export interface MemorySnapshot {
  id: string;
  automationId: string;
  version: number;
  schemaVersion: number;
  domainDefinitionVersion: number;
  records: MemoryRecord[];
  createdById: string;
  createdAt: string;
}

export interface EvidenceItem {
  id: string;
  sourceType: string;
  title: string;
  value: JsonValue;
  sourceRef?: string;
  sourceUrl?: string;
  /** Null means publication metadata is not applicable or unavailable; sourceType disambiguates it. */
  publisher?: string | null;
  /** Null means publication metadata is not applicable or unavailable; sourceType disambiguates it. */
  publishedAt?: string | null;
  contentHash?: string;
  trustTier?: "primary" | "trusted" | "unverified";
  freshness?: "fresh" | "stale" | "unknown";
  fetchStatus?: "succeeded" | "failed" | "missing";
  requirementId?: string;
  errorCode?: string;
  capturedAt: string;
  /** Absent only on historical snapshots written before the adapter registry. */
  adapterRef?: EvidenceAdapterRef;
  /** Exact trusted provider identity; absent for non-provider and historical evidence. */
  providerRef?: TrustedEvidenceProviderRef;
  /** Generic requirement query/source identity; absent only on historical snapshots. */
  query?: string;
}

export interface EvidenceSnapshot {
  id: string;
  automationId: string;
  runId: string;
  domainDefinitionVersion: number;
  packRef?: DomainPackRef;
  items: EvidenceItem[];
  coverage?: EvidenceCollectionCoverage;
  qualityDecision?: EvidenceQualityDecision;
  capturedAt: string;
  createdAt: string;
}

export interface DomainPackDescriptor {
  id: string;
  name: string;
  description: string;
  kind: "generic" | "predefined";
  manifest: DomainPackManifest;
  memorySchema?: JsonSchema;
  reportSchema?: JsonSchema;
  /** Declarative Pack instruction persisted into each immutable DomainDefinition version. */
  promptFragment?: string;
  /** Controls whether the prior result summary is exposed to the model prompt. */
  previousRunContextPolicy?: "summary" | "none";
  feedbackInputSchema?: JsonSchema;
  memoryUiSchema?: MemoryUiSchema;
  sampleMemoryOperations?: MemoryMutationOperation[];
  /**
   * Creation-time suggestions only. Applying a template copies its generic
   * ScheduleTriggerInput values into the automation draft; runtime never trusts
   * the template identity. The registry always projects templateDigest.
   */
  scheduleTemplates?: DomainPackScheduleTemplate[];
  dataRequirements: string[];
  evidenceRequirements: EvidenceRequirement[];
  evidenceQualityPolicy: EvidenceQualityPolicy;
  declarativePublicationPolicy?: DeclarativePublicationPolicy;
  /** Declarative identity only; executable handlers remain trusted server code. */
  publicationEvaluatorRef?: PackPublicationEvaluatorRef;
  /** Declarative identities only; provider implementations remain trusted server code. */
  evidenceProviderRefs?: TrustedEvidenceProviderRef[];
  /** Declarative identities only; calendar implementations remain trusted Pack code. */
  calendarProviderRefs?: CalendarProviderDescriptor[];
}

export interface DomainPackScheduleTemplate {
  id: string;
  version: string;
  label: string;
  description?: string;
  scheduleTriggers: ScheduleTriggerInput[];
  /** Registry-computed digest of the canonical declarative template payload. */
  templateDigest?: string;
}

export interface ExecutionCheckpoint {
  id: string;
  runId: string;
  automationId: string;
  runIntentId?: string;
  triggerId?: string;
  triggerVersionId?: string;
  scheduledFor?: string;
  contextVariables: Record<string, JsonValue>;
  promptVersionId: string;
  promptCompilerVersion: string;
  memorySnapshotId: string;
  memorySchemaVersion: number;
  domainDefinitionVersion: number;
  packRef: DomainPackRef;
  evidenceRequirements: EvidenceRequirement[];
  evidenceAdapterRefs: EvidenceAdapterRef[];
  evidenceSnapshotId: string;
  resultValidatorVersion: string;
  model: string;
  modelProfile: {
    provider: "openai" | "codex_cli" | "simulator";
    model: string;
  };
  resultSchemaRef: {
    domainDefinitionVersionId: string;
    schema: JsonSchema | null;
  };
  qualityPolicyRef: QualityPolicyRef;
  publicationPolicyRef?: ExactPublicationPolicyRef;
  publicationPipelineRef?: PublicationPipelineRef;
  evidenceQualityDecision?: EvidenceQualityDecision;
  createdAt: string;
}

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

export interface EvidenceRequirement {
  id: string;
  adapterId: "runtime_variables" | "public_http";
  title: string;
  required: boolean;
  trustTier: "primary" | "trusted" | "unverified";
  maxAgeMinutes?: number;
  config?: {
    url?: string;
    publisher?: string;
    responseType?: "json" | "text";
  };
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
  validationRules: DeclarativeValidationRule[];
  feedbackMappings: DeclarativeFeedbackMapping[];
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
  publisher?: string;
  publishedAt?: string;
  contentHash?: string;
  trustTier?: "primary" | "trusted" | "unverified";
  freshness?: "fresh" | "stale" | "unknown";
  fetchStatus?: "succeeded" | "failed" | "missing";
  requirementId?: string;
  errorCode?: string;
  capturedAt: string;
}

export interface EvidenceSnapshot {
  id: string;
  automationId: string;
  runId: string;
  domainDefinitionVersion: number;
  packRef?: DomainPackRef;
  items: EvidenceItem[];
  coverage?: {
    required: number;
    satisfied: number;
    missingRequirementIds: string[];
  };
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
  feedbackInputSchema?: JsonSchema;
  sampleMemoryOperations?: MemoryMutationOperation[];
  dataRequirements: string[];
  evidenceRequirements: EvidenceRequirement[];
}

export interface ExecutionCheckpoint {
  id: string;
  runId: string;
  automationId: string;
  promptVersionId: string;
  promptCompilerVersion: string;
  memorySnapshotId: string;
  memorySchemaVersion: number;
  domainDefinitionVersion: number;
  packRef: DomainPackRef;
  evidenceSnapshotId: string;
  resultValidatorVersion: string;
  model: string;
  createdAt: string;
}

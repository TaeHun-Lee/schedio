import {
  and,
  asc,
  desc,
  eq,
} from "drizzle-orm";
import { getD1, getDb } from "@/db";
import {
  automations,
  domainDefinitionVersions,
  memoryEvents as legacyMemoryEvents,
  memoryItems as legacyMemoryItems,
  memoryMutationProposals,
  memoryRecordEvents,
  memoryRecords,
  memorySchemaVersions,
  memorySnapshots,
} from "@/db/schema";
import { listDomainPacks, resolveDomainPack, type DomainPack } from "@/lib/domainRegistry";
import {
  materializeEvidenceRequirementVersions,
  validateCurrentEvidenceRequirements,
  validateEvidenceRequirements,
} from "@/lib/evidenceFabric";
import {
  DEFAULT_EVIDENCE_QUALITY_POLICY,
  assertEvidenceQualityPolicy,
  createEvidenceQualityPolicyIdentity,
} from "@/lib/evidenceQuality";
import {
  DEFAULT_DECLARATIVE_PUBLICATION_POLICY,
  assertDeclarativePublicationPolicy,
  createDeclarativePublicationPolicyIdentity,
  resolveHistoricalDeclarativePublicationPolicy,
  snapshotDeclarativePublicationPolicy,
} from "@/lib/declarativePublicationPolicy";
import { publicationPipelineIdentity } from "@/lib/publicationEvaluator";
import {
  adaptGenericFeedback,
  applyDeclarativeFeedbackMapping,
  validateDeclarativeFeedbackMappings,
} from "@/lib/feedbackContract";
import {
  legacyMemoryEventToKernel,
  legacyMemoryItemToRecord,
  memoryRecordToLegacyItem,
  normalizeSnapshotRecords,
} from "@/lib/memoryCompatibility";
import {
  createMutationPreview,
  reduceMemory,
  validateDeclarativeRuleDefinitions,
  validateDeclarativeRules,
  validateMemoryRecord,
  validateSchemaDefinition,
} from "@/lib/memoryKernel";
import {
  applyMemoryPreviewContract,
  defaultMemoryUiSchema,
  validateMemoryUiSchema,
} from "@/lib/memoryUiSchema";
import type { RequestActor } from "@/lib/server/auth";
import { AppError } from "@/lib/server/errors";
import type {
  CreateAutomationDraftInput,
  ExecutionRun,
  FeedbackSubmission,
  LegacyMemoryEvent,
  MemoryItem,
  PreviewDomainChangeInput,
  PreviewMemoryMutationInput,
  StructuredResult,
} from "@/types/automation";
import type {
  DeclarativeValidationRule,
  DomainDefinitionVersion,
  DomainPublicationEvaluatorAuthority,
  DomainPackRef,
  EvidenceRequirement,
  JsonSchema,
  MemoryEvent,
  MemoryMutationOperation,
  MemoryMutationProposal,
  MemoryRecord,
  MemorySchemaVersion,
  MemorySnapshot,
} from "@/types/domain";

function kernelId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function publicationEvaluatorAuthorityForPack(pack: DomainPack): DomainPublicationEvaluatorAuthority {
  const packRef: DomainPackRef = {
    id: pack.manifest.id,
    version: pack.manifest.version,
    contractVersion: pack.manifest.contractVersion,
    implementationDigest: pack.manifest.implementationDigest,
  };
  return {
    contractVersion: "schedio-domain-publication-evaluator-authority-v1",
    packRef,
    packEvaluatorRef: pack.publicationEvaluatorRef
      ? structuredClone(pack.publicationEvaluatorRef)
      : null,
  };
}

export function projectPublicationEvaluatorAuthorityVerification(
  authority: DomainPublicationEvaluatorAuthority | null | undefined,
) {
  return authority ? "current_verified" as const : "legacy_unverified" as const;
}

function proposalAuditStatement(input: {
  d1: D1Database;
  actor: RequestActor;
  automationId: string;
  proposalId: string;
  eventType: "memory_proposal_approved" | "memory_proposal_rejected" | "memory_proposal_rebased" | "memory_proposal_superseded";
  now: string;
  metadata?: Record<string, string | number | boolean | null>;
}) {
  return input.d1.prepare(
    `INSERT INTO operation_events (
      id, workspace_id, owner_id, automation_id, run_id,
      event_type, outcome, duration_ms, metadata_json, created_at
    ) VALUES (?, ?, ?, ?, NULL, ?, 'success', NULL, ?, ?)`,
  ).bind(
    kernelId("operation"),
    input.actor.workspaceId,
    input.actor.ownerId,
    input.automationId,
    input.eventType,
    JSON.stringify({ proposalId: input.proposalId, ...(input.metadata ?? {}) }),
    input.now,
  );
}

function proposalExpiresAt(now: string) {
  return new Date(new Date(now).getTime() + 7 * 24 * 60 * 60 * 1_000).toISOString();
}

function kernelError(error: unknown, fallback = "메모리 변경을 검증하지 못했습니다.") {
  if (error instanceof AppError) return error;
  return new AppError(
    "MEMORY_VALIDATION_FAILED",
    error instanceof Error ? error.message : fallback,
    400,
  );
}

function assertPublicationPolicy(value: unknown) {
  try {
    assertDeclarativePublicationPolicy(value);
  } catch (error) {
    throw new AppError(
      "DECLARATIVE_PUBLICATION_POLICY_INVALID",
      error instanceof Error ? error.message : "게시 정책이 올바르지 않습니다.",
      400,
    );
  }
}

async function ownedAutomation(actor: RequestActor, automationId: string) {
  const rows = await getDb().select().from(automations).where(and(
    eq(automations.id, automationId),
    eq(automations.ownerId, actor.ownerId),
    eq(automations.workspaceId, actor.workspaceId),
  )).limit(1);
  if (!rows[0]) throw new AppError("AUTOMATION_NOT_FOUND", "자동화를 찾을 수 없습니다.", 404);
  return rows[0];
}

export function mapMemoryRecord(
  row: typeof memoryRecords.$inferSelect,
): MemoryRecord {
  return {
    id: row.id,
    automationId: row.automationId,
    namespace: row.namespace,
    recordType: row.recordType,
    key: row.recordKey ?? undefined,
    label: row.label,
    value: row.valueJson,
    managementState: row.managementState,
    managementNote: row.managementNote ?? undefined,
    priority: row.priority,
    tags: row.tagsJson,
    schemaVersion: row.schemaVersion,
    provenance: row.provenanceJson,
    effectiveAt: row.effectiveAt ?? undefined,
    updatedBy: row.updatedBy,
    updatedById: row.updatedById,
    updatedAt: row.updatedAt,
  };
}

export function mapMemorySchemaVersion(
  row: typeof memorySchemaVersions.$inferSelect,
): MemorySchemaVersion {
  return {
    id: row.id,
    automationId: row.automationId,
    version: row.version,
    mode: row.mode,
    schema: row.schemaJson ?? undefined,
    changeReason: row.changeReason ?? undefined,
    previousVersionId: row.previousVersionId ?? undefined,
    createdById: row.createdById,
    createdAt: row.createdAt,
  };
}

export function mapDomainDefinitionVersion(
  row: typeof domainDefinitionVersions.$inferSelect,
): DomainDefinitionVersion {
  return {
    id: row.id,
    automationId: row.automationId,
    version: row.version,
    kind: row.kind,
    packId: row.packId,
    packRef: {
      id: row.packId,
      version: row.packVersion,
      contractVersion: row.packContractVersion as "1.0",
      implementationDigest: row.packImplementationDigest,
    },
    name: row.name,
    description: row.description,
    memorySchemaVersion: row.memorySchemaVersion,
    reportSchema: row.reportSchemaJson ?? undefined,
    memoryUiSchema: row.memoryUiSchemaJson ?? defaultMemoryUiSchema(),
    promptFragment: row.promptFragment ?? undefined,
    dataRequirements: row.dataRequirementsJson,
    evidenceRequirements: row.evidenceRequirementsJson,
    evidenceQualityPolicy: row.evidenceQualityPolicyJson ?? DEFAULT_EVIDENCE_QUALITY_POLICY,
    evidenceQualityPolicyDigest: row.evidenceQualityPolicyDigest ?? undefined,
    evidenceQualityEvaluatorVersion: row.evidenceQualityEvaluatorVersion ?? undefined,
    declarativePublicationPolicy: row.declarativePublicationPolicyJson
      ?? DEFAULT_DECLARATIVE_PUBLICATION_POLICY,
    declarativePublicationPolicyDigest: row.declarativePublicationPolicyDigest ?? undefined,
    declarativePublicationEvaluatorVersion: row.declarativePublicationEvaluatorVersion ?? undefined,
    publicationEvaluatorAuthority: row.publicationEvaluatorAuthorityJson ?? undefined,
    publicationEvaluatorAuthorityVerification: projectPublicationEvaluatorAuthorityVerification(
      row.publicationEvaluatorAuthorityJson,
    ),
    validationRules: row.validationRulesJson,
    feedbackMappings: row.feedbackMappingsJson,
    previousVersionId: row.previousVersionId ?? undefined,
    createdById: row.createdById,
    createdAt: row.createdAt,
  };
}

export function mapMemoryMutationProposal(
  row: typeof memoryMutationProposals.$inferSelect,
): MemoryMutationProposal {
  return {
    id: row.id,
    automationId: row.automationId,
    proposalType: row.proposalType,
    status: row.status,
    expectedRevision: row.expectedRevision,
    expectedMemoryVersion: row.expectedMemoryVersion,
    expectedSchemaVersion: row.expectedSchemaVersion,
    operations: row.operationsJson,
    preview: row.previewJson,
    proposedDomainDefinition: row.proposedDomainJson ?? undefined,
    source: row.source,
    runId: row.runId ?? undefined,
    resultItemId: row.resultItemId ?? undefined,
    feedback: row.feedbackJson ?? undefined,
    evidenceIds: row.evidenceIdsJson,
    proposedById: row.proposedById,
    resolvedById: row.resolvedById ?? undefined,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt ?? undefined,
    expiresAt: row.expiresAt || row.createdAt,
    conflictReason: row.conflictReason ?? undefined,
    supersededBy: row.supersededBy ?? undefined,
  };
}

export function mapMemoryRecordEvent(
  row: typeof memoryRecordEvents.$inferSelect,
): MemoryEvent {
  return {
    id: row.id,
    automationId: row.automationId,
    memoryRecordId: row.memoryRecordId ?? undefined,
    proposalId: row.proposalId ?? undefined,
    eventType: row.eventType,
    before: row.beforeJson ?? undefined,
    after: row.afterJson ?? undefined,
    schemaVersion: row.schemaVersion,
    source: row.source,
    actorId: row.actorId,
    createdAt: row.createdAt,
  };
}

export function mapMemorySnapshot(
  row: typeof memorySnapshots.$inferSelect,
): MemorySnapshot {
  return {
    id: row.id,
    automationId: row.automationId,
    version: row.version,
    schemaVersion: row.schemaVersion,
    domainDefinitionVersion: row.domainDefinitionVersion,
    records: normalizeSnapshotRecords(
      row.recordsJson,
      row.itemsJson,
      row.schemaVersion,
    ),
    createdById: row.createdById,
    createdAt: row.createdAt,
  };
}

interface DraftKernel {
  schema: MemorySchemaVersion;
  domain: DomainDefinitionVersion;
  records: MemoryRecord[];
  legacyItems: MemoryItem[];
  snapshot: MemorySnapshot;
}

function requestedPack(input: CreateAutomationDraftInput) {
  const domain = input.domain;
  const packId = domain?.packId?.trim() || "generic";
  const descriptor = listDomainPacks().find((pack) => pack.id === packId);
  if (domain?.kind === "predefined" && (!descriptor || descriptor.kind !== "predefined")) {
    throw new AppError("DOMAIN_PACK_NOT_FOUND", "사전 정의 도메인 pack을 찾을 수 없습니다.", 400);
  }
  if (!domain && packId !== "generic") {
    throw new AppError("DOMAIN_PACK_NOT_FOUND", "도메인 정의가 올바르지 않습니다.", 400);
  }
  if ((domain?.kind === "generic" || domain?.kind === "user_defined") && packId !== "generic") {
    throw new AppError("VALIDATION_ERROR", "범용·사용자 정의 도메인은 generic pack 계약을 사용해야 합니다.", 400);
  }
  return resolveDomainPack(packId);
}

function authoritativePredefinedEvidenceRequirements(
  pack: DomainPack,
  requested?: EvidenceRequirement[],
) {
  const authoritative = materializeEvidenceRequirementVersions(pack.evidenceRequirements);
  if (!requested) return authoritative;
  const requestedIssues = validateCurrentEvidenceRequirements(requested);
  if (requestedIssues.length) {
    throw new AppError("EVIDENCE_REQUIREMENT_INVALID", requestedIssues.join("\n"), 400);
  }
  if (requested.length !== authoritative.length) {
    throw new AppError("PREDEFINED_EVIDENCE_REQUIREMENT_MISMATCH", "Predefined evidence requirements cannot be added or removed.", 400);
  }
  const byId = new Map(requested.map((item) => [item.id, item]));
  return authoritative.map((base) => {
    const candidate = byId.get(base.id);
    if (!candidate || candidate.adapterId !== base.adapterId
      || candidate.adapterVersion !== base.adapterVersion
      || candidate.title !== base.title
      || candidate.required !== base.required
      || candidate.trustTier !== base.trustTier
      || candidate.maxAgeMinutes !== base.maxAgeMinutes) {
      throw new AppError(
        "PREDEFINED_EVIDENCE_REQUIREMENT_MISMATCH",
        `Predefined evidence identity, trust, required state, and freshness are immutable: ${base.id}`,
        400,
      );
    }
    return {
      ...structuredClone(base),
      ...(candidate.query === undefined ? {} : { query: candidate.query }),
      ...(candidate.config === undefined ? {} : { config: structuredClone(candidate.config) }),
    };
  });
}

function resolveDefinitionPack(domain: Pick<DomainDefinitionVersion, "packId" | "packRef">) {
  return domain.packRef.implementationDigest === "sha256:legacy"
    ? resolveDomainPack(domain.packId)
    : resolveDomainPack(domain.packRef);
}

function exactInstalledDefinitionPackRef(
  domain: Pick<DomainDefinitionVersion, "packId" | "packRef">,
): DomainPackRef {
  let installedPack;
  try {
    installedPack = resolveDefinitionPack(domain);
  } catch {
    throw new AppError("DOMAIN_PACK_NOT_FOUND", "The exact Domain pack implementation is not installed.", 409);
  }
  return domain.packRef.implementationDigest === "sha256:legacy"
    ? {
        id: installedPack.manifest.id,
        version: installedPack.manifest.version,
        contractVersion: installedPack.manifest.contractVersion,
        implementationDigest: installedPack.manifest.implementationDigest,
      }
    : domain.packRef;
}

export async function draftInitialMemoryKernel(input: {
  actor: RequestActor;
  automationId: string;
  createInput: CreateAutomationDraftInput;
  now: string;
}): Promise<DraftKernel> {
  const pack = requestedPack(input.createInput);
  const requested = input.createInput.domain;
  const kind = requested?.kind ?? "generic";
  const schemaMode = requested?.kind === "predefined"
    ? pack.memorySchema ? "json_schema" : "schemaless"
    : requested?.kind === "generic"
      ? "schemaless"
      : requested?.memorySchemaMode ?? (pack.memorySchema ? "json_schema" : "schemaless");
  const schemaJson = schemaMode === "json_schema"
    ? requested?.kind === "predefined"
      ? pack.memorySchema
      : requested?.memorySchema ?? pack.memorySchema
    : undefined;
  if (schemaMode === "json_schema" && !schemaJson) {
    throw new AppError("MEMORY_SCHEMA_REQUIRED", "JSON Schema가 필요합니다.", 400);
  }
  if (schemaJson) {
    const issues = validateSchemaDefinition(schemaJson);
    if (issues.length) {
      throw new AppError(
        "MEMORY_SCHEMA_INVALID",
        issues.map((issue) => `${issue.path || "/"}: ${issue.message}`).join("\n"),
        400,
      );
    }
  }
  const memoryUiSchema = requested?.kind === "predefined"
    ? pack.memoryUiSchema ?? defaultMemoryUiSchema()
    : requested?.memoryUiSchema ?? pack.memoryUiSchema ?? defaultMemoryUiSchema();
  const memoryUiSchemaIssues = validateMemoryUiSchema(memoryUiSchema);
  if (memoryUiSchemaIssues.length) {
    throw new AppError(
      "MEMORY_UI_SCHEMA_INVALID",
      memoryUiSchemaIssues.map((issue) => `${issue.path || "/"}: ${issue.message}`).join("\n"),
      400,
    );
  }
  const validationRules = requested?.validationRules ?? [];
  const ruleDefinitionIssues = validateDeclarativeRuleDefinitions(validationRules);
  if (ruleDefinitionIssues.length) {
    throw new AppError(
      "DOMAIN_VALIDATION_RULE_INVALID",
      ruleDefinitionIssues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"),
      400,
    );
  }
  const feedbackMappings = requested?.feedbackMappings ?? [];
  const feedbackMappingIssues = validateDeclarativeFeedbackMappings(feedbackMappings);
  if (feedbackMappingIssues.length) {
    throw new AppError(
      "DOMAIN_FEEDBACK_MAPPING_INVALID",
      feedbackMappingIssues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"),
      400,
    );
  }
  const evidenceRequirements = requested?.kind === "predefined"
    ? authoritativePredefinedEvidenceRequirements(pack, requested.evidenceRequirements)
    : requested?.evidenceRequirements
      ?? materializeEvidenceRequirementVersions(pack.evidenceRequirements);
  const evidenceRequirementIssues = validateEvidenceRequirements(evidenceRequirements);
  if (evidenceRequirementIssues.length) {
    throw new AppError("EVIDENCE_REQUIREMENT_INVALID", evidenceRequirementIssues.join("\n"), 400);
  }
  const evidenceQualityPolicy = requested?.kind === "predefined"
    ? pack.evidenceQualityPolicy
    : requested?.evidenceQualityPolicy ?? pack.evidenceQualityPolicy;
  assertEvidenceQualityPolicy(evidenceQualityPolicy);
  const evidenceQualityIdentity = await createEvidenceQualityPolicyIdentity(evidenceQualityPolicy);
  const declarativePublicationPolicy = requested?.kind === "predefined"
    ? pack.declarativePublicationPolicy ?? DEFAULT_DECLARATIVE_PUBLICATION_POLICY
    : requested?.declarativePublicationPolicy
      ?? pack.declarativePublicationPolicy
      ?? DEFAULT_DECLARATIVE_PUBLICATION_POLICY;
  assertPublicationPolicy(declarativePublicationPolicy);
  const declarativePublicationIdentity = await createDeclarativePublicationPolicyIdentity(
    declarativePublicationPolicy,
  );
  const schema: MemorySchemaVersion = {
    id: kernelId("memory-schema"),
    automationId: input.automationId,
    version: 1,
    mode: schemaMode,
    schema: schemaJson,
    changeReason: "초기 메모리 계약",
    createdById: input.actor.ownerId,
    createdAt: input.now,
  };
  const domain: DomainDefinitionVersion = {
    id: kernelId("domain-definition"),
    automationId: input.automationId,
    version: 1,
    kind,
    packId: pack.id,
    packRef: {
      id: pack.manifest.id,
      version: pack.manifest.version,
      contractVersion: pack.manifest.contractVersion,
      implementationDigest: pack.manifest.implementationDigest,
    },
    name: requested?.name?.trim() || pack.name,
    description: requested?.description?.trim() || pack.description,
    memorySchemaVersion: 1,
    reportSchema: requested?.kind === "predefined"
      ? pack.reportSchema
      : requested?.reportSchema ?? pack.reportSchema,
    memoryUiSchema: structuredClone(memoryUiSchema),
    promptFragment: requested?.kind === "predefined"
      ? pack.promptFragment
      : requested?.promptFragment?.trim() || pack.promptFragment || undefined,
    dataRequirements: [...new Set(requested?.kind === "predefined"
      ? [...pack.dataRequirements, ...(requested.dataRequirements ?? [])]
      : requested?.dataRequirements ?? pack.dataRequirements)],
    evidenceRequirements,
    evidenceQualityPolicy: structuredClone(evidenceQualityPolicy),
    evidenceQualityPolicyDigest: evidenceQualityIdentity.policyDigest,
    evidenceQualityEvaluatorVersion: evidenceQualityIdentity.evaluatorVersion,
    declarativePublicationPolicy: declarativePublicationIdentity.policy,
    declarativePublicationPolicyDigest: declarativePublicationIdentity.policyDigest,
    declarativePublicationEvaluatorVersion: declarativePublicationIdentity.evaluatorVersion,
    publicationEvaluatorAuthority: publicationEvaluatorAuthorityForPack(pack),
    validationRules,
    feedbackMappings,
    createdById: input.actor.ownerId,
    createdAt: input.now,
  };
  const recordOperations: MemoryMutationOperation[] = input.createInput.initialMemoryRecords.map((record) => ({
    operation: "create",
    namespace: record.namespace,
    recordType: record.recordType,
    key: record.key,
    label: record.label,
    value: record.value,
    managementState: record.managementState,
    priority: record.priority,
    tags: record.tags,
  }));
  let records: MemoryRecord[];
  try {
    records = (pack.reduceMemory ?? reduceMemory)({
      automationId: input.automationId,
      records: [],
      operations: recordOperations,
      schemaVersion: 1,
      schema: schemaJson,
      actorId: input.actor.ownerId,
      now: input.now,
      createId: () => kernelId("memory-record"),
      source: "user",
    }).records;
  } catch (error) {
    throw kernelError(error);
  }
  for (const record of records) {
    const issues = (pack.validateRecord ?? validateMemoryRecord)(record, schemaJson);
    if (issues.length) throw kernelError(new Error(issues.map((item) => `${item.path}: ${item.message}`).join("\n")));
    const ruleErrors = validateDeclarativeRules(record, validationRules)
      .filter((issue) => issue.severity === "error");
    if (ruleErrors.length) {
      throw kernelError(new Error(ruleErrors.map((item) => `${item.path}: ${item.message}`).join("\n")));
    }
  }
  const legacyItems = records.map(memoryRecordToLegacyItem);
  const snapshot: MemorySnapshot = {
    id: kernelId("memory-snapshot"),
    automationId: input.automationId,
    version: 1,
    schemaVersion: 1,
    domainDefinitionVersion: 1,
    records,
    createdById: input.actor.ownerId,
    createdAt: input.now,
  };
  return { schema, domain, records, legacyItems, snapshot };
}

export function initialMemoryKernelStatements(
  d1: D1Database,
  draft: DraftKernel,
) {
  const statements: D1PreparedStatement[] = [
    d1.prepare(
      `INSERT INTO memory_schema_versions (
        id, automation_id, version, mode, schema_json, change_reason,
        previous_version_id, created_by_id, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?)`,
    ).bind(
      draft.schema.id,
      draft.schema.automationId,
      draft.schema.version,
      draft.schema.mode,
      draft.schema.schema ? JSON.stringify(draft.schema.schema) : null,
      draft.schema.changeReason ?? null,
      null,
      draft.schema.createdById,
      draft.schema.createdAt,
    ),
    d1.prepare(
      `INSERT INTO domain_definition_versions (
        id, automation_id, version, kind, pack_id, pack_version,
        pack_contract_version, pack_implementation_digest, name, description,
        memory_schema_version, report_schema_json, memory_ui_schema_json, prompt_fragment,
        data_requirements_json, evidence_requirements_json, evidence_quality_policy_json,
        evidence_quality_policy_digest, evidence_quality_evaluator_version,
        declarative_publication_policy_json, declarative_publication_policy_digest,
        declarative_publication_evaluator_version, publication_evaluator_authority_json,
        validation_rules_json,
        feedback_mappings_json, previous_version_id, created_by_id, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(
      draft.domain.id,
      draft.domain.automationId,
      draft.domain.version,
      draft.domain.kind,
      draft.domain.packId,
      draft.domain.packRef.version,
      draft.domain.packRef.contractVersion,
      draft.domain.packRef.implementationDigest,
      draft.domain.name,
      draft.domain.description,
      draft.domain.memorySchemaVersion,
      draft.domain.reportSchema ? JSON.stringify(draft.domain.reportSchema) : null,
      JSON.stringify(draft.domain.memoryUiSchema),
      draft.domain.promptFragment ?? null,
      JSON.stringify(draft.domain.dataRequirements),
      JSON.stringify(draft.domain.evidenceRequirements),
      JSON.stringify(draft.domain.evidenceQualityPolicy),
      draft.domain.evidenceQualityPolicyDigest,
      draft.domain.evidenceQualityEvaluatorVersion,
      JSON.stringify(draft.domain.declarativePublicationPolicy),
      draft.domain.declarativePublicationPolicyDigest,
      draft.domain.declarativePublicationEvaluatorVersion,
      JSON.stringify(draft.domain.publicationEvaluatorAuthority),
      JSON.stringify(draft.domain.validationRules),
      JSON.stringify(draft.domain.feedbackMappings),
      null,
      draft.domain.createdById,
      draft.domain.createdAt,
    ),
  ];
  for (const record of draft.records) {
    statements.push(
      insertRecordStatement(d1, record),
      d1.prepare(
        `INSERT INTO memory_record_events (
          id, automation_id, memory_record_id, proposal_id, event_type,
          before_json, after_json, schema_version, source, actor_id, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      ).bind(
        kernelId("memory-event"),
        record.automationId,
        record.id,
        null,
        "create",
        null,
        JSON.stringify(record),
        record.schemaVersion,
        "user",
        record.updatedById,
        record.updatedAt,
      ),
      // Maintain the previous contract as a compatibility projection only.
      d1.prepare(
        `INSERT INTO memory_items (
          id, automation_id, subject, status, note, priority, source_run_id,
          updated_by, updated_by_id, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      ).bind(
        record.id,
        record.automationId,
        record.label,
        record.managementState,
        typeof record.value === "string" ? record.value : JSON.stringify(record.value),
        record.priority,
        record.provenance.sourceRunId ?? null,
        record.updatedBy,
        record.updatedById,
        record.updatedAt,
      ),
    );
  }
  statements.push(d1.prepare(
    `INSERT INTO memory_snapshots (
      id, automation_id, version, items_json, records_json, schema_version,
      domain_definition_version, created_by_id, created_at
    ) VALUES (?,?,?,?,?,?,?,?,?)`,
  ).bind(
    draft.snapshot.id,
    draft.snapshot.automationId,
    draft.snapshot.version,
    JSON.stringify(draft.legacyItems),
    JSON.stringify(draft.snapshot.records),
    draft.snapshot.schemaVersion,
    draft.snapshot.domainDefinitionVersion,
    draft.snapshot.createdById,
    draft.snapshot.createdAt,
  ));
  return statements;
}

function insertRecordStatement(d1: D1Database, record: MemoryRecord) {
  return d1.prepare(
    `INSERT INTO memory_records (
      id, automation_id, namespace, record_type, record_key, label, value_json,
      management_state, management_note, priority, tags_json, schema_version, provenance_json,
      effective_at, source_run_id, updated_by, updated_by_id, updated_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(
    record.id,
    record.automationId,
    record.namespace,
    record.recordType,
    record.key ?? null,
    record.label,
    JSON.stringify(record.value),
    record.managementState,
    record.managementNote ?? null,
    record.priority,
    JSON.stringify(record.tags),
    record.schemaVersion,
    JSON.stringify(record.provenance),
    record.effectiveAt ?? null,
    record.provenance.sourceRunId ?? null,
    record.updatedBy,
    record.updatedById,
    record.updatedAt,
  );
}

function updateRecordStatement(d1: D1Database, record: MemoryRecord) {
  return d1.prepare(
    `UPDATE memory_records SET
      namespace = ?, record_type = ?, record_key = ?, label = ?, value_json = ?,
      management_state = ?, management_note = ?, priority = ?, tags_json = ?, schema_version = ?,
      provenance_json = ?, effective_at = ?, source_run_id = ?, updated_by = ?,
      updated_by_id = ?, updated_at = ?
     WHERE id = ? AND automation_id = ?`,
  ).bind(
    record.namespace,
    record.recordType,
    record.key ?? null,
    record.label,
    JSON.stringify(record.value),
    record.managementState,
    record.managementNote ?? null,
    record.priority,
    JSON.stringify(record.tags),
    record.schemaVersion,
    JSON.stringify(record.provenance),
    record.effectiveAt ?? null,
    record.provenance.sourceRunId ?? null,
    record.updatedBy,
    record.updatedById,
    record.updatedAt,
    record.id,
    record.automationId,
  );
}

export async function loadMemoryKernel(
  automationRow: typeof automations.$inferSelect,
) {
  const db = getDb();
  // Keep each wave below the Workers simultaneous-connection ceiling. A
  // single large Promise.all can leave D1 request streams pending after the
  // HTTP response is committed in the local runtime.
  const [
    schemaRows,
    domainRows,
    recordRows,
    snapshotRows,
  ] = await Promise.all([
    db.select().from(memorySchemaVersions)
      .where(eq(memorySchemaVersions.automationId, automationRow.id))
      .orderBy(desc(memorySchemaVersions.version)),
    db.select().from(domainDefinitionVersions)
      .where(eq(domainDefinitionVersions.automationId, automationRow.id))
      .orderBy(desc(domainDefinitionVersions.version)),
    db.select().from(memoryRecords)
      .where(eq(memoryRecords.automationId, automationRow.id))
      .orderBy(desc(memoryRecords.priority), asc(memoryRecords.label)),
    db.select().from(memorySnapshots)
      .where(eq(memorySnapshots.automationId, automationRow.id))
      .orderBy(desc(memorySnapshots.version))
      .limit(30),
  ]);
  const [
    eventRows,
    oldEventRows,
    oldItemRows,
    proposalRows,
  ] = await Promise.all([
    db.select().from(memoryRecordEvents)
      .where(eq(memoryRecordEvents.automationId, automationRow.id))
      .orderBy(desc(memoryRecordEvents.createdAt))
      .limit(100),
    db.select().from(legacyMemoryEvents)
      .where(eq(legacyMemoryEvents.automationId, automationRow.id))
      .orderBy(desc(legacyMemoryEvents.createdAt))
      .limit(100),
    db.select().from(legacyMemoryItems)
      .where(eq(legacyMemoryItems.automationId, automationRow.id))
      .orderBy(desc(legacyMemoryItems.priority), asc(legacyMemoryItems.subject)),
    db.select().from(memoryMutationProposals)
      .where(eq(memoryMutationProposals.automationId, automationRow.id))
      .orderBy(desc(memoryMutationProposals.createdAt))
      .limit(50),
  ]);

  const fallbackCreatedAt = automationRow.createdAt;
  const schemaVersions = schemaRows.length
    ? schemaRows.map(mapMemorySchemaVersion)
    : [{
        id: `memory-schema-${automationRow.id}-compat`,
        automationId: automationRow.id,
        version: 1,
        mode: "schemaless" as const,
        changeReason: "호환 기본값",
        createdById: automationRow.ownerId,
        createdAt: fallbackCreatedAt,
      }];
  const domainVersions = domainRows.length
    ? domainRows.map(mapDomainDefinitionVersion)
    : [{
        id: `domain-definition-${automationRow.id}-compat`,
        automationId: automationRow.id,
        version: 1,
        kind: "generic" as const,
        packId: "generic",
        packRef: {
          id: "generic",
          version: resolveDomainPack("generic").manifest.version,
          contractVersion: resolveDomainPack("generic").manifest.contractVersion,
          implementationDigest: resolveDomainPack("generic").manifest.implementationDigest,
        },
        name: "범용 자유형",
        description: "호환 기본 도메인",
        memorySchemaVersion: 1,
        memoryUiSchema: defaultMemoryUiSchema(),
        dataRequirements: [],
        evidenceRequirements: [],
        evidenceQualityPolicy: DEFAULT_EVIDENCE_QUALITY_POLICY,
        declarativePublicationPolicy: DEFAULT_DECLARATIVE_PUBLICATION_POLICY,
        validationRules: [],
        feedbackMappings: [],
        createdById: automationRow.ownerId,
        createdAt: fallbackCreatedAt,
      }];
  const legacyItems = oldItemRows.map((row): MemoryItem => ({
    id: row.id,
    automationId: row.automationId,
    subject: row.subject,
    status: row.status,
    note: row.note ?? undefined,
    priority: row.priority,
    sourceRunId: row.sourceRunId ?? undefined,
    updatedBy: row.updatedBy,
    updatedById: row.updatedById,
    updatedAt: row.updatedAt,
  }));
  const records = recordRows.length
    ? recordRows.map(mapMemoryRecord)
    : legacyItems.map((item) => legacyMemoryItemToRecord(item, automationRow.memorySchemaVersion));
  const newEvents = eventRows.map(mapMemoryRecordEvent);
  const events = newEvents.length
    ? newEvents
    : oldEventRows.map((row) => legacyMemoryEventToKernel({
        id: row.id,
        automationId: row.automationId,
        memoryItemId: row.memoryItemId ?? undefined,
        eventType: row.eventType,
        before: row.beforeJson ?? undefined,
        after: row.afterJson,
        source: row.source,
        actorId: row.actorId,
        createdAt: row.createdAt,
      } satisfies LegacyMemoryEvent, automationRow.memorySchemaVersion));
  const snapshots = snapshotRows.map(mapMemorySnapshot);
  const currentSchema = schemaVersions.find((item) => item.version === automationRow.memorySchemaVersion)
    ?? schemaVersions[0];
  const currentDomain = domainVersions.find((item) => item.version === automationRow.domainDefinitionVersion)
    ?? domainVersions[0];
  return {
    domainDefinition: currentDomain,
    domainDefinitions: domainVersions,
    memorySchema: currentSchema,
    memorySchemas: schemaVersions,
    memoryRecords: records,
    memorySnapshots: snapshots,
    memoryEvents: events,
    memoryMutationProposals: proposalRows.map(mapMemoryMutationProposal),
    domainPacks: listDomainPacks(),
  };
}

function validateExpectedVersions(
  automationRow: typeof automations.$inferSelect,
  input: Pick<PreviewMemoryMutationInput, "expectedRevision" | "expectedMemoryVersion" | "expectedSchemaVersion">,
) {
  if (
    automationRow.revision !== input.expectedRevision
    || automationRow.memoryVersion !== input.expectedMemoryVersion
    || automationRow.memorySchemaVersion !== input.expectedSchemaVersion
  ) {
    throw new AppError(
      "VERSION_CONFLICT",
      "도메인 또는 메모리가 다른 화면에서 변경되었습니다.",
      409,
    );
  }
}

function reduceWithDefinition(input: {
  automationRow: typeof automations.$inferSelect;
  records: MemoryRecord[];
  operations: MemoryMutationOperation[];
  schema: MemorySchemaVersion;
  actorId: string;
  now: string;
  source: "user" | "result_suggestion" | "system";
  runId?: string;
  schemaVersion?: number;
  schemaJson?: JsonSchema;
  validationRules?: DeclarativeValidationRule[];
  packRef?: import("@/types/domain").DomainPackRef;
}) {
  const pack = resolveDomainPack(input.packRef ?? input.automationRow.domainPackId);
  const schema = input.schemaJson ?? input.schema.schema;
  let reduced;
  try {
    reduced = (pack.reduceMemory ?? reduceMemory)({
      automationId: input.automationRow.id,
      records: input.records,
      operations: input.operations,
      schemaVersion: input.schemaVersion ?? input.schema.version,
      schema,
      actorId: input.actorId,
      now: input.now,
      createId: () => kernelId("memory-record"),
      source: input.source,
      sourceRunId: input.runId,
    });
  } catch (error) {
    throw kernelError(error);
  }
  const warnings: string[] = [];
  for (const record of reduced.records) {
    const issues = (pack.validateRecord ?? validateMemoryRecord)(record, schema);
    if (issues.length) {
      throw kernelError(new Error(issues.map((issue) => `${issue.path || "/"}: ${issue.message}`).join("\n")));
    }
    const ruleIssues = validateDeclarativeRules(record, input.validationRules ?? []);
    const ruleErrors = ruleIssues.filter((issue) => issue.severity === "error");
    if (ruleErrors.length) {
      throw kernelError(new Error(ruleErrors.map((issue) => `${issue.path}: ${issue.message}`).join("\n")));
    }
    warnings.push(...ruleIssues
      .filter((issue) => issue.severity === "warning")
      .map((issue) => `${record.label}: ${issue.message}`));
  }
  return { ...reduced, warnings: [...new Set(warnings)] };
}

export async function previewMemoryMutation(
  actor: RequestActor,
  automationId: string,
  input: PreviewMemoryMutationInput,
) {
  if (!input.operations.length || input.operations.length > 50) {
    throw new AppError("VALIDATION_ERROR", "메모리 변경은 1~50개여야 합니다.", 400);
  }
  const automationRow = await ownedAutomation(actor, automationId);
  validateExpectedVersions(automationRow, input);
  const kernel = await loadMemoryKernel(automationRow);
  const now = new Date().toISOString();
  const reduced = reduceWithDefinition({
    automationRow,
    records: kernel.memoryRecords,
    operations: input.operations,
    schema: kernel.memorySchema,
    actorId: actor.ownerId,
    now,
    source: input.source ?? "user",
    runId: input.runId,
    validationRules: kernel.domainDefinition.validationRules,
    packRef: kernel.domainDefinition.packRef,
  });
  const preview = applyMemoryPreviewContract(
    createMutationPreview(kernel.memoryRecords, reduced.records),
    kernel.memoryRecords,
    reduced.records,
    input.expectedMemoryVersion,
    kernel.domainDefinition.memoryUiSchema,
  );
  preview.warnings.push(...reduced.warnings);
  if (preview.summary === "실질적인 변경 없음") {
    throw new AppError("NO_MEMORY_CHANGE", "적용할 메모리 변경이 없습니다.", 400);
  }
  const proposal: MemoryMutationProposal = {
    id: kernelId("memory-proposal"),
    automationId,
    proposalType: "records",
    status: "pending",
    expectedRevision: input.expectedRevision,
    expectedMemoryVersion: input.expectedMemoryVersion,
    expectedSchemaVersion: input.expectedSchemaVersion,
    operations: input.operations,
    preview,
    source: input.source ?? "user",
    runId: input.runId,
    resultItemId: input.resultItemId,
    feedback: input.feedback,
    evidenceIds: input.evidenceIds ?? [],
    proposedById: actor.ownerId,
    createdAt: now,
    expiresAt: proposalExpiresAt(now),
  };
  await getDb().insert(memoryMutationProposals).values({
    id: proposal.id,
    automationId,
    proposalType: proposal.proposalType,
    status: proposal.status,
    expectedRevision: proposal.expectedRevision,
    expectedMemoryVersion: proposal.expectedMemoryVersion,
    expectedSchemaVersion: proposal.expectedSchemaVersion,
    operationsJson: proposal.operations,
    previewJson: proposal.preview,
    source: proposal.source,
    runId: proposal.runId ?? null,
    resultItemId: proposal.resultItemId ?? null,
    feedbackJson: proposal.feedback ?? null,
    evidenceIdsJson: proposal.evidenceIds,
    proposedById: proposal.proposedById,
    createdAt: now,
    expiresAt: proposal.expiresAt,
  });
  return proposal;
}

export async function previewRunFeedback(
  actor: RequestActor,
  run: ExecutionRun,
  feedback: FeedbackSubmission,
) {
  if (!run.artifact || !["succeeded", "review_required"].includes(run.status)) {
    throw new AppError("RUN_RESULT_REQUIRED", "완료된 실행 결과에만 피드백을 등록할 수 있습니다.", 409);
  }
  const automationRow = await ownedAutomation(actor, run.automationId);
  const kernel = await loadMemoryKernel(automationRow);
  const resultItemId = feedback.resultItemId;
  if (resultItemId) {
    const result = run.artifact.structuredResult;
    const knownIds = new Set([
      ...result.changes.map((item) => item.id),
      ...result.findings.map((item) => item.id),
      ...result.actionItems.map((item) => item.id),
      ...result.nextRunSuggestions.map((item) => item.id),
    ]);
    if (!knownIds.has(resultItemId)) {
      throw new AppError("RESULT_ITEM_NOT_FOUND", "이 실행에 속한 결과 항목을 찾을 수 없습니다.", 400);
    }
  }
  const context = {
    runId: run.id,
    resultItemId,
    capturedAt: new Date().toISOString(),
    createKey: () => crypto.randomUUID(),
    records: structuredClone(kernel.memoryRecords),
  };
  const pack = resolveDefinitionPack(kernel.domainDefinition);
  let adapted;
  try {
    if (feedback.mode === "structured") {
      const mapping = feedback.mappingId
        ? kernel.domainDefinition.feedbackMappings.find((item) => item.id === feedback.mappingId)
        : undefined;
      if (feedback.mappingId && !mapping) {
        throw new Error("선택한 선언형 피드백 mapping을 찾을 수 없습니다.");
      }
      adapted = mapping
        ? applyDeclarativeFeedbackMapping(mapping, feedback.input, context)
        : pack.feedbackAdapter
          ? pack.feedbackAdapter({ feedback, context })
          : adaptGenericFeedback(feedback, context);
    } else {
      adapted = adaptGenericFeedback(feedback, context);
    }
  } catch (error) {
    throw kernelError(error, "피드백을 메모리 변경으로 변환하지 못했습니다.");
  }
  const evidenceIds = [...new Set(run.artifact.structuredResult.claims.flatMap((claim) => claim.evidenceIds))];
  return previewMemoryMutation(actor, run.automationId, {
    expectedRevision: automationRow.revision,
    expectedMemoryVersion: automationRow.memoryVersion,
    expectedSchemaVersion: automationRow.memorySchemaVersion,
    operations: adapted.operations,
    source: "user",
    runId: run.id,
    resultItemId,
    feedback: adapted.normalizedFeedback,
    evidenceIds,
  });
}

export async function persistResultSuggestionProposals(input: {
  actor: RequestActor;
  automationRow: typeof automations.$inferSelect;
  run: Pick<ExecutionRun, "id" | "memoryVersion" | "memorySchemaVersion" | "domainDefinitionVersion">;
  result: StructuredResult;
  memorySnapshot: MemorySnapshot;
  memorySchema: MemorySchemaVersion;
  domainDefinition: DomainDefinitionVersion;
}) {
  const now = new Date().toISOString();
  const staleReasons = [
    input.automationRow.memoryVersion !== input.run.memoryVersion
      ? `실행 Memory v${input.run.memoryVersion}, 현재 v${input.automationRow.memoryVersion}`
      : "",
    input.automationRow.memorySchemaVersion !== input.run.memorySchemaVersion
      ? `실행 Schema v${input.run.memorySchemaVersion}, 현재 v${input.automationRow.memorySchemaVersion}`
      : "",
    input.automationRow.domainDefinitionVersion !== input.run.domainDefinitionVersion
      ? `실행 Domain v${input.run.domainDefinitionVersion}, 현재 v${input.automationRow.domainDefinitionVersion}`
      : "",
  ].filter(Boolean);
  const status = staleReasons.length ? "conflicted" as const : "pending" as const;
  const evidenceIds = [...new Set(input.result.claims.flatMap((claim) => claim.evidenceIds))];
  const proposals: MemoryMutationProposal[] = [];
  const failures: Array<{ resultItemId: string; reason: string }> = [];

  for (const suggestion of input.result.nextRunSuggestions) {
    try {
      const operations: MemoryMutationOperation[] = [{
        operation: "patch",
        recordId: suggestion.memoryRecordId,
        patch: [{ op: "replace", path: "/managementState", value: suggestion.recommendedStatus }],
      }];
      const reduced = reduceWithDefinition({
        automationRow: { ...input.automationRow, domainPackId: input.domainDefinition.packId },
        records: input.memorySnapshot.records,
        operations,
        schema: input.memorySchema,
        actorId: input.actor.ownerId,
        now,
        source: "result_suggestion",
        runId: input.run.id,
        validationRules: input.domainDefinition.validationRules,
        packRef: input.domainDefinition.packRef,
      });
      const preview = applyMemoryPreviewContract(
        createMutationPreview(input.memorySnapshot.records, reduced.records),
        input.memorySnapshot.records,
        reduced.records,
        input.run.memoryVersion,
        input.domainDefinition.memoryUiSchema,
      );
      preview.warnings.push(...reduced.warnings);
      if (preview.summary === "실질적인 변경 없음") continue;
      const proposal: MemoryMutationProposal = {
        id: kernelId("memory-proposal"),
        automationId: input.automationRow.id,
        proposalType: "records",
        status,
        expectedRevision: input.automationRow.revision,
        expectedMemoryVersion: input.run.memoryVersion,
        expectedSchemaVersion: input.run.memorySchemaVersion,
        operations,
        preview,
        source: "result_suggestion",
        runId: input.run.id,
        resultItemId: suggestion.id,
        feedback: {
          kind: "result_suggestion",
          subject: suggestion.subject,
          rationale: suggestion.rationale,
          recommendedStatus: suggestion.recommendedStatus,
        },
        evidenceIds,
        proposedById: input.actor.ownerId,
        createdAt: now,
        resolvedAt: status === "conflicted" ? now : undefined,
        expiresAt: proposalExpiresAt(now),
        conflictReason: staleReasons.length
          ? `실행 완료 후 기준 버전이 변경되었습니다: ${staleReasons.join(" · ")}`
          : undefined,
      };
      await getDb().insert(memoryMutationProposals).values({
        id: proposal.id,
        automationId: proposal.automationId,
        proposalType: proposal.proposalType,
        status: proposal.status,
        expectedRevision: proposal.expectedRevision,
        expectedMemoryVersion: proposal.expectedMemoryVersion,
        expectedSchemaVersion: proposal.expectedSchemaVersion,
        operationsJson: proposal.operations,
        previewJson: proposal.preview,
        source: proposal.source,
        runId: proposal.runId,
        resultItemId: proposal.resultItemId,
        feedbackJson: proposal.feedback,
        evidenceIdsJson: proposal.evidenceIds,
        proposedById: proposal.proposedById,
        createdAt: proposal.createdAt,
        resolvedAt: proposal.resolvedAt ?? null,
        expiresAt: proposal.expiresAt,
        conflictReason: proposal.conflictReason ?? null,
      }).onConflictDoNothing();
      const rows = await getDb().select().from(memoryMutationProposals).where(and(
        eq(memoryMutationProposals.runId, input.run.id),
        eq(memoryMutationProposals.resultItemId, suggestion.id),
        eq(memoryMutationProposals.source, "result_suggestion"),
      )).limit(1);
      if (rows[0]) proposals.push(mapMemoryMutationProposal(rows[0]));
    } catch (error) {
      failures.push({
        resultItemId: suggestion.id,
        reason: error instanceof Error ? error.message.slice(0, 500) : "RESULT_PROPOSAL_INVALID",
      });
    }
  }
  return { proposals, failures };
}

function parseDomainInput(
  input: PreviewDomainChangeInput,
  options?: { exactPackRef?: DomainPackRef; preserveDefinitionContract?: boolean },
) {
  if (!(["generic", "user_defined", "predefined"] as string[]).includes(input.kind)) {
    throw new AppError("VALIDATION_ERROR", "도메인 제공 형태가 올바르지 않습니다.", 400);
  }
  if (!(["schemaless", "json_schema"] as string[]).includes(input.memorySchemaMode)) {
    throw new AppError("VALIDATION_ERROR", "메모리 스키마 모드가 올바르지 않습니다.", 400);
  }
  const packId = typeof input.packId === "string" ? input.packId.trim() : "";
  let pack;
  try {
    pack = options?.exactPackRef ? resolveDomainPack(options.exactPackRef) : resolveDomainPack(packId);
  } catch {
    throw new AppError("DOMAIN_PACK_NOT_FOUND", "The exact Domain pack implementation is not installed.", 409);
  }
  if (pack.id !== packId || pack.manifest.id !== packId) {
    throw new AppError("DOMAIN_PACK_REF_MISMATCH", "The Domain pack ref does not match the requested pack.", 409);
  }
  const descriptor = options?.exactPackRef ? pack : listDomainPacks().find((candidate) => candidate.id === packId);
  if (input.kind === "predefined" && descriptor?.kind !== "predefined") {
    throw new AppError("DOMAIN_PACK_NOT_FOUND", "사전 정의 도메인 pack을 찾을 수 없습니다.", 400);
  }
  if ((input.kind === "generic" || input.kind === "user_defined") && packId !== "generic") {
    throw new AppError("VALIDATION_ERROR", "범용·사용자 정의 도메인은 generic pack 계약을 사용해야 합니다.", 400);
  }
  if (!descriptor && packId !== "generic") {
    throw new AppError("DOMAIN_PACK_NOT_FOUND", "도메인 pack을 찾을 수 없습니다.", 400);
  }
  const memorySchemaMode = options?.preserveDefinitionContract
    ? input.memorySchemaMode
    : input.kind === "predefined"
    ? pack.memorySchema ? "json_schema" as const : "schemaless" as const
    : input.kind === "generic"
      ? "schemaless" as const
      : input.memorySchemaMode;
  const schema = memorySchemaMode === "json_schema"
    ? options?.preserveDefinitionContract ? input.memorySchema : input.kind === "predefined" ? pack.memorySchema : input.memorySchema
    : undefined;
  if (memorySchemaMode === "json_schema" && !schema) {
    throw new AppError("MEMORY_SCHEMA_REQUIRED", "JSON Schema가 필요합니다.", 400);
  }
  if (schema) {
    const issues = validateSchemaDefinition(schema);
    if (issues.length) {
      throw new AppError(
        "MEMORY_SCHEMA_INVALID",
        issues.map((issue) => `${issue.path || "/"}: ${issue.message}`).join("\n"),
        400,
      );
    }
  }
  const reportSchema = options?.preserveDefinitionContract
    ? input.reportSchema
    : input.kind === "predefined" ? pack.reportSchema : input.reportSchema;
  if (reportSchema) {
    const issues = validateSchemaDefinition(reportSchema);
    if (issues.length) {
      throw new AppError("REPORT_SCHEMA_INVALID", "리포트 JSON Schema가 올바르지 않습니다.", 400);
    }
  }
  const memoryUiSchema = options?.preserveDefinitionContract
    ? input.memoryUiSchema ?? defaultMemoryUiSchema()
    : input.kind === "predefined"
    ? pack.memoryUiSchema ?? defaultMemoryUiSchema()
    : input.memoryUiSchema ?? defaultMemoryUiSchema();
  const memoryUiSchemaIssues = validateMemoryUiSchema(memoryUiSchema);
  if (memoryUiSchemaIssues.length) {
    throw new AppError(
      "MEMORY_UI_SCHEMA_INVALID",
      memoryUiSchemaIssues.map((issue) => `${issue.path || "/"}: ${issue.message}`).join("\n"),
      400,
    );
  }
  const validationRules = Array.isArray(input.validationRules) ? input.validationRules : [];
  const ruleDefinitionIssues = validateDeclarativeRuleDefinitions(validationRules);
  if (ruleDefinitionIssues.length) {
    throw new AppError(
      "DOMAIN_VALIDATION_RULE_INVALID",
      ruleDefinitionIssues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"),
      400,
    );
  }
  const feedbackMappings = Array.isArray(input.feedbackMappings) ? input.feedbackMappings : [];
  const feedbackMappingIssues = validateDeclarativeFeedbackMappings(feedbackMappings);
  if (feedbackMappingIssues.length) {
    throw new AppError(
      "DOMAIN_FEEDBACK_MAPPING_INVALID",
      feedbackMappingIssues.map((issue) => `${issue.path}: ${issue.message}`).join("\n"),
      400,
    );
  }
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 120) throw new AppError("VALIDATION_ERROR", "도메인 이름은 1~120자여야 합니다.", 400);
  const description = typeof input.description === "string" ? input.description.trim() : "";
  if (description.length > 1_000) throw new AppError("VALIDATION_ERROR", "도메인 설명은 최대 1,000자입니다.", 400);
  const promptFragment = input.kind === "predefined"
    ? pack.promptFragment ?? ""
    : typeof input.promptFragment === "string" ? input.promptFragment.trim() : pack.promptFragment ?? "";
  if (promptFragment.length > 8_000) throw new AppError("VALIDATION_ERROR", "도메인 프롬프트는 최대 8,000자입니다.", 400);
  const rawRequirements = options?.preserveDefinitionContract
    ? input.dataRequirements ?? []
    : input.kind === "predefined"
    ? [...pack.dataRequirements, ...(input.dataRequirements ?? [])]
    : input.dataRequirements ?? pack.dataRequirements;
  if (!Array.isArray(rawRequirements)) throw new AppError("VALIDATION_ERROR", "데이터 요구사항은 배열이어야 합니다.", 400);
  const dataRequirements = [...new Set(rawRequirements.map((item) => {
    if (typeof item !== "string" || !item.trim() || item.length > 120) {
      throw new AppError("VALIDATION_ERROR", "데이터 요구사항은 각각 1~120자여야 합니다.", 400);
    }
    return item.trim();
  }))];
  if (dataRequirements.length > 20) throw new AppError("VALIDATION_ERROR", "데이터 요구사항은 최대 20개입니다.", 400);
  const changeReason = typeof input.changeReason === "string" ? input.changeReason.trim() : "";
  if (!changeReason || changeReason.length > 500) {
    throw new AppError("VALIDATION_ERROR", "변경 이유는 1~500자여야 합니다.", 400);
  }
  const evidenceRequirements = options?.preserveDefinitionContract
    ? input.evidenceRequirements ?? pack.evidenceRequirements
    : input.kind === "predefined"
      ? authoritativePredefinedEvidenceRequirements(pack, input.evidenceRequirements)
      : input.evidenceRequirements ?? pack.evidenceRequirements;
  const materializedEvidenceRequirements = input.evidenceRequirements === undefined
    ? materializeEvidenceRequirementVersions(evidenceRequirements)
    : evidenceRequirements;
  const evidenceRequirementIssues = input.evidenceRequirements === undefined
    ? validateEvidenceRequirements(materializedEvidenceRequirements)
    : validateCurrentEvidenceRequirements(materializedEvidenceRequirements);
  if (evidenceRequirementIssues.length) {
    throw new AppError("EVIDENCE_REQUIREMENT_INVALID", evidenceRequirementIssues.join("\n"), 400);
  }
  const evidenceQualityPolicy = options?.preserveDefinitionContract
    ? input.evidenceQualityPolicy ?? pack.evidenceQualityPolicy
    : input.kind === "predefined"
    ? pack.evidenceQualityPolicy
    : input.evidenceQualityPolicy ?? pack.evidenceQualityPolicy;
  assertEvidenceQualityPolicy(evidenceQualityPolicy);
  const declarativePublicationPolicy = options?.preserveDefinitionContract
    ? input.declarativePublicationPolicy ?? DEFAULT_DECLARATIVE_PUBLICATION_POLICY
    : input.kind === "predefined"
      ? pack.declarativePublicationPolicy ?? DEFAULT_DECLARATIVE_PUBLICATION_POLICY
      : input.declarativePublicationPolicy
        ?? pack.declarativePublicationPolicy
        ?? DEFAULT_DECLARATIVE_PUBLICATION_POLICY;
  assertPublicationPolicy(declarativePublicationPolicy);
  return {
    pack,
    schema,
    memorySchemaMode,
    reportSchema,
    memoryUiSchema: structuredClone(memoryUiSchema),
    name,
    description: options?.preserveDefinitionContract ? description : description || pack.description,
    promptFragment: promptFragment || undefined,
    dataRequirements,
    validationRules,
    feedbackMappings,
    evidenceRequirements: materializedEvidenceRequirements,
    evidenceQualityPolicy: structuredClone(evidenceQualityPolicy),
    declarativePublicationPolicy: snapshotDeclarativePublicationPolicy(declarativePublicationPolicy),
    changeReason,
  };
}

export async function previewDomainChange(
  actor: RequestActor,
  automationId: string,
  input: PreviewDomainChangeInput,
  options?: { exactPackRef?: DomainPackRef; preserveDefinitionContract?: boolean },
) {
  const automationRow = await ownedAutomation(actor, automationId);
  validateExpectedVersions(automationRow, input);
  const {
    pack,
    schema,
    memorySchemaMode,
    reportSchema,
    memoryUiSchema,
    name,
    description,
    promptFragment,
    dataRequirements,
    validationRules,
    feedbackMappings,
    evidenceRequirements,
    evidenceQualityPolicy,
    declarativePublicationPolicy,
    changeReason,
  } = parseDomainInput(input, options);
  const evidenceQualityIdentity = await createEvidenceQualityPolicyIdentity(evidenceQualityPolicy);
  const declarativePublicationIdentity = await createDeclarativePublicationPolicyIdentity(
    declarativePublicationPolicy,
  );
  const kernel = await loadMemoryKernel(automationRow);
  const now = new Date().toISOString();
  const schemaChanged = kernel.memorySchema.mode !== memorySchemaMode
    || JSON.stringify(kernel.memorySchema.schema ?? null) !== JSON.stringify(schema ?? null);
  const nextSchemaVersion = input.expectedSchemaVersion + (schemaChanged ? 1 : 0);
  let reduced;
  try {
    reduced = reduceWithDefinition({
      automationRow: { ...automationRow, domainPackId: pack.id },
      records: kernel.memoryRecords,
      operations: input.migrationOperations ?? [],
      schema: kernel.memorySchema,
      schemaVersion: nextSchemaVersion,
      schemaJson: schema,
      actorId: actor.ownerId,
      now,
      source: "user",
      validationRules,
      packRef: {
        id: pack.manifest.id,
        version: pack.manifest.version,
        contractVersion: pack.manifest.contractVersion,
        implementationDigest: pack.manifest.implementationDigest,
      },
    });
  } catch (error) {
    throw new AppError(
      "SCHEMA_MIGRATION_REQUIRED",
      `기존 메모리를 새 도메인 계약으로 변환해야 합니다. ${error instanceof Error ? error.message : "마이그레이션을 확인하세요."}`,
      409,
    );
  }
  const records = schemaChanged
    ? reduced.records.map((record) => ({
        ...record,
        schemaVersion: nextSchemaVersion,
        updatedBy: "user" as const,
        updatedById: actor.ownerId,
        updatedAt: now,
      }))
    : reduced.records;
  const preview = applyMemoryPreviewContract(
    createMutationPreview(kernel.memoryRecords, records),
    kernel.memoryRecords,
    records,
    input.expectedMemoryVersion,
    memoryUiSchema,
  );
  preview.warnings.push(...reduced.warnings);
  preview.summary = `도메인 정의 v${automationRow.domainDefinitionVersion + 1}${schemaChanged ? ` · 메모리 스키마 v${nextSchemaVersion} 생성` : " · 메모리 스키마 유지"} · ${preview.summary}`;
  const proposal: MemoryMutationProposal = {
    id: kernelId("memory-proposal"),
    automationId,
    proposalType: schemaChanged ? "schema_migration" : "domain_change",
    status: "pending",
    expectedRevision: input.expectedRevision,
    expectedMemoryVersion: input.expectedMemoryVersion,
    expectedSchemaVersion: input.expectedSchemaVersion,
    operations: input.migrationOperations ?? [],
    preview,
    proposedDomainDefinition: {
      kind: input.kind,
      packId: pack.id,
      packRef: {
        id: pack.manifest.id,
        version: pack.manifest.version,
        contractVersion: pack.manifest.contractVersion,
        implementationDigest: pack.manifest.implementationDigest,
      },
      name,
      description,
      memorySchemaVersion: nextSchemaVersion,
      reportSchema,
      memoryUiSchema,
      promptFragment,
      dataRequirements,
      evidenceRequirements,
      evidenceQualityPolicy,
      evidenceQualityPolicyDigest: evidenceQualityIdentity.policyDigest,
      evidenceQualityEvaluatorVersion: evidenceQualityIdentity.evaluatorVersion,
      declarativePublicationPolicy: declarativePublicationIdentity.policy,
      declarativePublicationPolicyDigest: declarativePublicationIdentity.policyDigest,
      declarativePublicationEvaluatorVersion: declarativePublicationIdentity.evaluatorVersion,
      validationRules,
      feedbackMappings,
      memorySchemaMode,
      memorySchema: schema,
      changeReason,
    },
    source: "user",
    evidenceIds: [],
    proposedById: actor.ownerId,
    createdAt: now,
    expiresAt: proposalExpiresAt(now),
  };
  await getDb().insert(memoryMutationProposals).values({
    id: proposal.id,
    automationId,
    proposalType: proposal.proposalType,
    status: proposal.status,
    expectedRevision: proposal.expectedRevision,
    expectedMemoryVersion: proposal.expectedMemoryVersion,
    expectedSchemaVersion: proposal.expectedSchemaVersion,
    operationsJson: proposal.operations,
    previewJson: proposal.preview,
    proposedDomainJson: proposal.proposedDomainDefinition,
    source: proposal.source,
    proposedById: proposal.proposedById,
    evidenceIdsJson: proposal.evidenceIds,
    createdAt: now,
    expiresAt: proposal.expiresAt,
  });
  return proposal;
}

async function pendingProposal(
  actor: RequestActor,
  automationId: string,
  proposalId: string,
) {
  const automationRow = await ownedAutomation(actor, automationId);
  const rows = await getDb().select().from(memoryMutationProposals).where(and(
    eq(memoryMutationProposals.id, proposalId),
    eq(memoryMutationProposals.automationId, automationId),
  )).limit(1);
  const row = rows[0];
  if (!row) throw new AppError("MEMORY_PROPOSAL_NOT_FOUND", "메모리 변경 제안을 찾을 수 없습니다.", 404);
  if (row.status !== "pending") throw new AppError("MEMORY_PROPOSAL_RESOLVED", "이미 처리된 메모리 변경 제안입니다.", 409);
  const now = new Date().toISOString();
  if (row.expiresAt && row.expiresAt <= now) {
    await getD1().prepare(
      "UPDATE memory_mutation_proposals SET status = 'expired', resolved_at = ? WHERE id = ? AND status = 'pending'",
    ).bind(now, row.id).run();
    throw new AppError("MEMORY_PROPOSAL_EXPIRED", "만료된 메모리 변경 제안입니다.", 409);
  }
  try {
    validateExpectedVersions(automationRow, {
      expectedRevision: row.expectedRevision,
      expectedMemoryVersion: row.expectedMemoryVersion,
      expectedSchemaVersion: row.expectedSchemaVersion,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message.slice(0, 1_000) : "기준 버전과 현재 버전이 다릅니다.";
    await getD1().prepare(
      `UPDATE memory_mutation_proposals
       SET status = 'conflicted', conflict_reason = ?, resolved_at = ?
       WHERE id = ? AND automation_id = ? AND status = 'pending'`,
    ).bind(reason, now, row.id, automationId).run();
    throw error;
  }
  return { automationRow, proposal: mapMemoryMutationProposal(row) };
}

function mutationStatements(input: {
  d1: D1Database;
  automationRow: typeof automations.$inferSelect;
  proposal: MemoryMutationProposal;
  before: MemoryRecord[];
  after: MemoryRecord[];
  schemaVersion: number;
  domainDefinitionVersion: number;
  actor: RequestActor;
  now: string;
  additionalEventIds?: string[];
}) {
  const beforeById = new Map(input.before.map((record) => [record.id, record]));
  const afterById = new Map(input.after.map((record) => [record.id, record]));
  const statements: D1PreparedStatement[] = [];
  const recordEventIds: string[] = [];
  for (const before of input.before) {
    if (!afterById.has(before.id)) {
      statements.push(input.d1.prepare(
        "DELETE FROM memory_records WHERE id = ? AND automation_id = ?",
      ).bind(before.id, input.automationRow.id));
    }
  }
  for (const after of input.after) {
    statements.push(beforeById.has(after.id)
      ? updateRecordStatement(input.d1, after)
      : insertRecordStatement(input.d1, after));
  }
  const changedIds = new Set([
    ...input.before.filter((record) => !sameRecord(record, afterById.get(record.id))).map((record) => record.id),
    ...input.after.filter((record) => !sameRecord(record, beforeById.get(record.id))).map((record) => record.id),
  ]);
  for (const id of changedIds) {
    const before = beforeById.get(id);
    const after = afterById.get(id);
    const requested = input.proposal.operations.find((operation) => operation.recordId === id)
      ?? input.proposal.operations.find((operation) => operation.operation === "create" && !before);
    const eventType = input.proposal.proposalType === "schema_migration"
      ? "schema_migration"
      : before && after
        ? requested?.operation === "restore" ? "restore" : requested?.operation === "replace" ? "replace" : "patch"
        : after
          ? "create"
          : "remove";
    const eventId = kernelId("memory-event");
    recordEventIds.push(eventId);
    statements.push(input.d1.prepare(
      `INSERT INTO memory_record_events (
        id, automation_id, memory_record_id, proposal_id, event_type,
        before_json, after_json, schema_version, source, actor_id, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(
      eventId,
      input.automationRow.id,
      id,
      input.proposal.id,
      eventType,
      before ? JSON.stringify(before) : null,
      after ? JSON.stringify(after) : null,
      input.schemaVersion,
      input.proposal.source,
      input.actor.ownerId,
      input.now,
    ));
  }
  const nextMemoryVersion = input.automationRow.memoryVersion + 1;
  const userUpdateId = kernelId("user-update");
  const action = input.proposal.source === "result_suggestion"
    ? "approve_proposal"
    : input.proposal.feedback
      ? "feedback"
      : input.proposal.operations.length === 1
        ? input.proposal.operations[0].operation === "create"
          ? "create"
          : input.proposal.operations[0].operation === "remove"
            ? "remove"
            : "patch"
        : "approve_proposal";
  statements.push(
    input.d1.prepare(
      `INSERT INTO memory_snapshots (
        id, automation_id, version, items_json, records_json, schema_version,
        domain_definition_version, created_by_id, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?)`,
    ).bind(
      kernelId("memory-snapshot"),
      input.automationRow.id,
      nextMemoryVersion,
      JSON.stringify(input.after.map(memoryRecordToLegacyItem)),
      JSON.stringify(input.after),
      input.schemaVersion,
      input.domainDefinitionVersion,
      input.actor.ownerId,
      input.now,
    ),
    input.d1.prepare(
      `UPDATE memory_mutation_proposals
       SET status = 'approved', resolved_by_id = ?, resolved_at = ?
       WHERE id = ? AND automation_id = ? AND status = 'applying'`,
    ).bind(
      input.actor.ownerId,
      input.now,
      input.proposal.id,
      input.automationRow.id,
    ),
    input.d1.prepare(
      `INSERT INTO user_updates (
        id, automation_id, run_id, result_item_id, action, value_json,
        memory_event_id, actor_id, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?)`,
    ).bind(
      userUpdateId,
      input.automationRow.id,
      input.proposal.runId ?? null,
      input.proposal.resultItemId ?? null,
      action,
      JSON.stringify({
        proposalId: input.proposal.id,
        summary: input.proposal.preview.summary,
        feedback: input.proposal.feedback ?? null,
        operations: input.proposal.operations,
        source: input.proposal.source,
        runId: input.proposal.runId ?? null,
        resultItemId: input.proposal.resultItemId ?? null,
        evidenceIds: input.proposal.evidenceIds,
      }),
      null,
      input.actor.ownerId,
      input.now,
    ),
    proposalAuditStatement({
      d1: input.d1,
      actor: input.actor,
      automationId: input.automationRow.id,
      proposalId: input.proposal.id,
      eventType: "memory_proposal_approved",
      now: input.now,
      metadata: { proposalType: input.proposal.proposalType },
    }),
  );
  for (const eventId of [...recordEventIds, ...(input.additionalEventIds ?? [])]) {
    statements.push(input.d1.prepare(
      `INSERT INTO user_update_memory_record_events (
        user_update_id, memory_record_event_id, created_at
      ) VALUES (?,?,?)`,
    ).bind(userUpdateId, eventId, input.now));
  }
  return statements;
}

function sameRecord(left?: MemoryRecord, right?: MemoryRecord) {
  return left !== undefined && right !== undefined && JSON.stringify(left) === JSON.stringify(right);
}

async function approveRecordProposal(input: {
  actor: RequestActor;
  automationRow: typeof automations.$inferSelect;
  proposal: MemoryMutationProposal;
}) {
  const kernel = await loadMemoryKernel(input.automationRow);
  const now = new Date().toISOString();
  const reduced = reduceWithDefinition({
    automationRow: input.automationRow,
    records: kernel.memoryRecords,
    operations: input.proposal.operations,
    schema: kernel.memorySchema,
    actorId: input.actor.ownerId,
    now,
    source: input.proposal.source,
    runId: input.proposal.runId,
    validationRules: kernel.domainDefinition.validationRules,
    packRef: kernel.domainDefinition.packRef,
  });
  const d1 = getD1();
  const statements = mutationStatements({
    d1,
    automationRow: input.automationRow,
    proposal: input.proposal,
    before: kernel.memoryRecords,
    after: reduced.records,
    schemaVersion: input.automationRow.memorySchemaVersion,
    domainDefinitionVersion: input.automationRow.domainDefinitionVersion,
    actor: input.actor,
    now,
  });
  statements.push(d1.prepare(
    `UPDATE automations
     SET memory_version = CASE
       WHEN owner_id = ? AND workspace_id = ?
        AND revision = ? AND memory_version = ? AND memory_schema_version = ?
       THEN ? ELSE NULL END,
       revision = revision + 1, updated_at = ?
     WHERE id = ?`,
  ).bind(
    input.actor.ownerId,
    input.actor.workspaceId,
    input.proposal.expectedRevision,
    input.proposal.expectedMemoryVersion,
    input.proposal.expectedSchemaVersion,
    input.automationRow.memoryVersion + 1,
    now,
    input.automationRow.id,
  ));
  await d1.batch(statements);
}

async function approveDomainProposal(input: {
  actor: RequestActor;
  automationRow: typeof automations.$inferSelect;
  proposal: MemoryMutationProposal;
}) {
  const proposed = input.proposal.proposedDomainDefinition;
  if (!proposed) throw new AppError("DOMAIN_PROPOSAL_INVALID", "도메인 변경 내용이 없습니다.", 409);
  const kernel = await loadMemoryKernel(input.automationRow);
  const now = new Date().toISOString();
  const nextSchemaVersion = proposed.memorySchemaVersion;
  const schemaChanged = nextSchemaVersion !== input.automationRow.memorySchemaVersion;
  const nextDomainVersion = input.automationRow.domainDefinitionVersion + 1;
  const evidenceQualityIdentity = await createEvidenceQualityPolicyIdentity(
    proposed.evidenceQualityPolicy,
  );
  const declarativePublicationIdentity = await createDeclarativePublicationPolicyIdentity(
    proposed.declarativePublicationPolicy,
  );
  let installedPack: DomainPack;
  try {
    installedPack = resolveDomainPack(proposed.packRef);
  } catch {
    throw new AppError("DOMAIN_PACK_NOT_FOUND", "The exact Domain pack implementation is not installed.", 409);
  }
  if (proposed.declarativePublicationPolicyDigest !== declarativePublicationIdentity.policyDigest
    || proposed.declarativePublicationEvaluatorVersion !== declarativePublicationIdentity.evaluatorVersion) {
    throw new AppError(
      "DECLARATIVE_PUBLICATION_POLICY_IDENTITY_MISMATCH",
      "The proposed publication policy identity does not match its declarative contract.",
      409,
    );
  }
  const nextSchema: MemorySchemaVersion = {
    id: kernelId("memory-schema"),
    automationId: input.automationRow.id,
    version: nextSchemaVersion,
    mode: proposed.memorySchemaMode,
    schema: proposed.memorySchema,
    changeReason: proposed.changeReason,
    previousVersionId: kernel.memorySchema.id,
    createdById: input.actor.ownerId,
    createdAt: now,
  };
  const nextDomain: DomainDefinitionVersion = {
    id: kernelId("domain-definition"),
    automationId: input.automationRow.id,
    version: nextDomainVersion,
    kind: proposed.kind,
    packId: proposed.packId,
    packRef: proposed.packRef,
    name: proposed.name,
    description: proposed.description,
    memorySchemaVersion: nextSchemaVersion,
    reportSchema: proposed.reportSchema,
    memoryUiSchema: proposed.memoryUiSchema,
    promptFragment: proposed.promptFragment,
    dataRequirements: proposed.dataRequirements,
    evidenceRequirements: proposed.evidenceRequirements,
    evidenceQualityPolicy: proposed.evidenceQualityPolicy,
    evidenceQualityPolicyDigest: evidenceQualityIdentity.policyDigest,
    evidenceQualityEvaluatorVersion: evidenceQualityIdentity.evaluatorVersion,
    declarativePublicationPolicy: declarativePublicationIdentity.policy,
    declarativePublicationPolicyDigest: declarativePublicationIdentity.policyDigest,
    declarativePublicationEvaluatorVersion: declarativePublicationIdentity.evaluatorVersion,
    publicationEvaluatorAuthority: publicationEvaluatorAuthorityForPack(installedPack),
    validationRules: proposed.validationRules,
    feedbackMappings: proposed.feedbackMappings,
    previousVersionId: kernel.domainDefinition.id,
    createdById: input.actor.ownerId,
    createdAt: now,
  };
  const reduced = reduceWithDefinition({
    automationRow: { ...input.automationRow, domainPackId: proposed.packId },
    records: kernel.memoryRecords,
    operations: input.proposal.operations,
    schema: kernel.memorySchema,
    schemaVersion: nextSchemaVersion,
    schemaJson: proposed.memorySchema,
    actorId: input.actor.ownerId,
    now,
    source: "user",
    validationRules: proposed.validationRules,
    packRef: proposed.packRef,
  });
  const records = schemaChanged
    ? reduced.records.map((record) => ({
        ...record,
        schemaVersion: nextSchemaVersion,
        updatedBy: "user" as const,
        updatedById: input.actor.ownerId,
        updatedAt: now,
      }))
    : reduced.records;
  const d1 = getD1();
  // Every immutable DomainDefinition version needs a matching immutable snapshot,
  // even when its policy-only approval leaves the record bytes unchanged.
  const changesMemory = true;
  const domainEventId = kernelId("memory-event");
  const statements = changesMemory
    ? mutationStatements({
        d1,
        automationRow: input.automationRow,
        proposal: input.proposal,
        before: kernel.memoryRecords,
        after: records,
        schemaVersion: nextSchemaVersion,
        domainDefinitionVersion: nextDomainVersion,
        actor: input.actor,
        now,
        additionalEventIds: [domainEventId],
      })
    : [];
  const definitionStatements: D1PreparedStatement[] = [];
  if (schemaChanged) {
    definitionStatements.push(d1.prepare(
      `INSERT INTO memory_schema_versions (
        id, automation_id, version, mode, schema_json, change_reason,
        previous_version_id, created_by_id, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?)`,
    ).bind(
      nextSchema.id,
      nextSchema.automationId,
      nextSchema.version,
      nextSchema.mode,
      nextSchema.schema ? JSON.stringify(nextSchema.schema) : null,
      nextSchema.changeReason ?? null,
      nextSchema.previousVersionId ?? null,
      nextSchema.createdById,
      nextSchema.createdAt,
    ));
  }
  definitionStatements.push(
    d1.prepare(
      `INSERT INTO domain_definition_versions (
        id, automation_id, version, kind, pack_id, pack_version,
        pack_contract_version, pack_implementation_digest, name, description,
        memory_schema_version, report_schema_json, memory_ui_schema_json, prompt_fragment,
        data_requirements_json, evidence_requirements_json, evidence_quality_policy_json,
        evidence_quality_policy_digest, evidence_quality_evaluator_version,
        declarative_publication_policy_json, declarative_publication_policy_digest,
        declarative_publication_evaluator_version, publication_evaluator_authority_json,
        validation_rules_json,
        feedback_mappings_json, previous_version_id, created_by_id, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(
      nextDomain.id,
      nextDomain.automationId,
      nextDomain.version,
      nextDomain.kind,
      nextDomain.packId,
      nextDomain.packRef.version,
      nextDomain.packRef.contractVersion,
      nextDomain.packRef.implementationDigest,
      nextDomain.name,
      nextDomain.description,
      nextDomain.memorySchemaVersion,
      nextDomain.reportSchema ? JSON.stringify(nextDomain.reportSchema) : null,
      JSON.stringify(nextDomain.memoryUiSchema),
      nextDomain.promptFragment ?? null,
      JSON.stringify(nextDomain.dataRequirements),
      JSON.stringify(nextDomain.evidenceRequirements),
      JSON.stringify(nextDomain.evidenceQualityPolicy),
      nextDomain.evidenceQualityPolicyDigest,
      nextDomain.evidenceQualityEvaluatorVersion,
      JSON.stringify(nextDomain.declarativePublicationPolicy),
      nextDomain.declarativePublicationPolicyDigest,
      nextDomain.declarativePublicationEvaluatorVersion,
      JSON.stringify(nextDomain.publicationEvaluatorAuthority),
      JSON.stringify(nextDomain.validationRules),
      JSON.stringify(nextDomain.feedbackMappings),
      nextDomain.previousVersionId ?? null,
      nextDomain.createdById,
      nextDomain.createdAt,
    ),
    d1.prepare(
      `INSERT INTO memory_record_events (
        id, automation_id, memory_record_id, proposal_id, event_type,
        before_json, after_json, schema_version, source, actor_id, created_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(
      domainEventId,
      input.automationRow.id,
      null,
      input.proposal.id,
      "domain_change",
      null,
      null,
      nextSchemaVersion,
      "user",
      input.actor.ownerId,
      now,
    ),
  );
  statements.unshift(...definitionStatements);
  if (!changesMemory) {
    const userUpdateId = kernelId("user-update");
    statements.push(
      d1.prepare(
        `UPDATE memory_mutation_proposals
         SET status = 'approved', resolved_by_id = ?, resolved_at = ?
         WHERE id = ? AND automation_id = ? AND status = 'applying'`,
      ).bind(input.actor.ownerId, now, input.proposal.id, input.automationRow.id),
      d1.prepare(
        `INSERT INTO user_updates (
          id, automation_id, run_id, result_item_id, action, value_json,
          memory_event_id, actor_id, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?)`,
      ).bind(
        userUpdateId,
        input.automationRow.id,
        input.proposal.runId ?? null,
        input.proposal.resultItemId ?? null,
        "approve_proposal",
        JSON.stringify({
          proposalId: input.proposal.id,
          summary: input.proposal.preview.summary,
          operations: input.proposal.operations,
          source: input.proposal.source,
        }),
        null,
        input.actor.ownerId,
        now,
      ),
      d1.prepare(
        `INSERT INTO user_update_memory_record_events (
          user_update_id, memory_record_event_id, created_at
        ) VALUES (?,?,?)`,
      ).bind(userUpdateId, domainEventId, now),
      proposalAuditStatement({
        d1,
        actor: input.actor,
        automationId: input.automationRow.id,
        proposalId: input.proposal.id,
        eventType: "memory_proposal_approved",
        now,
        metadata: { proposalType: input.proposal.proposalType },
      }),
    );
  }
  statements.push(d1.prepare(
    `UPDATE automations SET
      domain_pack_id = ?, domain_definition_version = ?, memory_schema_version = ?,
      memory_version = CASE
        WHEN owner_id = ? AND workspace_id = ?
         AND revision = ? AND memory_version = ? AND memory_schema_version = ?
        THEN ? ELSE NULL END,
      revision = revision + 1, updated_at = ?
     WHERE id = ?`,
  ).bind(
    nextDomain.packId,
    nextDomainVersion,
    nextSchemaVersion,
    input.actor.ownerId,
    input.actor.workspaceId,
    input.proposal.expectedRevision,
    input.proposal.expectedMemoryVersion,
    input.proposal.expectedSchemaVersion,
    input.automationRow.memoryVersion + (changesMemory ? 1 : 0),
    now,
    input.automationRow.id,
  ));
  await d1.batch(statements);
}

export async function approveMemoryMutation(
  actor: RequestActor,
  automationId: string,
  proposalId: string,
) {
  const current = await pendingProposal(actor, automationId, proposalId);
  let claim;
  try {
    claim = await getD1().prepare(
      `UPDATE memory_mutation_proposals SET status = 'applying'
       WHERE id = ? AND automation_id = ? AND status = 'pending'`,
    ).bind(proposalId, automationId).run();
  } catch {
    throw new AppError("MEMORY_MUTATION_IN_PROGRESS", "이 자동화에는 이미 적용 중인 메모리 변경이 있습니다.", 409, true);
  }
  if (!claim.meta.changes) {
    throw new AppError("MEMORY_PROPOSAL_RESOLVED", "이미 처리 중이거나 완료된 메모리 변경 제안입니다.", 409);
  }
  current.proposal.status = "applying";
  try {
    if (current.proposal.proposalType === "records") {
      await approveRecordProposal({ actor, ...current });
    } else {
      await approveDomainProposal({ actor, ...current });
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message.slice(0, 1_000) : "적용 중 충돌이 발생했습니다.";
    await getD1().prepare(
      `UPDATE memory_mutation_proposals
       SET status = 'conflicted', conflict_reason = ?, resolved_at = ?
       WHERE id = ? AND automation_id = ? AND status = 'applying'`,
    ).bind(reason, new Date().toISOString(), proposalId, automationId).run();
    if (error instanceof AppError) throw error;
    throw new AppError("MEMORY_APPROVAL_CONFLICT", reason, 409, true);
  }
  const rows = await getDb().select().from(memoryMutationProposals)
    .where(eq(memoryMutationProposals.id, proposalId)).limit(1);
  return mapMemoryMutationProposal(rows[0]);
}

export async function rejectMemoryMutation(
  actor: RequestActor,
  automationId: string,
  proposalId: string,
) {
  await pendingProposal(actor, automationId, proposalId);
  const now = new Date().toISOString();
  const d1 = getD1();
  const [rejected] = await d1.batch([
    d1.prepare(
      `UPDATE memory_mutation_proposals
       SET status = 'rejected', resolved_by_id = ?, resolved_at = ?
       WHERE id = ? AND automation_id = ? AND status = 'pending'`,
    ).bind(actor.ownerId, now, proposalId, automationId),
    proposalAuditStatement({
      d1,
      actor,
      automationId,
      proposalId,
      eventType: "memory_proposal_rejected",
      now,
    }),
  ]);
  if (!rejected.meta.changes) {
    throw new AppError("MEMORY_PROPOSAL_RESOLVED", "이미 처리 중이거나 완료된 메모리 변경 제안입니다.", 409);
  }
  const rows = await getDb().select().from(memoryMutationProposals)
    .where(eq(memoryMutationProposals.id, proposalId)).limit(1);
  return mapMemoryMutationProposal(rows[0]);
}

async function proposalForRevisionAction(
  actor: RequestActor,
  automationId: string,
  proposalId: string,
) {
  const automationRow = await ownedAutomation(actor, automationId);
  const rows = await getDb().select().from(memoryMutationProposals).where(and(
    eq(memoryMutationProposals.id, proposalId),
    eq(memoryMutationProposals.automationId, automationId),
  )).limit(1);
  const row = rows[0];
  if (!row) throw new AppError("MEMORY_PROPOSAL_NOT_FOUND", "메모리 변경 제안을 찾을 수 없습니다.", 404);
  if (!(row.status === "pending" || row.status === "conflicted" || row.status === "expired")) {
    throw new AppError("MEMORY_PROPOSAL_RESOLVED", "다시 기준을 맞출 수 없는 제안입니다.", 409);
  }
  return { automationRow, row, proposal: mapMemoryMutationProposal(row) };
}

export async function rebaseMemoryMutation(
  actor: RequestActor,
  automationId: string,
  proposalId: string,
) {
  const current = await proposalForRevisionAction(actor, automationId, proposalId);
  const expected = {
    expectedRevision: current.automationRow.revision,
    expectedMemoryVersion: current.automationRow.memoryVersion,
    expectedSchemaVersion: current.automationRow.memorySchemaVersion,
  };
  const proposed = current.proposal.proposedDomainDefinition;
  const exactPackRef = proposed ? exactInstalledDefinitionPackRef(proposed) : undefined;
  const replacement = proposed
    ? await previewDomainChange(actor, automationId, {
        ...expected,
        kind: proposed.kind,
        packId: proposed.packId,
        name: proposed.name,
        description: proposed.description,
        memorySchemaMode: proposed.memorySchemaMode,
        memorySchema: proposed.memorySchema,
        reportSchema: proposed.reportSchema,
        memoryUiSchema: proposed.memoryUiSchema,
        promptFragment: proposed.promptFragment,
        dataRequirements: proposed.dataRequirements,
        evidenceRequirements: proposed.evidenceRequirements,
        evidenceQualityPolicy: proposed.evidenceQualityPolicy,
        declarativePublicationPolicy: proposed.declarativePublicationPolicy,
        validationRules: proposed.validationRules,
        feedbackMappings: proposed.feedbackMappings,
        migrationOperations: current.proposal.operations,
        changeReason: `Rebase: ${proposed.changeReason}`,
      }, {
        exactPackRef,
        preserveDefinitionContract: true,
      })
    : await previewMemoryMutation(actor, automationId, {
        ...expected,
        operations: current.proposal.operations,
        source: current.proposal.source === "system" ? "user" : current.proposal.source,
        runId: current.proposal.runId,
        resultItemId: current.proposal.resultItemId,
      });
  const now = new Date().toISOString();
  const d1 = getD1();
  const [superseded] = await d1.batch([
    d1.prepare(
      `UPDATE memory_mutation_proposals
       SET status = 'superseded', superseded_by = ?, resolved_by_id = ?, resolved_at = ?
       WHERE id = ? AND automation_id = ? AND status IN ('pending','conflicted','expired')`,
    ).bind(replacement.id, actor.ownerId, now, proposalId, automationId),
    proposalAuditStatement({
      d1,
      actor,
      automationId,
      proposalId,
      eventType: "memory_proposal_rebased",
      now,
      metadata: { replacementProposalId: replacement.id },
    }),
  ]);
  if (!superseded.meta.changes) {
    await d1.prepare(
      `UPDATE memory_mutation_proposals SET status = 'superseded', conflict_reason = ?, resolved_at = ?
       WHERE id = ? AND status = 'pending'`,
    ).bind("원본 제안이 동시에 처리되어 rebase가 취소되었습니다.", now, replacement.id).run();
    throw new AppError("MEMORY_PROPOSAL_RESOLVED", "원본 제안이 이미 처리되었습니다.", 409);
  }
  return replacement;
}

export async function supersedeMemoryMutation(
  actor: RequestActor,
  automationId: string,
  proposalId: string,
) {
  await proposalForRevisionAction(actor, automationId, proposalId);
  const now = new Date().toISOString();
  const d1 = getD1();
  const [superseded] = await d1.batch([
    d1.prepare(
      `UPDATE memory_mutation_proposals
       SET status = 'superseded', resolved_by_id = ?, resolved_at = ?
       WHERE id = ? AND automation_id = ? AND status IN ('pending','conflicted','expired')`,
    ).bind(actor.ownerId, now, proposalId, automationId),
    proposalAuditStatement({
      d1,
      actor,
      automationId,
      proposalId,
      eventType: "memory_proposal_superseded",
      now,
    }),
  ]);
  if (!superseded.meta.changes) throw new AppError("MEMORY_PROPOSAL_RESOLVED", "제안이 이미 처리되었습니다.", 409);
  const rows = await getDb().select().from(memoryMutationProposals)
    .where(eq(memoryMutationProposals.id, proposalId)).limit(1);
  return mapMemoryMutationProposal(rows[0]);
}

export async function previewMemoryRestore(
  actor: RequestActor,
  automationId: string,
  input: {
    version: number;
    expectedRevision: number;
    expectedMemoryVersion: number;
    expectedSchemaVersion: number;
  },
) {
  const automationRow = await ownedAutomation(actor, automationId);
  validateExpectedVersions(automationRow, input);
  const sourceRows = await getDb().select().from(memorySnapshots).where(and(
    eq(memorySnapshots.automationId, automationId),
    eq(memorySnapshots.version, input.version),
  )).limit(1);
  if (!sourceRows[0]) throw new AppError("MEMORY_VERSION_NOT_FOUND", "복원할 메모리가 없습니다.", 404);
  const source = mapMemorySnapshot(sourceRows[0]);
  const kernel = await loadMemoryKernel(automationRow);
  const sourceById = new Map(source.records.map((record) => [record.id, record]));
  const currentById = new Map(kernel.memoryRecords.map((record) => [record.id, record]));
  const operations: MemoryMutationOperation[] = [
    ...kernel.memoryRecords
      .filter((record) => !sourceById.has(record.id))
      .map((record): MemoryMutationOperation => ({ operation: "remove", recordId: record.id })),
    ...source.records.map((record): MemoryMutationOperation => currentById.has(record.id)
      ? {
          operation: "restore",
          recordId: record.id,
          namespace: record.namespace,
          recordType: record.recordType,
          key: record.key,
          label: record.label,
          value: record.value,
          managementState: record.managementState,
          managementNote: record.managementNote,
          priority: record.priority,
          tags: record.tags,
        }
      : {
          operation: "create",
          recordId: record.id,
          namespace: record.namespace,
          recordType: record.recordType,
          key: record.key,
          label: record.label,
          value: record.value,
          managementState: record.managementState,
          managementNote: record.managementNote,
          priority: record.priority,
          tags: record.tags,
        }),
  ];
  if (
    source.schemaVersion !== automationRow.memorySchemaVersion
    || source.domainDefinitionVersion !== automationRow.domainDefinitionVersion
  ) {
    const [schemaRows, domainRows] = await Promise.all([
      getDb().select().from(memorySchemaVersions).where(and(
        eq(memorySchemaVersions.automationId, automationId),
        eq(memorySchemaVersions.version, source.schemaVersion),
      )).limit(1),
      getDb().select().from(domainDefinitionVersions).where(and(
        eq(domainDefinitionVersions.automationId, automationId),
        eq(domainDefinitionVersions.version, source.domainDefinitionVersion),
      )).limit(1),
    ]);
    if (!schemaRows[0] || !domainRows[0]) {
      throw new AppError("CHECKPOINT_CONTRACT_NOT_FOUND", "과거 메모리의 스키마 또는 도메인 계약을 찾을 수 없습니다.", 409);
    }
    const historicalSchema = mapMemorySchemaVersion(schemaRows[0]);
    const historicalDomain = mapDomainDefinitionVersion(domainRows[0]);
    let installedPack;
    try {
      installedPack = resolveDefinitionPack(historicalDomain);
    } catch {
      throw new AppError("DOMAIN_PACK_NOT_FOUND", "과거 체크포인트에 고정된 Domain pack을 사용할 수 없습니다.", 409);
    }
    if (historicalDomain.packRef.implementationDigest !== "sha256:legacy" && (
      historicalDomain.packRef.version !== installedPack.manifest.version
      || historicalDomain.packRef.contractVersion !== installedPack.manifest.contractVersion
      || historicalDomain.packRef.implementationDigest !== installedPack.manifest.implementationDigest
    )) {
      throw new AppError("DOMAIN_PACK_VERSION_UNAVAILABLE", "과거 체크포인트와 정확히 일치하는 Domain pack 버전이 없습니다.", 409);
    }
    let historicalPublicationContract;
    try {
      historicalPublicationContract = await resolveHistoricalDeclarativePublicationPolicy({
        domainDefinitionVersionId: domainRows[0].id,
        domainDefinitionVersion: domainRows[0].version,
        policy: domainRows[0].declarativePublicationPolicyJson,
        storedPolicyDigest: domainRows[0].declarativePublicationPolicyDigest,
        storedEvaluatorVersion: domainRows[0].declarativePublicationEvaluatorVersion,
      });
      publicationPipelineIdentity(installedPack, historicalPublicationContract.policyRef);
    } catch (error) {
      throw new AppError(
        "DECLARATIVE_PUBLICATION_POLICY_IDENTITY_MISMATCH",
        error instanceof Error
          ? error.message
          : "Historical declarative publication policy identity is unavailable.",
        409,
      );
    }
    return previewDomainChange(actor, automationId, {
      expectedRevision: input.expectedRevision,
      expectedMemoryVersion: input.expectedMemoryVersion,
      expectedSchemaVersion: input.expectedSchemaVersion,
      kind: historicalDomain.kind,
      packId: historicalDomain.packId,
      name: historicalDomain.name,
      description: historicalDomain.description,
      memorySchemaMode: historicalSchema.mode,
      memorySchema: historicalSchema.schema,
      reportSchema: historicalDomain.reportSchema,
      promptFragment: historicalDomain.promptFragment,
      dataRequirements: historicalDomain.dataRequirements,
      evidenceRequirements: historicalDomain.evidenceRequirements,
      evidenceQualityPolicy: historicalDomain.evidenceQualityPolicy,
      declarativePublicationPolicy: historicalPublicationContract.policy,
      validationRules: historicalDomain.validationRules,
      feedbackMappings: historicalDomain.feedbackMappings,
      memoryUiSchema: historicalDomain.memoryUiSchema,
      migrationOperations: operations,
      changeReason: `전체 체크포인트 복원: Memory v${source.version} / Domain v${source.domainDefinitionVersion} / Schema v${source.schemaVersion}`,
    }, {
      exactPackRef: historicalDomain.packRef.implementationDigest === "sha256:legacy"
        ? {
            id: installedPack.manifest.id,
            version: installedPack.manifest.version,
            contractVersion: installedPack.manifest.contractVersion,
            implementationDigest: installedPack.manifest.implementationDigest,
          }
        : historicalDomain.packRef,
      preserveDefinitionContract: true,
    });
  }
  return previewMemoryMutation(actor, automationId, {
    expectedRevision: input.expectedRevision,
    expectedMemoryVersion: input.expectedMemoryVersion,
    expectedSchemaVersion: input.expectedSchemaVersion,
    operations,
  });
}

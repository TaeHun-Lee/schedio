import {
  projectMemoryRecords,
  reduceMemory,
  validateSchemaDefinition,
  validateMemoryRecord,
  type ReduceMemoryInput,
  type ReducedMemory,
  type SchemaValidationIssue,
} from "./memoryKernel.ts";
import { portfolioTrackerPack } from "./domainPacks/portfolioTracker.ts";
import { portfolioTrackerPackV1 } from "./domainPacks/portfolioTrackerV1.ts";
import { portfolioTrackerPackV21 } from "./domainPacks/portfolioTrackerV21.ts";
import { portfolioTrackerPackV22 } from "./domainPacks/portfolioTrackerV22.ts";
import { portfolioTrackerPackV23 } from "./domainPacks/portfolioTrackerV23.ts";
import { portfolioTrackerPackV24 } from "./domainPacks/portfolioTrackerV24.ts";
import { portfolioTrackerPackV25 } from "./domainPacks/portfolioTrackerV25.ts";
import { portfolioTrackerPackV26 } from "./domainPacks/portfolioTrackerV26.ts";
import { portfolioTrackerPackV27 } from "./domainPacks/portfolioTrackerV27.ts";
import { itTrendPack } from "./domainPacks/itTrend.ts";
import {
  assertEvidenceQualityPolicy,
  DEFAULT_EVIDENCE_QUALITY_POLICY,
} from "./evidenceQuality.ts";
import {
  createEvidenceAdapterRegistry,
  computeTrustedEvidenceAdapterIdentity,
  assertTrustedEvidenceAdapterReviewedIdentity,
  evidenceAdapterRegistry,
  materializeEvidenceRequirementVersions,
  validateEvidenceRequirements,
  type EvidenceAdapterRegistration,
} from "./evidenceFabric.ts";
import { snapshotStrictJsonData, validateMemoryUiSchema } from "./memoryUiSchema.ts";
import { assertDeclarativePublicationPolicy } from "./declarativePublicationPolicy.ts";
import type { TrustedPublicationEvaluatorRegistration } from "./publicationEvaluator.ts";
import {
  assertTrustedEvidenceProviderReviewedIdentity,
  computeTrustedEvidenceProviderIdentity,
  createTrustedEvidenceProviderRegistryBundle,
  type TrustedEvidenceProviderRegistration,
} from "./trustedEvidenceProviderRegistry.ts";
import { portableSha256 } from "./portableSourceIdentity.ts";
import { isReservedExecutionVariableKey } from "./executionVariables.ts";
import { validateScheduleDefinition } from "./schedule.ts";
import {
  createCalendarProviderRegistryBundle,
  computeTrustedCalendarProviderIdentity,
  formatCalendarProviderRef,
  parseCalendarProviderRef,
  snapshotTrustedCalendarProviderRegistrations,
  type PreparedCalendarProviderBatch,
  type TrustedCalendarProviderRegistration,
} from "./calendarProviderRegistry.ts";
import {
  assertExactSourceGraph,
  canonicalAuthorityJson,
  sourceAuthorityIdentity,
  verifyTrustedPackAuthority,
  type TrustedPackBundleAuthorityDocument,
  type TrustedSourceAuthority,
  type VerifiedTrustedPackAuthority,
} from "./trustedPackAuthority.ts";
import { AppError } from "./server/errors.ts";
import type { FeedbackSubmission } from "@/types/automation";
import type { AdaptedFeedback, FeedbackAdapterContext } from "./feedbackContract";
import type {
  DomainPackDescriptor,
  DomainPackScheduleTemplate,
  EvidenceItem,
  JsonSchema,
  JsonValue,
  MemoryMutationOperation,
  MemoryRecord,
  PackPublicationEvaluatorRef,
} from "@/types/domain";

export interface DomainPack extends DomainPackDescriptor {
  validateRecord?: (record: MemoryRecord, schema?: JsonSchema) => SchemaValidationIssue[];
  reduceMemory?: (input: ReduceMemoryInput) => ReducedMemory;
  projectMemory?: (records: MemoryRecord[]) => string;
  collectInput?: (input: {
    variables: Record<string, string>;
    capturedAt: string;
  }) => Promise<EvidenceItem[]>;
  feedbackAdapter?: (input: {
    feedback: FeedbackSubmission;
    context: FeedbackAdapterContext;
  }) => AdaptedFeedback;
  /** Trusted server implementation; descriptors expose only publicationEvaluatorRef. */
  publicationEvaluator?: TrustedPublicationEvaluatorRegistration;
  /** Trusted server implementations; descriptors expose only declarative requirements. */
  evidenceAdapters?: readonly EvidenceAdapterRegistration[];
  /** Trusted Pack-bound network implementations; descriptors expose exact refs only. */
  evidenceProviders?: readonly TrustedEvidenceProviderRegistration[];
  /** Trusted Pack-owned schedule implementations; descriptors expose exact refs only. */
  calendarProviders?: readonly TrustedCalendarProviderRegistration[];
  /** Internal reviewed authority; never projected through DomainPackDescriptor. */
  trustedBundleAuthority?: TrustedPackBundleAuthorityDocument;
}

export class PublicationEvaluatorBindingError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PublicationEvaluatorError";
    this.code = code;
  }
}

const PUBLICATION_EVALUATOR_KEYS = new Set([
  "id",
  "version",
  "implementationDigest",
  "evaluate",
  "dependencySources",
]);
const REQUIRED_PUBLICATION_EVALUATOR_KEYS = [
  "id",
  "version",
  "implementationDigest",
  "evaluate",
] as const;

function invalidPublicationEvaluatorRegistration(message: string): never {
  throw new PublicationEvaluatorBindingError("PUBLICATION_EVALUATOR_REGISTRATION_INVALID", message);
}

function exactEnumerableDataValues(
  input: unknown,
  label: string,
  allowedKeys?: ReadonlySet<string>,
) {
  if ((typeof input !== "object" && typeof input !== "function") || input === null) {
    invalidPublicationEvaluatorRegistration(`${label} must be an object.`);
  }
  let descriptors: PropertyDescriptorMap;
  try {
    descriptors = Object.getOwnPropertyDescriptors(input);
  } catch {
    invalidPublicationEvaluatorRegistration(`${label} descriptors are unavailable.`);
  }
  const values: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of Reflect.ownKeys(descriptors)) {
    if (typeof key !== "string" || (allowedKeys && !allowedKeys.has(key))) {
      invalidPublicationEvaluatorRegistration(`${label} contains an unsupported property.`);
    }
    const descriptor = descriptors[key];
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
      invalidPublicationEvaluatorRegistration(`${label}.${key} must be an enumerable data property.`);
    }
    values[key] = descriptor.value;
  }
  return values;
}

function snapshotPublicationEvaluatorRegistration(
  input: unknown,
): Readonly<TrustedPublicationEvaluatorRegistration> {
  const values = exactEnumerableDataValues(
    input,
    "Publication evaluator registration",
    PUBLICATION_EVALUATOR_KEYS,
  );
  for (const key of REQUIRED_PUBLICATION_EVALUATOR_KEYS) {
    if (!Object.hasOwn(values, key)) {
      invalidPublicationEvaluatorRegistration(`Publication evaluator registration.${key} is required.`);
    }
  }
  const dependencyValues = values.dependencySources === undefined
    ? undefined
    : exactEnumerableDataValues(
        values.dependencySources,
        "Publication evaluator dependencySources",
      );
  const dependencySources = dependencyValues === undefined
    ? undefined
    : Object.freeze({ ...dependencyValues }) as Readonly<Record<string, (...args: never[]) => unknown>>;
  return Object.freeze({
    id: values.id,
    version: values.version,
    implementationDigest: values.implementationDigest,
    evaluate: values.evaluate,
    ...(dependencySources === undefined ? {} : { dependencySources }),
  }) as Readonly<TrustedPublicationEvaluatorRegistration>;
}

const genericDomainPackDefinition: DomainPack = {
  id: "generic",
  manifest: {
    id: "generic",
    version: "1.0.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:8b9d01f6092c0d401dc48f5a1529d88b3c6de72e57269a632557438973bf2437",
    capabilities: ["validator", "reducer", "projector", "input_adapter"],
  },
  name: "범용 자유형",
  description: "스키마 없이 문자열과 JSON 메모리를 사용하는 기본 도메인입니다.",
  kind: "generic",
  dataRequirements: [],
  evidenceRequirements: [{
    id: "runtime-variables",
    adapterId: "runtime_variables",
    title: "Execution variables",
    required: false,
    trustTier: "primary",
  }],
  evidenceQualityPolicy: DEFAULT_EVIDENCE_QUALITY_POLICY,
  validateRecord: validateMemoryRecord,
  reduceMemory,
  projectMemory: projectMemoryRecords,
  async collectInput({ variables, capturedAt }) {
    return Object.entries(variables).map(([key, value], index) => ({
      id: `runtime-variable-${index + 1}`,
      sourceType: "runtime_variable",
      title: key,
      value,
      capturedAt,
    }));
  },
};

const allowedPackKeys = new Set([
  "id", "name", "description", "kind", "manifest", "memorySchema", "reportSchema", "promptFragment",
  "previousRunContextPolicy",
  "feedbackInputSchema", "memoryUiSchema", "sampleMemoryOperations", "dataRequirements",
  "scheduleTemplates",
  "evidenceRequirements", "evidenceQualityPolicy", "declarativePublicationPolicy", "validateRecord", "reduceMemory",
  "projectMemory", "collectInput", "feedbackAdapter", "publicationEvaluator",
  "publicationEvaluatorRef", "evidenceAdapters",
  "evidenceProviderRefs", "evidenceProviders",
  "calendarProviderRefs", "calendarProviders",
  "trustedBundleAuthority",
]);

function assertPackSurface(pack: DomainPack) {
  if (typeof pack !== "object" || pack === null || Object.getPrototypeOf(pack) !== Object.prototype) {
    throw new Error("Domain pack must be a plain object.");
  }
  if (Object.getOwnPropertySymbols(pack).length) throw new Error("Domain pack cannot contain symbol properties.");
  const descriptors = Object.getOwnPropertyDescriptors(pack);
  const values: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const [key, descriptor] of Object.entries(descriptors)) {
    if (!allowedPackKeys.has(key)) throw new Error(`Domain pack contains an unknown property: ${key}`);
    if (!("value" in descriptor) || !descriptor.enumerable) {
      throw new Error(`Domain pack property must be an enumerable data property: ${key}`);
    }
    values[key] = descriptor.value;
  }
  return values;
}

function deepFreezeJson<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value;
  const stack: object[] = [value];
  const seen = new WeakSet<object>();
  while (stack.length) {
    const current = stack.pop()!;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(current))) {
      if ("value" in descriptor && typeof descriptor.value === "object" && descriptor.value !== null) stack.push(descriptor.value);
    }
    Object.freeze(current);
  }
  return value;
}

function frozenJson<T>(value: T, label: string): T {
  return deepFreezeJson(snapshotStrictJsonData(value, label));
}

function detachedValidatedJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const scheduleTemplateKeys = new Set(["id", "version", "label", "description", "scheduleTriggers"]);
const scheduleTriggerKeys = new Set([
  "label", "scheduleKind", "weekdays", "time", "timezone", "holidayPolicy", "holidays",
  "missedRunPolicy", "contextVariables", "calendarRef", "changeReason",
]);
const scheduleKinds = new Set(["daily", "weekdays", "weekly", "monthly_last_day"]);
const missedRunPolicies = new Set(["skip", "run_once", "catch_up"]);

function assertExactDataObject(value: unknown, keys: Set<string>, label: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error(`${label} must be a plain object.`);
  }
  if (Object.getOwnPropertySymbols(value).length) throw new Error(`${label} cannot contain symbol properties.`);
  for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
    if (!keys.has(key)) throw new Error(`${label} contains an unknown property: ${key}`);
    if (!("value" in descriptor) || !descriptor.enumerable) {
      throw new Error(`${label} properties must be enumerable data properties.`);
    }
  }
}

function boundedText(value: unknown, label: string, maximum: number, pattern?: RegExp) {
  if (typeof value !== "string" || value.length < 1 || value.length > maximum || (pattern && !pattern.test(value))) {
    throw new Error(`${label} is invalid.`);
  }
  return value;
}

function normalizeScheduleTemplateTrigger(
  value: unknown,
  label: string,
  packCalendarRefs: ReadonlySet<string> = new Set(),
) {
  assertExactDataObject(value, scheduleTriggerKeys, label);
  const scheduleKind = boundedText(value.scheduleKind, `${label}.scheduleKind`, 32);
  const holidayPolicy = boundedText(value.holidayPolicy, `${label}.holidayPolicy`, 8);
  const missedRunPolicy = value.missedRunPolicy === undefined
    ? "run_once"
    : boundedText(value.missedRunPolicy, `${label}.missedRunPolicy`, 16);
  if (!scheduleKinds.has(scheduleKind)) throw new Error(`${label}.scheduleKind is unsupported.`);
  if (holidayPolicy !== "run" && holidayPolicy !== "skip") throw new Error(`${label}.holidayPolicy is unsupported.`);
  if (!missedRunPolicies.has(missedRunPolicy)) throw new Error(`${label}.missedRunPolicy is unsupported.`);
  const weekdays = value.weekdays === undefined ? [] : value.weekdays;
  if (!Array.isArray(weekdays) || weekdays.length > 7 || weekdays.some((day) => !Number.isInteger(day) || Number(day) < 0 || Number(day) > 6)) {
    throw new Error(`${label}.weekdays is invalid.`);
  }
  const normalizedWeekdays = [...new Set(weekdays as number[])].sort((left, right) => left - right);
  const holidays = value.holidays === undefined ? [] : value.holidays;
  if (!Array.isArray(holidays) || holidays.length > 366 || holidays.some((item) => typeof item !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(item))) {
    throw new Error(`${label}.holidays is invalid.`);
  }
  const normalizedHolidays = [...new Set(holidays as string[])].sort();
  const contextVariables = value.contextVariables === undefined ? {} : value.contextVariables;
  if (!contextVariables || typeof contextVariables !== "object" || Array.isArray(contextVariables) || Object.getPrototypeOf(contextVariables) !== Object.prototype) {
    throw new Error(`${label}.contextVariables must be a plain JSON object.`);
  }
  const contextEntries = Object.entries(contextVariables);
  if (contextEntries.length > 50) throw new Error(`${label}.contextVariables exceeds 50 entries.`);
  for (const [key, entry] of contextEntries) {
    if (!/^[A-Za-z0-9._-]{1,120}$/.test(key) || isReservedExecutionVariableKey(key)) {
      throw new Error(`${label}.contextVariables contains an invalid key.`);
    }
    const encoded = JSON.stringify(entry);
    if (encoded === undefined || new TextEncoder().encode(encoded).byteLength > 32 * 1024) {
      throw new Error(`${label}.contextVariables contains an oversized JSON value.`);
    }
  }
  const calendarRef = value.calendarRef === undefined
    ? undefined
    : boundedText(value.calendarRef, `${label}.calendarRef`, 320);
  const trigger = {
    label: boundedText(value.label, `${label}.label`, 120),
    scheduleKind: scheduleKind as import("@/types/schedule").ScheduleKind,
    weekdays: normalizedWeekdays,
    time: boundedText(value.time, `${label}.time`, 5),
    timezone: boundedText(value.timezone, `${label}.timezone`, 120),
    holidayPolicy: holidayPolicy as import("@/types/schedule").HolidayPolicy,
    holidays: normalizedHolidays,
    missedRunPolicy: missedRunPolicy as import("@/types/schedule").MissedRunPolicy,
    contextVariables: snapshotStrictJsonData(Object.fromEntries(contextEntries), `${label}.contextVariables`),
    ...(calendarRef === undefined ? {} : { calendarRef }),
    ...(value.changeReason === undefined
      ? {}
      : { changeReason: boundedText(value.changeReason, `${label}.changeReason`, 500) }),
  };
  let exactUnregisteredCalendarRef = false;
  if (calendarRef !== undefined && !packCalendarRefs.has(calendarRef)) {
    try {
      parseCalendarProviderRef(calendarRef);
      exactUnregisteredCalendarRef = true;
    } catch {
      exactUnregisteredCalendarRef = false;
    }
  }
  if (calendarRef !== undefined && (packCalendarRefs.has(calendarRef) || exactUnregisteredCalendarRef)) {
    validateScheduleDefinition({ ...trigger, calendarRef: undefined });
  } else {
    validateScheduleDefinition(trigger);
  }
  return trigger;
}

/** Validates and canonically identities creation-only Pack schedule suggestions. */
export function validateDomainPackScheduleTemplates(
  value: unknown,
  packCalendarRefs: ReadonlySet<string> = new Set(),
): DomainPackScheduleTemplate[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12) {
    throw new Error("Domain pack scheduleTemplates must contain 1 to 12 templates.");
  }
  const strict = snapshotStrictJsonData(value, "Domain pack schedule templates") as unknown[];
  const seen = new Set<string>();
  return strict.map((candidate, index) => {
    const label = `Domain pack scheduleTemplates[${index}]`;
    assertExactDataObject(candidate, scheduleTemplateKeys, label);
    const id = boundedText(candidate.id, `${label}.id`, 64, /^[a-z0-9][a-z0-9._-]*$/);
    if (seen.has(id)) throw new Error(`Domain pack schedule template id is duplicated: ${id}`);
    seen.add(id);
    const version = boundedText(candidate.version, `${label}.version`, 64, /^[A-Za-z0-9][A-Za-z0-9._-]*$/);
    const templateLabel = boundedText(candidate.label, `${label}.label`, 120);
    if (!Array.isArray(candidate.scheduleTriggers) || candidate.scheduleTriggers.length < 1 || candidate.scheduleTriggers.length > 20) {
      throw new Error(`${label}.scheduleTriggers must contain 1 to 20 triggers.`);
    }
    const scheduleTriggers = candidate.scheduleTriggers.map((trigger, triggerIndex) => (
      normalizeScheduleTemplateTrigger(trigger, `${label}.scheduleTriggers[${triggerIndex}]`, packCalendarRefs)
    ));
    const payload = {
      id,
      version,
      label: templateLabel,
      ...(candidate.description === undefined
        ? {}
        : { description: boundedText(candidate.description, `${label}.description`, 500) }),
      scheduleTriggers,
    };
    const templateDigest = `sha256:${portableSha256(canonicalAuthorityJson(payload as unknown as JsonValue))}`;
    return { ...payload, templateDigest };
  });
}

function immutableDomainPack(pack: DomainPack): DomainPack {
  const surface = assertPackSurface(pack);
  if (surface.previousRunContextPolicy !== undefined
    && surface.previousRunContextPolicy !== "summary"
    && surface.previousRunContextPolicy !== "none") {
    throw new Error("Domain pack previousRunContextPolicy must be summary or none.");
  }
  const publicationEvaluator = surface.publicationEvaluator === undefined
    ? undefined
    : snapshotPublicationEvaluatorRegistration(surface.publicationEvaluator);
  const calendarProviders = surface.calendarProviders === undefined
    ? undefined
    : snapshotTrustedCalendarProviderRegistrations(
        surface.calendarProviders as readonly TrustedCalendarProviderRegistration[],
      );
  if (publicationEvaluator && pack.kind !== "predefined") {
    throw new Error("Only a trusted Predefined Domain Pack can register a publication evaluator.");
  }
  if (pack.evidenceAdapters?.length && pack.kind !== "predefined") {
    throw new Error("Only a trusted Predefined Domain Pack can register Evidence adapters.");
  }
  if (pack.evidenceProviders?.length && pack.kind !== "predefined") {
    throw new Error("Only a trusted Predefined Domain Pack can register Evidence providers.");
  }
  if (calendarProviders?.length && surface.kind !== "predefined") {
    throw new Error("Only a trusted Predefined Domain Pack can register calendar providers.");
  }
  if (pack.manifest.capabilities.includes("evaluator") !== Boolean(publicationEvaluator)) {
    throw new Error("Domain pack evaluator capability and trusted registration must match.");
  }
  const publicationEvaluatorRef: PackPublicationEvaluatorRef | undefined = publicationEvaluator
    ? frozenJson({
        id: publicationEvaluator.id,
        version: publicationEvaluator.version,
        implementationDigest: publicationEvaluator.implementationDigest,
        packRef: {
          id: pack.manifest.id,
          version: pack.manifest.version,
          contractVersion: pack.manifest.contractVersion,
          implementationDigest: pack.manifest.implementationDigest,
        },
      }, "Domain pack publication evaluator reference")
    : undefined;
  const evidenceProviderRefs = pack.evidenceProviders?.map((provider) => frozenJson({
    providerId: provider.id,
    version: provider.version,
    implementationDigest: provider.implementationDigest,
    configDigest: provider.configDigest,
    packRef: {
      id: pack.manifest.id,
      version: pack.manifest.version,
      contractVersion: pack.manifest.contractVersion,
      implementationDigest: pack.manifest.implementationDigest,
    },
  }, "Domain pack evidence provider reference"));
  const calendarProviderRefs = calendarProviders?.map((provider) => frozenJson({
    id: provider.id,
    version: provider.version,
    implementationDigest: provider.implementationDigest,
    sourcePackRef: {
      id: pack.manifest.id,
      version: pack.manifest.version,
      contractVersion: pack.manifest.contractVersion,
      implementationDigest: pack.manifest.implementationDigest,
    },
    label: provider.label,
    description: provider.description,
    aliases: [...(provider.aliases ?? [])],
    supportedTimezones: [...provider.supportedTimezones],
    coverage: provider.coverage,
  }, "Domain pack calendar provider reference"));
  const packCalendarRefs = new Set((calendarProviderRefs ?? []).map((provider) => (
    formatCalendarProviderRef(provider)
  )));
  const snapshot: DomainPack = {
    id: pack.id,
    name: pack.name,
    description: pack.description,
    kind: pack.kind,
    manifest: frozenJson(pack.manifest, "Domain pack manifest"),
    memorySchema: pack.memorySchema === undefined ? undefined : frozenJson(pack.memorySchema, "Domain pack memory schema"),
    reportSchema: pack.reportSchema === undefined ? undefined : frozenJson(pack.reportSchema, "Domain pack report schema"),
    promptFragment: pack.promptFragment,
    previousRunContextPolicy: pack.previousRunContextPolicy,
    feedbackInputSchema: pack.feedbackInputSchema === undefined ? undefined : frozenJson(pack.feedbackInputSchema, "Domain pack feedback input schema"),
    memoryUiSchema: pack.memoryUiSchema === undefined ? undefined : frozenJson(pack.memoryUiSchema, "Domain pack memory UI schema"),
    sampleMemoryOperations: pack.sampleMemoryOperations === undefined ? undefined : frozenJson(pack.sampleMemoryOperations, "Domain pack sample operations"),
    scheduleTemplates: pack.scheduleTemplates === undefined
      ? undefined
      : frozenJson(
          validateDomainPackScheduleTemplates(pack.scheduleTemplates, packCalendarRefs),
          "Domain pack schedule templates",
        ),
    dataRequirements: frozenJson(pack.dataRequirements, "Domain pack data requirements"),
    evidenceRequirements: frozenJson(pack.evidenceRequirements, "Domain pack evidence requirements"),
    evidenceQualityPolicy: frozenJson(pack.evidenceQualityPolicy, "Domain pack evidence quality policy"),
    ...(pack.declarativePublicationPolicy === undefined
      ? {}
      : {
          declarativePublicationPolicy: frozenJson(
            pack.declarativePublicationPolicy,
            "Domain pack declarative publication policy",
          ),
        }),
    publicationEvaluatorRef,
    evidenceProviderRefs,
    calendarProviderRefs,
    validateRecord: pack.validateRecord,
    reduceMemory: pack.reduceMemory,
    projectMemory: pack.projectMemory,
    collectInput: pack.collectInput,
    feedbackAdapter: pack.feedbackAdapter,
    publicationEvaluator,
    evidenceAdapters: pack.evidenceAdapters === undefined
      ? undefined
      : Object.freeze(pack.evidenceAdapters.map((registration) => Object.freeze({
          id: registration.id,
          version: registration.version,
          defaultVersion: registration.defaultVersion,
          configSchema: frozenJson(registration.configSchema, "Domain pack Evidence adapter config schema"),
          outputSchema: frozenJson(registration.outputSchema, "Domain pack Evidence adapter output schema"),
          trustPolicy: frozenJson(registration.trustPolicy as unknown as import("@/types/domain").JsonValue, "Domain pack Evidence adapter trust policy") as unknown as typeof registration.trustPolicy,
          inputAuthority: registration.inputAuthority === undefined
            ? undefined
            : frozenJson(
                registration.inputAuthority as unknown as import("@/types/domain").JsonValue,
                "Domain pack Evidence adapter input authority",
              ) as unknown as typeof registration.inputAuthority,
          handler: registration.handler,
          policy: registration.policy === undefined
            ? undefined
            : frozenJson(registration.policy, "Domain pack Evidence adapter policy"),
          validateConfig: registration.validateConfig,
          dependencySources: registration.dependencySources === undefined
            ? undefined
            : Object.freeze({ ...registration.dependencySources }),
        }))),
    evidenceProviders: pack.evidenceProviders === undefined
      ? undefined
      : Object.freeze(pack.evidenceProviders.map((provider) => Object.freeze({
          id: provider.id,
          version: provider.version,
          implementationDigest: provider.implementationDigest,
          configDigest: provider.configDigest,
          secretBinding: provider.secretBinding,
          inputNamespace: provider.inputNamespace,
          publisher: provider.publisher,
          policy: frozenJson(provider.policy, "Domain pack Evidence provider policy"),
          dependencySources: provider.dependencySources === undefined
            ? undefined
            : Object.freeze({ ...provider.dependencySources }),
          acquire: provider.acquire,
        }))),
    calendarProviders,
    trustedBundleAuthority: pack.trustedBundleAuthority === undefined
      ? undefined
      : frozenJson(pack.trustedBundleAuthority, "Trusted Pack bundle authority"),
  };
  return Object.freeze(snapshot);
}

function assertMemoryUiSchema(pack: DomainPack) {
  if (!pack.memoryUiSchema) return;
  const issues = validateMemoryUiSchema(pack.memoryUiSchema);
  if (issues.length) {
    throw new Error(`Domain pack memory UI schema가 올바르지 않습니다: ${pack.id}\n${issues.map((issue) => `${issue.path}: ${issue.message}`).join("\n")}`);
  }
}

const PACK_CAPABILITIES = new Set([
  "validator",
  "reducer",
  "projector",
  "input_adapter",
  "report_schema",
  "feedback_adapter",
  "evaluator",
]);
const SAMPLE_CREATE_KEYS = new Set([
  "operation",
  "recordId",
  "namespace",
  "recordType",
  "key",
  "label",
  "value",
  "managementState",
  "managementNote",
  "priority",
  "tags",
]);

function packContractError(pack: DomainPack, surface: string, messages: readonly string[]): never {
  throw new Error(
    `Domain pack ${surface}가 올바르지 않습니다: ${pack.id}\n${messages.join("\n")}`,
  );
}

function assertPackManifest(pack: DomainPack) {
  const capabilities = pack.manifest?.capabilities;
  if (
    typeof pack.id !== "string"
    || !/^[a-z0-9](?:[a-z0-9._-]{0,118}[a-z0-9])?$/.test(pack.id)
    || pack.manifest?.id !== pack.id
    || typeof pack.manifest.version !== "string"
    || !/^[A-Za-z0-9._-]{1,80}$/.test(pack.manifest.version)
    || pack.manifest.contractVersion !== "1.0"
    || !/^sha256:[a-f0-9]{64}$/.test(pack.manifest.implementationDigest)
    || !Array.isArray(capabilities)
    || capabilities.length > PACK_CAPABILITIES.size
    || capabilities.some((capability) => typeof capability !== "string" || !PACK_CAPABILITIES.has(capability))
    || new Set(capabilities).size !== capabilities.length
    || typeof pack.name !== "string"
    || !pack.name.trim()
    || pack.name.length > 120
    || typeof pack.description !== "string"
    || pack.description.length > 1_000
    || !["generic", "predefined"].includes(pack.kind)
  ) {
    packContractError(pack, "manifest", ["identity, metadata, or capabilities are invalid."]);
  }
}

function assertPackSchema(pack: DomainPack, schema: JsonSchema | undefined, label: string) {
  if (!schema) return;
  const issues = validateSchemaDefinition(schema);
  if (issues.length) {
    packContractError(pack, label, issues.map((issue) => `${issue.path || "/"}: ${issue.message}`));
  }
}

function assertPackTextContracts(pack: DomainPack) {
  if (pack.promptFragment !== undefined && (
    typeof pack.promptFragment !== "string"
    || pack.promptFragment.length > 8_000
  )) {
    packContractError(pack, "prompt fragment", ["promptFragment must be a string of at most 8,000 characters."]);
  }
  if (!Array.isArray(pack.dataRequirements) || pack.dataRequirements.length > 20) {
    packContractError(pack, "data requirements", ["dataRequirements must contain at most 20 strings."]);
  }
  const normalized = new Set<string>();
  for (const [index, requirement] of pack.dataRequirements.entries()) {
    if (typeof requirement !== "string" || !requirement.trim() || requirement.length > 120) {
      packContractError(pack, "data requirements", [`dataRequirements[${index}] must be a 1-120 character string.`]);
    }
    const value = requirement.trim();
    if (value !== requirement || normalized.has(value)) {
      packContractError(pack, "data requirements", [`dataRequirements[${index}] must be canonical and unique.`]);
    }
    normalized.add(value);
  }
}

function assertPackSampleMemory(pack: DomainPack) {
  if (pack.sampleMemoryOperations === undefined) return;
  if (!Array.isArray(pack.sampleMemoryOperations)
    || pack.sampleMemoryOperations.length > 50) {
    packContractError(pack, "sample memory", ["sampleMemoryOperations must contain at most 50 operations."]);
  }
  const recordIds = new Set<string>();
  const recordKeys = new Set<string>();
  for (const [index, operation] of pack.sampleMemoryOperations.entries()) {
    if (!operation || typeof operation !== "object" || Array.isArray(operation)) {
      packContractError(pack, "sample memory", [`sampleMemoryOperations[${index}] must be an object.`]);
    }
    const unknown = Object.keys(operation).filter((key) => !SAMPLE_CREATE_KEYS.has(key));
    if (unknown.length || operation.operation !== "create") {
      packContractError(pack, "sample memory", [
        `sampleMemoryOperations[${index}] must be a supported create operation without unknown fields.`,
      ]);
    }
    for (const [key, maximum] of [
      ["namespace", 120],
      ["recordType", 120],
      ["label", 160],
    ] as const) {
      const value = operation[key];
      if (typeof value !== "string" || !value.trim() || value.length > maximum || value !== value.trim()) {
        packContractError(pack, "sample memory", [
          `sampleMemoryOperations[${index}].${key} must be a canonical 1-${maximum} character string.`,
        ]);
      }
    }
    if (!Object.hasOwn(operation, "value")) {
      packContractError(pack, "sample memory", [`sampleMemoryOperations[${index}].value is required.`]);
    }
    for (const [key, maximum] of [["recordId", 160], ["key", 160]] as const) {
      const value = operation[key];
      if (value !== undefined && (
        typeof value !== "string" || !value.trim() || value.length > maximum || value !== value.trim()
      )) {
        packContractError(pack, "sample memory", [
          `sampleMemoryOperations[${index}].${key} must be a canonical 1-${maximum} character string.`,
        ]);
      }
    }
    if (operation.recordId) {
      if (recordIds.has(operation.recordId)) {
        packContractError(pack, "sample memory", [`sample record ID is duplicated: ${operation.recordId}`]);
      }
      recordIds.add(operation.recordId);
    }
    if (operation.key) {
      const identity = `${operation.namespace}\u0000${operation.recordType}\u0000${operation.key}`.toLocaleLowerCase();
      if (recordKeys.has(identity)) {
        packContractError(pack, "sample memory", [`sample record identity is duplicated: ${operation.key}`]);
      }
      recordKeys.add(identity);
    }
  }
  let sequence = 0;
  try {
    reduceMemory({
      automationId: "domain-pack-contract-validation",
      records: [],
      operations: pack.sampleMemoryOperations as MemoryMutationOperation[],
      schemaVersion: 1,
      schema: pack.memorySchema,
      actorId: "domain-pack-registry",
      now: "1970-01-01T00:00:00.000Z",
      createId: () => `domain-pack-sample-${++sequence}`,
      source: "system",
    });
  } catch (error) {
    packContractError(pack, "sample memory", [
      error instanceof Error ? error.message : "sample memory does not satisfy the generic memory contract.",
    ]);
  }
}

let builtInDomainPackDefinitions: readonly DomainPack[] = [];

function candidateEvidenceRegistry(pack: DomainPack) {
  const candidateRegistrations = [...(pack.evidenceAdapters ?? [])];
  const registrations = new Map<string, EvidenceAdapterRegistration>();
  for (const registration of [
    ...evidenceAdapterRegistry.registrations(),
    ...builtInDomainPackDefinitions.flatMap((definition) => definition.evidenceAdapters ?? []),
    ...candidateRegistrations,
  ]) registrations.set(`${registration.id}\u0000${registration.version}`, registration);
  const ordered = [...registrations.values()].sort((left, right) => (
    left.id.localeCompare(right.id)
    || Number(right.version === right.defaultVersion) - Number(left.version === left.defaultVersion)
    || left.version.localeCompare(right.version)
  ));
  return createEvidenceAdapterRegistry(ordered);
}

/** Validate every declarative surface before any registry-owned map is mutated. */
function assertPackDeclarativeContracts(pack: DomainPack) {
  assertPackManifest(pack);
  assertPackSchema(pack, pack.memorySchema, "memory schema");
  assertPackSchema(pack, pack.reportSchema, "report schema");
  assertPackSchema(pack, pack.feedbackInputSchema, "feedback schema");
  assertMemoryUiSchema(pack);
  assertPackTextContracts(pack);
  assertPackSampleMemory(pack);

  const evidenceIssues = validateEvidenceRequirements(
    pack.evidenceRequirements,
    candidateEvidenceRegistry(pack),
  );
  if (evidenceIssues.length) packContractError(pack, "evidence requirements", evidenceIssues);
  try {
    assertEvidenceQualityPolicy(pack.evidenceQualityPolicy);
  } catch (error) {
    packContractError(pack, "evidence quality policy", [
      error instanceof Error ? error.message : "policy is invalid.",
    ]);
  }
  if (pack.declarativePublicationPolicy !== undefined) {
    try {
      assertDeclarativePublicationPolicy(pack.declarativePublicationPolicy);
    } catch (error) {
      packContractError(pack, "declarative publication policy", [
        error instanceof Error ? error.message : "policy is invalid.",
      ]);
    }
  }

  const trustedActions = pack.memoryUiSchema?.actions.filter((action) => !action.mappingId) ?? [];
  if (trustedActions.length && (!pack.feedbackAdapter || !pack.feedbackInputSchema)) {
    packContractError(pack, "memory UI", [
      "trusted action forms require a trusted feedback adapter and feedback schema.",
    ]);
  }
  if (pack.feedbackInputSchema && trustedActions.some((action) => (
    canonicalAuthorityJson(action.inputSchema as unknown as JsonValue)
      !== canonicalAuthorityJson(pack.feedbackInputSchema as unknown as JsonValue)
  ))) {
    packContractError(pack, "memory UI", [
      "trusted action inputSchema must match the Pack feedbackInputSchema.",
    ]);
  }
}

export const genericDomainPack = immutableDomainPack(genericDomainPackDefinition);
const latestPacks = new Map<string, DomainPack>([[genericDomainPack.id, genericDomainPack]]);

function packIdentity(pack: DomainPack) {
  return `${pack.id}\u0000${pack.manifest.version}\u0000${pack.manifest.contractVersion}\u0000${pack.manifest.implementationDigest}`;
}

const exactPacks = new Map<string, DomainPack>([[packIdentity(genericDomainPack), genericDomainPack]]);

type RegisteredPublicationEvaluator = Readonly<TrustedPublicationEvaluatorRegistration & {
  ref: PackPublicationEvaluatorRef;
}>;

const publicationEvaluators = new Map<string, RegisteredPublicationEvaluator>();
type TrustedRuntimeSourceUnit = (...args: never[]) => unknown;
const initialTrustedAdapterBindings = new WeakMap<TrustedRuntimeSourceUnit, Set<string>>();
const initialTrustedProviderBindings = new WeakMap<TrustedRuntimeSourceUnit, Set<string>>();
const initialTrustedEvaluatorBindings = new WeakMap<TrustedRuntimeSourceUnit, Set<string>>();
const initialTrustedCalendarBindings = new WeakMap<TrustedRuntimeSourceUnit, Set<string>>();
const initialTrustedAdapterAttestations = new Map<string, {
  registration: EvidenceAdapterRegistration;
  authority: VerifiedTrustedPackAuthority;
}>();
const initialTrustedProviderAttestations = new Map<string, {
  registration: TrustedEvidenceProviderRegistration;
  authority: VerifiedTrustedPackAuthority;
}>();
const initialTrustedEvaluatorAttestations = new Map<string, {
  registration: TrustedPublicationEvaluatorRegistration;
  authority: VerifiedTrustedPackAuthority;
}>();
const initialTrustedCalendarAttestations = new Map<string, {
  registration: TrustedCalendarProviderRegistration;
  authority: VerifiedTrustedPackAuthority;
}>();

function trustedRuntimeTuple(
  authority: VerifiedTrustedPackAuthority,
  registration: { id: string; version: string },
) {
  return `${authority.authorityDigest}\u0000${registration.id}\u0000${registration.version}`;
}

function trustedRuntimeBinding(
  authority: VerifiedTrustedPackAuthority,
  registration: { id: string; version: string },
  role: string,
) {
  return `${trustedRuntimeTuple(authority, registration)}\u0000${role}`;
}

function bindInitialSource(
  bindings: WeakMap<TrustedRuntimeSourceUnit, Set<string>>,
  source: TrustedRuntimeSourceUnit,
  key: string,
) {
  const values = bindings.get(source) ?? new Set<string>();
  values.add(key);
  bindings.set(source, values);
}

function bindInitialTrustedAdapterSourceGraph(
  registration: EvidenceAdapterRegistration,
  authority: VerifiedTrustedPackAuthority,
) {
  const tuple = trustedRuntimeTuple(authority, registration);
  if (initialTrustedAdapterAttestations.has(tuple)) return;
  bindInitialSource(
    initialTrustedAdapterBindings,
    registration.handler as TrustedRuntimeSourceUnit,
    trustedRuntimeBinding(authority, registration, "handler"),
  );
  for (const [name, source] of Object.entries(registration.dependencySources ?? {})) {
    bindInitialSource(
      initialTrustedAdapterBindings,
      source,
      trustedRuntimeBinding(authority, registration, `dependency:${name}`),
    );
  }
  initialTrustedAdapterAttestations.set(tuple, { registration, authority });
}

function bindInitialTrustedProviderSourceGraph(
  registration: TrustedEvidenceProviderRegistration,
  authority: VerifiedTrustedPackAuthority,
) {
  const tuple = trustedRuntimeTuple(authority, registration);
  if (initialTrustedProviderAttestations.has(tuple)) return;
  bindInitialSource(
    initialTrustedProviderBindings,
    registration.acquire as TrustedRuntimeSourceUnit,
    trustedRuntimeBinding(authority, registration, "handler"),
  );
  for (const [name, source] of Object.entries(registration.dependencySources ?? {})) {
    bindInitialSource(
      initialTrustedProviderBindings,
      source,
      trustedRuntimeBinding(authority, registration, `dependency:${name}`),
    );
  }
  initialTrustedProviderAttestations.set(tuple, { registration, authority });
}

function bindInitialTrustedEvaluatorSourceGraph(
  registration: TrustedPublicationEvaluatorRegistration,
  authority: VerifiedTrustedPackAuthority,
) {
  const tuple = trustedRuntimeTuple(authority, registration);
  if (initialTrustedEvaluatorAttestations.has(tuple)) return;
  bindInitialSource(
    initialTrustedEvaluatorBindings,
    registration.evaluate as TrustedRuntimeSourceUnit,
    trustedRuntimeBinding(authority, registration, "handler"),
  );
  for (const [name, source] of Object.entries(registration.dependencySources ?? {})) {
    bindInitialSource(
      initialTrustedEvaluatorBindings,
      source,
      trustedRuntimeBinding(authority, registration, `dependency:${name}`),
    );
  }
  initialTrustedEvaluatorAttestations.set(tuple, { registration, authority });
}

function bindInitialTrustedCalendarSourceGraph(
  registration: TrustedCalendarProviderRegistration,
  authority: VerifiedTrustedPackAuthority,
) {
  const tuple = trustedRuntimeTuple(authority, registration);
  if (initialTrustedCalendarAttestations.has(tuple)) return;
  bindInitialSource(
    initialTrustedCalendarBindings,
    registration.adjustOccurrence as TrustedRuntimeSourceUnit,
    trustedRuntimeBinding(authority, registration, "handler"),
  );
  for (const [name, source] of Object.entries(registration.dependencySources ?? {})) {
    bindInitialSource(
      initialTrustedCalendarBindings,
      source,
      trustedRuntimeBinding(authority, registration, `dependency:${name}`),
    );
  }
  initialTrustedCalendarAttestations.set(tuple, { registration, authority });
}

export function hasExactInitialTrustedAdapterSourceGraph(
  registration: EvidenceAdapterRegistration,
  authority: VerifiedTrustedPackAuthority,
) {
  if (!initialTrustedAdapterBindings.get(registration.handler as TrustedRuntimeSourceUnit)?.has(
    trustedRuntimeBinding(authority, registration, "handler"),
  )) return false;
  return Object.entries(registration.dependencySources ?? {}).every(([name, source]) => (
    initialTrustedAdapterBindings.get(source)?.has(
      trustedRuntimeBinding(authority, registration, `dependency:${name}`),
    )
  ));
}

export function hasExactInitialTrustedProviderSourceGraph(
  registration: TrustedEvidenceProviderRegistration,
  authority: VerifiedTrustedPackAuthority,
) {
  if (!initialTrustedProviderBindings.get(registration.acquire as TrustedRuntimeSourceUnit)?.has(
    trustedRuntimeBinding(authority, registration, "handler"),
  )) return false;
  return Object.entries(registration.dependencySources ?? {}).every(([name, source]) => (
    initialTrustedProviderBindings.get(source)?.has(
      trustedRuntimeBinding(authority, registration, `dependency:${name}`),
    )
  ));
}

function hasExactInitialTrustedEvaluatorSourceGraph(
  registration: TrustedPublicationEvaluatorRegistration,
  authority: VerifiedTrustedPackAuthority,
) {
  if (!initialTrustedEvaluatorBindings.get(registration.evaluate as TrustedRuntimeSourceUnit)?.has(
    trustedRuntimeBinding(authority, registration, "handler"),
  )) return false;
  return Object.entries(registration.dependencySources ?? {}).every(([name, source]) => (
    initialTrustedEvaluatorBindings.get(source)?.has(
      trustedRuntimeBinding(authority, registration, `dependency:${name}`),
    )
  ));
}

function hasExactInitialTrustedCalendarSourceGraph(
  registration: TrustedCalendarProviderRegistration,
  authority: VerifiedTrustedPackAuthority,
) {
  if (!initialTrustedCalendarBindings.get(registration.adjustOccurrence as TrustedRuntimeSourceUnit)?.has(
    trustedRuntimeBinding(authority, registration, "handler"),
  )) return false;
  return Object.entries(registration.dependencySources ?? {}).every(([name, source]) => (
    initialTrustedCalendarBindings.get(source)?.has(
      trustedRuntimeBinding(authority, registration, `dependency:${name}`),
    )
  ));
}

const trustedEvidenceProviderRegistryBundle = createTrustedEvidenceProviderRegistryBundle({
  hasInitialExactSourceGraph: hasExactInitialTrustedProviderSourceGraph,
});
export const trustedEvidenceProviderRegistry = trustedEvidenceProviderRegistryBundle.registry;
const trustedEvidenceProviderBootstrap = trustedEvidenceProviderRegistryBundle.bootstrap;
const calendarProviderRegistryBundle = createCalendarProviderRegistryBundle({
  includeCompatibilityProvider: true,
  hasInitialExactSourceGraph: hasExactInitialTrustedCalendarSourceGraph,
  bindInitialExactSourceGraph: bindInitialTrustedCalendarSourceGraph,
});
export const calendarProviderRegistry = calendarProviderRegistryBundle.registry;
const calendarProviderMutation = calendarProviderRegistryBundle.mutation;
const calendarProviderBootstrap = calendarProviderRegistryBundle.bootstrap;

export function canonicalizeCalendarProviderReference(reference: string) {
  ensureDomainRegistryInitialized();
  return calendarProviderRegistry.canonicalReference(reference);
}

export function listCalendarProviderDescriptors() {
  ensureDomainRegistryInitialized();
  return calendarProviderRegistry.descriptors();
}

export function verifyInitialTrustedPackRuntimeSourceAuthorities() {
  ensureDomainRegistryInitialized();
  for (const { registration, authority } of initialTrustedAdapterAttestations.values()) {
    computeTrustedEvidenceAdapterIdentity(registration, authority, false);
  }
  for (const { registration, authority } of initialTrustedProviderAttestations.values()) {
    const reviewed = authority.document.providers.find((entry) => (
      entry.id === registration.id && entry.version === registration.version
    ));
    if (!reviewed) throw new Error("Trusted Evidence provider source authority is missing.");
    const identity = computeTrustedEvidenceProviderIdentity(registration, reviewed.sources);
    if (identity.implementationDigest !== registration.implementationDigest
      || identity.configDigest !== registration.configDigest
      || identity.implementationDigest !== reviewed.implementationDigest
      || identity.configDigest !== reviewed.configDigest) {
      throw new Error("Trusted Evidence provider source authority does not match.");
    }
  }
  for (const { registration, authority } of initialTrustedEvaluatorAttestations.values()) {
    computePublicationEvaluatorIdentity(registration, authority, false);
  }
  for (const { registration, authority } of initialTrustedCalendarAttestations.values()) {
    const reviewed = authority.document.calendars?.find((entry) => (
      entry.id === registration.id && entry.version === registration.version
    ));
    if (!reviewed) throw new Error("Trusted calendar provider source authority is missing.");
    const digest = computeTrustedCalendarProviderIdentity(registration, reviewed.sources);
    if (digest !== registration.implementationDigest || digest !== reviewed.implementationDigest) {
      throw new Error("Trusted calendar provider source authority does not match.");
    }
  }
}

function exactPackRef(pack: DomainPackDescriptor): import("@/types/domain").DomainPackRef {
  return Object.freeze({
    id: pack.manifest.id,
    version: pack.manifest.version,
    contractVersion: pack.manifest.contractVersion,
    implementationDigest: pack.manifest.implementationDigest,
  });
}

function sameEvaluatorRef(left: PackPublicationEvaluatorRef, right: PackPublicationEvaluatorRef) {
  return left.id === right.id
    && left.version === right.version
    && left.implementationDigest === right.implementationDigest
    && packIdentity({ id: left.packRef.id, manifest: left.packRef } as DomainPack)
      === packIdentity({ id: right.packRef.id, manifest: right.packRef } as DomainPack);
}

function assertEvaluatorIdentifier(value: string, label: string) {
  if (!/^[a-z0-9](?:[a-z0-9._-]{0,126}[a-z0-9])?$/.test(value)) {
    throw new PublicationEvaluatorBindingError("PUBLICATION_EVALUATOR_REGISTRATION_INVALID", `${label} is invalid.`);
  }
}

function samePackRef(left: import("@/types/domain").DomainPackRef, right: import("@/types/domain").DomainPackRef) {
  return left.id === right.id
    && left.version === right.version
    && left.contractVersion === right.contractVersion
    && left.implementationDigest === right.implementationDigest;
}

function computePublicationEvaluatorIdentity(
  registration: TrustedPublicationEvaluatorRegistration,
  authority: VerifiedTrustedPackAuthority,
  allowInitialExactObject = false,
) {
  const reviewed = authority.document.evaluator;
  if (!reviewed || reviewed.id !== registration.id || reviewed.version !== registration.version) {
    throw new PublicationEvaluatorBindingError(
      "PUBLICATION_EVALUATOR_AUTHORITY_MISSING",
      "Publication evaluator is not independently reviewed.",
    );
  }
  let sources: ReturnType<typeof assertExactSourceGraph>;
  try {
    sources = assertExactSourceGraph({
      handler: registration.evaluate as (...args: never[]) => unknown,
      dependencies: registration.dependencySources,
      authority: reviewed.sources,
      label: "Publication evaluator",
    });
  } catch (error) {
    if (!(allowInitialExactObject
      && error instanceof AppError
      && error.code === "TRUSTED_SOURCE_IDENTITY_MISMATCH"
      && hasExactInitialTrustedEvaluatorSourceGraph(registration, authority))) throw error;
    sources = publicationEvaluatorSourceGraphFromAuthority(registration, reviewed.sources);
  }
  const digest = `sha256:${portableSha256(canonicalAuthorityJson({
    id: registration.id,
    version: registration.version,
    sources,
  } as unknown as JsonValue))}`;
  if (digest !== registration.implementationDigest || digest !== reviewed.implementationDigest) {
    throw new PublicationEvaluatorBindingError(
      "PUBLICATION_EVALUATOR_IDENTITY_MISMATCH",
      "Publication evaluator identity does not match reviewed implementation.",
    );
  }
  return digest;
}

function publicationEvaluatorSourceGraphFromAuthority(
  registration: TrustedPublicationEvaluatorRegistration,
  authority: TrustedSourceAuthority,
) {
  const dependencies = Object.entries(registration.dependencySources ?? {})
    .sort(([left], [right]) => left.localeCompare(right));
  const reviewedDependencies = Object.entries(authority.dependencies)
    .sort(([left], [right]) => left.localeCompare(right));
  if (dependencies.length !== reviewedDependencies.length
    || dependencies.some(([name], index) => name !== reviewedDependencies[index]?.[0])) {
    throw new AppError(
      "TRUSTED_SOURCE_GRAPH_MISMATCH",
      "Publication evaluator dependency graph is not reviewed.",
      400,
    );
  }
  return {
    handler: sourceAuthorityIdentity(authority.handler, "Publication evaluator handler"),
    dependencies: Object.fromEntries(reviewedDependencies.map(([name, variants]) => [
      name,
      sourceAuthorityIdentity(variants, `Publication evaluator dependency ${name}`),
    ])),
  };
}

function assertTrustedPublicationEvaluatorReviewedIdentity(
  registration: TrustedPublicationEvaluatorRegistration,
  authority: VerifiedTrustedPackAuthority,
) {
  const reviewed = authority.document.evaluator;
  if (!reviewed || reviewed.id !== registration.id || reviewed.version !== registration.version) {
    throw new PublicationEvaluatorBindingError(
      "PUBLICATION_EVALUATOR_AUTHORITY_MISSING",
      "Publication evaluator is not independently reviewed.",
    );
  }
  const sources = publicationEvaluatorSourceGraphFromAuthority(registration, reviewed.sources);
  const digest = `sha256:${portableSha256(canonicalAuthorityJson({
    id: registration.id,
    version: registration.version,
    sources,
  } as unknown as JsonValue))}`;
  if (digest !== registration.implementationDigest || digest !== reviewed.implementationDigest) {
    throw new PublicationEvaluatorBindingError(
      "PUBLICATION_EVALUATOR_IDENTITY_MISMATCH",
      "Publication evaluator identity does not match reviewed implementation.",
    );
  }
  return digest;
}

function packContractValue(pack: DomainPack): JsonValue {
  return {
    id: pack.id,
    name: pack.name,
    description: pack.description,
    kind: pack.kind,
    manifest: {
      id: pack.manifest.id,
      version: pack.manifest.version,
      contractVersion: pack.manifest.contractVersion,
      capabilities: pack.manifest.capabilities,
    },
    memorySchema: pack.memorySchema ?? null,
    reportSchema: pack.reportSchema ?? null,
    promptFragment: pack.promptFragment ?? null,
    ...(pack.previousRunContextPolicy === undefined ? {} : {
      previousRunContextPolicy: pack.previousRunContextPolicy,
    }),
    feedbackInputSchema: pack.feedbackInputSchema ?? null,
    memoryUiSchema: pack.memoryUiSchema ?? null,
    sampleMemoryOperations: pack.sampleMemoryOperations ?? null,
    dataRequirements: pack.dataRequirements,
    evidenceRequirements: pack.evidenceRequirements,
    evidenceQualityPolicy: pack.evidenceQualityPolicy,
    declarativePublicationPolicy: pack.declarativePublicationPolicy ?? null,
    ...(pack.calendarProviderRefs === undefined ? {} : {
      calendarProviders: pack.calendarProviderRefs.map(({ sourcePackRef, ...provider }) => {
        void sourcePackRef;
        return provider;
      }),
    }),
  } as unknown as JsonValue;
}

function assertPackBundleAuthority(input: {
  pack: DomainPack;
  authority: VerifiedTrustedPackAuthority;
  adapterDigests: readonly { id: string; version: string; implementationDigest: string }[];
  providerDigests: readonly { id: string; version: string; implementationDigest: string; configDigest: string }[];
  calendarDigests: readonly { id: string; version: string; implementationDigest: string }[];
  evaluatorDigest?: string;
}) {
  const { document } = input.authority;
  if (!samePackRef(document.pack.ref, exactPackRef(input.pack))) {
    throw new Error("Trusted Pack authority does not match the exact Pack reference.");
  }
  const basePack = exactPacks.get(`${document.pack.basePackRef.id}\u0000${document.pack.basePackRef.version}\u0000${document.pack.basePackRef.contractVersion}\u0000${document.pack.basePackRef.implementationDigest}`);
  if (!basePack) throw new Error("Trusted Pack authority base implementation is unavailable.");
  for (const key of document.pack.inheritedImplementationKeys) {
    if (!["validateRecord", "reduceMemory", "projectMemory", "collectInput", "feedbackAdapter"].includes(key)
      || input.pack[key as keyof DomainPack] !== basePack[key as keyof DomainPack]) {
      throw new Error(`Trusted Pack inherited implementation does not match: ${key}`);
    }
  }
  const contractDigest = `sha256:${portableSha256(canonicalAuthorityJson(packContractValue(input.pack)))}`;
  const sortedAdapters = [...input.adapterDigests].sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : left.version < right.version ? -1 : 1);
  const sortedProviders = [...input.providerDigests].sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : left.version < right.version ? -1 : 1);
  const sortedCalendars = [...input.calendarDigests].sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : left.version < right.version ? -1 : 1);
  const bundleContract = {
    contractDigest,
    adapters: sortedAdapters,
    providers: sortedProviders,
    ...(document.calendars === undefined ? {} : { calendars: sortedCalendars }),
    evaluator: input.pack.publicationEvaluator
      ? {
          id: input.pack.publicationEvaluator.id,
          version: input.pack.publicationEvaluator.version,
          implementationDigest: input.evaluatorDigest ?? null,
        }
      : null,
  } as unknown as JsonValue;
  const bundleDigest = `sha256:${portableSha256(canonicalAuthorityJson(bundleContract))}`;
  if (contractDigest !== document.pack.contractDigest
    || bundleDigest !== document.pack.bundleDigest
    || bundleDigest !== input.pack.manifest.implementationDigest) {
    throw new Error(`Trusted Pack bundle identity mismatch (${contractDigest}, ${bundleDigest}).`);
  }
}

function preparePackCapabilities(pack: DomainPack, initialBootstrap = false) {
  const registrations = [...(pack.evidenceAdapters ?? [])];
  const providers = [...(pack.evidenceProviders ?? [])];
  const calendars = pack.calendarProviders ?? Object.freeze([]);
  const authority = pack.trustedBundleAuthority
    ? verifyTrustedPackAuthority(pack.trustedBundleAuthority)
    : undefined;
  if ((providers.length || calendars.length) && !authority) {
    throw new Error("A Pack-bound trusted provider requires independently reviewed bundle authority.");
  }
  let adapterDigests: { id: string; version: string; implementationDigest: string }[] = [];
  let providerDigests: { id: string; version: string; implementationDigest: string; configDigest: string }[] = [];
  let calendarDigests: { id: string; version: string; implementationDigest: string }[] = [];
  let calendarBatch: PreparedCalendarProviderBatch | undefined;
  let evaluatorDigest: string | undefined;
  if (authority) {
    if (authority.document.providers.length !== providers.length
      || authority.document.adapters.length !== registrations.length
      || (authority.document.calendars?.length ?? 0) !== calendars.length
      || authority.document.providers.some((reviewed) => !providers.some((provider) => reviewed.id === provider.id && reviewed.version === provider.version))
      || authority.document.adapters.some((reviewed) => !registrations.some((registration) => reviewed.id === registration.id && reviewed.version === registration.version))
      || authority.document.calendars?.some((reviewed) => !calendars.some((calendar) => reviewed.id === calendar.id && reviewed.version === calendar.version))) {
      throw new Error("Trusted Pack capability graph does not match reviewed authority.");
    }
    if (initialBootstrap) {
      registrations.forEach((registration) => {
        assertTrustedEvidenceAdapterReviewedIdentity(registration, authority);
        bindInitialTrustedAdapterSourceGraph(registration, authority);
      });
    }
    adapterDigests = registrations.map((registration) => ({
      id: registration.id,
      version: registration.version,
      implementationDigest: computeTrustedEvidenceAdapterIdentity(registration, authority, initialBootstrap),
    }));
    if (initialBootstrap) {
      providers.forEach((provider) => {
        assertTrustedEvidenceProviderReviewedIdentity(provider, authority);
        bindInitialTrustedProviderSourceGraph(provider, authority);
      });
    }
    providerDigests = providers.map((provider) => {
      if (initialBootstrap) {
        trustedEvidenceProviderBootstrap.assertIdentity(pack, provider, authority);
      } else {
        trustedEvidenceProviderRegistry.assertIdentity(pack, provider, authority);
      }
      return {
        id: provider.id,
        version: provider.version,
        implementationDigest: provider.implementationDigest,
        configDigest: provider.configDigest,
      };
    });
  }
  if (new Set(providers.map((provider) => `${provider.id}\u0000${provider.version}`)).size !== providers.length) {
    throw new Error("Domain pack contains duplicate Evidence providers.");
  }
  if (pack.publicationEvaluator) {
    if (pack.kind !== "predefined" || !pack.manifest.capabilities.includes("evaluator")) {
      throw new PublicationEvaluatorBindingError(
        "PUBLICATION_EVALUATOR_PACK_BINDING_INVALID",
        "A trusted publication evaluator must bind to an exact Predefined Pack with evaluator capability.",
      );
    }
    assertEvaluatorIdentifier(pack.publicationEvaluator.id, "Publication evaluator id");
    assertEvaluatorIdentifier(pack.publicationEvaluator.version, "Publication evaluator version");
    if (!/^sha256:[a-f0-9]{64}$/.test(pack.publicationEvaluator.implementationDigest)
      || typeof pack.publicationEvaluator.evaluate !== "function") {
      throw new PublicationEvaluatorBindingError(
        "PUBLICATION_EVALUATOR_REGISTRATION_INVALID",
        "Publication evaluator implementation identity or handler is invalid.",
      );
    }
    if (authority && initialBootstrap) {
      assertTrustedPublicationEvaluatorReviewedIdentity(pack.publicationEvaluator, authority);
      bindInitialTrustedEvaluatorSourceGraph(pack.publicationEvaluator, authority);
    }
    evaluatorDigest = authority
      ? computePublicationEvaluatorIdentity(pack.publicationEvaluator, authority, initialBootstrap)
      : pack.publicationEvaluator.implementationDigest;
  } else if (authority?.document.evaluator) {
    throw new PublicationEvaluatorBindingError(
      "PUBLICATION_EVALUATOR_AUTHORITY_MISSING",
      "Reviewed publication evaluator is missing from the Pack.",
    );
  }
  if (authority && calendars.length) {
    calendarBatch = initialBootstrap
      ? calendarProviderBootstrap.assertCanRegister(pack, calendars, authority)
      : calendarProviderMutation.assertCanRegister(pack, calendars, authority);
    calendarDigests = calendarBatch.descriptors.map(({ id, version, implementationDigest }) => ({
      id,
      version,
      implementationDigest,
    }));
  }
  if (authority) {
    assertPackBundleAuthority({
      pack,
      authority,
      adapterDigests,
      providerDigests,
      calendarDigests,
      evaluatorDigest,
    });
    registrations.forEach((registration) => {
      try {
        evidenceAdapterRegistry.resolve(registration.id, registration.version);
        const digest = adapterDigests.find((item) => item.id === registration.id && item.version === registration.version)?.implementationDigest;
        if (!digest || !evidenceAdapterRegistry.matchesTrustedExact(registration, digest)) {
          throw new Error("Existing Evidence adapter identity differs from the reviewed Pack registration.");
        }
      } catch (error) {
        if (error instanceof Error && error.message === "Existing Evidence adapter identity differs from the reviewed Pack registration.") throw error;
        evidenceAdapterRegistry.assertCanRegisterTrusted(registration, authority);
      }
    });
    providers.forEach((provider) => {
      if (initialBootstrap) {
        trustedEvidenceProviderBootstrap.assertCanRegister(pack, provider, authority);
      } else {
        trustedEvidenceProviderRegistry.assertCanRegister(pack, provider, authority);
      }
    });
  } else if (registrations.length) {
    createEvidenceAdapterRegistry([
      ...evidenceAdapterRegistry.registrations(),
      ...registrations,
    ]);
  }
  const providerRegistrationMode = initialBootstrap ? "initial-exact-object" as const : "raw-source" as const;
  if (!pack.publicationEvaluator) {
    return { registrations, providers, calendars, calendarBatch, authority, providerRegistrationMode };
  }
  const key = packIdentity(pack);
  if (publicationEvaluators.has(key)) {
    throw new PublicationEvaluatorBindingError(
      "PUBLICATION_EVALUATOR_DUPLICATE",
      `A publication evaluator is already registered for ${pack.id}@${pack.manifest.version}.`,
    );
  }
  const packRef = exactPackRef(pack);
  const ref: PackPublicationEvaluatorRef = Object.freeze({
    id: pack.publicationEvaluator.id,
    version: pack.publicationEvaluator.version,
    implementationDigest: pack.publicationEvaluator.implementationDigest,
    packRef,
  });
  return {
    registrations,
    providers,
    calendars,
    calendarBatch,
    evaluator: Object.freeze({
      id: pack.publicationEvaluator.id,
      version: pack.publicationEvaluator.version,
      implementationDigest: evaluatorDigest!,
      evaluate: pack.publicationEvaluator.evaluate,
      dependencySources: pack.publicationEvaluator.dependencySources,
      ref,
    }),
    authority,
    providerRegistrationMode,
  };
}

function commitPackCapabilities(pack: DomainPack, prepared: ReturnType<typeof preparePackCapabilities>) {
  const key = packIdentity(pack);
  if (exactPacks.get(key) !== pack) {
    throw new PublicationEvaluatorBindingError(
      "PUBLICATION_EVALUATOR_PACK_BINDING_INVALID",
      "The evaluator owner is not the same immutable exact Domain Pack registered by DomainRegistry.",
    );
  }
  const registeredProviders: TrustedEvidenceProviderRegistration[] = [];
  const registeredAdapters: EvidenceAdapterRegistration[] = [];
  try {
    for (const provider of prepared.providers) {
      if (!prepared.authority) throw new Error("Trusted provider authority is missing at commit.");
      registeredProviders.push(provider);
      if (prepared.providerRegistrationMode === "initial-exact-object") {
        trustedEvidenceProviderBootstrap.register(pack, provider, prepared.authority);
      } else {
        trustedEvidenceProviderRegistry.register(pack, provider, prepared.authority);
      }
    }
    for (const registration of prepared.registrations) {
      let existing = false;
      try {
        evidenceAdapterRegistry.resolve(registration.id, registration.version);
        const digest = prepared.authority
          ? computeTrustedEvidenceAdapterIdentity(registration, prepared.authority)
          : undefined;
        existing = Boolean(digest) && evidenceAdapterRegistry.matchesTrustedExact(registration, digest!);
      } catch { /* registration is not present */ }
      if (!existing) {
        registeredAdapters.push(registration);
        if (prepared.authority) evidenceAdapterRegistry.registerTrusted(registration, prepared.authority);
        else evidenceAdapterRegistry.register(registration);
      }
    }
    if (prepared.calendarBatch) {
      if (!prepared.authority) throw new Error("Trusted calendar authority is missing at commit.");
      calendarProviderMutation.commitPrepared(prepared.calendarBatch);
    }
    if (prepared.evaluator) publicationEvaluators.set(key, prepared.evaluator);
  } catch (error) {
    calendarProviderMutation.unregisterDomainPack(pack);
    [...registeredAdapters].reverse()
      .forEach((registration) => evidenceAdapterRegistry.unregisterExact(registration.id, registration.version));
    [...registeredProviders].reverse()
      .forEach((provider) => trustedEvidenceProviderRegistry.unregister(pack, provider));
    publicationEvaluators.delete(key);
    throw error;
  }
}

export function resolveDomainPackPublicationEvaluator(
  pack: DomainPackDescriptor,
  expectedRef: PackPublicationEvaluatorRef,
) {
  ensureDomainRegistryInitialized();
  const key = `${pack.id}\u0000${pack.manifest.version}\u0000${pack.manifest.contractVersion}\u0000${pack.manifest.implementationDigest}`;
  const registeredPack = exactPacks.get(key);
  if (!registeredPack || registeredPack !== pack) {
    throw new PublicationEvaluatorBindingError(
      "PUBLICATION_EVALUATOR_PACK_BINDING_INVALID",
      "The evaluator descriptor is not the immutable exact Domain Pack registered by DomainRegistry.",
    );
  }
  const evaluator = publicationEvaluators.get(key);
  if (!evaluator) {
    throw new PublicationEvaluatorBindingError(
      "PUBLICATION_EVALUATOR_NOT_FOUND",
      `The exact publication evaluator for ${pack.id}@${pack.manifest.version} is unavailable.`,
    );
  }
  if (!sameEvaluatorRef(evaluator.ref, expectedRef)) {
    throw new PublicationEvaluatorBindingError(
      "PUBLICATION_EVALUATOR_REF_MISMATCH",
      "The configured publication evaluator reference does not match the DomainRegistry-owned registration.",
    );
  }
  return evaluator;
}

let initialDomainRegistryState: "pending" | "initializing" | "ready" = "pending";

export function ensureDomainRegistryInitialized() {
  if (initialDomainRegistryState === "ready") return;
  if (initialDomainRegistryState === "initializing") {
    throw new Error("DomainRegistry initialization re-entry is not allowed.");
  }
  initialDomainRegistryState = "initializing";
  try {
    builtInDomainPackDefinitions = Object.freeze<readonly DomainPack[]>([
      genericDomainPackDefinition,
      portfolioTrackerPackV1,
      portfolioTrackerPack,
      portfolioTrackerPackV21,
      portfolioTrackerPackV22,
      portfolioTrackerPackV23,
      portfolioTrackerPackV24,
      portfolioTrackerPackV25,
      portfolioTrackerPackV26,
      portfolioTrackerPackV27,
      itTrendPack,
    ]);
    const initialDomainPacks = builtInDomainPackDefinitions.map((definition) => (
      definition === genericDomainPackDefinition ? genericDomainPack : immutableDomainPack(definition)
    ));
    for (const pack of initialDomainPacks) assertPackDeclarativeContracts(pack);
    for (const pack of initialDomainPacks) {
      exactPacks.set(packIdentity(pack), pack);
      latestPacks.set(pack.id, pack);
    }
    for (const pack of exactPacks.values()) {
      const prepared = preparePackCapabilities(pack, true);
      commitPackCapabilities(pack, prepared);
    }
    initialDomainRegistryState = "ready";
  } catch (error) {
    initialDomainRegistryState = "pending";
    throw error;
  }
}

export function registerDomainPack(pack: DomainPack) {
  ensureDomainRegistryInitialized();
  const snapshot = immutableDomainPack(pack);
  if (!snapshot.id.trim() || snapshot.id === "generic") {
    throw new Error("도메인 pack ID가 올바르지 않습니다.");
  }
  if (snapshot.manifest.id !== snapshot.id || !/^sha256:[a-f0-9]{64}$/.test(snapshot.manifest.implementationDigest)) {
    throw new Error("Domain pack manifest가 올바르지 않습니다.");
  }
  assertPackDeclarativeContracts(snapshot);
  const prepared = preparePackCapabilities(snapshot);
  if (exactPacks.has(packIdentity(snapshot))) {
    if (snapshot.publicationEvaluator) {
      throw new PublicationEvaluatorBindingError(
        "PUBLICATION_EVALUATOR_DUPLICATE",
        `A publication evaluator is already registered for ${snapshot.id}@${snapshot.manifest.version}.`,
      );
    }
    throw new Error(`Domain pack 구현이 이미 등록되어 있습니다: ${pack.id}`);
  }
  const key = packIdentity(snapshot);
  exactPacks.set(key, snapshot);
  try {
    commitPackCapabilities(snapshot, prepared);
  } catch (error) {
    exactPacks.delete(key);
    publicationEvaluators.delete(key);
    throw error;
  }
  latestPacks.set(snapshot.id, snapshot);
}

export function resolveDomainPack(
  identity: string | import("@/types/domain").DomainPackRef = "generic",
  options?: { allowLegacyFallback?: boolean },
) {
  ensureDomainRegistryInitialized();
  const pack = typeof identity === "string"
    ? latestPacks.get(identity)
    : exactPacks.get(`${identity.id}\u0000${identity.version}\u0000${identity.contractVersion}\u0000${identity.implementationDigest}`);
  if (pack) return pack;
  if (options?.allowLegacyFallback) return genericDomainPack;
  const label = typeof identity === "string" ? identity : `${identity.id}@${identity.version}#${identity.implementationDigest}`;
  throw new Error(`고정된 Domain pack을 찾을 수 없습니다: ${label}`);
}

export function listDomainPacks(): DomainPackDescriptor[] {
  ensureDomainRegistryInitialized();
  return [...latestPacks.values()].map((pack) => detachedValidatedJson({
    id: pack.id,
    name: pack.name,
    description: pack.description,
    kind: pack.kind,
    manifest: { ...pack.manifest, capabilities: [...pack.manifest.capabilities] },
    ...(pack.memorySchema === undefined ? {} : { memorySchema: pack.memorySchema }),
    ...(pack.reportSchema === undefined ? {} : { reportSchema: pack.reportSchema }),
    ...(pack.promptFragment === undefined ? {} : { promptFragment: pack.promptFragment }),
    ...(pack.previousRunContextPolicy === undefined
      ? {}
      : { previousRunContextPolicy: pack.previousRunContextPolicy }),
    ...(pack.feedbackInputSchema === undefined ? {} : { feedbackInputSchema: pack.feedbackInputSchema }),
    ...(pack.memoryUiSchema === undefined ? {} : { memoryUiSchema: pack.memoryUiSchema }),
    ...(pack.sampleMemoryOperations === undefined ? {} : { sampleMemoryOperations: pack.sampleMemoryOperations }),
    ...(pack.scheduleTemplates === undefined ? {} : { scheduleTemplates: pack.scheduleTemplates }),
    dataRequirements: [...pack.dataRequirements],
    evidenceRequirements: pack.kind === "predefined"
      ? materializeEvidenceRequirementVersions(pack.evidenceRequirements)
      : pack.evidenceRequirements,
    evidenceQualityPolicy: pack.evidenceQualityPolicy,
    ...(pack.declarativePublicationPolicy === undefined
      ? {}
      : { declarativePublicationPolicy: pack.declarativePublicationPolicy }),
    ...(pack.publicationEvaluatorRef === undefined ? {} : { publicationEvaluatorRef: pack.publicationEvaluatorRef }),
    ...(pack.evidenceProviderRefs === undefined ? {} : { evidenceProviderRefs: pack.evidenceProviderRefs }),
    ...(pack.calendarProviderRefs === undefined ? {} : { calendarProviderRefs: pack.calendarProviderRefs }),
  }));
}

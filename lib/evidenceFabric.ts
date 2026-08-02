import { validateJsonSchema, validateSchemaDefinition } from "./memoryKernel.ts";
import { AppError } from "./server/errors.ts";
import { portableSha256 } from "./portableSourceIdentity.ts";
import {
  isEvidenceAdapterVersion,
  isEvidenceIdentifier,
} from "./evidenceIdentity.ts";
import {
  ADAPTER_OBSERVATION_VERSION,
  createCollectedAdapterObservation,
  measuredEvidenceDurationMs,
  normalizeEvidenceErrorCode,
  serverMonotonicEvidenceClock,
  type EvidenceObservationClock,
} from "./adapterObservability.ts";
import {
  resolveTrustedServerEvidenceInput,
  type TrustedServerEvidenceInput,
} from "./trustedServerEvidenceInput.ts";
export { createTrustedServerEvidenceInput } from "./trustedServerEvidenceInput.ts";
export type { TrustedServerEvidenceInput } from "./trustedServerEvidenceInput.ts";
import {
  assertExactSourceGraph,
  assertVerifiedTrustedPackAuthority,
  sourceAuthorityIdentity,
  type VerifiedTrustedPackAuthority,
} from "./trustedPackAuthority.ts";
import { hasExactInitialTrustedAdapterSourceGraph } from "./domainRegistry.ts";
import type {
  EvidenceAdapterDescriptor,
  EvidenceAdapterInputAuthority,
  EvidenceAdapterRef,
  EvidenceAdapterTrustPolicy,
  EvidenceItem,
  EvidenceRequirement,
  JsonSchema,
  JsonValue,
} from "@/types/domain";

declare global {
  interface DateConstructor {
    /** Legacy v1 evidence validation accepted the pre-null wire contract. */
    parse(value: string | null): number;
  }
}

const MAX_REQUIREMENTS = 20;
const MAX_ITEMS_PER_REQUIREMENT = 100;
const TRUST_TIERS = ["primary", "trusted", "unverified"] as const;
const IMPLEMENTATION_DIGEST = /^sha256:[a-f0-9]{64}$/u;
const REVIEWED_BUILT_IN_IDENTITY_DIGESTS = new Set([
  "sha256:1e143241bbb39da6ce38df21187b7afaaf4fa114d38478904946f1f34cb0bccb",
  "sha256:79d04238fb6afc645f716a01656919033cba84b9b564e6377a86aebf6acd4210",
  "sha256:c72ddaa14fb5f6fe64c7e6d78030f51920cb9d9a803a674a9e2c127885c4daea",
  "sha256:7bf11936cde0d1883d1191b30eb91f7f8397763fd5ed2de9fca09c87d121a2d3",
]);
const REVIEWED_BUILT_IN_STABLE_METADATA_DIGESTS = new Map([
  [
    "sha256:0ce1b43f63fba42fdec4ff139f1bd8f9e163b51d8de01fdd474ddfe496f85931",
    "sha256:9f3b3ded423cc716169b3877a5fe16da126ed2cb522c716dfa90e96dfed771f2",
  ],
  [
    "sha256:a4008002a269f56308e515912e200c9b67f637826cec6f090aa837574298664b",
    "sha256:49c67ebcc2056539b71932a34555bc58fdb46cb00733ab7581edf402c3b20f04",
  ],
  [
    "sha256:7510885c50804d8ae92f175c332c0cc0a13c1f2f35b2446c85c3f13b53a20cfe",
    "sha256:a842765a893437bf2753e4306b8ae44302157b50ffe87f4d683a5cd80baae7ca",
  ],
  [
    "sha256:11ec07b3391be2f5a7aeaf8ed5958ecda2bdc25a168d33d3273aaf792c18daca",
    "sha256:d88b9fabec3fdd9aa19219f67dd2deb012550514e70b9f3bcb2e767c45fdb21f",
  ],
]);
const RUNTIME_VARIABLE_POLICY = {
  input: "sorted-runtime-variable-entries",
  itemId: "requirement-id-plus-one-based-index",
  sourceType: "runtime_variable",
  sourceRef: "runtime-key",
  publisher: "user/runtime",
  contentHash: "sha256-value-utf8",
} as const;
const PUBLIC_HTTP_POLICY = {
  method: "GET",
  redirect: "manual",
  timeoutMs: 12_000,
  maxResponseBytes: 256 * 1024,
  allowedProtocols: ["https:", "http:"],
  privateNetworkPolicy: "schedio-public-url-v1",
  contentHash: "sha256-response-utf8",
} as const;
const RUNTIME_VARIABLE_V2_POLICY = {
  input: "sorted-runtime-variable-entries",
  itemId: "requirement-id-plus-one-based-index",
  sourceType: "runtime_variable",
  publicationMetadata: "not_applicable",
  contentHash: "sha256-value-utf8",
} as const;
const PUBLIC_HTTP_V2_POLICY = {
  method: "GET",
  redirect: "manual",
  timeoutMs: 12_000,
  maxResponseBytes: 256 * 1024,
  allowedProtocols: ["https:", "http:"],
  privateNetworkPolicy: "schedio-public-url-v1",
  publisherFallback: "unavailable",
  contentHash: "sha256-response-utf8",
  responseRead: "bounded-stream-v1",
} as const;

export interface EvidenceAdapterFailureIdentity {
  adapterId: string;
  adapterVersion: string;
  requirementId: string;
}

const evidenceAdapterFailureIdentities = new WeakMap<object, EvidenceAdapterFailureIdentity>();

function rememberEvidenceAdapterFailure(
  error: unknown,
  identity: EvidenceAdapterFailureIdentity,
) {
  if ((typeof error === "object" && error !== null) || typeof error === "function") {
    evidenceAdapterFailureIdentities.set(error, Object.freeze({ ...identity }));
  }
}

export function evidenceAdapterFailureIdentity(error: unknown) {
  if ((typeof error !== "object" || error === null) && typeof error !== "function") return undefined;
  const identity = evidenceAdapterFailureIdentities.get(error);
  return identity ? { ...identity } : undefined;
}

const EMPTY_CONFIG_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
};

const PUBLIC_HTTP_CONFIG_SCHEMA: JsonSchema = {
  type: "object",
  required: ["url"],
  properties: {
    url: { type: "string", minLength: 8, maxLength: 2_048, pattern: "^https?://" },
    publisher: { type: "string", minLength: 1, maxLength: 160 },
    responseType: { type: "string", enum: ["json", "text"] },
  },
  additionalProperties: false,
};

const EVIDENCE_ITEM_OUTPUT_SCHEMA: JsonSchema = {
  type: "array",
  maxItems: MAX_ITEMS_PER_REQUIREMENT,
  items: {
    type: "object",
    required: [
      "id",
      "requirementId",
      "sourceType",
      "title",
      "value",
      "sourceRef",
      "publisher",
      "trustTier",
      "freshness",
      "fetchStatus",
      "capturedAt",
    ],
    properties: {
      id: { type: "string", minLength: 1, maxLength: 160 },
      requirementId: { type: "string", minLength: 1, maxLength: 80 },
      sourceType: { type: "string", minLength: 1, maxLength: 120 },
      title: { type: "string", minLength: 1, maxLength: 240 },
      value: {},
      sourceRef: { type: "string", minLength: 1, maxLength: 2_048 },
      sourceUrl: { type: "string", minLength: 1, maxLength: 2_048 },
      publisher: { type: "string", minLength: 1, maxLength: 160 },
      publishedAt: { type: "string", minLength: 1, maxLength: 80 },
      contentHash: { type: "string", pattern: "^[a-f0-9]{64}$" },
      trustTier: { type: "string", enum: [...TRUST_TIERS] },
      freshness: { type: "string", enum: ["fresh", "stale", "unknown"] },
      fetchStatus: { type: "string", enum: ["succeeded", "failed", "missing"] },
      errorCode: { type: "string", minLength: 1, maxLength: 120 },
      capturedAt: { type: "string", minLength: 1, maxLength: 80 },
    },
    additionalProperties: true,
  },
};

const CURRENT_EVIDENCE_ITEM_OUTPUT_SCHEMA: JsonSchema = {
  type: "array",
  maxItems: MAX_ITEMS_PER_REQUIREMENT,
  items: {
    type: "object",
    required: [
      "id",
      "requirementId",
      "sourceType",
      "title",
      "value",
      "sourceRef",
      "publisher",
      "publishedAt",
      "trustTier",
      "freshness",
      "fetchStatus",
      "capturedAt",
    ],
    properties: {
      id: { type: "string", minLength: 1, maxLength: 160 },
      requirementId: { type: "string", minLength: 1, maxLength: 80 },
      sourceType: { type: "string", minLength: 1, maxLength: 120 },
      title: { type: "string", minLength: 1, maxLength: 240 },
      value: {},
      sourceRef: { type: "string", minLength: 1, maxLength: 2_048 },
      sourceUrl: { type: "string", minLength: 1, maxLength: 2_048 },
      publisher: { type: ["string", "null"], minLength: 1, maxLength: 160 },
      publishedAt: { type: ["string", "null"], minLength: 1, maxLength: 80 },
      contentHash: { type: "string", pattern: "^[a-f0-9]{64}$" },
      trustTier: { type: "string", enum: [...TRUST_TIERS] },
      freshness: { type: "string", enum: ["fresh", "stale", "unknown"] },
      fetchStatus: { type: "string", enum: ["succeeded", "failed", "missing"] },
      errorCode: { type: "string", minLength: 1, maxLength: 64 },
      capturedAt: { type: "string", minLength: 1, maxLength: 80 },
    },
    additionalProperties: true,
  },
};

export type EvidenceAdapterHandler = (
  requirement: EvidenceRequirement,
  variables: Record<string, string>,
  capturedAt: string,
  serverInput?: TrustedServerEvidenceInput,
) => Promise<EvidenceItem[]>;

type ImplementationSourceUnit = (...args: never[]) => unknown;
const reviewedBuiltInSourceBindings = new WeakMap<ImplementationSourceUnit, Set<string>>();

export interface EvidenceAdapterReviewedIdentity {
  /** Stable public identity emitted for all newly authored refs. */
  publishedImplementationDigest: string;
  /** Reviewed historical/runtime-loader whole-implementation identities. */
  compatibleImplementationDigests: readonly string[];
  sourceDigests: {
    handler: readonly string[];
    validateConfig?: readonly string[];
    dependencies: Readonly<Record<string, readonly string[]>>;
  };
}

export interface EvidenceAdapterRegistration {
  id: string;
  version: string;
  /** Exact version selected for legacy requirements that omit adapterVersion. */
  defaultVersion: string;
  configSchema: JsonSchema;
  outputSchema: JsonSchema;
  trustPolicy: EvidenceAdapterTrustPolicy;
  /** Omission is a legacy compatibility declaration resolved fail-closed. */
  inputAuthority?: EvidenceAdapterInputAuthority;
  handler: EvidenceAdapterHandler;
  policy?: JsonValue;
  validateConfig?: (config: Record<string, JsonValue>) => string[];
  dependencySources?: Readonly<Record<string, ImplementationSourceUnit>>;
  /** Present only for built-ins whose public identity is loader-independent and reviewed. */
  reviewedIdentity?: EvidenceAdapterReviewedIdentity;
}

type EvidenceRequirementIssue = {
  code:
    | "EVIDENCE_REQUIREMENT_INVALID"
    | "EVIDENCE_ADAPTER_UNKNOWN"
    | "EVIDENCE_ADAPTER_VERSION_UNKNOWN"
    | "EVIDENCE_ADAPTER_CONFIG_INVALID"
    | "EVIDENCE_ADAPTER_TRUST_INVALID";
  message: string;
};

function cloneJson<T extends JsonValue>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if ((typeof value !== "object" || value === null) && typeof value !== "function") return value;
  const object = value as object;
  if (seen.has(object)) return value;
  seen.add(object);
  for (const key of Reflect.ownKeys(object)) {
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    if (descriptor && "value" in descriptor) deepFreeze(descriptor.value, seen);
  }
  return Object.freeze(value);
}

const REGISTRATION_KEYS = new Set([
  "id",
  "version",
  "defaultVersion",
  "configSchema",
  "outputSchema",
  "trustPolicy",
  "inputAuthority",
  "handler",
  "policy",
  "validateConfig",
  "dependencySources",
  "reviewedIdentity",
]);
const STANDARD_FUNCTION_KEYS = new Set(["length", "name", "arguments", "caller", "prototype"]);
const ASYNC_FUNCTION_PROTOTYPE = Object.getPrototypeOf(async () => undefined);

function registrationStateError(message: string): never {
  throw new AppError("EVIDENCE_ADAPTER_SOURCE_STATE_INVALID", message, 400);
}

function assertPlainDataRecord(
  value: unknown,
  label: string,
  allowedKeys?: ReadonlySet<string>,
) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    registrationStateError(`${label} must be a plain data record.`);
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    registrationStateError(`${label} must not use an internal-slot or custom-prototype object.`);
  }
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string" || (allowedKeys && !allowedKeys.has(key))) {
      registrationStateError(`${label} contains an unsupported property.`);
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
      registrationStateError(`${label}.${key} must be an enumerable data property.`);
    }
  }
}

function assertStrictJsonValue(value: unknown, label: string, seen = new WeakSet<object>()): void {
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) registrationStateError(`${label} must contain finite JSON numbers.`);
    return;
  }
  if (!value || typeof value !== "object") {
    registrationStateError(`${label} must contain only JSON-compatible data.`);
  }
  if (seen.has(value)) registrationStateError(`${label} must not contain cycles or aliases.`);
  seen.add(value);
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) {
      registrationStateError(`${label} must use plain arrays.`);
    }
    const descriptors = Object.getOwnPropertyDescriptors(value);
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = descriptors[String(index)];
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
        registrationStateError(`${label}[${index}] must be a dense data property.`);
      }
      assertStrictJsonValue(descriptor.value, `${label}[${index}]`, seen);
    }
    for (const key of Reflect.ownKeys(value)) {
      if (key === "length") continue;
      if (typeof key !== "string" || !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length) {
        registrationStateError(`${label} contains an unsupported array property.`);
      }
    }
    seen.delete(value);
    return;
  }
  assertPlainDataRecord(value, label);
  for (const key of Object.keys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    assertStrictJsonValue(descriptor?.value, `${label}.${key}`, seen);
  }
  seen.delete(value);
}

const LEGACY_CALLER_AUTHORITY = deepFreeze<EvidenceAdapterInputAuthority>({ kind: "caller_controlled" });
const LEGACY_PUBLIC_AUTHORITY = deepFreeze<EvidenceAdapterInputAuthority>({ kind: "public_resource" });

function effectiveInputAuthority(registration: EvidenceAdapterRegistration): EvidenceAdapterInputAuthority {
  return registration.inputAuthority
    ?? (registration.trustPolicy.networkAccess === "public_http"
      ? LEGACY_PUBLIC_AUTHORITY
      : LEGACY_CALLER_AUTHORITY);
}


function assertStatelessSourceUnit(source: unknown, label: string): asserts source is ImplementationSourceUnit {
  // Trusted registrations must expose stateless source units. Custom own
  // properties and custom prototypes are neither safely immutable nor part of
  // Function#toString; the accepted primitive name/length identity is included
  // separately in the implementation digest. Lexical closure state is the
  // intentional trusted-code boundary: user-defined domains can select only
  // descriptors/config and can never supply these server-side functions.
  if (typeof source !== "function") registrationStateError(`${label} must be a function.`);
  const prototype = Object.getPrototypeOf(source);
  if (prototype !== Function.prototype && prototype !== ASYNC_FUNCTION_PROTOTYPE) {
    registrationStateError(`${label} must use a standard function prototype.`);
  }
  if (Function.prototype.toString.call(source).includes("[native code]")) {
    registrationStateError(`${label} must expose its implementation source.`);
  }
  const ownKeys = Reflect.ownKeys(source);
  for (const key of ownKeys) {
    if (typeof key !== "string" || !STANDARD_FUNCTION_KEYS.has(key)) {
      registrationStateError(`${label} must not carry custom own-property state.`);
    }
  }
  const sourceFrozen = Object.isFrozen(source);
  const expectedConfigurable = !sourceFrozen;
  const dataDescriptor = (key: "length" | "name" | "arguments" | "caller" | "prototype") => {
    const descriptor = Object.getOwnPropertyDescriptor(source, key);
    if (!descriptor || !("value" in descriptor)) {
      registrationStateError(`${label}.${key} must be a canonical data property.`);
    }
    return descriptor;
  };
  const nameDescriptor = dataDescriptor("name");
  if (
    typeof nameDescriptor.value !== "string"
    || nameDescriptor.writable !== false
    || nameDescriptor.enumerable !== false
    || nameDescriptor.configurable !== expectedConfigurable
  ) {
    registrationStateError(`${label}.name must be a canonical string intrinsic.`);
  }
  const lengthDescriptor = dataDescriptor("length");
  if (
    typeof lengthDescriptor.value !== "number"
    || !Number.isFinite(lengthDescriptor.value)
    || !Number.isInteger(lengthDescriptor.value)
    || Object.is(lengthDescriptor.value, -0)
    || lengthDescriptor.value < 0
    || lengthDescriptor.writable !== false
    || lengthDescriptor.enumerable !== false
    || lengthDescriptor.configurable !== expectedConfigurable
  ) {
    registrationStateError(`${label}.length must be a canonical non-negative integer intrinsic.`);
  }

  const hasArguments = Object.hasOwn(source, "arguments");
  const hasCaller = Object.hasOwn(source, "caller");
  const hasPrototype = Object.hasOwn(source, "prototype");
  if (hasArguments !== hasCaller) {
    registrationStateError(`${label} must use one canonical function-own-property shape.`);
  }
  for (const key of ["arguments", "caller"] as const) {
    if (!Object.hasOwn(source, key)) continue;
    const descriptor = dataDescriptor(key);
    if (
      descriptor.value !== null
      || descriptor.writable !== false
      || descriptor.enumerable !== false
      || descriptor.configurable !== false
    ) {
      registrationStateError(`${label}.${key} must be the canonical null intrinsic.`);
    }
  }
  if (hasPrototype) {
    const descriptor = dataDescriptor("prototype");
    const functionPrototype = descriptor.value;
    const constructorDescriptor = functionPrototype && typeof functionPrototype === "object"
      ? Object.getOwnPropertyDescriptor(functionPrototype, "constructor")
      : undefined;
    if (
      descriptor.writable !== !sourceFrozen
      || descriptor.enumerable !== false
      || descriptor.configurable !== false
      || !functionPrototype
      || typeof functionPrototype !== "object"
      || Object.getPrototypeOf(functionPrototype) !== Object.prototype
      || Object.isFrozen(functionPrototype) !== sourceFrozen
      || Reflect.ownKeys(functionPrototype).length !== 1
      || Reflect.ownKeys(functionPrototype)[0] !== "constructor"
      || !constructorDescriptor
      || !("value" in constructorDescriptor)
      || constructorDescriptor.value !== source
      || constructorDescriptor.writable !== !sourceFrozen
      || constructorDescriptor.enumerable !== false
      || constructorDescriptor.configurable !== !sourceFrozen
    ) {
      registrationStateError(`${label}.prototype must be the canonical constructor-only intrinsic.`);
    }
  }
}

function assertRegistrationStateGraph(registration: EvidenceAdapterRegistration) {
  assertPlainDataRecord(registration, "Evidence adapter registration", REGISTRATION_KEYS);
  assertStrictJsonValue(registration.configSchema, "Evidence adapter configSchema");
  assertStrictJsonValue(registration.outputSchema, "Evidence adapter outputSchema");
  assertStrictJsonValue(registration.trustPolicy, "Evidence adapter trustPolicy");
  if (registration.inputAuthority !== undefined) {
    assertStrictJsonValue(registration.inputAuthority, "Evidence adapter inputAuthority");
  }
  if (registration.policy !== undefined) {
    assertStrictJsonValue(registration.policy, "Evidence adapter policy");
  }
  assertStatelessSourceUnit(registration.handler, "Evidence adapter handler");
  if (registration.validateConfig !== undefined) {
    assertStatelessSourceUnit(registration.validateConfig, "Evidence adapter validateConfig");
  }
  if (registration.dependencySources !== undefined) {
    assertPlainDataRecord(registration.dependencySources, "Evidence adapter dependencySources");
    for (const [name, source] of Object.entries(registration.dependencySources)) {
      assertStatelessSourceUnit(source, `Evidence adapter dependencySources.${name}`);
    }
  }
  if (registration.reviewedIdentity !== undefined) {
    assertStrictJsonValue(
      registration.reviewedIdentity as unknown as JsonValue,
      "Evidence adapter reviewedIdentity",
    );
  }
}

function isJsonObject(value: unknown): value is Record<string, JsonValue> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function canonicalJson(value: JsonValue): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function implementationSource(source: ImplementationSourceUnit) {
  return Function.prototype.toString.call(source);
}

function implementationIntrinsicIdentity(source: ImplementationSourceUnit, label: string) {
  assertStatelessSourceUnit(source, label);
  return {
    name: source.name,
    length: source.length,
    hasArguments: Object.hasOwn(source, "arguments"),
    hasCaller: Object.hasOwn(source, "caller"),
    hasPrototype: Object.hasOwn(source, "prototype"),
  };
}

function implementationIntrinsicShape(source: ImplementationSourceUnit, label: string) {
  const identity = implementationIntrinsicIdentity(source, label);
  return {
    length: identity.length,
    hasArguments: identity.hasArguments,
    hasCaller: identity.hasCaller,
    hasPrototype: identity.hasPrototype,
  };
}

function reviewedSourceBindingKey(reviewed: EvidenceAdapterReviewedIdentity, role: string) {
  return `${reviewed.publishedImplementationDigest}\u0000${role}`;
}

function bindReviewedBuiltInSource(
  source: ImplementationSourceUnit,
  reviewed: EvidenceAdapterReviewedIdentity,
  role: string,
) {
  const bindings = reviewedBuiltInSourceBindings.get(source) ?? new Set<string>();
  bindings.add(reviewedSourceBindingKey(reviewed, role));
  reviewedBuiltInSourceBindings.set(source, bindings);
}

function isBoundReviewedBuiltInSource(
  source: ImplementationSourceUnit | undefined,
  reviewed: EvidenceAdapterReviewedIdentity,
  role: string,
) {
  return Boolean(source && reviewedBuiltInSourceBindings.get(source)?.has(reviewedSourceBindingKey(reviewed, role)));
}

function stableReviewedRegistrationMetadata(registration: EvidenceAdapterRegistration) {
  return canonicalJson({
    id: registration.id,
    version: registration.version,
    defaultVersion: registration.defaultVersion,
    configSchema: registration.configSchema,
    outputSchema: registration.outputSchema,
    trustPolicy: registration.trustPolicy,
    inputAuthority: registration.inputAuthority ?? null,
    policy: registration.policy ?? null,
    handlerIntrinsic: implementationIntrinsicShape(
      registration.handler as ImplementationSourceUnit,
      "Evidence adapter handler",
    ),
    validateConfigIntrinsic: registration.validateConfig
      ? implementationIntrinsicShape(
          registration.validateConfig as ImplementationSourceUnit,
          "Evidence adapter validateConfig",
        )
      : null,
    dependencyIntrinsics: Object.fromEntries(
      Object.entries(registration.dependencySources ?? {})
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([name, source]) => [
          name,
          implementationIntrinsicShape(source, `Evidence adapter dependencySources.${name}`),
        ]),
    ),
    collectorInvariantIntrinsic: implementationIntrinsicShape(
      validateEvidenceItemInvariants as ImplementationSourceUnit,
      "Evidence collector invariant",
    ),
  } as unknown as JsonValue);
}

function assertReviewedStableMetadataIdentity(registration: EvidenceAdapterRegistration) {
  const reviewed = registration.reviewedIdentity;
  if (!reviewed) return;
  const expected = REVIEWED_BUILT_IN_STABLE_METADATA_DIGESTS.get(reviewed.publishedImplementationDigest);
  const actual = `sha256:${portableSha256(stableReviewedRegistrationMetadata(registration))}`;
  if (!expected || actual !== expected) {
    throw new AppError(
      "EVIDENCE_ADAPTER_REVIEWED_IDENTITY_MISMATCH",
      "Evidence adapter stable metadata does not match its reviewed identity.",
      400,
    );
  }
}

function assertRegistration(registration: EvidenceAdapterRegistration) {
  assertRegistrationStateGraph(registration);
  if (!isEvidenceIdentifier(registration.id)) {
    throw new AppError("EVIDENCE_ADAPTER_REGISTRATION_INVALID", "Evidence adapter ID가 올바르지 않습니다.", 400);
  }
  if (!isEvidenceAdapterVersion(registration.version)) {
    throw new AppError("EVIDENCE_ADAPTER_REGISTRATION_INVALID", "Evidence adapter version이 올바르지 않습니다.", 400);
  }
  if (!isEvidenceAdapterVersion(registration.defaultVersion ?? "")) {
    throw new AppError("EVIDENCE_ADAPTER_DEFAULT_INVALID", "Evidence adapter defaultVersion이 필요합니다.", 400);
  }
  if (typeof registration.handler !== "function") {
    throw new AppError("EVIDENCE_ADAPTER_REGISTRATION_INVALID", "Evidence adapter handler가 필요합니다.", 400);
  }
  for (const [label, schema] of [["config", registration.configSchema], ["output", registration.outputSchema]] as const) {
    const issues = validateSchemaDefinition(schema);
    if (issues.length) {
      throw new AppError(
        "EVIDENCE_ADAPTER_REGISTRATION_INVALID",
        `${label} schema가 올바르지 않습니다: ${issues.map((issue) => issue.message).join(" ")}`,
        400,
      );
    }
  }
  const policy = registration.trustPolicy;
  if (
    !policy.description.trim()
    || policy.description.length > 500
    || policy.codePolicy !== "trusted_server_only"
    || !(["none", "public_http"] as string[]).includes(policy.networkAccess)
    || !Array.isArray(policy.allowedTrustTiers)
    || policy.allowedTrustTiers.length === 0
    || new Set(policy.allowedTrustTiers).size !== policy.allowedTrustTiers.length
    || policy.allowedTrustTiers.some((tier) => !(TRUST_TIERS as readonly string[]).includes(tier))
  ) {
    throw new AppError("EVIDENCE_ADAPTER_REGISTRATION_INVALID", "Evidence adapter trust policy가 올바르지 않습니다.", 400);
  }
  if (registration.inputAuthority !== undefined) {
    const authority = registration.inputAuthority;
    const keys = Object.keys(authority).sort();
    const valid = authority.kind === "caller_controlled"
      ? keys.join(",") === "kind" && policy.networkAccess === "none"
      : authority.kind === "public_resource"
        ? keys.join(",") === "kind" && policy.networkAccess === "public_http"
        : authority.kind === "server_owned"
          && keys.join(",") === "kind,namespace,publisher"
          && policy.networkAccess === "none"
          && isEvidenceIdentifier(authority.namespace)
          && typeof authority.publisher === "string"
          && Boolean(authority.publisher.trim())
          && authority.publisher.length <= 160;
    if (!valid) {
      throw new AppError(
        "EVIDENCE_ADAPTER_INPUT_AUTHORITY_INVALID",
        "Evidence adapter input authority is invalid.",
        400,
      );
    }
  }
  if (registration.validateConfig !== undefined && typeof registration.validateConfig !== "function") {
    throw new AppError("EVIDENCE_ADAPTER_REGISTRATION_INVALID", "Evidence adapter config validator가 올바르지 않습니다.", 400);
  }
  if (Object.values(registration.dependencySources ?? {}).some((source) => typeof source !== "function")) {
    throw new AppError("EVIDENCE_ADAPTER_REGISTRATION_INVALID", "Evidence adapter source unit이 올바르지 않습니다.", 400);
  }
  if (registration.reviewedIdentity) assertReviewedRegistrationIdentity(registration);
}

function reviewedSourceDigest(source: ImplementationSourceUnit) {
  return `sha256:${portableSha256(Function.prototype.toString.call(source))}`;
}

function assertReviewedDigestVariants(
  variants: readonly string[] | undefined,
  source: ImplementationSourceUnit | undefined,
  label: string,
  reviewed: EvidenceAdapterReviewedIdentity,
  role: string,
  allowBoundLoaderTransform: boolean,
) {
  if (!source || !variants || variants.length === 0
    || new Set(variants).size !== variants.length
    || variants.some((digest) => !IMPLEMENTATION_DIGEST.test(digest))) {
    throw new AppError(
      "EVIDENCE_ADAPTER_REVIEWED_IDENTITY_INVALID",
      `${label} reviewed source variants are invalid.`,
      400,
    );
  }
  if (!variants.includes(reviewedSourceDigest(source))
    && !(allowBoundLoaderTransform && isBoundReviewedBuiltInSource(source, reviewed, role))) {
    throw new AppError(
      "EVIDENCE_ADAPTER_REVIEWED_SOURCE_MISMATCH",
      `${label} does not match a reviewed source variant.`,
      400,
    );
  }
}

function assertReviewedRegistrationIdentity(
  registration: EvidenceAdapterRegistration,
  allowBoundLoaderTransform = true,
) {
  const reviewed = registration.reviewedIdentity;
  if (!reviewed) return;
  const authorityDigest = `sha256:${portableSha256(canonicalJson(reviewed as unknown as JsonValue))}`;
  if (!REVIEWED_BUILT_IN_IDENTITY_DIGESTS.has(authorityDigest)) {
    throw new AppError(
      "EVIDENCE_ADAPTER_REVIEWED_IDENTITY_UNREVIEWED",
      "Evidence adapter reviewed identity is not an approved built-in authority.",
      400,
    );
  }
  const aliases = reviewed.compatibleImplementationDigests;
  if (!IMPLEMENTATION_DIGEST.test(reviewed.publishedImplementationDigest)
    || !Array.isArray(aliases)
    || aliases.length === 0
    || new Set(aliases).size !== aliases.length
    || aliases.some((digest) => !IMPLEMENTATION_DIGEST.test(digest))
    || !aliases.includes(reviewed.publishedImplementationDigest)) {
    throw new AppError(
      "EVIDENCE_ADAPTER_REVIEWED_IDENTITY_INVALID",
      "Evidence adapter reviewed whole-implementation identities are invalid.",
      400,
    );
  }
  assertReviewedDigestVariants(
    reviewed.sourceDigests.handler,
    registration.handler,
    "Evidence adapter handler",
    reviewed,
    "handler",
    allowBoundLoaderTransform,
  );
  if (Boolean(reviewed.sourceDigests.validateConfig) !== Boolean(registration.validateConfig)) {
    throw new AppError(
      "EVIDENCE_ADAPTER_REVIEWED_SOURCE_GRAPH_MISMATCH",
      "Evidence adapter config validator source graph is not reviewed.",
      400,
    );
  }
  if (registration.validateConfig) {
    assertReviewedDigestVariants(
      reviewed.sourceDigests.validateConfig,
      registration.validateConfig,
      "Evidence adapter config validator",
      reviewed,
      "validateConfig",
      allowBoundLoaderTransform,
    );
  }
  const dependencies = Object.entries(registration.dependencySources ?? {})
    .sort(([left], [right]) => left.localeCompare(right));
  const reviewedDependencies = Object.entries(reviewed.sourceDigests.dependencies)
    .sort(([left], [right]) => left.localeCompare(right));
  if (dependencies.length !== reviewedDependencies.length
    || dependencies.some(([name], index) => name !== reviewedDependencies[index]?.[0])) {
    throw new AppError(
      "EVIDENCE_ADAPTER_REVIEWED_SOURCE_GRAPH_MISMATCH",
      "Evidence adapter dependency source graph is not reviewed.",
      400,
    );
  }
  dependencies.forEach(([name, source], index) => {
    assertReviewedDigestVariants(
      reviewedDependencies[index]?.[1],
      source,
      `Evidence adapter dependency ${name}`,
      reviewed,
      `dependency:${name}`,
      allowBoundLoaderTransform,
    );
  });
  assertReviewedStableMetadataIdentity(registration);
  const currentWholeDigest = `sha256:${portableSha256(
    canonicalEvidenceAdapterImplementationFromRegistration(registration),
  )}`;
  if (!aliases.includes(currentWholeDigest)
    && !(allowBoundLoaderTransform && hasExactReviewedBuiltInSourceGraph(registration))) {
    throw new AppError(
      "EVIDENCE_ADAPTER_REVIEWED_IDENTITY_MISMATCH",
      "Evidence adapter whole implementation does not match a reviewed identity.",
      400,
    );
  }
}

function hasExactReviewedBuiltInSourceGraph(registration: EvidenceAdapterRegistration) {
  const reviewed = registration.reviewedIdentity;
  if (!reviewed
    || !isBoundReviewedBuiltInSource(registration.handler, reviewed, "handler")
    || !isBoundReviewedBuiltInSource(
      validateEvidenceItemInvariants as ImplementationSourceUnit,
      reviewed,
      "collectorInvariant",
    )) return false;
  if (registration.validateConfig
    && !isBoundReviewedBuiltInSource(registration.validateConfig, reviewed, "validateConfig")) return false;
  return Object.entries(registration.dependencySources ?? {}).every(([name, source]) => (
    isBoundReviewedBuiltInSource(source, reviewed, `dependency:${name}`)
  ));
}

function immutableRegistration(registration: EvidenceAdapterRegistration): EvidenceAdapterRegistration {
  // Freeze the trusted source graph as well as the detached registry value. A
  // handler may close over a policy/helper object from that graph, so cloning
  // only the metadata would let executed behavior drift from its digest.
  deepFreeze(registration);
  return deepFreeze({
    ...registration,
    configSchema: cloneJson(registration.configSchema as JsonValue) as JsonSchema,
    outputSchema: cloneJson(registration.outputSchema as JsonValue) as JsonSchema,
    trustPolicy: cloneJson(registration.trustPolicy as unknown as JsonValue) as unknown as EvidenceAdapterTrustPolicy,
    inputAuthority: registration.inputAuthority === undefined
      ? undefined
      : cloneJson(registration.inputAuthority as unknown as JsonValue) as unknown as EvidenceAdapterInputAuthority,
    policy: registration.policy === undefined ? undefined : cloneJson(registration.policy),
    dependencySources: { ...(registration.dependencySources ?? {}) },
  });
}

export function computeTrustedEvidenceAdapterIdentity(
  registration: EvidenceAdapterRegistration,
  authority: VerifiedTrustedPackAuthority,
  allowBoundLoaderTransform = true,
) {
  assertVerifiedTrustedPackAuthority(authority);
  const reviewed = authority.document.adapters.find((entry) => (
    entry.id === registration.id && entry.version === registration.version
  ));
  if (!reviewed) {
    throw new AppError("EVIDENCE_ADAPTER_AUTHORITY_MISSING", "Trusted Evidence adapter is not reviewed.", 400);
  }
  assertRegistration(registration);
  let sources: ReturnType<typeof assertExactSourceGraph>;
  try {
    sources = assertExactSourceGraph({
      handler: registration.handler as ImplementationSourceUnit,
      dependencies: registration.dependencySources,
      authority: reviewed.sources,
      label: "Evidence adapter",
    });
  } catch (error) {
    if (!(allowBoundLoaderTransform
      && error instanceof AppError
      && error.code === "TRUSTED_SOURCE_IDENTITY_MISMATCH"
      && hasExactInitialTrustedAdapterSourceGraph(registration, authority))) throw error;
    sources = trustedAdapterSourceGraphFromAuthority(registration, reviewed.sources);
  }
  const digest = `sha256:${portableSha256(canonicalJson({
    id: registration.id,
    version: registration.version,
    defaultVersion: registration.defaultVersion,
    configSchema: registration.configSchema,
    outputSchema: registration.outputSchema,
    trustPolicy: registration.trustPolicy as unknown as JsonValue,
    inputAuthority: (registration.inputAuthority ?? null) as unknown as JsonValue,
    policy: registration.policy ?? null,
    sources,
  } as unknown as JsonValue))}`;
  if (digest !== reviewed.implementationDigest) {
    throw new AppError("EVIDENCE_ADAPTER_IDENTITY_MISMATCH", "Evidence adapter identity is not reviewed.", 400);
  }
  return digest;
}

function trustedAdapterSourceGraphFromAuthority(
  registration: EvidenceAdapterRegistration,
  sourceAuthority: import("./trustedPackAuthority.ts").TrustedSourceAuthority,
) {
  const dependencies = Object.entries(registration.dependencySources ?? {})
    .sort(([left], [right]) => left.localeCompare(right));
  const reviewedDependencies = Object.entries(sourceAuthority.dependencies)
    .sort(([left], [right]) => left.localeCompare(right));
  if (dependencies.length !== reviewedDependencies.length
    || dependencies.some(([name], index) => name !== reviewedDependencies[index]?.[0])) {
    throw new AppError("TRUSTED_SOURCE_GRAPH_MISMATCH", "Evidence adapter dependency graph is not reviewed.", 400);
  }
  return {
    handler: sourceAuthorityIdentity(sourceAuthority.handler, "Evidence adapter handler"),
    dependencies: Object.fromEntries(reviewedDependencies.map(([name, variants]) => [
      name,
      sourceAuthorityIdentity(variants, `Evidence adapter dependency ${name}`),
    ])),
  };
}

export function assertTrustedEvidenceAdapterReviewedIdentity(
  registration: EvidenceAdapterRegistration,
  authority: VerifiedTrustedPackAuthority,
) {
  assertVerifiedTrustedPackAuthority(authority);
  const reviewed = authority.document.adapters.find((entry) => (
    entry.id === registration.id && entry.version === registration.version
  ));
  if (!reviewed) {
    throw new AppError("EVIDENCE_ADAPTER_AUTHORITY_MISSING", "Trusted Evidence adapter is not reviewed.", 400);
  }
  assertRegistration(registration);
  const sources = trustedAdapterSourceGraphFromAuthority(registration, reviewed.sources);
  const digest = `sha256:${portableSha256(canonicalJson({
    id: registration.id,
    version: registration.version,
    defaultVersion: registration.defaultVersion,
    configSchema: registration.configSchema,
    outputSchema: registration.outputSchema,
    trustPolicy: registration.trustPolicy as unknown as JsonValue,
    inputAuthority: (registration.inputAuthority ?? null) as unknown as JsonValue,
    policy: registration.policy ?? null,
    sources,
  } as unknown as JsonValue))}`;
  if (digest !== reviewed.implementationDigest) {
    throw new AppError("EVIDENCE_ADAPTER_IDENTITY_MISMATCH", "Evidence adapter identity is not reviewed.", 400);
  }
  return digest;
}

export class EvidenceAdapterRegistry {
  readonly #registrations = new Map<string, Map<string, EvidenceAdapterRegistration>>();
  readonly #defaultVersions = new Map<string, string>();
  readonly #legacyDefaultVersions = new Map<string, string>();
  readonly #trustedImplementationDigests = new Map<string, string>();

  register(registration: EvidenceAdapterRegistration) {
    assertRegistration(registration);
    const versions = this.#registrations.get(registration.id) ?? new Map<string, EvidenceAdapterRegistration>();
    if (versions.has(registration.version)) {
      throw new AppError(
        "EVIDENCE_ADAPTER_DUPLICATE",
        `Evidence adapter가 이미 등록되어 있습니다: ${registration.id}@${registration.version}`,
        409,
      );
    }
    const currentDefault = this.#defaultVersions.get(registration.id);
    if (versions.size === 0 && registration.defaultVersion !== registration.version) {
      throw new AppError(
        "EVIDENCE_ADAPTER_DEFAULT_INVALID",
        `Evidence adapter defaultVersion이 등록 version과 일치하지 않습니다: ${registration.id}@${registration.defaultVersion}`,
        400,
      );
    }
    if (currentDefault && registration.defaultVersion !== currentDefault) {
      throw new AppError(
        "EVIDENCE_ADAPTER_DEFAULT_CONFLICT",
        `Evidence adapter defaultVersion이 충돌합니다: ${registration.id}@${registration.defaultVersion}`,
        409,
      );
    }
    versions.set(registration.version, immutableRegistration(registration));
    this.#registrations.set(registration.id, versions);
    if (!currentDefault) {
      this.#defaultVersions.set(registration.id, registration.defaultVersion);
      this.#legacyDefaultVersions.set(registration.id, registration.defaultVersion);
    }
    return this;
  }

  registerTrusted(registration: EvidenceAdapterRegistration, authority: VerifiedTrustedPackAuthority) {
    const implementationDigest = computeTrustedEvidenceAdapterIdentity(registration, authority);
    this.register(registration);
    this.#trustedImplementationDigests.set(`${registration.id}\u0000${registration.version}`, implementationDigest);
    return this;
  }

  assertCanRegisterTrusted(registration: EvidenceAdapterRegistration, authority: VerifiedTrustedPackAuthority) {
    computeTrustedEvidenceAdapterIdentity(registration, authority);
    const versions = this.#registrations.get(registration.id);
    if (versions?.has(registration.version)) {
      throw new AppError("EVIDENCE_ADAPTER_DUPLICATE", "Exact Evidence adapter is already registered.", 409);
    }
  }

  /** Exact trusted reuse hook for a later immutable Pack that pins the same adapter tuple. */
  matchesTrustedExact(registration: EvidenceAdapterRegistration, implementationDigest: string) {
    const existing = this.#registrations.get(registration.id)?.get(registration.version);
    return Boolean(existing)
      && this.#trustedImplementationDigests.get(`${registration.id}\u0000${registration.version}`) === implementationDigest;
  }

  /** DomainRegistry rollback hook; removes only the exact just-added version. */
  unregisterExact(id: string, version: string) {
    const versions = this.#registrations.get(id);
    if (!versions?.delete(version)) return;
    this.#trustedImplementationDigests.delete(`${id}\u0000${version}`);
    if (!versions.size) {
      this.#registrations.delete(id);
      this.#defaultVersions.delete(id);
      this.#legacyDefaultVersions.delete(id);
    }
  }

  setDefaultVersion(id: string, version: string) {
    const versions = this.#registrations.get(id);
    if (!versions?.size) {
      throw new AppError("EVIDENCE_ADAPTER_UNKNOWN", `등록되지 않은 Evidence adapter입니다: ${id}`, 400);
    }
    if (!versions.has(version)) {
      throw new AppError(
        "EVIDENCE_ADAPTER_DEFAULT_INVALID",
        `등록되지 않은 Evidence adapter defaultVersion입니다: ${id}@${version}`,
        400,
      );
    }
    this.#defaultVersions.set(id, version);
    return this;
  }

  resolve(id: string, version?: string) {
    const versions = this.#registrations.get(id);
    if (!versions?.size) {
      throw new AppError("EVIDENCE_ADAPTER_UNKNOWN", `등록되지 않은 Evidence adapter입니다: ${id}`, 400);
    }
    const resolvedVersion = version ?? this.#defaultVersions.get(id);
    if (!resolvedVersion) {
      throw new AppError(
        "EVIDENCE_ADAPTER_DEFAULT_INVALID",
        `Evidence adapter defaultVersion이 등록되지 않았습니다: ${id}`,
        400,
      );
    }
    const registration = resolvedVersion ? versions.get(resolvedVersion) : undefined;
    if (!registration) {
      throw new AppError(
        "EVIDENCE_ADAPTER_VERSION_UNKNOWN",
        `등록되지 않은 Evidence adapter version입니다: ${id}@${version ?? "default"}`,
        400,
      );
    }
    return registration;
  }

  /**
   * Missing adapterVersion is a historical wire shape. Resolve it against the
   * immutable first declared default so an active legacy definition cannot
   * silently change behavior when the current authoring default advances.
   */
  resolveHistoricalRequirement(id: string, version?: string) {
    if (version !== undefined) return this.resolve(id, version);
    const legacyVersion = this.#legacyDefaultVersions.get(id);
    if (!legacyVersion) {
      if (!this.#registrations.has(id)) {
        throw new AppError("EVIDENCE_ADAPTER_UNKNOWN", `등록되지 않은 Evidence adapter입니다: ${id}`, 400);
      }
      throw new AppError(
        "EVIDENCE_ADAPTER_DEFAULT_INVALID",
        `Evidence adapter legacy defaultVersion이 등록되지 않았습니다: ${id}`,
        400,
      );
    }
    return this.resolve(id, legacyVersion);
  }

  registrations() {
    return [...this.#registrations.values()]
      .flatMap((versions) => [...versions.values()])
      .sort((left, right) => left.id.localeCompare(right.id) || left.version.localeCompare(right.version));
  }

  async descriptor(registration: EvidenceAdapterRegistration): Promise<EvidenceAdapterDescriptor> {
    const defaultVersion = this.#defaultVersions.get(registration.id);
    if (!defaultVersion) {
      throw new AppError(
        "EVIDENCE_ADAPTER_DEFAULT_INVALID",
        `Evidence adapter defaultVersion이 등록되지 않았습니다: ${registration.id}`,
        400,
      );
    }
    return deepFreeze({
      id: registration.id,
      version: registration.version,
      defaultVersion,
      implementationDigest: await this.implementationDigest(registration),
      configSchema: cloneJson(registration.configSchema as JsonValue) as JsonSchema,
      outputSchema: cloneJson(registration.outputSchema as JsonValue) as JsonSchema,
      trustPolicy: cloneJson(registration.trustPolicy as unknown as JsonValue) as unknown as EvidenceAdapterTrustPolicy,
      inputAuthority: cloneJson(effectiveInputAuthority(registration) as unknown as JsonValue) as unknown as EvidenceAdapterInputAuthority,
    });
  }

  async descriptors() {
    const registrations = this.registrations().sort((left, right) => (
      left.id.localeCompare(right.id)
      || Number(right.version === this.#defaultVersions.get(right.id))
        - Number(left.version === this.#defaultVersions.get(left.id))
      || left.version.localeCompare(right.version)
    ));
    return Promise.all(registrations.map((registration) => this.descriptor(registration)));
  }

  async implementationDigest(registration: EvidenceAdapterRegistration) {
    return this.#trustedImplementationDigests.get(`${registration.id}\u0000${registration.version}`)
      ?? registration.reviewedIdentity?.publishedImplementationDigest
      ?? `sha256:${portableSha256(canonicalEvidenceAdapterImplementationFromRegistration(registration))}`;
  }

  isCompatibleImplementationDigest(registration: EvidenceAdapterRegistration, digest: string) {
    if (!IMPLEMENTATION_DIGEST.test(digest)) return false;
    const trusted = this.#trustedImplementationDigests.get(`${registration.id}\u0000${registration.version}`);
    if (trusted) return digest === trusted;
    if (registration.reviewedIdentity) {
      return registration.reviewedIdentity.compatibleImplementationDigests.includes(digest);
    }
    return digest === `sha256:${portableSha256(
      canonicalEvidenceAdapterImplementationFromRegistration(registration),
    )}`;
  }
}

export function createEvidenceAdapterRegistry(registrations: EvidenceAdapterRegistration[] = []) {
  const registry = new EvidenceAdapterRegistry();
  registrations.forEach((registration) => registry.register(registration));
  return registry;
}

function configString(requirement: EvidenceRequirement, key: string) {
  const value = requirement.config?.[key];
  return typeof value === "string" ? value : undefined;
}

function isPrivateIpv4(hostname: string) {
  const parts = hostname.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  return parts[0] === 10
    || parts[0] === 127
    || parts[0] === 0
    || (parts[0] === 169 && parts[1] === 254)
    || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31)
    || (parts[0] === 192 && parts[1] === 168)
    || (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127)
    || parts[0] >= 224;
}

function isPrivateIpv6(hostname: string) {
  const address = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!address.includes(":")) return false;
  if (address === "::" || address === "::1") return true;
  if (address.startsWith("::ffff:")) return true;
  const first = Number.parseInt(address.split(":")[0] || "0", 16);
  return (first >= 0xfc00 && first <= 0xfdff)
    || (first >= 0xfe80 && first <= 0xfebf)
    || (first >= 0xff00 && first <= 0xffff);
}

export function assertSafePublicUrl(rawUrl: string) {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new AppError("EVIDENCE_URL_INVALID", "근거 URL이 올바르지 않습니다.", 400);
  }
  if (!(PUBLIC_HTTP_POLICY.allowedProtocols as readonly string[]).includes(url.protocol)) {
    throw new AppError("EVIDENCE_URL_INVALID", "근거 URL은 HTTP 또는 HTTPS여야 합니다.", 400);
  }
  if (url.username || url.password || url.port) {
    throw new AppError("EVIDENCE_URL_INVALID", "자격 증명 또는 임의 포트가 포함된 URL은 허용하지 않습니다.", 400);
  }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (
    hostname === "localhost"
    || hostname.endsWith(".localhost")
    || hostname.endsWith(".local")
    || hostname.endsWith(".internal")
    || isPrivateIpv6(hostname)
    || isPrivateIpv4(hostname)
  ) {
    throw new AppError("EVIDENCE_URL_PRIVATE", "사설망 또는 로컬 주소는 근거 입력으로 사용할 수 없습니다.", 400);
  }
  url.hash = "";
  return url;
}

function publicHttpConfigIssues(config: Record<string, JsonValue>) {
  try {
    assertSafePublicUrl(typeof config.url === "string" ? config.url : "");
    return [];
  } catch (error) {
    return [error instanceof Error ? error.message : "근거 URL이 올바르지 않습니다."];
  }
}

async function runtimeVariableEvidence(
  requirement: EvidenceRequirement,
  variables: Record<string, string>,
  capturedAt: string,
) {
  const policy = RUNTIME_VARIABLE_POLICY;
  return Promise.all(Object.entries(variables).sort(([left], [right]) => left.localeCompare(right))
    .map(async ([key, value], index): Promise<EvidenceItem> => ({
      id: `${requirement.id}-${index + 1}`,
      requirementId: requirement.id,
      sourceType: policy.sourceType,
      title: key,
      value,
      sourceRef: `runtime:${key}`,
      publisher: policy.publisher,
      contentHash: await sha256(value),
      trustTier: requirement.trustTier,
      freshness: "fresh",
      fetchStatus: "succeeded",
      capturedAt,
    })));
}

async function publicHttpEvidence(
  requirement: EvidenceRequirement,
  _variables: Record<string, string>,
  capturedAt: string,
): Promise<EvidenceItem[]> {
  const policy = PUBLIC_HTTP_POLICY;
  const url = assertSafePublicUrl(configString(requirement, "url") ?? "");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), policy.timeoutMs);
  try {
    const response = await fetch(url, {
      method: policy.method,
      headers: { accept: configString(requirement, "responseType") === "text" ? "text/plain" : "application/json, text/plain;q=0.8" },
      redirect: policy.redirect,
      signal: controller.signal,
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (location) assertSafePublicUrl(new URL(location, url).toString());
      throw new AppError("EVIDENCE_REDIRECT_BLOCKED", "근거 URL 리디렉션은 명시적인 URL로 갱신해야 합니다.", 400);
    }
    if (!response.ok) throw new Error(`HTTP_${response.status}`);
    const declaredLength = Number(response.headers.get("content-length") ?? 0);
    if (declaredLength > policy.maxResponseBytes) throw new Error("RESPONSE_TOO_LARGE");
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > policy.maxResponseBytes) throw new Error("RESPONSE_TOO_LARGE");
    let value: JsonValue = text;
    if (configString(requirement, "responseType") !== "text") {
      try { value = JSON.parse(text) as JsonValue; } catch { value = text; }
    }
    const publishedAt = response.headers.get("last-modified") ?? undefined;
    const publishedAtMs = publishedAt ? Date.parse(publishedAt) : Number.NaN;
    const maxAgeMs = requirement.maxAgeMinutes === undefined
      ? undefined
      : requirement.maxAgeMinutes * 60_000;
    const freshness = maxAgeMs === undefined
      ? "fresh" as const
      : Number.isFinite(publishedAtMs)
        ? Date.parse(capturedAt) - publishedAtMs <= maxAgeMs ? "fresh" as const : "stale" as const
        : "unknown" as const;
    return [{
      id: `${requirement.id}-1`,
      requirementId: requirement.id,
      sourceType: "public_http",
      title: requirement.title,
      value,
      sourceRef: url.toString(),
      sourceUrl: url.toString(),
      publisher: configString(requirement, "publisher") ?? url.hostname,
      publishedAt,
      contentHash: await sha256(text),
      trustTier: requirement.trustTier,
      freshness,
      fetchStatus: "succeeded",
      capturedAt,
    }];
  } catch (error) {
    return [{
      id: `${requirement.id}-failed`,
      requirementId: requirement.id,
      sourceType: "public_http",
      title: requirement.title,
      value: null,
      sourceRef: url.toString(),
      sourceUrl: url.toString(),
      publisher: configString(requirement, "publisher") ?? url.hostname,
      trustTier: requirement.trustTier,
      freshness: "unknown",
      fetchStatus: "failed",
      errorCode: error instanceof Error && error.name === "AbortError" ? "FETCH_TIMEOUT" : "FETCH_FAILED",
      capturedAt,
    }];
  } finally {
    clearTimeout(timeout);
  }
}

async function runtimeVariableEvidenceV2(
  requirement: EvidenceRequirement,
  variables: Record<string, string>,
  capturedAt: string,
) {
  const policy = RUNTIME_VARIABLE_V2_POLICY;
  return Promise.all(Object.entries(variables).sort(([left], [right]) => left.localeCompare(right))
    .map(async ([key, value], index): Promise<EvidenceItem> => ({
      id: `${requirement.id}-${index + 1}`,
      requirementId: requirement.id,
      sourceType: policy.sourceType,
      title: key,
      value,
      sourceRef: `runtime:${key}`,
      publisher: null,
      publishedAt: null,
      contentHash: await sha256(value),
      trustTier: requirement.trustTier,
      freshness: "fresh",
      fetchStatus: "succeeded",
      capturedAt,
    })));
}

async function readBoundedResponseText(response: Response, maxResponseBytes: number) {
  const declaredLengthHeader = response.headers.get("content-length");
  const declaredLength = declaredLengthHeader === null ? Number.NaN : Number(declaredLengthHeader);
  if (Number.isFinite(declaredLength) && declaredLength > maxResponseBytes) {
    await response.body?.cancel().catch(() => undefined);
    throw new AppError(
      "EVIDENCE_RESPONSE_TOO_LARGE",
      "Evidence response exceeds the configured byte limit.",
      413,
    );
  }
  if (!response.body) return "";

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let byteLength = 0;
  let text = "";
  let canceled = false;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      byteLength += chunk.value.byteLength;
      if (byteLength > maxResponseBytes) {
        canceled = true;
        await reader.cancel().catch(() => undefined);
        throw new AppError(
          "EVIDENCE_RESPONSE_TOO_LARGE",
          "Evidence response exceeds the configured byte limit.",
          413,
        );
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } catch (error) {
    if (!canceled) await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

function publicHttpEvidenceErrorCode(error: unknown) {
  if (error instanceof Error && error.name === "AbortError") return "FETCH_TIMEOUT";
  if (error instanceof AppError) return normalizeEvidenceErrorCode(error.code) ?? "FETCH_FAILED";
  if (error instanceof Error && /^HTTP_[1-5][0-9]{2}$/u.test(error.message)) return error.message;
  return "FETCH_FAILED";
}

async function publicHttpEvidenceV2(
  requirement: EvidenceRequirement,
  _variables: Record<string, string>,
  capturedAt: string,
): Promise<EvidenceItem[]> {
  const policy = PUBLIC_HTTP_V2_POLICY;
  const url = assertSafePublicUrl(configString(requirement, "url") ?? "");
  const publisher = configString(requirement, "publisher") ?? null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), policy.timeoutMs);
  try {
    const response = await fetch(url, {
      method: policy.method,
      headers: { accept: configString(requirement, "responseType") === "text" ? "text/plain" : "application/json, text/plain;q=0.8" },
      redirect: policy.redirect,
      signal: controller.signal,
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (location) assertSafePublicUrl(new URL(location, url).toString());
      await response.body?.cancel().catch(() => undefined);
      throw new AppError(
        "EVIDENCE_REDIRECT_BLOCKED",
        "Evidence redirects require an explicitly reviewed target URL.",
        400,
      );
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`HTTP_${response.status}`);
    }
    const text = await readBoundedResponseText(response, policy.maxResponseBytes);
    let value: JsonValue = text;
    if (configString(requirement, "responseType") !== "text") {
      try { value = JSON.parse(text) as JsonValue; } catch { value = text; }
    }
    const lastModified = response.headers.get("last-modified");
    const publishedAt = lastModified && Number.isFinite(Date.parse(lastModified)) ? lastModified : null;
    const maxAgeMs = requirement.maxAgeMinutes === undefined
      ? undefined
      : requirement.maxAgeMinutes * 60_000;
    const freshness = maxAgeMs === undefined
      ? "fresh" as const
      : publishedAt
        ? Date.parse(capturedAt) - Date.parse(publishedAt) <= maxAgeMs ? "fresh" as const : "stale" as const
        : "unknown" as const;
    return [{
      id: `${requirement.id}-1`,
      requirementId: requirement.id,
      sourceType: "public_http",
      title: requirement.title,
      value,
      sourceRef: url.toString(),
      sourceUrl: url.toString(),
      publisher,
      publishedAt,
      contentHash: await sha256(text),
      trustTier: requirement.trustTier,
      freshness,
      fetchStatus: "succeeded",
      capturedAt,
    }];
  } catch (error) {
    return [{
      id: `${requirement.id}-failed`,
      requirementId: requirement.id,
      sourceType: "public_http",
      title: requirement.title,
      value: null,
      sourceRef: url.toString(),
      sourceUrl: url.toString(),
      publisher,
      publishedAt: null,
      trustTier: requirement.trustTier,
      freshness: "unknown",
      fetchStatus: "failed",
      errorCode: publicHttpEvidenceErrorCode(error),
      capturedAt,
    }];
  } finally {
    clearTimeout(timeout);
  }
}

function validateCurrentEvidenceItemInvariants(
  items: EvidenceItem[],
  requirement: EvidenceRequirement,
  capturedAt: string,
) {
  const errors: string[] = [];
  if (!Array.isArray(items) || items.length > MAX_ITEMS_PER_REQUIREMENT) {
    return [`${requirement.id} adapter output item count is invalid.`];
  }
  const ids = new Set<string>();
  items.forEach((item, index) => {
    const label = `${requirement.id} output ${index + 1}`;
    if (!item || typeof item !== "object") {
      errors.push(`${label} must be a JSON object.`);
      return;
    }
    if (typeof item.id !== "string" || !item.id.trim() || item.id.length > 160 || ids.has(item.id)) {
      errors.push(`${label} ID is invalid or duplicated.`);
    }
    ids.add(item.id);
    if (item.requirementId !== requirement.id) errors.push(`${label} requirementId does not match.`);
    if (item.capturedAt !== capturedAt || !Number.isFinite(Date.parse(item.capturedAt))) {
      errors.push(`${label} capturedAt does not match the collection instant.`);
    }
    if (typeof item.sourceType !== "string" || !item.sourceType.trim()) errors.push(`${label} sourceType is required.`);
    if (typeof item.sourceRef !== "string" || !item.sourceRef.trim()) errors.push(`${label} sourceRef is required.`);
    if (item.publisher !== null && (typeof item.publisher !== "string" || !item.publisher.trim())) {
      errors.push(`${label} publisher must be a non-empty string or null.`);
    }
    if (item.publishedAt !== null && (
      typeof item.publishedAt !== "string"
      || !Number.isFinite(Date.parse(item.publishedAt))
    )) {
      errors.push(`${label} publishedAt must be a valid timestamp or null.`);
    }
    if (item.trustTier !== requirement.trustTier) errors.push(`${label} trust tier does not match the requirement.`);
    if (item.fetchStatus === "succeeded" && !/^[a-f0-9]{64}$/u.test(item.contentHash ?? "")) {
      errors.push(`${label} contentHash is required for succeeded evidence.`);
    }
    if (item.fetchStatus === "failed" || item.fetchStatus === "missing") {
      const normalizedErrorCode = normalizeEvidenceErrorCode(item.errorCode);
      if (!normalizedErrorCode || normalizedErrorCode !== item.errorCode) {
        errors.push(`${label} requires a bounded stable errorCode.`);
      }
    }
    try {
      if (JSON.stringify(item.value) === undefined) errors.push(`${label} value must be JSON-compatible.`);
    } catch {
      errors.push(`${label} value must be JSON-compatible.`);
    }
  });
  return errors;
}

const BUILT_IN_EVIDENCE_ADAPTER_IDENTITIES = {
  runtimeV1: {
    publishedImplementationDigest: "sha256:0ce1b43f63fba42fdec4ff139f1bd8f9e163b51d8de01fdd474ddfe496f85931",
    compatibleImplementationDigests: [
      "sha256:0ce1b43f63fba42fdec4ff139f1bd8f9e163b51d8de01fdd474ddfe496f85931",
      "sha256:8f11b61fad0e5b71844296f4b35b8eead332efb87422554abe046ec30166244a",
    ],
    sourceDigests: {
      handler: [
        "sha256:ab5221f2fedecb7787cc090a393d6fc970fa9333f8af0838c5df2e37e1822ae4",
        "sha256:d60f59cd8295bf6ffa53692d5c23b14f13528a44899d00168c33996a416047e8",
      ],
      dependencies: {
        sha256: [
          "sha256:554d16292ff5bf57a79318f5b6023eadeed76a76656609200febd2a736119769",
          "sha256:77854a1ef6fd4e4b4b39e7fbee927a2fe339703ec0f766844947ae0c6da52bf4",
        ],
      },
    },
  },
  publicHttpV1: {
    publishedImplementationDigest: "sha256:a4008002a269f56308e515912e200c9b67f637826cec6f090aa837574298664b",
    compatibleImplementationDigests: [
      "sha256:a4008002a269f56308e515912e200c9b67f637826cec6f090aa837574298664b",
      "sha256:d71ac4b67d75e95e8124a9752f5397f922742c0e792597b78004b2df3b7923ad",
    ],
    sourceDigests: {
      handler: [
        "sha256:04ec31c07aad8a4ba1bdae846df8a8d3d5acb5f81e18ccd612969636d37390d8",
        "sha256:2f95d264c1fb2424caee45cc0726308e9949570ee46f0f1ec22f189b27015ce4",
      ],
      validateConfig: [
        "sha256:951936186bec0cc4104c8411b6b0bf8b40fcbbe8a71e46ad468baa764b95befe",
        "sha256:abf2fcc738f39587aa47c980842ab148a69cbbc0bdcc8d6413cf0c8ecfd72f87",
      ],
      dependencies: {
        sha256: [
          "sha256:554d16292ff5bf57a79318f5b6023eadeed76a76656609200febd2a736119769",
          "sha256:77854a1ef6fd4e4b4b39e7fbee927a2fe339703ec0f766844947ae0c6da52bf4",
        ],
        configString: [
          "sha256:3027f2460b26ef230be9682aa388b03221a094542db3cbaa091367e5381880e0",
          "sha256:d20cf965ebc16a3969343ab31d9bcf2ec2b9156f285165d8c224980c50be804e",
        ],
        assertSafePublicUrl: [
          "sha256:e3f7e853cca8522e2bf990dad864a668753726a10d4fdba263f2680d8eba1f3b",
          "sha256:f2ee7bfa74c9ff447e16a7a5cfc4444d8d6ded2e56062ec4df195e0271ba75bd",
        ],
        isPrivateIpv4: [
          "sha256:7def59669cf1eacab9a99ea7f219109e3ba79687a7fef33cfbfec6558ee933aa",
          "sha256:852acc2d4f11cc54f668f2dbdc913400d1b1b7e66202e02fc714f6faa775aeb6",
        ],
        isPrivateIpv6: [
          "sha256:97e8d76479cac99c0af57d317b3426035dfab8c8bd74c9995db8261d0e626b0c",
          "sha256:e08772136ae12d80aa0185447b11c1da3fee632bfd5fd8b2850a6a83d3d9f60e",
        ],
      },
    },
  },
  runtimeV2: {
    publishedImplementationDigest: "sha256:7510885c50804d8ae92f175c332c0cc0a13c1f2f35b2446c85c3f13b53a20cfe",
    compatibleImplementationDigests: [
      "sha256:2bd272d4c13f257a8b569c2bcc8e92cfb053c621dcc75e0b6b38fd4267bd7a9e",
      "sha256:7510885c50804d8ae92f175c332c0cc0a13c1f2f35b2446c85c3f13b53a20cfe",
    ],
    sourceDigests: {
      handler: [
        "sha256:71c87b38089a9f9b95b62df5af3cc26946a014050beae7fd29602d20ca62e2fb",
        "sha256:db9172ccc1f5e8e70cbbac9169981f94893ff7b72826a016a18261be9a31cf80",
      ],
      dependencies: {
        sha256: [
          "sha256:554d16292ff5bf57a79318f5b6023eadeed76a76656609200febd2a736119769",
          "sha256:77854a1ef6fd4e4b4b39e7fbee927a2fe339703ec0f766844947ae0c6da52bf4",
        ],
        validateCurrentEvidenceItemInvariants: [
          "sha256:39a0670c153e42141fb4f0ab63559c8b5c1cc737f27a0c53af272028e45954ce",
          "sha256:4556be99f878f18015aedc74b83cc90ba5ba92b6026c3cceaa96199c149b6711",
        ],
      },
    },
  },
  publicHttpV2: {
    publishedImplementationDigest: "sha256:11ec07b3391be2f5a7aeaf8ed5958ecda2bdc25a168d33d3273aaf792c18daca",
    compatibleImplementationDigests: [
      "sha256:11ec07b3391be2f5a7aeaf8ed5958ecda2bdc25a168d33d3273aaf792c18daca",
      "sha256:a7b78175a5cadb21bb4f9b27c9767b9ce474b73fbaa50bb07a5ee6839b781717",
    ],
    sourceDigests: {
      handler: [
        "sha256:31cb2bbb5a8d4688d40f2adbd4d4f5649a93ee27d5661fe4297d850953e2d61e",
        "sha256:b0d237276eb0eb679c1001e4bbe8cdb65670ae1bcdd16bf072ec91d268e563bb",
      ],
      validateConfig: [
        "sha256:951936186bec0cc4104c8411b6b0bf8b40fcbbe8a71e46ad468baa764b95befe",
        "sha256:abf2fcc738f39587aa47c980842ab148a69cbbc0bdcc8d6413cf0c8ecfd72f87",
      ],
      dependencies: {
        sha256: [
          "sha256:554d16292ff5bf57a79318f5b6023eadeed76a76656609200febd2a736119769",
          "sha256:77854a1ef6fd4e4b4b39e7fbee927a2fe339703ec0f766844947ae0c6da52bf4",
        ],
        configString: [
          "sha256:3027f2460b26ef230be9682aa388b03221a094542db3cbaa091367e5381880e0",
          "sha256:d20cf965ebc16a3969343ab31d9bcf2ec2b9156f285165d8c224980c50be804e",
        ],
        assertSafePublicUrl: [
          "sha256:e3f7e853cca8522e2bf990dad864a668753726a10d4fdba263f2680d8eba1f3b",
          "sha256:f2ee7bfa74c9ff447e16a7a5cfc4444d8d6ded2e56062ec4df195e0271ba75bd",
        ],
        isPrivateIpv4: [
          "sha256:7def59669cf1eacab9a99ea7f219109e3ba79687a7fef33cfbfec6558ee933aa",
          "sha256:852acc2d4f11cc54f668f2dbdc913400d1b1b7e66202e02fc714f6faa775aeb6",
        ],
        isPrivateIpv6: [
          "sha256:97e8d76479cac99c0af57d317b3426035dfab8c8bd74c9995db8261d0e626b0c",
          "sha256:e08772136ae12d80aa0185447b11c1da3fee632bfd5fd8b2850a6a83d3d9f60e",
        ],
        readBoundedResponseText: [
          "sha256:ec4e96b760aa1290bc6b7c273aa6988a8442d98a550e3fa7e418755816522403",
          "sha256:ecc597480413eac63b2f862606d688a6f0eb1e01e3306c555379e426fb01a547",
        ],
        publicHttpEvidenceErrorCode: [
          "sha256:606bf9e243a1ceeed9951b1d6e47f9a87f6709c8c1bf51c6bb23f48ccee1aa2f",
          "sha256:8f0c5afa4d7924b1310a6695ec0a7748e2f7589ed151813d286778132d23fcb5",
        ],
        validateCurrentEvidenceItemInvariants: [
          "sha256:39a0670c153e42141fb4f0ab63559c8b5c1cc737f27a0c53af272028e45954ce",
          "sha256:4556be99f878f18015aedc74b83cc90ba5ba92b6026c3cceaa96199c149b6711",
        ],
      },
    },
  },
} as const satisfies Record<string, EvidenceAdapterReviewedIdentity>;

export const BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS: readonly EvidenceAdapterRegistration[] = deepFreeze<EvidenceAdapterRegistration[]>([
  {
    id: "runtime_variables",
    version: "schedio-evidence-adapter-v1",
    defaultVersion: "schedio-evidence-adapter-v1",
    configSchema: EMPTY_CONFIG_SCHEMA,
    outputSchema: EVIDENCE_ITEM_OUTPUT_SCHEMA,
    trustPolicy: {
      description: "서버가 고정한 실행 변수를 외부 네트워크 없이 수집합니다.",
      allowedTrustTiers: ["primary", "trusted"],
      networkAccess: "none",
      codePolicy: "trusted_server_only",
    },
    policy: {
      validation: { maxRequirements: MAX_REQUIREMENTS, maxItemsPerRequirement: MAX_ITEMS_PER_REQUIREMENT },
      adapter: RUNTIME_VARIABLE_POLICY,
    } as unknown as JsonValue,
    handler: runtimeVariableEvidence,
    dependencySources: { sha256 },
    reviewedIdentity: BUILT_IN_EVIDENCE_ADAPTER_IDENTITIES.runtimeV1,
  },
  {
    id: "public_http",
    version: "schedio-evidence-adapter-v1",
    defaultVersion: "schedio-evidence-adapter-v1",
    configSchema: PUBLIC_HTTP_CONFIG_SCHEMA,
    outputSchema: EVIDENCE_ITEM_OUTPUT_SCHEMA,
    trustPolicy: {
      description: "공개 HTTP(S)만 허용하며 redirect·size·timeout·사설망 경계를 적용합니다.",
      allowedTrustTiers: ["trusted", "unverified"],
      networkAccess: "public_http",
      codePolicy: "trusted_server_only",
    },
    policy: {
      validation: { maxRequirements: MAX_REQUIREMENTS, maxItemsPerRequirement: MAX_ITEMS_PER_REQUIREMENT },
      adapter: PUBLIC_HTTP_POLICY,
    } as unknown as JsonValue,
    handler: publicHttpEvidence,
    validateConfig: publicHttpConfigIssues,
    dependencySources: {
      sha256,
      configString,
      assertSafePublicUrl,
      isPrivateIpv4,
      isPrivateIpv6,
    },
    reviewedIdentity: BUILT_IN_EVIDENCE_ADAPTER_IDENTITIES.publicHttpV1,
  },
  {
    id: "runtime_variables",
    version: "schedio-evidence-adapter-v2",
    defaultVersion: "schedio-evidence-adapter-v1",
    configSchema: EMPTY_CONFIG_SCHEMA,
    outputSchema: CURRENT_EVIDENCE_ITEM_OUTPUT_SCHEMA,
    trustPolicy: {
      description: "Collects pinned runtime variables without inventing publication metadata.",
      allowedTrustTiers: ["primary", "trusted"],
      networkAccess: "none",
      codePolicy: "trusted_server_only",
    },
    policy: {
      validation: { maxRequirements: MAX_REQUIREMENTS, maxItemsPerRequirement: MAX_ITEMS_PER_REQUIREMENT },
      adapter: RUNTIME_VARIABLE_V2_POLICY,
    } as unknown as JsonValue,
    handler: runtimeVariableEvidenceV2,
    dependencySources: { sha256, validateCurrentEvidenceItemInvariants },
    reviewedIdentity: BUILT_IN_EVIDENCE_ADAPTER_IDENTITIES.runtimeV2,
  },
  {
    id: "public_http",
    version: "schedio-evidence-adapter-v2",
    defaultVersion: "schedio-evidence-adapter-v1",
    configSchema: PUBLIC_HTTP_CONFIG_SCHEMA,
    outputSchema: CURRENT_EVIDENCE_ITEM_OUTPUT_SCHEMA,
    trustPolicy: {
      description: "Fetches public HTTP(S) evidence with explicit redirect, byte-size, timeout, and private-address boundaries.",
      allowedTrustTiers: ["trusted", "unverified"],
      networkAccess: "public_http",
      codePolicy: "trusted_server_only",
    },
    policy: {
      validation: { maxRequirements: MAX_REQUIREMENTS, maxItemsPerRequirement: MAX_ITEMS_PER_REQUIREMENT },
      adapter: PUBLIC_HTTP_V2_POLICY,
    } as unknown as JsonValue,
    handler: publicHttpEvidenceV2,
    validateConfig: publicHttpConfigIssues,
    dependencySources: {
      sha256,
      configString,
      assertSafePublicUrl,
      isPrivateIpv4,
      isPrivateIpv6,
      readBoundedResponseText,
      publicHttpEvidenceErrorCode,
      validateCurrentEvidenceItemInvariants,
    },
    reviewedIdentity: BUILT_IN_EVIDENCE_ADAPTER_IDENTITIES.publicHttpV2,
  },
]);

for (const registration of BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS) {
  const reviewed = registration.reviewedIdentity;
  if (!reviewed) continue;
  const authorityDigest = `sha256:${portableSha256(canonicalJson(reviewed as unknown as JsonValue))}`;
  if (!REVIEWED_BUILT_IN_IDENTITY_DIGESTS.has(authorityDigest)) {
    throw new AppError(
      "EVIDENCE_ADAPTER_REVIEWED_IDENTITY_UNREVIEWED",
      "Evidence adapter reviewed identity is not an approved built-in authority.",
      400,
    );
  }
  assertReviewedStableMetadataIdentity(registration);
  bindReviewedBuiltInSource(registration.handler, reviewed, "handler");
  if (registration.validateConfig) {
    bindReviewedBuiltInSource(registration.validateConfig, reviewed, "validateConfig");
  }
  for (const [name, source] of Object.entries(registration.dependencySources ?? {})) {
    bindReviewedBuiltInSource(source, reviewed, `dependency:${name}`);
  }
  bindReviewedBuiltInSource(
    validateEvidenceItemInvariants as ImplementationSourceUnit,
    reviewed,
    "collectorInvariant",
  );
}

/**
 * Build-time attestation: unlike runtime loader compatibility, this requires
 * every authored source unit and the whole implementation to match the fixed
 * reviewed digests before a production bundle is emitted.
 */
export function verifyBuiltInEvidenceAdapterSourceAuthority() {
  for (const registration of BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS) {
    assertReviewedRegistrationIdentity(registration, false);
  }
}

export const evidenceAdapterRegistry = createEvidenceAdapterRegistry([
  ...BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS,
])
  .setDefaultVersion("runtime_variables", "schedio-evidence-adapter-v2")
  .setDefaultVersion("public_http", "schedio-evidence-adapter-v2");

export function canonicalEvidenceAdapterImplementation(
  adapterId: string,
  version?: string,
  registry: EvidenceAdapterRegistry = evidenceAdapterRegistry,
) {
  const registration = registry.resolve(adapterId, version);
  return canonicalEvidenceAdapterImplementationFromRegistration(registration);
}

function canonicalEvidenceAdapterImplementationFromRegistration(
  registration: EvidenceAdapterRegistration,
) {
  return canonicalJson({
    id: registration.id,
    version: registration.version,
    configSchema: registration.configSchema,
    outputSchema: registration.outputSchema,
    trustPolicy: registration.trustPolicy,
    ...(registration.inputAuthority === undefined ? {} : { inputAuthority: registration.inputAuthority }),
    policy: registration.policy ?? null,
    handlerSource: implementationSource(registration.handler as ImplementationSourceUnit),
    handlerIntrinsic: implementationIntrinsicIdentity(
      registration.handler as ImplementationSourceUnit,
      "Evidence adapter handler",
    ),
    configValidatorSource: registration.validateConfig
      ? implementationSource(registration.validateConfig as ImplementationSourceUnit)
      : null,
    configValidatorIntrinsic: registration.validateConfig
      ? implementationIntrinsicIdentity(
          registration.validateConfig as ImplementationSourceUnit,
          "Evidence adapter validateConfig",
        )
      : null,
    collectorInvariantSource: implementationSource(validateEvidenceItemInvariants as ImplementationSourceUnit),
    collectorInvariantIntrinsic: implementationIntrinsicIdentity(
      validateEvidenceItemInvariants as ImplementationSourceUnit,
      "Evidence collector invariant",
    ),
    dependencySources: Object.fromEntries(
      Object.entries(registration.dependencySources ?? {})
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([name, source]) => [name, implementationSource(source)]),
    ),
    dependencySourceIntrinsics: Object.fromEntries(
      Object.entries(registration.dependencySources ?? {})
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([name, source]) => [
          name,
          implementationIntrinsicIdentity(source, `Evidence adapter dependencySources.${name}`),
        ]),
    ),
  } as unknown as JsonValue);
}

function requirementIssues(
  requirements: EvidenceRequirement[],
  registry: EvidenceAdapterRegistry,
): EvidenceRequirementIssue[] {
  const issues: EvidenceRequirementIssue[] = [];
  if (!Array.isArray(requirements)) {
    return [{ code: "EVIDENCE_REQUIREMENT_INVALID", message: "근거 요구사항은 배열이어야 합니다." }];
  }
  if (requirements.length > MAX_REQUIREMENTS) {
    issues.push({ code: "EVIDENCE_REQUIREMENT_INVALID", message: `근거 요구사항은 최대 ${MAX_REQUIREMENTS}개입니다.` });
  }
  const ids = new Set<string>();
  requirements.forEach((requirement, index) => {
    if (!requirement || typeof requirement !== "object") {
      issues.push({ code: "EVIDENCE_REQUIREMENT_INVALID", message: `${index + 1}번째 근거 요구사항이 올바르지 않습니다.` });
      return;
    }
    if (!isEvidenceIdentifier(requirement.id)) {
      issues.push({ code: "EVIDENCE_REQUIREMENT_INVALID", message: `${index + 1}번째 근거 ID가 올바르지 않습니다.` });
    }
    if (ids.has(requirement.id)) {
      issues.push({ code: "EVIDENCE_REQUIREMENT_INVALID", message: `근거 ID가 중복됩니다: ${requirement.id}` });
    }
    ids.add(requirement.id);
    if (!isEvidenceIdentifier(requirement.adapterId)) {
      issues.push({ code: "EVIDENCE_REQUIREMENT_INVALID", message: `${requirement.id} adapter ID가 올바르지 않습니다.` });
    }
    if (requirement.adapterVersion !== undefined && !isEvidenceAdapterVersion(requirement.adapterVersion)) {
      issues.push({ code: "EVIDENCE_REQUIREMENT_INVALID", message: `${requirement.id} adapter version이 올바르지 않습니다.` });
    }
    if (typeof requirement.title !== "string" || !requirement.title.trim() || requirement.title.length > 160) {
      issues.push({ code: "EVIDENCE_REQUIREMENT_INVALID", message: `${requirement.id} 제목이 올바르지 않습니다.` });
    }
    if (typeof requirement.required !== "boolean") {
      issues.push({ code: "EVIDENCE_REQUIREMENT_INVALID", message: `${requirement.id} required 값이 올바르지 않습니다.` });
    }
    if (!(TRUST_TIERS as readonly string[]).includes(requirement.trustTier)) {
      issues.push({ code: "EVIDENCE_REQUIREMENT_INVALID", message: `${requirement.id} trust tier가 올바르지 않습니다.` });
    }
    if (requirement.query !== undefined && (typeof requirement.query !== "string" || !requirement.query.trim() || requirement.query.length > 500)) {
      issues.push({ code: "EVIDENCE_REQUIREMENT_INVALID", message: `${requirement.id} query가 올바르지 않습니다.` });
    }
    if (requirement.maxAgeMinutes !== undefined && (!Number.isInteger(requirement.maxAgeMinutes) || requirement.maxAgeMinutes < 1 || requirement.maxAgeMinutes > 525_600)) {
      issues.push({ code: "EVIDENCE_REQUIREMENT_INVALID", message: `${requirement.id} freshness 범위가 올바르지 않습니다.` });
    }
    if (requirement.config !== undefined && !isJsonObject(requirement.config)) {
      issues.push({ code: "EVIDENCE_ADAPTER_CONFIG_INVALID", message: `${requirement.id} adapter config는 JSON 객체여야 합니다.` });
      return;
    }
    let registration: EvidenceAdapterRegistration;
    try {
      registration = registry.resolveHistoricalRequirement(requirement.adapterId, requirement.adapterVersion);
    } catch (error) {
      if (error instanceof AppError) {
        issues.push({
          code: error.code === "EVIDENCE_ADAPTER_VERSION_UNKNOWN"
            ? "EVIDENCE_ADAPTER_VERSION_UNKNOWN"
            : "EVIDENCE_ADAPTER_UNKNOWN",
          message: error.message,
        });
        return;
      }
      throw error;
    }
    if (!registration.trustPolicy.allowedTrustTiers.includes(requirement.trustTier)) {
      issues.push({
        code: "EVIDENCE_ADAPTER_TRUST_INVALID",
        message: `${requirement.id} trust tier는 ${registration.id}@${registration.version}에서 허용되지 않습니다.`,
      });
    }
    const config = requirement.config ?? {};
    const schemaIssues = validateJsonSchema(config, registration.configSchema);
    const customIssues = registration.validateConfig?.(config) ?? [];
    if (schemaIssues.length || customIssues.length) {
      issues.push({
        code: "EVIDENCE_ADAPTER_CONFIG_INVALID",
        message: `${requirement.id} adapter config가 올바르지 않습니다: ${[
          ...schemaIssues.map((issue) => `${issue.path || "/"}: ${issue.message}`),
          ...customIssues,
        ].join(" ")}`,
      });
    }
  });
  return issues;
}

export function validateEvidenceRequirements(
  requirements: EvidenceRequirement[],
  registry: EvidenceAdapterRegistry = evidenceAdapterRegistry,
) {
  return requirementIssues(requirements, registry).map((issue) => issue.message);
}

/**
 * Current authoring must pin an exact adapter version. The more permissive
 * validator above remains available only for reading and replaying historical
 * definitions that predate version pinning.
 */
export function validateCurrentEvidenceRequirements(
  requirements: EvidenceRequirement[],
  registry: EvidenceAdapterRegistry = evidenceAdapterRegistry,
) {
  const versionIssues = Array.isArray(requirements)
    ? requirements.flatMap((requirement, index) => (
        !requirement
        || typeof requirement !== "object"
        || typeof requirement.adapterVersion !== "string"
        || !requirement.adapterVersion.trim()
          ? [`${requirement?.id || `${index + 1}번째 근거`} adapterVersion은 현재 작성 시 명시해야 합니다.`]
          : []
      ))
    : [];
  return [
    ...versionIssues,
    ...requirementIssues(requirements, registry).map((issue) => issue.message),
  ];
}

/**
 * Converts a trusted legacy Pack declaration to the exact current authoring
 * contract without changing the immutable Pack bytes used by historical runs.
 */
export function materializeEvidenceRequirementVersions(
  requirements: EvidenceRequirement[],
  registry: EvidenceAdapterRegistry = evidenceAdapterRegistry,
): EvidenceRequirement[] {
  const legacyIssues = requirementIssues(requirements, registry);
  if (legacyIssues[0]) {
    throw new AppError(
      legacyIssues[0].code,
      legacyIssues.map((issue) => issue.message).join("\n"),
      400,
    );
  }
  const materialized = requirements.map((requirement) => ({
    ...structuredClone(requirement),
    adapterVersion: registry.resolve(requirement.adapterId, requirement.adapterVersion).version,
  }));
  const currentIssues = requirementIssues(materialized, registry);
  if (currentIssues[0]) {
    throw new AppError(
      currentIssues[0].code,
      currentIssues.map((issue) => issue.message).join("\n"),
      400,
    );
  }
  return materialized;
}

function assertEvidenceRequirements(
  requirements: EvidenceRequirement[],
  registry: EvidenceAdapterRegistry,
) {
  const issues = requirementIssues(requirements, registry);
  if (issues[0]) throw new AppError(issues[0].code, issues.map((issue) => issue.message).join("\n"), 400);
}

function validateEvidenceItemInvariants(
  items: EvidenceItem[],
  requirement: EvidenceRequirement,
  capturedAt: string,
) {
  const errors: string[] = [];
  if (!Array.isArray(items) || items.length > MAX_ITEMS_PER_REQUIREMENT) {
    return [`${requirement.id} adapter 출력 항목 수가 올바르지 않습니다.`];
  }
  const ids = new Set<string>();
  items.forEach((item, index) => {
    const label = `${requirement.id} 출력 ${index + 1}`;
    if (!item || typeof item !== "object") {
      errors.push(`${label}이 JSON 객체가 아닙니다.`);
      return;
    }
    if (typeof item.id !== "string" || !item.id.trim() || item.id.length > 160 || ids.has(item.id)) {
      errors.push(`${label} ID가 올바르지 않거나 중복됩니다.`);
    }
    ids.add(item.id);
    if (item.requirementId !== requirement.id) errors.push(`${label} requirement ID가 일치하지 않습니다.`);
    if (item.capturedAt !== capturedAt || !Number.isFinite(Date.parse(item.capturedAt))) errors.push(`${label} capturedAt이 일치하지 않습니다.`);
    if (typeof item.sourceType !== "string" || !item.sourceType.trim()) errors.push(`${label} sourceType이 필요합니다.`);
    if (typeof item.sourceRef !== "string" || !item.sourceRef.trim()) errors.push(`${label} sourceRef가 필요합니다.`);
    if (typeof item.publisher !== "string" || !item.publisher.trim()) errors.push(`${label} publisher가 필요합니다.`);
    if (item.publishedAt !== undefined && !Number.isFinite(Date.parse(item.publishedAt))) errors.push(`${label} publishedAt이 올바르지 않습니다.`);
    if (item.trustTier !== requirement.trustTier) errors.push(`${label} trust tier가 requirement와 일치하지 않습니다.`);
    if (item.fetchStatus === "succeeded" && !/^[a-f0-9]{64}$/.test(item.contentHash ?? "")) {
      errors.push(`${label} content hash가 필요합니다.`);
    }
    try {
      if (JSON.stringify(item.value) === undefined) errors.push(`${label} value가 JSON이 아닙니다.`);
    } catch {
      errors.push(`${label} value가 JSON이 아닙니다.`);
    }
  });
  return errors;
}

function registrationUsesCurrentEvidenceItemContract(registration: EvidenceAdapterRegistration) {
  const itemSchema = registration.outputSchema.items;
  return Boolean(
    itemSchema
    && Array.isArray(itemSchema.required)
    && itemSchema.required.includes("publishedAt")
    && Array.isArray(itemSchema.properties?.publisher?.type)
    && itemSchema.properties.publisher.type.includes("null"),
  );
}

export async function resolveEvidenceAdapterRefs(
  requirements: EvidenceRequirement[],
  registry: EvidenceAdapterRegistry = evidenceAdapterRegistry,
): Promise<EvidenceAdapterRef[]> {
  assertEvidenceRequirements(requirements, registry);
  const registrations = new Map<string, EvidenceAdapterRegistration>();
  for (const requirement of requirements) {
    const registration = registry.resolveHistoricalRequirement(requirement.adapterId, requirement.adapterVersion);
    registrations.set(`${registration.id}@${registration.version}`, registration);
  }
  return Promise.all([...registrations.values()]
    .sort((left, right) => left.id.localeCompare(right.id) || left.version.localeCompare(right.version))
    .map(async (registration) => ({
      adapterId: registration.id,
      version: registration.version,
      implementationDigest: await registry.implementationDigest(registration),
    })));
}

function selectCompatibleAdapterRefs(
  canonicalRefs: EvidenceAdapterRef[],
  expectedRefs: EvidenceAdapterRef[] | undefined,
  registry: EvidenceAdapterRegistry,
) {
  if (!expectedRefs) return canonicalRefs;
  const expectedByTuple = new Map(expectedRefs.map((ref) => [`${ref.adapterId}@${ref.version}`, ref]));
  if (expectedRefs.length !== canonicalRefs.length || expectedByTuple.size !== expectedRefs.length) {
    throw new AppError("EVIDENCE_ADAPTER_REF_MISMATCH", "고정된 Evidence adapter ref가 현재 registry와 일치하지 않습니다.", 409);
  }
  return canonicalRefs.map((canonicalRef) => {
    const expected = expectedByTuple.get(`${canonicalRef.adapterId}@${canonicalRef.version}`);
    const registration = registry.resolve(canonicalRef.adapterId, canonicalRef.version);
    if (!expected || !registry.isCompatibleImplementationDigest(registration, expected.implementationDigest)) {
      throw new AppError("EVIDENCE_ADAPTER_REF_MISMATCH", "고정된 Evidence adapter ref가 현재 registry와 일치하지 않습니다.", 409);
    }
    return { ...expected };
  });
}

const SERVER_OWNED_EVIDENCE_TELEMETRY_KEYS = [
  "observation",
  "adapterObservation",
  "adapterObservations",
  "adapterObservationVersion",
  "durationMs",
  "attemptCount",
  "outcome",
  "mode",
  "sourceEvidenceSnapshotId",
  "itemCount",
  "succeededItemCount",
  "failedItemCount",
  "missingItemCount",
  "freshnessCounts",
  "errorCodeCounts",
  "inputAuthority",
  "latencyMs",
  "collectedAttempts",
  "reusedCount",
  "unobservedSnapshotCount",
  "adapterMetrics",
  "evidenceCoverage",
] as const;

function withoutCallerSuppliedObservation(item: EvidenceItem): EvidenceItem {
  const sanitized = { ...item } as EvidenceItem & Record<string, unknown>;
  for (const key of SERVER_OWNED_EVIDENCE_TELEMETRY_KEYS) delete sanitized[key];
  const safeErrorCode = normalizeEvidenceErrorCode(item.errorCode);
  if (safeErrorCode) sanitized.errorCode = safeErrorCode;
  else delete sanitized.errorCode;
  return sanitized;
}

export async function collectEvidence(input: {
  requirements: EvidenceRequirement[];
  variables: Record<string, string>;
  capturedAt: string;
  expectedAdapterRefs?: EvidenceAdapterRef[];
  serverInputs?: readonly TrustedServerEvidenceInput[];
}, registry: EvidenceAdapterRegistry = evidenceAdapterRegistry,
clock: EvidenceObservationClock = serverMonotonicEvidenceClock) {
  assertEvidenceRequirements(input.requirements, registry);
  const canonicalAdapterRefs = await resolveEvidenceAdapterRefs(input.requirements, registry);
  const adapterRefs = selectCompatibleAdapterRefs(canonicalAdapterRefs, input.expectedAdapterRefs, registry);
  const refs = new Map(adapterRefs.map((ref) => [`${ref.adapterId}@${ref.version}`, ref]));
  const groups = await Promise.all(input.requirements.map(async (requirement) => {
    const registration = registry.resolveHistoricalRequirement(requirement.adapterId, requirement.adapterVersion);
    return (async () => {
    const authority = effectiveInputAuthority(registration);
    const effectiveRequirement = authority.kind === "caller_controlled"
      ? { ...requirement, trustTier: "unverified" as const }
      : requirement;
    const handlerVariables = authority.kind === "caller_controlled" ? input.variables : {};
    const serverInput = resolveTrustedServerEvidenceInput(authority, input.serverInputs ?? []);
    const adapterRef = refs.get(`${registration.id}@${registration.version}`);
    if (!adapterRef) throw new AppError("EVIDENCE_ADAPTER_REF_MISMATCH", "Evidence adapter ref를 만들지 못했습니다.", 500);
    let rawItems: EvidenceItem[];
    const startedAt = clock.now();
    try {
      rawItems = await registration.handler(
        effectiveRequirement,
        handlerVariables,
        input.capturedAt,
        serverInput,
      );
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(
        "EVIDENCE_ADAPTER_EXECUTION_FAILED",
        `Evidence adapter 실행에 실패했습니다: ${registration.id}@${registration.version}`,
        502,
        true,
      );
    }
    const durationMs = measuredEvidenceDurationMs(startedAt, clock.now());
    if (authority.kind === "caller_controlled"
      && rawItems.some((item) => item.trustTier !== "unverified")) {
      throw new AppError(
        "EVIDENCE_INPUT_AUTHORITY_INVALID",
        `Caller-controlled evidence cannot be promoted by ${registration.id}@${registration.version}.`,
        409,
      );
    }
    if (authority.kind === "server_owned"
      && rawItems.some((item) => item.publisher !== authority.publisher)) {
      throw new AppError(
        "EVIDENCE_INPUT_AUTHORITY_INVALID",
        `Server-owned evidence publisher does not match ${registration.id}@${registration.version}.`,
        409,
      );
    }
    const schemaIssues = validateJsonSchema(rawItems, registration.outputSchema);
    const invariantIssues = registrationUsesCurrentEvidenceItemContract(registration)
      ? validateCurrentEvidenceItemInvariants(rawItems, effectiveRequirement, input.capturedAt)
      : validateEvidenceItemInvariants(rawItems, effectiveRequirement, input.capturedAt);
    if (schemaIssues.length || invariantIssues.length) {
      throw new AppError(
        "EVIDENCE_ADAPTER_OUTPUT_INVALID",
        `Evidence adapter 출력이 올바르지 않습니다: ${[
          ...schemaIssues.map((issue) => `${issue.path || "/"}: ${issue.message}`),
          ...invariantIssues,
        ].join(" ")}`,
        502,
      );
    }
    const query = requirement.query?.trim() || requirement.id;
    const items = rawItems.map((rawItem) => ({
      ...withoutCallerSuppliedObservation(rawItem),
      requirementId: requirement.id,
      trustTier: effectiveRequirement.trustTier,
      capturedAt: input.capturedAt,
      adapterRef,
      query,
    }));
    return {
      items,
      observation: createCollectedAdapterObservation({
        adapterRef,
        requirementId: requirement.id,
        inputAuthority: authority,
        items,
        durationMs,
      }),
    };
    })().catch((error) => {
      rememberEvidenceAdapterFailure(error, {
        adapterId: registration.id,
        adapterVersion: registration.version,
        requirementId: requirement.id,
      });
      throw error;
    });
  }));
  const items = groups.flatMap((group) => group.items);
  const satisfiedIds = new Set(items
    .filter((item) => item.fetchStatus === "succeeded")
    .map((item) => item.requirementId));
  const required = input.requirements.filter((item) => item.required);
  return {
    items,
    adapterRefs,
    coverage: {
      required: required.length,
      satisfied: required.filter((item) => satisfiedIds.has(item.id)).length,
      missingRequirementIds: required.filter((item) => !satisfiedIds.has(item.id)).map((item) => item.id),
      adapterObservationVersion: ADAPTER_OBSERVATION_VERSION,
      adapterObservations: groups.map((group) => group.observation),
    },
  };
}

/**
 * Re-validates persisted evidence before a new run/retry/replay is derived.
 * Historical rows remain readable, while legacy caller-promoted evidence is
 * never silently elevated into a new execution lineage.
 */
export function assertEvidenceInputAuthorities(input: {
  requirements: EvidenceRequirement[];
  evidenceItems: EvidenceItem[];
  adapterRefs: EvidenceAdapterRef[];
}, registry: EvidenceAdapterRegistry = evidenceAdapterRegistry) {
  const requirements = new Map(input.requirements.map((requirement) => [requirement.id, requirement]));
  const refs = new Map(input.adapterRefs.map((ref) => [`${ref.adapterId}@${ref.version}`, ref]));
  for (const item of input.evidenceItems) {
    if (!item.requirementId) {
      throw new AppError("EVIDENCE_INPUT_AUTHORITY_INVALID", "Evidence requirement identity is unavailable.", 409);
    }
    const requirement = requirements.get(item.requirementId);
    if (!requirement) {
      throw new AppError("EVIDENCE_INPUT_AUTHORITY_INVALID", "Evidence requirement identity is unavailable.", 409);
    }
    const actualRef = item.adapterRef;
    if (!actualRef || actualRef.adapterId !== requirement.adapterId) {
      throw new AppError("EVIDENCE_INPUT_AUTHORITY_INVALID", "Evidence adapter identity is unavailable.", 409);
    }
    // Reuse resolves the immutable item/checkpoint pin, never a mutable current
    // default that may have advanced after the source run completed.
    const registration = registry.resolve(actualRef.adapterId, actualRef.version);
    const authority = effectiveInputAuthority(registration);
    const expectedRef = refs.get(`${registration.id}@${registration.version}`);
    if (!expectedRef
      || actualRef?.adapterId !== expectedRef.adapterId
      || actualRef?.version !== expectedRef.version
      || actualRef?.implementationDigest !== expectedRef.implementationDigest
      || !registry.isCompatibleImplementationDigest(registration, actualRef.implementationDigest)) {
      throw new AppError("EVIDENCE_INPUT_AUTHORITY_INVALID", "Evidence adapter identity is unavailable.", 409);
    }
    if (authority.kind === "caller_controlled" && item.trustTier !== "unverified") {
      throw new AppError("EVIDENCE_INPUT_AUTHORITY_INVALID", "Caller-controlled evidence cannot be reused as trusted evidence.", 409);
    }
    if (authority.kind === "server_owned" && item.publisher !== authority.publisher) {
      throw new AppError("EVIDENCE_INPUT_AUTHORITY_INVALID", "Server-owned evidence publisher identity is unavailable.", 409);
    }
  }
}

export async function listEvidenceAdapterDescriptors() {
  const { ensureDomainRegistryInitialized } = await import("./domainRegistry.ts");
  ensureDomainRegistryInitialized();
  return evidenceAdapterRegistry.descriptors();
}

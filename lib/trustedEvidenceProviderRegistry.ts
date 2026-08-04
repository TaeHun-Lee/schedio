import { createTrustedServerEvidenceInput, type TrustedServerEvidenceInput } from "./trustedServerEvidenceInput.ts";
import { snapshotStrictJsonData } from "./memoryUiSchema.ts";
import { AppError } from "./server/errors.ts";
import {
  portableSha256,
  type PortableSourceUnit,
} from "./portableSourceIdentity.ts";
import {
  assertExactSourceGraph,
  assertVerifiedTrustedPackAuthority,
  sourceAuthorityIdentity,
  type TrustedSourceAuthority,
  type VerifiedTrustedPackAuthority,
} from "./trustedPackAuthority.ts";
import type {
  DomainPackDescriptor,
  DomainPackRef,
  JsonValue,
  MemoryRecord,
  TrustedEvidenceProviderRef,
} from "@/types/domain";

const IDENTIFIER = /^[a-z0-9](?:[a-z0-9._-]{0,78}[a-z0-9])?$/;
const VERSION = /^[A-Za-z0-9](?:[A-Za-z0-9._+-]{0,118}[A-Za-z0-9])?$/;
const DIGEST = /^sha256:[a-f0-9]{64}$/;
const PROVIDER_REGISTRATION_KEYS = new Set([
  "id",
  "version",
  "implementationDigest",
  "configDigest",
  "secretBinding",
  "inputNamespace",
  "publisher",
  "policy",
  "dependencySources",
  "acquire",
]);
const REQUIRED_PROVIDER_REGISTRATION_KEYS = [
  "id",
  "version",
  "implementationDigest",
  "configDigest",
  "secretBinding",
  "inputNamespace",
  "publisher",
  "policy",
  "acquire",
] as const;
export type ProviderSourceUnit = PortableSourceUnit;

export interface TrustedProviderHttpRequest {
  url: string;
  headers: Readonly<Record<string, string>>;
  redirect: "manual";
  timeoutMs: number;
  signal: AbortSignal;
}

export interface TrustedProviderHttpResponse {
  status: number;
  contentType: string | null;
  redirected: boolean;
  body: ReadableStream<Uint8Array> | null;
}

export type TrustedProviderHttpTransport = (
  request: TrustedProviderHttpRequest,
) => Promise<TrustedProviderHttpResponse>;

export interface TrustedEvidenceProviderAcquireInput {
  capturedAt: string;
  memoryRecords: readonly MemoryRecord[];
  credential: string | undefined;
  transport: TrustedProviderHttpTransport;
}

export interface TrustedEvidenceProviderRegistration {
  id: string;
  version: string;
  implementationDigest: string;
  configDigest: string;
  secretBinding: string | null;
  inputNamespace: string;
  publisher: string;
  policy: JsonValue;
  dependencySources?: Readonly<Record<string, (...args: never[]) => unknown>>;
  acquire: (
    input: TrustedEvidenceProviderAcquireInput,
    ref: TrustedEvidenceProviderRef,
  ) => Promise<TrustedServerEvidenceInput>;
}

type RegisteredProvider = Readonly<{
  registration: TrustedEvidenceProviderRegistration;
  ref: TrustedEvidenceProviderRef;
}>;

type InitialExactProviderSourceGraph = (
  registration: TrustedEvidenceProviderRegistration,
  authority: VerifiedTrustedPackAuthority,
) => boolean;

function invalidRegistration(message = "Trusted evidence provider registration is invalid."): never {
  throw new AppError("EVIDENCE_PROVIDER_REGISTRATION_INVALID", message, 400);
}

function ownDataDescriptorValues(
  value: unknown,
  label: string,
  allowedKeys?: ReadonlySet<string>,
) {
  if ((typeof value !== "object" && typeof value !== "function") || value === null) {
    invalidRegistration(`${label} must be an object.`);
  }
  let descriptors: PropertyDescriptorMap;
  try {
    descriptors = Object.getOwnPropertyDescriptors(value);
  } catch {
    invalidRegistration(`${label} descriptors are unavailable.`);
  }
  const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of Reflect.ownKeys(descriptors)) {
    if (typeof key !== "string" || (allowedKeys && !allowedKeys.has(key))) {
      invalidRegistration(`${label} contains an unsupported property.`);
    }
    const descriptor = descriptors[key];
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
      invalidRegistration(`${label}.${key} must be an enumerable data property.`);
    }
    result[key] = descriptor.value;
  }
  return result;
}

function cloneProviderJson(
  value: unknown,
  label: string,
  depth = 0,
  budget = { nodes: 0 },
  ancestors: object[] = [],
): JsonValue {
  budget.nodes += 1;
  if (budget.nodes > 2_048 || depth > 32) invalidRegistration(`${label} exceeds JSON bounds.`);
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) invalidRegistration(`${label} contains a non-finite number.`);
    return value;
  }
  if (typeof value !== "object") invalidRegistration(`${label} must contain only JSON values.`);
  if (ancestors.includes(value)) invalidRegistration(`${label} must not contain cycles.`);
  const nextAncestors = [...ancestors, value];
  let descriptors: PropertyDescriptorMap;
  let prototype: object | null;
  try {
    descriptors = Object.getOwnPropertyDescriptors(value);
    prototype = Object.getPrototypeOf(value);
  } catch {
    invalidRegistration(`${label} JSON descriptors are unavailable.`);
  }
  if (Array.isArray(value)) {
    if (prototype !== Array.prototype) invalidRegistration(`${label} must use plain arrays.`);
    const lengthDescriptor = descriptors.length;
    const length = lengthDescriptor && "value" in lengthDescriptor ? lengthDescriptor.value : undefined;
    if (!Number.isSafeInteger(length) || length < 0 || length > 2_048) {
      invalidRegistration(`${label} array length is invalid.`);
    }
    const result: JsonValue[] = [];
    for (const key of Reflect.ownKeys(descriptors)) {
      if (key === "length") continue;
      if (typeof key !== "string" || !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= length) {
        invalidRegistration(`${label} contains an unsupported array property.`);
      }
    }
    for (let index = 0; index < length; index += 1) {
      const descriptor = descriptors[String(index)];
      if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
        invalidRegistration(`${label}[${index}] must be a dense enumerable data property.`);
      }
      result.push(cloneProviderJson(descriptor.value, `${label}[${index}]`, depth + 1, budget, nextAncestors));
    }
    return result;
  }
  if (prototype !== Object.prototype && prototype !== null) invalidRegistration(`${label} must use plain objects.`);
  const result: Record<string, JsonValue> = {};
  for (const key of Reflect.ownKeys(descriptors)) {
    if (typeof key !== "string") invalidRegistration(`${label} cannot contain symbol properties.`);
    const descriptor = descriptors[key];
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) {
      invalidRegistration(`${label}.${key} must be an enumerable data property.`);
    }
    result[key] = cloneProviderJson(descriptor.value, `${label}.${key}`, depth + 1, budget, nextAncestors);
  }
  return result;
}

function deepFreezeProviderValue<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value !== "object" || value === null || seen.has(value)) return value;
  seen.add(value);
  for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(value))) {
    if ("value" in descriptor) deepFreezeProviderValue(descriptor.value, seen);
  }
  return Object.freeze(value);
}

function snapshotProviderRegistration(
  input: TrustedEvidenceProviderRegistration,
): Readonly<TrustedEvidenceProviderRegistration> {
  const values = ownDataDescriptorValues(input, "Trusted evidence provider registration", PROVIDER_REGISTRATION_KEYS);
  for (const key of REQUIRED_PROVIDER_REGISTRATION_KEYS) {
    if (!Object.hasOwn(values, key)) invalidRegistration(`Trusted evidence provider registration.${key} is required.`);
  }
  const dependencyValues = values.dependencySources === undefined
    ? undefined
    : ownDataDescriptorValues(values.dependencySources, "Trusted evidence provider dependencySources");
  const dependencies = dependencyValues === undefined
    ? undefined
    : Object.freeze({ ...dependencyValues }) as Readonly<Record<string, (...args: never[]) => unknown>>;
  const policy = deepFreezeProviderValue(snapshotStrictJsonData(
    cloneProviderJson(values.policy, "Trusted evidence provider policy"),
    "Trusted evidence provider policy",
  ));
  return Object.freeze({
    id: values.id,
    version: values.version,
    implementationDigest: values.implementationDigest,
    configDigest: values.configDigest,
    secretBinding: values.secretBinding,
    inputNamespace: values.inputNamespace,
    publisher: values.publisher,
    policy,
    ...(dependencies === undefined ? {} : { dependencySources: dependencies }),
    acquire: values.acquire,
  }) as Readonly<TrustedEvidenceProviderRegistration>;
}

function exactPackRef(pack: DomainPackDescriptor): DomainPackRef {
  return Object.freeze({
    id: pack.manifest.id,
    version: pack.manifest.version,
    contractVersion: pack.manifest.contractVersion,
    implementationDigest: pack.manifest.implementationDigest,
  });
}

function packKey(pack: DomainPackDescriptor | DomainPackRef) {
  const ref = "manifest" in pack ? exactPackRef(pack) : pack;
  return `${ref.id}\u0000${ref.version}\u0000${ref.contractVersion}\u0000${ref.implementationDigest}`;
}

function providerKey(pack: DomainPackDescriptor | DomainPackRef, providerId: string, version: string) {
  return `${packKey(pack)}\u0000${providerId}\u0000${version}`;
}

function sameProviderRef(left: TrustedEvidenceProviderRef, right: TrustedEvidenceProviderRef) {
  return left.providerId === right.providerId
    && left.version === right.version
    && left.implementationDigest === right.implementationDigest
    && left.configDigest === right.configDigest
    && packKey(left.packRef) === packKey(right.packRef);
}

function lexical(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalJson(value: JsonValue): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).sort(([left], [right]) => lexical(left, right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function computeTrustedEvidenceProviderIdentityFromSnapshot(
  registration: TrustedEvidenceProviderRegistration,
  authority: TrustedSourceAuthority,
) {
  const sources = assertExactSourceGraph({
    handler: registration.acquire as ProviderSourceUnit,
    dependencies: registration.dependencySources,
    authority,
    label: "Evidence provider",
  });
  const implementationDigest = `sha256:${portableSha256(canonicalJson({
    id: registration.id,
    version: registration.version,
    sources,
  } as unknown as JsonValue))}`;
  const configDigest = `sha256:${portableSha256(canonicalJson({
    secretBinding: registration.secretBinding,
    inputNamespace: registration.inputNamespace,
    publisher: registration.publisher,
    policy: registration.policy,
  }))}`;
  return { implementationDigest, configDigest };
}

export function computeTrustedEvidenceProviderIdentity(
  registration: TrustedEvidenceProviderRegistration,
  authority: TrustedSourceAuthority,
) {
  return computeTrustedEvidenceProviderIdentityFromSnapshot(
    snapshotProviderRegistration(registration),
    authority,
  );
}

function providerIdentityFromAuthority(
  registration: TrustedEvidenceProviderRegistration,
  authority: TrustedSourceAuthority,
) {
  const dependencies = Object.entries(registration.dependencySources ?? {}).sort(([left], [right]) => lexical(left, right));
  const reviewedDependencies = Object.entries(authority.dependencies).sort(([left], [right]) => lexical(left, right));
  if (dependencies.length !== reviewedDependencies.length
    || dependencies.some(([name], index) => name !== reviewedDependencies[index]?.[0])) {
    throw new AppError("TRUSTED_SOURCE_GRAPH_MISMATCH", "Evidence provider dependency graph is not reviewed.", 400);
  }
  const sources = {
    handler: sourceAuthorityIdentity(authority.handler, "Evidence provider handler"),
    dependencies: Object.fromEntries(reviewedDependencies.map(([name, variants]) => [
      name,
      sourceAuthorityIdentity(variants, `Evidence provider dependency ${name}`),
    ])),
  };
  const implementationDigest = `sha256:${portableSha256(canonicalJson({
    id: registration.id,
    version: registration.version,
    sources,
  } as unknown as JsonValue))}`;
  const configDigest = `sha256:${portableSha256(canonicalJson({
    secretBinding: registration.secretBinding,
    inputNamespace: registration.inputNamespace,
    publisher: registration.publisher,
    policy: registration.policy,
  }))}`;
  return { implementationDigest, configDigest };
}

function assertProviderRegistrationShape(input: TrustedEvidenceProviderRegistration) {
  if (!IDENTIFIER.test(input.id)
    || !VERSION.test(input.version)
    || !DIGEST.test(input.implementationDigest)
    || !DIGEST.test(input.configDigest)
    || input.secretBinding !== null && !IDENTIFIER.test(input.secretBinding)
    || !IDENTIFIER.test(input.inputNamespace)
    || !input.publisher.trim()
    || input.publisher.length > 160
    || typeof input.acquire !== "function") {
    throw new AppError(
      "EVIDENCE_PROVIDER_REGISTRATION_INVALID",
      "Trusted evidence provider registration is invalid.",
      400,
    );
  }
}

function computeReviewedProviderIdentity(
  registration: TrustedEvidenceProviderRegistration,
  authority: VerifiedTrustedPackAuthority,
  sourceAuthority: TrustedSourceAuthority,
  mode: "raw-source" | "initial-exact-object",
  hasInitialExactSourceGraph: InitialExactProviderSourceGraph,
) {
  try {
    return computeTrustedEvidenceProviderIdentityFromSnapshot(registration, sourceAuthority);
  } catch (error) {
    if (!(mode === "initial-exact-object"
      && error instanceof AppError
      && error.code === "TRUSTED_SOURCE_IDENTITY_MISMATCH"
      && hasInitialExactSourceGraph(registration, authority))) throw error;
    return providerIdentityFromAuthority(registration, sourceAuthority);
  }
}

export function assertTrustedEvidenceProviderReviewedIdentity(
  registration: TrustedEvidenceProviderRegistration,
  authority: VerifiedTrustedPackAuthority,
) {
  const snapshot = snapshotProviderRegistration(registration);
  assertVerifiedTrustedPackAuthority(authority);
  assertProviderRegistrationShape(snapshot);
  const reviewed = authority.document.providers.find((entry) => (
    entry.id === snapshot.id && entry.version === snapshot.version
  ));
  if (!reviewed) {
    throw new AppError("EVIDENCE_PROVIDER_AUTHORITY_MISSING", "Trusted evidence provider is not reviewed.", 400);
  }
  const identity = providerIdentityFromAuthority(snapshot, reviewed.sources);
  if (identity.implementationDigest !== snapshot.implementationDigest
    || identity.configDigest !== snapshot.configDigest
    || identity.implementationDigest !== reviewed.implementationDigest
    || identity.configDigest !== reviewed.configDigest) {
    throw new AppError(
      "EVIDENCE_PROVIDER_IDENTITY_MISMATCH",
      "Trusted evidence provider identity does not match its implementation and configuration.",
      400,
    );
  }
  return identity;
}

function storedProviderFromSnapshot(
  pack: DomainPackDescriptor,
  input: Readonly<TrustedEvidenceProviderRegistration>,
  authority: VerifiedTrustedPackAuthority,
  mode: "raw-source" | "initial-exact-object",
  hasInitialExactSourceGraph: InitialExactProviderSourceGraph,
): RegisteredProvider {
  assertVerifiedTrustedPackAuthority(authority);
  assertProviderRegistrationShape(input);
  const reviewed = authority.document.providers.find((entry) => entry.id === input.id && entry.version === input.version);
  if (!reviewed) {
    throw new AppError("EVIDENCE_PROVIDER_AUTHORITY_MISSING", "Trusted evidence provider is not reviewed.", 400);
  }
  const identity = computeReviewedProviderIdentity(input, authority, reviewed.sources, mode, hasInitialExactSourceGraph);
  if (identity.implementationDigest !== input.implementationDigest
    || identity.configDigest !== input.configDigest
    || identity.implementationDigest !== reviewed.implementationDigest
    || identity.configDigest !== reviewed.configDigest) {
    throw new AppError(
      "EVIDENCE_PROVIDER_IDENTITY_MISMATCH",
      "Trusted evidence provider identity does not match its implementation and configuration.",
      400,
    );
  }
  const ref: TrustedEvidenceProviderRef = Object.freeze({
    providerId: input.id,
    version: input.version,
    implementationDigest: input.implementationDigest,
    configDigest: input.configDigest,
    packRef: exactPackRef(pack),
  });
  return Object.freeze({
    ref,
    registration: Object.freeze({
      id: input.id,
      version: input.version,
      implementationDigest: input.implementationDigest,
      configDigest: input.configDigest,
      secretBinding: input.secretBinding,
      inputNamespace: input.inputNamespace,
      publisher: input.publisher,
      policy: input.policy,
      dependencySources: input.dependencySources,
      acquire: input.acquire,
    }),
  });
}

export interface TrustedEvidenceProviderRegistry {
  register(
    pack: DomainPackDescriptor,
    registration: TrustedEvidenceProviderRegistration,
    authority: VerifiedTrustedPackAuthority,
  ): TrustedEvidenceProviderRef;
  assertCanRegister(
    pack: DomainPackDescriptor,
    registration: TrustedEvidenceProviderRegistration,
    authority: VerifiedTrustedPackAuthority,
  ): RegisteredProvider;
  assertIdentity(
    pack: DomainPackDescriptor,
    registration: TrustedEvidenceProviderRegistration,
    authority: VerifiedTrustedPackAuthority,
  ): RegisteredProvider;
  unregister(pack: DomainPackDescriptor, registration: TrustedEvidenceProviderRegistration): void;
  registrations(): RegisteredProvider[];
  refsForPack(pack: DomainPackDescriptor): TrustedEvidenceProviderRef[];
  resolve(pack: DomainPackDescriptor, expectedRef: TrustedEvidenceProviderRef): RegisteredProvider;
}

interface TrustedEvidenceProviderBootstrapHandle {
  register(
    pack: DomainPackDescriptor,
    registration: TrustedEvidenceProviderRegistration,
    authority: VerifiedTrustedPackAuthority,
  ): TrustedEvidenceProviderRef;
  assertCanRegister(
    pack: DomainPackDescriptor,
    registration: TrustedEvidenceProviderRegistration,
    authority: VerifiedTrustedPackAuthority,
  ): RegisteredProvider;
  assertIdentity(
    pack: DomainPackDescriptor,
    registration: TrustedEvidenceProviderRegistration,
    authority: VerifiedTrustedPackAuthority,
  ): RegisteredProvider;
}

class TrustedEvidenceProviderRegistryImplementation {
  readonly #providers = new Map<string, RegisteredProvider>();
  readonly #hasInitialExactSourceGraph: InitialExactProviderSourceGraph;

  constructor(hasInitialExactSourceGraph: InitialExactProviderSourceGraph) {
    this.#hasInitialExactSourceGraph = hasInitialExactSourceGraph;
  }

  #register(
    pack: DomainPackDescriptor,
    registration: Readonly<TrustedEvidenceProviderRegistration>,
    authority: VerifiedTrustedPackAuthority,
    mode: "raw-source" | "initial-exact-object",
  ) {
    if (pack.kind !== "predefined") {
      throw new AppError("EVIDENCE_PROVIDER_PACK_INVALID", "Only a Predefined Pack may own a provider.", 400);
    }
    const snapshot = storedProviderFromSnapshot(
      pack,
      registration,
      authority,
      mode,
      this.#hasInitialExactSourceGraph,
    );
    const key = providerKey(pack, registration.id, registration.version);
    if (this.#providers.has(key)) {
      throw new AppError("EVIDENCE_PROVIDER_DUPLICATE", "Exact evidence provider is already registered.", 409);
    }
    this.#providers.set(key, snapshot);
    return snapshot.ref;
  }

  register(
    pack: DomainPackDescriptor,
    registration: TrustedEvidenceProviderRegistration,
    authority: VerifiedTrustedPackAuthority,
  ) {
    return this.#register(pack, snapshotProviderRegistration(registration), authority, "raw-source");
  }

  registerInitial(
    pack: DomainPackDescriptor,
    registration: TrustedEvidenceProviderRegistration,
    authority: VerifiedTrustedPackAuthority,
  ) {
    return this.#register(pack, snapshotProviderRegistration(registration), authority, "initial-exact-object");
  }

  assertCanRegister(
    pack: DomainPackDescriptor,
    registration: TrustedEvidenceProviderRegistration,
    authority: VerifiedTrustedPackAuthority,
  ) {
    const registrationSnapshot = snapshotProviderRegistration(registration);
    const snapshot = storedProviderFromSnapshot(
      pack,
      registrationSnapshot,
      authority,
      "raw-source",
      this.#hasInitialExactSourceGraph,
    );
    const key = providerKey(pack, registrationSnapshot.id, registrationSnapshot.version);
    if (this.#providers.has(key)) {
      throw new AppError("EVIDENCE_PROVIDER_DUPLICATE", "Exact evidence provider is already registered.", 409);
    }
    return snapshot;
  }

  assertCanRegisterInitial(
    pack: DomainPackDescriptor,
    registration: TrustedEvidenceProviderRegistration,
    authority: VerifiedTrustedPackAuthority,
  ) {
    const registrationSnapshot = snapshotProviderRegistration(registration);
    const snapshot = storedProviderFromSnapshot(
      pack,
      registrationSnapshot,
      authority,
      "initial-exact-object",
      this.#hasInitialExactSourceGraph,
    );
    const key = providerKey(pack, registrationSnapshot.id, registrationSnapshot.version);
    if (this.#providers.has(key)) {
      throw new AppError("EVIDENCE_PROVIDER_DUPLICATE", "Exact evidence provider is already registered.", 409);
    }
    return snapshot;
  }

  assertIdentity(
    pack: DomainPackDescriptor,
    registration: TrustedEvidenceProviderRegistration,
    authority: VerifiedTrustedPackAuthority,
  ) {
    return storedProviderFromSnapshot(
      pack,
      snapshotProviderRegistration(registration),
      authority,
      "raw-source",
      this.#hasInitialExactSourceGraph,
    );
  }

  assertInitialIdentity(
    pack: DomainPackDescriptor,
    registration: TrustedEvidenceProviderRegistration,
    authority: VerifiedTrustedPackAuthority,
  ) {
    return storedProviderFromSnapshot(
      pack,
      snapshotProviderRegistration(registration),
      authority,
      "initial-exact-object",
      this.#hasInitialExactSourceGraph,
    );
  }

  unregister(pack: DomainPackDescriptor, registration: TrustedEvidenceProviderRegistration) {
    const snapshot = snapshotProviderRegistration(registration);
    this.#providers.delete(providerKey(pack, snapshot.id, snapshot.version));
  }

  registrations() {
    return [...this.#providers.values()];
  }

  refsForPack(pack: DomainPackDescriptor) {
    const owner = packKey(pack);
    return [...this.#providers.values()]
      .filter(({ ref }) => packKey(ref.packRef) === owner)
      .map(({ ref }) => ref);
  }

  resolve(pack: DomainPackDescriptor, expectedRef: TrustedEvidenceProviderRef) {
    const found = this.#providers.get(providerKey(pack, expectedRef.providerId, expectedRef.version));
    if (!found || !sameProviderRef(found.ref, expectedRef)) {
      throw new AppError(
        "EVIDENCE_PROVIDER_REF_MISMATCH",
        "The exact Pack-bound evidence provider is unavailable.",
        409,
      );
    }
    return found;
  }
}

export function createTrustedEvidenceProviderRegistryBundle(options?: {
  hasInitialExactSourceGraph?: InitialExactProviderSourceGraph;
}) {
  const implementation = new TrustedEvidenceProviderRegistryImplementation(
    options?.hasInitialExactSourceGraph ?? (() => false),
  );
  const registry: TrustedEvidenceProviderRegistry = Object.freeze({
    register: implementation.register.bind(implementation),
    assertCanRegister: implementation.assertCanRegister.bind(implementation),
    assertIdentity: implementation.assertIdentity.bind(implementation),
    unregister: implementation.unregister.bind(implementation),
    registrations: implementation.registrations.bind(implementation),
    refsForPack: implementation.refsForPack.bind(implementation),
    resolve: implementation.resolve.bind(implementation),
  });
  const bootstrap: TrustedEvidenceProviderBootstrapHandle = Object.freeze({
    register: implementation.registerInitial.bind(implementation),
    assertCanRegister: implementation.assertCanRegisterInitial.bind(implementation),
    assertIdentity: implementation.assertInitialIdentity.bind(implementation),
  });
  return Object.freeze({ registry, bootstrap });
}

export async function defaultTrustedProviderTransport(
  request: TrustedProviderHttpRequest,
): Promise<TrustedProviderHttpResponse> {
  const response = await fetch(request.url, {
    method: "GET",
    headers: request.headers,
    redirect: request.redirect,
    signal: request.signal,
  });
  return {
    status: response.status,
    contentType: response.headers.get("content-type"),
    redirected: response.redirected,
    body: response.body,
  };
}

export function providerInput(
  namespace: string,
  publisher: string,
  values: Record<string, JsonValue>,
) {
  return createTrustedServerEvidenceInput({ namespace, publisher, values });
}

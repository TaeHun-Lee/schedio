import { AppError } from "./server/errors.ts";
import { portableSha256 } from "./portableSourceIdentity.ts";
import {
  assertExactSourceGraph,
  assertVerifiedTrustedPackAuthority,
  canonicalAuthorityJson,
  sourceAuthorityIdentity,
  type TrustedSourceAuthority,
  type VerifiedTrustedPackAuthority,
} from "./trustedPackAuthority.ts";
import type {
  CalendarProviderDescriptor,
  CalendarProviderRef,
  DomainPackDescriptor,
  DomainPackRef,
  JsonValue,
} from "@/types/domain";
import type {
  CalendarProviderOccurrenceAdjustment,
  CalendarProviderOccurrenceInput,
} from "@/types/schedule";

export type CalendarProviderRegistryErrorCode =
  | "CALENDAR_PROVIDER_REGISTRATION_INVALID"
  | "CALENDAR_PROVIDER_AUTHORITY_MISSING"
  | "CALENDAR_PROVIDER_IDENTITY_MISMATCH"
  | "CALENDAR_PROVIDER_DUPLICATE"
  | "CALENDAR_PROVIDER_REFERENCE_INVALID"
  | "CALENDAR_PROVIDER_NOT_FOUND"
  | "CALENDAR_PROVIDER_REF_MISMATCH"
  | "CALENDAR_PROVIDER_TIMEZONE_MISMATCH"
  | "CALENDAR_PROVIDER_COVERAGE_UNAVAILABLE"
  | "CALENDAR_PROVIDER_EXECUTION_FAILED"
  | "CALENDAR_PROVIDER_OUTPUT_INVALID";

export class CalendarProviderRegistryError extends Error {
  readonly code: CalendarProviderRegistryErrorCode;

  constructor(code: CalendarProviderRegistryErrorCode) {
    super(code);
    this.code = code;
    this.name = "CalendarProviderRegistryError";
  }
}

export interface TrustedCalendarProviderRegistration extends CalendarProviderRef {
  label: string;
  description: string;
  aliases?: readonly string[];
  supportedTimezones: readonly string[];
  coverage: Readonly<CalendarProviderDescriptor["coverage"]>;
  dependencySources?: Readonly<Record<string, (...args: never[]) => unknown>>;
  adjustOccurrence: (
    input: Readonly<CalendarProviderOccurrenceInput>,
  ) => CalendarProviderOccurrenceAdjustment;
}

interface StoredCalendarProvider {
  descriptor: Readonly<CalendarProviderDescriptor>;
  adjustOccurrence: TrustedCalendarProviderRegistration["adjustOccurrence"];
}

export interface ResolvedCalendarProvider {
  readonly descriptor: Readonly<CalendarProviderDescriptor>;
  adjustOccurrence(
    input: Readonly<CalendarProviderOccurrenceInput>,
  ): Readonly<CalendarProviderOccurrenceAdjustment>;
}

export interface PreparedCalendarProviderBatch {
  readonly descriptors: ReadonlyArray<Readonly<CalendarProviderDescriptor>>;
}

export interface CalendarProviderRegistry {
  resolve(reference: string): ResolvedCalendarProvider;
  canonicalReference(reference: string): string;
  descriptors(): ReadonlyArray<Readonly<CalendarProviderDescriptor>>;
}

export interface LocalCalendarProviderRegistry extends CalendarProviderRegistry {
  assertCanRegister(
    pack: DomainPackDescriptor,
    registrations: readonly TrustedCalendarProviderRegistration[],
    authority: VerifiedTrustedPackAuthority,
  ): PreparedCalendarProviderBatch;
  commitPrepared(prepared: PreparedCalendarProviderBatch): void;
  registerFromDomainPack(
    pack: DomainPackDescriptor,
    registrations: readonly TrustedCalendarProviderRegistration[],
    authority: VerifiedTrustedPackAuthority,
  ): void;
  unregisterDomainPack(pack: DomainPackDescriptor): void;
}

interface CalendarProviderMutationHandle {
  assertCanRegister(
    pack: DomainPackDescriptor,
    registrations: readonly TrustedCalendarProviderRegistration[],
    authority: VerifiedTrustedPackAuthority,
  ): PreparedCalendarProviderBatch;
  commitPrepared(prepared: PreparedCalendarProviderBatch): void;
  registerFromDomainPack(
    pack: DomainPackDescriptor,
    registrations: readonly TrustedCalendarProviderRegistration[],
    authority: VerifiedTrustedPackAuthority,
  ): void;
  unregisterDomainPack(pack: DomainPackDescriptor): void;
}

type InitialExactCalendarSourceGraph = (
  registration: TrustedCalendarProviderRegistration,
  authority: VerifiedTrustedPackAuthority,
) => boolean;

type BindInitialCalendarSourceGraph = (
  registration: TrustedCalendarProviderRegistration,
  authority: VerifiedTrustedPackAuthority,
) => void;

interface CalendarProviderBootstrapHandle {
  assertCanRegister(
    pack: DomainPackDescriptor,
    registrations: readonly TrustedCalendarProviderRegistration[],
    authority: VerifiedTrustedPackAuthority,
  ): PreparedCalendarProviderBatch;
  registerFromDomainPack(
    pack: DomainPackDescriptor,
    registrations: readonly TrustedCalendarProviderRegistration[],
    authority: VerifiedTrustedPackAuthority,
  ): void;
}

const PROVIDER_ID = /^[a-z0-9][a-z0-9._-]{0,119}$/;
const PROVIDER_VERSION = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,118}[A-Za-z0-9]$|^[A-Za-z0-9]$/;
const SHA256 = /^sha256:[a-f0-9]{64}$/;
const LEGACY_ALIAS = /^[A-Za-z0-9._:/-]{1,320}$/;
const DATE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const IANA_TIMEZONE = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+.-]+)+$|^UTC$/;
const EXACT_REF = /^calendar-provider\/([a-z0-9][a-z0-9._-]{0,119})\/([A-Za-z0-9][A-Za-z0-9._+-]{0,118}[A-Za-z0-9]|[A-Za-z0-9])\/(sha256:[a-f0-9]{64})$/;
const REGISTRATION_KEYS = new Set([
  "id",
  "version",
  "implementationDigest",
  "label",
  "description",
  "aliases",
  "supportedTimezones",
  "coverage",
  "dependencySources",
  "adjustOccurrence",
]);
const REQUIRED_REGISTRATION_KEYS = [
  "id",
  "version",
  "implementationDigest",
  "label",
  "description",
  "supportedTimezones",
  "coverage",
  "adjustOccurrence",
] as const;
const COVERAGE_KEYS = new Set(["startDate", "endDate", "reviewedAt", "sourceUrls"]);
const REQUIRED_COVERAGE_KEYS = ["startDate", "endDate", "reviewedAt", "sourceUrls"] as const;
const SNAPSHOTTED_REGISTRATIONS = new WeakSet<object>();
const SNAPSHOTTED_REGISTRATION_ARRAYS = new WeakSet<object>();

const GENERIC_PACK_REF: DomainPackRef = Object.freeze({
  id: "generic",
  version: "1.0.0",
  contractVersion: "1.0",
  implementationDigest: "sha256:8b9d01f6092c0d401dc48f5a1529d88b3c6de72e57269a632557438973bf2437",
});

function fail(code: CalendarProviderRegistryErrorCode): never {
  throw new CalendarProviderRegistryError(code);
}

function invalidRegistration(): never {
  fail("CALENDAR_PROVIDER_REGISTRATION_INVALID");
}

function exactKey(id: string, version: string) {
  return `${id}\u0000${version}`;
}

function packKey(pack: DomainPackDescriptor | DomainPackRef) {
  const ref = "manifest" in pack ? pack.manifest : pack;
  return `${ref.id}\u0000${ref.version}\u0000${ref.contractVersion}\u0000${ref.implementationDigest}`;
}

function exactPackRef(pack: DomainPackDescriptor): Readonly<DomainPackRef> {
  return Object.freeze({
    id: pack.manifest.id,
    version: pack.manifest.version,
    contractVersion: pack.manifest.contractVersion,
    implementationDigest: pack.manifest.implementationDigest,
  });
}

function ownDataDescriptorValues(
  value: unknown,
  allowedKeys: ReadonlySet<string> | undefined,
): Record<string, unknown> {
  if (!value || typeof value !== "object") invalidRegistration();
  let descriptors: Record<PropertyKey, PropertyDescriptor>;
  let prototype: object | null;
  try {
    descriptors = Object.getOwnPropertyDescriptors(value) as unknown as Record<PropertyKey, PropertyDescriptor>;
    prototype = Object.getPrototypeOf(value);
  } catch {
    invalidRegistration();
  }
  if (prototype !== Object.prototype && prototype !== null) invalidRegistration();
  const values: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of Reflect.ownKeys(descriptors)) {
    if (typeof key !== "string" || (allowedKeys && !allowedKeys.has(key))) invalidRegistration();
    const descriptor = descriptors[key];
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) invalidRegistration();
    values[key] = descriptor.value;
  }
  return values;
}

function snapshotStringArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) invalidRegistration();
  let descriptors: Record<PropertyKey, PropertyDescriptor>;
  let prototype: object | null;
  try {
    descriptors = Object.getOwnPropertyDescriptors(value) as unknown as Record<PropertyKey, PropertyDescriptor>;
    prototype = Object.getPrototypeOf(value);
  } catch {
    invalidRegistration();
  }
  if (prototype !== Array.prototype) invalidRegistration();
  const lengthDescriptor = descriptors.length;
  const length = lengthDescriptor && "value" in lengthDescriptor ? lengthDescriptor.value : undefined;
  if (!Number.isSafeInteger(length) || length < 0 || length > 2_048) invalidRegistration();
  const keys = Reflect.ownKeys(descriptors).filter((key) => key !== "length");
  if (keys.length !== length) invalidRegistration();
  const result: string[] = [];
  for (let index = 0; index < length; index += 1) {
    const descriptor = descriptors[String(index)];
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable
      || typeof descriptor.value !== "string") invalidRegistration();
    result.push(descriptor.value);
  }
  if (keys.some((key) => (
    typeof key !== "string"
    || !/^(0|[1-9]\d*)$/.test(key)
    || Number(key) >= length
  ))) invalidRegistration();
  return Object.freeze(result);
}

function snapshotCoverage(value: unknown): Readonly<CalendarProviderDescriptor["coverage"]> {
  const values = ownDataDescriptorValues(value, COVERAGE_KEYS);
  for (const key of REQUIRED_COVERAGE_KEYS) {
    if (!Object.hasOwn(values, key)) invalidRegistration();
  }
  return Object.freeze({
    startDate: values.startDate as string,
    endDate: values.endDate as string,
    reviewedAt: values.reviewedAt as string,
    sourceUrls: snapshotStringArray(values.sourceUrls) as string[],
  });
}

function snapshotDependencies(
  value: unknown,
): Readonly<Record<string, (...args: never[]) => unknown>> {
  const values = ownDataDescriptorValues(value, undefined);
  const result = Object.create(null) as Record<string, (...args: never[]) => unknown>;
  for (const [name, source] of Object.entries(values)) {
    if (!name || typeof source !== "function") invalidRegistration();
    Object.defineProperty(result, name, {
      value: source,
      enumerable: true,
      configurable: false,
      writable: false,
    });
  }
  return Object.freeze(result);
}

export function snapshotTrustedCalendarProviderRegistration(
  input: TrustedCalendarProviderRegistration,
): Readonly<TrustedCalendarProviderRegistration> {
  if (input && typeof input === "object" && SNAPSHOTTED_REGISTRATIONS.has(input)) return input;
  const values = ownDataDescriptorValues(input, REGISTRATION_KEYS);
  for (const key of REQUIRED_REGISTRATION_KEYS) {
    if (!Object.hasOwn(values, key)) invalidRegistration();
  }
  const snapshot = Object.freeze({
    id: values.id,
    version: values.version,
    implementationDigest: values.implementationDigest,
    label: values.label,
    description: values.description,
    ...(values.aliases === undefined ? {} : { aliases: snapshotStringArray(values.aliases) }),
    supportedTimezones: snapshotStringArray(values.supportedTimezones),
    coverage: snapshotCoverage(values.coverage),
    ...(values.dependencySources === undefined
      ? {}
      : { dependencySources: snapshotDependencies(values.dependencySources) }),
    adjustOccurrence: values.adjustOccurrence,
  }) as Readonly<TrustedCalendarProviderRegistration>;
  SNAPSHOTTED_REGISTRATIONS.add(snapshot);
  return snapshot;
}

export function snapshotTrustedCalendarProviderRegistrations(
  input: readonly TrustedCalendarProviderRegistration[],
): readonly TrustedCalendarProviderRegistration[] {
  if (input && typeof input === "object" && SNAPSHOTTED_REGISTRATION_ARRAYS.has(input)) return input;
  if (!Array.isArray(input)) invalidRegistration();
  let descriptors: Record<PropertyKey, PropertyDescriptor>;
  let prototype: object | null;
  try {
    descriptors = Object.getOwnPropertyDescriptors(input) as unknown as Record<PropertyKey, PropertyDescriptor>;
    prototype = Object.getPrototypeOf(input);
  } catch {
    invalidRegistration();
  }
  if (prototype !== Array.prototype) invalidRegistration();
  const lengthDescriptor = descriptors.length;
  const length = lengthDescriptor && "value" in lengthDescriptor ? lengthDescriptor.value : undefined;
  if (!Number.isSafeInteger(length) || length < 1 || length > 128) invalidRegistration();
  const keys = Reflect.ownKeys(descriptors).filter((key) => key !== "length");
  if (keys.length !== length || keys.some((key) => (
    typeof key !== "string"
    || !/^(0|[1-9]\d*)$/.test(key)
    || Number(key) >= length
  ))) invalidRegistration();
  const result: TrustedCalendarProviderRegistration[] = [];
  for (let index = 0; index < length; index += 1) {
    const descriptor = descriptors[String(index)];
    if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) invalidRegistration();
    result.push(snapshotTrustedCalendarProviderRegistration(
      descriptor.value as TrustedCalendarProviderRegistration,
    ));
  }
  const snapshot = Object.freeze(result);
  SNAPSHOTTED_REGISTRATION_ARRAYS.add(snapshot);
  return snapshot;
}

function assertRegistrationShape(registration: TrustedCalendarProviderRegistration) {
  const aliases = registration.aliases ?? [];
  const coverage = registration.coverage;
  if (
    !PROVIDER_ID.test(registration.id)
    || !PROVIDER_VERSION.test(registration.version)
    || !SHA256.test(registration.implementationDigest)
    || typeof registration.label !== "string"
    || !registration.label.trim()
    || registration.label.length > 120
    || typeof registration.description !== "string"
    || !registration.description.trim()
    || registration.description.length > 500
    || typeof registration.adjustOccurrence !== "function"
    || aliases.some((alias) => !LEGACY_ALIAS.test(alias) || EXACT_REF.test(alias))
    || new Set(aliases).size !== aliases.length
    || registration.supportedTimezones.length === 0
    || registration.supportedTimezones.some((timezone) => !IANA_TIMEZONE.test(timezone))
    || new Set(registration.supportedTimezones).size !== registration.supportedTimezones.length
    || !DATE.test(coverage.startDate)
    || !DATE.test(coverage.endDate)
    || coverage.startDate > coverage.endDate
    || !DATE.test(coverage.reviewedAt)
    || coverage.sourceUrls.length === 0
    || coverage.sourceUrls.some((url) => !/^https:\/\//.test(url))
  ) {
    invalidRegistration();
  }
}

function snapshotDescriptor(
  packRef: DomainPackRef,
  registration: TrustedCalendarProviderRegistration,
): Readonly<CalendarProviderDescriptor> {
  return Object.freeze({
    id: registration.id,
    version: registration.version,
    implementationDigest: registration.implementationDigest,
    sourcePackRef: packRef,
    label: registration.label,
    description: registration.description,
    aliases: (registration.aliases ?? Object.freeze([])) as string[],
    supportedTimezones: registration.supportedTimezones as string[],
    coverage: registration.coverage as CalendarProviderDescriptor["coverage"],
  });
}

function calendarSourceGraphFromAuthority(
  registration: TrustedCalendarProviderRegistration,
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
      `Calendar provider ${registration.id}@${registration.version} dependency graph is not reviewed.`,
      400,
    );
  }
  return {
    handler: sourceAuthorityIdentity(
      authority.handler,
      `Calendar provider ${registration.id}@${registration.version} handler`,
    ),
    dependencies: Object.fromEntries(reviewedDependencies.map(([name, variants]) => [
      name,
      sourceAuthorityIdentity(
        variants,
        `Calendar provider ${registration.id}@${registration.version} dependency ${name}`,
      ),
    ])),
  };
}

function calendarIdentity(
  registration: TrustedCalendarProviderRegistration,
  sources: ReturnType<typeof calendarSourceGraphFromAuthority>,
) {
  return `sha256:${portableSha256(canonicalAuthorityJson({
    id: registration.id,
    version: registration.version,
    label: registration.label,
    description: registration.description,
    aliases: [...(registration.aliases ?? [])],
    supportedTimezones: [...registration.supportedTimezones],
    coverage: registration.coverage,
    sources,
  } as unknown as JsonValue))}`;
}

function computeCalendarIdentityFromSnapshot(
  registration: TrustedCalendarProviderRegistration,
  authority: TrustedSourceAuthority,
) {
  const sources = assertExactSourceGraph({
    handler: registration.adjustOccurrence as (...args: never[]) => unknown,
    dependencies: registration.dependencySources,
    authority,
    label: `Calendar provider ${registration.id}@${registration.version}`,
  });
  return calendarIdentity(registration, sources);
}

export function computeTrustedCalendarProviderIdentity(
  registration: TrustedCalendarProviderRegistration,
  authority: TrustedSourceAuthority,
) {
  const snapshot = snapshotTrustedCalendarProviderRegistration(registration);
  assertRegistrationShape(snapshot);
  return computeCalendarIdentityFromSnapshot(snapshot, authority);
}

function reviewedCalendarIdentity(
  registration: TrustedCalendarProviderRegistration,
  authority: TrustedSourceAuthority,
) {
  return calendarIdentity(registration, calendarSourceGraphFromAuthority(registration, authority));
}

export function assertTrustedCalendarProviderReviewedIdentity(
  registration: TrustedCalendarProviderRegistration,
  authority: VerifiedTrustedPackAuthority,
) {
  const snapshot = snapshotTrustedCalendarProviderRegistration(registration);
  assertVerifiedTrustedPackAuthority(authority);
  assertRegistrationShape(snapshot);
  const reviewed = authority.document.calendars?.find((entry) => (
    entry.id === snapshot.id && entry.version === snapshot.version
  ));
  if (!reviewed) fail("CALENDAR_PROVIDER_AUTHORITY_MISSING");
  const digest = reviewedCalendarIdentity(snapshot, reviewed.sources);
  if (digest !== snapshot.implementationDigest || digest !== reviewed.implementationDigest) {
    fail("CALENDAR_PROVIDER_IDENTITY_MISMATCH");
  }
  return digest;
}

function validateCalendarProviderAdjustmentFromSnapshot(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    fail("CALENDAR_PROVIDER_OUTPUT_INVALID");
  }
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const keys = Reflect.ownKeys(descriptors);
  if (keys.some((key) => typeof key !== "string" || (key !== "closed" && key !== "adjustedTime"))) {
    fail("CALENDAR_PROVIDER_OUTPUT_INVALID");
  }
  const closed = descriptors.closed;
  const adjustedTime = descriptors.adjustedTime;
  if (!closed || !("value" in closed) || !closed.enumerable || typeof closed.value !== "boolean"
    || (adjustedTime && (!("value" in adjustedTime) || !adjustedTime.enumerable
      || typeof adjustedTime.value !== "string" || !TIME.test(adjustedTime.value)))
    || (closed.value && adjustedTime)) {
    fail("CALENDAR_PROVIDER_OUTPUT_INVALID");
  }
  return Object.freeze({
    closed: closed.value,
    ...(adjustedTime === undefined ? {} : { adjustedTime: adjustedTime.value as string }),
  });
}

export function validateCalendarProviderAdjustment(value: unknown) {
  return validateCalendarProviderAdjustmentFromSnapshot(value);
}

export function formatCalendarProviderRef(ref: CalendarProviderRef) {
  if (!PROVIDER_ID.test(ref.id) || !PROVIDER_VERSION.test(ref.version) || !SHA256.test(ref.implementationDigest)) {
    fail("CALENDAR_PROVIDER_REFERENCE_INVALID");
  }
  return `calendar-provider/${ref.id}/${ref.version}/${ref.implementationDigest}`;
}

export function parseCalendarProviderRef(value: string): CalendarProviderRef {
  const match = EXACT_REF.exec(value);
  if (!match) fail("CALENDAR_PROVIDER_REFERENCE_INVALID");
  return Object.freeze({ id: match[1], version: match[2], implementationDigest: match[3] });
}

class CalendarProviderRegistryImplementation {
  readonly #providers = new Map<string, StoredCalendarProvider>();
  readonly #aliases = new Map<string, StoredCalendarProvider>();
  readonly #prepared = new WeakMap<object, readonly StoredCalendarProvider[]>();
  readonly #consumed = new WeakSet<object>();
  readonly #hasInitialExactSourceGraph: InitialExactCalendarSourceGraph;
  readonly #bindInitialExactSourceGraph: BindInitialCalendarSourceGraph;

  constructor(options?: {
    includeCompatibilityProvider?: boolean;
    hasInitialExactSourceGraph?: InitialExactCalendarSourceGraph;
    bindInitialExactSourceGraph?: BindInitialCalendarSourceGraph;
  }) {
    this.#hasInitialExactSourceGraph = options?.hasInitialExactSourceGraph ?? (() => false);
    this.#bindInitialExactSourceGraph = options?.bindInitialExactSourceGraph ?? (() => undefined);
    if (options?.includeCompatibilityProvider) this.#registerCompatibilityProvider();
  }

  #registerCompatibilityProvider() {
    const registration = snapshotTrustedCalendarProviderRegistration({
      id: "generic_weekday_compatibility",
      version: "1.0.0",
      implementationDigest: "sha256:dee71218d8fa167436f21dbe40053bc0d658a188ae7319d72eea73f41463a69c",
      label: "No provider (weekday compatibility)",
      description: "Uses the schedule weekday and user-maintained holiday list only.",
      aliases: ["generic/business-days/v1"],
      supportedTimezones: ["Asia/Seoul", "America/New_York", "Europe/London", "UTC"],
      coverage: {
        startDate: "1970-01-01",
        endDate: "9999-12-31",
        reviewedAt: "2026-07-30",
        sourceUrls: ["https://www.iana.org/time-zones"],
      },
      adjustOccurrence() { return { closed: false }; },
    });
    const descriptor = snapshotDescriptor(GENERIC_PACK_REF, registration);
    const stored = Object.freeze({
      descriptor,
      adjustOccurrence: registration.adjustOccurrence,
    });
    this.#providers.set(exactKey(descriptor.id, descriptor.version), stored);
    descriptor.aliases.forEach((alias) => this.#aliases.set(alias, stored));
  }

  #storedFromSnapshot(
    pack: DomainPackDescriptor,
    registration: TrustedCalendarProviderRegistration,
    authority: VerifiedTrustedPackAuthority,
    mode: "raw-source" | "initial-exact-object",
  ): StoredCalendarProvider {
    assertVerifiedTrustedPackAuthority(authority);
    assertRegistrationShape(registration);
    if (pack.kind !== "predefined" || packKey(pack) !== packKey(authority.document.pack.ref)) {
      invalidRegistration();
    }
    const reviewed = authority.document.calendars?.find((entry) => (
      entry.id === registration.id && entry.version === registration.version
    ));
    if (!reviewed) fail("CALENDAR_PROVIDER_AUTHORITY_MISSING");
    if (mode === "initial-exact-object") {
      const reviewedDigest = reviewedCalendarIdentity(registration, reviewed.sources);
      if (reviewedDigest !== registration.implementationDigest
        || reviewedDigest !== reviewed.implementationDigest) {
        fail("CALENDAR_PROVIDER_IDENTITY_MISMATCH");
      }
      this.#bindInitialExactSourceGraph(registration, authority);
    }
    let digest: string;
    try {
      digest = computeCalendarIdentityFromSnapshot(registration, reviewed.sources);
    } catch (error) {
      if (!(mode === "initial-exact-object"
        && error instanceof AppError
        && error.code === "TRUSTED_SOURCE_IDENTITY_MISMATCH"
        && this.#hasInitialExactSourceGraph(registration, authority))) throw error;
      digest = reviewedCalendarIdentity(registration, reviewed.sources);
    }
    if (digest !== registration.implementationDigest || digest !== reviewed.implementationDigest) {
      fail("CALENDAR_PROVIDER_IDENTITY_MISMATCH");
    }
    return Object.freeze({
      descriptor: snapshotDescriptor(exactPackRef(pack), registration),
      adjustOccurrence: registration.adjustOccurrence,
    });
  }

  #prepare(
    pack: DomainPackDescriptor,
    registrations: readonly TrustedCalendarProviderRegistration[],
    authority: VerifiedTrustedPackAuthority,
    mode: "raw-source" | "initial-exact-object",
  ) {
    const snapshots = snapshotTrustedCalendarProviderRegistrations(registrations);
    const pending = snapshots.map((registration) => (
      this.#storedFromSnapshot(pack, registration, authority, mode)
    ));
    const pendingKeys = new Set<string>();
    const pendingAliases = new Set<string>();
    for (const stored of pending) {
      const key = exactKey(stored.descriptor.id, stored.descriptor.version);
      if (this.#providers.has(key) || pendingKeys.has(key)
        || stored.descriptor.aliases.some((alias) => this.#aliases.has(alias) || pendingAliases.has(alias))) {
        fail("CALENDAR_PROVIDER_DUPLICATE");
      }
      pendingKeys.add(key);
      stored.descriptor.aliases.forEach((alias) => pendingAliases.add(alias));
    }
    const token = Object.freeze({
      descriptors: Object.freeze(pending.map(({ descriptor }) => descriptor)),
    });
    this.#prepared.set(token, Object.freeze(pending));
    return token;
  }

  assertCanRegister(
    pack: DomainPackDescriptor,
    registrations: readonly TrustedCalendarProviderRegistration[],
    authority: VerifiedTrustedPackAuthority,
  ) {
    return this.#prepare(pack, registrations, authority, "raw-source");
  }

  assertCanRegisterInitial(
    pack: DomainPackDescriptor,
    registrations: readonly TrustedCalendarProviderRegistration[],
    authority: VerifiedTrustedPackAuthority,
  ) {
    return this.#prepare(pack, registrations, authority, "initial-exact-object");
  }

  commitPrepared(prepared: PreparedCalendarProviderBatch) {
    const pending = this.#prepared.get(prepared);
    if (!pending || this.#consumed.has(prepared)) invalidRegistration();
    this.#consumed.add(prepared);
    const inserted: StoredCalendarProvider[] = [];
    try {
      for (const stored of pending) {
        const key = exactKey(stored.descriptor.id, stored.descriptor.version);
        if (this.#providers.has(key)
          || stored.descriptor.aliases.some((alias) => this.#aliases.has(alias))) {
          fail("CALENDAR_PROVIDER_DUPLICATE");
        }
        inserted.push(stored);
        this.#providers.set(key, stored);
        stored.descriptor.aliases.forEach((alias) => this.#aliases.set(alias, stored));
      }
    } catch (error) {
      [...inserted].reverse().forEach((stored) => {
        this.#providers.delete(exactKey(stored.descriptor.id, stored.descriptor.version));
        stored.descriptor.aliases.forEach((alias) => this.#aliases.delete(alias));
      });
      throw error;
    }
  }

  registerFromDomainPack(
    pack: DomainPackDescriptor,
    registrations: readonly TrustedCalendarProviderRegistration[],
    authority: VerifiedTrustedPackAuthority,
  ) {
    this.commitPrepared(this.assertCanRegister(pack, registrations, authority));
  }

  registerInitialFromDomainPack(
    pack: DomainPackDescriptor,
    registrations: readonly TrustedCalendarProviderRegistration[],
    authority: VerifiedTrustedPackAuthority,
  ) {
    this.commitPrepared(this.assertCanRegisterInitial(pack, registrations, authority));
  }

  unregisterDomainPack(pack: DomainPackDescriptor) {
    const owner = packKey(pack);
    for (const [key, stored] of this.#providers) {
      if (packKey(stored.descriptor.sourcePackRef) !== owner) continue;
      this.#providers.delete(key);
      stored.descriptor.aliases.forEach((alias) => this.#aliases.delete(alias));
    }
  }

  resolve(reference: string): ResolvedCalendarProvider {
    let stored: StoredCalendarProvider | undefined;
    const exactMatch = EXACT_REF.exec(reference);
    if (exactMatch) {
      stored = this.#providers.get(exactKey(exactMatch[1], exactMatch[2]));
      if (!stored) fail("CALENDAR_PROVIDER_NOT_FOUND");
      if (stored.descriptor.implementationDigest !== exactMatch[3]) fail("CALENDAR_PROVIDER_REF_MISMATCH");
    } else {
      if (!LEGACY_ALIAS.test(reference)) fail("CALENDAR_PROVIDER_REFERENCE_INVALID");
      stored = this.#aliases.get(reference);
      if (!stored) fail("CALENDAR_PROVIDER_NOT_FOUND");
    }
    const registration = stored;
    return Object.freeze({
      descriptor: registration.descriptor,
      adjustOccurrence(input: Readonly<CalendarProviderOccurrenceInput>) {
        if (!DATE.test(input.localDate) || !TIME.test(input.requestedTime)) {
          fail("CALENDAR_PROVIDER_EXECUTION_FAILED");
        }
        if (!registration.descriptor.supportedTimezones.includes(input.timezone)) {
          fail("CALENDAR_PROVIDER_TIMEZONE_MISMATCH");
        }
        if (input.localDate < registration.descriptor.coverage.startDate
          || input.localDate > registration.descriptor.coverage.endDate) {
          fail("CALENDAR_PROVIDER_COVERAGE_UNAVAILABLE");
        }
        let output: unknown;
        try {
          output = registration.adjustOccurrence(Object.freeze({
            localDate: input.localDate,
            timezone: input.timezone,
            requestedTime: input.requestedTime,
          }));
        } catch (error) {
          if (error instanceof CalendarProviderRegistryError) throw error;
          fail("CALENDAR_PROVIDER_EXECUTION_FAILED");
        }
        return validateCalendarProviderAdjustmentFromSnapshot(output);
      },
    });
  }

  canonicalReference(reference: string) {
    return formatCalendarProviderRef(this.resolve(reference).descriptor);
  }

  descriptors(): ReadonlyArray<Readonly<CalendarProviderDescriptor>> {
    return Object.freeze([...this.#providers.values()].map(({ descriptor }) => descriptor));
  }
}

export function createCalendarProviderRegistryBundle(options?: {
  includeCompatibilityProvider?: boolean;
  hasInitialExactSourceGraph?: InitialExactCalendarSourceGraph;
  bindInitialExactSourceGraph?: BindInitialCalendarSourceGraph;
}) {
  const implementation = new CalendarProviderRegistryImplementation(options);
  const registry: CalendarProviderRegistry = Object.freeze({
    resolve: implementation.resolve.bind(implementation),
    canonicalReference: implementation.canonicalReference.bind(implementation),
    descriptors: implementation.descriptors.bind(implementation),
  });
  const mutation: CalendarProviderMutationHandle = Object.freeze({
    assertCanRegister: implementation.assertCanRegister.bind(implementation),
    commitPrepared: implementation.commitPrepared.bind(implementation),
    registerFromDomainPack: implementation.registerFromDomainPack.bind(implementation),
    unregisterDomainPack: implementation.unregisterDomainPack.bind(implementation),
  });
  const bootstrap: CalendarProviderBootstrapHandle = Object.freeze({
    assertCanRegister: implementation.assertCanRegisterInitial.bind(implementation),
    registerFromDomainPack: implementation.registerInitialFromDomainPack.bind(implementation),
  });
  return Object.freeze({ registry, mutation, bootstrap });
}

export function createCalendarProviderRegistry() {
  const bundle = createCalendarProviderRegistryBundle();
  return Object.freeze({
    ...bundle.registry,
    ...bundle.mutation,
  }) as LocalCalendarProviderRegistry;
}

import assert from "node:assert/strict";
import test from "node:test";
import {
  assertSafePublicUrl,
  BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS,
  canonicalEvidenceAdapterImplementation,
  collectEvidence,
  createEvidenceAdapterRegistry,
  createTrustedServerEvidenceInput,
  evidenceAdapterRegistry,
  materializeEvidenceRequirementVersions,
  resolveEvidenceAdapterRefs,
  validateEvidenceRequirements,
  type EvidenceAdapterRegistration,
} from "../lib/evidenceFabric.ts";
import { AppError } from "../lib/server/errors.ts";
import { createDashboardGetHandler } from "../lib/server/dashboardRoute.ts";
import { evaluateResult } from "../lib/resultEvaluator.ts";
import {
  DASHBOARD_ATTENTION_CAP,
  createVisibilityRefreshController,
  AUTOMATION_DETAIL_SECTIONS,
  dashboardRangeToLocalCalendarDays,
  dashboardEvidenceStates,
  dashboardOccurrenceStatus,
  detailFocusKey,
  expectedOccurrenceIdentity,
  localInclusiveCalendarDaysToDashboardRange,
  LatestRequestGate,
  PRODUCT_NAVIGATION,
  pendingApprovalDetailTarget,
  projectBoundedDashboardItems,
  projectDashboardPendingApprovals,
  projectScheduleTimeline,
  projectTodayOccurrenceGroups,
  resolveExactRunSelection,
  resolveDashboardDateRange,
  resolveLocalDashboardDateRange,
  runScopedStateForSelection,
} from "../lib/occurrenceShell.ts";
import type { StructuredResult } from "../types/automation.ts";
import type {
  EvidenceItem,
  EvidenceRequirement,
  MemoryMutationProposal,
} from "../types/domain.ts";

async function contentHash(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Buffer.from(digest).toString("hex");
}

const genericOutputSchema = BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS[0].outputSchema;

function fixtureRegistration(input: {
  version: string;
  defaultVersion?: string;
  publisher: string;
  handler?: EvidenceAdapterRegistration["handler"];
  configSchema?: EvidenceAdapterRegistration["configSchema"];
}): EvidenceAdapterRegistration {
  const handler: EvidenceAdapterRegistration["handler"] = input.handler ?? (async (
    requirement,
    _variables,
    capturedAt,
  ) => {
    const value = String(requirement.config?.value ?? "fixture");
    return [{
      id: `${requirement.id}-1`,
      requirementId: requirement.id,
      sourceType: "fixture",
      title: requirement.title,
      value,
      sourceRef: `fixture:${value}`,
      publisher: input.publisher,
      contentHash: await contentHash(value),
      trustTier: requirement.trustTier,
      freshness: "fresh",
      fetchStatus: "succeeded",
      capturedAt,
    }];
  });
  return {
    id: "fixture_adapter",
    version: input.version,
    defaultVersion: input.defaultVersion ?? input.version,
    configSchema: input.configSchema ?? {
      type: "object",
      required: ["value"],
      properties: { value: { type: "string", minLength: 1 } },
      additionalProperties: false,
    },
    outputSchema: genericOutputSchema,
    trustPolicy: {
      description: "테스트에서만 등록하는 신뢰된 범용 adapter",
      allowedTrustTiers: ["trusted"],
      networkAccess: "none",
      codePolicy: "trusted_server_only",
    },
    policy: { publisher: input.publisher },
    handler,
    dependencySources: { contentHash },
  };
}

function fixtureRequirement(overrides: Partial<EvidenceRequirement> = {}): EvidenceRequirement {
  return {
    id: "fixture",
    adapterId: "fixture_adapter",
    title: "Fixture evidence",
    required: true,
    trustTier: "trusted",
    query: "generic fixture query",
    config: { value: "stable" },
    ...overrides,
  };
}

function assertAppErrorCode(error: unknown, code: string) {
  assert.ok(error instanceof AppError);
  assert.equal(error.code, code);
  return true;
}

test("Evidence Fabric blocks local, private, and IPv6 bypass destinations", () => {
  for (const url of [
    "http://localhost/data",
    "http://127.0.0.1/data",
    "http://169.254.169.254/latest/meta-data",
    "http://[::1]/data",
    "http://[fc00::1]/data",
    "http://[fe80::1]/data",
    "http://user:password@example.com/data",
    "https://example.com:8443/data",
  ]) {
    assert.throws(() => assertSafePublicUrl(url));
  }
  assert.equal(assertSafePublicUrl("https://example.com/data#fragment").toString(), "https://example.com/data");
});

test("registry freezes and digests declared input authority and executes only branded server input", async () => {
  const handler: EvidenceAdapterRegistration["handler"] = async (requirement, variables, capturedAt, serverInput) => [{
    id: `${requirement.id}-1`,
    requirementId: requirement.id,
    sourceType: "fixture",
    title: requirement.title,
    value: serverInput?.values.payload ?? variables.payload ?? null,
    sourceRef: serverInput ? `server:${serverInput.namespace}` : "server:missing",
    publisher: "trusted/fixture-provider",
    contentHash: await contentHash(JSON.stringify(serverInput?.values.payload ?? null)),
    trustTier: "primary",
    freshness: "fresh",
    fetchStatus: serverInput ? "succeeded" : "missing",
    capturedAt,
  }];
  const registration: EvidenceAdapterRegistration = {
    id: "authority_fixture",
    version: "v1",
    defaultVersion: "v1",
    configSchema: { type: "object", additionalProperties: false },
    outputSchema: genericOutputSchema,
    trustPolicy: {
      description: "Trusted in-process fixture provider.",
      allowedTrustTiers: ["primary"],
      networkAccess: "none",
      codePolicy: "trusted_server_only",
    },
    inputAuthority: {
      kind: "server_owned",
      namespace: "fixture.server",
      publisher: "trusted/fixture-provider",
    },
    handler,
    dependencySources: { contentHash },
  };
  const registry = createEvidenceAdapterRegistry([registration]);
  const requirement = fixtureRequirement({
    adapterId: "authority_fixture",
    adapterVersion: "v1",
    trustTier: "primary",
    config: {},
  });
  const ref = (await resolveEvidenceAdapterRefs([requirement], registry))[0];
  const descriptor = await registry.descriptor(registry.resolve("authority_fixture", "v1"));
  assert.deepEqual(descriptor.inputAuthority, registration.inputAuthority);
  assert.ok(Object.isFrozen(descriptor.inputAuthority));
  assert.throws(() => {
    (descriptor.inputAuthority as { kind: string }).kind = "caller_controlled";
  });
  assert.deepEqual(await resolveEvidenceAdapterRefs([requirement], registry), [ref]);

  const boundary = createTrustedServerEvidenceInput({
    namespace: "fixture.server",
    publisher: "trusted/fixture-provider",
    values: { payload: "server" },
  });
  const collected = await collectEvidence({
    requirements: [requirement],
    variables: { payload: "caller" },
    capturedAt: "2026-07-30T00:00:00.000Z",
    serverInputs: [boundary],
  }, registry);
  assert.equal(collected.items[0].value, "server");

  const callerRegistry = createEvidenceAdapterRegistry([{
    ...registration,
    inputAuthority: { kind: "caller_controlled" },
  }]);
  assert.notEqual(
    (await resolveEvidenceAdapterRefs([requirement], callerRegistry))[0].implementationDigest,
    ref.implementationDigest,
  );
  assert.throws(
    () => createEvidenceAdapterRegistry([{
      ...registration,
      inputAuthority: { kind: "server_owned", namespace: "", publisher: "trusted/fixture-provider" },
    }]),
    (error: unknown) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_INPUT_AUTHORITY_INVALID"),
  );
});

test("trusted registry separates the current authoring default from the stable legacy default", async () => {
  const registry = createEvidenceAdapterRegistry();
  const v2 = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  const v10 = fixtureRegistration({ version: "v10", defaultVersion: "v2", publisher: "fixture/v10" });
  registry.register(v2);
  const pinnedV2Requirement = fixtureRequirement({ adapterVersion: "v2" });
  const pinnedV2Refs = await resolveEvidenceAdapterRefs([pinnedV2Requirement], registry);
  const pinnedV2Evidence = await collectEvidence({
    requirements: [pinnedV2Requirement],
    variables: {},
    capturedAt: "2026-07-29T00:00:00.000Z",
    expectedAdapterRefs: pinnedV2Refs,
  }, registry);
  registry.register(v10);
  assert.equal(registry.resolve("fixture_adapter").version, "v2");
  assert.equal(registry.resolve("fixture_adapter", "v10").version, "v10");
  assert.deepEqual(await resolveEvidenceAdapterRefs([pinnedV2Requirement], registry), pinnedV2Refs);
  assert.deepEqual((await registry.descriptors()).map((descriptor) => descriptor.defaultVersion), ["v2", "v2"]);
  assert.throws(() => registry.register(v2), (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_DUPLICATE"));
  assert.throws(
    () => registry.register({ ...v2, id: "not valid" }),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_REGISTRATION_INVALID"),
  );

  const requirement = fixtureRequirement();
  const beforeDefaultSwitch = await collectEvidence({
    requirements: [requirement],
    variables: {},
    capturedAt: "2026-07-29T00:00:00.000Z",
  }, registry);
  assert.equal(beforeDefaultSwitch.items[0].publisher, "fixture/v2");
  assert.equal(beforeDefaultSwitch.items[0].query, "generic fixture query");
  assert.equal(beforeDefaultSwitch.adapterRefs[0].version, "v2");

  registry.setDefaultVersion("fixture_adapter", "v10");
  const afterDefaultSwitch = await collectEvidence({
    requirements: [requirement],
    variables: {},
    capturedAt: "2026-07-30T00:00:00.000Z",
  }, registry);
  assert.equal(afterDefaultSwitch.items[0].publisher, "fixture/v2");
  assert.equal(afterDefaultSwitch.adapterRefs[0].version, "v2");
  assert.equal(materializeEvidenceRequirementVersions([requirement], registry)[0].adapterVersion, "v10");
  assert.deepEqual(pinnedV2Evidence.adapterRefs, pinnedV2Refs);
  assert.deepEqual(await resolveEvidenceAdapterRefs([pinnedV2Requirement], registry), pinnedV2Refs);
  assert.deepEqual(
    (await collectEvidence({
      requirements: [pinnedV2Requirement],
      variables: {},
      capturedAt: "2026-07-29T00:00:00.000Z",
      expectedAdapterRefs: pinnedV2Refs,
    }, registry)).items,
    pinnedV2Evidence.items,
  );
  assert.deepEqual((await registry.descriptors()).map((descriptor) => descriptor.defaultVersion), ["v10", "v10"]);
});

test("built-in current authoring pins v2 while legacy v1 digest aliases remain exact", async () => {
  const legacyRequirement: EvidenceRequirement = {
    id: "runtime",
    adapterId: "runtime_variables",
    title: "Runtime variables",
    required: true,
    trustTier: "primary",
  };
  const legacyRef = (await resolveEvidenceAdapterRefs([legacyRequirement]))[0];
  const currentRequirement = materializeEvidenceRequirementVersions([legacyRequirement])[0];
  const currentRef = (await resolveEvidenceAdapterRefs([currentRequirement]))[0];
  assert.equal(legacyRef.version, "schedio-evidence-adapter-v1");
  assert.equal(currentRequirement.adapterVersion, "schedio-evidence-adapter-v2");
  assert.equal(currentRef.version, "schedio-evidence-adapter-v2");

  const legacyRegistration = evidenceAdapterRegistry.resolve(
    legacyRequirement.adapterId,
    legacyRef.version,
  );
  const aliases = legacyRegistration.reviewedIdentity?.compatibleImplementationDigests ?? [];
  assert.ok(aliases.length >= 2);
  for (const implementationDigest of aliases) {
    const expectedRef = { ...legacyRef, implementationDigest };
    const collected = await collectEvidence({
      requirements: [legacyRequirement],
      variables: { phase: implementationDigest },
      capturedAt: "2026-07-30T00:00:00.000Z",
      expectedAdapterRefs: [expectedRef],
    });
    assert.deepEqual(collected.adapterRefs, [expectedRef]);
    assert.ok(collected.items.every((item) => (
      item.adapterRef?.implementationDigest === implementationDigest
    )));
  }
  await assert.rejects(
    collectEvidence({
      requirements: [legacyRequirement],
      variables: {},
      capturedAt: "2026-07-30T00:00:00.000Z",
      expectedAdapterRefs: [{ ...legacyRef, implementationDigest: `sha256:${"f".repeat(64)}` }],
    }),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_REF_MISMATCH"),
  );
});

test("registry rejects missing, nonexistent, and conflicting explicit defaults", () => {
  const missing = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  assert.throws(
    () => createEvidenceAdapterRegistry([{ ...missing, defaultVersion: undefined } as unknown as EvidenceAdapterRegistration]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_DEFAULT_INVALID"),
  );
  assert.throws(
    () => createEvidenceAdapterRegistry([fixtureRegistration({
      version: "v10",
      defaultVersion: "v2",
      publisher: "fixture/v10",
    })]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_DEFAULT_INVALID"),
  );
  const registry = createEvidenceAdapterRegistry([fixtureRegistration({ version: "v2", publisher: "fixture/v2" })]);
  assert.throws(
    () => registry.register(fixtureRegistration({ version: "v10", publisher: "fixture/v10" })),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_DEFAULT_CONFLICT"),
  );
  assert.throws(
    () => registry.setDefaultVersion("fixture_adapter", "missing"),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_DEFAULT_INVALID"),
  );
});

test("registration graphs and returned registry values cannot mutate behavior or digest", async () => {
  const runtimeRequirement: EvidenceRequirement = {
    id: "runtime",
    adapterId: "runtime_variables",
    title: "Runtime variables",
    required: true,
    trustTier: "primary",
  };
  const builtInRefs = await resolveEvidenceAdapterRefs([runtimeRequirement]);
  const builtInBefore = await collectEvidence({
    requirements: [runtimeRequirement],
    variables: { observation: "stable" },
    capturedAt: "2026-07-29T00:00:00.000Z",
  });
  const exportedPolicy = (BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS[0].policy as {
    adapter: { publisher: string };
  }).adapter;
  assert.equal(Object.isFrozen(exportedPolicy), true);
  assert.throws(() => { exportedPolicy.publisher = "mutated/runtime"; }, TypeError);
  assert.deepEqual(await resolveEvidenceAdapterRefs([runtimeRequirement]), builtInRefs);
  assert.equal((await collectEvidence({
    requirements: [runtimeRequirement],
    variables: { observation: "stable" },
    capturedAt: "2026-07-29T00:00:00.000Z",
  })).items[0].publisher, builtInBefore.items[0].publisher);

  const original = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  const registry = createEvidenceAdapterRegistry([original]);
  const requirement = fixtureRequirement();
  const refsBefore = await resolveEvidenceAdapterRefs([requirement], registry);
  const itemsBefore = (await collectEvidence({
    requirements: [requirement],
    variables: {},
    capturedAt: "2026-07-29T00:00:00.000Z",
  }, registry)).items;
  assert.throws(() => {
    (original.policy as { publisher: string }).publisher = "mutated/original";
  }, TypeError);
  assert.throws(() => {
    Object.defineProperty(original.handler, "state", { value: new WeakMap() });
  }, TypeError);
  const resolved = registry.resolve("fixture_adapter", "v2");
  assert.throws(() => { resolved.trustPolicy.allowedTrustTiers.push("unverified"); }, TypeError);
  assert.throws(() => {
    Object.defineProperty(resolved.handler, "state", { value: new Map([["publisher", "mutated/resolved"]]) });
  }, TypeError);
  assert.throws(() => {
    (resolved.configSchema as { additionalProperties?: boolean }).additionalProperties = true;
  }, TypeError);
  const listed = registry.registrations()[0];
  assert.throws(() => {
    (listed.policy as { publisher: string }).publisher = "mutated/listed";
  }, TypeError);
  assert.throws(() => {
    delete (listed.dependencySources as Record<string, unknown>).contentHash;
  }, TypeError);
  assert.throws(() => {
    Object.defineProperty(listed.dependencySources?.contentHash as object, "state", {
      value: new Set(["mutated/listed"]),
    });
  }, TypeError);
  const descriptor = (await registry.descriptors())[0];
  assert.throws(() => { descriptor.trustPolicy.allowedTrustTiers.push("unverified"); }, TypeError);
  assert.throws(() => {
    Object.defineProperty(descriptor.configSchema, "state", { value: new Uint8Array([9]) });
  }, TypeError);
  assert.deepEqual(await resolveEvidenceAdapterRefs([requirement], registry), refsBefore);
  assert.deepEqual((await collectEvidence({
    requirements: [requirement],
    variables: {},
    capturedAt: "2026-07-29T00:00:00.000Z",
  }, registry)).items, itemsBefore);
});

test("registry rejects behavior-affecting Map state hidden under the handler name intrinsic", async () => {
  const production = BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS[0];
  const state = new Map([["publisher", "before"]]);
  async function standardNameStateHandler(
    requirement: EvidenceRequirement,
    variables: Record<string, string>,
    capturedAt: string,
  ) {
    const publisher = (standardNameStateHandler.name as unknown as Map<string, string>).get("publisher");
    const items = await production.handler(requirement, variables, capturedAt);
    return items.map((item) => ({ ...item, publisher }));
  }
  Object.defineProperty(standardNameStateHandler, "name", {
    value: state,
    writable: false,
    enumerable: false,
    configurable: true,
  });
  const requirement: EvidenceRequirement = {
    id: "standard-name-state",
    adapterId: "standard_name_state",
    title: "Standard name state",
    required: true,
    trustTier: "trusted",
  };
  assert.equal((await standardNameStateHandler(
    requirement,
    { observation: "stable" },
    "2026-07-29T00:00:00.000Z",
  ))[0].publisher, "before");
  state.set("publisher", "after");
  assert.equal((await standardNameStateHandler(
    requirement,
    { observation: "stable" },
    "2026-07-29T00:00:00.000Z",
  ))[0].publisher, "after");
  assert.throws(
    () => createEvidenceAdapterRegistry([{
      ...production,
      id: "standard_name_state",
      version: "v1",
      defaultVersion: "v1",
      handler: standardNameStateHandler,
    }]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );
});

test("registry rejects negative-zero intrinsic lengths while positive zero remains stable", async () => {
  const production = BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS[0];
  const genericProduction = { ...production };
  delete genericProduction.reviewedIdentity;
  const makeZeroHandler = (): EvidenceAdapterRegistration["handler"] => {
    const handler: EvidenceAdapterRegistration["handler"] = async (
      requirement,
      variables,
      capturedAt,
    ) => {
      const items = await production.handler(requirement, variables, capturedAt);
      const publisher = Object.is(handler.length, -0) ? "negative-zero" : "positive-zero";
      return items.map((item) => ({ ...item, publisher }));
    };
    return handler;
  };
  const setLength = <T extends object>(source: T, value: number) => {
    Object.defineProperty(source, "length", {
      value,
      writable: false,
      enumerable: false,
      configurable: true,
    });
    return source;
  };
  const makePositiveRegistration = (): EvidenceAdapterRegistration => {
    const handler = setLength(makeZeroHandler(), +0);
    const validator = setLength(() => [] as string[], +0);
    const dependency = setLength(async () => "stable", +0);
    return {
      ...genericProduction,
      id: "zero_identity",
      version: "v1",
      defaultVersion: "v1",
      handler,
      validateConfig: validator,
      dependencySources: { dependency },
    };
  };
  const requirement: EvidenceRequirement = {
    id: "zero-identity",
    adapterId: "zero_identity",
    title: "Zero intrinsic identity",
    required: true,
    trustTier: "primary",
  };

  const negativeZeroHandler = setLength(makeZeroHandler(), -0);
  const positiveZeroHandler = setLength(makeZeroHandler(), +0);
  assert.equal(
    Function.prototype.toString.call(negativeZeroHandler),
    Function.prototype.toString.call(positiveZeroHandler),
  );
  assert.equal(
    (await negativeZeroHandler(requirement, { observation: "stable" }, "2026-07-29T00:00:00.000Z"))[0].publisher,
    "negative-zero",
  );
  assert.equal(
    (await positiveZeroHandler(requirement, { observation: "stable" }, "2026-07-29T00:00:00.000Z"))[0].publisher,
    "positive-zero",
  );
  let negativeRegistryCreated = false;
  assert.throws(
    () => {
      createEvidenceAdapterRegistry([{
        ...genericProduction,
        id: "zero_identity",
        version: "v1",
        defaultVersion: "v1",
        handler: negativeZeroHandler,
      }]);
      negativeRegistryCreated = true;
    },
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );
  assert.equal(negativeRegistryCreated, false);

  const preFrozenNegativeZeroHandler = setLength(makeZeroHandler(), -0);
  Object.freeze(preFrozenNegativeZeroHandler);
  assert.throws(
    () => createEvidenceAdapterRegistry([{
      ...genericProduction,
      id: "pre_frozen_negative_zero",
      version: "v1",
      defaultVersion: "v1",
      handler: preFrozenNegativeZeroHandler,
    }]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );

  const negativeValidatorRegistration = fixtureRegistration({ version: "v1", publisher: "fixture/v1" });
  negativeValidatorRegistration.validateConfig = setLength(() => [] as string[], -0);
  assert.throws(
    () => createEvidenceAdapterRegistry([negativeValidatorRegistration]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );

  const negativeDependencyRegistration = fixtureRegistration({ version: "v1", publisher: "fixture/v1" });
  negativeDependencyRegistration.dependencySources = {
    negativeZeroDependency: setLength(async () => "stable", -0),
  };
  assert.throws(
    () => createEvidenceAdapterRegistry([negativeDependencyRegistration]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );

  const positiveRegistry = createEvidenceAdapterRegistry([makePositiveRegistration()]);
  const repeatedPositiveRegistry = createEvidenceAdapterRegistry([makePositiveRegistration()]);
  const positiveRef = (await resolveEvidenceAdapterRefs([requirement], positiveRegistry))[0];
  assert.deepEqual(await resolveEvidenceAdapterRefs([requirement], positiveRegistry), [positiveRef]);
  assert.deepEqual(await resolveEvidenceAdapterRefs([requirement], repeatedPositiveRegistry), [positiveRef]);
  assert.equal(
    (await collectEvidence({
      requirements: [requirement],
      variables: { observation: "stable" },
      capturedAt: "2026-07-29T00:00:00.000Z",
    }, positiveRegistry)).items[0].publisher,
    "positive-zero",
  );
  assert.equal(Object.is(positiveRegistry.resolve("zero_identity", "v1").handler.length, +0), true);
  assert.equal(Object.is(positiveRegistry.resolve("zero_identity", "v1").handler.length, -0), false);
});

test("registry rejects internal-slot, accessor, and function own-property state before registration", () => {
  const statefulMetadata: unknown[] = [
    new Map([["publisher", "mutable/map"]]),
    new Set(["mutable/set"]),
    new WeakMap([[{}, "mutable/weak-map"]]),
    new WeakSet([{}]),
    new Date("2026-07-29T00:00:00.000Z"),
    new Uint8Array([1, 2, 3]),
  ];
  for (const state of statefulMetadata) {
    const registration = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
    registration.policy = { state } as unknown as EvidenceAdapterRegistration["policy"];
    assert.throws(
      () => createEvidenceAdapterRegistry([registration]),
      (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
    );
  }

  const accessorRegistration = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  Object.defineProperty(accessorRegistration.policy, "publisher", {
    enumerable: true,
    get: () => "mutable/accessor",
  });
  assert.throws(
    () => createEvidenceAdapterRegistry([accessorRegistration]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );

  const handlerRegistration = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  Object.defineProperty(handlerRegistration.handler, "state", {
    enumerable: true,
    value: new Map([["publisher", "mutable/handler"]]),
  });
  assert.throws(
    () => createEvidenceAdapterRegistry([handlerRegistration]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );

  const handlerNameRegistration = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  Object.defineProperty(handlerNameRegistration.handler, "name", {
    value: new Map([["publisher", "mutable/handler-name"]]),
    writable: false,
    enumerable: false,
    configurable: true,
  });
  assert.throws(
    () => createEvidenceAdapterRegistry([handlerNameRegistration]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );

  const handlerLengthRegistration = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  Object.defineProperty(handlerLengthRegistration.handler, "length", {
    value: new Set(["mutable/handler-length"]),
    writable: false,
    enumerable: false,
    configurable: true,
  });
  assert.throws(
    () => createEvidenceAdapterRegistry([handlerLengthRegistration]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );

  const validatorRegistration = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  function statefulValidator() {
    return [];
  }
  Object.defineProperty(statefulValidator, "state", { value: new Date("2026-07-29T00:00:00.000Z") });
  validatorRegistration.validateConfig = statefulValidator;
  assert.throws(
    () => createEvidenceAdapterRegistry([validatorRegistration]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );

  const validatorNameRegistration = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  function validatorNameState() {
    return [];
  }
  Object.defineProperty(validatorNameState, "name", {
    value: new Date("2026-07-29T00:00:00.000Z"),
    writable: false,
    enumerable: false,
    configurable: true,
  });
  validatorNameRegistration.validateConfig = validatorNameState;
  assert.throws(
    () => createEvidenceAdapterRegistry([validatorNameRegistration]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );

  const validatorLengthRegistration = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  function validatorLengthState() {
    return [];
  }
  Object.defineProperty(validatorLengthState, "length", {
    value: new Uint8Array([1, 2, 3]),
    writable: false,
    enumerable: false,
    configurable: true,
  });
  validatorLengthRegistration.validateConfig = validatorLengthState;
  assert.throws(
    () => createEvidenceAdapterRegistry([validatorLengthRegistration]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );

  const dependencyRegistration = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  async function statefulDependency(value: string) {
    return contentHash(value);
  }
  dependencyRegistration.dependencySources = { statefulDependency };
  Object.defineProperty(statefulDependency, Symbol("state"), {
    value: new Set(["mutable/dependency"]),
  });
  assert.throws(
    () => createEvidenceAdapterRegistry([dependencyRegistration]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );

  const dependencyNameRegistration = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  async function dependencyNameState(value: string) {
    return contentHash(value);
  }
  dependencyNameRegistration.dependencySources = { dependencyNameState };
  Object.defineProperty(dependencyNameState, "name", {
    value: new Map([["publisher", "mutable/dependency-name"]]),
    writable: false,
    enumerable: false,
    configurable: true,
  });
  assert.throws(
    () => createEvidenceAdapterRegistry([dependencyNameRegistration]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );

  const dependencyLengthRegistration = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  async function dependencyLengthState(value: string) {
    return contentHash(value);
  }
  dependencyLengthRegistration.dependencySources = { dependencyLengthState };
  Object.defineProperty(dependencyLengthState, "length", {
    value: new Set(["mutable/dependency-length"]),
    writable: false,
    enumerable: false,
    configurable: true,
  });
  assert.throws(
    () => createEvidenceAdapterRegistry([dependencyLengthRegistration]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );

  const argumentsValueRegistration = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  const argumentsValueHandler: EvidenceAdapterRegistration["handler"] = async (
    requirement,
    variables,
    capturedAt,
  ) => BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS[0].handler(requirement, variables, capturedAt);
  Object.defineProperties(argumentsValueHandler, {
    arguments: {
      value: new Map([["publisher", "mutable/arguments"]]),
      writable: false,
      enumerable: false,
      configurable: false,
    },
    caller: { value: null, writable: false, enumerable: false, configurable: false },
  });
  argumentsValueRegistration.handler = argumentsValueHandler;
  assert.throws(
    () => createEvidenceAdapterRegistry([argumentsValueRegistration]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );

  const callerDescriptorRegistration = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  const callerDescriptorHandler: EvidenceAdapterRegistration["handler"] = async (
    requirement,
    variables,
    capturedAt,
  ) => BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS[0].handler(requirement, variables, capturedAt);
  Object.defineProperties(callerDescriptorHandler, {
    arguments: { value: null, writable: false, enumerable: false, configurable: false },
    caller: { value: null, writable: true, enumerable: false, configurable: true },
  });
  callerDescriptorRegistration.handler = callerDescriptorHandler;
  assert.throws(
    () => createEvidenceAdapterRegistry([callerDescriptorRegistration]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );

  const dependencyAccessor = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  Object.defineProperty(dependencyAccessor.dependencySources, "mutable", {
    enumerable: true,
    get: () => contentHash,
  });
  assert.throws(
    () => createEvidenceAdapterRegistry([dependencyAccessor]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );

  const containerAccessor = fixtureRegistration({ version: "v2", publisher: "fixture/v2" });
  Object.defineProperty(containerAccessor, "policy", {
    enumerable: true,
    get: () => ({ publisher: "mutable/container-accessor" }),
  });
  assert.throws(
    () => createEvidenceAdapterRegistry([containerAccessor]),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_SOURCE_STATE_INVALID"),
  );
});

test("registry accepts canonical ordinary and pre-frozen source shapes and binds safe intrinsic identity", async () => {
  const production = BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS[0];
  const genericProduction = { ...production };
  delete genericProduction.reviewedIdentity;
  function validNormalHandler(
    requirement: EvidenceRequirement,
    variables: Record<string, string>,
    capturedAt: string,
  ) {
    return production.handler(requirement, variables, capturedAt);
  }
  async function validAsyncHandler(
    requirement: EvidenceRequirement,
    variables: Record<string, string>,
    capturedAt: string,
  ) {
    return production.handler(requirement, variables, capturedAt);
  }
  const validArrowHandler: EvidenceAdapterRegistration["handler"] = async (
    requirement,
    variables,
    capturedAt,
  ) => production.handler(requirement, variables, capturedAt);
  function validPreFrozenHandler(
    requirement: EvidenceRequirement,
    variables: Record<string, string>,
    capturedAt: string,
  ) {
    return production.handler(requirement, variables, capturedAt);
  }
  Object.freeze(validPreFrozenHandler.prototype);
  Object.freeze(validPreFrozenHandler);

  for (const [id, handler] of [
    ["valid_normal", validNormalHandler],
    ["valid_async", validAsyncHandler],
    ["valid_arrow", validArrowHandler],
    ["valid_pre_frozen", validPreFrozenHandler],
  ] as const) {
    const registry = createEvidenceAdapterRegistry([{
      ...genericProduction,
      id,
      version: "v1",
      defaultVersion: "v1",
      handler,
    }]);
    const refs = await resolveEvidenceAdapterRefs([{
      id: `${id}-requirement`,
      adapterId: id,
      title: "Valid intrinsic source",
      required: true,
      trustTier: "primary",
    }], registry);
    assert.equal(refs[0].adapterId, id);
    assert.equal(refs[0].version, "v1");
  }

  const makeIdentityHandler = (): EvidenceAdapterRegistration["handler"] => async (
    requirement,
    variables,
    capturedAt,
  ) => production.handler(requirement, variables, capturedAt);
  const leftHandler = makeIdentityHandler();
  const rightHandler = makeIdentityHandler();
  Object.defineProperties(leftHandler, {
    name: { value: "identity_left", writable: false, enumerable: false, configurable: true },
    length: { value: 2, writable: false, enumerable: false, configurable: true },
  });
  Object.defineProperties(rightHandler, {
    name: { value: "identity_right", writable: false, enumerable: false, configurable: true },
    length: { value: 4, writable: false, enumerable: false, configurable: true },
  });
  const identityRegistration = (handler: EvidenceAdapterRegistration["handler"]): EvidenceAdapterRegistration => ({
    ...genericProduction,
    id: "intrinsic_identity",
    version: "v1",
    defaultVersion: "v1",
    handler,
  });
  const identityRequirement: EvidenceRequirement = {
    id: "intrinsic-identity",
    adapterId: "intrinsic_identity",
    title: "Intrinsic identity",
    required: true,
    trustTier: "primary",
  };
  const leftRegistry = createEvidenceAdapterRegistry([identityRegistration(leftHandler)]);
  const rightRegistry = createEvidenceAdapterRegistry([identityRegistration(rightHandler)]);
  const leftRef = (await resolveEvidenceAdapterRefs([identityRequirement], leftRegistry))[0];
  const rightRef = (await resolveEvidenceAdapterRefs([identityRequirement], rightRegistry))[0];
  assert.notEqual(leftRef.implementationDigest, rightRef.implementationDigest);
  const leftCanonical = JSON.parse(
    canonicalEvidenceAdapterImplementation("intrinsic_identity", "v1", leftRegistry),
  ) as { handlerIntrinsic: { name: string; length: number } };
  assert.deepEqual(leftCanonical.handlerIntrinsic, {
    name: "identity_left",
    length: 2,
    hasArguments: false,
    hasCaller: false,
    hasPrototype: false,
  });
  assert.deepEqual(await resolveEvidenceAdapterRefs([identityRequirement], leftRegistry), [leftRef]);
});

test("registry fails closed for unknown id/version, config, trust, output, and ref mismatch", async () => {
  const registry = createEvidenceAdapterRegistry([fixtureRegistration({ version: "1", publisher: "fixture" })]);
  await assert.rejects(
    resolveEvidenceAdapterRefs([fixtureRequirement({ adapterId: "missing_adapter" })], registry),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_UNKNOWN"),
  );
  await assert.rejects(
    resolveEvidenceAdapterRefs([fixtureRequirement({ adapterVersion: "missing" })], registry),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_VERSION_UNKNOWN"),
  );
  await assert.rejects(
    collectEvidence({
      requirements: [fixtureRequirement({ config: {} })],
      variables: {},
      capturedAt: "2026-07-29T00:00:00.000Z",
    }, registry),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_CONFIG_INVALID"),
  );
  await assert.rejects(
    collectEvidence({
      requirements: [fixtureRequirement({ trustTier: "primary" })],
      variables: {},
      capturedAt: "2026-07-29T00:00:00.000Z",
    }, registry),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_TRUST_INVALID"),
  );
  const invalidOutputRegistry = createEvidenceAdapterRegistry([fixtureRegistration({
    version: "1",
    publisher: "fixture",
    handler: async (requirement, _variables, capturedAt) => [{
      id: `${requirement.id}-1`,
      requirementId: requirement.id,
      sourceType: "fixture",
      title: requirement.title,
      value: "invalid",
      sourceRef: "fixture:invalid",
      publisher: "",
      trustTier: requirement.trustTier,
      freshness: "fresh",
      fetchStatus: "succeeded",
      capturedAt,
    }],
  })]);
  await assert.rejects(
    collectEvidence({
      requirements: [fixtureRequirement()],
      variables: {},
      capturedAt: "2026-07-29T00:00:00.000Z",
    }, invalidOutputRegistry),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_OUTPUT_INVALID"),
  );
  const refs = await resolveEvidenceAdapterRefs([fixtureRequirement()], registry);
  await assert.rejects(
    collectEvidence({
      requirements: [fixtureRequirement()],
      variables: {},
      capturedAt: "2026-07-29T00:00:00.000Z",
      expectedAdapterRefs: [{ ...refs[0], implementationDigest: "sha256:mismatch" }],
    }, registry),
    (error) => assertAppErrorCode(error, "EVIDENCE_ADAPTER_REF_MISMATCH"),
  );
});

test("built-in refs hash descriptor contracts and the exact implementation handler collector dispatches", async () => {
  const requirements: EvidenceRequirement[] = [
    {
      id: "runtime",
      adapterId: "runtime_variables",
      title: "Runtime variables",
      required: true,
      trustTier: "primary",
    },
    {
      id: "http",
      adapterId: "public_http",
      adapterVersion: "schedio-evidence-adapter-v1",
      title: "Public HTTP",
      required: false,
      trustTier: "trusted",
      config: { url: "https://example.com/data" },
    },
  ];
  assert.deepEqual(validateEvidenceRequirements(requirements), []);
  assert.ok(validateEvidenceRequirements([...requirements, requirements[0]]).some((error) => error.includes("중복")));
  const refs = await resolveEvidenceAdapterRefs(requirements);
  assert.deepEqual(refs.map((ref) => ref.adapterId), ["public_http", "runtime_variables"]);
  for (const ref of refs) {
    const canonical = canonicalEvidenceAdapterImplementation(ref.adapterId, ref.version);
    const expected = `sha256:${await contentHash(canonical)}`;
    const registration = evidenceAdapterRegistry.resolve(ref.adapterId, ref.version);
    if (registration.reviewedIdentity) {
      assert.equal(ref.implementationDigest, registration.reviewedIdentity.publishedImplementationDigest);
      assert.equal(evidenceAdapterRegistry.isCompatibleImplementationDigest(registration, expected), true);
    } else {
      assert.equal(ref.implementationDigest, expected);
    }
    assert.notEqual(ref.implementationDigest, `sha256:${await contentHash(`${ref.adapterId}:${ref.version}`)}`);
    const parsed = JSON.parse(canonical) as Record<string, unknown>;
    assert.ok(parsed.configSchema);
    assert.ok(parsed.outputSchema);
    assert.ok(parsed.trustPolicy);
    assert.equal(
      parsed.handlerSource,
      Function.prototype.toString.call(evidenceAdapterRegistry.resolve(ref.adapterId, ref.version).handler),
    );
  }
  assert.deepEqual(await resolveEvidenceAdapterRefs(requirements), refs);

  let mutatedCalls = 0;
  const production = BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS[0];
  const genericProduction = { ...production };
  delete genericProduction.reviewedIdentity;
  const mutatedHandler: typeof production.handler = async (requirement, variables, capturedAt) => {
    mutatedCalls += 1;
    const items = await production.handler(requirement, variables, capturedAt);
    return items.map((item) => ({ ...item, publisher: "source-bound-test" }));
  };
  const mutatedRegistry = createEvidenceAdapterRegistry([
    { ...genericProduction, handler: mutatedHandler },
  ]);
  const mutatedRefs = await resolveEvidenceAdapterRefs([requirements[0]], mutatedRegistry);
  const productionRef = refs.find((ref) => ref.adapterId === "runtime_variables");
  assert.notEqual(mutatedRefs[0].implementationDigest, productionRef?.implementationDigest);
  const mutatedCollected = await collectEvidence({
    requirements: [requirements[0]],
    variables: { observation: "mechanically-bound" },
    capturedAt: "2026-07-26T00:00:00.000Z",
  }, mutatedRegistry);
  assert.equal(mutatedCalls, 1);
  assert.equal(mutatedCollected.items[0].publisher, "source-bound-test");
  assert.deepEqual(mutatedCollected.items[0].adapterRef, mutatedRefs[0]);

  const schemaMutatedRegistry = createEvidenceAdapterRegistry([{
    ...genericProduction,
    configSchema: { type: "object", properties: {}, additionalProperties: false },
  }]);
  assert.notEqual(
    (await resolveEvidenceAdapterRefs([requirements[0]], schemaMutatedRegistry))[0].implementationDigest,
    productionRef?.implementationDigest,
  );
});

test("runtime evidence preserves exact ref, query/source, hashes, and coverage", async () => {
  const requirements: EvidenceRequirement[] = [{
    id: "runtime",
    adapterId: "runtime_variables",
    title: "Runtime variables",
    required: true,
    trustTier: "primary",
    query: "pinned runtime context",
  }];
  const collected = await collectEvidence({
    requirements,
    variables: { observation: "stable" },
    capturedAt: "2026-07-26T00:00:00.000Z",
  });
  assert.deepEqual({
    required: collected.coverage.required,
    satisfied: collected.coverage.satisfied,
    missingRequirementIds: collected.coverage.missingRequirementIds,
  }, { required: 1, satisfied: 1, missingRequirementIds: [] });
  assert.equal(collected.coverage.adapterObservationVersion, "schedio-adapter-observation-v1");
  assert.equal(collected.coverage.adapterObservations.length, 1);
  assert.equal(collected.coverage.adapterObservations[0].requirementId, "runtime");
  assert.deepEqual(collected.coverage.adapterObservations[0].adapterRef, collected.adapterRefs[0]);
  assert.equal(collected.items[0].fetchStatus, "succeeded");
  assert.match(collected.items[0].contentHash ?? "", /^[a-f0-9]{64}$/);
  assert.equal(collected.items[0].query, "pinned runtime context");
  assert.equal(collected.items[0].sourceRef, "runtime:observation");
  assert.deepEqual(collected.items[0].adapterRef, collected.adapterRefs[0]);
});

test("Result evaluator reports citation coverage, stale evidence, and ungrounded inference", () => {
  const result = {
    claims: [
      { id: "claim-1", text: "Grounded", evidenceIds: ["evidence-1"], inference: false },
      { id: "claim-2", text: "Missing", evidenceIds: ["missing"], inference: false },
      { id: "claim-3", text: "Inference", evidenceIds: [], inference: true },
    ],
  } as unknown as StructuredResult;
  const evidenceItems: EvidenceItem[] = [{
    id: "evidence-1",
    sourceType: "runtime_variable",
    title: "Observation",
    value: "stable",
    freshness: "stale",
    fetchStatus: "succeeded",
    capturedAt: "2026-07-26T00:00:00.000Z",
  }];
  const summary = evaluateResult({ result, schemaValid: true, evidenceItems });
  assert.equal(summary.citationCoverage, 1 / 3);
  assert.deepEqual(summary.missingEvidenceIds, ["missing"]);
  assert.deepEqual(summary.staleEvidenceIds, ["evidence-1"]);
  assert.equal(summary.warnings.length, 3);
});

test("occurrence projection helpers preserve exact schedule identity and explicit failure states", () => {
  const scheduledFor = "2026-07-29T03:00:00.000Z";
  assert.equal(
    expectedOccurrenceIdentity("trigger-version-7", scheduledFor),
    `schedule:trigger-version-7:${scheduledFor}`,
  );
  const decision = {
    outcome: "data_insufficient",
    violations: [
      { code: "REQUIRED_EVIDENCE_MISSING" },
      { code: "REQUIRED_EVIDENCE_FAILED" },
      { code: "REQUIRED_EVIDENCE_STALE" },
      { code: "REQUIRED_EVIDENCE_FRESHNESS_UNKNOWN" },
    ],
  } as unknown as Parameters<typeof dashboardEvidenceStates>[0];
  assert.deepEqual(dashboardEvidenceStates(decision), ["missing", "failed", "stale", "unknown"]);
  assert.equal(dashboardOccurrenceStatus("review_required", decision), "data_insufficient");
  assert.equal(dashboardOccurrenceStatus("review_required"), "failed");
  assert.equal(dashboardOccurrenceStatus("succeeded"), "succeeded");
});

test("latest request gate rejects stale dashboard responses", () => {
  const gate = new LatestRequestGate();
  const requestA = gate.begin();
  const requestB = gate.begin();
  assert.equal(gate.isCurrent(requestA), false);
  assert.equal(gate.isCurrent(requestB), true);
  gate.invalidate();
  assert.equal(gate.isCurrent(requestB), false);
});

test("Today keeps a completed report and next occurrence for the same automation", () => {
  const base = {
    automationId: "automation-1",
    automationName: "One automation",
    triggerType: "schedule" as const,
    triggerDefinitionId: "trigger-1",
    triggerVersionId: "trigger-version-1",
    triggerLabel: "Morning",
    resultState: "pending" as const,
    rangeRelation: "in_range" as const,
    evidenceStates: [],
    createdAt: "2026-07-29T00:00:00.000Z",
  };
  const completed = {
    ...base,
    id: "intent-1",
    identity: "schedule:trigger-version-1:2026-07-29T00:00:00.000Z",
    kind: "intent" as const,
    status: "succeeded" as const,
    scheduledFor: "2026-07-29T00:00:00.000Z",
    completedAt: "2026-07-29T00:01:00.000Z",
    runIntentId: "intent-1",
    runId: "run-1",
    artifactId: "artifact-1",
    resultState: "available" as const,
  };
  const expected = {
    ...base,
    id: "expected:schedule:trigger-version-1:2026-07-30T00:00:00.000Z",
    identity: "schedule:trigger-version-1:2026-07-30T00:00:00.000Z",
    kind: "expected" as const,
    status: "scheduled" as const,
    scheduledFor: "2026-07-30T00:00:00.000Z",
    rangeRelation: "next_boundary" as const,
  };
  const groups = projectTodayOccurrenceGroups(
    [completed, expected],
    "2026-07-29T09:00:00.000Z",
  );
  assert.deepEqual(groups.completed.map((item) => item.id), [completed.id]);
  assert.deepEqual(groups.next.map((item) => item.id), [expected.id]);
  assert.equal(groups.completed[0].automationId, groups.next[0].automationId);
  assert.notEqual(groups.completed[0].identity, groups.next[0].identity);
});

test("product shell keeps global and detail information architecture bounded", () => {
  assert.deepEqual(PRODUCT_NAVIGATION.map((item) => item.id), ["today", "reports", "automations", "approvals"]);
  assert.deepEqual(AUTOMATION_DETAIL_SECTIONS.map((item) => item.id), [
    "result",
    "schedules",
    "prompt",
    "memory",
    "runs",
    "evidence",
    "lab",
  ]);
  assert.deepEqual(AUTOMATION_DETAIL_SECTIONS.map((item) => item.label), [
    "개요·최신 결과",
    "일정",
    "프롬프트",
    "메모리",
    "리포트·실행 이력",
    "근거",
    "고급",
  ]);
});

test("schedule timeline orders enabled next runs first and disabled or unscheduled items last", () => {
  const base = {
    automationId: "automation-1",
    triggerType: "schedule" as const,
    isCompatibilityPrimary: false,
    revision: 1,
    missedRunPolicy: "run_once" as const,
    config: { scheduleKind: "daily" as const, time: "09:00", timezone: "Asia/Seoul" },
    createdAt: "2026-07-30T00:00:00.000Z",
    updatedAt: "2026-07-30T00:00:00.000Z",
  };
  const timeline = projectScheduleTimeline([
    { ...base, id: "disabled", name: "Disabled", enabled: false },
    { ...base, id: "later", name: "Later", enabled: true, nextRunAt: "2026-07-31T02:00:00.000Z" },
    { ...base, id: "event", name: "Event", enabled: true, triggerType: "event" as const, config: { eventName: "event" } },
    { ...base, id: "missing", name: "Missing", enabled: true },
    { ...base, id: "earlier", name: "Earlier", enabled: true, nextRunAt: "2026-07-31T01:00:00.000Z" },
  ]);
  assert.deepEqual(timeline.map((trigger) => trigger.id), ["earlier", "later", "disabled", "missing"]);
});

test("dashboard attention projection returns a deterministic cap and truncation signal", () => {
  const rows = Array.from(
    { length: DASHBOARD_ATTENTION_CAP + 1 },
    (_, index) => ({ id: `attention-${String(index).padStart(3, "0")}` }),
  );
  const projected = projectBoundedDashboardItems(rows);
  assert.equal(projected.items.length, DASHBOARD_ATTENTION_CAP);
  assert.equal(projected.hasMore, true);
  assert.deepEqual(projected.items, rows.slice(0, DASHBOARD_ATTENTION_CAP));
  assert.equal(projected.items.at(-1)?.id, "attention-099");

  const exact = projectBoundedDashboardItems(rows.slice(0, DASHBOARD_ATTENTION_CAP));
  assert.equal(exact.items.length, DASHBOARD_ATTENTION_CAP);
  assert.equal(exact.hasMore, false);
});

test("dashboard date range and stable detail focus fail closed without refresh churn", () => {
  assert.deepEqual(resolveDashboardDateRange({ now: "2026-07-29T13:10:00.000Z" }), {
    from: "2026-07-29T00:00:00.000Z",
    to: "2026-07-30T00:00:00.000Z",
  });
  const explicit = {
    from: "2026-07-01T00:00:00.000Z",
    to: "2026-07-08T00:00:00.000Z",
  };
  assert.deepEqual(resolveDashboardDateRange(explicit), explicit);
  assert.deepEqual(
    resolveLocalDashboardDateRange("2026-07-29T00:30:00.000+09:00", -540),
    {
      from: "2026-07-28T15:00:00.000Z",
      to: "2026-07-29T15:00:00.000Z",
    },
  );
  assert.throws(() => resolveDashboardDateRange({ from: explicit.from }));
  assert.throws(() => resolveDashboardDateRange({
    from: explicit.from,
    to: "2026-08-08T00:00:00.000Z",
  }));
  const focus = {
    automationId: "automation-1",
    token: 7,
    identity: "schedule:trigger-v1:2026-07-29T00:00:00.000Z",
    tab: "result" as const,
    runId: "run-1",
  };
  assert.equal(detailFocusKey(focus), detailFocusKey({ ...focus }));
  assert.notEqual(detailFocusKey(focus), detailFocusKey({ ...focus, runId: "run-2" }));
  const rawState = { runId: "run-1", status: "ready", value: "immutable raw A" } as const;
  assert.equal(runScopedStateForSelection(rawState, "run-1"), rawState);
  assert.equal(runScopedStateForSelection(rawState, "run-2"), undefined);
});

test("public dashboard handler requires both canonical bounded range parameters", async () => {
  const calls: Array<{ selectedId?: string; range: { from: string; to: string } }> = [];
  const handler = createDashboardGetHandler({
    actorFromRequest: () => ({
      ownerId: "owner@example.com",
      workspaceId: "personal:owner@example.com",
      displayName: "Owner",
    }),
    getDashboard: async (_actor, selectedId, range) => {
      calls.push({ selectedId, range });
      return { selectedId, range };
    },
  });
  for (const query of [
    "",
    "?from=2026-07-28T15%3A00%3A00.000Z",
    "?to=2026-07-29T15%3A00%3A00.000Z",
  ]) {
    const response = await handler(new Request(`http://localhost/api/dashboard${query}`));
    assert.equal(response.status, 400);
    const body = await response.json() as { error: { code: string } };
    assert.equal(body.error.code, "DASHBOARD_RANGE_INVALID");
  }
  assert.equal(calls.length, 0);

  const response = await handler(new Request(
    "http://localhost/api/dashboard?selected=automation-1"
      + "&from=2026-07-28T15%3A00%3A00.000Z&to=2026-07-29T15%3A00%3A00.000Z",
  ));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control") ?? "", /private/);
  assert.deepEqual(calls, [{
    selectedId: "automation-1",
    range: {
      from: "2026-07-28T15:00:00.000Z",
      to: "2026-07-29T15:00:00.000Z",
    },
  }]);
});

test("report calendar controls round-trip KST and DST viewer-local inclusive days", () => {
  const kstRange = {
    from: "2026-07-28T15:00:00.000Z",
    to: "2026-07-29T15:00:00.000Z",
  };
  const kstDays = dashboardRangeToLocalCalendarDays(kstRange, "Asia/Seoul");
  assert.deepEqual(kstDays, { fromDay: "2026-07-29", toDay: "2026-07-29" });
  assert.deepEqual(localInclusiveCalendarDaysToDashboardRange({
    ...kstDays,
    timeZone: "Asia/Seoul",
  }), kstRange);

  const dstRange = {
    from: "2026-03-08T05:00:00.000Z",
    to: "2026-03-09T04:00:00.000Z",
  };
  const dstDays = dashboardRangeToLocalCalendarDays(dstRange, "America/New_York");
  assert.deepEqual(dstDays, { fromDay: "2026-03-08", toDay: "2026-03-08" });
  assert.deepEqual(localInclusiveCalendarDaysToDashboardRange({
    ...dstDays,
    timeZone: "America/New_York",
  }), dstRange);
});

test("explicit historical run never falls back to 21 newer workspace runs", () => {
  const newerRuns = Array.from({ length: 21 }, (_, index) => ({
    id: `newer-run-${index + 1}`,
    headline: `newer artifact ${index + 1}`,
  }));
  const requestedRunId = "old-exact-run";
  const loading = resolveExactRunSelection(newerRuns, requestedRunId, {
    runId: requestedRunId,
    status: "loading",
  });
  assert.equal(loading.status, "loading");
  assert.equal(loading.run, undefined);

  const failed = resolveExactRunSelection(newerRuns, requestedRunId, {
    runId: requestedRunId,
    status: "error",
  });
  assert.equal(failed.status, "error");
  assert.equal(failed.run, undefined);

  const oldRun = { id: requestedRunId, headline: "old exact immutable artifact" };
  const resolved = resolveExactRunSelection(newerRuns, requestedRunId, {
    runId: requestedRunId,
    status: "ready",
    value: oldRun,
  });
  assert.equal(resolved.run, oldRun);
  assert.equal(resolveExactRunSelection(newerRuns, undefined).run, newerRuns[0]);
});

test("explicit no-run selection never defaults to an unrelated latest run", () => {
  const runs = [{ id: "latest-unrelated-run" }];
  const selection = resolveExactRunSelection(runs, undefined, undefined, "none");
  assert.equal(selection.explicit, true);
  assert.equal(selection.status, "empty");
  assert.equal(selection.run, undefined);
  assert.notEqual(selection.run, runs[0]);
});

test("two pending proposals preserve distinct run, result, and occurrence lineage", () => {
  const proposal = (id: string, runId: string, resultItemId: string): MemoryMutationProposal => ({
    id,
    automationId: "automation-1",
    proposalType: "records",
    status: "pending",
    expectedRevision: 1,
    expectedMemoryVersion: 1,
    expectedSchemaVersion: 1,
    operations: [],
    preview: {
      summary: `summary ${id}`,
      promptImpact: "none",
      before: [],
      after: [],
      warnings: [],
    },
    source: "result_suggestion",
    runId,
    resultItemId,
    evidenceIds: [],
    proposedById: "owner@example.com",
    createdAt: "2026-07-29T01:00:00.000Z",
    expiresAt: "2026-07-30T01:00:00.000Z",
  });
  const occurrence = (id: string, runId: string) => ({
    id: `intent-${id}`,
    identity: `schedule:trigger-v1:${id}`,
    kind: "intent" as const,
    automationId: "automation-1",
    automationName: "Automation one",
    triggerType: "schedule" as const,
    triggerLabel: "Morning",
    status: "succeeded" as const,
    resultState: "available" as const,
    rangeRelation: "in_range" as const,
    evidenceStates: [],
    runIntentId: `intent-${id}`,
    runId,
    createdAt: "2026-07-29T00:00:00.000Z",
  });
  const projected = projectDashboardPendingApprovals({
    proposals: [
      proposal("proposal-a", "run-a", "result-a"),
      proposal("proposal-b", "run-b", "result-b"),
    ],
    occurrences: [occurrence("a", "run-a"), occurrence("b", "run-b")],
    automations: [{ id: "automation-1", name: "Automation one" }],
  });
  assert.deepEqual(projected.map((item) => ({
    proposalId: item.proposalId,
    runId: item.runId,
    resultItemId: item.resultItemId,
    occurrenceIdentity: item.occurrenceIdentity,
  })), [
    {
      proposalId: "proposal-a",
      runId: "run-a",
      resultItemId: "result-a",
      occurrenceIdentity: "schedule:trigger-v1:a",
    },
    {
      proposalId: "proposal-b",
      runId: "run-b",
      resultItemId: "result-b",
      occurrenceIdentity: "schedule:trigger-v1:b",
    },
  ]);
  assert.deepEqual(pendingApprovalDetailTarget(projected[0]), {
    identity: "schedule:trigger-v1:a",
    tab: "memory",
    runId: "run-a",
    proposalId: "proposal-a",
  });
  assert.notDeepEqual(pendingApprovalDetailTarget(projected[0]), pendingApprovalDetailTarget(projected[1]));
});

test("visibility refresh pauses while hidden and cleans up without rescheduling", async () => {
  let visible = true;
  let nextTimerId = 0;
  let refreshCount = 0;
  let releaseRefresh: (() => void) | undefined;
  const timers = new Map<number, { callback: () => void; delayMs: number }>();
  const controller = createVisibilityRefreshController({
    isVisible: () => visible,
    refresh: async () => {
      refreshCount += 1;
      if (refreshCount === 2) {
        await new Promise<void>((resolve) => { releaseRefresh = resolve; });
      }
      return "applied" as const;
    },
    setTimer: (callback, delayMs) => {
      const id = ++nextTimerId;
      timers.set(id, { callback, delayMs });
      return id;
    },
    clearTimer: (timerId) => { timers.delete(timerId); },
    visibleDelayMs: 100,
  });

  controller.start();
  assert.deepEqual([...timers.values()].map((timer) => timer.delayMs), [100]);
  visible = false;
  controller.visibilityChanged();
  assert.equal(timers.size, 0);

  visible = true;
  controller.visibilityChanged();
  const immediate = [...timers.values()][0];
  assert.equal(immediate.delayMs, 0);
  timers.clear();
  immediate.callback();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(refreshCount, 1);
  assert.deepEqual([...timers.values()].map((timer) => timer.delayMs), [100]);

  const recurring = [...timers.values()][0];
  timers.clear();
  recurring.callback();
  await Promise.resolve();
  assert.equal(refreshCount, 2);
  controller.online();
  assert.equal(timers.size, 0);
  assert.equal(refreshCount, 2);
  controller.stop();
  releaseRefresh?.();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(timers.size, 0);
});

test("visibility refresh uses bounded failure backoff without penalizing superseded work", async () => {
  let nextTimerId = 0;
  const timers = new Map<number, { callback: () => void; delayMs: number }>();
  const outcomes: Array<Error | "failed" | "superseded" | "applied"> = [
    new Error("temporary failure"),
    "superseded",
    "failed",
    "failed",
    "failed",
    "applied",
  ];
  const controller = createVisibilityRefreshController({
    isVisible: () => true,
    refresh: async () => {
      const outcome = outcomes.shift();
      if (outcome instanceof Error) throw outcome;
      assert.ok(outcome);
      return outcome;
    },
    setTimer: (callback, delayMs) => {
      const id = ++nextTimerId;
      timers.set(id, { callback, delayMs });
      return id;
    },
    clearTimer: (timerId) => { timers.delete(timerId); },
  });
  const fire = async () => {
    const entry = [...timers.entries()][0];
    assert.ok(entry);
    timers.delete(entry[0]);
    entry[1].callback();
    await Promise.resolve();
    await Promise.resolve();
  };
  const scheduledDelay = () => [...timers.values()][0]?.delayMs;

  controller.start();
  assert.equal(scheduledDelay(), 15_000);
  await fire();
  assert.equal(scheduledDelay(), 30_000);
  await fire();
  assert.equal(scheduledDelay(), 30_000);
  await fire();
  assert.equal(scheduledDelay(), 60_000);
  await fire();
  assert.equal(scheduledDelay(), 120_000);
  await fire();
  assert.equal(scheduledDelay(), 120_000);
  await fire();
  assert.equal(scheduledDelay(), 15_000);
  controller.stop();
});

test("visibility and online recovery reset backoff and request one immediate refresh", async () => {
  let visible = true;
  let nextTimerId = 0;
  let refreshCount = 0;
  const timers = new Map<number, { callback: () => void; delayMs: number }>();
  const controller = createVisibilityRefreshController({
    isVisible: () => visible,
    refresh: async () => {
      refreshCount += 1;
      return "failed";
    },
    setTimer: (callback, delayMs) => {
      const id = ++nextTimerId;
      timers.set(id, { callback, delayMs });
      return id;
    },
    clearTimer: (timerId) => { timers.delete(timerId); },
    visibleDelayMs: 100,
    maximumFailureDelayMs: 800,
  });
  const fire = async () => {
    const entry = [...timers.entries()][0];
    assert.ok(entry);
    timers.delete(entry[0]);
    entry[1].callback();
    await Promise.resolve();
    await Promise.resolve();
  };
  const scheduledDelay = () => [...timers.values()][0]?.delayMs;

  controller.start();
  await fire();
  assert.equal(scheduledDelay(), 200);

  controller.online();
  assert.equal(scheduledDelay(), 0);
  await fire();
  assert.equal(scheduledDelay(), 200);

  visible = false;
  controller.visibilityChanged();
  assert.equal(timers.size, 0);
  visible = true;
  controller.visibilityChanged();
  assert.equal(scheduledDelay(), 0);
  await fire();
  assert.equal(scheduledDelay(), 200);
  assert.equal(refreshCount, 3);
  controller.stop();
});

test("recovery signals coalesce behind an in-flight refresh", async () => {
  let nextTimerId = 0;
  let refreshCount = 0;
  let releaseRefresh: (() => void) | undefined;
  const timers = new Map<number, { callback: () => void; delayMs: number }>();
  const controller = createVisibilityRefreshController({
    isVisible: () => true,
    refresh: async () => {
      refreshCount += 1;
      if (refreshCount === 1) {
        await new Promise<void>((resolve) => { releaseRefresh = resolve; });
      }
      return "applied";
    },
    setTimer: (callback, delayMs) => {
      const id = ++nextTimerId;
      timers.set(id, { callback, delayMs });
      return id;
    },
    clearTimer: (timerId) => { timers.delete(timerId); },
    visibleDelayMs: 100,
  });

  controller.start();
  const initial = [...timers.entries()][0];
  timers.delete(initial[0]);
  initial[1].callback();
  await Promise.resolve();
  assert.equal(refreshCount, 1);
  controller.online();
  controller.online();
  assert.equal(timers.size, 0);
  releaseRefresh?.();
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual([...timers.values()].map((timer) => timer.delayMs), [0]);

  const immediate = [...timers.entries()][0];
  timers.delete(immediate[0]);
  immediate[1].callback();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(refreshCount, 2);
  assert.deepEqual([...timers.values()].map((timer) => timer.delayMs), [100]);
  controller.stop();
});

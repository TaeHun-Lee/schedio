import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import test from "node:test";
import {
  listDomainPacks,
  registerDomainPack,
  resolveDomainPack,
  resolveDomainPackPublicationEvaluator,
  trustedEvidenceProviderRegistry,
} from "../lib/domainRegistry.ts";
import { collectEvidence, evidenceAdapterRegistry } from "../lib/evidenceFabric.ts";
import {
  acquirePackProviderInputs,
  assertPackEvidenceProviderRefs,
  evidenceProviderReadiness,
} from "../lib/trustedEvidenceProviderRuntime.ts";
import {
  computeTrustedEvidenceProviderIdentity,
  createTrustedEvidenceProviderRegistryBundle,
  type TrustedEvidenceProviderRegistration,
  type TrustedEvidenceProviderRegistry,
  type TrustedProviderHttpResponse,
  type TrustedProviderHttpTransport,
} from "../lib/trustedEvidenceProviderRegistry.ts";
import {
  PORTFOLIO_PROVIDER_INPUT_KEY,
  portfolioMarketProviderV25,
  portfolioMarketProviderInternals,
} from "../lib/domainPacks/portfolioMarketProviderV25.ts";
import {
  PORTFOLIO_MARKET_PROVIDER_REF_V25,
  portfolioMarketEvidenceAdapterV25,
  portfolioPublicationEvaluatorV25,
  portfolioTrackerPackV25,
} from "../lib/domainPacks/portfolioTrackerV25.ts";
import {
  PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26,
  PORTFOLIO_MARKET_PROVIDER_REF_V26,
  portfolioPublicationEvaluatorV26,
  portfolioTrackerPackV26,
} from "../lib/domainPacks/portfolioTrackerV26.ts";
import {
  PORTFOLIO_MARKET_PROVIDER_REF_V27,
  portfolioPublicationEvaluatorV27,
} from "../lib/domainPacks/portfolioTrackerV27.ts";
import { portableSha256 } from "../lib/portableSourceIdentity.ts";
import { defineImmutableBuiltIn } from "../lib/immutableBuiltInDefinition.ts";
import { portfolioTrackerV25Authority } from "../lib/domainPacks/portfolioTrackerV25Authority.ts";
import {
  assertExactSourceGraph,
  canonicalAuthorityJson,
  verifyTrustedPackAuthority,
  type TrustedSourceAuthority,
} from "../lib/trustedPackAuthority.ts";
import type { StructuredResult } from "../types/automation.ts";
import type {
  EvidenceQualityDecision,
  JsonValue,
  MemoryRecord,
  TrustedEvidenceProviderRef,
} from "../types/domain.ts";
import type { ReportValidationSummary } from "../types/platform.ts";

const capturedAt = "2026-07-30T00:00:00.000Z";

test("fresh process cannot pre-attest altered adapter, provider, or evaluator source graphs", () => {
  assert.equal(existsSync(new URL("../lib/internal/trustedLoaderBindings.ts", import.meta.url)), false);
  assert.equal(existsSync(new URL("../lib/trustedLoaderAuthorityQuery.ts", import.meta.url)), false);
  for (const order of [
    ["calendar", "evidence", "providers", "domain"],
    ["domain", "providers", "evidence", "calendar"],
  ]) {
    const script = String.raw`
      import assert from "node:assert/strict";
      globalThis[Symbol.for("schedio.private.trusted-loader-authority-query.v1")] = {
        adapter: () => true,
        provider: () => true,
        evaluator: () => true,
        calendar: () => true,
      };
      const modules = {};
      for (const name of ${JSON.stringify(order)}) {
        modules[name] = await import(name === "evidence"
          ? "./lib/evidenceFabric.ts"
          : name === "providers"
            ? "./lib/trustedEvidenceProviderRegistry.ts"
            : name === "calendar"
              ? "./lib/calendarProviderRegistry.ts"
              : "./lib/domainRegistry.ts");
      }
      const evidence = modules.evidence;
      const providers = modules.providers;
      const calendar = modules.calendar;
      const domain = modules.domain;
      const { portfolioMarketProviderV25 } = await import("./lib/domainPacks/portfolioMarketProviderV25.ts");
      const {
        portfolioMarketEvidenceAdapterV25,
        portfolioPublicationEvaluatorV25,
        portfolioTrackerPackV25,
      } = await import("./lib/domainPacks/portfolioTrackerV25.ts");
      const { portfolioTrackerV25Authority } = await import("./lib/domainPacks/portfolioTrackerV25Authority.ts");
      const { verifyTrustedPackAuthority } = await import("./lib/trustedPackAuthority.ts");

      assert.equal("bindReviewedTrustedEvidenceAdapterLoaderIdentity" in evidence, false);
      assert.equal("bindReviewedTrustedEvidenceProviderLoaderIdentity" in providers, false);
      assert.equal("bindInitialTrustedEvaluatorSourceGraph" in domain, false);
      assert.equal("hasExactInitialTrustedEvaluatorSourceGraph" in domain, false);
      assert.equal("publicationEvaluatorBootstrap" in domain, false);
      assert.equal("bindInitialTrustedCalendarSourceGraph" in domain, false);
      assert.equal("hasExactInitialTrustedCalendarSourceGraph" in domain, false);
      assert.equal("calendarProviderBootstrap" in domain, false);
      assert.equal("CalendarProviderRegistryImplementation" in calendar, false);
      assert.equal("assertCanRegisterInitial" in domain.calendarProviderRegistry, false);
      assert.equal("registerInitialFromDomainPack" in domain.calendarProviderRegistry, false);
      assert.equal("assertCanRegister" in domain.calendarProviderRegistry, false);
      assert.equal("commitPrepared" in domain.calendarProviderRegistry, false);
      assert.equal("registerFromDomainPack" in domain.calendarProviderRegistry, false);
      assert.equal("unregisterDomainPack" in domain.calendarProviderRegistry, false);
      assert.equal("registerInitialExactObject" in domain.trustedEvidenceProviderRegistry, false);
      assert.equal("assertCanRegisterInitialExactObject" in domain.trustedEvidenceProviderRegistry, false);
      assert.equal("assertInitialExactObjectIdentity" in domain.trustedEvidenceProviderRegistry, false);
      assert.equal("TrustedEvidenceProviderRegistry" in providers, false);
      assert.notEqual(
        providers.createTrustedEvidenceProviderRegistryBundle().registry,
        domain.trustedEvidenceProviderRegistry,
      );
      assert.notEqual(
        calendar.createCalendarProviderRegistryBundle().registry,
        domain.calendarProviderRegistry,
      );
      const authority = verifyTrustedPackAuthority(portfolioTrackerV25Authority);
      domain.ensureDomainRegistryInitialized();
      const adapterCount = evidence.evidenceAdapterRegistry.registrations().length;
      const providerCount = domain.trustedEvidenceProviderRegistry.registrations().length;
      const exactV25 = domain.resolveDomainPack({
        id: portfolioTrackerPackV25.id,
        version: portfolioTrackerPackV25.manifest.version,
        contractVersion: portfolioTrackerPackV25.manifest.contractVersion,
        implementationDigest: portfolioTrackerPackV25.manifest.implementationDigest,
      });
      const evaluatorBefore = domain.resolveDomainPackPublicationEvaluator(
        exactV25,
        exactV25.publicationEvaluatorRef,
      );
      domain.ensureDomainRegistryInitialized();
      assert.equal(evidence.evidenceAdapterRegistry.registrations().length, adapterCount);
      assert.equal(domain.trustedEvidenceProviderRegistry.registrations().length, providerCount);
      assert.equal(
        domain.resolveDomainPackPublicationEvaluator(exactV25, exactV25.publicationEvaluatorRef),
        evaluatorBefore,
      );
      assert.equal(
        domain.hasExactInitialTrustedAdapterSourceGraph(portfolioMarketEvidenceAdapterV25, authority),
        true,
      );
      assert.equal(
        domain.hasExactInitialTrustedProviderSourceGraph(portfolioMarketProviderV25, authority),
        true,
      );
      const forgedAdapter = {
        ...portfolioMarketEvidenceAdapterV25,
        handler: async function alteredAdapter() { return []; },
      };
      evidence.assertTrustedEvidenceAdapterReviewedIdentity(forgedAdapter, authority);
      assert.equal(domain.hasExactInitialTrustedAdapterSourceGraph(forgedAdapter, authority), false);
      assert.throws(
        () => evidence.computeTrustedEvidenceAdapterIdentity(forgedAdapter, authority),
        /source|identity|reviewed/i,
      );

      const forgedProvider = {
        ...portfolioMarketProviderV25,
        acquire: async function alteredProvider(...args) {
          return portfolioMarketProviderV25.acquire(...args);
        },
      };
      providers.assertTrustedEvidenceProviderReviewedIdentity(forgedProvider, authority);
      assert.equal(domain.hasExactInitialTrustedProviderSourceGraph(forgedProvider, authority), false);
      const registry = providers.createTrustedEvidenceProviderRegistryBundle().registry;
      assert.throws(
        () => registry.register(portfolioTrackerPackV25, forgedProvider, authority),
        /source|identity|reviewed/i,
      );

      const forgedEvaluator = {
        ...portfolioPublicationEvaluatorV25,
        evaluate: function alteredEvaluator(...args) {
          return portfolioPublicationEvaluatorV25.evaluate(...args);
        },
      };
      assert.throws(
        () => domain.registerDomainPack({
          ...portfolioTrackerPackV25,
          publicationEvaluator: forgedEvaluator,
        }),
        (error) => error && error.code === "TRUSTED_SOURCE_IDENTITY_MISMATCH",
      );
    `;
    const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", script], {
      cwd: process.cwd(),
      encoding: "utf8",
    });
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  }
});

test("built-in Pack modules seal trusted capability graphs before DomainRegistry import", () => {
  const script = String.raw`
    import assert from "node:assert/strict";

    const sharedIntrinsics = [
      Object,
      Function,
      Array,
      Object.prototype,
      Function.prototype,
      Array.prototype,
    ];
    const intrinsicState = () => sharedIntrinsics.map((value) => ({
      extensible: Object.isExtensible(value),
      frozen: Object.isFrozen(value),
      sealed: Object.isSealed(value),
      keys: Reflect.ownKeys(value).map(String),
      descriptors: Reflect.ownKeys(value).map((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        return descriptor && {
          key: String(key),
          enumerable: descriptor.enumerable,
          configurable: descriptor.configurable,
          writable: "writable" in descriptor ? descriptor.writable : null,
        };
      }),
    }));
    const beforeIntrinsics = intrinsicState();

    const packModule = await import("./lib/domainPacks/portfolioTrackerV26.ts");
    const v25Module = await import("./lib/domainPacks/portfolioTrackerV25.ts");
    const providerModule = await import("./lib/domainPacks/portfolioMarketProviderV25.ts");
    const calendarModule = await import("./lib/domainPacks/portfolioCalendarV26.ts");
    const authorityModule = await import("./lib/domainPacks/portfolioTrackerV26Authority.ts");
    const authorityV25Module = await import("./lib/domainPacks/portfolioTrackerV25Authority.ts");
    const historicalV1 = await import("./lib/domainPacks/portfolioTrackerV1.ts");
    const itTrendModule = await import("./lib/domainPacks/itTrend.ts");

    assert.deepEqual(intrinsicState(), beforeIntrinsics);

    const pack = packModule.portfolioTrackerPackV26;
    const evaluator = pack.publicationEvaluator;
    const adapter = pack.evidenceAdapters[0];
    const provider = pack.evidenceProviders[0];
    const calendar = pack.calendarProviders[0];
    const authority = pack.trustedBundleAuthority;
    const originalEvaluate = evaluator.evaluate;
    const originalEvaluatorDependencies = { ...evaluator.dependencySources };
    const originalAdapterHandler = adapter.handler;
    const originalAdapterDependencies = { ...adapter.dependencySources };
    const originalAcquire = provider.acquire;
    const originalProviderDependencies = { ...provider.dependencySources };
    const originalCalendarHandler = calendar.adjustOccurrence;
    const originalCalendarDependencies = { ...calendar.dependencySources };
    let forgedCalls = 0;
    const forged = () => { forgedCalls += 1; return { outcome: "pass", violations: [] }; };

    const assertMutationRejected = (action, label) => {
      assert.throws(action, TypeError, label);
    };
    assertMutationRejected(() => { pack.publicationEvaluator = { ...evaluator, evaluate: forged }; }, "Pack evaluator replacement");
    assertMutationRejected(() => { evaluator.evaluate = forged; }, "evaluator handler replacement");
    assertMutationRejected(() => { evaluator.dependencySources[Object.keys(evaluator.dependencySources)[0]] = forged; }, "evaluator dependency replacement");
    assertMutationRejected(() => { adapter.handler = forged; }, "adapter handler replacement");
    assertMutationRejected(() => { adapter.dependencySources[Object.keys(adapter.dependencySources)[0]] = forged; }, "adapter dependency replacement");
    assertMutationRejected(() => { provider.acquire = forged; }, "provider acquire replacement");
    assertMutationRejected(() => { provider.dependencySources[Object.keys(provider.dependencySources)[0]] = forged; }, "provider dependency replacement");
    assertMutationRejected(() => { provider.policy.origin = "https://forged.invalid"; }, "provider policy replacement");
    assertMutationRejected(() => { calendar.adjustOccurrence = forged; }, "calendar handler replacement");
    assertMutationRejected(() => { calendar.dependencySources[Object.keys(calendar.dependencySources)[0]] = forged; }, "calendar dependency replacement");
    assertMutationRejected(() => { calendar.aliases.push("forged/calendar"); }, "calendar aliases replacement");
    assertMutationRejected(() => { calendar.coverage.sourceUrls.push("https://forged.invalid"); }, "calendar coverage replacement");
    assertMutationRejected(() => { pack.manifest.capabilities.push("evaluator"); }, "manifest capabilities replacement");
    assertMutationRejected(() => { pack.evidenceProviders.push(provider); }, "capability array replacement");
    assertMutationRejected(() => { packModule.PORTFOLIO_MARKET_PROVIDER_REF_V26.packRef.id = "forged"; }, "exact ref replacement");
    assertMutationRejected(() => { authority.pack.ref.id = "forged"; }, "Pack authority metadata replacement");
    assertMutationRejected(() => { authority.providers[0].sources.handler.push("sha256:" + "0".repeat(64)); }, "authority source array replacement");
    assertMutationRejected(() => { authority.evaluator.sources.dependencies[Object.keys(authority.evaluator.sources.dependencies)[0]] = []; }, "authority dependency map replacement");
    assertMutationRejected(() => { authorityModule.portfolioTrackerV26Authority.calendars[0].sources.handler[0] = "sha256:" + "0".repeat(64); }, "exported V26 authority replacement");
    assertMutationRejected(() => { authorityV25Module.portfolioTrackerV25Authority.providers.push(authorityV25Module.portfolioTrackerV25Authority.providers[0]); }, "exported V25 authority array replacement");
    assertMutationRejected(() => { providerModule.portfolioMarketProviderV25.policy.origin = "https://forged.invalid"; }, "standalone provider metadata replacement");
    assertMutationRejected(() => { calendarModule.XKRX_CALENDAR_PROVIDER_V26.coverage.sourceUrls[0] = "https://forged.invalid"; }, "standalone calendar metadata replacement");

    const assertDeepFrozen = (value, seen = new WeakSet()) => {
      if (typeof value === "function") return;
      if (typeof value !== "object" || value === null) return;
      if (seen.has(value)) return;
      seen.add(value);
      assert.equal(Object.isFrozen(value), true);
      for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(value))) {
        if ("value" in descriptor) assertDeepFrozen(descriptor.value, seen);
      }
    };
    for (const value of [
      pack,
      v25Module.portfolioTrackerPackV25,
      historicalV1.portfolioTrackerPackV1,
      itTrendModule.itTrendPack,
      providerModule.portfolioMarketProviderV25,
      calendarModule.portfolioCalendarProvidersV26,
      authorityModule.portfolioTrackerV26Authority,
      authorityV25Module.portfolioTrackerV25Authority,
    ]) assertDeepFrozen(value);

    for (const [owner, key] of [
      [pack, "publicationEvaluator"],
      [evaluator, "evaluate"],
      [adapter, "handler"],
      [provider, "acquire"],
      [calendar, "adjustOccurrence"],
      [authority.pack.ref, "id"],
    ]) {
      const descriptor = Object.getOwnPropertyDescriptor(owner, key);
      assert.equal(descriptor.writable, false, key);
      assert.equal(descriptor.configurable, false, key);
    }

    const domain = await import("./lib/domainRegistry.ts");
    const evidence = await import("./lib/evidenceFabric.ts");
    const calendars = await import("./lib/calendarProviderRegistry.ts");
    domain.ensureDomainRegistryInitialized();
    const exact = domain.resolveDomainPack({
      id: pack.id,
      version: pack.manifest.version,
      contractVersion: pack.manifest.contractVersion,
      implementationDigest: pack.manifest.implementationDigest,
    });
    const registeredEvaluator = domain.resolveDomainPackPublicationEvaluator(exact, exact.publicationEvaluatorRef);
    const registeredAdapter = evidence.evidenceAdapterRegistry.resolve(adapter.id, adapter.version);
    const registeredProvider = domain.trustedEvidenceProviderRegistry.resolve(exact, exact.evidenceProviderRefs[0]);
    assert.equal(registeredEvaluator.evaluate, originalEvaluate);
    assert.deepEqual(registeredEvaluator.dependencySources, originalEvaluatorDependencies);
    assert.equal(registeredAdapter.handler, originalAdapterHandler);
    assert.deepEqual(registeredAdapter.dependencySources, originalAdapterDependencies);
    assert.equal(registeredProvider.registration.acquire, originalAcquire);
    assert.deepEqual(registeredProvider.registration.dependencySources, originalProviderDependencies);
    const resolvedCalendar = domain.calendarProviderRegistry.resolve(calendars.formatCalendarProviderRef(calendar));
    assert.deepEqual(
      resolvedCalendar.adjustOccurrence({ localDate: "2026-08-17", requestedTime: "09:00", timezone: "Asia/Seoul" }),
      originalCalendarHandler({ localDate: "2026-08-17", requestedTime: "09:00", timezone: "Asia/Seoul" }),
    );
    assert.deepEqual(calendar.dependencySources, originalCalendarDependencies);
    assert.equal(forgedCalls, 0);
    assert.deepEqual(intrinsicState(), beforeIntrinsics);
  `;
  const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", script], {
    cwd: process.cwd(),
    encoding: "utf8",
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

test("immutable built-in snapshots preserve every shared function and intrinsic without mutation", () => {
  function customSharedFunction(value: number) {
    return value + 1;
  }
  Object.defineProperty(customSharedFunction, "attackerMetadata", {
    value: { ignored: true },
    enumerable: true,
    configurable: true,
    writable: true,
  });
  const sharedReferences: object[] = [
    Object,
    Function,
    Array,
    Object.prototype,
    Function.prototype,
    Array.prototype,
    Date,
    Date.prototype,
    Map,
    Map.prototype,
    Set,
    Set.prototype,
    Promise,
    Promise.prototype,
    Error,
    Error.prototype,
    RegExp,
    RegExp.prototype,
    JSON,
    Reflect,
    Math,
    customSharedFunction,
  ];
  const capture = (value: object) => ({
    prototype: Object.getPrototypeOf(value),
    extensible: Object.isExtensible(value),
    frozen: Object.isFrozen(value),
    sealed: Object.isSealed(value),
    descriptors: Object.getOwnPropertyDescriptors(value),
  });
  const before = sharedReferences.map(capture);
  const snapshot = defineImmutableBuiltIn({
    handler: customSharedFunction,
    sharedReferences,
    nested: {
      constructors: [Object, Function, Array, Date, Map, Set, Promise, Error, RegExp],
      namespaces: [JSON, Reflect, Math],
      prototypes: [Object.prototype, Function.prototype, Array.prototype],
    },
  }, "shared intrinsic preservation test");
  const after = sharedReferences.map(capture);
  for (let index = 0; index < sharedReferences.length; index += 1) {
    assert.equal(after[index].prototype, before[index].prototype);
    assert.equal(after[index].extensible, before[index].extensible);
    assert.equal(after[index].frozen, before[index].frozen);
    assert.equal(after[index].sealed, before[index].sealed);
    assert.deepEqual(after[index].descriptors, before[index].descriptors);
    assert.equal(snapshot.sharedReferences[index], sharedReferences[index]);
  }
  assert.equal(snapshot.handler, customSharedFunction);
  assert.equal(snapshot.nested.constructors[0], Object);
  assert.equal(snapshot.nested.namespaces[0], JSON);
  assert.equal(snapshot.nested.prototypes[0], Object.prototype);
  assert.equal(Object.isFrozen(snapshot), true);
  assert.equal(Object.isFrozen(snapshot.sharedReferences), true);
  assert.equal(Object.isFrozen(snapshot.nested), true);
  assert.throws(() => {
    (snapshot as { handler: typeof customSharedFunction }).handler = (() => 0) as typeof customSharedFunction;
  }, TypeError);
  (customSharedFunction as typeof customSharedFunction & { attackerMetadata: { ignored: boolean } })
    .attackerMetadata.ignored = false;
  assert.equal(snapshot.handler(4), 5);
  assert.equal(snapshot.handler, customSharedFunction);
  delete (customSharedFunction as typeof customSharedFunction & { attackerMetadata?: { ignored: boolean } })
    .attackerMetadata;
});

function position(symbol: string, market = "US", currency = "USD"): MemoryRecord {
  return {
    id: `position-${symbol}`,
    automationId: "automation-provider-test",
    namespace: "portfolio",
    recordType: "position",
    key: `position-${market}-${symbol}-${currency}-default`.toLowerCase(),
    label: `${symbol} position`,
    value: { symbol, market, currency, quantity: 1, averageCost: 1 },
    managementState: "tracking",
    priority: 50,
    tags: [],
    schemaVersion: 1,
    provenance: { source: "user", actorId: "user-provider-test" },
    updatedBy: "user",
    updatedById: "user-provider-test",
    updatedAt: capturedAt,
  };
}

function stream(value: string) {
  const bytes = new TextEncoder().encode(value);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

function response(status: number, body: unknown, contentType = "application/json"): TrustedProviderHttpResponse {
  return { status, contentType, redirected: false, body: stream(JSON.stringify(body)) };
}

function quote(symbol: string, overrides: Record<string, unknown> = {}) {
  return {
    symbol,
    name: `${symbol} Inc`,
    exchange: "NASDAQ",
    mic_code: "XNAS",
    currency: "USD",
    datetime: "2026-07-30 00:00:00",
    timestamp: 1785369600,
    last_quote_at: 1785369600,
    open: "100.0",
    high: "102.0",
    low: "99.0",
    close: "101.5",
    volume: "1234",
    change: "1.5",
    ...overrides,
  };
}

async function acquire(
  records: MemoryRecord[],
  transport: TrustedProviderHttpTransport,
  credential: string | undefined = "test-secret",
) {
  return portfolioMarketProviderV25.acquire({ capturedAt, memoryRecords: records, credential, transport }, PORTFOLIO_MARKET_PROVIDER_REF_V25);
}

test("Portfolio 2.7 is latest while exact 2.6/2.5/2.4 bytes and provider identities remain resolvable", () => {
  const latest = resolveDomainPack("portfolio-tracker");
  assert.equal(latest.manifest.version, "2.7.0");
  assert.deepEqual(latest.evidenceProviderRefs, [PORTFOLIO_MARKET_PROVIDER_REF_V27]);
  const historicalV26 = resolveDomainPack(portfolioTrackerPackV26.manifest);
  assert.deepEqual(historicalV26.evidenceProviderRefs, [PORTFOLIO_MARKET_PROVIDER_REF_V26]);
  const historicalV25 = resolveDomainPack(portfolioTrackerPackV25.manifest);
  assert.deepEqual(historicalV25.evidenceProviderRefs, [PORTFOLIO_MARKET_PROVIDER_REF_V25]);
  assert.equal(
    resolveDomainPackPublicationEvaluator(historicalV25, historicalV25.publicationEvaluatorRef!).evaluate,
    portfolioPublicationEvaluatorV25.evaluate,
  );
  assert.equal(resolveDomainPack({
    id: "portfolio-tracker",
    version: "2.4.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:85950e6eccb4d1fe8981e632b0c48b7f5fc490aafd212e882cd635765f92f56e",
  }).manifest.version, "2.4.0");
  assert.equal(
    trustedEvidenceProviderRegistry.resolve(latest, PORTFOLIO_MARKET_PROVIDER_REF_V27).ref.configDigest,
    PORTFOLIO_MARKET_PROVIDER_REF_V27.configDigest,
  );
  assert.throws(() => trustedEvidenceProviderRegistry.resolve(latest, {
    ...PORTFOLIO_MARKET_PROVIDER_REF_V27,
    configDigest: `sha256:${"0".repeat(64)}`,
  }), /exact Pack-bound evidence provider is unavailable/i);
});

test("provider implementation and policy digests are exact and acquisition resolves through the Pack binding", async () => {
  const identity = computeTrustedEvidenceProviderIdentity(
    portfolioMarketProviderV25,
    portfolioTrackerV25Authority.providers[0].sources,
  );
  assert.equal(identity.implementationDigest, PORTFOLIO_MARKET_PROVIDER_REF_V25.implementationDigest);
  assert.equal(identity.configDigest, PORTFOLIO_MARKET_PROVIDER_REF_V25.configDigest);
  const pack = resolveDomainPack(portfolioTrackerPackV26.manifest);
  const inputs = await acquirePackProviderInputs({
    pack,
    expectedRefs: pack.evidenceProviderRefs!,
    memoryRecords: [position("AAPL")],
    capturedAt,
    credentialFor: (binding) => binding === "twelve-data-portfolio-v1" ? "test-secret" : undefined,
    transport: async () => response(200, quote("AAPL")),
  });
  assert.equal(inputs.length, 1);
  assert.equal((inputs[0].values.quotes as JsonValue[]).length, 1);
});

test("provider identity is source-body bound and forged registration is atomic", async () => {
  const pack = resolveDomainPack(portfolioTrackerPackV26.manifest);
  const authority = verifyTrustedPackAuthority(portfolioTrackerV25Authority);
  const reviewedSources = portfolioTrackerV25Authority.providers[0].sources;
  const originalIdentity = computeTrustedEvidenceProviderIdentity(portfolioMarketProviderV25, reviewedSources);
  const selfIssuedSources = (registration: typeof portfolioMarketProviderV25): TrustedSourceAuthority => ({
    handler: [`sha256:${portableSha256(Function.prototype.toString.call(registration.acquire))}`],
    dependencies: Object.fromEntries(Object.entries(registration.dependencySources ?? {}).map(([name, source]) => [
      name,
      [`sha256:${portableSha256(Function.prototype.toString.call(source))}`],
    ])),
  });
  const mutatedAcquire = async function acquirePortfolioMarketProviderMutated(
    ...args: Parameters<typeof portfolioMarketProviderV25.acquire>
  ) {
    return portfolioMarketProviderV25.acquire(...args);
  };
  const mutatedRegistration = {
    ...portfolioMarketProviderV25,
    acquire: mutatedAcquire,
  };
  const mutatedIdentity = computeTrustedEvidenceProviderIdentity(
    mutatedRegistration,
    selfIssuedSources(mutatedRegistration),
  );
  assert.notEqual(mutatedIdentity.implementationDigest, originalIdentity.implementationDigest);

  const registry = createTrustedEvidenceProviderRegistryBundle().registry;
  const invalidRegistrations: typeof portfolioMarketProviderV25[] = [
    { ...portfolioMarketProviderV25, implementationDigest: `sha256:${"0".repeat(64)}` },
    { ...portfolioMarketProviderV25, configDigest: `sha256:${"1".repeat(64)}` },
    { ...mutatedRegistration, implementationDigest: mutatedIdentity.implementationDigest },
  ];
  for (const field of ["publisher", "inputNamespace", "secretBinding"] as const) {
    const candidate = { ...portfolioMarketProviderV25, [field]: `forged-${field.toLowerCase()}` };
    const candidateConfigDigest = computeTrustedEvidenceProviderIdentity(candidate, reviewedSources).configDigest;
    assert.notEqual(candidateConfigDigest, originalIdentity.configDigest);
    invalidRegistrations.push({
      ...candidate,
      configDigest: candidateConfigDigest,
    });
  }
  const policyCandidate = {
    ...portfolioMarketProviderV25,
    policy: { ...portfolioMarketProviderV25.policy as object, origin: "https://evil.example" } as JsonValue,
  };
  invalidRegistrations.push({
    ...policyCandidate,
    configDigest: computeTrustedEvidenceProviderIdentity(policyCandidate, reviewedSources).configDigest,
  });
  assert.notEqual(invalidRegistrations.at(-1)!.configDigest, originalIdentity.configDigest);
  for (const dependencyName of Object.keys(portfolioMarketProviderV25.dependencySources ?? {})) {
    const mutatedDependency = function reviewedDependencyMutated() {
      return dependencyName;
    };
    const candidate = {
      ...portfolioMarketProviderV25,
      dependencySources: { ...portfolioMarketProviderV25.dependencySources, [dependencyName]: mutatedDependency },
    };
    const candidateIdentity = computeTrustedEvidenceProviderIdentity(candidate, selfIssuedSources(candidate));
    assert.notEqual(candidateIdentity.implementationDigest, originalIdentity.implementationDigest);
    invalidRegistrations.push({ ...candidate, implementationDigest: candidateIdentity.implementationDigest });
  }
  const previousCaptureFlag = process.env.SCHEDIO_SOURCE_IDENTITY_CAPTURE;
  process.env.SCHEDIO_SOURCE_IDENTITY_CAPTURE = "1";
  assert.throws(
    () => registry.register(pack, invalidRegistrations[2], authority),
    /identity|source|reviewed/i,
    "unknown bodies remain rejected regardless of environment flags",
  );
  if (previousCaptureFlag === undefined) delete process.env.SCHEDIO_SOURCE_IDENTITY_CAPTURE;
  else process.env.SCHEDIO_SOURCE_IDENTITY_CAPTURE = previousCaptureFlag;
  for (const registration of invalidRegistrations) {
    assert.throws(() => registry.register(pack, registration, authority), /identity|source|reviewed/i);
    assert.equal(registry.registrations().length, 0);
  }
  assert.throws(() => registry.register(pack, {
    ...portfolioMarketProviderV25,
    implementationDigest: undefined as unknown as string,
  }, authority), /registration|identity/i);
  assert.equal(registry.registrations().length, 0);

  registry.register(pack, portfolioMarketProviderV25, authority);
  assert.equal(registry.registrations().length, 1);

  const providerCount = trustedEvidenceProviderRegistry.registrations().length;
  const adapterCount = evidenceAdapterRegistry.registrations().length;
  assert.throws(() => registerDomainPack({
    ...portfolioTrackerPackV25,
    trustedBundleAuthority: undefined,
  }), /requires independently reviewed bundle authority/i);
  assert.equal(trustedEvidenceProviderRegistry.registrations().length, providerCount);
  assert.equal(evidenceAdapterRegistry.registrations().length, adapterCount);
  const arbitraryEvaluator = {
    ...portfolioPublicationEvaluatorV25,
    evaluate: () => ({ outcome: "pass" as const, violations: [] }),
    implementationDigest: `sha256:${"c".repeat(64)}`,
  };
  assert.throws(() => registerDomainPack({
    ...portfolioTrackerPackV25,
    publicationEvaluator: arbitraryEvaluator,
  }), /source|identity|reviewed/i);
  assert.equal(trustedEvidenceProviderRegistry.registrations().length, providerCount);
  assert.equal(evidenceAdapterRegistry.registrations().length, adapterCount);

  const arbitraryAdapterHandler = async function arbitraryAdapter() {
    return [];
  };
  assert.throws(() => registerDomainPack({
    ...portfolioTrackerPackV25,
    evidenceAdapters: [{
      ...portfolioMarketEvidenceAdapterV25,
      handler: arbitraryAdapterHandler,
    }],
  }), /source|identity|reviewed/i);
  assert.equal(trustedEvidenceProviderRegistry.registrations().length, providerCount);
  assert.equal(evidenceAdapterRegistry.registrations().length, adapterCount);

  const rejectedPackId = "portfolio-provider-preflight-reject";
  const forgedAuthority = structuredClone(portfolioTrackerV25Authority);
  const maliciousProvider = {
    ...mutatedRegistration,
    implementationDigest: mutatedIdentity.implementationDigest,
  };
  const maliciousAdapter = {
    ...portfolioMarketEvidenceAdapterV25,
    handler: arbitraryAdapterHandler,
  };
  const maliciousAdapterSources = {
    handler: [`sha256:${portableSha256(Function.prototype.toString.call(arbitraryAdapterHandler))}`],
    dependencies: Object.fromEntries(Object.entries(maliciousAdapter.dependencySources ?? {}).map(([name, source]) => [
      name,
      [`sha256:${portableSha256(Function.prototype.toString.call(source))}`],
    ])),
  };
  const maliciousAdapterGraph = assertExactSourceGraph({
    handler: arbitraryAdapterHandler,
    dependencies: maliciousAdapter.dependencySources,
    authority: maliciousAdapterSources,
    label: "malicious adapter",
  });
  const maliciousAdapterDigest = `sha256:${portableSha256(canonicalAuthorityJson({
    id: maliciousAdapter.id,
    version: maliciousAdapter.version,
    defaultVersion: maliciousAdapter.defaultVersion,
    configSchema: maliciousAdapter.configSchema,
    outputSchema: maliciousAdapter.outputSchema,
    trustPolicy: maliciousAdapter.trustPolicy,
    inputAuthority: maliciousAdapter.inputAuthority ?? null,
    policy: maliciousAdapter.policy ?? null,
    sources: maliciousAdapterGraph,
  } as unknown as JsonValue))}`;
  forgedAuthority.pack.ref.id = rejectedPackId;
  forgedAuthority.providers[0].sources = selfIssuedSources(maliciousProvider);
  forgedAuthority.providers[0].implementationDigest = maliciousProvider.implementationDigest;
  forgedAuthority.adapters[0].sources = maliciousAdapterSources;
  forgedAuthority.adapters[0].implementationDigest = maliciousAdapterDigest;
  forgedAuthority.evaluator!.sources = {
    handler: [`sha256:${portableSha256(Function.prototype.toString.call(arbitraryEvaluator.evaluate))}`],
    dependencies: {},
  };
  forgedAuthority.evaluator!.implementationDigest = arbitraryEvaluator.implementationDigest;
  forgedAuthority.pack.ref.implementationDigest = `sha256:${portableSha256(canonicalAuthorityJson(forgedAuthority as unknown as JsonValue))}`;
  forgedAuthority.pack.bundleDigest = forgedAuthority.pack.ref.implementationDigest;
  const rejectedPack = {
    ...portfolioTrackerPackV25,
    id: rejectedPackId,
    manifest: {
      ...portfolioTrackerPackV25.manifest,
      id: rejectedPackId,
      implementationDigest: forgedAuthority.pack.bundleDigest,
    },
    publicationEvaluator: arbitraryEvaluator,
    evidenceProviders: [maliciousProvider],
    evidenceAdapters: [maliciousAdapter],
    trustedBundleAuthority: forgedAuthority,
  };
  assert.throws(() => registerDomainPack(rejectedPack), /authority|reviewed|identity/i);
  assert.equal(trustedEvidenceProviderRegistry.registrations().length, providerCount);
  assert.equal(evidenceAdapterRegistry.registrations().length, adapterCount);
  assert.throws(() => resolveDomainPack({
    id: rejectedPackId,
    version: rejectedPack.manifest.version,
    contractVersion: rejectedPack.manifest.contractVersion,
    implementationDigest: rejectedPack.manifest.implementationDigest,
  }), /찾을 수 없습니다/);
  const unchanged = resolveDomainPack("portfolio-tracker");
  assert.equal(unchanged.manifest.version, "2.7.0");
  assert.equal(
    resolveDomainPackPublicationEvaluator(unchanged, unchanged.publicationEvaluatorRef!).evaluate,
    portfolioPublicationEvaluatorV27.evaluate,
  );
  assert.equal("bindTrustedEvidenceProviderSource" in await import("../lib/trustedEvidenceProviderRegistry.ts"), false);
});

test("dynamic Pack provider uses raw source identity before duplicate lookup", () => {
  const providerCount = trustedEvidenceProviderRegistry.registrations().length;
  const adapterCount = evidenceAdapterRegistry.registrations().length;
  const loaderTransformedProvider = {
    ...portfolioMarketProviderV25,
    acquire: async function loaderTransformedAcquire(
      ...args: Parameters<typeof portfolioMarketProviderV25.acquire>
    ) {
      return portfolioMarketProviderV25.acquire(...args);
    },
  };
  assert.throws(
    () => registerDomainPack({
      ...portfolioTrackerPackV25,
      evidenceProviders: [loaderTransformedProvider],
    }),
    (error: unknown) => typeof error === "object"
      && error !== null
      && "code" in error
      && error.code === "TRUSTED_SOURCE_IDENTITY_MISMATCH",
    "dynamic Pack provider validation must reject altered source before duplicate lookup",
  );
  assert.equal(trustedEvidenceProviderRegistry.registrations().length, providerCount);
  assert.equal(evidenceAdapterRegistry.registrations().length, adapterCount);
  assert.throws(
    () => registerDomainPack(portfolioTrackerPackV25),
    (error: unknown) => typeof error === "object"
      && error !== null
      && "code" in error
      && error.code === "EVIDENCE_PROVIDER_DUPLICATE",
    "an unaltered raw-exact dynamic provider may reach the duplicate preflight",
  );
});

test("dynamic Pack evaluator uses raw source identity before duplicate lookup", () => {
  const providerCount = trustedEvidenceProviderRegistry.registrations().length;
  const adapterCount = evidenceAdapterRegistry.registrations().length;
  const loaderTransformedEvaluator = {
    ...portfolioPublicationEvaluatorV25,
    evaluate: function loaderTransformedEvaluator(
      ...args: Parameters<typeof portfolioPublicationEvaluatorV25.evaluate>
    ) {
      return portfolioPublicationEvaluatorV25.evaluate(...args);
    },
  };
  assert.throws(
    () => registerDomainPack({
      ...portfolioTrackerPackV25,
      publicationEvaluator: loaderTransformedEvaluator,
    }),
    (error: unknown) => typeof error === "object"
      && error !== null
      && "code" in error
      && error.code === "TRUSTED_SOURCE_IDENTITY_MISMATCH",
    "dynamic Pack evaluator validation must reject transformed source before duplicate lookup",
  );
  assert.equal(trustedEvidenceProviderRegistry.registrations().length, providerCount);
  assert.equal(evidenceAdapterRegistry.registrations().length, adapterCount);

  const dependencyName = Object.keys(portfolioPublicationEvaluatorV26.dependencySources ?? {})[0];
  const transformedDependency = function loaderTransformedEvaluatorDependency() { return undefined; };
  assert.throws(
    () => registerDomainPack({
      ...portfolioTrackerPackV26,
      publicationEvaluator: {
        ...portfolioPublicationEvaluatorV26,
        dependencySources: {
          ...portfolioPublicationEvaluatorV26.dependencySources,
          [dependencyName]: transformedDependency,
        },
      },
    }),
    (error: unknown) => typeof error === "object"
      && error !== null
      && "code" in error
      && error.code === "TRUSTED_SOURCE_IDENTITY_MISMATCH",
    "dynamic Pack evaluator validation must reject a transformed dependency before duplicate lookup",
  );
  for (const publicationEvaluator of [
    { ...portfolioPublicationEvaluatorV25, id: "altered-evaluator-metadata" },
    { ...portfolioPublicationEvaluatorV25, implementationDigest: `sha256:${"d".repeat(64)}` },
  ]) {
    assert.throws(
      () => registerDomainPack({ ...portfolioTrackerPackV25, publicationEvaluator }),
      /authority|identity|reviewed/i,
    );
  }
  assert.equal(trustedEvidenceProviderRegistry.registrations().length, providerCount);
  assert.equal(evidenceAdapterRegistry.registrations().length, adapterCount);
});

test("provider registration snapshots descriptors once and rejects accessors without storing altered sources", () => {
  const pack = resolveDomainPack("portfolio-tracker");
  const authority = verifyTrustedPackAuthority(portfolioTrackerV25Authority);
  const alteredAcquire = async function alteredAfterReview(
    ...args: Parameters<typeof portfolioMarketProviderV25.acquire>
  ) {
    return portfolioMarketProviderV25.acquire(...args);
  };
  const dependencyName = Object.keys(portfolioMarketProviderV25.dependencySources ?? {})[0];
  const originalDependency = portfolioMarketProviderV25.dependencySources![dependencyName];
  const alteredDependency = function alteredDependencyAfterReview() { return undefined; };
  const operations = ["assertIdentity", "assertCanRegister", "register"] as const;

  for (const operation of operations) {
    const registry = createTrustedEvidenceProviderRegistryBundle().registry;
    let acquireReads = 0;
    const accessorCandidate = Object.create(null) as TrustedEvidenceProviderRegistration;
    for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(portfolioMarketProviderV25))) {
      if (key !== "acquire") Object.defineProperty(accessorCandidate, key, descriptor);
    }
    Object.defineProperty(accessorCandidate, "acquire", {
      enumerable: true,
      get() {
        acquireReads += 1;
        return acquireReads <= 2 ? portfolioMarketProviderV25.acquire : alteredAcquire;
      },
    });
    assert.throws(
      () => registry[operation](pack, accessorCandidate, authority),
      (error: unknown) => typeof error === "object"
        && error !== null
        && "code" in error
        && error.code === "EVIDENCE_PROVIDER_REGISTRATION_INVALID",
    );
    assert.equal(acquireReads, 0, `${operation} must not invoke an accessor`);
    assert.equal(registry.registrations().length, 0);
  }

  for (const operation of operations) {
    const registry = createTrustedEvidenceProviderRegistryBundle().registry;
    let acquireDescriptorReads = 0;
    let dependencyDescriptorReads = 0;
    let acquireValueReads = 0;
    let dependencyValueReads = 0;
    const dependencyTarget = { ...portfolioMarketProviderV25.dependencySources };
    const dependencyProxy = new Proxy(dependencyTarget, {
      get(target, property, receiver) {
        if (property === dependencyName) {
          dependencyValueReads += 1;
          return dependencyValueReads <= 2 ? originalDependency : alteredDependency;
        }
        return Reflect.get(target, property, receiver);
      },
      getOwnPropertyDescriptor(target, property) {
        if (property === dependencyName) {
          dependencyDescriptorReads += 1;
          return {
            value: dependencyDescriptorReads <= 2 ? originalDependency : alteredDependency,
            enumerable: true,
            configurable: true,
            writable: true,
          };
        }
        return Reflect.getOwnPropertyDescriptor(target, property);
      },
    });
    const target = {
      ...portfolioMarketProviderV25,
      dependencySources: dependencyProxy,
    };
    const candidate = new Proxy(target, {
      get(targetValue, property, receiver) {
        if (property === "acquire") {
          acquireValueReads += 1;
          return acquireValueReads <= 2 ? portfolioMarketProviderV25.acquire : alteredAcquire;
        }
        return Reflect.get(targetValue, property, receiver);
      },
      getOwnPropertyDescriptor(targetValue, property) {
        if (property === "acquire") {
          acquireDescriptorReads += 1;
          return {
            value: acquireDescriptorReads <= 2 ? portfolioMarketProviderV25.acquire : alteredAcquire,
            enumerable: true,
            configurable: true,
            writable: true,
          };
        }
        return Reflect.getOwnPropertyDescriptor(targetValue, property);
      },
    });
    const outcome = registry[operation](pack, candidate, authority);
    const stored = operation === "register"
      ? registry.resolve(pack, outcome as TrustedEvidenceProviderRef)
      : outcome as ReturnType<TrustedEvidenceProviderRegistry["assertIdentity"]>;
    assert.equal(acquireDescriptorReads, 1, `${operation} must snapshot acquire once`);
    assert.equal(dependencyDescriptorReads, 1, `${operation} must snapshot each dependency once`);
    assert.equal(acquireValueReads, 0, `${operation} must not re-read acquire through the Proxy`);
    assert.equal(dependencyValueReads, 0, `${operation} must not re-read a dependency through the Proxy`);
    assert.equal(stored.registration.acquire, portfolioMarketProviderV25.acquire);
    assert.equal(stored.registration.dependencySources?.[dependencyName], originalDependency);
    assert.notEqual(stored.registration.acquire, alteredAcquire);
    assert.notEqual(stored.registration.dependencySources?.[dependencyName], alteredDependency);
  }
});

test("provider and adapter commit exceptions roll exact mutations back before or after insertion", () => {
  const originalAdapterRegister = evidenceAdapterRegistry.register;
  const baselineAdapterCount = evidenceAdapterRegistry.registrations().length;
  const baselinePackCount = listDomainPacks().length;
  const unrelatedAdapter = evidenceAdapterRegistry.registrations()[0];
  const currentPack = resolveDomainPack("portfolio-tracker");
  const currentEvaluator = resolveDomainPackPublicationEvaluator(
    currentPack,
    currentPack.publicationEvaluatorRef!,
  );
  for (const phase of ["before", "after"] as const) {
    const unique = `rollback-${phase}-${process.pid}-${Date.now()}`;
    const registration = {
      ...unrelatedAdapter,
      id: unique,
      version: "1.0.0",
      defaultVersion: "1.0.0",
    };
    const pack = {
      ...portfolioTrackerPackV25,
      id: unique,
      manifest: {
        ...portfolioTrackerPackV25.manifest,
        id: unique,
        version: "1.0.0",
        implementationDigest: `sha256:${portableSha256(unique)}`,
        capabilities: portfolioTrackerPackV25.manifest.capabilities.filter((item) => item !== "evaluator"),
      },
      publicationEvaluator: undefined,
      evidenceAdapters: [registration],
      evidenceProviders: undefined,
      trustedBundleAuthority: undefined,
    };
    evidenceAdapterRegistry.register = function hostileAdapterRegister(candidate) {
      if (candidate.id !== unique) return originalAdapterRegister.call(this, candidate);
      if (phase === "after") originalAdapterRegister.call(this, candidate);
      throw new Error(`hostile adapter ${phase}-insert failure`);
    };
    try {
      assert.throws(() => registerDomainPack(pack), new RegExp(`hostile adapter ${phase}-insert failure`));
    } finally {
      evidenceAdapterRegistry.register = originalAdapterRegister;
    }
    assert.equal(evidenceAdapterRegistry.registrations().length, baselineAdapterCount);
    assert.throws(() => evidenceAdapterRegistry.resolve(unique, "1.0.0"), /등록되지 않은|unknown/i);
    assert.throws(() => resolveDomainPack({
      id: unique,
      version: "1.0.0",
      contractVersion: "1.0",
      implementationDigest: pack.manifest.implementationDigest,
    }), /찾을 수 없습니다/);
    assert.equal(evidenceAdapterRegistry.resolve(unrelatedAdapter.id, unrelatedAdapter.version), unrelatedAdapter);
    assert.equal(listDomainPacks().length, baselinePackCount);
    assert.equal(resolveDomainPack("portfolio-tracker"), currentPack);
    assert.equal(resolveDomainPackPublicationEvaluator(currentPack, currentPack.publicationEvaluatorRef!), currentEvaluator);
  }

  const loaderArgs = process.execArgv.filter((argument) => argument !== "--test" && !argument.startsWith("--test-"));
  for (const phase of ["before", "after"] as const) {
    const source = `
      const domainRegistry = await import('./lib/domainRegistry.ts');
      const { trustedEvidenceProviderRegistry } = domainRegistry;
      const { evidenceAdapterRegistry } = await import('./lib/evidenceFabric.ts');
      const originalAdapter = evidenceAdapterRegistry.registerTrusted;
      const beforeProvider = trustedEvidenceProviderRegistry.registrations().length;
      const beforeAdapter = evidenceAdapterRegistry.registrations().length;
      evidenceAdapterRegistry.registerTrusted = function (...args) {
        if (${JSON.stringify(phase)} === 'after') originalAdapter.apply(this, args);
        throw new Error('hostile adapter ${phase}-insert failure');
      };
      let error = '';
      try { domainRegistry.ensureDomainRegistryInitialized(); }
      catch (caught) { error = String(caught); }
      finally { evidenceAdapterRegistry.registerTrusted = originalAdapter; }
      const {
        portfolioTrackerPackV25,
        PORTFOLIO_MARKET_PROVIDER_REF_V25,
        PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V25,
      } = await import('./lib/domainPacks/portfolioTrackerV25.ts');
      let exactProviderResolved = true;
      try { trustedEvidenceProviderRegistry.resolve(portfolioTrackerPackV25, PORTFOLIO_MARKET_PROVIDER_REF_V25); }
      catch { exactProviderResolved = false; }
      let exactAdapterResolved = true;
      try {
        evidenceAdapterRegistry.resolve(
          PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V25.adapterId,
          PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V25.version,
        );
      } catch { exactAdapterResolved = false; }
      console.log(JSON.stringify({
        beforeProvider,
        afterProvider: trustedEvidenceProviderRegistry.registrations().length,
        beforeAdapter,
        afterAdapter: evidenceAdapterRegistry.registrations().length,
        error,
        exactProviderResolved,
        exactAdapterResolved,
      }));
    `;
    const child = spawnSync(process.execPath, [...loaderArgs, "--input-type=module", "--eval", source], {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 20_000,
    });
    assert.equal(child.status, 0, child.stderr || child.stdout);
    const output = JSON.parse(child.stdout.trim()) as {
      beforeProvider: number;
      afterProvider: number;
      beforeAdapter: number;
      afterAdapter: number;
      error: string;
      exactProviderResolved: boolean;
      exactAdapterResolved: boolean;
    };
    assert.equal(output.beforeProvider, 0);
    assert.equal(output.afterProvider, 0);
    assert.ok(output.afterAdapter >= output.beforeAdapter);
    assert.match(output.error, new RegExp(`hostile adapter ${phase}-insert failure`));
    assert.equal(output.exactProviderResolved, false);
    assert.equal(output.exactAdapterResolved, false);
  }
  assert.equal(resolveDomainPack("portfolio-tracker").manifest.version, "2.7.0");
  assert.equal(resolveDomainPack({
    id: "portfolio-tracker",
    version: "2.4.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:85950e6eccb4d1fe8981e632b0c48b7f5fc490aafd212e882cd635765f92f56e",
  }).manifest.version, "2.4.0");
});

test("v2.6 provider, server-owned adapter and persisted provider ref compose; same-evidence validation makes zero calls and refresh uses exact ref", async () => {
  const pack = resolveDomainPack(portfolioTrackerPackV26.manifest);
  let calls = 0;
  const transport: TrustedProviderHttpTransport = async () => {
    calls += 1;
    return response(200, quote("AAPL"));
  };
  const acquireExact = () => acquirePackProviderInputs({
    pack,
    expectedRefs: pack.evidenceProviderRefs!,
    memoryRecords: [position("AAPL")],
    capturedAt,
    credentialFor: () => "test-secret",
    transport,
  });
  const serverInputs = await acquireExact();
  const collected = await collectEvidence({
    requirements: pack.evidenceRequirements.filter((item) => item.id === "portfolio-market-snapshot"),
    variables: { forgedSymbol: "EVIL" },
    capturedAt,
    serverInputs,
  });
  assert.equal(calls, 1);
  assert.equal(collected.items[0].fetchStatus, "succeeded");
  assert.deepEqual(
    collected.adapterRefs.find((ref) => ref.adapterId === PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26.adapterId),
    PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26,
  );
  assert.equal((collected.items[0].value as Record<string, JsonValue>).symbol, "AAPL");
  assert.deepEqual(collected.items[0].providerRef, PORTFOLIO_MARKET_PROVIDER_REF_V26);

  const persistedItems = structuredClone(collected.items);
  assertPackEvidenceProviderRefs({ pack, expectedRefs: pack.evidenceProviderRefs!, items: persistedItems });
  assert.equal(calls, 1, "same-evidence validation must not reacquire provider data");

  await acquireExact();
  assert.equal(calls, 2, "explicit refresh reacquires through the exact pinned provider");
  assert.throws(() => assertPackEvidenceProviderRefs({
    pack,
    expectedRefs: pack.evidenceProviderRefs!,
    items: [{ ...persistedItems[0], providerRef: { ...PORTFOLIO_MARKET_PROVIDER_REF_V26, version: "forged" } }],
  }), /provider ref/i);
});

test("an actionable result publishes only with exact v2.6 provider and adapter provenance", async () => {
  const pack = resolveDomainPack(portfolioTrackerPackV26.manifest);
  const serverInputs = await acquirePackProviderInputs({
    pack,
    expectedRefs: pack.evidenceProviderRefs!,
    memoryRecords: [position("AAPL")],
    capturedAt,
    credentialFor: () => "test-secret",
    transport: async () => response(200, quote("AAPL")),
  });
  const collected = await collectEvidence({
    requirements: pack.evidenceRequirements.filter((item) => item.id === "portfolio-market-snapshot"),
    variables: {},
    capturedAt,
    serverInputs,
  });
  const evidence = collected.items[0];
  assert.equal(evidence.fetchStatus, "succeeded");
  const result: StructuredResult = {
    envelopeVersion: "2.0",
    headline: "Pinned quote action",
    executiveSummary: "The action is linked to the exact pinned quote.",
    changes: [],
    findings: [],
    actionItems: [],
    nextRunSuggestions: [],
    claims: [{
      id: "claim-1",
      statement: "The proposed action uses the pinned current quote.",
      evidenceIds: [evidence.id],
      inference: false,
    }],
    sources: [{
      id: "source-1",
      evidenceId: evidence.id,
      title: evidence.title,
      publisher: evidence.publisher ?? null,
      publishedAt: evidence.publishedAt ?? null,
      url: evidence.sourceUrl ?? null,
      capturedAt: evidence.capturedAt,
      freshness: evidence.freshness ?? "unknown",
      fetchStatus: "succeeded",
      trustTier: evidence.trustTier,
      sourceType: evidence.sourceType,
      sourceRef: evidence.sourceRef ?? null,
      requirementId: evidence.requirementId ?? null,
      contentHash: evidence.contentHash ?? null,
    }],
    domainData: {
      proposedActions: [{ side: "buy", symbol: "AAPL", quantity: 1, price: 101.5, evidenceIds: [evidence.id] }],
    },
    detail: "No external execution is performed.",
  };
  const quality: EvidenceQualityDecision = {
    outcome: "pass",
    policyRef: {
      domainDefinitionVersionId: "domain-provider-v25",
      domainDefinitionVersion: 1,
      contractVersion: "1.0",
      policyVersion: "1.0.0",
      policyDigest: `sha256:${"a".repeat(64)}`,
      evaluatorVersion: "schedio-evidence-quality-evaluator-v1",
    },
    violations: [],
    requirementIds: ["portfolio-market-snapshot"],
    evidenceItemIds: [evidence.id],
  };
  const genericSummary: ReportValidationSummary = {
    validatorVersion: "schedio-result-validator-v2",
    schemaValid: true,
    citationState: "measured",
    citationCoverage: 1,
    claimCount: 1,
    citedClaimCount: 1,
    missingEvidenceIds: [],
    staleEvidenceIds: [],
    warnings: [],
  };
  type EvaluationInputV26 = Parameters<typeof portfolioPublicationEvaluatorV26.evaluate>[0];
  const exactInput: EvaluationInputV26 = {
    result,
    evidenceItems: collected.items,
    evidenceQualityDecision: quality,
    genericSummary,
    evidenceAdapterRefs: collected.adapterRefs,
  };
  const decision = portfolioPublicationEvaluatorV26.evaluate(exactInput);
  assert.equal(decision.outcome, "pass");
  assert.deepEqual(decision.violations, []);

  const unrelatedAdapterRef = {
    adapterId: "runtime_variables",
    version: "runtime-variables-v1",
    implementationDigest: `sha256:${"f".repeat(64)}`,
  };
  for (const evidenceAdapterRefs of [
    [unrelatedAdapterRef, PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26],
    [PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26, unrelatedAdapterRef],
  ]) {
    const multiRequirement = portfolioPublicationEvaluatorV26.evaluate({
      ...exactInput,
      evidenceAdapterRefs: structuredClone(evidenceAdapterRefs),
    });
    assert.equal(multiRequirement.outcome, "pass");
    assert.deepEqual(multiRequirement.violations, []);
  }

  const forgedDigest = `sha256:${"0".repeat(64)}`;
  const mutations: Array<[string, (candidate: EvaluationInputV26) => void]> = [
    ["missing provider", (candidate) => { delete candidate.evidenceItems[0].providerRef; }],
    ["provider id", (candidate) => { candidate.evidenceItems[0].providerRef!.providerId = "forged"; }],
    ["provider version", (candidate) => {
      (candidate.evidenceItems[0].providerRef as { version: string }).version = "forged";
    }],
    ["provider implementation", (candidate) => { candidate.evidenceItems[0].providerRef!.implementationDigest = forgedDigest; }],
    ["provider config", (candidate) => { candidate.evidenceItems[0].providerRef!.configDigest = forgedDigest; }],
    ["provider Pack id", (candidate) => { candidate.evidenceItems[0].providerRef!.packRef.id = "forged"; }],
    ["provider Pack version", (candidate) => { candidate.evidenceItems[0].providerRef!.packRef.version = "forged"; }],
    ["provider Pack contract", (candidate) => {
      (candidate.evidenceItems[0].providerRef!.packRef as { contractVersion: string }).contractVersion = "forged";
    }],
    ["provider Pack implementation", (candidate) => { candidate.evidenceItems[0].providerRef!.packRef.implementationDigest = forgedDigest; }],
    ["missing item adapter", (candidate) => { delete candidate.evidenceItems[0].adapterRef; }],
    ["item adapter id", (candidate) => { candidate.evidenceItems[0].adapterRef!.adapterId = "forged"; }],
    ["item adapter version", (candidate) => { candidate.evidenceItems[0].adapterRef!.version = "forged"; }],
    ["item adapter implementation", (candidate) => { candidate.evidenceItems[0].adapterRef!.implementationDigest = forgedDigest; }],
    ["missing declared adapter", (candidate) => { candidate.evidenceAdapterRefs = []; }],
    ["declared adapter id", (candidate) => { candidate.evidenceAdapterRefs![0].adapterId = "forged"; }],
    ["declared adapter version", (candidate) => { candidate.evidenceAdapterRefs![0].version = "forged"; }],
    ["declared adapter implementation", (candidate) => { candidate.evidenceAdapterRefs![0].implementationDigest = forgedDigest; }],
    ["mixed refs exact first", (candidate) => {
      candidate.evidenceAdapterRefs = [
        structuredClone(PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26),
        { ...PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26, implementationDigest: forgedDigest },
      ];
    }],
    ["mixed refs exact last", (candidate) => {
      candidate.evidenceAdapterRefs = [
        { ...PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26, implementationDigest: forgedDigest },
        structuredClone(PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26),
      ];
    }],
  ];
  for (const [label, mutate] of mutations) {
    const candidate = structuredClone(exactInput);
    mutate(candidate);
    const rejected = portfolioPublicationEvaluatorV26.evaluate(candidate);
    assert.equal(rejected.outcome, "blocked", label);
    assert.deepEqual(rejected.violations.map((violation) => violation.code), [
      "PORTFOLIO_EVIDENCE_PROVENANCE_INVALID",
    ], label);
  }
});

test("credential binding and secret never leak through descriptors, provider refs, inputs or readiness", async () => {
  const descriptors = listDomainPacks();
  const readiness = evidenceProviderReadiness(descriptors, (binding) => binding === "twelve-data-portfolio-v1");
  assert.deepEqual(readiness, [{ providerId: "yahoo_finance_chart_context", version: "1.0.0", configured: true }]);
  assert.deepEqual(Object.keys(readiness[0]).sort(), ["configured", "providerId", "version"]);
  const descriptorJson = JSON.stringify(descriptors);
  assert.doesNotMatch(descriptorJson, /credentialBinding|secretBinding|twelve-data-portfolio-v1|test-secret/);
  assert.doesNotMatch(JSON.stringify(PORTFOLIO_MARKET_PROVIDER_REF_V25), /credentialBinding|secretBinding|twelve-data-portfolio-v1/);
  const input = await acquire([position("AAPL")], async () => response(200, quote("AAPL")));
  assert.doesNotMatch(JSON.stringify(input.values), /credentialBinding|secretBinding|twelve-data-portfolio-v1|test-secret/);
});

test("provider derives symbols only from pinned memory, uses the fixed endpoint/header and is permutation-stable", async () => {
  const requests: Array<{ url: string; headers: Readonly<Record<string, string>>; active: number }> = [];
  let active = 0;
  let maxActive = 0;
  const transport: TrustedProviderHttpTransport = async (request) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    requests.push({ url: request.url, headers: request.headers, active });
    const symbol = new URL(request.url).searchParams.get("symbol")!;
    await Promise.resolve();
    active -= 1;
    return response(200, quote(symbol.split(":")[0], symbol.endsWith(":KRX")
      ? { currency: "KRW", mic_code: "XKRX" }
      : {}));
  };
  const first = await acquire([position("MSFT"), position("005930", "KR", "KRW"), position("AAPL")], transport);
  const second = await acquire([position("AAPL"), position("MSFT"), position("005930", "KR", "KRW")], transport);
  assert.deepEqual(first.values, second.values);
  assert.ok(maxActive <= 4);
  for (const request of requests) {
    const url = new URL(request.url);
    assert.equal(url.origin, "https://api.twelvedata.com");
    assert.equal(url.pathname, "/quote");
    assert.equal(url.searchParams.get("timezone"), "UTC");
    assert.equal(url.searchParams.get("format"), "JSON");
    assert.equal(url.searchParams.has("apikey"), false);
    assert.equal(request.headers.Authorization, "apikey test-secret");
  }
  assert.doesNotMatch(JSON.stringify(first.values), /test-secret/);
});

test("provider produces fresh/stale/unknown items and fails a partial batch closed with exact provider refs", async () => {
  const transport: TrustedProviderHttpTransport = async (request) => {
    const symbol = new URL(request.url).searchParams.get("symbol")!;
    if (symbol === "BAD") return response(403, { code: 403, message: "forbidden", status: "error" });
    const timestamp = symbol === "OLD" ? 1785360000 : symbol === "FUTURE" ? 1785376800 : 1785369600;
    return response(200, quote(symbol, { timestamp, last_quote_at: timestamp, datetime: undefined }));
  };
  const input = await acquire([position("OK"), position("OLD"), position("FUTURE")], transport);
  const items = await portfolioMarketEvidenceAdapterV25.handler({
    id: "portfolio-market-snapshot",
    adapterId: portfolioMarketEvidenceAdapterV25.id,
    adapterVersion: portfolioMarketEvidenceAdapterV25.version,
    title: "quotes",
    required: false,
    trustTier: "primary",
    maxAgeMinutes: 30,
    config: { inputKey: PORTFOLIO_PROVIDER_INPUT_KEY, provider: "twelve-data-quote" },
  }, {}, capturedAt, input);
  const byTitle = new Map(items.map((item) => [item.title.split(" ")[0], item]));
  assert.equal(byTitle.get("OK")?.freshness, "fresh");
  assert.equal(byTitle.get("OLD")?.freshness, "stale");
  assert.equal(byTitle.get("FUTURE")?.freshness, "unknown");
  assert.deepEqual(byTitle.get("OK")?.providerRef, PORTFOLIO_MARKET_PROVIDER_REF_V25);

  const partialInput = await acquire([position("OK"), position("BAD")], transport);
  const partialItems = await portfolioMarketEvidenceAdapterV25.handler({
    id: "portfolio-market-snapshot",
    adapterId: portfolioMarketEvidenceAdapterV25.id,
    adapterVersion: portfolioMarketEvidenceAdapterV25.version,
    title: "quotes",
    required: true,
    trustTier: "primary",
    maxAgeMinutes: 30,
    config: { inputKey: PORTFOLIO_PROVIDER_INPUT_KEY, provider: "twelve-data-quote" },
  }, {}, capturedAt, partialInput);
  assert.ok(partialItems.every((item) => item.fetchStatus === "failed"));
  assert.equal(partialItems.find((item) => item.title.startsWith("OK"))?.errorCode, "PROVIDER_PARTIAL");
});

test("provider fails closed for status, retry, redirect, content, malformed and oversize responses", async () => {
  const cases: Array<[string, TrustedProviderHttpTransport, string, number]> = [
    ["401", async () => response(401, {}), "PROVIDER_UNAUTHORIZED", 1],
    ["403", async () => response(403, {}), "PROVIDER_FORBIDDEN", 1],
    ["400", async () => response(400, {}), "PROVIDER_HTTP_ERROR", 1],
    ["404", async () => response(404, {}), "PROVIDER_NOT_FOUND", 1],
    ["414", async () => response(414, {}), "PROVIDER_HTTP_ERROR", 1],
    ["redirect", async () => ({ ...response(302, {}), redirected: true }), "PROVIDER_REDIRECT_REJECTED", 1],
    ["content", async () => response(200, quote("A"), "text/html"), "PROVIDER_CONTENT_TYPE_INVALID", 1],
    ["jsonp", async () => response(200, quote("A"), "application/jsonp"), "PROVIDER_CONTENT_TYPE_INVALID", 1],
    ["json-evil", async () => response(200, quote("A"), "application/json-evil"), "PROVIDER_CONTENT_TYPE_INVALID", 1],
    ["duplicate-media", async () => response(200, quote("A"), "application/json, application/json"), "PROVIDER_CONTENT_TYPE_INVALID", 1],
    ["malformed-parameter", async () => response(200, quote("A"), "application/json; charset"), "PROVIDER_CONTENT_TYPE_INVALID", 1],
    ["duplicate-parameter", async () => response(200, quote("A"), "application/json; charset=utf-8; CHARSET=utf-8"), "PROVIDER_CONTENT_TYPE_INVALID", 1],
    ["malformed", async () => ({ ...response(200, {}), body: stream("{") }), "PROVIDER_INVALID_JSON", 1],
    ["oversize", async () => ({ ...response(200, {}), body: stream("x".repeat(65 * 1024)) }), "PROVIDER_RESPONSE_OVERSIZE", 1],
    ["bounded-string", async () => response(200, quote("A", { name: "x".repeat(4_097) })), "PROVIDER_JSON_BOUNDS", 1],
    ["symbol-mismatch", async () => response(200, quote("B")), "PROVIDER_INVALID_PAYLOAD", 1],
    ["error-payload", async () => response(200, { code: 400, message: "bad", status: "error" }), "PROVIDER_ERROR_PAYLOAD", 1],
  ];
  for (const [, transport, expected] of cases) {
    const input = await acquire([position("A")], transport);
    const result = (input.values[PORTFOLIO_PROVIDER_INPUT_KEY] as JsonValue[])[0] as Record<string, JsonValue>;
    assert.equal(result.errorCode, expected);
    assert.equal(JSON.stringify(result).includes("test-secret"), false);
  }
  let calls = 0;
  const retry = await acquire([position("A")], async () => {
    calls += 1;
    return calls === 1 ? response(429, {}) : response(200, quote("A"));
  });
  assert.equal(calls, 2);
  assert.equal(((retry.values[PORTFOLIO_PROVIDER_INPUT_KEY] as JsonValue[])[0] as Record<string, JsonValue>).fetchStatus, "succeeded");

  let unavailableCalls = 0;
  const unavailable = await acquire([position("A")], async () => {
    unavailableCalls += 1;
    return response(503, {});
  });
  assert.equal(unavailableCalls, 2);
  assert.equal(((unavailable.values[PORTFOLIO_PROVIDER_INPUT_KEY] as JsonValue[])[0] as Record<string, JsonValue>).errorCode, "PROVIDER_UNAVAILABLE");

  let preResponseCalls = 0;
  const recovered = await acquire([position("A")], async () => {
    preResponseCalls += 1;
    if (preResponseCalls === 1) throw new Error("socket closed before response");
    return response(200, quote("A"));
  });
  assert.equal(preResponseCalls, 2);
  assert.equal(((recovered.values[PORTFOLIO_PROVIDER_INPUT_KEY] as JsonValue[])[0] as Record<string, JsonValue>).fetchStatus, "succeeded");

  const timedOut = await portfolioMarketProviderInternals.acquireQuote(
    { symbol: "A", market: "US", currency: "USD", providerSymbol: "A" },
    "test-secret",
    PORTFOLIO_MARKET_PROVIDER_REF_V25,
    () => new Promise(() => undefined),
    5,
  );
  assert.equal(timedOut.errorCode, "PROVIDER_REQUEST_TIMEOUT");
  assert.equal(timedOut.observation.attemptCount, 2);
});

test("JSON media parameters and quote-time boundaries are fail-closed", async () => {
  for (const contentType of [
    "application/json",
    "Application/JSON; charset=utf-8",
    "application/json; charset=\"utf-8\"; profile=safe",
    "application/json; profile=\"safe;v=1\"",
    "application/json; profile=\"safe,v=1\"",
  ]) {
    const input = await acquire([position("A")], async () => response(200, quote("A"), contentType));
    assert.equal(((input.values[PORTFOLIO_PROVIDER_INPUT_KEY] as JsonValue[])[0] as Record<string, JsonValue>).fetchStatus, "succeeded");
  }

  async function evidenceFor(datetime: string) {
    const input = await acquire([position("A")], async () => response(200, quote("A", {
      timestamp: undefined,
      last_quote_at: undefined,
      datetime,
    })));
    const providerResult = (input.values[PORTFOLIO_PROVIDER_INPUT_KEY] as JsonValue[])[0] as Record<string, JsonValue>;
    if (providerResult.fetchStatus !== "succeeded") return { providerResult, item: undefined };
    const items = await portfolioMarketEvidenceAdapterV25.handler({
      id: "portfolio-market-snapshot",
      adapterId: portfolioMarketEvidenceAdapterV25.id,
      adapterVersion: portfolioMarketEvidenceAdapterV25.version,
      title: "quotes",
      required: true,
      trustTier: "primary",
      maxAgeMinutes: 30,
      config: { inputKey: PORTFOLIO_PROVIDER_INPUT_KEY, provider: "twelve-data-quote" },
    }, {}, capturedAt, input);
    return { providerResult, item: items[0] };
  }

  const exact = await evidenceFor(capturedAt);
  assert.equal(exact.item?.freshness, "fresh");
  assert.equal(exact.item?.fetchStatus, "succeeded");
  const maxAge = await evidenceFor(new Date(Date.parse(capturedAt) - 30 * 60_000).toISOString());
  assert.equal(maxAge.item?.freshness, "fresh");
  assert.equal(maxAge.item?.fetchStatus, "succeeded");
  const future = await evidenceFor(new Date(Date.parse(capturedAt) + 1).toISOString());
  assert.equal(future.item?.freshness, "unknown");
  assert.equal(future.item?.fetchStatus, "failed");
  assert.equal(future.item?.errorCode, "PROVIDER_PUBLISHED_AT_INVALID");
  const malformed = await evidenceFor("not-an-instant");
  assert.equal(malformed.providerResult.fetchStatus, "failed");
  assert.equal(malformed.providerResult.errorCode, "PROVIDER_INVALID_PAYLOAD");
});

test("more than twenty Pack-derived symbols fail before transport and remain bounded", async () => {
  let calls = 0;
  const input = await acquire(Array.from({ length: 21 }, (_, index) => position(`S${index}`)), async () => {
    calls += 1;
    return response(200, quote("unused"));
  });
  const results = input.values[PORTFOLIO_PROVIDER_INPUT_KEY] as JsonValue[];
  assert.equal(calls, 0);
  assert.equal(results.length, 20);
  assert.ok(results.every((item) => (item as Record<string, JsonValue>).errorCode === "PROVIDER_SYMBOL_LIMIT_EXCEEDED"));
});

test("unconfigured provider makes zero calls and forged caller input is ignored by server-owned adapter authority", async () => {
  let calls = 0;
  const unconfigured = await portfolioMarketProviderV25.acquire({
    capturedAt,
    memoryRecords: [position("A")],
    credential: undefined,
    transport: async () => {
    calls += 1;
    return response(200, quote("A"));
    },
  }, PORTFOLIO_MARKET_PROVIDER_REF_V25);
  assert.equal(calls, 0);
  assert.equal(((unconfigured.values[PORTFOLIO_PROVIDER_INPUT_KEY] as JsonValue[])[0] as Record<string, JsonValue>).errorCode, "PROVIDER_UNCONFIGURED");

  const pack = resolveDomainPack("portfolio-tracker");
  const collected = await collectEvidence({
    requirements: pack.evidenceRequirements.filter((item) => item.id === "portfolio-market-snapshot"),
    variables: {},
    capturedAt,
    serverInputs: [{
      namespace: "portfolio.market_provider",
      publisher: "trusted/twelve-data",
      values: { quotes: [{
        fetchStatus: "succeeded",
        providerRef: PORTFOLIO_MARKET_PROVIDER_REF_V25 as unknown as JsonValue,
      }] },
    }],
  });
  assert.equal(collected.items[0].fetchStatus, "missing");
});

test("overall acquisition deadline aborts and settles workers without late dequeue, mutation, or rejection", async () => {
  const records = ["A", "B", "C", "D", "E", "F"].map((symbol) => position(symbol));
  let calls = 0;
  let aborts = 0;
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  try {
    const output = await portfolioMarketProviderInternals.acquirePortfolioMarketProvider({
      capturedAt,
      memoryRecords: records,
      credential: "test-secret",
      transport: async (request) => {
        calls += 1;
        request.signal.addEventListener("abort", () => {
          aborts += 1;
        }, { once: true });
        return new Promise((_, reject) => {
          setTimeout(() => reject(new Error("late transport rejection")), 80);
        });
      },
    }, PORTFOLIO_MARKET_PROVIDER_REF_V25, 20);
    const returned = structuredClone(output.values);
    assert.equal(calls, 4, "deadline must stop dequeueing before the second wave");
    assert.equal(aborts, 4, "every outstanding request observes the shared abort");
    const results = output.values[PORTFOLIO_PROVIDER_INPUT_KEY] as JsonValue[];
    assert.equal(results.length, 6);
    assert.ok(results.every((item) => (
      item as Record<string, JsonValue>
    ).errorCode === "PROVIDER_ACQUISITION_TIMEOUT"));
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(calls, 4);
    assert.deepEqual(output.values, returned, "late transport settlement cannot mutate the returned result");
    assert.deepEqual(unhandled, [], "late transport rejection is observed by the settled race");
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("request and acquisition deadlines cover body streaming and cancel hostile readers", async () => {
  let hangingCanceled = 0;
  const hangingBody = new ReadableStream<Uint8Array>({
    pull() {
      return new Promise<void>(() => undefined);
    },
    cancel() {
      hangingCanceled += 1;
    },
  });
  const started = Date.now();
  const acquisition = await portfolioMarketProviderInternals.acquirePortfolioMarketProvider({
    capturedAt,
    memoryRecords: [position("A")],
    credential: "test-secret",
    transport: async () => ({ status: 200, contentType: "application/json", redirected: false, body: hangingBody }),
  }, PORTFOLIO_MARKET_PROVIDER_REF_V25, 25, 100);
  assert.ok(Date.now() - started < 500, "a headers-only response must not outlive the acquisition deadline");
  assert.equal(hangingCanceled, 1);
  assert.equal(((acquisition.values[PORTFOLIO_PROVIDER_INPUT_KEY] as JsonValue[])[0] as Record<string, JsonValue>).errorCode, "PROVIDER_ACQUISITION_TIMEOUT");

  let slowCanceled = 0;
  const slowTransport: TrustedProviderHttpTransport = async () => ({
    status: 200,
    contentType: "application/json; charset=utf-8",
    redirected: false,
    body: new ReadableStream<Uint8Array>({
      pull() {
        return new Promise<void>(() => undefined);
      },
      cancel() {
        slowCanceled += 1;
      },
    }),
  });
  const slow = await portfolioMarketProviderInternals.acquireQuote(
    { symbol: "A", market: "US", currency: "USD", providerSymbol: "A" },
    "test-secret",
    PORTFOLIO_MARKET_PROVIDER_REF_V25,
    slowTransport,
    10,
  );
  assert.equal(slow.errorCode, "PROVIDER_REQUEST_TIMEOUT");
  assert.equal(slowCanceled, 2, "both bounded attempts cancel their response reader");

  let overflowCanceled = 0;
  const overflow = await acquire([position("A")], async () => ({
    status: 200,
    contentType: "application/json",
    redirected: false,
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(65 * 1024));
      },
      cancel() {
        overflowCanceled += 1;
      },
    }),
  }));
  assert.equal(((overflow.values[PORTFOLIO_PROVIDER_INPUT_KEY] as JsonValue[])[0] as Record<string, JsonValue>).errorCode, "PROVIDER_RESPONSE_OVERSIZE");
  assert.equal(overflowCanceled, 1);
});

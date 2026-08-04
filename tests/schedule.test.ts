import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import {
  calculateNextRunAt,
  previewScheduleTriggers,
} from "../lib/schedule.ts";
import {
  CalendarProviderRegistryError,
  createCalendarProviderRegistry,
  createCalendarProviderRegistryBundle,
  formatCalendarProviderRef,
  validateCalendarProviderAdjustment,
  type TrustedCalendarProviderRegistration,
} from "../lib/calendarProviderRegistry.ts";
import {
  calendarProviderRegistry,
  canonicalizeCalendarProviderReference,
  resolveDomainPack,
} from "../lib/domainRegistry.ts";
import {
  portfolioTrackerPackV26,
  XKRX_CALENDAR_PROVIDER_V26,
  XNYS_CALENDAR_PROVIDER_V26,
} from "../lib/domainPacks/portfolioTrackerV26.ts";
import { portfolioCalendarProvidersV26 } from "../lib/domainPacks/portfolioCalendarV26.ts";
import { portfolioTrackerV26Authority } from "../lib/domainPacks/portfolioTrackerV26Authority.ts";
import { verifyTrustedPackAuthority } from "../lib/trustedPackAuthority.ts";

const providerDigestV1 = `sha256:${"1".repeat(64)}`;
const providerDigestV2 = `sha256:${"2".repeat(64)}`;

const xkrxRef = formatCalendarProviderRef(XKRX_CALENDAR_PROVIDER_V26);
const xnysRef = formatCalendarProviderRef(XNYS_CALENDAR_PROVIDER_V26);

function mutableCalendar(
  registration: TrustedCalendarProviderRegistration,
): TrustedCalendarProviderRegistration {
  return {
    id: registration.id,
    version: registration.version,
    implementationDigest: registration.implementationDigest,
    label: registration.label,
    description: registration.description,
    aliases: [...(registration.aliases ?? [])],
    supportedTimezones: [...registration.supportedTimezones],
    coverage: {
      startDate: registration.coverage.startDate,
      endDate: registration.coverage.endDate,
      reviewedAt: registration.coverage.reviewedAt,
      sourceUrls: [...registration.coverage.sourceUrls],
    },
    dependencySources: { ...(registration.dependencySources ?? {}) },
    adjustOccurrence: registration.adjustOccurrence,
  };
}

function portfolioCalendarRegistry() {
  const registry = createCalendarProviderRegistry();
  registry.registerFromDomainPack(
    portfolioTrackerPackV26,
    portfolioCalendarProvidersV26,
    verifyTrustedPackAuthority(portfolioTrackerV26Authority),
  );
  return registry;
}

test("평일, 휴일 제외와 월말을 현지 날짜 기준으로 계산한다", () => {
  assert.equal(
    calculateNextRunAt("2026-07-24T00:01:00.000Z", {
      scheduleKind: "weekdays",
      time: "09:00",
      timezone: "Asia/Seoul",
    }),
    "2026-07-27T00:00:00.000Z",
  );
  assert.equal(
    calculateNextRunAt("2026-07-24T00:01:00.000Z", {
      scheduleKind: "weekdays",
      time: "09:00",
      timezone: "Asia/Seoul",
      holidayPolicy: "skip",
      holidays: ["2026-07-27"],
    }),
    "2026-07-28T00:00:00.000Z",
  );
  assert.equal(
    calculateNextRunAt("2026-07-25T00:00:00.000Z", {
      scheduleKind: "monthly_last_day",
      time: "09:00",
      timezone: "Asia/Seoul",
    }),
    "2026-07-31T00:00:00.000Z",
  );
});

test("DST spring gap은 첫 유효 분으로 이동한다", () => {
  assert.equal(
    calculateNextRunAt("2026-03-07T12:00:00.000Z", {
      scheduleKind: "daily",
      time: "02:30",
      timezone: "America/New_York",
    }),
    "2026-03-08T07:00:00.000Z",
  );
});

test("legacy schedule PATCH planning preserves alias history and appends only canonical exact refs", () => {
  const historicalV1 = Object.freeze({
    version: 1,
    calendarRef: "generic/business-days/v1",
  });
  let appendedVersions = 0;
  const appendReplacement = (preservedRef: string) => {
    const calendarRef = canonicalizeCalendarProviderReference(preservedRef);
    appendedVersions += 1;
    return Object.freeze({ version: 2, previousVersion: historicalV1.version, calendarRef });
  };

  const replacementV2 = appendReplacement(historicalV1.calendarRef);
  assert.equal(historicalV1.calendarRef, "generic/business-days/v1");
  assert.equal(replacementV2.previousVersion, 1);
  assert.equal(
    replacementV2.calendarRef,
    "calendar-provider/generic_weekday_compatibility/1.0.0/sha256:dee71218d8fa167436f21dbe40053bc0d658a188ae7319d72eea73f41463a69c",
  );
  assert.equal(appendedVersions, 1);

  for (const invalidRef of [
    "missing/calendar/v1",
    `calendar-provider/generic_weekday_compatibility/1.0.0/sha256:${"0".repeat(64)}`,
  ]) {
    const before: number = appendedVersions;
    assert.throws(
      () => appendReplacement(invalidRef),
      (error: unknown) => error instanceof CalendarProviderRegistryError,
    );
    assert.equal(appendedVersions, before);
  }
});

test("DST fall 중복 시각은 현재 시각 이후 가장 이른 인스턴스를 선택한다", () => {
  const definition = {
    scheduleKind: "daily" as const,
    time: "01:30",
    timezone: "America/New_York",
  };
  assert.equal(
    calculateNextRunAt("2026-11-01T04:00:00.000Z", definition),
    "2026-11-01T05:30:00.000Z",
  );
  assert.equal(
    calculateNextRunAt("2026-11-01T05:45:00.000Z", definition),
    "2026-11-01T06:30:00.000Z",
  );
});

test("한 자동화의 여섯 trigger가 각 시간대의 독립 nextRunAt을 계산한다", () => {
  const definitions = [
    ["서울 1", "08:30", "Asia/Seoul"],
    ["서울 2", "12:00", "Asia/Seoul"],
    ["서울 3", "15:20", "Asia/Seoul"],
    ["뉴욕 1", "08:30", "America/New_York"],
    ["뉴욕 2", "12:00", "America/New_York"],
    ["뉴욕 3", "15:20", "America/New_York"],
  ].map(([label, time, timezone]) => ({
    label,
    scheduleKind: "weekdays" as const,
    weekdays: [1, 2, 3, 4, 5],
    time,
    timezone,
    holidayPolicy: "run" as const,
    missedRunPolicy: "run_once" as const,
    contextVariables: { phase: label },
  }));
  const previews = previewScheduleTriggers("2026-07-28T00:00:00.000Z", definitions);

  assert.equal(previews.length, 6);
  assert.equal(new Set(previews.map((item) => item.nextRunAt)).size, 6);
  assert.equal(previews.filter((item) => item.timezone === "Asia/Seoul").length, 3);
  assert.equal(previews.filter((item) => item.timezone === "America/New_York").length, 3);
});

test("Portfolio 2.6 exact calendars enforce reviewed closures and close-relative early sessions", () => {
  const registry = portfolioCalendarRegistry();
  assert.equal(resolveDomainPack("portfolio-tracker").manifest.version, "2.7.0");
  assert.equal(resolveDomainPack(portfolioTrackerPackV26.manifest).manifest.version, "2.6.0");
  assert.equal(resolveDomainPack({
    id: "portfolio-tracker",
    version: "2.5.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:92a075a14f12075c4914991cdcfd7a0726e00055cc51787ff8230bfa6aa2b4e0",
  }).manifest.version, "2.5.0");

  assert.equal(calculateNextRunAt("2026-02-13T00:01:00.000Z", {
    scheduleKind: "weekdays",
    time: "09:00",
    timezone: "Asia/Seoul",
    calendarRef: xkrxRef,
  }, registry), "2026-02-19T00:00:00.000Z");

  assert.equal(calculateNextRunAt("2026-11-26T18:00:00.000Z", {
    scheduleKind: "weekdays",
    time: "15:30",
    timezone: "America/New_York",
    calendarRef: xnysRef,
  }, registry), "2026-11-27T17:30:00.000Z");
  assert.equal(registry.resolve(xnysRef).adjustOccurrence({
    localDate: "2026-12-24",
    timezone: "America/New_York",
    requestedTime: "12:00",
  }).adjustedTime, undefined);
  assert.equal(registry.resolve(xnysRef).adjustOccurrence({
    localDate: "2026-12-24",
    timezone: "America/New_York",
    requestedTime: "16:00",
  }).adjustedTime, "13:00");
});

test("calendar provider coverage, timezone, output and DST boundaries fail closed deterministically", () => {
  const registry = portfolioCalendarRegistry();
  assert.throws(() => registry.resolve(xnysRef).adjustOccurrence({
    localDate: "2029-01-02",
    timezone: "America/New_York",
    requestedTime: "09:30",
  }), (error) => error instanceof CalendarProviderRegistryError
    && error.code === "CALENDAR_PROVIDER_COVERAGE_UNAVAILABLE");
  assert.throws(() => registry.resolve(xkrxRef).adjustOccurrence({
    localDate: "2026-07-30",
    timezone: "America/New_York",
    requestedTime: "09:00",
  }), (error) => error instanceof CalendarProviderRegistryError
    && error.code === "CALENDAR_PROVIDER_TIMEZONE_MISMATCH");
  assert.throws(() => validateCalendarProviderAdjustment({ closed: false, adjustedTime: "25:00" }),
    (error) => error instanceof CalendarProviderRegistryError
      && error.code === "CALENDAR_PROVIDER_OUTPUT_INVALID");
  assert.equal(calculateNextRunAt("2026-03-07T15:00:00.000Z", {
    scheduleKind: "weekdays", time: "09:30", timezone: "America/New_York", calendarRef: xnysRef,
  }, registry), "2026-03-09T13:30:00.000Z");
  assert.equal(calculateNextRunAt("2026-10-31T15:00:00.000Z", {
    scheduleKind: "weekdays", time: "09:30", timezone: "America/New_York", calendarRef: xnysRef,
  }, registry), "2026-11-02T14:30:00.000Z");
});

test("missing 또는 digest-mismatched explicit calendar provider ref는 fail closed한다", () => {
  const registry = portfolioCalendarRegistry();
  const definition = {
    scheduleKind: "daily" as const,
    time: "09:00",
    timezone: "Asia/Seoul",
  };
  const missingRef = formatCalendarProviderRef({
    id: "missing_calendar",
    version: "1.0.0",
    implementationDigest: providerDigestV1,
  });
  const mismatchedRef = formatCalendarProviderRef({
    id: XNYS_CALENDAR_PROVIDER_V26.id,
    version: XNYS_CALENDAR_PROVIDER_V26.version,
    implementationDigest: providerDigestV2,
  });

  assert.throws(
    () => calculateNextRunAt("2026-07-24T00:01:00.000Z", {
      ...definition,
      calendarRef: missingRef,
    }, registry),
    (error) => error instanceof CalendarProviderRegistryError
      && error.code === "CALENDAR_PROVIDER_NOT_FOUND",
  );
  assert.throws(
    () => calculateNextRunAt("2026-07-24T00:01:00.000Z", {
      ...definition,
      calendarRef: mismatchedRef,
    }, registry),
    (error) => error instanceof CalendarProviderRegistryError
      && error.code === "CALENDAR_PROVIDER_REF_MISMATCH",
  );
});

test("public Pack ref만으로 executable calendar를 부착할 수 없고 atomic rollback한다", () => {
  const registry = createCalendarProviderRegistry();
  assert.equal(registry.registerFromDomainPack.length, 3, "trusted production registration has no test callback seam");
  assert.throws(
    () => (registry.registerFromDomainPack as unknown as (...args: unknown[]) => void)({
      id: portfolioTrackerPackV26.id,
      version: portfolioTrackerPackV26.manifest.version,
      contractVersion: portfolioTrackerPackV26.manifest.contractVersion,
      implementationDigest: portfolioTrackerPackV26.manifest.implementationDigest,
    }, [{
      id: "untrusted_calendar",
      version: "1.0.0",
      implementationDigest: providerDigestV1,
      label: "Untrusted",
      description: "Untrusted executable attachment",
      supportedTimezones: ["UTC"],
      coverage: { startDate: "2026-01-01", endDate: "2026-12-31", reviewedAt: "2026-07-30", sourceUrls: ["https://example.com"] },
      adjustOccurrence() {
        return { closed: false };
      },
    }]),
    /authority|invalid/i,
  );
  assert.equal(registry.descriptors().length, 0);

  const child = spawnSync(process.execPath, [
    ...process.execArgv.filter((argument) => argument !== "--test" && !argument.startsWith("--test-")),
    "--input-type=module",
    "--eval",
    `
      const domainRegistry = await import('./lib/domainRegistry.ts');
      const calendarCore = await import('./lib/calendarProviderRegistry.ts');
      const calendarPack = await import('./lib/domainPacks/portfolioCalendarV26.ts');
      let mutationError = '';
      try { domainRegistry.calendarProviderRegistry.registerFromDomainPack = () => undefined; }
      catch (caught) { mutationError = String(caught); }
      domainRegistry.ensureDomainRegistryInitialized();
      const pack = domainRegistry.resolveDomainPack('portfolio-tracker');
      const registration = calendarPack.XKRX_CALENDAR_PROVIDER_V26;
      const reference = calendarCore.formatCalendarProviderRef(registration);
      const input = { localDate: '2026-08-17', timezone: 'Asia/Seoul', requestedTime: '09:00' };
      const before = {
        descriptors: domainRegistry.calendarProviderRegistry.descriptors().map((item) => item.id),
        result: domainRegistry.calendarProviderRegistry.resolve(reference).adjustOccurrence(input),
      };
      const attemptErrors = [];
      for (const [method, args] of [
        ['unregisterDomainPack', [pack]],
        ['rollbackDomainPack', [pack.manifest]],
        ['commitPrepared', [{ descriptors: [registration] }]],
        ['registerFromDomainPack', [pack, [registration], {}]],
      ]) {
        try { domainRegistry.calendarProviderRegistry[method](...args); }
        catch (caught) { attemptErrors.push(String(caught)); }
      }
      const after = {
        descriptors: domainRegistry.calendarProviderRegistry.descriptors().map((item) => item.id),
        result: domainRegistry.calendarProviderRegistry.resolve(reference).adjustOccurrence(input),
      };
      console.log(JSON.stringify({
        mutationError,
        surface: Object.keys(domainRegistry.calendarProviderRegistry).sort(),
        attemptErrors,
        before,
        after,
      }));
    `,
  ], { cwd: process.cwd(), encoding: "utf8", timeout: 20_000 });
  assert.equal(child.status, 0, child.stderr || child.stdout);
  const protectedFacade = JSON.parse(child.stdout.trim()) as {
    mutationError: string;
    surface: string[];
    attemptErrors: string[];
    before: { descriptors: string[]; result: { closed: boolean } };
    after: { descriptors: string[]; result: { closed: boolean } };
  };
  assert.match(protectedFacade.mutationError, /TypeError/);
  assert.deepEqual(protectedFacade.surface, ["canonicalReference", "descriptors", "resolve"]);
  assert.equal(protectedFacade.attemptErrors.length, 4);
  assert.equal(protectedFacade.attemptErrors.every((error) => /TypeError/.test(error)), true);
  assert.deepEqual(protectedFacade.before, protectedFacade.after);
  assert.deepEqual(protectedFacade.after.descriptors, [
    "generic_weekday_compatibility",
    "xkrx_official_sessions",
    "xnys_official_sessions",
  ]);
  assert.equal(protectedFacade.after.result.closed, true);
  const clean = portfolioCalendarRegistry();
  assert.equal(clean.descriptors().length, 2);
  assert.throws(() => clean.registerFromDomainPack(
    portfolioTrackerPackV26,
    portfolioCalendarProvidersV26,
    verifyTrustedPackAuthority(portfolioTrackerV26Authority),
  ), (error) => error instanceof CalendarProviderRegistryError
    && error.code === "CALENDAR_PROVIDER_DUPLICATE");
  assert.equal(clean.descriptors().length, 2);
});

test("calendar registration snapshots every descriptor once and uses one detached handler graph", () => {
  const observations: Array<{
    getCalls: number;
    descriptorCalls: Map<PropertyKey, number>;
  }> = [];
  const observed = <T extends object>(target: T) => {
    const state = { getCalls: 0, descriptorCalls: new Map<PropertyKey, number>() };
    observations.push(state);
    return new Proxy(target, {
      get(inner, key, receiver) {
        state.getCalls += 1;
        return Reflect.get(inner, key, receiver);
      },
      getOwnPropertyDescriptor(inner, key) {
        state.descriptorCalls.set(key, (state.descriptorCalls.get(key) ?? 0) + 1);
        return Reflect.getOwnPropertyDescriptor(inner, key);
      },
    });
  };
  const source = mutableCalendar(XKRX_CALENDAR_PROVIDER_V26);
  const aliasesTarget = [...(source.aliases ?? [])];
  const timezonesTarget = [...source.supportedTimezones];
  const sourceUrlsTarget = [...source.coverage.sourceUrls];
  const coverageTarget = { ...source.coverage, sourceUrls: observed(sourceUrlsTarget) };
  const dependenciesTarget = { ...(source.dependencySources ?? {}) };
  const registrationTarget: TrustedCalendarProviderRegistration = {
    ...source,
    aliases: observed(aliasesTarget),
    supportedTimezones: observed(timezonesTarget),
    coverage: observed(coverageTarget),
    dependencySources: observed(dependenciesTarget),
  };
  const registration = observed(registrationTarget);
  const registrations = observed([registration]);
  const registry = createCalendarProviderRegistry();
  const prepared = registry.assertCanRegister(
    portfolioTrackerPackV26,
    registrations,
    verifyTrustedPackAuthority(portfolioTrackerV26Authority),
  );

  let forgedCalls = 0;
  registrationTarget.adjustOccurrence = () => {
    forgedCalls += 1;
    return { closed: false };
  };
  aliasesTarget.push("forged/calendar/alias");
  timezonesTarget.push("UTC");
  sourceUrlsTarget.push("https://example.com/forged");
  coverageTarget.startDate = "2025-01-01";
  dependenciesTarget.utcWeekday = () => 1;
  registry.commitPrepared(prepared);

  const resolved = registry.resolve(xkrxRef);
  assert.deepEqual(resolved.descriptor.aliases, ["portfolio/calendar/xkrx/2026"]);
  assert.deepEqual(resolved.descriptor.supportedTimezones, ["Asia/Seoul"]);
  assert.equal(resolved.descriptor.coverage.startDate, "2026-01-01");
  assert.equal(resolved.descriptor.coverage.sourceUrls.length, 2);
  assert.equal(resolved.adjustOccurrence({
    localDate: "2026-08-17",
    timezone: "Asia/Seoul",
    requestedTime: "09:00",
  }).closed, true);
  assert.equal(forgedCalls, 0);
  for (const observation of observations) {
    assert.equal(observation.getCalls, 0);
    assert.equal([...observation.descriptorCalls.values()].every((count) => count === 1), true);
  }
});

test("calendar registration rejects accessor, sparse, unknown, symbol and non-data graphs", () => {
  const registry = createCalendarProviderRegistry();
  const authority = verifyTrustedPackAuthority(portfolioTrackerV26Authority);
  const rejected: TrustedCalendarProviderRegistration[] = [];

  const accessor = mutableCalendar(XKRX_CALENDAR_PROVIDER_V26);
  Object.defineProperty(accessor, "label", { enumerable: true, get: () => "hostile" });
  rejected.push(accessor);
  rejected.push({ ...mutableCalendar(XKRX_CALENDAR_PROVIDER_V26), unknown: true } as unknown as TrustedCalendarProviderRegistration);
  const symbol = mutableCalendar(XKRX_CALENDAR_PROVIDER_V26) as TrustedCalendarProviderRegistration & { [key: symbol]: boolean };
  Object.defineProperty(symbol, Symbol("hostile"), { value: true, enumerable: true });
  rejected.push(symbol);
  const nonEnumerable = mutableCalendar(XKRX_CALENDAR_PROVIDER_V26);
  Object.defineProperty(nonEnumerable, "label", { value: nonEnumerable.label, enumerable: false });
  rejected.push(nonEnumerable);
  const sparseAliases = mutableCalendar(XKRX_CALENDAR_PROVIDER_V26);
  sparseAliases.aliases = new Array<string>(1);
  rejected.push(sparseAliases);
  const coverageAccessor = mutableCalendar(XKRX_CALENDAR_PROVIDER_V26);
  Object.defineProperty(coverageAccessor.coverage, "startDate", {
    enumerable: true,
    get: () => "2026-01-01",
  });
  rejected.push(coverageAccessor);
  const dependencyAccessor = mutableCalendar(XKRX_CALENDAR_PROVIDER_V26);
  Object.defineProperty(dependencyAccessor.dependencySources, "utcWeekday", {
    enumerable: true,
    get: () => XKRX_CALENDAR_PROVIDER_V26.dependencySources!.utcWeekday,
  });
  rejected.push(dependencyAccessor);

  for (const registration of rejected) {
    assert.throws(
      () => registry.assertCanRegister(portfolioTrackerPackV26, [registration], authority),
      (error) => error instanceof CalendarProviderRegistryError
        && error.code === "CALENDAR_PROVIDER_REGISTRATION_INVALID",
    );
  }
  assert.equal(registry.descriptors().length, 0);
});

test("dynamic calendar source and metadata mismatches fail before duplicate lookup", () => {
  const registry = createCalendarProviderRegistry();
  const authority = verifyTrustedPackAuthority(portfolioTrackerV26Authority);
  registry.registerFromDomainPack(portfolioTrackerPackV26, [XKRX_CALENDAR_PROVIDER_V26], authority);

  const transformedHandler = mutableCalendar(XKRX_CALENDAR_PROVIDER_V26);
  transformedHandler.adjustOccurrence = (...args) => XKRX_CALENDAR_PROVIDER_V26.adjustOccurrence(...args);
  assert.throws(
    () => registry.registerFromDomainPack(portfolioTrackerPackV26, [transformedHandler], authority),
    (error: unknown) => error instanceof Error
      && "code" in error
      && error.code === "TRUSTED_SOURCE_IDENTITY_MISMATCH",
  );

  const transformedDependency = mutableCalendar(XKRX_CALENDAR_PROVIDER_V26);
  transformedDependency.dependencySources = {
    ...transformedDependency.dependencySources,
    utcWeekday: (...args: never[]) => (
      XKRX_CALENDAR_PROVIDER_V26.dependencySources!.utcWeekday(...args)
    ),
  };
  assert.throws(
    () => registry.registerFromDomainPack(portfolioTrackerPackV26, [transformedDependency], authority),
    (error: unknown) => error instanceof Error
      && "code" in error
      && error.code === "TRUSTED_SOURCE_IDENTITY_MISMATCH",
  );

  for (const altered of [
    { ...mutableCalendar(XKRX_CALENDAR_PROVIDER_V26), label: "Altered calendar label" },
    {
      ...mutableCalendar(XKRX_CALENDAR_PROVIDER_V26),
      coverage: { ...XKRX_CALENDAR_PROVIDER_V26.coverage, reviewedAt: "2026-07-29" },
    },
    { ...mutableCalendar(XKRX_CALENDAR_PROVIDER_V26), implementationDigest: providerDigestV1 },
  ]) {
    assert.throws(
      () => registry.registerFromDomainPack(portfolioTrackerPackV26, [altered], authority),
      (error) => error instanceof CalendarProviderRegistryError
        && error.code === "CALENDAR_PROVIDER_IDENTITY_MISMATCH",
    );
  }
  assert.equal(registry.descriptors().length, 1);
});

test("calendar bootstrap factory is isolated and shared public surfaces expose raw authority only", async () => {
  const calendarModule = await import("../lib/calendarProviderRegistry.ts");
  const domainModule = await import("../lib/domainRegistry.ts");
  for (const name of [
    "calendarProviderBootstrap",
    "bindInitialTrustedCalendarSourceGraph",
    "hasExactInitialTrustedCalendarSourceGraph",
  ]) {
    assert.equal(name in calendarModule, false);
    assert.equal(name in domainModule, false);
  }
  assert.equal(Object.isFrozen(domainModule.calendarProviderRegistry), true);

  const transformed = mutableCalendar(XKRX_CALENDAR_PROVIDER_V26);
  transformed.adjustOccurrence = () => ({ closed: false });
  const raw = createCalendarProviderRegistryBundle();
  assert.throws(
    () => raw.mutation.registerFromDomainPack(
      portfolioTrackerPackV26,
      [transformed],
      verifyTrustedPackAuthority(portfolioTrackerV26Authority),
    ),
    (error: unknown) => error instanceof Error
      && "code" in error
      && error.code === "TRUSTED_SOURCE_IDENTITY_MISMATCH",
  );

  let bound: TrustedCalendarProviderRegistration | undefined;
  const isolated = createCalendarProviderRegistryBundle({
    bindInitialExactSourceGraph(registration) { bound = registration; },
    hasInitialExactSourceGraph(registration) { return registration === bound; },
  });
  isolated.bootstrap.registerFromDomainPack(
    portfolioTrackerPackV26,
    [transformed],
    verifyTrustedPackAuthority(portfolioTrackerV26Authority),
  );
  assert.equal(isolated.registry.resolve(xkrxRef).adjustOccurrence({
    localDate: "2026-08-17",
    timezone: "Asia/Seoul",
    requestedTime: "09:00",
  }).closed, false);
  assert.equal(domainModule.calendarProviderRegistry.resolve(xkrxRef).adjustOccurrence({
    localDate: "2026-08-17",
    timezone: "Asia/Seoul",
    requestedTime: "09:00",
  }).closed, true);
  isolated.mutation.unregisterDomainPack(portfolioTrackerPackV26);
  assert.throws(
    () => isolated.registry.resolve(xkrxRef),
    (error) => error instanceof CalendarProviderRegistryError
      && error.code === "CALENDAR_PROVIDER_NOT_FOUND",
  );
  assert.equal(domainModule.calendarProviderRegistry.resolve(xkrxRef).adjustOccurrence({
    localDate: "2026-08-17",
    timezone: "Asia/Seoul",
    requestedTime: "09:00",
  }).closed, true);
});

test("partial multi-calendar commit rolls back every provider and alias", () => {
  const registry = createCalendarProviderRegistry();
  const prepared = registry.assertCanRegister(
    portfolioTrackerPackV26,
    portfolioCalendarProvidersV26,
    verifyTrustedPackAuthority(portfolioTrackerV26Authority),
  );
  const originalSet = Map.prototype.set;
  Map.prototype.set = function set(this: Map<unknown, unknown>, key: unknown, value: unknown) {
    if (key === "portfolio/calendar/xnys/2026-2028") {
      throw new Error("injected calendar alias commit failure");
    }
    return Reflect.apply(originalSet, this, [key, value]);
  } as typeof Map.prototype.set;
  try {
    assert.throws(() => registry.commitPrepared(prepared), /injected calendar alias commit failure/);
  } finally {
    Map.prototype.set = originalSet;
  }
  assert.deepEqual(registry.descriptors(), []);
  for (const reference of [xkrxRef, xnysRef, "portfolio/calendar/xkrx/2026", "portfolio/calendar/xnys/2026-2028"]) {
    assert.throws(
      () => registry.resolve(reference),
      (error) => error instanceof CalendarProviderRegistryError
        && error.code === "CALENDAR_PROVIDER_NOT_FOUND",
    );
  }
});

test("trusted calendar descriptor graph and exact refs are immutable detached projections", () => {
  const registry = portfolioCalendarRegistry();
  const resolved = registry.resolve(xnysRef);
  const descriptor = resolved.descriptor as unknown as { label: string; supportedTimezones: string[]; coverage: { sourceUrls: string[] } };
  assert.throws(() => { descriptor.label = "mutated"; }, TypeError);
  assert.throws(() => { descriptor.supportedTimezones.push("UTC"); }, TypeError);
  assert.throws(() => { descriptor.coverage.sourceUrls.push("https://example.com"); }, TypeError);
  assert.equal(resolved.descriptor.label, "NYSE equities (XNYS, reviewed 2026–2028)");
  assert.equal(resolved.descriptor.sourcePackRef.version, "2.6.0");
  assert.equal(resolved.adjustOccurrence({
    localDate: "2026-07-30",
    timezone: "America/New_York",
    requestedTime: "09:30",
  }).closed, false);
  assert.equal(Object.isFrozen(resolved), true);
  assert.equal(Object.isFrozen(resolved.descriptor), true);
  assert.equal(Object.isFrozen(resolved.descriptor.sourcePackRef), true);
});

test("provider 부재와 legacy generic alias는 기존 fallback을 보존하고 provider 조정도 DST 정책을 따른다", () => {
  const definition = {
    scheduleKind: "weekdays" as const,
    time: "09:00",
    timezone: "Asia/Seoul",
  };
  const fallback = calculateNextRunAt("2026-07-24T00:01:00.000Z", definition);
  assert.equal(fallback, "2026-07-27T00:00:00.000Z");
  assert.equal(
    calculateNextRunAt("2026-07-24T00:01:00.000Z", {
      ...definition,
      calendarRef: "generic/business-days/v1",
    }),
    fallback,
  );
  assert.match(
    calendarProviderRegistry.canonicalReference("generic/business-days/v1"),
    /^calendar-provider\/generic_weekday_compatibility\/1\.0\.0\/sha256:[a-f0-9]{64}$/,
  );

  const registry = portfolioCalendarRegistry();
  assert.equal(calculateNextRunAt("2026-03-07T15:00:00.000Z", {
    scheduleKind: "weekdays",
    time: "09:00",
    timezone: "America/New_York",
    calendarRef: xnysRef,
  }, registry), "2026-03-09T13:00:00.000Z");
});

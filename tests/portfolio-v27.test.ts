import assert from "node:assert/strict";
import test from "node:test";
import { collectEvidence } from "../lib/evidenceFabric.ts";
import { resolveDomainPack } from "../lib/domainRegistry.ts";
import { validateJsonSchema } from "../lib/memoryKernel.ts";
import { evaluatePublication } from "../lib/publicationEvaluator.ts";
import { validateScheduleDefinition } from "../lib/schedule.ts";
import { acquirePackProviderInputs } from "../lib/trustedEvidenceProviderRuntime.ts";
import {
  PORTFOLIO_MARKET_CONTEXT_V27,
  portfolioMarketProviderV27Internals,
} from "../lib/domainPacks/portfolioMarketProviderV27.ts";
import {
  PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V27,
  PORTFOLIO_MARKET_PROVIDER_REF_V27,
  portfolioMarketEvidenceAdapterV27,
  portfolioPublicationEvaluatorV27,
  portfolioTrackerPackV27,
} from "../lib/domainPacks/portfolioTrackerV27.ts";
import type { StructuredResult } from "../types/automation.ts";
import type { JsonValue, MemoryRecord } from "../types/domain.ts";
import type {
  TrustedProviderHttpResponse,
  TrustedProviderHttpTransport,
} from "../lib/trustedEvidenceProviderRegistry.ts";

const capturedAt = "2026-08-05T14:00:00.000Z";

function position(symbol: string): MemoryRecord {
  return {
    id: `position-${symbol}`,
    automationId: "automation-v27",
    namespace: "portfolio",
    recordType: "position",
    key: symbol.toLowerCase(),
    label: `${symbol} position`,
    value: { symbol, market: "US", quantity: 1, averageCost: 100, currency: "USD" },
    managementState: "tracking",
    priority: 70,
    tags: ["position"],
    schemaVersion: 1,
    provenance: { source: "user", actorId: "user-v27" },
    updatedBy: "user",
    updatedById: "user-v27",
    updatedAt: capturedAt,
  };
}

function accountConstraint(
  key: string,
  kind: "cash_balance" | "cash_reserve_minimum",
  currency: "USD" | "KRW",
  amount: number,
): MemoryRecord {
  return {
    id: `constraint-${key}`,
    automationId: "automation-v27",
    namespace: "portfolio",
    recordType: "constraint",
    key,
    label: key,
    value: { kind, currency, amount },
    managementState: "tracking",
    priority: 90,
    tags: ["account-authority"],
    schemaVersion: 1,
    provenance: { source: "user", actorId: "user-v27" },
    updatedBy: "user",
    updatedById: "user-v27",
    updatedAt: capturedAt,
  };
}

const accountRecords = [
  accountConstraint("usd-cash", "cash_balance", "USD", 2_200),
  accountConstraint("krw-cash", "cash_balance", "KRW", 4_000_000),
  accountConstraint("usd-reserve", "cash_reserve_minimum", "USD", 2_000),
];

function stream(value: string) {
  const bytes = new TextEncoder().encode(value);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

function response(status: number, body: unknown): TrustedProviderHttpResponse {
  return {
    status,
    contentType: "application/json",
    redirected: false,
    body: stream(JSON.stringify(body)),
  };
}

function quote(symbol: string) {
  return {
    chart: {
      error: null,
      result: [{
        meta: {
          symbol,
          longName: symbol,
          fullExchangeName: symbol === "KRW=X" ? "CCY" : "NASDAQ",
          instrumentType: symbol === "KRW=X" ? "CURRENCY" : "ETF",
          currency: symbol === "KRW=X" ? "KRW" : "USD",
          regularMarketTime: Date.parse(capturedAt) / 1_000,
          regularMarketPrice: 101.5,
          regularMarketDayHigh: 103,
          regularMarketDayLow: 99,
          regularMarketVolume: 1000,
          previousClose: 100,
        },
      }],
    },
  };
}

function symbolFromRequest(url: string) {
  return decodeURIComponent(new URL(url).pathname.split("/").at(-1) ?? "");
}

function rssFixture(publishedAt = new Date(Date.parse(capturedAt) - 60 * 60_000).toUTCString()) {
  return `<?xml version="1.0"?><rss><channel><item><title>Current market update</title><description>Current policy and market facts.</description><link>https://example.com/current-update</link><pubDate>${publishedAt}</pubDate></item></channel></rss>`;
}

test("Portfolio 2.7 exposes the exact US open-plus-30 template and eight-section contract", () => {
  const pack = resolveDomainPack("portfolio-tracker");
  assert.equal(pack.manifest.version, "2.7.0");
  assert.equal(pack.manifest.implementationDigest, portfolioTrackerPackV27.manifest.implementationDigest);
  assert.deepEqual(pack.evidenceProviderRefs, [PORTFOLIO_MARKET_PROVIDER_REF_V27]);
  assert.equal(portfolioMarketEvidenceAdapterV27.outputSchema.maxItems, 24);
  assert.deepEqual(
    PORTFOLIO_MARKET_CONTEXT_V27.map((item) => item.symbol).sort(),
    ["DGRO", "DIA", "DXY", "IWM", "QQQ", "QUAL", "SMH", "SOXX", "SPY", "USD/KRW", "US10Y", "VIX", "VTI", "VXUS", "XLU", "XLV"].sort(),
  );
  assert.ok(pack.promptFragment?.includes("Never reuse prices"));
  assert.equal(pack.previousRunContextPolicy, "none");
  assert.deepEqual(pack.reportSchema?.required, [
    "contractVersion", "executionBasis", "marketSummary", "priceTable", "accountDiagnosis",
    "holdingStrategies", "attractivenessRanking", "orderPlan", "finalConclusion", "proposedActions",
  ]);
  const template = pack.scheduleTemplates?.find((item) => item.id === "us-open-plus-30");
  assert.ok(template);
  assert.equal(template.scheduleTriggers.length, 1);
  const trigger = template.scheduleTriggers[0];
  assert.equal(trigger.time, "10:00");
  assert.equal(trigger.timezone, "America/New_York");
  assert.equal(trigger.holidayPolicy, "skip");
  assert.match(trigger.calendarRef ?? "", /^calendar-provider\/xnys_official_sessions\/2026-2028\.1\/sha256:/);
  validateScheduleDefinition(trigger);
  assert.deepEqual(
    pack.evidenceRequirements.map((item) => item.id),
    [
      "runtime-variables",
      "portfolio-market-snapshot",
      "portfolio-news-fed",
      "portfolio-news-bls",
      "portfolio-news-marketwatch",
      "portfolio-news-markets",
    ],
  );
});

test("Portfolio 2.7 accepts the nine-holding prompt universe within its 24-item adapter bound", async () => {
  const pack = resolveDomainPack(portfolioTrackerPackV27.manifest);
  const holdingSymbols = ["JEPI", "JEPQ", "SCHD", "VOO", "GOOGL", "QQQM", "SOXX", "VXUS", "VTI"];
  const requested: string[] = [];
  const serverInputs = await acquirePackProviderInputs({
    pack,
    expectedRefs: pack.evidenceProviderRefs!,
    memoryRecords: [...holdingSymbols.map(position), ...accountRecords],
    capturedAt,
    credentialFor: () => undefined,
    transport: async (request) => {
      const symbol = symbolFromRequest(request.url);
      requested.push(symbol);
      return response(200, quote(symbol));
    },
  });
  const collected = await collectEvidence({
    requirements: pack.evidenceRequirements.filter((item) => item.id === "portfolio-market-snapshot"),
    variables: {},
    capturedAt,
    serverInputs,
    expectedAdapterRefs: [PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V27],
  });
  assert.equal(new Set(requested).size, 22);
  assert.equal(collected.items.length, 22);
  assert.ok(collected.items.every((item) => item.fetchStatus === "succeeded"));
  assert.deepEqual(validateJsonSchema(collected.items, portfolioMarketEvidenceAdapterV27.outputSchema), []);
});

test("Portfolio 2.7 pins holdings plus the versioned market context and preserves percent change", async () => {
  const pack = resolveDomainPack(portfolioTrackerPackV27.manifest);
  const requested: string[] = [];
  const transport: TrustedProviderHttpTransport = async (request) => {
    const symbol = symbolFromRequest(request.url);
    requested.push(symbol);
    return response(200, quote(symbol));
  };
  const serverInputs = await acquirePackProviderInputs({
    pack,
    expectedRefs: pack.evidenceProviderRefs!,
    memoryRecords: [position("AAPL"), ...accountRecords],
    capturedAt,
    credentialFor: () => "test-secret",
    transport,
  });
  const expectedSymbols = ["AAPL", ...PORTFOLIO_MARKET_CONTEXT_V27.map((item) => item.providerSymbol)].sort();
  assert.deepEqual(requested.sort(), expectedSymbols);
  const raw = serverInputs[0].values.quotes as JsonValue[];
  assert.equal(raw.length, expectedSymbols.length);
  assert.ok(raw.every((item) => (
    typeof (item as Record<string, JsonValue>).providerRef === "object"
  )));

  const collected = await collectEvidence({
    requirements: pack.evidenceRequirements.filter((item) => item.id === "portfolio-market-snapshot"),
    variables: {},
    capturedAt,
    serverInputs,
    expectedAdapterRefs: [PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V27],
  });
  const originalFetch = globalThis.fetch;
  const newsCollected = await (async () => {
    try {
      globalThis.fetch = (async () => new Response(rssFixture(), {
        status: 200,
        headers: { "content-type": "application/rss+xml" },
      })) as typeof fetch;
      return await collectEvidence({
        requirements: pack.evidenceRequirements.filter((item) => item.id.startsWith("portfolio-news-")),
        variables: {},
        capturedAt,
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  })();
  const newsItems = newsCollected.items;
  assert.equal(collected.items.length, expectedSymbols.length);
  assert.ok(collected.items.every((item) => item.fetchStatus === "succeeded" && item.freshness === "fresh"));
  assert.ok(collected.items.every((item) => JSON.stringify(item.providerRef) === JSON.stringify(PORTFOLIO_MARKET_PROVIDER_REF_V27)));
  const aapl = collected.items.find((item) => (item.value as Record<string, JsonValue>).symbol === "AAPL");
  const usdKrw = collected.items.find((item) => (item.value as Record<string, JsonValue>).symbol === "USD/KRW");
  assert.ok(aapl);
  assert.ok(usdKrw);
  const value = aapl.value as Record<string, JsonValue>;
  assert.equal(value.previousClose, 100);
  assert.equal(value.dayChangePercent, 1.5);
  assert.equal(value.evidenceRole, "holding");
  assert.equal(value.positionQuantity, 1);
  assert.equal(value.positionAverageCost, 100);
  const fxValue = usdKrw.value as Record<string, JsonValue>;
  assert.equal(fxValue.accountCashUsd, 2_200);
  assert.equal(fxValue.accountCashKrw, 4_000_000);
  assert.equal(fxValue.accountReserveMinimumUsd, 2_000);
  assert.equal(fxValue.accountDataComplete, true);
  const mergedContext = portfolioMarketProviderV27Internals.deriveMarketUniverseV27([
    position("SOXX"),
    ...accountRecords,
  ]);
  const soxx = mergedContext.find((item) => item.symbol === "SOXX");
  assert.equal(soxx?.evidenceRole, "holding");
  assert.equal(soxx?.marketContextRole, "semiconductor-primary");
  const conflictingAccount = portfolioMarketProviderV27Internals.deriveMarketUniverseV27([
    position("AAPL"),
    ...accountRecords,
    accountConstraint("usd-cash-conflict", "cash_balance", "USD", 9_999),
  ]).find((item) => item.symbol === "USD/KRW");
  assert.equal(conflictingAccount?.accountCashUsd, null);
  assert.equal(conflictingAccount?.accountDataComplete, false);
  const koreanPosition = position("005930");
  koreanPosition.value = { ...koreanPosition.value as Record<string, JsonValue>, market: "KRX", currency: "KRW" };
  const partialServerInputs = await acquirePackProviderInputs({
    pack,
    expectedRefs: pack.evidenceProviderRefs!,
    memoryRecords: [position("AAPL"), koreanPosition, ...accountRecords],
    capturedAt,
    credentialFor: () => undefined,
    transport: async (request) => {
      const symbol = symbolFromRequest(request.url);
      return ["^VIX", "005930:KRX"].includes(symbol)
        ? response(503, { error: "unavailable" })
        : response(200, quote(symbol));
    },
  });
  const partialCollected = await collectEvidence({
    requirements: pack.evidenceRequirements.filter((item) => item.id === "portfolio-market-snapshot"),
    variables: {},
    capturedAt,
    serverInputs: partialServerInputs,
    expectedAdapterRefs: [PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V27],
  });
  const vixFailure = partialCollected.items.find((item) => item.title.startsWith("VIX "));
  assert.ok(vixFailure);
  assert.equal(vixFailure.fetchStatus, "failed");
  assert.equal(vixFailure.sourceUrl, "https://finance.yahoo.com/quote/%5EVIX");
  assert.equal(vixFailure.publisher, "trusted/yahoo-finance");
  const koreanFailure = partialCollected.items.find((item) => item.title.startsWith("005930 "));
  assert.ok(koreanFailure);
  assert.equal(koreanFailure.fetchStatus, "failed");
  assert.equal(koreanFailure.sourceRef, "provider:yahoo-finance:005930:KRX");
  assert.equal(koreanFailure.sourceUrl, "https://finance.yahoo.com/quote/005930%3AKRX");
  const positionValue = 101.5;
  const cashUsd = 2200;
  const usdAccountValue = positionValue + cashUsd;
  const priceTable = collected.items.map((item) => {
    const market = item.value as Record<string, JsonValue>;
    const holding = market.evidenceRole === "holding";
    return {
      symbol: market.symbol,
      evidenceId: item.id,
      currentPrice: market.price,
      dayChangePercent: market.dayChangePercent,
      intradayHigh: market.high,
      intradayLow: market.low,
      quantity: holding ? 1 : null,
      averageCost: holding ? 100 : null,
      averageCostState: holding ? "gain" : "not_applicable",
      positionValueUsd: holding ? positionValue : null,
      unrealizedPnlUsd: holding ? 1.5 : null,
      unrealizedPnlPercent: holding ? 1.5 : null,
      portfolioWeightPercent: holding ? (positionValue / usdAccountValue) * 100 : null,
    };
  });

  const result: StructuredResult = {
    envelopeVersion: "2.0",
    headline: "Exact order plan",
    executiveSummary: "Uses only the pinned quote.",
    changes: [],
    findings: [],
    actionItems: [],
    nextRunSuggestions: [],
    claims: [{ id: "claim-aapl", statement: "AAPL is quoted at 101.5.", evidenceIds: [aapl.id], inference: false }],
    sources: [{
      id: "source-aapl",
      evidenceId: aapl.id,
      title: aapl.title,
      publisher: aapl.publisher ?? null,
      publishedAt: aapl.publishedAt ?? null,
      url: aapl.sourceUrl ?? null,
      capturedAt: aapl.capturedAt,
      freshness: aapl.freshness ?? "unknown",
      fetchStatus: "succeeded",
      trustTier: aapl.trustTier,
      sourceType: aapl.sourceType,
      sourceRef: aapl.sourceRef ?? null,
      requirementId: aapl.requirementId ?? null,
      contentHash: aapl.contentHash ?? null,
    }],
    domainData: {
      contractVersion: "portfolio-us-open-report-v1",
      executionBasis: {
        capturedAt,
        kst: "2026-08-05 23:00 KST",
        et: "2026-08-05 10:00 ET",
        sessionState: "regular",
        priceSource: "Yahoo Finance pinned chart snapshot",
        delayedPossible: true,
        tossPriceAvailable: false,
        brokerVerificationRequired: true,
        limitations: ["TOSS quote unavailable"],
      },
      marketSummary: {
        regime: "mixed",
        summary: "Pinned benchmark and macro context.",
        benchmarkEvidenceIds: collected.items.filter((item) => [
          "sp-500-proxy", "nasdaq-100-proxy", "dow-jones-proxy", "russell-2000-proxy",
          "semiconductor-primary", "semiconductor-comparison",
        ].includes(String((item.value as Record<string, JsonValue>).evidenceRole))).map((item) => item.id),
        macroEvidenceIds: collected.items.filter((item) => [
          "volatility-index", "dollar-index", "us-ten-year-yield", "usd-krw-reference",
        ].includes(String((item.value as Record<string, JsonValue>).evidenceRole))).map((item) => item.id),
        newsEvidenceIds: newsItems.map((item) => item.id),
      },
      priceTable,
      holdingStrategies: [{ symbol: "AAPL", decision: "hold", rationale: "Pinned quote", evidenceIds: [aapl.id] }],
      attractivenessRanking: [{ rank: 1, symbol: "AAPL", decision: "hold", rationale: "Pinned quote", evidenceIds: [aapl.id] }],
      accountDiagnosis: {
        accountDataComplete: true,
        positionsValueUsd: positionValue,
        unrealizedPnlUsd: 1.5,
        cashUsd,
        cashKrw: 4_000_000,
        cashWeightPercent: (cashUsd / usdAccountValue) * 100,
        estimatedUsdFromKrw: 4_000_000 / 101.5,
        fxEvidenceId: usdKrw.id,
        krwExchangeDecision: "exchange_in_parts",
        concentration: ["single test holding"],
        caveats: ["test account"],
      },
      orderPlan: {
        decision: "buy",
        reserveMinimumUsd: 2000,
        orders: [{ symbol: "AAPL", limitPrice: 101.5, quantity: 1, estimatedUseUsd: 101.5, evidenceIds: [aapl.id] }],
        estimatedUseUsd: 101.5,
        estimatedCashAfterUsd: 2098.5,
        overbuyWarning: "Do not place multiple simultaneous orders.",
        brokerVerificationRequired: true,
      },
      finalConclusion: {
        oneLineStrategy: "One pinned limit order only.",
        firstChoice: "AAPL",
        waitPrice: null,
        nextChecks: ["Verify the TOSS order book"],
      },
      proposedActions: [{ side: "buy", symbol: "AAPL", quantity: 1, price: 101.5, evidenceIds: [aapl.id] }],
    },
    detail: "No broker order is sent.",
  };
  assert.deepEqual(validateJsonSchema(result.domainData, portfolioTrackerPackV27.reportSchema!), []);
  const evaluationInput: Parameters<typeof portfolioPublicationEvaluatorV27.evaluate>[0] = {
    result,
    evidenceItems: [...collected.items, ...newsItems],
    evidenceQualityDecision: {
      outcome: "pass",
      policyRef: {
        domainDefinitionVersionId: "domain-v27",
        domainDefinitionVersion: 1,
        contractVersion: "1.0",
        policyVersion: "portfolio-us-open-publication-v1",
        policyDigest: `sha256:${"a".repeat(64)}`,
        evaluatorVersion: "schedio-evidence-quality-evaluator-v1",
      },
      violations: [],
      requirementIds: ["portfolio-market-snapshot", ...newsItems.map((item) => item.requirementId!)],
      evidenceItemIds: [...collected.items, ...newsItems].map((item) => item.id),
    },
    genericSummary: {
      validatorVersion: "schedio-result-validator-v2",
      schemaValid: true,
      citationState: "measured",
      citationCoverage: 1,
      claimCount: 1,
      citedClaimCount: 1,
      missingEvidenceIds: [],
      staleEvidenceIds: [],
      warnings: [],
    },
    evidenceAdapterRefs: [...collected.adapterRefs, ...newsCollected.adapterRefs],
  };
  assert.deepEqual(portfolioPublicationEvaluatorV27.evaluate(evaluationInput), { outcome: "pass", violations: [] });
  assert.equal(evaluatePublication({
    pack,
    result,
    evidenceItems: [...collected.items, ...newsItems],
    schemaValid: true,
    evidenceQualityDecision: evaluationInput.evidenceQualityDecision,
    evidenceAdapterRefs: [...collected.adapterRefs, ...newsCollected.adapterRefs],
  }).publicationDecision?.outcome, "pass");

  const newsFailures: Array<[string, (candidate: typeof evaluationInput) => void]> = [
    ["zero", (candidate) => { candidate.evidenceItems = candidate.evidenceItems.filter((item) => !item.requirementId?.startsWith("portfolio-news-")); }],
    ["partial", (candidate) => { candidate.evidenceItems = candidate.evidenceItems.filter((item) => item.requirementId !== "portfolio-news-fed"); }],
  ];
  for (const newsItem of newsItems) {
    const requirementId = newsItem.requirementId!;
    newsFailures.push(
      [`malformed:${requirementId}`, (candidate) => {
        const item = candidate.evidenceItems.find((entry) => entry.requirementId === requirementId)!;
        item.value = "<rss><channel>";
      }],
      [`stale:${requirementId}`, (candidate) => {
        const item = candidate.evidenceItems.find((entry) => entry.requirementId === requirementId)!;
        item.value = rssFixture(new Date(Date.parse(capturedAt) - 11 * 24 * 60 * 60_000).toUTCString());
      }],
      [`future:${requirementId}`, (candidate) => {
        const item = candidate.evidenceItems.find((entry) => entry.requirementId === requirementId)!;
        item.value = rssFixture(new Date(Date.parse(capturedAt) + 60_000).toUTCString());
      }],
    );
  }
  for (const [label, mutate] of newsFailures) {
    const candidate = structuredClone(evaluationInput);
    mutate(candidate);
    assert.ok(portfolioPublicationEvaluatorV27.evaluate(candidate).violations.some((item) => (
      item.code === "PORTFOLIO_NEWS_EVIDENCE_INVALID"
    )), label);
  }

  const unsafeCash = structuredClone(evaluationInput);
  (unsafeCash.result.domainData as Record<string, JsonValue>).orderPlan = {
    ...(unsafeCash.result.domainData as Record<string, JsonValue>).orderPlan as Record<string, JsonValue>,
    estimatedCashAfterUsd: 1999,
  };
  assert.ok(portfolioPublicationEvaluatorV27.evaluate(unsafeCash).violations.some((item) => (
    item.code === "PORTFOLIO_CASH_RESERVE_INVALID"
  )));

  const forgedPrice = structuredClone(evaluationInput);
  const forgedRows = ((forgedPrice.result.domainData as Record<string, JsonValue>).priceTable as JsonValue[]);
  (forgedRows[0] as Record<string, JsonValue>).currentPrice = 999;
  assert.ok(portfolioPublicationEvaluatorV27.evaluate(forgedPrice).violations.some((item) => (
    item.code === "PORTFOLIO_PRICE_TABLE_EVIDENCE_MISMATCH"
  )));

  const incompletePrices = structuredClone(evaluationInput);
  ((incompletePrices.result.domainData as Record<string, JsonValue>).priceTable as JsonValue[]).pop();
  assert.ok(portfolioPublicationEvaluatorV27.evaluate(incompletePrices).violations.some((item) => (
    item.code === "PORTFOLIO_PRICE_TABLE_INCOMPLETE"
  )));

  const forgedAccount = structuredClone(evaluationInput);
  const forgedDiagnosis = (forgedAccount.result.domainData as Record<string, JsonValue>).accountDiagnosis as Record<string, JsonValue>;
  forgedDiagnosis.positionsValueUsd = 999;
  forgedDiagnosis.estimatedUsdFromKrw = 1;
  const forgedAccountDecision = portfolioPublicationEvaluatorV27.evaluate(forgedAccount);
  assert.ok(forgedAccountDecision.violations.some((item) => item.code === "PORTFOLIO_ACCOUNT_ARITHMETIC_INVALID"));
  assert.ok(forgedAccountDecision.violations.some((item) => item.code === "PORTFOLIO_FX_REFERENCE_INVALID"));

  const selfConsistentForgedCash = structuredClone(evaluationInput);
  const forgedCashData = selfConsistentForgedCash.result.domainData as Record<string, JsonValue>;
  const forgedCashAccount = forgedCashData.accountDiagnosis as Record<string, JsonValue>;
  const forgedCashPlan = forgedCashData.orderPlan as Record<string, JsonValue>;
  forgedCashAccount.cashUsd = 5_000;
  forgedCashAccount.cashWeightPercent = (5_000 / (5_000 + positionValue)) * 100;
  ((forgedCashData.priceTable as JsonValue[]).find((row) => (row as Record<string, JsonValue>).symbol === "AAPL") as Record<string, JsonValue>).portfolioWeightPercent = (positionValue / (5_000 + positionValue)) * 100;
  forgedCashPlan.reserveMinimumUsd = 0;
  forgedCashPlan.estimatedCashAfterUsd = 4_898.5;
  assert.ok(portfolioPublicationEvaluatorV27.evaluate(selfConsistentForgedCash).violations.some((item) => (
    item.code === "PORTFOLIO_ACCOUNT_AUTHORITY_INVALID"
  )));

  const forgedPosition = structuredClone(evaluationInput);
  const forgedPositionData = forgedPosition.result.domainData as Record<string, JsonValue>;
  const forgedPositionRow = ((forgedPositionData.priceTable as JsonValue[]).find((row) => (
    (row as Record<string, JsonValue>).symbol === "AAPL"
  )) as Record<string, JsonValue>);
  forgedPositionRow.quantity = 2;
  forgedPositionRow.positionValueUsd = 203;
  forgedPositionRow.unrealizedPnlUsd = 3;
  const forgedPositionAccount = forgedPositionData.accountDiagnosis as Record<string, JsonValue>;
  forgedPositionAccount.positionsValueUsd = 203;
  forgedPositionAccount.unrealizedPnlUsd = 3;
  forgedPositionAccount.cashWeightPercent = (cashUsd / (cashUsd + 203)) * 100;
  forgedPositionRow.portfolioWeightPercent = (203 / (cashUsd + 203)) * 100;
  assert.ok(portfolioPublicationEvaluatorV27.evaluate(forgedPosition).violations.some((item) => (
    item.code === "PORTFOLIO_POSITION_ARITHMETIC_INVALID"
  )));

  const forgedNestedEvidence = structuredClone(evaluationInput);
  const forgedNestedData = forgedNestedEvidence.result.domainData as Record<string, JsonValue>;
  ((forgedNestedData.attractivenessRanking as JsonValue[])[0] as Record<string, JsonValue>).symbol = "FAKE";
  const forgedOrder = ((forgedNestedData.orderPlan as Record<string, JsonValue>).orders as JsonValue[])[0] as Record<string, JsonValue>;
  forgedOrder.evidenceIds = [usdKrw.id];
  ((forgedNestedData.proposedActions as JsonValue[])[0] as Record<string, JsonValue>).evidenceIds = [usdKrw.id];
  const forgedNestedDecision = portfolioPublicationEvaluatorV27.evaluate(forgedNestedEvidence);
  assert.ok(forgedNestedDecision.violations.some((item) => item.code === "PORTFOLIO_RANKING_INVALID"));
  assert.ok(forgedNestedDecision.violations.some((item) => item.code === "PORTFOLIO_ORDER_EVIDENCE_INVALID"));

  const forgedStrategy = structuredClone(evaluationInput);
  (((forgedStrategy.result.domainData as Record<string, JsonValue>).holdingStrategies as JsonValue[])[0] as Record<string, JsonValue>).evidenceIds = [usdKrw.id];
  assert.ok(portfolioPublicationEvaluatorV27.evaluate(forgedStrategy).violations.some((item) => (
    item.code === "PORTFOLIO_STRATEGY_EVIDENCE_INVALID"
  )));

  const forgedState = structuredClone(evaluationInput);
  const forgedStateRow = (((forgedState.result.domainData as Record<string, JsonValue>).priceTable as JsonValue[]).find((row) => (
    (row as Record<string, JsonValue>).symbol === "AAPL"
  )) as Record<string, JsonValue>);
  forgedStateRow.averageCostState = "loss";
  assert.ok(portfolioPublicationEvaluatorV27.evaluate(forgedState).violations.some((item) => (
    item.code === "PORTFOLIO_POSITION_ARITHMETIC_INVALID"
  )));

  const forgedActionEvidence = structuredClone(evaluationInput);
  (((forgedActionEvidence.result.domainData as Record<string, JsonValue>).proposedActions as JsonValue[])[0] as Record<string, JsonValue>).evidenceIds = [usdKrw.id];
  assert.ok(portfolioPublicationEvaluatorV27.evaluate(forgedActionEvidence).violations.some((item) => (
    item.code === "PORTFOLIO_ORDER_ACTION_MISMATCH"
  )));

  const forgedToss = structuredClone(evaluationInput);
  ((forgedToss.result.domainData as Record<string, JsonValue>).executionBasis as Record<string, JsonValue>).tossPriceAvailable = true;
  assert.ok(validateJsonSchema(forgedToss.result.domainData, portfolioTrackerPackV27.reportSchema!).length > 0);
  assert.ok(portfolioPublicationEvaluatorV27.evaluate(forgedToss).violations.some((item) => (
    item.code === "PORTFOLIO_TOSS_AUTHORITY_INVALID"
  )));

  const incompleteAccount = structuredClone(evaluationInput);
  ((incompleteAccount.result.domainData as Record<string, JsonValue>).accountDiagnosis as Record<string, JsonValue>).accountDataComplete = false;
  const incompletePublication = evaluatePublication({
    pack,
    result: incompleteAccount.result,
    evidenceItems: collected.items,
    schemaValid: validateJsonSchema(incompleteAccount.result.domainData, portfolioTrackerPackV27.reportSchema!).length === 0,
    evidenceQualityDecision: incompleteAccount.evidenceQualityDecision,
    evidenceAdapterRefs: collected.adapterRefs,
  });
  assert.equal(incompletePublication.publicationDecision?.outcome, "blocked");
  assert.ok(incompletePublication.publicationDecision?.violations.some((item) => (
    item.code === "PORTFOLIO_ACCOUNT_AUTHORITY_INVALID" || item.code === "PORTFOLIO_CASH_RESERVE_INVALID"
  )));
});

test("Portfolio 2.7 fails the whole actionable quote snapshot closed when one context symbol is unavailable", async () => {
  const pack = resolveDomainPack(portfolioTrackerPackV27.manifest);
  const transport: TrustedProviderHttpTransport = async (request) => {
    const symbol = symbolFromRequest(request.url);
    return symbol === "^VIX" ? response(429, { chart: { result: null, error: { code: "Too Many Requests" } } }) : response(200, quote(symbol));
  };
  const serverInputs = await acquirePackProviderInputs({
    pack,
    expectedRefs: pack.evidenceProviderRefs!,
    memoryRecords: [position("AAPL"), ...accountRecords],
    capturedAt,
    credentialFor: () => "test-secret",
    transport,
  });
  const collected = await collectEvidence({
    requirements: pack.evidenceRequirements.filter((item) => item.id === "portfolio-market-snapshot"),
    variables: {},
    capturedAt,
    serverInputs,
    expectedAdapterRefs: [PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V27],
  });
  assert.ok(collected.items.some((item) => item.errorCode === "PROVIDER_RATE_LIMITED"));
  assert.ok(collected.items.every((item) => item.fetchStatus !== "succeeded"));
});

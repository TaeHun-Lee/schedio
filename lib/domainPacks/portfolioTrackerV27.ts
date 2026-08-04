import {
  PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26,
  PORTFOLIO_MARKET_PROVIDER_REF_V26,
  portfolioMarketEvidenceAdapterV26,
  portfolioPublicationEvaluatorV26,
  portfolioTrackerPackV26,
} from "./portfolioTrackerV26.ts";
import {
  XKRX_CALENDAR_PROVIDER_V26,
  XNYS_CALENDAR_PROVIDER_V26,
} from "./portfolioCalendarV26.ts";
import {
  PORTFOLIO_PROVIDER_INPUT_KEY,
  PORTFOLIO_PROVIDER_NAMESPACE,
  PORTFOLIO_PROVIDER_PUBLISHER,
} from "./portfolioMarketProviderV25.ts";
import {
  PORTFOLIO_MARKET_CONTEXT_V27,
  PORTFOLIO_PROVIDER_PUBLISHER_V27,
  portfolioMarketProviderV27,
} from "./portfolioMarketProviderV27.ts";
import {
  PORTFOLIO_V27_ADAPTER_IMPLEMENTATION_DIGEST,
  PORTFOLIO_V27_EVALUATOR_IMPLEMENTATION_DIGEST,
  PORTFOLIO_V27_PACK_IMPLEMENTATION_DIGEST,
  portfolioTrackerV27Authority,
} from "./portfolioTrackerV27Authority.ts";
import type { DomainPack } from "../domainRegistry.ts";
import type { EvidenceAdapterRegistration, TrustedServerEvidenceInput } from "../evidenceFabric.ts";
import type { PackPublicationEvaluationInput, TrustedPublicationEvaluatorRegistration } from "../publicationEvaluator.ts";
import { AppError } from "../server/errors.ts";
import type {
  EvidenceAdapterRef,
  EvidenceItem,
  EvidenceRequirement,
  JsonSchema,
  JsonValue,
  PublicationViolation,
  TrustedEvidenceProviderRef,
} from "@/types/domain";
import { defineImmutableBuiltIn } from "../immutableBuiltInDefinition.ts";
import { parseItTrendFeed } from "./itTrend.ts";

export { XKRX_CALENDAR_PROVIDER_V26, XNYS_CALENDAR_PROVIDER_V26 };

const PACK_REF = Object.freeze({
  id: "portfolio-tracker",
  version: "2.7.0",
  contractVersion: "1.0" as const,
  implementationDigest: PORTFOLIO_V27_PACK_IMPLEMENTATION_DIGEST,
});

const PORTFOLIO_NEWS_MAX_AGE_MINUTES_V27 = 10 * 24 * 60;
const PORTFOLIO_NEWS_FEEDS_V27 = defineImmutableBuiltIn([
  {
    id: "portfolio-news-fed",
    title: "Federal Reserve current press releases RSS",
    url: "https://www.federalreserve.gov/feeds/press_all.xml",
    publisher: "Federal Reserve Board",
    priority: 400,
  },
  {
    id: "portfolio-news-bls",
    title: "BLS latest economic releases RSS",
    url: "https://www.bls.gov/feed/bls_latest.rss",
    publisher: "U.S. Bureau of Labor Statistics",
    priority: 300,
  },
  {
    id: "portfolio-news-marketwatch",
    title: "MarketWatch current top stories RSS",
    url: "https://feeds.content.dowjones.io/public/rss/mw_topstories",
    publisher: "MarketWatch",
    priority: 200,
  },
  {
    id: "portfolio-news-markets",
    title: "CNBC current markets RSS",
    url: "https://www.cnbc.com/id/100003114/device/rss/rss.html",
    publisher: "CNBC",
    priority: 100,
  },
] as const, "portfolio-tracker@2.7.0 news feeds");

export const PORTFOLIO_MARKET_PROVIDER_REF_V27: TrustedEvidenceProviderRef = Object.freeze({
  providerId: portfolioMarketProviderV27.id,
  version: portfolioMarketProviderV27.version,
  implementationDigest: portfolioMarketProviderV27.implementationDigest,
  configDigest: portfolioMarketProviderV27.configDigest,
  packRef: PACK_REF,
});

function isObjectV27(value: unknown): value is Record<string, JsonValue> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasExactProviderRefV27(value: JsonValue | undefined) {
  if (!isObjectV27(value) || !isObjectV27(value.packRef)) return false;
  const packRef = value.packRef;
  return value.providerId === PORTFOLIO_MARKET_PROVIDER_REF_V27.providerId
    && value.version === PORTFOLIO_MARKET_PROVIDER_REF_V27.version
    && value.implementationDigest === PORTFOLIO_MARKET_PROVIDER_REF_V27.implementationDigest
    && value.configDigest === PORTFOLIO_MARKET_PROVIDER_REF_V27.configDigest
    && packRef.id === PORTFOLIO_MARKET_PROVIDER_REF_V27.packRef.id
    && packRef.version === PORTFOLIO_MARKET_PROVIDER_REF_V27.packRef.version
    && packRef.contractVersion === PORTFOLIO_MARKET_PROVIDER_REF_V27.packRef.contractVersion
    && packRef.implementationDigest === PORTFOLIO_MARKET_PROVIDER_REF_V27.packRef.implementationDigest;
}

function hasExactAdapterRefV27(value: EvidenceAdapterRef | undefined) {
  return Boolean(value)
    && value?.adapterId === PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V27.adapterId
    && value?.version === PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V27.version
    && value?.implementationDigest === PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V27.implementationDigest;
}

function translateServerInputForV26(input: TrustedServerEvidenceInput | undefined) {
  if (!input) return undefined;
  const quotes = Array.isArray(input.values[PORTFOLIO_PROVIDER_INPUT_KEY])
    ? input.values[PORTFOLIO_PROVIDER_INPUT_KEY].map((entry) => {
        if (!isObjectV27(entry) || !hasExactProviderRefV27(entry.providerRef)) {
          throw new AppError(
            "TRUSTED_EVIDENCE_PROVIDER_REF_MISMATCH",
            "Trusted Portfolio context quote does not match the exact Pack-bound provider identity.",
            400,
          );
        }
        return { ...entry, providerRef: PORTFOLIO_MARKET_PROVIDER_REF_V26 as unknown as JsonValue };
      })
    : input.values[PORTFOLIO_PROVIDER_INPUT_KEY];
  return {
    namespace: input.namespace,
    publisher: PORTFOLIO_PROVIDER_PUBLISHER,
    values: { ...input.values, [PORTFOLIO_PROVIDER_INPUT_KEY]: quotes },
  } as TrustedServerEvidenceInput;
}

function enrichMarketValueV27(value: JsonValue) {
  if (!isObjectV27(value)) return value;
  const price = typeof value.price === "number" && Number.isFinite(value.price) ? value.price : undefined;
  const change = typeof value.change === "number" && Number.isFinite(value.change) ? value.change : undefined;
  const previousClose = price !== undefined && change !== undefined ? price - change : undefined;
  const dayChangePercent = previousClose !== undefined && previousClose > 0
    ? (change! / previousClose) * 100
    : undefined;
  return {
    ...value,
    ...(previousClose === undefined ? {} : { previousClose }),
    ...(dayChangePercent === undefined ? {} : { dayChangePercent }),
  };
}

function marketIdentityV27(
  item: EvidenceItem,
  quote: Record<string, JsonValue> | undefined,
  requested: Record<string, JsonValue> | undefined,
) {
  const quotedSymbol = typeof quote?.symbol === "string" ? quote.symbol : undefined;
  const quotedProviderSymbol = typeof quote?.providerSymbol === "string" ? quote.providerSymbol : undefined;
  const requestedSymbol = typeof requested?.symbol === "string" ? requested.symbol : undefined;
  const requestedProviderSymbol = typeof requested?.providerSymbol === "string" ? requested.providerSymbol : undefined;
  const legacyPrefix = "provider:twelve-data:";
  const legacyProviderSymbol = typeof item.sourceRef === "string" && item.sourceRef.startsWith(legacyPrefix)
    ? item.sourceRef.slice(legacyPrefix.length)
    : undefined;
  const providerSymbol = quotedProviderSymbol
    ?? requestedProviderSymbol
    ?? (legacyProviderSymbol && legacyProviderSymbol !== "unavailable" ? legacyProviderSymbol : undefined);
  const context = PORTFOLIO_MARKET_CONTEXT_V27.find((entry) => entry.providerSymbol === providerSymbol);
  const symbol = quotedSymbol ?? requestedSymbol ?? context?.symbol ?? providerSymbol ?? "Market";
  return { symbol, providerSymbol: providerSymbol ?? symbol };
}

function translateEvidenceItemForV27(item: EvidenceItem, requested: JsonValue | undefined): EvidenceItem {
  const value = enrichMarketValueV27(item.value);
  const quote: Record<string, JsonValue> | undefined = isObjectV27(value)
    ? value as Record<string, JsonValue>
    : undefined;
  const requestedRecord = isObjectV27(requested) ? requested as Record<string, JsonValue> : undefined;
  const { symbol, providerSymbol } = marketIdentityV27(item, quote, requestedRecord);
  return {
    ...item,
    title: `${symbol} Yahoo Finance chart quote`,
    value,
    sourceRef: `provider:yahoo-finance:${providerSymbol}`,
    sourceUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(providerSymbol)}`,
    publisher: PORTFOLIO_PROVIDER_PUBLISHER_V27,
    ...(item.providerRef ? { providerRef: PORTFOLIO_MARKET_PROVIDER_REF_V27 } : {}),
  };
}

async function collectPortfolioMarketEvidenceV27(
  ...args: Parameters<NonNullable<typeof portfolioMarketEvidenceAdapterV26.handler>>
) {
  const [requirement, variables, capturedAt, serverInput] = args;
  const items = await portfolioMarketEvidenceAdapterV26.handler(
    requirement,
    variables,
    capturedAt,
    translateServerInputForV26(serverInput),
  );
  const rawQuotes = Array.isArray(serverInput?.values[PORTFOLIO_PROVIDER_INPUT_KEY])
    ? serverInput.values[PORTFOLIO_PROVIDER_INPUT_KEY]
    : [];
  return items.map((item, index) => {
    const raw = rawQuotes[index];
    return translateEvidenceItemForV27(item, isObjectV27(raw) ? raw.requested : undefined);
  });
}

const marketConfigSchemaV27: JsonSchema = {
  type: "object",
  required: ["inputKey", "provider"],
  properties: {
    inputKey: { type: "string", const: PORTFOLIO_PROVIDER_INPUT_KEY },
    provider: { type: "string", const: "yahoo-finance-chart-context" },
  },
  additionalProperties: false,
};

const marketOutputSchemaV27: JsonSchema = {
  type: "array",
  minItems: 1,
  maxItems: 24,
  items: { type: "object" },
};

export const portfolioMarketEvidenceAdapterV27: EvidenceAdapterRegistration = defineImmutableBuiltIn({
  ...portfolioMarketEvidenceAdapterV26,
  version: "portfolio-market-adapter-v5",
  configSchema: marketConfigSchemaV27,
  outputSchema: marketOutputSchemaV27,
  inputAuthority: {
    kind: "server_owned",
    namespace: PORTFOLIO_PROVIDER_NAMESPACE,
    publisher: PORTFOLIO_PROVIDER_PUBLISHER_V27,
  },
  policy: {
    inputKey: PORTFOLIO_PROVIDER_INPUT_KEY,
    endpoint: "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}",
    sourceType: "portfolio_market_snapshot",
    coverage: "positions-plus-versioned-us-market-context",
    delayedPossible: true,
    unavailable: "explicit-missing-or-failed-item",
  },
  handler: collectPortfolioMarketEvidenceV27,
  dependencySources: {
    isObjectV27,
    hasExactProviderRefV27,
    translateServerInputForV26,
    enrichMarketValueV27,
    marketIdentityV27,
    translateEvidenceItemForV27,
    portfolioMarketEvidenceV26: portfolioMarketEvidenceAdapterV26.handler,
  },
}, "portfolio-tracker@2.7.0 adapter");

export const PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V27: EvidenceAdapterRef = Object.freeze({
  adapterId: portfolioMarketEvidenceAdapterV27.id,
  version: portfolioMarketEvidenceAdapterV27.version,
  implementationDigest: PORTFOLIO_V27_ADAPTER_IMPLEMENTATION_DIGEST,
});

function portfolioPublicationProvenanceViolationV27(
  input: PackPublicationEvaluationInput,
): PublicationViolation | undefined {
  const marketItems = input.evidenceItems.filter((item) => item.requirementId === "portfolio-market-snapshot");
  const declaredMarketRefs = (input.evidenceAdapterRefs ?? []).filter((ref) => (
    ref.adapterId === PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V27.adapterId
  ));
  if (!marketItems.length && !declaredMarketRefs.length) return undefined;
  const invalidItemIds = marketItems.filter((item) => (
    !hasExactAdapterRefV27(item.adapterRef)
    || !hasExactProviderRefV27(item.providerRef as unknown as JsonValue | undefined)
  )).map((item) => item.id).sort();
  if (declaredMarketRefs.length === 1
    && hasExactAdapterRefV27(declaredMarketRefs[0])
    && invalidItemIds.length === 0) return undefined;
  return {
    code: "PORTFOLIO_EVIDENCE_PROVENANCE_INVALID",
    message: "Portfolio evidence must retain the exact 2.7 provider and adapter identities.",
    resultPaths: ["/domainData/orderPlan", "/domainData/proposedActions"],
    requirementIds: ["portfolio-market-snapshot"],
    evidenceItemIds: invalidItemIds,
    details: {
      exactAdapterRef: PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V27 as unknown as JsonValue,
      exactProviderRef: PORTFOLIO_MARKET_PROVIDER_REF_V27 as unknown as JsonValue,
    },
  };
}

function translateForV26(input: PackPublicationEvaluationInput): PackPublicationEvaluationInput {
  return {
    ...input,
    evidenceAdapterRefs: input.evidenceAdapterRefs?.map((ref) => (
      hasExactAdapterRefV27(ref) ? PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26 : ref
    )),
    evidenceItems: input.evidenceItems.map((item) => ({
      ...item,
      ...(hasExactAdapterRefV27(item.adapterRef)
        ? { adapterRef: PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26 }
        : {}),
      ...(hasExactProviderRefV27(item.providerRef as unknown as JsonValue | undefined)
        ? { providerRef: PORTFOLIO_MARKET_PROVIDER_REF_V26 }
        : {}),
    })),
  };
}

function translateViolationForV27(violation: PublicationViolation): PublicationViolation {
  return {
    ...violation,
    ...(isObjectV27(violation.details) ? {
      details: {
        ...violation.details,
        exactAdapterRef: PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V27 as unknown as JsonValue,
        exactProviderRef: PORTFOLIO_MARKET_PROVIDER_REF_V27 as unknown as JsonValue,
      },
    } : {}),
  };
}

function finiteNumberV27(value: JsonValue | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function nearNumberV27(left: number, right: number, tolerance = 0.011) {
  return Math.abs(left - right) <= tolerance;
}

function portfolioNewsEvidenceViolationV27(
  input: PackPublicationEvaluationInput,
): PublicationViolation | undefined {
  const invalidRequirementIds: string[] = [];
  const invalidEvidenceIds: string[] = [];
  for (const feed of PORTFOLIO_NEWS_FEEDS_V27) {
    const items = input.evidenceItems.filter((item) => item.requirementId === feed.id);
    let valid = items.length === 1;
    const item = items[0];
    if (valid) {
      valid = item.fetchStatus === "succeeded"
        && item.freshness === "fresh"
        && item.sourceUrl === feed.url
        && item.publisher === feed.publisher
        && typeof item.value === "string";
    }
    if (valid && item) {
      try {
        const capturedAt = Date.parse(item.capturedAt);
        const entries = parseItTrendFeed(item.value as string, feed);
        valid = Number.isFinite(capturedAt)
          && entries.length > 0
          && entries.some((entry) => {
            const publishedAt = Date.parse(entry.publishedAt);
            const ageMs = capturedAt - publishedAt;
            return Number.isFinite(publishedAt)
              && ageMs >= 0
              && ageMs <= PORTFOLIO_NEWS_MAX_AGE_MINUTES_V27 * 60_000;
          });
      } catch {
        valid = false;
      }
    }
    if (!valid) {
      invalidRequirementIds.push(feed.id);
      invalidEvidenceIds.push(...items.map((item) => item.id));
    }
  }
  if (!invalidRequirementIds.length) return undefined;
  return {
    code: "PORTFOLIO_NEWS_EVIDENCE_INVALID",
    message: "Every pinned Portfolio news feed must contain at least one well-formed, current RSS item.",
    resultPaths: ["/domainData/marketSummary/newsEvidenceIds"],
    requirementIds: invalidRequirementIds,
    evidenceItemIds: invalidEvidenceIds,
    details: {
      maxAgeMinutes: PORTFOLIO_NEWS_MAX_AGE_MINUTES_V27,
    },
  };
}

function portfolioReportSafetyViolationsV27(
  input: PackPublicationEvaluationInput,
): PublicationViolation[] {
  const domainData = isObjectV27(input.result.domainData) ? input.result.domainData : undefined;
  if (!domainData) return [];
  const violations: PublicationViolation[] = [];
  const marketItems = input.evidenceItems.filter((item) => (
    item.requirementId === "portfolio-market-snapshot"
    && item.fetchStatus === "succeeded"
    && item.freshness === "fresh"
    && hasExactAdapterRefV27(item.adapterRef)
    && hasExactProviderRefV27(item.providerRef as unknown as JsonValue | undefined)
  ));
  const marketById = new Map(marketItems.map((item) => [item.id, item]));
  const marketBySymbol = new Map(marketItems.flatMap((item) => {
    const value = isObjectV27(item.value) ? item.value : undefined;
    return typeof value?.symbol === "string" ? [[value.symbol.trim().toUpperCase(), item] as const] : [];
  }));
  const allEvidenceIds = new Set(input.evidenceItems.map((item) => item.id));
  const validNestedEvidenceIds = (value: JsonValue | undefined, requiredId?: string) => (
    Array.isArray(value)
    && value.length > 0
    && value.every((item) => typeof item === "string" && allEvidenceIds.has(item))
    && (requiredId === undefined || value.includes(requiredId))
  );

  const priceRows = Array.isArray(domainData.priceTable) ? domainData.priceTable : [];
  const seenPriceEvidenceIds = new Set<string>();
  const holdingRows: Array<{ row: Record<string, JsonValue>; evidenceId: string; positionValue: number; pnl: number }> = [];
  for (let index = 0; index < priceRows.length; index += 1) {
    const candidate = priceRows[index];
    const row = isObjectV27(candidate) ? candidate : undefined;
    const evidenceId = typeof row?.evidenceId === "string" ? row.evidenceId : "";
    const evidence = marketById.get(evidenceId);
    if (evidenceId) seenPriceEvidenceIds.add(evidenceId);
    const value = evidence && isObjectV27(evidence.value) ? evidence.value : undefined;
    const symbol = typeof row?.symbol === "string" ? row.symbol.trim().toUpperCase() : "";
    const evidenceSymbol = typeof value?.symbol === "string" ? value.symbol.trim().toUpperCase() : "";
    const comparisons: Array<[JsonValue | undefined, JsonValue | undefined]> = [
      [row?.currentPrice, value?.price],
      [row?.dayChangePercent, value?.dayChangePercent],
      [row?.intradayHigh, value?.high],
      [row?.intradayLow, value?.low],
    ];
    const exactValues = comparisons.every(([reported, pinned]) => {
      const reportedNumber = finiteNumberV27(reported);
      const pinnedNumber = finiteNumberV27(pinned);
      return pinnedNumber === undefined ? reported === null : reportedNumber !== undefined && nearNumberV27(reportedNumber, pinnedNumber, 0.000_001);
    });
    if (!evidence || !symbol || symbol !== evidenceSymbol || !exactValues) {
      violations.push({
        code: "PORTFOLIO_PRICE_TABLE_EVIDENCE_MISMATCH",
        message: "Every reported market price must exactly match its fresh pinned Portfolio quote.",
        resultPaths: [`/domainData/priceTable/${index}`],
        requirementIds: ["portfolio-market-snapshot"],
        evidenceItemIds: evidenceId ? [evidenceId] : [],
      });
    }
    const role = typeof value?.evidenceRole === "string" ? value.evidenceRole : "";
    if (role === "holding") {
      const currentPrice = finiteNumberV27(row?.currentPrice);
      const quantity = finiteNumberV27(row?.quantity);
      const averageCost = finiteNumberV27(row?.averageCost);
      const pinnedQuantity = finiteNumberV27(value?.positionQuantity);
      const pinnedAverageCost = finiteNumberV27(value?.positionAverageCost);
      const positionValue = finiteNumberV27(row?.positionValueUsd);
      const pnl = finiteNumberV27(row?.unrealizedPnlUsd);
      const pnlPercent = finiteNumberV27(row?.unrealizedPnlPercent);
      const expectedPosition = currentPrice !== undefined && quantity !== undefined ? currentPrice * quantity : undefined;
      const expectedPnl = currentPrice !== undefined && averageCost !== undefined && quantity !== undefined
        ? (currentPrice - averageCost) * quantity
        : undefined;
      const expectedPnlPercent = currentPrice !== undefined && averageCost !== undefined && averageCost > 0
        ? ((currentPrice - averageCost) / averageCost) * 100
        : undefined;
      const expectedAverageCostState = currentPrice !== undefined && averageCost !== undefined
        ? nearNumberV27(currentPrice, averageCost, 0.000_001)
          ? "flat"
          : currentPrice > averageCost ? "gain" : "loss"
        : "data_insufficient";
      if (currentPrice === undefined || quantity === undefined || quantity <= 0 || averageCost === undefined || averageCost < 0
        || pinnedQuantity === undefined || pinnedAverageCost === undefined
        || !nearNumberV27(quantity, pinnedQuantity, 0.000_001)
        || !nearNumberV27(averageCost, pinnedAverageCost, 0.000_001)
        || row?.averageCostState !== expectedAverageCostState
        || positionValue === undefined || pnl === undefined || pnlPercent === undefined
        || expectedPosition === undefined || expectedPnl === undefined || expectedPnlPercent === undefined
        || !nearNumberV27(positionValue, expectedPosition)
        || !nearNumberV27(pnl, expectedPnl)
        || !nearNumberV27(pnlPercent, expectedPnlPercent, 0.000_1)
        || finiteNumberV27(row?.portfolioWeightPercent) === undefined) {
        violations.push({
          code: "PORTFOLIO_POSITION_ARITHMETIC_INVALID",
          message: "Each holding row must contain internally consistent quantity, value, return, and weight fields.",
          resultPaths: [`/domainData/priceTable/${index}`],
          requirementIds: ["portfolio-market-snapshot"],
          evidenceItemIds: evidenceId ? [evidenceId] : [],
        });
      } else {
        holdingRows.push({ row: row!, evidenceId, positionValue, pnl });
      }
    } else if ([
      row?.quantity,
      row?.averageCost,
      row?.positionValueUsd,
      row?.unrealizedPnlUsd,
      row?.unrealizedPnlPercent,
      row?.portfolioWeightPercent,
    ].some((item) => item !== null) || row?.averageCostState !== "not_applicable") {
      violations.push({
        code: "PORTFOLIO_CONTEXT_POSITION_FIELDS_INVALID",
        message: "Non-holding market context rows cannot claim portfolio position values.",
        resultPaths: [`/domainData/priceTable/${index}`],
        requirementIds: ["portfolio-market-snapshot"],
        evidenceItemIds: evidenceId ? [evidenceId] : [],
      });
    }
  }
  const missingPriceEvidenceIds = marketItems.map((item) => item.id).filter((id) => !seenPriceEvidenceIds.has(id));
  if (missingPriceEvidenceIds.length || seenPriceEvidenceIds.size !== priceRows.length) {
    violations.push({
      code: "PORTFOLIO_PRICE_TABLE_INCOMPLETE",
      message: "The price table must contain every fresh pinned Portfolio market item exactly once.",
      resultPaths: ["/domainData/priceTable"],
      requirementIds: ["portfolio-market-snapshot"],
      evidenceItemIds: missingPriceEvidenceIds,
    });
  }

  const holdingSymbols = marketItems.flatMap((item) => {
    const value = isObjectV27(item.value) ? item.value : undefined;
    return value?.evidenceRole === "holding" && typeof value.symbol === "string"
      ? [value.symbol.trim().toUpperCase()]
      : [];
  }).sort();
  const strategies = Array.isArray(domainData.holdingStrategies)
    ? domainData.holdingStrategies.filter(isObjectV27)
    : [];
  const strategySymbols = strategies.flatMap((strategy) => (
    typeof strategy.symbol === "string" ? [strategy.symbol.trim().toUpperCase()] : []
  )).sort();
  if (JSON.stringify(strategySymbols) !== JSON.stringify(holdingSymbols)) {
    violations.push({
      code: "PORTFOLIO_HOLDING_STRATEGIES_INCOMPLETE",
      message: "Holding strategies must cover every pinned holding exactly once and no non-holding symbol.",
      resultPaths: ["/domainData/holdingStrategies"],
      requirementIds: ["portfolio-market-snapshot"],
      evidenceItemIds: marketItems.filter((item) => {
        const value = isObjectV27(item.value) ? item.value : undefined;
        return value?.evidenceRole === "holding";
      }).map((item) => item.id),
    });
  }
  for (let index = 0; index < strategies.length; index += 1) {
    const strategy = strategies[index];
    const symbol = typeof strategy.symbol === "string" ? strategy.symbol.trim().toUpperCase() : "";
    const evidence = marketBySymbol.get(symbol);
    if (!evidence || !validNestedEvidenceIds(strategy.evidenceIds, evidence.id)) {
      violations.push({
        code: "PORTFOLIO_STRATEGY_EVIDENCE_INVALID",
        message: "Each holding strategy must cite its exact pinned holding quote and only pinned evidence IDs.",
        resultPaths: [`/domainData/holdingStrategies/${index}/evidenceIds`],
        requirementIds: ["portfolio-market-snapshot"],
        evidenceItemIds: evidence ? [evidence.id] : [],
      });
    }
  }

  const rankings = Array.isArray(domainData.attractivenessRanking)
    ? domainData.attractivenessRanking.filter(isObjectV27)
    : [];
  const rankedSymbols = new Set<string>();
  for (let index = 0; index < rankings.length; index += 1) {
    const ranking = rankings[index];
    const symbol = typeof ranking.symbol === "string" ? ranking.symbol.trim().toUpperCase() : "";
    const evidence = marketBySymbol.get(symbol);
    if (ranking.rank !== index + 1
      || !symbol
      || rankedSymbols.has(symbol)
      || !evidence
      || !validNestedEvidenceIds(ranking.evidenceIds, evidence.id)) {
      violations.push({
        code: "PORTFOLIO_RANKING_INVALID",
        message: "Attractiveness ranks must be sequential, unique, and cite the ranked symbol's exact pinned quote.",
        resultPaths: [`/domainData/attractivenessRanking/${index}`],
        requirementIds: ["portfolio-market-snapshot"],
        evidenceItemIds: evidence ? [evidence.id] : [],
      });
    }
    if (symbol) rankedSymbols.add(symbol);
  }

  const marketSummary = isObjectV27(domainData.marketSummary) ? domainData.marketSummary : undefined;
  const benchmarkIds = marketItems.flatMap((item) => {
    const value = isObjectV27(item.value) ? item.value : undefined;
    const roles = [String(value?.evidenceRole), String(value?.marketContextRole)];
    return roles.some((role) => ["sp-500-proxy", "nasdaq-100-proxy", "dow-jones-proxy", "russell-2000-proxy", "semiconductor-primary", "semiconductor-comparison"].includes(role))
      ? [item.id]
      : [];
  });
  const macroIds = marketItems.flatMap((item) => {
    const value = isObjectV27(item.value) ? item.value : undefined;
    const roles = [String(value?.evidenceRole), String(value?.marketContextRole)];
    return roles.some((role) => ["volatility-index", "dollar-index", "us-ten-year-yield", "usd-krw-reference"].includes(role))
      ? [item.id]
      : [];
  });
  const newsIds = input.evidenceItems.filter((item) => item.requirementId?.startsWith("portfolio-news-")).map((item) => item.id);
  const summaryEvidenceValid = marketSummary
    && validNestedEvidenceIds(marketSummary.benchmarkEvidenceIds)
    && validNestedEvidenceIds(marketSummary.macroEvidenceIds)
    && (newsIds.length === 0 || validNestedEvidenceIds(marketSummary.newsEvidenceIds))
    && benchmarkIds.every((id) => (marketSummary.benchmarkEvidenceIds as JsonValue[]).includes(id))
    && macroIds.every((id) => (marketSummary.macroEvidenceIds as JsonValue[]).includes(id))
    && newsIds.every((id) => (marketSummary.newsEvidenceIds as JsonValue[]).includes(id));
  if (!summaryEvidenceValid) {
    violations.push({
      code: "PORTFOLIO_MARKET_SUMMARY_EVIDENCE_INVALID",
      message: "The market summary must cite every pinned benchmark, macro, and current news evidence item.",
      resultPaths: ["/domainData/marketSummary"],
      requirementIds: ["portfolio-market-snapshot", ...input.evidenceItems.flatMap((item) => item.requirementId?.startsWith("portfolio-news-") ? [item.requirementId] : [])],
      evidenceItemIds: [...benchmarkIds, ...macroIds, ...newsIds],
    });
  }

  const orderPlan = isObjectV27(domainData.orderPlan) ? domainData.orderPlan : undefined;
  const account = isObjectV27(domainData.accountDiagnosis) ? domainData.accountDiagnosis : undefined;
  const actions = Array.isArray(domainData.proposedActions)
    ? domainData.proposedActions.filter(isObjectV27)
    : [];
  if (!orderPlan) return violations;
  const decision = typeof orderPlan.decision === "string" ? orderPlan.decision : "";
  const orders = Array.isArray(orderPlan.orders) ? orderPlan.orders.filter(isObjectV27) : [];
  const reportedUse = finiteNumberV27(orderPlan.estimatedUseUsd);
  const reserve = finiteNumberV27(orderPlan.reserveMinimumUsd);
  const cash = finiteNumberV27(account?.cashUsd);
  const cashAfter = finiteNumberV27(orderPlan.estimatedCashAfterUsd);
  const fxEvidence = marketBySymbol.get("USD/KRW");
  const fxValue = fxEvidence && isObjectV27(fxEvidence.value) ? fxEvidence.value : undefined;
  const pinnedCashUsd = finiteNumberV27(fxValue?.accountCashUsd);
  const pinnedCashKrw = finiteNumberV27(fxValue?.accountCashKrw);
  const pinnedReserve = finiteNumberV27(fxValue?.accountReserveMinimumUsd);
  const pinnedAccountComplete = fxValue?.accountDataComplete === true;
  let computedUse = 0;
  let orderArithmeticValid = orders.length <= 3;
  let orderEvidenceValid = true;
  const orderSymbols = new Set<string>();
  for (const order of orders) {
    const price = finiteNumberV27(order.limitPrice);
    const quantity = finiteNumberV27(order.quantity);
    const use = finiteNumberV27(order.estimatedUseUsd);
    const symbol = typeof order.symbol === "string" ? order.symbol.trim().toUpperCase() : "";
    const evidence = marketBySymbol.get(symbol);
    const evidenceValue = evidence && isObjectV27(evidence.value) ? evidence.value : undefined;
    const currentPrice = finiteNumberV27(evidenceValue?.price);
    if (price === undefined || price <= 0 || quantity === undefined || quantity <= 0 || use === undefined
      || !nearNumberV27(price * quantity, use)) {
      orderArithmeticValid = false;
    } else {
      computedUse += use;
    }
    if (!symbol || orderSymbols.has(symbol) || !evidence || currentPrice === undefined
      || price === undefined || price > currentPrice + 0.000_001
      || !validNestedEvidenceIds(order.evidenceIds, evidence.id)) {
      orderEvidenceValid = false;
    }
    if (symbol) orderSymbols.add(symbol);
  }
  if (!orderArithmeticValid || reportedUse === undefined || !nearNumberV27(computedUse, reportedUse)) {
    violations.push({
      code: "PORTFOLIO_ORDER_ARITHMETIC_INVALID",
      message: "Order line amounts and total estimated use must equal limit price multiplied by quantity.",
      resultPaths: ["/domainData/orderPlan"],
      requirementIds: [],
      evidenceItemIds: [],
    });
  }
  if (!orderEvidenceValid) {
    violations.push({
      code: "PORTFOLIO_ORDER_EVIDENCE_INVALID",
      message: "Each order must target a unique pinned quote, cite it, and use a buy limit no higher than that quote.",
      resultPaths: ["/domainData/orderPlan/orders"],
      requirementIds: ["portfolio-market-snapshot"],
      evidenceItemIds: orders.flatMap((order) => Array.isArray(order.evidenceIds) ? order.evidenceIds.filter((item): item is string => typeof item === "string") : []),
    });
  }

  const reportedPositionsValue = finiteNumberV27(account?.positionsValueUsd);
  const reportedPnl = finiteNumberV27(account?.unrealizedPnlUsd);
  const reportedCashWeight = finiteNumberV27(account?.cashWeightPercent);
  const computedPositionsValue = holdingRows.reduce((sum, item) => sum + item.positionValue, 0);
  const computedPnl = holdingRows.reduce((sum, item) => sum + item.pnl, 0);
  const usdAccountValue = computedPositionsValue + (cash ?? 0);
  const accountArithmeticValid = cash !== undefined
    && reportedPositionsValue !== undefined
    && reportedPnl !== undefined
    && reportedCashWeight !== undefined
    && nearNumberV27(reportedPositionsValue, computedPositionsValue)
    && nearNumberV27(reportedPnl, computedPnl)
    && usdAccountValue > 0
    && nearNumberV27(reportedCashWeight, (cash / usdAccountValue) * 100, 0.000_1)
    && holdingRows.every(({ row, positionValue }) => {
      const weight = finiteNumberV27(row.portfolioWeightPercent);
      return weight !== undefined && nearNumberV27(weight, (positionValue / usdAccountValue) * 100, 0.000_1);
    });
  if (!accountArithmeticValid) {
    violations.push({
      code: "PORTFOLIO_ACCOUNT_ARITHMETIC_INVALID",
      message: "Account totals, P/L, cash weight, and holding weights must reconcile with the price table.",
      resultPaths: ["/domainData/priceTable", "/domainData/accountDiagnosis"],
      requirementIds: ["portfolio-market-snapshot"],
      evidenceItemIds: holdingRows.map((item) => item.evidenceId),
    });
  }

  if (!fxEvidence
    || account?.accountDataComplete !== pinnedAccountComplete
    || pinnedCashUsd === undefined
    || cash === undefined
    || !nearNumberV27(cash, pinnedCashUsd, 0.000_001)
    || pinnedCashKrw === undefined
    || finiteNumberV27(account?.cashKrw) === undefined
    || !nearNumberV27(finiteNumberV27(account?.cashKrw)!, pinnedCashKrw, 0.000_001)
    || pinnedReserve === undefined
    || reserve === undefined
    || !nearNumberV27(reserve, pinnedReserve, 0.000_001)) {
    violations.push({
      code: "PORTFOLIO_ACCOUNT_AUTHORITY_INVALID",
      message: "Account completeness, cash balances, and reserve must match trusted facts derived from pinned memory.",
      resultPaths: ["/domainData/accountDiagnosis", "/domainData/orderPlan/reserveMinimumUsd"],
      requirementIds: ["portfolio-market-snapshot"],
      evidenceItemIds: fxEvidence ? [fxEvidence.id] : [],
    });
  }

  const cashKrw = finiteNumberV27(account?.cashKrw);
  const estimatedUsdFromKrw = finiteNumberV27(account?.estimatedUsdFromKrw);
  const fxEvidenceId = typeof account?.fxEvidenceId === "string" ? account.fxEvidenceId : "";
  const citedFxEvidence = marketById.get(fxEvidenceId);
  const citedFxValue = citedFxEvidence && isObjectV27(citedFxEvidence.value) ? citedFxEvidence.value : undefined;
  const fxRate = finiteNumberV27(citedFxValue?.price);
  if (cashKrw !== undefined && cashKrw > 0 && (
    estimatedUsdFromKrw === undefined
    || !citedFxEvidence
    || citedFxValue?.symbol !== "USD/KRW"
    || fxRate === undefined
    || fxRate <= 0
    || !nearNumberV27(estimatedUsdFromKrw, cashKrw / fxRate, 0.011)
  )) {
    violations.push({
      code: "PORTFOLIO_FX_REFERENCE_INVALID",
      message: "KRW conversion guidance must use the exact pinned USD/KRW reference quote.",
      resultPaths: ["/domainData/accountDiagnosis"],
      requirementIds: ["portfolio-market-snapshot"],
      evidenceItemIds: fxEvidenceId ? [fxEvidenceId] : [],
    });
  }

  if (decision === "buy") {
    const cashArithmeticValid = orders.length > 0
      && pinnedAccountComplete
      && cash !== undefined
      && cashAfter !== undefined
      && reserve !== undefined
      && reportedUse !== undefined
      && nearNumberV27(cash - reportedUse, cashAfter)
      && cashAfter + 0.011 >= reserve;
    if (!cashArithmeticValid) {
      violations.push({
        code: "PORTFOLIO_CASH_RESERVE_INVALID",
        message: "A buy plan requires known USD cash, exact post-trade arithmetic, and cash at or above the stated reserve.",
        resultPaths: ["/domainData/accountDiagnosis/cashUsd", "/domainData/orderPlan"],
        requirementIds: [],
        evidenceItemIds: [],
      });
    }
    const unmatchedActions = [...actions];
    const mirrored = orders.every((order) => {
      const symbol = typeof order.symbol === "string" ? order.symbol.trim().toUpperCase() : "";
      const quantity = finiteNumberV27(order.quantity);
      const price = finiteNumberV27(order.limitPrice);
      const actionIndex = unmatchedActions.findIndex((action) => (
        action.side === "buy"
        && typeof action.symbol === "string"
        && action.symbol.trim().toUpperCase() === symbol
        && finiteNumberV27(action.quantity) === quantity
        && finiteNumberV27(action.price) === price
        && JSON.stringify(Array.isArray(action.evidenceIds) ? [...action.evidenceIds].sort() : [])
          === JSON.stringify(Array.isArray(order.evidenceIds) ? [...order.evidenceIds].sort() : [])
      ));
      if (actionIndex < 0) return false;
      unmatchedActions.splice(actionIndex, 1);
      return true;
    }) && unmatchedActions.every((action) => action.side !== "buy" && action.side !== "sell");
    if (!mirrored) {
      violations.push({
        code: "PORTFOLIO_ORDER_ACTION_MISMATCH",
        message: "Every concrete order must be mirrored exactly once in proposedActions.",
        resultPaths: ["/domainData/orderPlan/orders", "/domainData/proposedActions"],
        requirementIds: [],
        evidenceItemIds: [],
      });
    }
  } else if (orders.length > 0 || reportedUse !== 0 || actions.some((action) => action.side === "buy" || action.side === "sell")) {
    violations.push({
      code: "PORTFOLIO_NONBUY_ORDER_PRESENT",
      message: "A wait or data-insufficient decision cannot contain a concrete buy or sell order.",
      resultPaths: ["/domainData/orderPlan", "/domainData/proposedActions"],
      requirementIds: [],
      evidenceItemIds: [],
    });
  }
  const executionBasis = isObjectV27(domainData.executionBasis) ? domainData.executionBasis : undefined;
  if (executionBasis?.tossPriceAvailable !== false) {
    violations.push({
      code: "PORTFOLIO_TOSS_AUTHORITY_INVALID",
      message: "This Pack has no trusted TOSS quote adapter, so TOSS price availability must be false.",
      resultPaths: ["/domainData/executionBasis/tossPriceAvailable"],
      requirementIds: [],
      evidenceItemIds: [],
    });
  }
  const conclusion = isObjectV27(domainData.finalConclusion) ? domainData.finalConclusion : undefined;
  const firstChoice = typeof conclusion?.firstChoice === "string" ? conclusion.firstChoice.trim().toUpperCase() : null;
  const expectedFirstChoice = decision === "buy"
    ? (typeof orders[0]?.symbol === "string" ? orders[0].symbol.trim().toUpperCase() : null)
    : decision === "wait" && rankings.length > 0 && typeof rankings[0].symbol === "string"
      ? rankings[0].symbol.trim().toUpperCase()
      : null;
  const waitPrice = finiteNumberV27(conclusion?.waitPrice);
  const firstChoiceEvidence = firstChoice ? marketBySymbol.get(firstChoice) : undefined;
  const firstChoiceValue = firstChoiceEvidence && isObjectV27(firstChoiceEvidence.value) ? firstChoiceEvidence.value : undefined;
  const firstChoiceCurrentPrice = finiteNumberV27(firstChoiceValue?.price);
  const conclusionValid = firstChoice === expectedFirstChoice
    && (decision === "buy" || decision === "data_insufficient"
      ? conclusion?.waitPrice === null
      : waitPrice !== undefined && firstChoiceCurrentPrice !== undefined && waitPrice <= firstChoiceCurrentPrice);
  if (!conclusionValid) {
    violations.push({
      code: "PORTFOLIO_FINAL_CONCLUSION_INVALID",
      message: "The final first choice and wait price must match the order decision, top rank, and pinned quote.",
      resultPaths: ["/domainData/finalConclusion"],
      requirementIds: firstChoiceEvidence ? ["portfolio-market-snapshot"] : [],
      evidenceItemIds: firstChoiceEvidence ? [firstChoiceEvidence.id] : [],
    });
  }
  return violations;
}

function evaluatePortfolioPublicationV27(input: PackPublicationEvaluationInput) {
  const provenanceViolation = portfolioPublicationProvenanceViolationV27(input);
  if (provenanceViolation) return { outcome: "blocked" as const, violations: [provenanceViolation] };
  const newsViolation = portfolioNewsEvidenceViolationV27(input);
  const decision = portfolioPublicationEvaluatorV26.evaluate(translateForV26(input));
  const safetyViolations = portfolioReportSafetyViolationsV27(input);
  const violations = [
    ...decision.violations.map(translateViolationForV27),
    ...(newsViolation ? [newsViolation] : []),
    ...safetyViolations,
  ];
  return {
    outcome: violations.length ? "blocked" as const : decision.outcome,
    violations,
  };
}

export const portfolioPublicationEvaluatorV27: TrustedPublicationEvaluatorRegistration = defineImmutableBuiltIn({
  id: portfolioPublicationEvaluatorV26.id,
  version: "2.4.0",
  implementationDigest: PORTFOLIO_V27_EVALUATOR_IMPLEMENTATION_DIGEST,
  evaluate: evaluatePortfolioPublicationV27,
  dependencySources: {
    isObjectV27,
    hasExactAdapterRefV27,
    hasExactProviderRefV27,
    portfolioPublicationProvenanceViolationV27,
    translateForV26,
    translateViolationForV27,
    finiteNumberV27,
    nearNumberV27,
    portfolioNewsEvidenceViolationV27,
    portfolioReportSafetyViolationsV27,
    parseItTrendFeed,
    portfolioPublicationEvaluatorV26: portfolioPublicationEvaluatorV26.evaluate,
  },
}, "portfolio-tracker@2.7.0 evaluator");

const nullableNumber: JsonSchema = { type: ["null", "number"] };
const evidenceIdsSchema: JsonSchema = {
  type: "array",
  uniqueItems: true,
  items: { type: "string", minLength: 1, maxLength: 160 },
};

export const portfolioUsOpenReportSchemaV27: JsonSchema = defineImmutableBuiltIn({
  title: "US portfolio open-plus-30 report",
  type: "object",
  required: [
    "contractVersion", "executionBasis", "marketSummary", "priceTable", "accountDiagnosis",
    "holdingStrategies", "attractivenessRanking", "orderPlan", "finalConclusion", "proposedActions",
  ],
  properties: {
    contractVersion: { type: "string", const: "portfolio-us-open-report-v1" },
    executionBasis: {
      type: "object",
      required: ["capturedAt", "kst", "et", "sessionState", "priceSource", "delayedPossible", "tossPriceAvailable", "brokerVerificationRequired", "limitations"],
      properties: {
        capturedAt: { type: "string", minLength: 20, maxLength: 40 },
        kst: { type: "string", minLength: 1, maxLength: 80 },
        et: { type: "string", minLength: 1, maxLength: 80 },
        sessionState: { type: "string", enum: ["regular", "pre_market", "after_hours", "closed", "early_close", "unknown"] },
        priceSource: { type: "string", minLength: 1, maxLength: 240 },
        delayedPossible: { type: "boolean" },
        tossPriceAvailable: { type: "boolean", const: false },
        brokerVerificationRequired: { type: "boolean", const: true },
        limitations: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 500 } },
      },
      additionalProperties: false,
    },
    marketSummary: {
      type: "object",
      required: ["regime", "summary", "benchmarkEvidenceIds", "macroEvidenceIds", "newsEvidenceIds"],
      properties: {
        regime: { type: "string", enum: ["risk_on", "mixed", "defensive", "technology_correction", "semiconductor_correction", "data_insufficient"] },
        summary: { type: "string", minLength: 1, maxLength: 8_000 },
        benchmarkEvidenceIds: evidenceIdsSchema,
        macroEvidenceIds: evidenceIdsSchema,
        newsEvidenceIds: evidenceIdsSchema,
      },
      additionalProperties: false,
    },
    priceTable: {
      type: "array",
      minItems: 1,
      maxItems: 24,
      items: {
        type: "object",
        required: [
          "symbol", "evidenceId", "currentPrice", "dayChangePercent", "intradayHigh", "intradayLow",
          "quantity", "averageCost", "averageCostState", "positionValueUsd", "unrealizedPnlUsd",
          "unrealizedPnlPercent", "portfolioWeightPercent",
        ],
        properties: {
          symbol: { type: "string", minLength: 1, maxLength: 24 },
          evidenceId: { type: "string", minLength: 1, maxLength: 160 },
          currentPrice: nullableNumber,
          dayChangePercent: nullableNumber,
          intradayHigh: nullableNumber,
          intradayLow: nullableNumber,
          quantity: nullableNumber,
          averageCost: nullableNumber,
          averageCostState: { type: "string", enum: ["gain", "loss", "flat", "not_applicable", "data_insufficient"] },
          positionValueUsd: nullableNumber,
          unrealizedPnlUsd: nullableNumber,
          unrealizedPnlPercent: nullableNumber,
          portfolioWeightPercent: nullableNumber,
        },
        additionalProperties: false,
      },
    },
    accountDiagnosis: {
      type: "object",
      required: [
        "accountDataComplete", "positionsValueUsd", "unrealizedPnlUsd", "cashUsd", "cashKrw",
        "cashWeightPercent", "estimatedUsdFromKrw", "fxEvidenceId", "krwExchangeDecision",
        "concentration", "caveats",
      ],
      properties: {
        accountDataComplete: { type: "boolean" },
        positionsValueUsd: nullableNumber,
        unrealizedPnlUsd: nullableNumber,
        cashUsd: nullableNumber,
        cashKrw: nullableNumber,
        cashWeightPercent: nullableNumber,
        estimatedUsdFromKrw: nullableNumber,
        fxEvidenceId: { type: ["null", "string"], maxLength: 160 },
        krwExchangeDecision: { type: "string", enum: ["exchange_all", "exchange_in_parts", "wait", "data_insufficient"] },
        concentration: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 500 } },
        caveats: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 500 } },
      },
      additionalProperties: false,
    },
    holdingStrategies: {
      type: "array",
      minItems: 1,
      maxItems: 24,
      items: {
        type: "object",
        required: ["symbol", "decision", "rationale", "evidenceIds"],
        properties: {
          symbol: { type: "string", minLength: 1, maxLength: 24 },
          decision: { type: "string", enum: ["add", "hold", "watch", "consider_reduce"] },
          rationale: { type: "string", minLength: 1, maxLength: 2_000 },
          evidenceIds: evidenceIdsSchema,
        },
        additionalProperties: false,
      },
    },
    attractivenessRanking: {
      type: "array",
      minItems: 1,
      maxItems: 12,
      items: {
        type: "object",
        required: ["rank", "symbol", "decision", "rationale", "evidenceIds"],
        properties: {
          rank: { type: "integer", minimum: 1, maximum: 12 },
          symbol: { type: "string", minLength: 1, maxLength: 24 },
          decision: { type: "string", enum: ["add", "hold", "watch", "exclude"] },
          rationale: { type: "string", minLength: 1, maxLength: 2_000 },
          evidenceIds: evidenceIdsSchema,
        },
        additionalProperties: false,
      },
    },
    orderPlan: {
      type: "object",
      required: ["decision", "reserveMinimumUsd", "orders", "estimatedUseUsd", "estimatedCashAfterUsd", "overbuyWarning", "brokerVerificationRequired"],
      properties: {
        decision: { type: "string", enum: ["buy", "wait", "data_insufficient"] },
        reserveMinimumUsd: { type: "number", minimum: 0 },
        orders: {
          type: "array",
          maxItems: 3,
          items: {
            type: "object",
            required: ["symbol", "limitPrice", "quantity", "estimatedUseUsd", "evidenceIds"],
            properties: {
              symbol: { type: "string", minLength: 1, maxLength: 24 },
              limitPrice: { type: "number", exclusiveMinimum: 0 },
              quantity: { type: "number", exclusiveMinimum: 0 },
              estimatedUseUsd: { type: "number", exclusiveMinimum: 0 },
              evidenceIds: evidenceIdsSchema,
            },
            additionalProperties: false,
          },
        },
        estimatedUseUsd: { type: "number", minimum: 0 },
        estimatedCashAfterUsd: nullableNumber,
        overbuyWarning: { type: "string", minLength: 1, maxLength: 1_000 },
        brokerVerificationRequired: { type: "boolean", const: true },
      },
      additionalProperties: false,
    },
    finalConclusion: {
      type: "object",
      required: ["oneLineStrategy", "firstChoice", "waitPrice", "nextChecks"],
      properties: {
        oneLineStrategy: { type: "string", minLength: 1, maxLength: 1_000 },
        firstChoice: { type: ["null", "string"], maxLength: 24 },
        waitPrice: nullableNumber,
        nextChecks: { type: "array", minItems: 1, maxItems: 20, items: { type: "string", minLength: 1, maxLength: 500 } },
      },
      additionalProperties: false,
    },
    proposedActions: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        required: ["side", "symbol", "quantity", "price", "evidenceIds"],
        properties: {
          side: { type: "string", enum: ["buy", "sell", "hold"] },
          symbol: { type: "string", minLength: 1, maxLength: 24 },
          quantity: nullableNumber,
          price: nullableNumber,
          evidenceIds: evidenceIdsSchema,
        },
        additionalProperties: false,
      },
    },
  },
  additionalProperties: false,
}, "portfolio-tracker@2.7.0 report schema");

const newsRequirements: EvidenceRequirement[] = PORTFOLIO_NEWS_FEEDS_V27.map((feed) => ({
  id: feed.id,
  adapterId: "public_http",
  adapterVersion: "schedio-evidence-adapter-v2",
  title: feed.title,
  required: true,
  trustTier: "trusted",
  config: { url: feed.url, publisher: feed.publisher, responseType: "text" },
}));

const xnysCalendarRef = `calendar-provider/${XNYS_CALENDAR_PROVIDER_V26.id}/${XNYS_CALENDAR_PROVIDER_V26.version}/${XNYS_CALENDAR_PROVIDER_V26.implementationDigest}`;
const xkrxCalendarRef = `calendar-provider/${XKRX_CALENDAR_PROVIDER_V26.id}/${XKRX_CALENDAR_PROVIDER_V26.version}/${XKRX_CALENDAR_PROVIDER_V26.implementationDigest}`;

const scheduleTemplatesV27 = [
  ...(portfolioTrackerPackV26.scheduleTemplates ?? []).map((template) => ({
    ...template,
    version: "2.0.0",
    scheduleTriggers: template.scheduleTriggers.map((trigger) => ({
      ...trigger,
      holidayPolicy: "skip" as const,
      calendarRef: trigger.contextVariables?.market === "US" ? xnysCalendarRef : xkrxCalendarRef,
    })),
  })),
  {
    id: "us-open-plus-30",
    version: "1.0.0",
    label: "미국장 개장 30분 후",
    description: "미국 정규장 개장 30분 후인 10:00 ET에 XNYS 휴장일을 건너뛰고 포트폴리오를 점검합니다.",
    scheduleTriggers: [{
      label: "미국장 10:00 ET 점검",
      scheduleKind: "weekdays" as const,
      weekdays: [1, 2, 3, 4, 5],
      time: "10:00",
      timezone: "America/New_York",
      holidayPolicy: "skip" as const,
      holidays: [],
      missedRunPolicy: "run_once" as const,
      contextVariables: { market: "US", session: "open_plus_30" },
      calendarRef: xnysCalendarRef,
    }],
  },
];

export const portfolioTrackerPackV27: DomainPack = defineImmutableBuiltIn({
  ...portfolioTrackerPackV26,
  manifest: {
    ...portfolioTrackerPackV26.manifest,
    version: "2.7.0",
    implementationDigest: PORTFOLIO_V27_PACK_IMPLEMENTATION_DIGEST,
  },
  reportSchema: portfolioUsOpenReportSchemaV27,
  previousRunContextPolicy: "none",
  promptFragment: [
    "Produce domainData that exactly matches portfolio-us-open-report-v1 and covers sections 1 through 8 in order.",
    "Use only the current pinned evidence and current pinned memory. Never reuse prices or market facts from a previous result.",
    "State captured time in both KST and ET. Treat the XNYS schedule/calendar as the session authority and disclose pre-market, after-hours, closure, or early close before analysis.",
    "TOSS broker quotes and applied FX are unavailable unless an exact pinned evidence item explicitly supplies them; otherwise say so and require final order verification in the TOSS order book.",
    "Keep KRW cash separate from USD buying power. Account cash and reserve values must come from pinned cash_balance and cash_reserve_minimum constraint records; use null and data_insufficient instead of inventing account, FX, market, news, or price values.",
    "Every price row, strategy, ranking, and order must cite exact evidence IDs. Mirror every concrete order in proposedActions so the trusted evaluator can gate it.",
    "Do not recommend orders that would take estimated USD cash below reserveMinimumUsd, and default reserveMinimumUsd to 2000 when the pinned user instruction specifies that floor.",
  ].join(" "),
  scheduleTemplates: scheduleTemplatesV27,
  dataRequirements: [
    ...portfolioTrackerPackV26.dataRequirements,
    "us_market_context_quotes",
    "usd_krw_reference",
    "federal_reserve_and_macro_news",
    "energy_and_market_news",
    "eight_section_portfolio_report",
  ],
  evidenceRequirements: [
    ...portfolioTrackerPackV26.evidenceRequirements.map((requirement) => (
      requirement.id === "portfolio-market-snapshot"
        ? {
            ...requirement,
            adapterVersion: portfolioMarketEvidenceAdapterV27.version,
            title: "Exact current quotes for holdings and the versioned US market context universe",
            config: { inputKey: PORTFOLIO_PROVIDER_INPUT_KEY, provider: "yahoo-finance-chart-context" },
          }
        : requirement
    )),
    ...newsRequirements,
  ],
  declarativePublicationPolicy: {
    contractVersion: "1.0",
    policyVersion: "portfolio-us-open-publication-v1",
    minimumCitationCoverage: 1,
    maximumStaleEvidenceCount: 0,
    staleEvidenceOverflowOutcome: "data_insufficient",
    maximumUnknownEvidenceCount: 0,
    unknownEvidenceOverflowOutcome: "data_insufficient",
    minimumClaimCount: 8,
    maximumClaimCount: 80,
    requiredSections: [
      "/domainData/executionBasis",
      "/domainData/marketSummary",
      "/domainData/priceTable",
      "/domainData/accountDiagnosis",
      "/domainData/holdingStrategies",
      "/domainData/attractivenessRanking",
      "/domainData/orderPlan",
      "/domainData/finalConclusion",
    ].map((pointer) => ({ pointer, operator: "exists" as const })),
  },
  evidenceAdapters: [portfolioMarketEvidenceAdapterV27],
  evidenceProviders: [portfolioMarketProviderV27],
  publicationEvaluator: portfolioPublicationEvaluatorV27,
  calendarProviders: undefined,
  trustedBundleAuthority: portfolioTrackerV27Authority,
}, "portfolio-tracker@2.7.0");

export const portfolioTrackerV27Internals = Object.freeze({
  isObjectV27,
  hasExactProviderRefV27,
  hasExactAdapterRefV27,
  translateServerInputForV26,
  enrichMarketValueV27,
  translateEvidenceItemForV27,
  collectPortfolioMarketEvidenceV27,
  portfolioPublicationProvenanceViolationV27,
  translateForV26,
  translateViolationForV27,
  finiteNumberV27,
  nearNumberV27,
  portfolioReportSafetyViolationsV27,
  evaluatePortfolioPublicationV27,
});

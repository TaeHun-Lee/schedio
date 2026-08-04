import {
  providerInput,
  type TrustedEvidenceProviderRegistration,
} from "../trustedEvidenceProviderRegistry.ts";
import { defineImmutableBuiltIn } from "../immutableBuiltInDefinition.ts";
import type { JsonValue, TrustedEvidenceProviderRef } from "@/types/domain";
import {
  PORTFOLIO_PROVIDER_INPUT_KEY,
  PORTFOLIO_PROVIDER_NAMESPACE,
  portfolioMarketProviderInternals,
} from "./portfolioMarketProviderV25.ts";
import {
  PORTFOLIO_V27_PROVIDER_CONFIG_DIGEST,
  PORTFOLIO_V27_PROVIDER_IMPLEMENTATION_DIGEST,
} from "./portfolioTrackerV27Authority.ts";

export const YAHOO_FINANCE_CONTEXT_PROVIDER_VERSION_V27 = "1.0.0";
export const PORTFOLIO_PROVIDER_PUBLISHER_V27 = "trusted/yahoo-finance";

const ORIGIN = "https://query1.finance.yahoo.com";
const PATH_PREFIX = "/v8/finance/chart/";
const REQUEST_TIMEOUT_MS = 5_000;
const ACQUISITION_TIMEOUT_MS = 20_000;
const MAX_SYMBOLS = 24;
const MAX_CONCURRENCY = 4;
const USER_AGENT = "Schedio/0.1 market-evidence";

type MarketUniverseSymbol = {
  symbol: string;
  market: string;
  currency: string;
  providerSymbol: string;
  evidenceRole: string;
  marketContextRole?: string;
  positionQuantity?: number;
  positionAverageCost?: number;
  accountCashUsd?: number | null;
  accountCashKrw?: number | null;
  accountReserveMinimumUsd?: number | null;
  accountDataComplete?: boolean;
};

type QuoteResult = {
  providerRef: TrustedEvidenceProviderRef;
  requested: MarketUniverseSymbol;
  fetchStatus: "succeeded" | "failed" | "missing";
  errorCode?: string;
  quote?: Record<string, JsonValue>;
  observation: {
    attemptCount: number;
    status: number | null;
    outcome: string;
  };
};

export const PORTFOLIO_MARKET_CONTEXT_V27: readonly MarketUniverseSymbol[] = defineImmutableBuiltIn([
  { symbol: "SPY", market: "US", currency: "USD", providerSymbol: "SPY", evidenceRole: "sp-500-proxy" },
  { symbol: "QQQ", market: "US", currency: "USD", providerSymbol: "QQQ", evidenceRole: "nasdaq-100-proxy" },
  { symbol: "DIA", market: "US", currency: "USD", providerSymbol: "DIA", evidenceRole: "dow-jones-proxy" },
  { symbol: "IWM", market: "US", currency: "USD", providerSymbol: "IWM", evidenceRole: "russell-2000-proxy" },
  { symbol: "SOXX", market: "US", currency: "USD", providerSymbol: "SOXX", evidenceRole: "semiconductor-primary" },
  { symbol: "SMH", market: "US", currency: "USD", providerSymbol: "SMH", evidenceRole: "semiconductor-comparison" },
  { symbol: "VIX", market: "INDEX", currency: "USD", providerSymbol: "^VIX", evidenceRole: "volatility-index" },
  { symbol: "DXY", market: "INDEX", currency: "USD", providerSymbol: "DX-Y.NYB", evidenceRole: "dollar-index" },
  { symbol: "US10Y", market: "BOND", currency: "USD", providerSymbol: "^TNX", evidenceRole: "us-ten-year-yield" },
  { symbol: "USD/KRW", market: "FX", currency: "KRW", providerSymbol: "KRW=X", evidenceRole: "usd-krw-reference" },
  { symbol: "VTI", market: "US", currency: "USD", providerSymbol: "VTI", evidenceRole: "candidate-total-us" },
  { symbol: "VXUS", market: "US", currency: "USD", providerSymbol: "VXUS", evidenceRole: "candidate-ex-us" },
  { symbol: "DGRO", market: "US", currency: "USD", providerSymbol: "DGRO", evidenceRole: "candidate-dividend-growth" },
  { symbol: "QUAL", market: "US", currency: "USD", providerSymbol: "QUAL", evidenceRole: "candidate-quality" },
  { symbol: "XLV", market: "US", currency: "USD", providerSymbol: "XLV", evidenceRole: "candidate-health-care" },
  { symbol: "XLU", market: "US", currency: "USD", providerSymbol: "XLU", evidenceRole: "candidate-utilities" },
] as const, "portfolio-tracker@2.7.0 market context");

function deriveMarketUniverseV27(records: Parameters<typeof portfolioMarketProviderInternals.derivePortfolioSymbols>[0]) {
  const positionFacts = new Map<string, { quantities: Set<number>; averageCosts: Set<number> }>();
  const accountFacts = new Map<string, Set<number>>();
  for (const record of records) {
    if (!record.value || typeof record.value !== "object" || Array.isArray(record.value)) continue;
    const value = record.value as Record<string, JsonValue>;
    if (record.recordType === "position") {
      const symbol = typeof value.symbol === "string" ? value.symbol.normalize("NFKC").trim().toUpperCase() : "";
      const market = typeof value.market === "string" ? value.market.normalize("NFKC").trim().toUpperCase() : "";
      const currency = typeof value.currency === "string" ? value.currency.normalize("NFKC").trim().toUpperCase() : "";
      const quantity = typeof value.quantity === "number" && Number.isFinite(value.quantity) ? value.quantity : undefined;
      const averageCost = typeof value.averageCost === "number" && Number.isFinite(value.averageCost)
        ? value.averageCost
        : undefined;
      if (!symbol || !market || !currency || quantity === undefined || quantity <= 0 || averageCost === undefined || averageCost < 0) continue;
      const key = `${symbol}\u0000${market}\u0000${currency}`;
      const facts = positionFacts.get(key) ?? { quantities: new Set<number>(), averageCosts: new Set<number>() };
      facts.quantities.add(quantity);
      facts.averageCosts.add(averageCost);
      positionFacts.set(key, facts);
      continue;
    }
    if (record.recordType !== "constraint") continue;
    const kind = typeof value.kind === "string" ? value.kind.normalize("NFKC").trim().toLowerCase() : "";
    const currency = typeof value.currency === "string" ? value.currency.normalize("NFKC").trim().toUpperCase() : "";
    const amount = typeof value.amount === "number" && Number.isFinite(value.amount) && value.amount >= 0
      ? value.amount
      : undefined;
    const factKey = kind === "cash_balance" && (currency === "USD" || currency === "KRW")
      ? `cash:${currency}`
      : kind === "cash_reserve_minimum" && currency === "USD"
        ? "reserve:USD"
        : "";
    if (!factKey || amount === undefined) continue;
    const values = accountFacts.get(factKey) ?? new Set<number>();
    values.add(amount);
    accountFacts.set(factKey, values);
  }
  const exactAccountFact = (key: string) => {
    const values = accountFacts.get(key);
    return values?.size === 1 ? [...values][0] : null;
  };
  const holdings = portfolioMarketProviderInternals.derivePortfolioSymbols(records).map((item) => {
    const facts = positionFacts.get(`${item.symbol}\u0000${item.market}\u0000${item.currency}`);
    return {
      ...item,
      evidenceRole: "holding",
      ...(facts?.quantities.size === 1 ? { positionQuantity: [...facts.quantities][0] } : {}),
      ...(facts?.averageCosts.size === 1 ? { positionAverageCost: [...facts.averageCosts][0] } : {}),
    };
  });
  const accountCashUsd = exactAccountFact("cash:USD");
  const accountCashKrw = exactAccountFact("cash:KRW");
  const accountReserveMinimumUsd = exactAccountFact("reserve:USD");
  const accountDataComplete = holdings.length > 0
    && holdings.every((item) => item.positionQuantity !== undefined && item.positionAverageCost !== undefined)
    && accountCashUsd !== null
    && accountCashKrw !== null
    && accountReserveMinimumUsd !== null;
  const context = PORTFOLIO_MARKET_CONTEXT_V27.map((item) => item.symbol === "USD/KRW"
    ? {
        ...item,
        accountCashUsd,
        accountCashKrw,
        accountReserveMinimumUsd,
        accountDataComplete,
      }
    : item);
  const unique = new Map<string, MarketUniverseSymbol>();
  for (const item of [...holdings, ...context]) {
    const key = `${item.symbol}\u0000${item.market}\u0000${item.currency}`;
    const existing = unique.get(key);
    unique.set(key, existing ? {
      ...item,
      ...existing,
      ...(existing.evidenceRole === "holding" && item.evidenceRole !== "holding"
        ? { marketContextRole: item.evidenceRole }
        : {}),
    } : item);
  }
  return [...unique.values()].sort((left, right) => {
    const a = `${left.evidenceRole}\u0000${left.providerSymbol}\u0000${left.currency}`;
    const b = `${right.evidenceRole}\u0000${right.providerSymbol}\u0000${right.currency}`;
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

function normalizedTextV27(value: unknown) {
  return typeof value === "string" ? value.normalize("NFKC").trim().toUpperCase() : "";
}

function finiteNumberV27(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function isJsonContentTypeV27(value: string | null) {
  return typeof value === "string" && value.split(";", 1)[0].trim().toLowerCase() === "application/json";
}

function parseYahooChartQuoteV27(payload: unknown, requested: MarketUniverseSymbol) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("INVALID_PAYLOAD");
  const chart = (payload as Record<string, unknown>).chart;
  if (!chart || typeof chart !== "object" || Array.isArray(chart)) throw new Error("INVALID_PAYLOAD");
  const chartObject = chart as Record<string, unknown>;
  if (chartObject.error !== null) throw new Error("PROVIDER_ERROR_PAYLOAD");
  if (!Array.isArray(chartObject.result) || chartObject.result.length !== 1) throw new Error("INVALID_PAYLOAD");
  const result = chartObject.result[0];
  if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("INVALID_PAYLOAD");
  const meta = (result as Record<string, unknown>).meta;
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) throw new Error("INVALID_PAYLOAD");
  const quote = meta as Record<string, unknown>;
  const providerSymbol = normalizedTextV27(quote.symbol);
  const currency = normalizedTextV27(quote.currency);
  const price = finiteNumberV27(quote.regularMarketPrice);
  const timestamp = finiteNumberV27(quote.regularMarketTime);
  if (providerSymbol !== normalizedTextV27(requested.providerSymbol)
    || currency !== requested.currency
    || price === undefined
    || price <= 0
    || timestamp === undefined
    || !Number.isInteger(timestamp)
    || timestamp <= 0) {
    throw new Error("INVALID_PAYLOAD");
  }
  const value: Record<string, JsonValue> = {
    symbol: requested.symbol,
    providerSymbol,
    market: requested.market,
    currency,
    price,
    asOf: new Date(timestamp * 1_000).toISOString(),
  };
  for (const [source, target] of [
    ["longName", "name"],
    ["fullExchangeName", "exchange"],
    ["instrumentType", "instrumentType"],
  ] as const) {
    const text = quote[source];
    if (typeof text === "string" && text.length > 0 && text.length <= 240) value[target] = text;
  }
  for (const [source, target] of [
    ["regularMarketDayHigh", "high"],
    ["regularMarketDayLow", "low"],
    ["regularMarketVolume", "volume"],
  ] as const) {
    const number = finiteNumberV27(quote[source]);
    if (number !== undefined) value[target] = number;
  }
  const previousClose = finiteNumberV27(quote.previousClose) ?? finiteNumberV27(quote.chartPreviousClose);
  if (previousClose !== undefined && previousClose > 0) value.change = price - previousClose;
  return value;
}

function retryableStatusV27(status: number) {
  return status === 408 || status === 429 || [500, 502, 503, 504].includes(status);
}

function statusErrorV27(status: number) {
  if (status === 401 || status === 403) return "PROVIDER_FORBIDDEN";
  if (status === 404) return "PROVIDER_NOT_FOUND";
  if (status === 429) return "PROVIDER_RATE_LIMITED";
  if (status >= 500) return "PROVIDER_UNAVAILABLE";
  return "PROVIDER_HTTP_ERROR";
}

async function operationWithinDeadlineV27<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  parentSignal: AbortSignal | undefined,
  timeoutMs: number,
) {
  const controller = new AbortController();
  let abortCode = "REQUEST_TIMEOUT";
  const onParentAbort = () => {
    abortCode = "ACQUISITION_TIMEOUT";
    controller.abort();
  };
  if (parentSignal?.aborted) onParentAbort();
  else parentSignal?.addEventListener("abort", onParentAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(new Error(abortCode));
    if (controller.signal.aborted) onAbort();
    else controller.signal.addEventListener("abort", onAbort, { once: true });
  });
  const pending = Promise.resolve().then(() => operation(controller.signal));
  try {
    return await Promise.race([pending, aborted]);
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener("abort", onParentAbort);
    if (onAbort) controller.signal.removeEventListener("abort", onAbort);
  }
}

async function acquireYahooQuoteV27(
  requested: MarketUniverseSymbol,
  ref: TrustedEvidenceProviderRef,
  transport: Parameters<TrustedEvidenceProviderRegistration["acquire"]>[0]["transport"],
  requestTimeoutMs = REQUEST_TIMEOUT_MS,
  acquisitionSignal?: AbortSignal,
  acquisitionDeadline?: number,
): Promise<QuoteResult> {
  let lastStatus: number | null = null;
  let lastError = "PROVIDER_UNAVAILABLE";
  let lastAttempt = 0;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    if (acquisitionSignal?.aborted || acquisitionDeadline !== undefined && Date.now() >= acquisitionDeadline) {
      lastError = "PROVIDER_ACQUISITION_TIMEOUT";
      break;
    }
    lastAttempt = attempt;
    try {
      const encodedSymbol = encodeURIComponent(requested.providerSymbol);
      const url = new URL(`${PATH_PREFIX}${encodedSymbol}`, ORIGIN);
      url.searchParams.set("interval", "1d");
      url.searchParams.set("range", "5d");
      if (url.origin !== ORIGIN || url.pathname !== `${PATH_PREFIX}${encodedSymbol}`) {
        throw new Error("ENDPOINT_INVALID");
      }
      const processed = await operationWithinDeadlineV27(async (signal) => {
        const response = await transport({
          url: url.toString(),
          headers: Object.freeze({ Accept: "application/json", "User-Agent": USER_AGENT }),
          redirect: "manual",
          timeoutMs: requestTimeoutMs,
          signal,
        });
        if (response.redirected || response.status >= 300 && response.status < 400) {
          return { status: response.status, errorCode: "PROVIDER_REDIRECT_REJECTED", retryable: false } as const;
        }
        if (response.status < 200 || response.status >= 300) {
          return {
            status: response.status,
            errorCode: statusErrorV27(response.status),
            retryable: retryableStatusV27(response.status),
          } as const;
        }
        if (!isJsonContentTypeV27(response.contentType)) throw new Error("CONTENT_TYPE_INVALID");
        const raw = await portfolioMarketProviderInternals.readBoundedBody(response.body, signal);
        if (signal.aborted) throw new Error("BODY_ABORTED");
        let decoded: unknown;
        try {
          decoded = JSON.parse(raw) as unknown;
        } catch {
          throw new Error("INVALID_JSON");
        }
        portfolioMarketProviderInternals.assertBoundedJson(decoded);
        if (signal.aborted) throw new Error("BODY_ABORTED");
        return { status: response.status, quote: parseYahooChartQuoteV27(decoded, requested) } as const;
      }, acquisitionSignal, requestTimeoutMs);
      lastStatus = processed.status;
      if ("errorCode" in processed) {
        lastError = typeof processed.errorCode === "string"
          ? processed.errorCode
          : "PROVIDER_HTTP_ERROR";
        if (attempt === 1 && processed.retryable && !acquisitionSignal?.aborted) continue;
        break;
      }
      return {
        providerRef: ref,
        requested,
        fetchStatus: "succeeded",
        quote: processed.quote,
        observation: { attemptCount: attempt, status: processed.status, outcome: "succeeded" },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "PROVIDER_UNAVAILABLE";
      lastError = [
        "REQUEST_TIMEOUT", "ACQUISITION_TIMEOUT", "BODY_ABORTED", "RESPONSE_OVERSIZE", "EMPTY_BODY",
        "JSON_BOUNDS", "INVALID_UTF8", "INVALID_JSON", "INVALID_PAYLOAD", "CONTENT_TYPE_INVALID",
        "PROVIDER_ERROR_PAYLOAD", "ENDPOINT_INVALID",
      ].includes(message)
        ? message.startsWith("PROVIDER_") ? message : `PROVIDER_${message}`
        : "PROVIDER_TRANSPORT_ERROR";
      if (acquisitionSignal?.aborted || acquisitionDeadline !== undefined && Date.now() >= acquisitionDeadline) {
        lastError = "PROVIDER_ACQUISITION_TIMEOUT";
        break;
      }
      if (attempt === 1 && ["PROVIDER_TRANSPORT_ERROR", "PROVIDER_REQUEST_TIMEOUT"].includes(lastError)) continue;
      break;
    }
  }
  return {
    providerRef: ref,
    requested,
    fetchStatus: "failed",
    errorCode: lastError,
    observation: { attemptCount: lastAttempt, status: lastStatus, outcome: lastError },
  };
}

function enrichQuoteResultV27(result: QuoteResult) {
  const requested = result.requested;
  const role = typeof requested.evidenceRole === "string" ? requested.evidenceRole : "holding";
  const trustedFacts = Object.fromEntries([
    "positionQuantity",
    "positionAverageCost",
    "marketContextRole",
    "accountCashUsd",
    "accountCashKrw",
    "accountReserveMinimumUsd",
    "accountDataComplete",
  ].flatMap((key) => key in requested ? [[key, requested[key as keyof MarketUniverseSymbol]]] : []));
  return {
    ...result,
    requested: { ...result.requested, evidenceRole: role, ...trustedFacts },
    ...(result.quote ? { quote: { ...result.quote, evidenceRole: role, ...trustedFacts } } : {}),
  };
}

async function acquirePortfolioMarketProviderV27(
  input: Parameters<TrustedEvidenceProviderRegistration["acquire"]>[0],
  ref: TrustedEvidenceProviderRef,
  acquisitionTimeoutMs = ACQUISITION_TIMEOUT_MS,
  requestTimeoutMs = REQUEST_TIMEOUT_MS,
) {
  const symbols = deriveMarketUniverseV27(input.memoryRecords);
  let results: QuoteResult[];
  if (symbols.length > MAX_SYMBOLS) {
    results = symbols.slice(0, MAX_SYMBOLS).map((requested) => ({
      providerRef: ref,
      requested,
      fetchStatus: "failed" as const,
      errorCode: "PROVIDER_SYMBOL_LIMIT_EXCEEDED",
      observation: { attemptCount: 0, status: null, outcome: "PROVIDER_SYMBOL_LIMIT_EXCEEDED" },
    }));
  } else {
    results = new Array<QuoteResult>(symbols.length);
    let next = 0;
    const deadline = Date.now() + acquisitionTimeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), acquisitionTimeoutMs);
    const workers = Array.from({ length: Math.min(MAX_CONCURRENCY, symbols.length) }, async () => {
      while (!controller.signal.aborted && Date.now() < deadline) {
        if (next >= symbols.length) break;
        const index = next++;
        const remainingMs = Math.max(1, deadline - Date.now());
        results[index] = await acquireYahooQuoteV27(
          symbols[index],
          ref,
          input.transport,
          Math.min(requestTimeoutMs, remainingMs),
          controller.signal,
          deadline,
        );
      }
    });
    try {
      await Promise.allSettled(workers);
    } finally {
      clearTimeout(timer);
      for (let index = 0; index < results.length; index += 1) {
        results[index] ??= {
          providerRef: ref,
          requested: symbols[index],
          fetchStatus: "failed",
          errorCode: "PROVIDER_ACQUISITION_TIMEOUT",
          observation: { attemptCount: 0, status: null, outcome: "PROVIDER_ACQUISITION_TIMEOUT" },
        };
      }
    }
  }
  return providerInput(PORTFOLIO_PROVIDER_NAMESPACE, PORTFOLIO_PROVIDER_PUBLISHER_V27, {
    [PORTFOLIO_PROVIDER_INPUT_KEY]: results.map(enrichQuoteResultV27) as unknown as JsonValue,
  });
}

export const portfolioMarketProviderV27: TrustedEvidenceProviderRegistration = defineImmutableBuiltIn({
  id: "yahoo_finance_chart_context",
  version: YAHOO_FINANCE_CONTEXT_PROVIDER_VERSION_V27,
  implementationDigest: PORTFOLIO_V27_PROVIDER_IMPLEMENTATION_DIGEST,
  configDigest: PORTFOLIO_V27_PROVIDER_CONFIG_DIGEST,
  secretBinding: null,
  inputNamespace: PORTFOLIO_PROVIDER_NAMESPACE,
  publisher: PORTFOLIO_PROVIDER_PUBLISHER_V27,
  policy: {
    origin: ORIGIN,
    pathPrefix: PATH_PREFIX,
    method: "GET",
    authorization: "none",
    interval: "1d",
    range: "5d",
    redirects: "reject",
    delayedPossible: true,
    requestTimeoutMs: REQUEST_TIMEOUT_MS,
    acquisitionTimeoutMs: ACQUISITION_TIMEOUT_MS,
    maxSymbols: MAX_SYMBOLS,
    maxConcurrency: MAX_CONCURRENCY,
    retries: 1,
    fixedContext: PORTFOLIO_MARKET_CONTEXT_V27 as unknown as JsonValue,
  },
  dependencySources: {
    deriveMarketUniverseV27,
    normalizedTextV27,
    finiteNumberV27,
    isJsonContentTypeV27,
    parseYahooChartQuoteV27,
    retryableStatusV27,
    statusErrorV27,
    operationWithinDeadlineV27,
    acquireYahooQuoteV27,
    enrichQuoteResultV27,
    derivePortfolioSymbolsV25: portfolioMarketProviderInternals.derivePortfolioSymbols,
    readBoundedBodyV25: portfolioMarketProviderInternals.readBoundedBody,
    assertBoundedJsonV25: portfolioMarketProviderInternals.assertBoundedJson,
  },
  acquire: acquirePortfolioMarketProviderV27,
}, "portfolio-tracker@2.7.0 provider");

export const portfolioMarketProviderV27Internals = Object.freeze({
  deriveMarketUniverseV27,
  parseYahooChartQuoteV27,
  acquireYahooQuoteV27,
  enrichQuoteResultV27,
  acquirePortfolioMarketProviderV27,
});

import {
  providerInput,
  type TrustedEvidenceProviderRegistration,
} from "../trustedEvidenceProviderRegistry.ts";
import { defineImmutableBuiltIn } from "../immutableBuiltInDefinition.ts";
import type { JsonValue, MemoryRecord, TrustedEvidenceProviderRef } from "@/types/domain";
import {
  PORTFOLIO_V25_PROVIDER_CONFIG_DIGEST,
  PORTFOLIO_V25_PROVIDER_IMPLEMENTATION_DIGEST,
} from "./portfolioTrackerV25Authority.ts";

export const TWELVE_DATA_PROVIDER_ID = "twelve_data_quote";
export const TWELVE_DATA_PROVIDER_VERSION = "1.0.0";
export const TWELVE_DATA_SECRET_BINDING = "twelve-data-portfolio-v1";
export const PORTFOLIO_PROVIDER_NAMESPACE = "portfolio.market_provider";
export const PORTFOLIO_PROVIDER_PUBLISHER = "trusted/twelve-data";
export const PORTFOLIO_PROVIDER_INPUT_KEY = "quotes";

const ORIGIN = "https://api.twelvedata.com";
const PATH = "/quote";
const REQUEST_TIMEOUT_MS = 5_000;
const ACQUISITION_TIMEOUT_MS = 12_000;
const MAX_RESPONSE_BYTES = 64 * 1024;
const MAX_SYMBOLS = 20;
const MAX_CONCURRENCY = 4;
const MAX_DEPTH = 12;
const MAX_NODES = 512;
const MAX_STRING = 4_096;

type RequestedSymbol = {
  symbol: string;
  market: string;
  currency: string;
  providerSymbol: string;
};

type QuoteResult = {
  providerRef: TrustedEvidenceProviderRef;
  requested: RequestedSymbol;
  fetchStatus: "succeeded" | "failed" | "missing";
  errorCode?: string;
  quote?: Record<string, JsonValue>;
  observation: {
    attemptCount: number;
    status: number | null;
    outcome: string;
  };
};

function normalizedText(value: unknown) {
  return typeof value === "string" ? value.normalize("NFKC").trim().toUpperCase() : "";
}

function providerSymbol(symbol: string, market: string) {
  if (["KR", "KRX", "XKRX"].includes(market)) return `${symbol}:KRX`;
  if (["KOSDAQ", "XKOS"].includes(market)) return `${symbol}:KOSDAQ`;
  return symbol;
}

function derivePortfolioSymbols(records: readonly MemoryRecord[]) {
  const values = records.flatMap((record): RequestedSymbol[] => {
    if (record.recordType !== "position"
      || !record.value
      || typeof record.value !== "object"
      || Array.isArray(record.value)) return [];
    const symbol = normalizedText(record.value.symbol);
    const market = normalizedText(record.value.market);
    const currency = normalizedText(record.value.currency);
    if (!symbol || !market || !currency) return [];
    return [{ symbol, market, currency, providerSymbol: providerSymbol(symbol, market) }];
  });
  const unique = new Map(values.map((item) => [
    `${item.symbol}\u0000${item.market}\u0000${item.currency}`,
    item,
  ]));
  return [...unique.values()].sort((left, right) => {
    const a = `${left.providerSymbol}\u0000${left.market}\u0000${left.currency}`;
    const b = `${right.providerSymbol}\u0000${right.market}\u0000${right.currency}`;
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

function cancelReader(reader: ReadableStreamDefaultReader<Uint8Array>) {
  void reader.cancel().catch(() => undefined);
}

async function readBoundedBody(body: ReadableStream<Uint8Array> | null, signal?: AbortSignal) {
  if (!body) throw new Error("EMPTY_BODY");
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let canceled = false;
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => {
      canceled = true;
      cancelReader(reader);
      reject(new Error("BODY_ABORTED"));
    };
    if (signal?.aborted) onAbort();
    else signal?.addEventListener("abort", onAbort, { once: true });
  });
  try {
    while (true) {
      const read = reader.read();
      const { done, value } = signal ? await Promise.race([read, aborted]) : await read;
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) {
        canceled = true;
        cancelReader(reader);
        throw new Error("RESPONSE_OVERSIZE");
      }
      chunks.push(value);
    }
  } finally {
    if (signal?.aborted && !canceled) cancelReader(reader);
    if (onAbort) signal?.removeEventListener("abort", onAbort);
    try {
      reader.releaseLock();
    } catch {
      // A hostile reader may keep a pending read after cancellation. The read
      // promise is still observed by the race and cannot mutate returned data.
    }
  }
  const merged = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(merged);
  } catch {
    throw new Error("INVALID_UTF8");
  }
}

function assertBoundedJson(value: unknown) {
  let nodes = 0;
  const stack: Array<{ value: unknown; depth: number }> = [{ value, depth: 0 }];
  while (stack.length) {
    const current = stack.pop()!;
    nodes += 1;
    if (nodes > MAX_NODES || current.depth > MAX_DEPTH) throw new Error("JSON_BOUNDS");
    if (typeof current.value === "string" && [...current.value].length > MAX_STRING) throw new Error("JSON_BOUNDS");
    if (typeof current.value === "number" && !Number.isFinite(current.value)) throw new Error("JSON_BOUNDS");
    if (current.value && typeof current.value === "object") {
      const entries = Array.isArray(current.value)
        ? current.value
        : Object.entries(current.value as Record<string, unknown>).map(([key, item]) => {
            if ([...key].length > MAX_STRING) throw new Error("JSON_BOUNDS");
            return item;
          });
      for (const entry of entries) {
        stack.push({ value: entry, depth: current.depth + 1 });
      }
    }
  }
}

function numberValue(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string" || !/^-?\d+(?:\.\d+)?$/.test(value) || value.length > 40) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function instantValue(value: unknown) {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    const millis = value < 10_000_000_000 ? value * 1_000 : value;
    return new Date(millis).toISOString();
  }
  if (typeof value !== "string" || !value.trim()) return undefined;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
    ? `${value.replace(" ", "T")}Z`
    : value;
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}

function parseQuote(payload: unknown, requested: RequestedSymbol) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error("INVALID_PAYLOAD");
  const quote = payload as Record<string, unknown>;
  if (typeof quote.status === "string" && quote.status.toLowerCase() === "error") throw new Error("PROVIDER_ERROR_PAYLOAD");
  const symbol = normalizedText(quote.symbol);
  const currency = normalizedText(quote.currency);
  const price = numberValue(quote.close);
  const asOf = instantValue(quote.timestamp) ?? instantValue(quote.last_quote_at) ?? instantValue(quote.datetime);
  if (!symbol
    || symbol !== requested.symbol
    || price === undefined
    || price <= 0
    || !asOf
    || !currency
    || currency !== requested.currency) {
    throw new Error("INVALID_PAYLOAD");
  }
  const micCode = normalizedText(quote.mic_code);
  if (["KR", "KRX", "XKRX"].includes(requested.market) && micCode !== "XKRX") throw new Error("MARKET_MISMATCH");
  if (["KOSDAQ", "XKOS"].includes(requested.market) && micCode !== "XKOS") throw new Error("MARKET_MISMATCH");
  const value: Record<string, JsonValue> = {
    symbol: requested.symbol,
    providerSymbol: symbol,
    market: requested.market,
    currency,
    price,
    asOf,
  };
  for (const [source, target] of [
    ["name", "name"], ["exchange", "exchange"], ["mic_code", "micCode"],
  ] as const) {
    if (typeof quote[source] === "string" && quote[source].length <= 240) value[target] = quote[source];
  }
  for (const field of ["open", "high", "low", "volume", "change"] as const) {
    const parsed = numberValue(quote[field]);
    if (parsed !== undefined) value[field] = parsed;
  }
  return value;
}

function retryableStatus(status: number) {
  return status === 408 || status === 429 || [500, 502, 503, 504].includes(status);
}

function statusError(status: number) {
  if (status === 401) return "PROVIDER_UNAUTHORIZED";
  if (status === 403) return "PROVIDER_FORBIDDEN";
  if (status === 404) return "PROVIDER_NOT_FOUND";
  if (status === 429) return "PROVIDER_RATE_LIMITED";
  if (status >= 500) return "PROVIDER_UNAVAILABLE";
  return "PROVIDER_HTTP_ERROR";
}

function validParameterValue(value: string) {
  if (/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(value)) return true;
  if (value.length < 2 || value[0] !== '"' || value.at(-1) !== '"') return false;
  for (let index = 1; index < value.length - 1; index += 1) {
    const code = value.charCodeAt(index);
    if (value[index] === "\\") {
      index += 1;
      if (index >= value.length - 1) return false;
      const escaped = value.charCodeAt(index);
      if (escaped !== 9 && (escaped < 32 || escaped > 126)) return false;
      continue;
    }
    if (value[index] === '"' || code !== 9 && (code < 32 || code > 126)) return false;
  }
  return true;
}

function isJsonContentType(value: string | null) {
  if (typeof value !== "string") return false;
  const parts: string[] = [];
  let start = 0;
  let quoted = false;
  let escaped = false;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (escaped) {
      escaped = false;
    } else if (quoted && character === "\\") {
      escaped = true;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === "," && !quoted) {
      return false;
    } else if (character === ";" && !quoted) {
      parts.push(value.slice(start, index));
      start = index + 1;
    }
  }
  if (quoted || escaped) return false;
  parts.push(value.slice(start));
  if (parts.shift()?.trim().toLowerCase() !== "application/json") return false;
  const names = new Set<string>();
  for (const part of parts) {
    const separator = part.indexOf("=");
    if (separator <= 0) return false;
    const name = part.slice(0, separator).trim().toLowerCase();
    const parameterValue = part.slice(separator + 1).trim();
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)
      || names.has(name)
      || !validParameterValue(parameterValue)) return false;
    names.add(name);
  }
  return true;
}

async function operationWithinDeadline<T>(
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

async function acquireQuote(
  requested: RequestedSymbol,
  credential: string,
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
      const url = new URL(PATH, ORIGIN);
      url.searchParams.set("symbol", requested.providerSymbol);
      url.searchParams.set("timezone", "UTC");
      url.searchParams.set("format", "JSON");
      if (url.origin !== ORIGIN || url.pathname !== PATH) throw new Error("PROVIDER_ENDPOINT_INVALID");
      const processed = await operationWithinDeadline(async (signal) => {
        const response = await transport({
          url: url.toString(),
          headers: Object.freeze({ Accept: "application/json", Authorization: `apikey ${credential}` }),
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
            errorCode: statusError(response.status),
            retryable: retryableStatus(response.status),
          } as const;
        }
        if (!isJsonContentType(response.contentType)) throw new Error("CONTENT_TYPE_INVALID");
        const raw = await readBoundedBody(response.body, signal);
        if (signal.aborted) throw new Error("BODY_ABORTED");
        let decoded: unknown;
        try {
          decoded = JSON.parse(raw) as unknown;
        } catch {
          throw new Error("INVALID_JSON");
        }
        if (signal.aborted) throw new Error("BODY_ABORTED");
        assertBoundedJson(decoded);
        if (signal.aborted) throw new Error("BODY_ABORTED");
        return { status: response.status, quote: parseQuote(decoded, requested) } as const;
      }, acquisitionSignal, requestTimeoutMs);
      lastStatus = processed.status;
      const processedError = "errorCode" in processed ? processed.errorCode : undefined;
      if (typeof processedError === "string") {
        lastError = processedError;
        if (attempt === 1
          && "retryable" in processed
          && processed.retryable
          && !acquisitionSignal?.aborted
          && (acquisitionDeadline === undefined || Date.now() < acquisitionDeadline)) continue;
        if (acquisitionSignal?.aborted
          || acquisitionDeadline !== undefined && Date.now() >= acquisitionDeadline) {
          lastError = "PROVIDER_ACQUISITION_TIMEOUT";
        }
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
        "REQUEST_TIMEOUT", "ACQUISITION_TIMEOUT", "BODY_ABORTED", "RESPONSE_OVERSIZE", "EMPTY_BODY", "JSON_BOUNDS",
        "INVALID_UTF8", "INVALID_JSON", "INVALID_PAYLOAD", "CONTENT_TYPE_INVALID", "PROVIDER_ERROR_PAYLOAD", "MARKET_MISMATCH",
      ].includes(message)
        ? message.startsWith("PROVIDER_") ? message : `PROVIDER_${message}`
        : "PROVIDER_TRANSPORT_ERROR";
      if (lastError === "PROVIDER_ACQUISITION_TIMEOUT"
        || acquisitionSignal?.aborted
        || acquisitionDeadline !== undefined && Date.now() >= acquisitionDeadline) {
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

async function acquirePortfolioMarketProvider(
  input: Parameters<TrustedEvidenceProviderRegistration["acquire"]>[0],
  ref: TrustedEvidenceProviderRef,
  acquisitionTimeoutMs = ACQUISITION_TIMEOUT_MS,
  requestTimeoutMs = REQUEST_TIMEOUT_MS,
) {
  const symbols = derivePortfolioSymbols(input.memoryRecords);
  let results: QuoteResult[];
  if (!symbols.length) {
    results = [];
  } else if (symbols.length > MAX_SYMBOLS) {
    results = symbols.slice(0, MAX_SYMBOLS).map((requested) => ({
      providerRef: ref,
      requested,
      fetchStatus: "failed" as const,
      errorCode: "PROVIDER_SYMBOL_LIMIT_EXCEEDED",
      observation: { attemptCount: 0, status: null, outcome: "PROVIDER_SYMBOL_LIMIT_EXCEEDED" },
    }));
  } else if (!input.credential) {
    results = symbols.map((requested) => ({
      providerRef: ref,
      requested,
      fetchStatus: "missing" as const,
      errorCode: "PROVIDER_UNCONFIGURED",
      observation: { attemptCount: 0, status: null, outcome: "PROVIDER_UNCONFIGURED" },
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
        results[index] = await acquireQuote(
          symbols[index],
          input.credential!,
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
  return providerInput(PORTFOLIO_PROVIDER_NAMESPACE, PORTFOLIO_PROVIDER_PUBLISHER, {
    [PORTFOLIO_PROVIDER_INPUT_KEY]: results as unknown as JsonValue,
  });
}

export const portfolioMarketProviderV25: TrustedEvidenceProviderRegistration = defineImmutableBuiltIn({
  id: TWELVE_DATA_PROVIDER_ID,
  version: TWELVE_DATA_PROVIDER_VERSION,
  implementationDigest: PORTFOLIO_V25_PROVIDER_IMPLEMENTATION_DIGEST,
  configDigest: PORTFOLIO_V25_PROVIDER_CONFIG_DIGEST,
  secretBinding: TWELVE_DATA_SECRET_BINDING,
  inputNamespace: PORTFOLIO_PROVIDER_NAMESPACE,
  publisher: PORTFOLIO_PROVIDER_PUBLISHER,
  policy: {
    origin: ORIGIN,
    path: PATH,
    method: "GET",
    authorization: "header-apikey",
    timezone: "UTC",
    format: "JSON",
    redirects: "reject",
    requestTimeoutMs: REQUEST_TIMEOUT_MS,
    acquisitionTimeoutMs: ACQUISITION_TIMEOUT_MS,
    maxResponseBytes: MAX_RESPONSE_BYTES,
    maxSymbols: MAX_SYMBOLS,
    maxConcurrency: MAX_CONCURRENCY,
    retries: 1,
  },
  dependencySources: {
    normalizedText,
    providerSymbol,
    derivePortfolioSymbols,
    cancelReader,
    readBoundedBody,
    assertBoundedJson,
    numberValue,
    instantValue,
    parseQuote,
    retryableStatus,
    statusError,
    validParameterValue,
    isJsonContentType,
    operationWithinDeadline,
    acquireQuote,
  },
  acquire: acquirePortfolioMarketProvider,
}, "portfolio-tracker@2.5.0 provider");

export const portfolioMarketProviderInternals = Object.freeze({
  derivePortfolioSymbols,
  readBoundedBody,
  assertBoundedJson,
  parseQuote,
  acquireQuote,
  acquirePortfolioMarketProvider,
});

import {
  projectMemoryRecords,
  reduceMemory,
  validateJsonSchema,
  validateMemoryRecord,
} from "../memoryKernel.ts";
import type { DomainPack } from "../domainRegistry.ts";
import type {
  EvidenceAdapterRegistration,
} from "../evidenceFabric.ts";
import type {
  PackPublicationEvaluationInput,
  TrustedPublicationEvaluatorRegistration,
} from "../publicationEvaluator.ts";
import type {
  EvidenceItem,
  EvidenceRequirement,
  JsonSchema,
  JsonValue,
  MemoryUiSchema,
  PublicationViolation,
} from "@/types/domain";
import { defineImmutableBuiltIn } from "../immutableBuiltInDefinition.ts";

export const IT_TREND_PACK_ID = "it-trend";
export const IT_TREND_PACK_VERSION = "1.0.0";
export const IT_TREND_REQUIREMENT_ID = "it-trend-top-five";
export const IT_TREND_RSS_ADAPTER_ID = "it_trend_rss";
export const IT_TREND_RSS_ADAPTER_VERSION = "it-trend-rss-v1";
export const IT_TREND_RANKING_VERSION = "it-trend-ranking-v1";
const RSS_PUBLISHER = "trusted/it-trend-pack";

type FeedDefinition = Readonly<{
  id: string;
  publisher: string;
  url: string;
  priority: number;
}>;

export const IT_TREND_FEED_CATALOG: readonly FeedDefinition[] = defineImmutableBuiltIn([
  { id: "openai-research", publisher: "OpenAI", url: "https://openai.com/news/rss.xml", priority: 300 },
  { id: "cloudflare-engineering", publisher: "Cloudflare", url: "https://blog.cloudflare.com/rss/", priority: 200 },
  { id: "github-engineering", publisher: "GitHub", url: "https://github.blog/feed/", priority: 100 },
], "it-trend@1.0.0 feed catalog");

export const IT_TREND_RSS_POLICY = defineImmutableBuiltIn({
  timeoutMs: 5_000,
  maxFeedIds: 8,
  maxResponseBytes: 512 * 1024,
  maxDecodedBytes: 512 * 1024,
  maxXmlDepth: 32,
  maxFeedItems: 64,
  maxCandidates: 40,
  maxTitleLength: 240,
  maxContentLength: 4_000,
  allowedContentTypes: Object.freeze([
    "application/rss+xml",
    "application/atom+xml",
    "application/xml",
    "text/xml",
  ]),
  redirect: "error",
  rankingVersion: IT_TREND_RANKING_VERSION,
} as const, "it-trend@1.0.0 RSS policy");

type ItTrendConfig = {
  feedIds: string[];
  includeTerms: string[];
  excludeTerms: string[];
  queryMode: "any" | "all";
  lookbackMinutes: number;
};

export type ItTrendCandidate = {
  candidateId: string;
  canonicalUrl: string;
  title: string;
  summary: string;
  publisher: string;
  publishedAt: string;
  contentHash: string;
  score: number;
  importanceReasons: string[];
  rank: number;
  rankingVersion: typeof IT_TREND_RANKING_VERSION;
};

type ParsedFeedEntry = Omit<ItTrendCandidate, "candidateId" | "contentHash" | "score" | "rank" | "rankingVersion">;

function canonicalJson(value: JsonValue): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function normalizeSpace(value: string) {
  return value.normalize("NFKC").replace(/\s+/gu, " ").trim();
}

function isXml10Char(codePoint: number) {
  return Number.isInteger(codePoint) && (
    codePoint === 0x09
    || codePoint === 0x0a
    || codePoint === 0x0d
    || (codePoint >= 0x20 && codePoint <= 0xd7ff)
    || (codePoint >= 0xe000 && codePoint <= 0xfffd)
    || (codePoint >= 0x10000 && codePoint <= 0x10ffff)
  );
}

function xmlCharReferenceCodePoint(token: string) {
  const codePoint = token[0] === "x"
    ? Number.parseInt(token.slice(1), 16)
    : Number.parseInt(token, 10);
  if (!isXml10Char(codePoint)) throw new Error("RSS_XML_CHAR_INVALID");
  return codePoint;
}

function assertXml10LiteralChars(value: string) {
  for (let offset = 0; offset < value.length;) {
    const codePoint = value.codePointAt(offset)!;
    if (!isXml10Char(codePoint)) throw new Error("RSS_XML_CHAR_INVALID");
    offset += codePoint > 0xffff ? 2 : 1;
  }
}

function decodeXmlEntities(value: string) {
  return value
    .replace(/&#(x[0-9a-f]+|[0-9]+);/gu, (_match, token: string) => String.fromCodePoint(xmlCharReferenceCodePoint(token)))
    .replace(/&(amp|lt|gt|quot|apos);/gu, (match, entity: string) => ({
      amp: "&",
      lt: "<",
      gt: ">",
      quot: "\"",
      apos: "'",
    }[entity] ?? match));
}

function decodeXmlText(value: string) {
  const decoded: string[] = [];
  let cursor = 0;
  for (const cdata of value.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>/gu)) {
    decoded.push(decodeXmlEntities(value.slice(cursor, cdata.index).replace(/<[^>]*>/gu, " ")));
    decoded.push(cdata[1]);
    cursor = cdata.index + cdata[0].length;
  }
  decoded.push(decodeXmlEntities(value.slice(cursor).replace(/<[^>]*>/gu, " ")));
  return normalizeSpace(decoded.join(""));
}

function tagText(block: string, tags: readonly string[]) {
  for (const tag of tags) {
    const match = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "iu"));
    if (match) return decodeXmlText(match[1]);
  }
  return "";
}

function atomLink(block: string) {
  const alternate = block.match(/<link\b(?=[^>]*\brel=["']alternate["'])[^>]*\bhref=["']([^"']+)["'][^>]*\/?>/iu);
  const any = block.match(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*\/?>/iu);
  return (alternate ?? any)?.[1] ?? tagText(block, ["link"]);
}

function assertXmlShape(xml: string) {
  assertXml10LiteralChars(xml);
  if (/<!DOCTYPE|<!ENTITY/iu.test(xml)) throw new Error("RSS_XML_UNSAFE");
  const name = "[A-Za-z_][A-Za-z0-9_.:-]*";
  const stack: string[] = [];
  const hasLeadingBom = xml.startsWith("\ufeff");
  const logicalDocumentStart = hasLeadingBom ? 1 : 0;
  let cursor = hasLeadingBom ? 1 : 0;
  let rootSeen = false;
  let rootClosed = false;
  let declarationSeen = false;

  function assertText(value: string, outsideRoot: boolean) {
    if (outsideRoot && !/^[\u0009\u000a\u000d\u0020]*$/u.test(value)) throw new Error("RSS_XML_MALFORMED");
    if (value.includes("]]>")) throw new Error("RSS_XML_MALFORMED");
    const remainder = value.replace(/&(amp|lt|gt|quot|apos|#(?:[0-9]+|x[0-9A-Fa-f]+));/gu, (_entity, token: string) => {
      if (!token.startsWith("#")) return "";
      xmlCharReferenceCodePoint(token.slice(1));
      return "";
    });
    if (remainder.includes("&")) throw new Error("RSS_XML_ENTITY_INVALID");
  }

  function tagEnd(start: number) {
    let quote = "";
    for (let index = start + 1; index < xml.length; index += 1) {
      const current = xml[index];
      if (quote) {
        if (current === quote) quote = "";
        else if (current === "<" || current === ">") throw new Error("RSS_XML_MALFORMED");
      } else if (current === "\"" || current === "'") quote = current;
      else if (current === "<") throw new Error("RSS_XML_MALFORMED");
      else if (current === ">") return index;
    }
    throw new Error("RSS_XML_MALFORMED");
  }

  while (cursor < xml.length) {
    const open = xml.indexOf("<", cursor);
    if (open < 0) {
      assertText(xml.slice(cursor), stack.length === 0);
      cursor = xml.length;
      break;
    }
    assertText(xml.slice(cursor, open), stack.length === 0);

    if (xml.startsWith("<!--", open)) {
      const close = xml.indexOf("-->", open + 4);
      if (close < 0 || xml.slice(open + 4, close).includes("--")) throw new Error("RSS_XML_MALFORMED");
      cursor = close + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", open)) {
      if (!stack.length) throw new Error("RSS_XML_MALFORMED");
      const close = xml.indexOf("]]>", open + 9);
      if (close < 0) throw new Error("RSS_XML_MALFORMED");
      cursor = close + 3;
      continue;
    }
    if (xml.startsWith("<?", open)) {
      const close = xml.indexOf("?>", open + 2);
      const declaration = close < 0 ? "" : xml.slice(open, close + 2);
      if (close < 0 || open !== logicalDocumentStart || declarationSeen || rootSeen || !/^<\?xml\s+version=(['"])1\.0\1(?:\s+encoding=(['"])[A-Za-z][A-Za-z0-9._-]*\2)?(?:\s+standalone=(['"])(?:yes|no)\3)?\s*\?>$/u.test(declaration)) {
        throw new Error("RSS_XML_MALFORMED");
      }
      declarationSeen = true;
      cursor = close + 2;
      continue;
    }
    if (xml.startsWith("<!", open)) throw new Error("RSS_XML_UNSAFE");

    const close = tagEnd(open);
    const token = xml.slice(open, close + 1);
    const closing = token.match(new RegExp(`^<\\/(${name})\\s*>$`, "u"));
    if (closing) {
      if (!stack.length || stack.at(-1) !== closing[1]) throw new Error("RSS_XML_MALFORMED");
      stack.pop();
      if (!stack.length) rootClosed = true;
      cursor = close + 1;
      continue;
    }

    const opening = token.match(new RegExp(`^<(${name})((?:\\s+${name}\\s*=\\s*(?:\"[^\"<>]*\"|'[^'<>]*'))*)\\s*(\\/)?\\s*>$`, "u"));
    if (!opening || rootClosed) throw new Error("RSS_XML_MALFORMED");
    const attributes = opening[2] ?? "";
    const attributeNames = new Set<string>();
    for (const attribute of attributes.matchAll(new RegExp(`\\s+(${name})\\s*=\\s*(?:\"([^\"<>]*)\"|'([^'<>]*)')`, "gu"))) {
      if (attributeNames.has(attribute[1])) throw new Error("RSS_XML_MALFORMED");
      attributeNames.add(attribute[1]);
      assertText(attribute[2] ?? attribute[3] ?? "", false);
    }
    if (!rootSeen) rootSeen = true;
    else if (!stack.length) throw new Error("RSS_XML_MALFORMED");
    if (!opening[3]) {
      stack.push(opening[1]);
      if (stack.length > IT_TREND_RSS_POLICY.maxXmlDepth) throw new Error("RSS_XML_DEPTH_EXCEEDED");
    } else if (!stack.length) rootClosed = true;
    cursor = close + 1;
  }
  if (!rootSeen || !rootClosed || stack.length) throw new Error("RSS_XML_MALFORMED");
}

export function canonicalizeItTrendUrl(raw: string, feedUrl: string) {
  const url = new URL(raw, feedUrl);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("RSS_ENTRY_URL_INVALID");
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(?:utm_.+|fbclid|gclid)$/iu.test(key)) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  url.hostname = url.hostname.toLowerCase();
  url.pathname = url.pathname.replace(/\/{2,}/gu, "/").replace(/\/$/u, "") || "/";
  return url.toString();
}

export function parseItTrendFeed(xml: string, feed: FeedDefinition): ParsedFeedEntry[] {
  assertXmlShape(xml);
  const blocks = [
    ...[...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/giu)].map((match) => match[1]),
    ...[...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/giu)].map((match) => match[1]),
  ];
  if (blocks.length > IT_TREND_RSS_POLICY.maxFeedItems) throw new Error("RSS_ITEM_LIMIT_EXCEEDED");
  return blocks.map((block) => {
    const title = tagText(block, ["title"]);
    const summary = tagText(block, ["description", "summary", "content", "content:encoded"]);
    const publishedAtRaw = tagText(block, ["pubDate", "published", "updated", "dc:date"]);
    const publishedMs = Date.parse(publishedAtRaw);
    if (!title || title.length > IT_TREND_RSS_POLICY.maxTitleLength) throw new Error("RSS_TITLE_INVALID");
    if (!summary || summary.length > IT_TREND_RSS_POLICY.maxContentLength) throw new Error("RSS_CONTENT_INVALID");
    if (!Number.isFinite(publishedMs)) throw new Error("RSS_PUBLISHED_AT_INVALID");
    return {
      canonicalUrl: canonicalizeItTrendUrl(atomLink(block), feed.url),
      title,
      summary,
      publisher: feed.publisher,
      publishedAt: new Date(publishedMs).toISOString(),
      importanceReasons: [`catalog-priority:${feed.priority}`],
    };
  });
}

function selectedByQuery(entry: ParsedFeedEntry, config: ItTrendConfig) {
  const haystack = `${entry.title}\n${entry.summary}`.toLocaleLowerCase("en-US");
  const includes = config.includeTerms.map((term) => haystack.includes(term.toLocaleLowerCase("en-US")));
  if (includes.length && (config.queryMode === "all" ? includes.some((item) => !item) : includes.every((item) => !item))) return false;
  return !config.excludeTerms.some((term) => haystack.includes(term.toLocaleLowerCase("en-US")));
}

function scoreCandidate(entry: ParsedFeedEntry, config: ItTrendConfig, capturedAt: string) {
  const ageMinutes = Math.max(0, Math.floor((Date.parse(capturedAt) - Date.parse(entry.publishedAt)) / 60_000));
  const recency = Math.max(0, 10_000 - Math.min(ageMinutes, 10_000));
  const title = entry.title.toLocaleLowerCase("en-US");
  const termWeight = config.includeTerms.reduce((score, term) => score + (title.includes(term.toLocaleLowerCase("en-US")) ? 500 : 0), 0);
  const priority = Number(entry.importanceReasons[0]?.split(":").at(-1) ?? 0);
  return Math.min(20_000, recency + termWeight + (Number.isInteger(priority) ? priority : 0));
}

function evidenceFreshness(
  capturedAt: string,
  publishedAt: string,
  maxAgeMinutes: number | undefined,
): EvidenceItem["freshness"] {
  const ageMs = Date.parse(capturedAt) - Date.parse(publishedAt);
  if (!Number.isFinite(ageMs) || typeof maxAgeMinutes !== "number" || !Number.isInteger(maxAgeMinutes) || maxAgeMinutes < 0) return "unknown";
  return ageMs <= maxAgeMinutes * 60_000 ? "fresh" : "stale";
}

export function rankItTrendCandidates(candidates: ItTrendCandidate[]) {
  return [...candidates]
    .sort((left, right) => right.score - left.score
      || right.publishedAt.localeCompare(left.publishedAt, "en")
      || left.canonicalUrl.localeCompare(right.canonicalUrl, "en")
      || left.contentHash.localeCompare(right.contentHash, "en")
      || left.candidateId.localeCompare(right.candidateId, "en"))
    .map((candidate, index) => ({ ...candidate, rank: index + 1 }));
}

async function normalizeCandidates(entries: ParsedFeedEntry[], config: ItTrendConfig, capturedAt: string) {
  const candidates: Array<{ candidate: ItTrendCandidate; mirrorKey: string }> = [];
  for (const entry of entries) {
    if (!selectedByQuery(entry, config)) continue;
    const ageMinutes = (Date.parse(capturedAt) - Date.parse(entry.publishedAt)) / 60_000;
    if (ageMinutes < -5 || ageMinutes > config.lookbackMinutes) continue;
    const normalizedTitle = normalizeSpace(entry.title).toLocaleLowerCase("en-US");
    const normalizedContent = normalizeSpace(entry.summary).toLocaleLowerCase("en-US");
    const contentHash = await sha256(canonicalJson({
      canonicalUrl: entry.canonicalUrl,
      title: normalizedTitle,
      content: normalizedContent,
      publisher: entry.publisher,
      publishedAt: entry.publishedAt,
    }));
    const candidate: ItTrendCandidate = {
      ...entry,
      candidateId: `trend-${contentHash.slice(0, 24)}`,
      contentHash,
      score: scoreCandidate(entry, config, capturedAt),
      importanceReasons: [
        ...entry.importanceReasons,
        `recency-minute:${Math.max(0, Math.floor((Date.parse(capturedAt) - Date.parse(entry.publishedAt)) / 60_000))}`,
        ...config.includeTerms
          .filter((term) => entry.title.toLocaleLowerCase("en-US").includes(term.toLocaleLowerCase("en-US")))
          .map((term) => `title-term:${term.toLocaleLowerCase("en-US")}`),
      ],
      rank: 0,
      rankingVersion: IT_TREND_RANKING_VERSION,
    };
    candidates.push({ candidate, mirrorKey: `${normalizedTitle}\u0000${normalizedContent}` });
  }
  const ranked = rankItTrendCandidates(candidates.map((item) => item.candidate));
  const mirrorKeys = new Map(candidates.map((item) => [item.candidate.candidateId, item.mirrorKey]));
  const seenUrls = new Set<string>();
  const seenMirrors = new Set<string>();
  return ranked.filter((candidate) => {
    const mirror = mirrorKeys.get(candidate.candidateId)!;
    if (seenUrls.has(candidate.canonicalUrl) || seenMirrors.has(mirror)) return false;
    seenUrls.add(candidate.canonicalUrl);
    seenMirrors.add(mirror);
    return true;
  }).slice(0, IT_TREND_RSS_POLICY.maxCandidates).map((candidate, index) => ({ ...candidate, rank: index + 1 }));
}

function assertFeedCatalog() {
  const ids = new Set<string>();
  for (const feed of IT_TREND_FEED_CATALOG) {
    const url = new URL(feed.url);
    if (ids.has(feed.id) || !/^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/u.test(feed.id)
      || url.protocol !== "https:" || url.username || url.password || url.hash || url.port
      || url.hostname === "localhost" || /^[0-9.:[\]]+$/u.test(url.hostname)
      || !Number.isInteger(feed.priority) || feed.priority < 0 || feed.priority > 1_000) {
      throw new Error("RSS_FEED_CATALOG_INVALID");
    }
    ids.add(feed.id);
  }
}

function normalizeItTrendConfig(requirement: EvidenceRequirement): ItTrendConfig {
  const config = requirement.config ?? {};
  return {
    feedIds: Array.isArray(config.feedIds) ? config.feedIds.filter((item): item is string => typeof item === "string") : [],
    includeTerms: Array.isArray(config.includeTerms) ? config.includeTerms.filter((item): item is string => typeof item === "string") : [],
    excludeTerms: Array.isArray(config.excludeTerms) ? config.excludeTerms.filter((item): item is string => typeof item === "string") : [],
    queryMode: config.queryMode === "all" ? "all" : "any",
    lookbackMinutes: typeof config.lookbackMinutes === "number" ? config.lookbackMinutes : 1_440,
  };
}

function validateItTrendConfig(config: Record<string, JsonValue>) {
  assertFeedCatalog();
  const feedIds = Array.isArray(config.feedIds) ? config.feedIds : [];
  const known = new Set(IT_TREND_FEED_CATALOG.map((feed) => feed.id));
  const issues: string[] = [];
  if (new Set(feedIds).size !== feedIds.length) issues.push("feedIds must not contain duplicates");
  if (feedIds.some((item) => typeof item !== "string" || !known.has(item))) issues.push("feedIds must reference only the trusted Pack catalog");
  return issues;
}

function stableFetchError(error: unknown) {
  if (error instanceof Error) {
    if (error.name === "AbortError") return "RSS_FETCH_TIMEOUT";
    if (/RATE_LIMIT/u.test(error.message)) return "RSS_RATE_LIMITED";
    if (/^RSS_HTTP_5/u.test(error.message)) return "RSS_PROVIDER_UNAVAILABLE";
    if (/^RSS_HTTP_4/u.test(error.message)) return "RSS_REQUEST_REJECTED";
    if (/CONTENT_TYPE/u.test(error.message)) return "RSS_CONTENT_TYPE_INVALID";
    if (/TOO_LARGE/u.test(error.message)) return "RSS_RESPONSE_TOO_LARGE";
    if (/^RSS_/u.test(error.message)) return error.message.slice(0, 80);
  }
  return "RSS_FETCH_FAILED";
}

async function fetchFeed(feed: FeedDefinition) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), IT_TREND_RSS_POLICY.timeoutMs);
  try {
    const response = await fetch(feed.url, {
      method: "GET",
      headers: { accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9" },
      redirect: "error",
      signal: controller.signal,
    });
    if (response.status === 429) throw new Error("RSS_RATE_LIMITED");
    if (!response.ok) throw new Error(`RSS_HTTP_${response.status}`);
    const contentType = (response.headers.get("content-type") ?? "").split(";", 1)[0].trim().toLowerCase();
    if (!IT_TREND_RSS_POLICY.allowedContentTypes.includes(contentType as never)) throw new Error("RSS_CONTENT_TYPE_INVALID");
    const declared = Number(response.headers.get("content-length") ?? 0);
    if (Number.isFinite(declared) && declared > IT_TREND_RSS_POLICY.maxResponseBytes) throw new Error("RSS_RESPONSE_TOO_LARGE");
    const reader = response.body?.getReader();
    if (!reader) throw new Error("RSS_RESPONSE_BODY_MISSING");
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > IT_TREND_RSS_POLICY.maxResponseBytes) {
        await reader.cancel();
        throw new Error("RSS_RESPONSE_TOO_LARGE");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    chunks.forEach((chunk) => { bytes.set(chunk, offset); offset += chunk.byteLength; });
    const xml = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (xml.length > IT_TREND_RSS_POLICY.maxDecodedBytes) throw new Error("RSS_DECODED_TOO_LARGE");
    return parseItTrendFeed(xml, feed);
  } finally {
    clearTimeout(timer);
  }
}

async function collectItTrendRss(
  requirement: EvidenceRequirement,
  _variables: Record<string, string>,
  capturedAt: string,
): Promise<EvidenceItem[]> {
  const config = normalizeItTrendConfig(requirement);
  assertFeedCatalog();
  const catalog = new Map(IT_TREND_FEED_CATALOG.map((feed) => [feed.id, feed]));
  const entries: ParsedFeedEntry[] = [];
  const failures: EvidenceItem[] = [];
  for (const feedId of config.feedIds) {
    const feed = catalog.get(feedId)!;
    try {
      entries.push(...await fetchFeed(feed));
    } catch (error) {
      failures.push({
        id: `${requirement.id}:feed:${feed.id}:failed`,
        requirementId: requirement.id,
        sourceType: "rss_feed",
        title: `${feed.publisher} RSS unavailable`,
        value: null,
        sourceRef: feed.url,
        sourceUrl: feed.url,
        publisher: RSS_PUBLISHER,
        trustTier: requirement.trustTier,
        freshness: "unknown",
        fetchStatus: "failed",
        errorCode: stableFetchError(error),
        capturedAt,
      });
    }
  }
  const ranked = await normalizeCandidates(entries, config, capturedAt);
  if (ranked.length < 5) {
    return [{
      id: `${requirement.id}:candidates:missing`,
      requirementId: requirement.id,
      sourceType: "rss_collection",
      title: "Five fresh RSS candidates are unavailable",
      value: {
        availableCandidates: ranked.length,
        feedFailureCodes: failures.map((item) => item.errorCode ?? "RSS_FETCH_FAILED").sort(),
      },
      sourceRef: "pack-catalog:it-trend-rss-v1",
      publisher: RSS_PUBLISHER,
      trustTier: requirement.trustTier,
      freshness: "unknown",
      fetchStatus: "missing",
      errorCode: "IT_TREND_CANDIDATES_INSUFFICIENT",
      capturedAt,
    }];
  }
  return [
    ...ranked.slice(0, 5).map((candidate) => ({
      id: `${requirement.id}:${candidate.candidateId}`,
      requirementId: requirement.id,
      sourceType: "rss_item",
      title: candidate.title,
      value: candidate as unknown as JsonValue,
      sourceRef: candidate.canonicalUrl,
      sourceUrl: candidate.canonicalUrl,
      publisher: candidate.publisher,
      publishedAt: candidate.publishedAt,
      contentHash: candidate.contentHash,
      trustTier: requirement.trustTier,
      freshness: evidenceFreshness(capturedAt, candidate.publishedAt, requirement.maxAgeMinutes),
      fetchStatus: "succeeded" as const,
      capturedAt,
    })),
    ...failures.sort((left, right) => left.id.localeCompare(right.id, "en")),
  ];
}

const configSchema: JsonSchema = {
  type: "object",
  required: ["feedIds", "lookbackMinutes", "queryMode"],
  properties: {
    feedIds: { type: "array", minItems: 1, maxItems: 8, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 80 } },
    includeTerms: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 80 } },
    excludeTerms: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 80 } },
    queryMode: { type: "string", enum: ["any", "all"] },
    lookbackMinutes: { type: "integer", minimum: 60, maximum: 43_200 },
  },
  additionalProperties: false,
};

const outputSchema: JsonSchema = {
  type: "array",
  maxItems: 50,
  items: { type: "object" },
};

export const itTrendRssAdapter: EvidenceAdapterRegistration = defineImmutableBuiltIn({
  id: IT_TREND_RSS_ADAPTER_ID,
  version: IT_TREND_RSS_ADAPTER_VERSION,
  defaultVersion: IT_TREND_RSS_ADAPTER_VERSION,
  configSchema,
  outputSchema,
  trustPolicy: {
    description: "Trusted Pack-owned RSS collector restricted to a fixed HTTPS feed catalog.",
    allowedTrustTiers: ["trusted" as const],
    networkAccess: "public_http" as const,
    codePolicy: "trusted_server_only" as const,
  },
  inputAuthority: { kind: "public_resource" as const },
  policy: {
    feedCatalog: IT_TREND_FEED_CATALOG,
    boundaries: IT_TREND_RSS_POLICY,
    publisher: RSS_PUBLISHER,
  } as unknown as JsonValue,
  handler: collectItTrendRss,
  validateConfig: validateItTrendConfig,
  dependencySources: {
    canonicalJson,
    sha256,
    normalizeSpace,
    isXml10Char,
    xmlCharReferenceCodePoint,
    assertXml10LiteralChars,
    decodeXmlEntities,
    decodeXmlText,
    tagText,
    atomLink,
    assertXmlShape,
    assertFeedCatalog,
    canonicalizeItTrendUrl,
    parseItTrendFeed,
    selectedByQuery,
    scoreCandidate,
    evidenceFreshness,
    rankItTrendCandidates,
    normalizeCandidates,
    normalizeItTrendConfig,
    stableFetchError,
    fetchFeed,
  },
}, "it-trend@1.0.0 adapter");

function objectValue(value: JsonValue): Record<string, JsonValue> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}

function candidateFromEvidence(item: EvidenceItem): ItTrendCandidate | undefined {
  const value = objectValue(item.value);
  if (!value) return undefined;
  if (typeof value.candidateId !== "string" || typeof value.canonicalUrl !== "string"
    || typeof value.title !== "string" || typeof value.summary !== "string"
    || typeof value.publisher !== "string" || typeof value.publishedAt !== "string"
    || typeof value.contentHash !== "string" || typeof value.score !== "number"
    || !Array.isArray(value.importanceReasons) || value.importanceReasons.some((item) => typeof item !== "string")
    || !Number.isInteger(value.rank) || value.rankingVersion !== IT_TREND_RANKING_VERSION) return undefined;
  return value as unknown as ItTrendCandidate;
}

function exactPackRefMatches(input: PackPublicationEvaluationInput) {
  const ref = input.previousArtifact?.packRef;
  return Boolean(ref
    && ref.id === IT_TREND_PACK_ID
    && ref.version === IT_TREND_PACK_VERSION
    && ref.contractVersion === itTrendPack.manifest.contractVersion
    && ref.implementationDigest === itTrendPack.manifest.implementationDigest
    && Boolean(input.previousArtifact?.evidenceItems.length)
    && input.previousArtifact?.publicationOutcome === "pass");
}

function previousEvidenceByUrl(input: PackPublicationEvaluationInput) {
  if (!exactPackRefMatches(input)) return new Map<string, { rank: number; evidenceId: string; contentHash: string }>();
  const data = objectValue(input.previousArtifact!.domainData);
  if (data?.contractVersion !== "it-trend-report-v1" || !Array.isArray(data.topTrends)) return new Map();
  const evidence = new Map(input.previousArtifact!.evidenceItems.map((item) => [item.id, item]));
  return new Map(data.topTrends.flatMap((item) => {
    const row = objectValue(item);
    const evidenceId = typeof row?.evidenceId === "string" ? row.evidenceId : undefined;
    const canonicalUrl = typeof row?.canonicalUrl === "string" ? row.canonicalUrl : undefined;
    const rank = typeof row?.rank === "number" && Number.isInteger(row.rank) ? row.rank : undefined;
    const pinned = evidenceId ? evidence.get(evidenceId) : undefined;
    return canonicalUrl && evidenceId && rank && pinned?.contentHash
      ? [[canonicalUrl, { rank, evidenceId, contentHash: pinned.contentHash }] as const]
      : [];
  }));
}

function violation(
  code: string,
  message: string,
  evidenceItemIds: string[],
  details?: Record<string, JsonValue>,
): PublicationViolation {
  return {
    code,
    message,
    resultPaths: ["/domainData/topTrends"],
    requirementIds: [IT_TREND_REQUIREMENT_ID],
    evidenceItemIds: [...new Set(evidenceItemIds)].sort((a, b) => a.localeCompare(b, "en")),
    ...(details ? { details } : {}),
  };
}

function evaluateItTrendPublication(input: PackPublicationEvaluationInput) {
  const expectedRef = input.evidenceAdapterRefs?.find((ref) => (
    ref.adapterId === IT_TREND_RSS_ADAPTER_ID && ref.version === IT_TREND_RSS_ADAPTER_VERSION
  ));
  const exact = input.evidenceItems.filter((item) => item.requirementId === IT_TREND_REQUIREMENT_ID
    && item.fetchStatus === "succeeded"
    && item.freshness === "fresh"
    && expectedRef !== undefined
    && item.adapterRef?.adapterId === expectedRef.adapterId
    && item.adapterRef.version === expectedRef.version
    && item.adapterRef.implementationDigest === expectedRef.implementationDigest);
  const candidateBindings = exact.map((item) => {
    const candidate = candidateFromEvidence(item);
    return {
      item,
      candidate,
      exact: Boolean(candidate
        && candidate.contentHash === item.contentHash
        && candidate.canonicalUrl === item.sourceRef
        && candidate.publisher === item.publisher
        && candidate.publishedAt === item.publishedAt),
    };
  });
  const invalidBindings = candidateBindings.filter((binding) => !binding.exact);
  if (invalidBindings.length > 0) {
    return {
      outcome: "blocked" as const,
      violations: [violation(
        "IT_EVIDENCE_CANDIDATE_MISMATCH",
        "Each trusted RSS candidate must exactly match its pinned evidence URL, hash, publisher, and publication time.",
        invalidBindings.map(({ item }) => item.id),
      )],
    };
  }
  const candidates = candidateBindings.map(({ item, candidate }) => ({
    item,
    candidate: candidate!,
  }));
  if (candidates.length < 5) {
    return {
      outcome: "data_insufficient" as const,
      violations: [violation(
        "IT_TOP5_COUNT_INVALID",
        "Five exact fresh RSS candidates are required for normal publication.",
        exact.map((item) => item.id),
        { required: 5, available: candidates.length },
      )],
    };
  }
  if (input.previousArtifact && !exactPackRefMatches(input)) {
    return {
      outcome: "blocked" as const,
      violations: [violation(
        "IT_PREVIOUS_PACK_REF_MISMATCH",
        "Previous-run comparison requires the exact pinned four-field IT Trend Pack identity and evidence lineage.",
        input.previousArtifact.evidenceItems.map((item) => item.id),
      )],
    };
  }
  const expected = rankItTrendCandidates(candidates.map(({ candidate }) => candidate)).slice(0, 5);
  const domainData = objectValue(input.result.domainData);
  const topTrends = domainData && Array.isArray(domainData.topTrends) ? domainData.topTrends : [];
  const previous = previousEvidenceByUrl(input);
  const baselineState = !input.previousArtifact
    ? "none"
    : exactPackRefMatches(input) && objectValue(input.previousArtifact.domainData)?.contractVersion === "it-trend-report-v1"
      ? "available"
      : "incompatible";
  const expectedRows = expected.map((candidate, index) => {
    const item = candidates.find((entry) => entry.candidate.candidateId === candidate.candidateId)!.item;
    const prior = previous.get(candidate.canonicalUrl);
    const novelty = !prior ? "new" : prior.contentHash === candidate.contentHash ? "continuing" : "updated";
    return {
      rank: index + 1,
      evidenceId: item.id,
      title: candidate.title,
      publisher: item.publisher!,
      publishedAt: item.publishedAt!,
      canonicalUrl: candidate.canonicalUrl,
      importanceScore: candidate.score,
      importanceReasons: candidate.importanceReasons,
      novelty,
      previousRank: prior?.rank ?? null,
      rankDelta: prior ? prior.rank - (index + 1) : null,
      summary: candidate.summary,
    };
  });
  const currentUrls = new Set(expectedRows.map((row) => row.canonicalUrl));
  const expectedComparison = {
    newEvidenceIds: expectedRows.filter((row) => row.novelty === "new").map((row) => row.evidenceId),
    updatedEvidenceIds: expectedRows.filter((row) => row.novelty === "updated").map((row) => row.evidenceId),
    continuingEvidenceIds: expectedRows.filter((row) => row.novelty === "continuing").map((row) => row.evidenceId),
    droppedEvidenceIds: [...previous.entries()]
      .filter(([url]) => !currentUrls.has(url))
      .map(([, value]) => value.evidenceId)
      .sort((a, b) => a.localeCompare(b, "en")),
  };
  const resultComparison = domainData ? domainData.comparison : undefined;
  const linkedEvidence = new Set(input.result.claims.flatMap((claim) => claim.evidenceIds));
  const expectedEvidenceIds = expectedRows.map((row) => row.evidenceId);
  const exactResult = canonicalJson(topTrends as JsonValue) === canonicalJson(expectedRows as unknown as JsonValue)
    && canonicalJson((resultComparison ?? null) as JsonValue) === canonicalJson(expectedComparison as unknown as JsonValue)
    && domainData?.contractVersion === "it-trend-report-v1"
    && domainData.rankingPolicyVersion === IT_TREND_RANKING_VERSION
    && domainData.capturedAt === exact[0]?.capturedAt
    && canonicalJson((domainData.baseline ?? null) as JsonValue) === canonicalJson({
      state: baselineState,
      previousResultArtifactId: input.previousArtifact?.id ?? null,
    });
  const fullyLinked = expectedEvidenceIds.every((id) => {
    const item = candidates.find((entry) => entry.item.id === id)!.item;
    const sources = input.result.sources.filter((source) => source.evidenceId === id);
    return linkedEvidence.has(id)
      && sources.length === 1
      && sources[0].publisher === item.publisher
      && sources[0].publishedAt === item.publishedAt
      && sources[0].contentHash === item.contentHash
      && sources[0].sourceRef === item.sourceRef;
  });
  if (!exactResult || !fullyLinked) {
    return {
      outcome: "blocked" as const,
      violations: [violation(
        exactResult ? "IT_TOP5_CITATION_MISSING" : "IT_TOP5_ORDER_MISMATCH",
        "The published Top 5 must exactly match the deterministic pinned ranking and source linkage.",
        expectedEvidenceIds,
        { exactOrder: exactResult, fullyLinked },
      )],
    };
  }
  return { outcome: "pass" as const, violations: [] };
}

export const itTrendPublicationEvaluator: TrustedPublicationEvaluatorRegistration = defineImmutableBuiltIn({
  id: "it-trend-publication-quality",
  version: "1.0.0",
  implementationDigest: "sha256:0cbfd10ed48f5fdfb581fb2ac90ab5782feefee151641f364c2965375e5499fc",
  evaluate: evaluateItTrendPublication,
}, "it-trend@1.0.0 evaluator");

const trendValueSchema: JsonSchema = {
  type: "object",
  required: ["rank", "evidenceId", "title", "publisher", "publishedAt", "canonicalUrl", "importanceScore", "importanceReasons", "novelty", "previousRank", "rankDelta", "summary"],
  properties: {
    rank: { type: "integer", minimum: 1, maximum: 5 },
    evidenceId: { type: "string", minLength: 1, maxLength: 160 },
    title: { type: "string", minLength: 1, maxLength: 240 },
    publisher: { type: "string", minLength: 1, maxLength: 160 },
    publishedAt: { type: "string", minLength: 20, maxLength: 40 },
    canonicalUrl: { type: "string", pattern: "^https://" },
    importanceScore: { type: "integer", minimum: 0, maximum: 20_000 },
    importanceReasons: { type: "array", minItems: 1, maxItems: 24, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 120 } },
    novelty: { type: "string", enum: ["new", "updated", "continuing"] },
    previousRank: { type: ["null", "integer"], minimum: 1, maximum: 5 },
    rankDelta: { type: ["null", "integer"], minimum: -4, maximum: 4 },
    summary: { type: "string", minLength: 1, maxLength: 4_000 },
  },
  additionalProperties: false,
};

export const itTrendReportSchema: JsonSchema = defineImmutableBuiltIn({
  title: "IT Trend Top 5",
  type: "object",
  required: ["contractVersion", "rankingPolicyVersion", "capturedAt", "baseline", "topTrends", "comparison"],
  properties: {
    contractVersion: { type: "string", const: "it-trend-report-v1" },
    rankingPolicyVersion: { type: "string", const: IT_TREND_RANKING_VERSION },
    capturedAt: { type: "string", minLength: 20, maxLength: 40 },
    baseline: {
      type: "object",
      required: ["state", "previousResultArtifactId"],
      properties: {
        state: { type: "string", enum: ["none", "available", "incompatible"] },
        previousResultArtifactId: { type: ["null", "string"], minLength: 1, maxLength: 160 },
      },
      additionalProperties: false,
    },
    topTrends: { type: "array", minItems: 5, maxItems: 5, items: trendValueSchema },
    comparison: {
      type: "object",
      required: ["newEvidenceIds", "updatedEvidenceIds", "continuingEvidenceIds", "droppedEvidenceIds"],
      properties: {
        newEvidenceIds: { type: "array", maxItems: 5, uniqueItems: true, items: { type: "string" } },
        updatedEvidenceIds: { type: "array", maxItems: 5, uniqueItems: true, items: { type: "string" } },
        continuingEvidenceIds: { type: "array", maxItems: 5, uniqueItems: true, items: { type: "string" } },
        droppedEvidenceIds: { type: "array", maxItems: 5, uniqueItems: true, items: { type: "string" } },
      },
      additionalProperties: false,
    },
  },
  additionalProperties: false,
}, "it-trend@1.0.0 report schema");

const memorySchema: JsonSchema = {
  type: "object",
  required: ["namespace", "recordType", "label", "value"],
  properties: {
    namespace: { type: "string", const: "it-trend" },
    recordType: { type: "string", const: "tracking" },
    key: { type: "string" },
    label: { type: "string", minLength: 1, maxLength: 160 },
    value: {
      type: "object",
      required: ["candidateId", "title", "disposition"],
      properties: {
        candidateId: { type: "string", pattern: "^trend-[a-f0-9]{24}$" },
        title: { type: "string", minLength: 1, maxLength: 240 },
        disposition: { type: "string", enum: ["track", "dismiss"] },
        note: { type: "string", maxLength: 1_000 },
      },
      additionalProperties: false,
    },
  },
  additionalProperties: false,
};

const feedbackInputSchema: JsonSchema = memorySchema.properties!.value!;
const memoryUiSchema: MemoryUiSchema = {
  contractVersion: "1.0",
  title: "Tracked IT trends",
  description: "Tracking changes are proposed and require explicit approval.",
  recordViews: [{
    id: "tracked-trends",
    title: "Tracked trends",
    selector: { namespace: "it-trend", recordType: "tracking" },
    columns: [
      { id: "title", label: "Trend", path: "/value/title" },
      { id: "disposition", label: "Disposition", path: "/value/disposition" },
      { id: "note", label: "Note", path: "/value/note" },
    ],
  }],
  actions: [{
    id: "track-trend",
    title: "Track or dismiss a trend",
    submitLabel: "Preview memory change",
    inputSchema: feedbackInputSchema,
    fields: [
      { id: "candidate", label: "Candidate ID", path: "/candidateId", control: "text", required: true },
      { id: "title", label: "Trend title", path: "/title", control: "text", required: true },
      { id: "disposition", label: "Disposition", path: "/disposition", control: "select", required: true, options: [{ label: "Track", value: "track" }, { label: "Dismiss", value: "dismiss" }] },
      { id: "note", label: "Note", path: "/note", control: "textarea" },
    ],
  }],
};

const evidenceRequirement: EvidenceRequirement = Object.freeze({
  id: IT_TREND_REQUIREMENT_ID,
  adapterId: IT_TREND_RSS_ADAPTER_ID,
  adapterVersion: IT_TREND_RSS_ADAPTER_VERSION,
  title: "Fresh trusted RSS candidates for deterministic Top 5",
  required: true,
  trustTier: "trusted",
  maxAgeMinutes: 1_440,
  config: {
    feedIds: IT_TREND_FEED_CATALOG.map((feed) => feed.id),
    includeTerms: [],
    excludeTerms: [],
    queryMode: "any",
    lookbackMinutes: 1_440,
  },
});

export const itTrendPack: DomainPack = defineImmutableBuiltIn({
  id: IT_TREND_PACK_ID,
  name: "IT Trend Top 5",
  description: "Deterministic, source-linked Top 5 trends from a trusted fixed RSS catalog.",
  kind: "predefined",
  manifest: {
    id: IT_TREND_PACK_ID,
    version: IT_TREND_PACK_VERSION,
    contractVersion: "1.0",
    implementationDigest: "sha256:a4626c39413b07000f61c6a3d5d0b01b7a921fe5e076b223c4c642d185732267",
    capabilities: ["validator", "reducer", "projector", "input_adapter", "report_schema", "feedback_adapter", "evaluator"],
  },
  memorySchema,
  reportSchema: itTrendReportSchema,
  promptFragment: "Explain only the five server-ranked pinned RSS items. Preserve their exact evidence IDs and order, distinguish source facts from inference, and emit the exact report schema without inventing, omitting, or re-ranking a trend.",
  feedbackInputSchema,
  memoryUiSchema,
  scheduleTemplates: [{
    id: "weekday-morning",
    version: "1.0.0",
    label: "평일 아침 IT 동향",
    description: "평일 아침마다 최신 IT 동향 Top 5 리포트를 생성합니다.",
    scheduleTriggers: [{
      label: "평일 아침 브리핑",
      scheduleKind: "weekdays",
      weekdays: [1, 2, 3, 4, 5],
      time: "08:00",
      timezone: "Asia/Seoul",
      holidayPolicy: "run",
      holidays: [],
      missedRunPolicy: "run_once",
      contextVariables: { reportWindow: "weekday_morning" },
    }],
  }, {
    id: "weekly-monday",
    version: "1.0.0",
    label: "월요일 주간 IT 동향",
    description: "매주 월요일에 지난 주의 핵심 IT 동향을 정리합니다.",
    scheduleTriggers: [{
      label: "주간 동향 브리핑",
      scheduleKind: "weekly",
      weekdays: [1],
      time: "09:00",
      timezone: "Asia/Seoul",
      holidayPolicy: "run",
      holidays: [],
      missedRunPolicy: "run_once",
      contextVariables: { reportWindow: "previous_week" },
    }],
  }],
  dataRequirements: ["Five fresh exact RSS candidates", "Pinned source linkage", "Deterministic previous-run comparison"],
  evidenceRequirements: [evidenceRequirement],
  evidenceQualityPolicy: {
    contractVersion: "1.0",
    policyVersion: "it-trend-quality-v1",
    defaultMaxAgeMinutes: 1_440,
    actions: {
      missingRequired: "data_insufficient",
      failedRequired: "data_insufficient",
      staleRequired: "data_insufficient",
      unknownFreshness: "data_insufficient",
      adapterRefMismatch: "fail",
    },
  },
  declarativePublicationPolicy: {
    contractVersion: "1.0",
    policyVersion: "it-trend-publication-v1",
    minimumCitationCoverage: 1,
    maximumStaleEvidenceCount: 0,
    staleEvidenceOverflowOutcome: "data_insufficient",
    maximumUnknownEvidenceCount: 0,
    unknownEvidenceOverflowOutcome: "data_insufficient",
    minimumClaimCount: 5,
    maximumClaimCount: 20,
    requiredSections: [{ pointer: "/domainData/topTrends", operator: "min_items", minItems: 5 }],
  },
  validateRecord: validateMemoryRecord,
  reduceMemory,
  projectMemory: projectMemoryRecords,
  feedbackAdapter({ feedback }) {
    if (feedback.mode !== "structured" || !feedback.input || typeof feedback.input !== "object" || Array.isArray(feedback.input)) {
      throw new Error("IT Trend feedback must use the structured tracking contract.");
    }
    const issues = validateJsonSchema(feedback.input, feedbackInputSchema);
    if (issues.length) throw new Error(issues.map((issue) => `${issue.path || "/"}: ${issue.message}`).join("\n"));
    const input = feedback.input as Record<string, JsonValue>;
    return {
      normalizedFeedback: { mode: "structured", adapter: "it-trend@1.0.0", input },
      operations: [{
        operation: "create" as const,
        namespace: "it-trend",
        recordType: "tracking",
        key: `tracking-${String(input.candidateId)}`,
        label: String(input.title),
        value: structuredClone(input) as unknown as JsonValue,
        managementState: "tracking" as const,
        priority: 60,
        tags: ["it-trend"],
      }],
    };
  },
  evidenceAdapters: [itTrendRssAdapter],
  publicationEvaluator: itTrendPublicationEvaluator,
}, "it-trend@1.0.0");

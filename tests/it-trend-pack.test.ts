import assert from "node:assert/strict";
import test from "node:test";
import {
  collectEvidence,
  resolveEvidenceAdapterRefs,
  validateEvidenceRequirements,
} from "../lib/evidenceFabric.ts";
import {
  IT_TREND_PACK_ID,
  IT_TREND_FEED_CATALOG,
  IT_TREND_RANKING_VERSION,
  IT_TREND_REQUIREMENT_ID,
  canonicalizeItTrendUrl,
  itTrendReportSchema,
  parseItTrendFeed,
  rankItTrendCandidates,
  type ItTrendCandidate,
} from "../lib/domainPacks/itTrend.ts";
import { listDomainPacks, resolveDomainPack } from "../lib/domainRegistry.ts";
import { evaluatePublication } from "../lib/publicationEvaluator.ts";
import { evaluateEvidenceQuality } from "../lib/evidenceQuality.ts";
import { projectReportData } from "../lib/reportProjection.ts";
import { projectStructuredResultSources } from "../lib/resultIntegrity.ts";
import { validateJsonSchema } from "../lib/memoryKernel.ts";
import { collectExecutionInput } from "../lib/server/inputAdapters.ts";
import { automationFixture } from "./fixtures.ts";
import type { ModelStructuredResult, StructuredResult } from "../types/automation.ts";
import type { EvidenceItem, EvidenceQualityDecision, JsonValue } from "../types/domain.ts";

const capturedAt = "2026-07-30T00:00:00.000Z";

function rssFixture(count = 6, baseCapturedAt = capturedAt) {
  return `<?xml version="1.0"?><rss><channel>${Array.from({ length: count }, (_, index) => `
    <item>
      <title>Trend ${index + 1}</title>
      <link>https://example.com/trends/${index + 1}?utm_source=test</link>
      <description>Deterministic summary ${index + 1}</description>
      <pubDate>${new Date(Date.parse(baseCapturedAt) - index * 60_000).toUTCString()}</pubDate>
    </item>`).join("")}</channel></rss>`;
}

function feedSpecificRssFixture(feedId: string, count = 2) {
  return `<?xml version="1.0"?><rss><channel>${Array.from({ length: count }, (_, index) => `
    <item>
      <title>${feedId} trend ${index + 1}</title>
      <link>https://example.com/${feedId}/${index + 1}?utm_source=untrusted</link>
      <description>${feedId} deterministic summary ${index + 1}</description>
      <author>Caller Controlled Publisher</author>
      <pubDate>${new Date(Date.parse(capturedAt) - index * 60_000).toUTCString()}</pubDate>
    </item>`).join("")}</channel></rss>`;
}

function mockResponse(body: string, options: { status?: number; contentType?: string; contentLength?: number } = {}) {
  const bytes = new TextEncoder().encode(body);
  return new Response(bytes, {
    status: options.status ?? 200,
    headers: {
      "content-type": options.contentType ?? "application/rss+xml",
      "content-length": String(options.contentLength ?? bytes.byteLength),
    },
  });
}

function packRequirement() {
  return resolveDomainPack(IT_TREND_PACK_ID).evidenceRequirements[0];
}

async function collectFixture(xml = rssFixture(), requirement = packRequirement()) {
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), init });
    return mockResponse(xml);
  }) as typeof fetch;
  try {
    return {
      collected: await collectEvidence({
        requirements: [requirement],
        variables: { feedIds: "forged" },
        capturedAt,
      }),
      requests,
    };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

function passDecision(items: EvidenceItem[]): EvidenceQualityDecision {
  return {
    outcome: "pass",
    policyRef: {
      domainDefinitionVersionId: "it-trend-domain-v1",
      domainDefinitionVersion: 1,
      contractVersion: "1.0",
      policyVersion: "it-trend-quality-v1",
      policyDigest: `sha256:${"1".repeat(64)}`,
      evaluatorVersion: "schedio-evidence-quality-evaluator-v1",
    },
    violations: [],
    requirementIds: [IT_TREND_REQUIREMENT_ID],
    evidenceItemIds: items.map((item) => item.id),
  };
}

function record(value: JsonValue): Record<string, JsonValue> {
  assert.ok(value && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, JsonValue>;
}

function resultFromEvidence(
  items: EvidenceItem[],
  previousArtifact?: {
    id: string;
    domainData: JsonValue;
    evidenceItems: EvidenceItem[];
    compatible: boolean;
  },
): StructuredResult {
  const previous = new Map<string, { rank: number; evidenceId: string; contentHash: string }>();
  const previousRecord = previousArtifact ? record(previousArtifact.domainData) : undefined;
  const previousEvidence = new Map(previousArtifact?.evidenceItems.map((item) => [item.id, item]) ?? []);
  if (previousRecord && Array.isArray(previousRecord.topTrends)) {
    for (const trend of previousRecord.topTrends) {
      const item = record(trend);
      const evidenceId = typeof item.evidenceId === "string" ? item.evidenceId : undefined;
      if (previousArtifact?.compatible && typeof item.canonicalUrl === "string" && typeof item.rank === "number" && evidenceId) {
        previous.set(item.canonicalUrl, {
          rank: item.rank,
          evidenceId,
          contentHash: previousEvidence.get(evidenceId)?.contentHash ?? "",
        });
      }
    }
  }
  const candidates = items
    .filter((item) => item.fetchStatus === "succeeded")
    .map((item) => ({ item, candidate: record(item.value) }))
    .sort((left, right) => Number(left.candidate.rank) - Number(right.candidate.rank))
    .slice(0, 5);
  const rows = candidates.map(({ item, candidate }, index) => ({
    ...(previous.get(String(candidate.canonicalUrl))?.contentHash === candidate.contentHash
      ? { novelty: "continuing" }
      : previous.has(String(candidate.canonicalUrl)) ? { novelty: "updated" } : { novelty: "new" }),
    rank: index + 1,
    evidenceId: item.id,
    title: candidate.title,
    publisher: candidate.publisher,
    publishedAt: candidate.publishedAt,
    canonicalUrl: candidate.canonicalUrl,
    importanceScore: candidate.score,
    importanceReasons: candidate.importanceReasons,
    previousRank: previous.get(String(candidate.canonicalUrl))?.rank ?? null,
    rankDelta: previous.has(String(candidate.canonicalUrl))
      ? previous.get(String(candidate.canonicalUrl))!.rank - (index + 1)
      : null,
    summary: candidate.summary,
  }));
  const current = new Set(rows.map((item) => String(item.canonicalUrl)));
  const comparison = {
    newEvidenceIds: rows.filter((item) => item.novelty === "new").map((item) => item.evidenceId),
    updatedEvidenceIds: rows.filter((item) => item.novelty === "updated").map((item) => item.evidenceId),
    continuingEvidenceIds: rows.filter((item) => item.novelty === "continuing").map((item) => item.evidenceId),
    droppedEvidenceIds: [...previous.entries()].filter(([url]) => !current.has(url)).map(([, item]) => item.evidenceId).sort((a, b) => a.localeCompare(b, "en")),
  };
  return {
    envelopeVersion: "2.0",
    headline: "IT Trend Top 5",
    executiveSummary: "Five deterministic source-linked trends.",
    changes: [],
    findings: [],
    actionItems: [],
    nextRunSuggestions: [],
    claims: candidates.map(({ item }, index) => ({
      id: `claim-${index + 1}`,
      statement: `Rank ${index + 1} is fixed by pinned evidence.`,
      evidenceIds: [item.id],
      inference: false,
    })),
    sources: candidates.map(({ item }, index) => ({
      id: `source-${index + 1}`,
      evidenceId: item.id,
      title: item.title,
      publisher: item.publisher ?? null,
      publishedAt: item.publishedAt ?? null,
      url: item.sourceUrl ?? null,
      capturedAt: item.capturedAt,
      freshness: item.freshness ?? "unknown",
      fetchStatus: "succeeded",
      trustTier: item.trustTier ?? "trusted",
      sourceType: item.sourceType,
      sourceRef: item.sourceRef ?? null,
      requirementId: item.requirementId ?? null,
      contentHash: item.contentHash ?? null,
    })),
    domainData: {
      contractVersion: "it-trend-report-v1",
      rankingPolicyVersion: IT_TREND_RANKING_VERSION,
      capturedAt: items.find((item) => item.fetchStatus === "succeeded")?.capturedAt ?? capturedAt,
      baseline: {
        state: previousArtifact ? previousArtifact.compatible ? "available" : "incompatible" : "none",
        previousResultArtifactId: previousArtifact?.id ?? null,
      },
      topTrends: rows,
      comparison,
    },
    detail: "The model may explain this ranking but cannot change its order.",
  };
}

test("it-trend@1.0.0 is an immutable exact DomainRegistry Pack with exact adapter/evaluator/schema refs", async () => {
  const pack = resolveDomainPack(IT_TREND_PACK_ID);
  assert.equal(pack.manifest.version, "1.0.0");
  assert.equal(pack.kind, "predefined");
  assert.equal(Object.isFrozen(pack), true);
  assert.deepEqual(pack.reportSchema, itTrendReportSchema);
  assert.ok(pack.publicationEvaluatorRef);
  const descriptor = listDomainPacks().find((item) => item.id === IT_TREND_PACK_ID);
  assert.equal(descriptor?.manifest.version, "1.0.0");
  assert.match(descriptor?.promptFragment ?? "", /server-ranked pinned RSS items/);
  const refs = await resolveEvidenceAdapterRefs(pack.evidenceRequirements);
  assert.equal(refs.length, 1);
  assert.equal(refs[0].adapterId, "it_trend_rss");
  assert.equal(refs[0].version, "it-trend-rss-v1");
  assert.match(refs[0].implementationDigest, /^sha256:[a-f0-9]{64}$/);
});

test("RSS config accepts only catalog feedIds and caller variables cannot choose a URL", () => {
  const requirement = packRequirement();
  assert.deepEqual(validateEvidenceRequirements([requirement]), []);
  assert.match(validateEvidenceRequirements([{
    ...requirement,
    config: { ...requirement.config, feedIds: ["https://127.0.0.1/private"] },
  }])[0], /trusted Pack catalog/);
});

test("RSS parser rejects XXE/depth attacks and canonicalizes URL/title/content deterministically", () => {
  const feed = { id: "fixture", publisher: "Fixture", url: "https://feeds.example.test/rss", priority: 100 } as const;
  assert.throws(() => parseItTrendFeed(`<!DOCTYPE rss [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><rss><item><title>&xxe;</title></item></rss>`, feed), /RSS_XML_UNSAFE/);
  const tooDeep = `${"<a>".repeat(33)}${"</a>".repeat(33)}`;
  assert.throws(() => parseItTrendFeed(tooDeep, feed), /RSS_XML_DEPTH_EXCEEDED/);
  const validItem = `<item><title>Trend</title><link>https://example.com/trend</link><description>Summary</description><pubDate>${capturedAt}</pubDate></item>`;
  for (const malformed of [
    `<rss><channel>${validItem}</rss></channel>`,
    `<rss><channel>${validItem}</channel>`,
    `<rss><channel>${validItem}</channel></rss><`,
    `<rss><channel broken>${validItem}</channel></rss>`,
    `<rss><channel key=nope>${validItem}</channel></rss>`,
    `<rss><channel key="one" key="two">${validItem}</channel></rss>`,
    `<rss><channel>${validItem}</channel></rss></stray>`,
    `<rss><channel>${validItem}</channel></rss><tail/>`,
    `<rss><channel>${validItem}</channel></rss>malformed`,
    `<rss><channel>${validItem}</channel></rss><?tail?>`,
  ]) assert.throws(() => parseItTrendFeed(malformed, feed), /RSS_XML_(?:MALFORMED|ENTITY_INVALID)/, malformed);
  assert.equal(
    canonicalizeItTrendUrl("https://EXAMPLE.com//a/?utm_source=x&b=2&a=1#fragment", feed.url),
    "https://example.com/a?a=1&b=2",
  );
  assert.equal(parseItTrendFeed(rssFixture(1), feed)[0].title, "Trend 1");
  const atom = `<?xml version="1.0"?><feed><entry><title>Atom Trend</title><link rel="alternate" href="https://example.com/atom"/><summary>Atom summary</summary><updated>${capturedAt}</updated></entry></feed>`;
  assert.equal(parseItTrendFeed(atom, feed)[0].canonicalUrl, "https://example.com/atom");
});

test("RSS parser enforces the exact XML 1.0 Char production and declaration position", () => {
  const feed = { id: "fixture", publisher: "Fixture", url: "https://feeds.example.test/rss", priority: 100 } as const;
  const item = (title: string, attributes = "") => `<item${attributes}><title>${title}</title><link>https://example.com/trend</link><description>Summary</description><pubDate>${capturedAt}</pubDate></item>`;
  const document = (body: string, prefix = `<?xml version="1.0"?>`) => `${prefix}<rss><channel>${body}</channel></rss>`;

  for (const codePoint of [0x00, 0x01, 0x0b, 0xfffe, 0xffff]) {
    const literal = String.fromCodePoint(codePoint);
    for (const malformed of [
      document(item(`Trend${literal}`)),
      document(item("Trend", ` marker="${literal}"`)),
      `<!--${literal}--><rss><channel>${item("Trend")}</channel></rss>`,
      document(`<item><title>Trend</title><link>https://example.com/trend</link><description><![CDATA[Summary${literal}]]></description><pubDate>${capturedAt}</pubDate></item>`),
    ]) assert.throws(() => parseItTrendFeed(malformed, feed), /RSS_XML_CHAR_INVALID/);
  }
  for (const literal of ["\ud800", "\udfff"]) {
    assert.throws(() => parseItTrendFeed(document(item(`Trend${literal}`)), feed), /RSS_XML_CHAR_INVALID/);
  }
  for (const reference of ["&#0;", "&#1;", "&#xB;", "&#xD800;", "&#xDFFF;", "&#xFFFE;", "&#xFFFF;", "&#x110000;"]) {
    assert.throws(() => parseItTrendFeed(document(item(`Trend${reference}`)), feed), /RSS_XML_CHAR_INVALID/, reference);
    assert.throws(() => parseItTrendFeed(document(item("Trend", ` marker="${reference}"`)), feed), /RSS_XML_CHAR_INVALID/, reference);
  }

  const validCodePoints = [0x09, 0x0a, 0x0d, 0x20, 0xd7ff, 0xe000, 0xfffd, 0x10000, 0x10ffff];
  for (const codePoint of validCodePoints) {
    const direct = parseItTrendFeed(document(item(`Trend${String.fromCodePoint(codePoint)}`)), feed);
    const reference = codePoint <= 0xffff ? `&#x${codePoint.toString(16)};` : `&#${codePoint};`;
    const numeric = parseItTrendFeed(document(item(`Trend${reference}`)), feed);
    assert.equal(direct.length, 1, `direct U+${codePoint.toString(16)}`);
    assert.equal(numeric.length, 1, `numeric U+${codePoint.toString(16)}`);
  }

  for (const prefix of [" ", "<!--pre-->", "<?fixture?>", " \ufeff", "\ufeff\ufeff"]) {
    assert.throws(() => parseItTrendFeed(document(item("Trend"), `${prefix}<?xml version="1.0"?>`), feed), /RSS_XML_MALFORMED/);
  }
  assert.throws(() => parseItTrendFeed(document(item("Trend"), `<?xml version="1.1"?>`), feed), /RSS_XML_MALFORMED/);
  assert.equal(parseItTrendFeed(`<!--pre--><rss><channel>${item("Trend")}</channel></rss>`, feed).length, 1);
  assert.equal(parseItTrendFeed(`\ufeff<rss><channel>${item("Trend")}</channel></rss>`, feed).length, 1);
  assert.equal(parseItTrendFeed(document(item("Trend"), `\ufeff<?xml version="1.0"?>`), feed).length, 1);
  assert.throws(() => parseItTrendFeed(`\ufeff\ufeff<rss><channel>${item("Trend")}</channel></rss>`, feed), /RSS_XML_MALFORMED/);
  assert.equal(parseItTrendFeed(document(item("Trend\ufeffinside")), feed).length, 1);
  assert.equal(parseItTrendFeed(document(`<item><title>Trend</title><link>https://example.com/trend</link><description><![CDATA[Summary&#1;]]></description><pubDate>${capturedAt}</pubDate></item>`), feed)[0].summary, "Summary&#1;");
});

test("trusted RSS collector enforces fixed HTTPS fetch, redirect refusal, bounds, and stable failures", async () => {
  const { collected, requests } = await collectFixture();
  assert.equal(requests.length, 3);
  assert.ok(requests.every((request) => request.url.startsWith("https://") && request.init?.redirect === "error"));
  assert.equal(collected.items.filter((item) => item.fetchStatus === "succeeded").length, 5);
  assert.ok(collected.items.every((item) => item.publisher === record(item.value).publisher));
  assert.ok(collected.items.every((item) => JSON.stringify(item.value).includes("utm_source") === false));
  assert.deepEqual(collected.items.find((item) => item.fetchStatus === "succeeded")?.adapterRef, collected.adapterRefs[0]);

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () => mockResponse("not xml", { contentType: "text/html" })) as typeof fetch;
    const contentType = await collectEvidence({ requirements: [packRequirement()], variables: {}, capturedAt });
    assert.equal(contentType.items[0].errorCode, "IT_TREND_CANDIDATES_INSUFFICIENT");
    assert.ok(JSON.stringify(contentType.items[0].value).includes("RSS_CONTENT_TYPE_INVALID"));

    globalThis.fetch = (async () => mockResponse("", { status: 429 })) as typeof fetch;
    const rateLimited = await collectEvidence({ requirements: [packRequirement()], variables: {}, capturedAt });
    assert.ok(rateLimited.items.every((item) => item.errorCode === "IT_TREND_CANDIDATES_INSUFFICIENT"));
    assert.ok(JSON.stringify(rateLimited.items[0].value).includes("RSS_RATE_LIMITED"));

    globalThis.fetch = (async () => mockResponse(rssFixture(), { contentLength: 600_000 })) as typeof fetch;
    const oversized = await collectEvidence({ requirements: [packRequirement()], variables: {}, capturedAt });
    assert.ok(JSON.stringify(oversized.items[0].value).includes("RSS_RESPONSE_TOO_LARGE"));

    globalThis.fetch = (async () => { throw new DOMException("aborted", "AbortError"); }) as typeof fetch;
    const timedOut = await collectEvidence({ requirements: [packRequirement()], variables: {}, capturedAt });
    assert.ok(JSON.stringify(timedOut.items[0].value).includes("RSS_FETCH_TIMEOUT"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("partial feed failure is retained beside Top 5 evidence and blocks normal publication", async () => {
  const originalFetch = globalThis.fetch;
  const failedFeed = IT_TREND_FEED_CATALOG[0];
  globalThis.fetch = (async (url: string | URL | Request) => {
    const feed = IT_TREND_FEED_CATALOG.find((candidate) => candidate.url === String(url));
    assert.ok(feed);
    return feed.id === failedFeed.id
      ? mockResponse("", { status: 503 })
      : mockResponse(feedSpecificRssFixture(feed.id, 3));
  }) as typeof fetch;
  try {
    const collected = await collectEvidence({
      requirements: [packRequirement()],
      variables: {},
      capturedAt,
    });
    const succeeded = collected.items.filter((item) => item.fetchStatus === "succeeded");
    const failed = collected.items.filter((item) => item.fetchStatus === "failed");
    assert.equal(succeeded.length, 5);
    assert.equal(failed.length, 1);
    assert.deepEqual(failed[0], {
      id: `${IT_TREND_REQUIREMENT_ID}:feed:${failedFeed.id}:failed`,
      requirementId: IT_TREND_REQUIREMENT_ID,
      sourceType: "rss_feed",
      title: `${failedFeed.publisher} RSS unavailable`,
      value: null,
      sourceRef: failedFeed.url,
      sourceUrl: failedFeed.url,
      publisher: "trusted/it-trend-pack",
      trustTier: "trusted",
      freshness: "unknown",
      fetchStatus: "failed",
      errorCode: "RSS_PROVIDER_UNAVAILABLE",
      capturedAt,
      adapterRef: collected.adapterRefs[0],
      query: IT_TREND_REQUIREMENT_ID,
    });

    const pack = resolveDomainPack(IT_TREND_PACK_ID);
    const quality = evaluateEvidenceQuality({
      policy: pack.evidenceQualityPolicy,
      policyRef: passDecision(collected.items).policyRef,
      requirements: pack.evidenceRequirements,
      evidenceItems: collected.items,
      evidenceAdapterRefs: collected.adapterRefs,
    });
    assert.equal(quality.outcome, "data_insufficient");
    assert.ok(quality.violations.some((item) => item.code === "REQUIRED_EVIDENCE_FAILED"));

    const decision = evaluatePublication({
      pack,
      result: resultFromEvidence(succeeded),
      evidenceItems: collected.items,
      schemaValid: true,
      evidenceQualityDecision: quality,
      declarativePolicy: pack.declarativePublicationPolicy,
      evidenceAdapterRefs: collected.adapterRefs,
    });
    assert.equal(decision.publicationDecision?.outcome, "data_insufficient");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("successful evidence and source projection preserve each fixed-catalog feed publisher", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request) => {
    const feed = IT_TREND_FEED_CATALOG.find((candidate) => candidate.url === String(url));
    assert.ok(feed);
    return mockResponse(feedSpecificRssFixture(feed.id));
  }) as typeof fetch;
  try {
    const collected = await collectEvidence({
      requirements: [packRequirement()],
      variables: { publisher: "Caller Controlled Publisher" },
      capturedAt,
    });
    const successful = collected.items.filter((item) => item.fetchStatus === "succeeded");
    assert.equal(successful.length, 5);
    assert.deepEqual(
      [...new Set(successful.map((item) => item.publisher))].sort(),
      ["Cloudflare", "GitHub", "OpenAI"],
    );
    for (const item of successful) {
      assert.equal(item.publisher, record(item.value).publisher);
      assert.notEqual(item.publisher, "Caller Controlled Publisher");
      assert.equal(item.trustTier, "trusted");
      assert.deepEqual(item.adapterRef, collected.adapterRefs[0]);
    }

    const result = resultFromEvidence(successful);
    const projected = projectStructuredResultSources({
      result: {
        ...result,
        sources: result.sources.map(({ id, evidenceId, title }) => ({ id, evidenceId, title })),
      } as ModelStructuredResult,
      evidenceItems: successful,
    });
    for (const source of projected.sources) {
      const item = successful.find((candidate) => candidate.id === source.evidenceId)!;
      assert.equal(source.publisher, item.publisher);
      assert.equal(source.publishedAt, item.publishedAt);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("ranking is permutation-stable with explicit score/time/url/hash/id tie breakers", () => {
  const base: ItTrendCandidate = {
    candidateId: "trend-aaaaaaaaaaaaaaaaaaaaaaaa",
    canonicalUrl: "https://example.com/b",
    title: "B",
    summary: "B",
    publisher: "Fixture",
    publishedAt: capturedAt,
    contentHash: "b".repeat(64),
    score: 100,
    importanceReasons: ["fixture"],
    rank: 0,
    rankingVersion: IT_TREND_RANKING_VERSION,
  };
  const values = [
    base,
    { ...base, candidateId: "trend-bbbbbbbbbbbbbbbbbbbbbbbb", canonicalUrl: "https://example.com/a", contentHash: "a".repeat(64) },
    { ...base, candidateId: "trend-cccccccccccccccccccccccc", score: 101, contentHash: "c".repeat(64) },
  ];
  const forward = rankItTrendCandidates(values).map((item) => item.candidateId);
  const reverse = rankItTrendCandidates([...values].reverse()).map((item) => item.candidateId);
  assert.deepEqual(forward, reverse);
  assert.equal(forward[0], "trend-cccccccccccccccccccccccc");
  assert.equal(forward[1], "trend-bbbbbbbbbbbbbbbbbbbbbbbb");
});

test("publication recomputes exact Top 5, linkage and prior-run novelty; tamper/partial/stale fail closed", async () => {
  const { collected } = await collectFixture();
  const pack = resolveDomainPack(IT_TREND_PACK_ID);
  const exactQuality = evaluateEvidenceQuality({
    policy: pack.evidenceQualityPolicy,
    policyRef: passDecision(collected.items).policyRef,
    requirements: pack.evidenceRequirements,
    evidenceItems: collected.items,
    evidenceAdapterRefs: collected.adapterRefs,
  });
  assert.equal(exactQuality.outcome, "pass");
  const first = resultFromEvidence(collected.items);
  const firstDecision = evaluatePublication({
    pack,
    result: first,
    evidenceItems: collected.items,
    schemaValid: true,
    evidenceQualityDecision: exactQuality,
    evidenceAdapterRefs: collected.adapterRefs,
  });
  assert.equal(firstDecision.publicationDecision?.outcome, "pass");
  assert.deepEqual(validateJsonSchema(first.domainData, itTrendReportSchema), []);

  const previousFixture = {
    id: "artifact-it-trend-v1",
    domainData: first.domainData,
    evidenceItems: collected.items,
    compatible: true,
  };
  const previousArtifact = {
    id: previousFixture.id,
    domainData: previousFixture.domainData,
    evidenceItems: previousFixture.evidenceItems,
    packRef: {
      id: pack.manifest.id,
      version: pack.manifest.version,
      contractVersion: pack.manifest.contractVersion,
      implementationDigest: pack.manifest.implementationDigest,
    },
    publicationOutcome: "pass" as const,
  };
  const second = resultFromEvidence(collected.items, previousFixture);
  const secondDecision = evaluatePublication({
    pack,
    result: second,
    evidenceItems: collected.items,
    schemaValid: true,
    evidenceQualityDecision: exactQuality,
    previousArtifact,
    evidenceAdapterRefs: collected.adapterRefs,
  });
  assert.equal(secondDecision.publicationDecision?.outcome, "pass");
  assert.deepEqual(
    record(second.domainData).comparison,
    {
      newEvidenceIds: [],
      updatedEvidenceIds: [],
      continuingEvidenceIds: (record(second.domainData).topTrends as JsonValue[]).map((item) => record(item).evidenceId),
      droppedEvidenceIds: [],
    },
  );
  assert.deepEqual(
    evaluatePublication({
      pack,
      result: structuredClone(second),
      evidenceItems: structuredClone(collected.items),
      schemaValid: true,
      evidenceQualityDecision: structuredClone(exactQuality),
      previousArtifact: structuredClone(previousArtifact),
      evidenceAdapterRefs: structuredClone(collected.adapterRefs),
    }).publicationDecision,
    secondDecision.publicationDecision,
  );

  for (const field of ["publisher", "publishedAt", "sourceRef", "contentHash"] as const) {
    const forgedEvidence = structuredClone(collected.items);
    const forgedItem = forgedEvidence.find((item) => item.fetchStatus === "succeeded")!;
    if (field === "sourceRef") forgedItem.sourceRef = "https://forged.example/source";
    else record(forgedItem.value)[field] = field === "publisher"
      ? "Forged Publisher"
      : field === "publishedAt"
        ? "2026-07-29T00:00:00.000Z"
        : "f".repeat(64);
    const forgedCandidateDecision = evaluatePublication({
      pack,
      result: resultFromEvidence(forgedEvidence),
      evidenceItems: forgedEvidence,
      schemaValid: true,
      evidenceQualityDecision: passDecision(forgedEvidence),
      evidenceAdapterRefs: collected.adapterRefs,
    });
    assert.equal(forgedCandidateDecision.publicationDecision?.outcome, "blocked", field);
    assert.equal(
      forgedCandidateDecision.publicationDecision?.violations[0]?.code,
      "IT_EVIDENCE_CANDIDATE_MISMATCH",
      field,
    );

    if (field === "publisher" || field === "publishedAt") {
      const forgedReport = structuredClone(second);
      const forgedTrend = record((record(forgedReport.domainData).topTrends as JsonValue[])[0]);
      forgedTrend[field] = field === "publisher" ? "Forged Publisher" : "2026-07-29T00:00:00.000Z";
      assert.equal(evaluatePublication({
        pack,
        result: forgedReport,
        evidenceItems: collected.items,
        schemaValid: true,
        evidenceQualityDecision: exactQuality,
        previousArtifact,
        evidenceAdapterRefs: collected.adapterRefs,
      }).publicationDecision?.outcome, "blocked", `report ${field}`);
    }

    const forgedSource = structuredClone(second);
    forgedSource.sources[0][field] = field === "publisher"
      ? "Forged Publisher"
      : field === "publishedAt"
        ? "2026-07-29T00:00:00.000Z"
        : field === "sourceRef"
          ? "https://forged.example/source"
          : "f".repeat(64);
    assert.equal(evaluatePublication({
      pack,
      result: forgedSource,
      evidenceItems: collected.items,
      schemaValid: true,
      evidenceQualityDecision: exactQuality,
      previousArtifact,
      evidenceAdapterRefs: collected.adapterRefs,
    }).publicationDecision?.outcome, "blocked", `source ${field}`);
  }

  const missingSource = structuredClone(second);
  missingSource.sources = missingSource.sources.slice(1);
  const missingSourceDecision = evaluatePublication({
    pack,
    result: missingSource,
    evidenceItems: collected.items,
    schemaValid: true,
    evidenceQualityDecision: exactQuality,
    previousArtifact,
    evidenceAdapterRefs: collected.adapterRefs,
  });
  assert.equal(missingSourceDecision.publicationDecision?.outcome, "blocked");
  assert.ok(missingSourceDecision.publicationDecision?.violations.some((item) => (
    item.code === "IT_TOP5_CITATION_MISSING"
  )));

  const refFields = ["id", "version", "contractVersion", "implementationDigest"] as const;
  const forgedValues = {
    id: "forged-it-trend",
    version: "9.9.9",
    contractVersion: "9.9",
    implementationDigest: `sha256:${"0".repeat(64)}`,
  };
  for (const field of refFields) {
    for (const mode of ["forged", "missing"] as const) {
      const forgedRef = structuredClone(previousArtifact.packRef) as Record<string, string | undefined>;
      if (mode === "forged") forgedRef[field] = forgedValues[field];
      else delete forgedRef[field];
      const recomputed = evaluatePublication({
        pack,
        result: structuredClone(second),
        evidenceItems: structuredClone(collected.items),
        schemaValid: true,
        evidenceQualityDecision: structuredClone(exactQuality),
        previousArtifact: {
          ...structuredClone(previousArtifact),
          packRef: forgedRef as typeof previousArtifact.packRef,
        },
        evidenceAdapterRefs: structuredClone(collected.adapterRefs),
      });
      assert.equal(recomputed.publicationDecision?.outcome, "blocked", `${mode} ${field}`);
      assert.equal(recomputed.publicationDecision?.violations[0]?.code, "IT_PREVIOUS_PACK_REF_MISMATCH", `${mode} ${field}`);
    }
  }

  const tampered = structuredClone(second);
  (record(tampered.domainData).topTrends as JsonValue[]).reverse();
  assert.equal(evaluatePublication({
    pack,
    result: tampered,
    evidenceItems: collected.items,
    schemaValid: true,
    evidenceQualityDecision: exactQuality,
    previousArtifact,
    evidenceAdapterRefs: collected.adapterRefs,
  }).publicationDecision?.outcome, "blocked");

  const partial = collected.items.filter((item) => item.fetchStatus === "succeeded").slice(0, 4);
  assert.equal(evaluatePublication({
    pack,
    result: resultFromEvidence(partial),
    evidenceItems: partial,
    schemaValid: true,
    evidenceQualityDecision: passDecision(partial),
    evidenceAdapterRefs: collected.adapterRefs,
  }).publicationDecision?.outcome, "data_insufficient");
  const stale = collected.items.map((item) => item.fetchStatus === "succeeded" ? { ...item, freshness: "stale" as const } : item);
  assert.notEqual(evaluatePublication({
    pack,
    result: first,
    evidenceItems: stale,
    schemaValid: true,
    evidenceQualityDecision: passDecision(stale),
    evidenceAdapterRefs: collected.adapterRefs,
  }).publicationDecision?.outcome, "pass");

  const fewerThanFive = await collectFixture(rssFixture(4));
  assert.equal(fewerThanFive.collected.items.length, 1);
  assert.equal(fewerThanFive.collected.items[0].fetchStatus, "missing");
  assert.equal(evaluateEvidenceQuality({
    policy: pack.evidenceQualityPolicy,
    policyRef: passDecision(fewerThanFive.collected.items).policyRef,
    requirements: pack.evidenceRequirements,
    evidenceItems: fewerThanFive.collected.items,
    evidenceAdapterRefs: fewerThanFive.collected.adapterRefs,
  }).outcome, "data_insufficient");

  const staleRequirement = {
    ...packRequirement(),
    maxAgeMinutes: 1_440,
    config: { ...packRequirement().config, lookbackMinutes: 43_200 },
  };
  const oldPublishedAt = new Date(Date.parse(capturedAt) - 28_800 * 60_000).toISOString();
  const staleCollection = await collectFixture(rssFixture(6, oldPublishedAt), staleRequirement);
  assert.equal(staleCollection.collected.items.length, 5);
  assert.ok(staleCollection.collected.items.every((item) => item.fetchStatus === "succeeded" && item.freshness === "stale"));
  assert.equal(evaluateEvidenceQuality({
    policy: pack.evidenceQualityPolicy,
    policyRef: passDecision(staleCollection.collected.items).policyRef,
    requirements: [staleRequirement],
    evidenceItems: staleCollection.collected.items,
    evidenceAdapterRefs: staleCollection.collected.adapterRefs,
  }).outcome, "data_insufficient");
  assert.ok(JSON.parse(JSON.stringify(staleCollection.collected.items)).every((item: EvidenceItem) => item.freshness === "stale"));
});

test("schema-driven UI projection and tracking feedback use generic contracts without direct memory mutation", async () => {
  const { collected } = await collectFixture();
  const result = resultFromEvidence(collected.items);
  const projection = projectReportData(result.domainData, itTrendReportSchema);
  assert.equal(projection.schemaDriven, true);
  assert.equal(projection.nodes[0]?.label, "IT Trend Top 5");
  const pack = resolveDomainPack(IT_TREND_PACK_ID);
  const candidate = record((record(result.domainData).topTrends as JsonValue[])[0]);
  const candidateEvidence = collected.items.find((item) => item.id === candidate.evidenceId)!;
  const candidateValue = record(candidateEvidence.value);
  const adapted = pack.feedbackAdapter!({
    feedback: { mode: "structured", input: { candidateId: candidateValue.candidateId, title: candidate.title, disposition: "track", note: "Watch next run" } },
    context: { runId: "run-it-trend", capturedAt, createKey: () => "key", records: [] },
  });
  assert.equal(adapted.operations.length, 1);
  assert.equal(adapted.operations[0].operation, "create");
  assert.equal(adapted.operations[0].namespace, "it-trend");
});

test("registry descriptor pins creation contracts and prior domain data is detached in ExecutionInput", async () => {
  const pack = resolveDomainPack(IT_TREND_PACK_ID);
  const descriptor = listDomainPacks().find((item) => item.id === IT_TREND_PACK_ID)!;
  assert.deepEqual(descriptor.manifest, pack.manifest);
  assert.deepEqual(descriptor.reportSchema, pack.reportSchema);
  assert.deepEqual(descriptor.evidenceRequirements, pack.evidenceRequirements);
  assert.deepEqual(descriptor.declarativePublicationPolicy, pack.declarativePublicationPolicy);
  assert.deepEqual(descriptor.publicationEvaluatorRef, pack.publicationEvaluatorRef);

  const prior = { rankingVersion: IT_TREND_RANKING_VERSION, topTrends: [], comparison: {} } as JsonValue;
  const executionInput = await collectExecutionInput({
    automation: { ...automationFixture, domainPackId: IT_TREND_PACK_ID },
    trigger: "scheduled",
    previousRunSummary: "Previous exact Top 5",
    previousRunDomainData: prior,
  });
  assert.deepEqual(executionInput.previousRunDomainData, prior);
  assert.notEqual(executionInput.previousRunDomainData, prior);
});

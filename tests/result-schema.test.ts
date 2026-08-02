import assert from "node:assert/strict";
import test from "node:test";
import {
  adaptStoredStructuredResult,
  createReviewRequiredResult,
  createStructuredResultJsonSchema,
  isStructuredResult,
  parseStructuredResult,
  structuredResultJsonSchema,
} from "../lib/resultSchema.ts";
import { structuredResultFixture } from "./fixtures.ts";

test("strict 결과는 그대로 승인하고 추가 필드와 빈 필드를 거부한다", () => {
  assert.equal(isStructuredResult(structuredResultFixture), true);
  assert.equal(isStructuredResult({
    ...structuredResultFixture,
    unexpected: true,
  }), false);
  assert.equal(isStructuredResult({
    ...structuredResultFixture,
    headline: " ",
  }), false);
  assert.equal(isStructuredResult({
    ...structuredResultFixture,
    sources: [{ ...structuredResultFixture.sources[0], url: "javascript:alert(1)" }],
  }), false);
});

test("코드 펜스 하나만 제한적으로 복구하고 그 외 손상은 검토 대상으로 둔다", () => {
  const strict = parseStructuredResult(JSON.stringify(structuredResultFixture));
  const repaired = parseStructuredResult(
    `\`\`\`json\n${JSON.stringify(structuredResultFixture)}\n\`\`\``,
  );
  const invalid = parseStructuredResult(`prefix ${JSON.stringify(structuredResultFixture)}`);

  assert.equal(strict.normalizationStatus, "strict");
  assert.equal(repaired.normalizationStatus, "repaired");
  assert.deepEqual(repaired.value, structuredResultFixture);
  assert.equal(invalid.normalizationStatus, "review_required");
  assert.equal(invalid.value, undefined);
});

test("검토 필요 대체 결과도 안전한 제한 블록 계약을 지킨다", () => {
  const review = createReviewRequiredResult("not-json");
  assert.equal(isStructuredResult(review), true);
  assert.match(review.executiveSummary, /검토/);
  assert.equal(review.actionItems[0]?.priority, "high");
});

test("OpenAI JSON Schema는 루트와 중첩 항목에서 strict다", () => {
  assert.equal(structuredResultJsonSchema.additionalProperties, false);
  assert.equal(
    structuredResultJsonSchema.properties.changes.items.additionalProperties,
    false,
  );
  assert.ok(structuredResultJsonSchema.required.includes("nextRunSuggestions"));
  assert.ok(
    structuredResultJsonSchema.properties.sources.items.required.includes("evidenceId"),
  );
  assert.ok(structuredResultJsonSchema.required.includes("domainData"));
});

test("domain report schema is composed into domainData and validates only that field", () => {
  const reportSchema = {
    type: "object" as const,
    required: ["score"],
    properties: { score: { type: "number" as const, minimum: 0 } },
    additionalProperties: false,
  };
  const composed = createStructuredResultJsonSchema(reportSchema);
  assert.deepEqual(composed.properties.domainData, reportSchema);

  const valid = parseStructuredResult(JSON.stringify({
    ...structuredResultFixture,
    domainData: { score: 3 },
  }), reportSchema);
  const invalid = parseStructuredResult(JSON.stringify({
    ...structuredResultFixture,
    domainData: { score: -1 },
  }), reportSchema);
  assert.equal(valid.normalizationStatus, "strict");
  assert.equal(invalid.normalizationStatus, "review_required");
});

test("current result schema rejects duplicate claim identities", () => {
  const duplicateClaims = {
    ...structuredResultFixture,
    claims: [
      structuredResultFixture.claims[0],
      { ...structuredResultFixture.claims[0], statement: "A different statement still cannot reuse the ID." },
    ],
  };
  assert.equal(isStructuredResult(duplicateClaims), false);
  assert.equal(
    parseStructuredResult(JSON.stringify(duplicateClaims)).normalizationStatus,
    "review_required",
  );
});

test("legacy results use a read-only visibly unverified compatibility view", () => {
  const legacy = structuredClone(structuredResultFixture) as unknown as Record<string, unknown>;
  legacy.envelopeVersion = "1.0";
  legacy.sources = [{
    id: "legacy-source",
    publisher: "Historical publisher",
    title: "Historical source",
    publishedAt: "2025-01-01",
    url: "https://example.com/historical",
  }];
  delete legacy.claims;
  delete legacy.domainData;
  delete legacy.envelopeVersion;
  const parsed = parseStructuredResult(JSON.stringify(legacy));
  assert.equal(parsed.value, undefined);
  const stored = adaptStoredStructuredResult(legacy);
  assert.equal(stored.result.envelopeVersion, "1.0");
  assert.deepEqual(stored.result.claims, []);
  assert.equal(stored.result.domainData, null);
  assert.equal(stored.result.sources[0]?.verification, "legacy_unverified");
  assert.equal(stored.compatibility.mode, "legacy_unverified");
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  computeTrustedCalendarProviderIdentity,
} from "../lib/calendarProviderRegistry.ts";
import {
  portfolioCalendarProvidersV26,
} from "../lib/domainPacks/portfolioCalendarV26.ts";
import {
  PORTFOLIO_MARKET_PROVIDER_REF_V26,
  portfolioMarketEvidenceAdapterV26,
  portfolioPublicationEvaluatorV26,
  portfolioTrackerPackV26,
} from "../lib/domainPacks/portfolioTrackerV26.ts";
import type { TrustedServerEvidenceInput } from "../lib/evidenceFabric.ts";
import {
  PORTFOLIO_V26_ADAPTER_IMPLEMENTATION_DIGEST,
  PORTFOLIO_V26_EVALUATOR_IMPLEMENTATION_DIGEST,
  portfolioTrackerV26Authority,
} from "../lib/domainPacks/portfolioTrackerV26Authority.ts";
import { portableSha256 } from "../lib/portableSourceIdentity.ts";
import {
  assertExactSourceGraph,
  canonicalAuthorityJson,
} from "../lib/trustedPackAuthority.ts";
import type { JsonValue } from "../types/domain.ts";

test("Portfolio 2.6 calendar, adapter, and evaluator source identities are exact for this loader", () => {
  const adapterAuthority = portfolioTrackerV26Authority.adapters[0];
  const adapterSources = assertExactSourceGraph({
    handler: portfolioMarketEvidenceAdapterV26.handler as (...args: never[]) => unknown,
    dependencies: portfolioMarketEvidenceAdapterV26.dependencySources,
    authority: adapterAuthority.sources,
    label: "Portfolio 2.6 Evidence adapter",
  });
  const adapterDigest = `sha256:${portableSha256(canonicalAuthorityJson({
    id: portfolioMarketEvidenceAdapterV26.id,
    version: portfolioMarketEvidenceAdapterV26.version,
    defaultVersion: portfolioMarketEvidenceAdapterV26.defaultVersion,
    configSchema: portfolioMarketEvidenceAdapterV26.configSchema,
    outputSchema: portfolioMarketEvidenceAdapterV26.outputSchema,
    trustPolicy: portfolioMarketEvidenceAdapterV26.trustPolicy,
    inputAuthority: portfolioMarketEvidenceAdapterV26.inputAuthority ?? null,
    policy: portfolioMarketEvidenceAdapterV26.policy ?? null,
    sources: adapterSources,
  } as unknown as JsonValue))}`;
  assert.equal(adapterDigest, PORTFOLIO_V26_ADAPTER_IMPLEMENTATION_DIGEST);

  const evaluatorAuthority = portfolioTrackerV26Authority.evaluator!;
  const evaluatorSources = assertExactSourceGraph({
    handler: portfolioPublicationEvaluatorV26.evaluate as (...args: never[]) => unknown,
    dependencies: portfolioPublicationEvaluatorV26.dependencySources,
    authority: evaluatorAuthority.sources,
    label: "Portfolio 2.6 publication evaluator",
  });
  const evaluatorDigest = `sha256:${portableSha256(canonicalAuthorityJson({
    id: portfolioPublicationEvaluatorV26.id,
    version: portfolioPublicationEvaluatorV26.version,
    sources: evaluatorSources,
  } as unknown as JsonValue))}`;
  assert.equal(evaluatorDigest, PORTFOLIO_V26_EVALUATOR_IMPLEMENTATION_DIGEST);

  for (const registration of portfolioCalendarProvidersV26) {
    const reviewed = portfolioTrackerV26Authority.calendars!.find((entry) => (
      entry.id === registration.id && entry.version === registration.version
    ));
    assert.ok(reviewed);
    assert.equal(
      computeTrustedCalendarProviderIdentity(registration, reviewed.sources),
      registration.implementationDigest,
    );
  }
});

test("Portfolio 2.6 adapter rejects missing or forged quote provider refs before v2.5 translation", async () => {
  const capturedAt = "2026-07-30T00:00:00.000Z";
  const requirement = portfolioTrackerPackV26.evidenceRequirements.find((item) => (
    item.id === "portfolio-market-snapshot"
  ));
  assert.ok(requirement);
  const quote = {
    requested: { symbol: "AAPL", providerSymbol: "AAPL" },
    fetchStatus: "succeeded",
    quote: { symbol: "AAPL", price: 101.5, asOf: capturedAt },
    providerRef: PORTFOLIO_MARKET_PROVIDER_REF_V26,
  } as unknown as JsonValue;
  const serverInput = (value: JsonValue): TrustedServerEvidenceInput => ({
    namespace: "portfolio.market_snapshot",
    publisher: "trusted/portfolio-pack",
    values: { quotes: [value] },
  }) as TrustedServerEvidenceInput;
  const positive = await portfolioMarketEvidenceAdapterV26.handler(requirement, {}, capturedAt, serverInput(quote));
  assert.equal(positive[0].fetchStatus, "succeeded");
  assert.deepEqual(positive[0].providerRef, PORTFOLIO_MARKET_PROVIDER_REF_V26);

  const mutations: Array<(entry: Record<string, JsonValue>) => void> = [
    (entry) => { delete entry.providerRef; },
    (entry) => { (entry.providerRef as Record<string, JsonValue>).providerId = "forged"; },
    (entry) => { (entry.providerRef as Record<string, JsonValue>).version = "forged"; },
    (entry) => { (entry.providerRef as Record<string, JsonValue>).implementationDigest = `sha256:${"0".repeat(64)}`; },
    (entry) => { (entry.providerRef as Record<string, JsonValue>).configDigest = `sha256:${"0".repeat(64)}`; },
    (entry) => { ((entry.providerRef as Record<string, JsonValue>).packRef as Record<string, JsonValue>).id = "forged"; },
    (entry) => { ((entry.providerRef as Record<string, JsonValue>).packRef as Record<string, JsonValue>).version = "forged"; },
    (entry) => { ((entry.providerRef as Record<string, JsonValue>).packRef as Record<string, JsonValue>).contractVersion = "forged"; },
    (entry) => { ((entry.providerRef as Record<string, JsonValue>).packRef as Record<string, JsonValue>).implementationDigest = `sha256:${"0".repeat(64)}`; },
  ];
  for (const mutate of mutations) {
    const candidate = structuredClone(quote) as Record<string, JsonValue>;
    mutate(candidate);
    await assert.rejects(
      portfolioMarketEvidenceAdapterV26.handler(requirement, {}, capturedAt, serverInput(candidate)),
      (error: unknown) => Boolean(error && typeof error === "object"
        && "code" in error && error.code === "TRUSTED_EVIDENCE_PROVIDER_REF_MISMATCH"),
    );
  }
});

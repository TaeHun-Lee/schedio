import assert from "node:assert/strict";
import test from "node:test";
import {
  BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS,
  assertSafePublicUrl,
  collectEvidence,
  createEvidenceAdapterRegistry,
  evidenceAdapterRegistry,
  materializeEvidenceRequirementVersions,
  resolveEvidenceAdapterRefs,
  verifyBuiltInEvidenceAdapterSourceAuthority,
} from "../lib/evidenceFabric.ts";
import { evidencePublicationMetadataLabel } from "../lib/evidencePublicationMetadata.ts";
import { evidenceItemsForArtifact, projectStructuredResultSources } from "../lib/resultIntegrity.ts";
import type { EvidenceAdapterRegistration } from "../lib/evidenceFabric.ts";
import type { ModelStructuredResult } from "../types/automation.ts";
import type { EvidenceRequirement } from "../types/domain.ts";

const capturedAt = "2026-07-30T00:00:00.000Z";

function requirement(input: Partial<EvidenceRequirement> = {}): EvidenceRequirement {
  return {
    id: "evidence-input",
    adapterId: "runtime_variables",
    adapterVersion: "schedio-evidence-adapter-v2",
    title: "Evidence input",
    required: true,
    trustTier: "trusted",
    query: "exact source query",
    config: {},
    ...input,
  };
}

function publicRequirement(input: Partial<EvidenceRequirement> = {}) {
  return requirement({
    adapterId: "public_http",
    adapterVersion: "schedio-evidence-adapter-v2",
    maxAgeMinutes: 60,
    config: { url: "https://example.com/evidence", responseType: "json" },
    ...input,
  });
}

test("current defaults use v2 while missing-version historical requirements remain pinned to v1", async () => {
  assert.doesNotThrow(() => verifyBuiltInEvidenceAdapterSourceAuthority());
  assert.equal(evidenceAdapterRegistry.resolve("runtime_variables").version, "schedio-evidence-adapter-v2");
  assert.equal(evidenceAdapterRegistry.resolve("public_http").version, "schedio-evidence-adapter-v2");
  assert.equal(
    evidenceAdapterRegistry.resolveHistoricalRequirement("runtime_variables").version,
    "schedio-evidence-adapter-v1",
  );
  assert.equal(
    evidenceAdapterRegistry.resolveHistoricalRequirement("public_http").version,
    "schedio-evidence-adapter-v1",
  );
  assert.equal(
    materializeEvidenceRequirementVersions([requirement({ adapterVersion: undefined })])[0]?.adapterVersion,
    "schedio-evidence-adapter-v2",
  );
  const descriptors = await evidenceAdapterRegistry.descriptors();
  for (const id of ["public_http", "runtime_variables"]) {
    const versions = descriptors.filter((item) => item.id === id);
    assert.deepEqual(versions.map((item) => item.version), [
      "schedio-evidence-adapter-v2",
      "schedio-evidence-adapter-v1",
    ]);
    assert.ok(versions.every((item) => item.defaultVersion === "schedio-evidence-adapter-v2"));
  }
  const canonicalDigests = Object.fromEntries(descriptors.map((item) => [
    `${item.id}@${item.version}`,
    item.implementationDigest,
  ]));
  assert.equal(
    canonicalDigests["runtime_variables@schedio-evidence-adapter-v1"],
    "sha256:0ce1b43f63fba42fdec4ff139f1bd8f9e163b51d8de01fdd474ddfe496f85931",
  );
  assert.equal(
    canonicalDigests["public_http@schedio-evidence-adapter-v1"],
    "sha256:a4008002a269f56308e515912e200c9b67f637826cec6f090aa837574298664b",
  );
  assert.equal(
    canonicalDigests["runtime_variables@schedio-evidence-adapter-v2"],
    "sha256:7510885c50804d8ae92f175c332c0cc0a13c1f2f35b2446c85c3f13b53a20cfe",
  );
  assert.equal(
    canonicalDigests["public_http@schedio-evidence-adapter-v2"],
    "sha256:11ec07b3391be2f5a7aeaf8ed5958ecda2bdc25a168d33d3273aaf792c18daca",
  );
});

test("reviewed loader aliases are accepted and preserved exactly while forged refs and authority fail closed", async () => {
  const legacyRequirement = requirement({ adapterVersion: "schedio-evidence-adapter-v1" });
  const canonicalRef = (await resolveEvidenceAdapterRefs([legacyRequirement]))[0]!;
  assert.equal(
    canonicalRef.implementationDigest,
    "sha256:0ce1b43f63fba42fdec4ff139f1bd8f9e163b51d8de01fdd474ddfe496f85931",
  );
  const nativeAlias = {
    ...canonicalRef,
    implementationDigest: "sha256:8f11b61fad0e5b71844296f4b35b8eead332efb87422554abe046ec30166244a",
  };
  const preserved = await collectEvidence({
    requirements: [legacyRequirement],
    variables: { position: "7" },
    capturedAt,
    expectedAdapterRefs: [nativeAlias],
  });
  assert.deepEqual(preserved.adapterRefs[0], nativeAlias);
  assert.deepEqual(preserved.items[0]?.adapterRef, nativeAlias);
  assert.equal(preserved.items[0]?.publisher, "user/runtime");
  assert.equal(Object.hasOwn(preserved.items[0] ?? {}, "publishedAt"), false);

  await assert.rejects(
    collectEvidence({
      requirements: [legacyRequirement],
      variables: { position: "7" },
      capturedAt,
      expectedAdapterRefs: [{ ...canonicalRef, implementationDigest: `sha256:${"f".repeat(64)}` }],
    }),
    (error: unknown) => (
      error instanceof Error
      && "code" in error
      && error.code === "EVIDENCE_ADAPTER_REF_MISMATCH"
    ),
  );

  const reviewedV2 = BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS.find((item) => (
    item.id === "runtime_variables" && item.version === "schedio-evidence-adapter-v2"
  ))!;
  async function forgedHandler(
    adapterRequirement: EvidenceRequirement,
    variables: Record<string, string>,
    adapterCapturedAt: string,
  ) {
    return reviewedV2.handler(adapterRequirement, variables, adapterCapturedAt);
  }
  assert.throws(
    () => createEvidenceAdapterRegistry([{
      ...reviewedV2,
      defaultVersion: reviewedV2.version,
      handler: forgedHandler,
    }]),
    (error: unknown) => (
      error instanceof Error
      && "code" in error
      && error.code === "EVIDENCE_ADAPTER_REVIEWED_SOURCE_MISMATCH"
    ),
  );
  async function forgedSha256(value: string) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  }
  assert.throws(
    () => createEvidenceAdapterRegistry([{
      ...reviewedV2,
      defaultVersion: reviewedV2.version,
      dependencySources: {
        ...reviewedV2.dependencySources,
        sha256: forgedSha256,
      },
    }]),
    (error: unknown) => (
      error instanceof Error
      && "code" in error
      && error.code === "EVIDENCE_ADAPTER_REVIEWED_SOURCE_MISMATCH"
    ),
  );
  assert.throws(
    () => createEvidenceAdapterRegistry([{
      ...reviewedV2,
      defaultVersion: reviewedV2.version,
      policy: {
        ...(reviewedV2.policy as Record<string, never>),
        forged: true,
      },
    }]),
    (error: unknown) => (
      error instanceof Error
      && "code" in error
      && error.code === "EVIDENCE_ADAPTER_REVIEWED_IDENTITY_MISMATCH"
    ),
  );
  assert.throws(
    () => createEvidenceAdapterRegistry([{
      ...reviewedV2,
      defaultVersion: reviewedV2.version,
      reviewedIdentity: {
        ...structuredClone(reviewedV2.reviewedIdentity!),
        publishedImplementationDigest: `sha256:${"e".repeat(64)}`,
        compatibleImplementationDigests: [
          ...reviewedV2.reviewedIdentity!.compatibleImplementationDigests,
          `sha256:${"e".repeat(64)}`,
        ],
      },
    }]),
    (error: unknown) => (
      error instanceof Error
      && "code" in error
      && error.code === "EVIDENCE_ADAPTER_REVIEWED_IDENTITY_UNREVIEWED"
    ),
  );
});

test("runtime evidence records exact provenance without synthetic publication metadata", async () => {
  const collected = await collectEvidence({
    requirements: [requirement()],
    variables: { position: "KODEX 미국S&P500 7개" },
    capturedAt,
  });
  assert.equal(collected.items.length, 1);
  const item = collected.items[0]!;
  assert.equal(item.adapterRef?.adapterId, "runtime_variables");
  assert.equal(item.adapterRef?.version, "schedio-evidence-adapter-v2");
  assert.match(item.adapterRef?.implementationDigest ?? "", /^sha256:[a-f0-9]{64}$/u);
  assert.equal(item.query, "exact source query");
  assert.equal(item.sourceType, "runtime_variable");
  assert.equal(item.sourceRef, "runtime:position");
  assert.equal(item.publisher, null);
  assert.equal(item.publishedAt, null);
  assert.equal(item.capturedAt, capturedAt);
  assert.equal(item.fetchStatus, "succeeded");
  assert.equal(item.freshness, "fresh");
  assert.equal(item.trustTier, "unverified");
  assert.match(item.contentHash ?? "", /^[a-f0-9]{64}$/u);

  const artifactItem = evidenceItemsForArtifact([item])[0]!;
  assert.equal(artifactItem.sourceType, "runtime_variable");
  assert.equal(artifactItem.publisher, null);
  assert.equal(artifactItem.publishedAt, null);
  assert.equal(evidencePublicationMetadataLabel(item.sourceType, item.publisher, "publisher"), "publisher 해당 없음");
  assert.equal(evidencePublicationMetadataLabel(item.sourceType, item.publishedAt, "publishedAt"), "publishedAt 해당 없음");

  const modelResult: ModelStructuredResult = {
    envelopeVersion: "2.0",
    headline: "Pinned evidence",
    executiveSummary: "Summary",
    detail: "Detail",
    changes: [],
    findings: [],
    actionItems: [],
    nextRunSuggestions: [],
    claims: [{ id: "claim-1", statement: "Position is pinned.", evidenceIds: [item.id], inference: false }],
    sources: [{ id: "source-1", evidenceId: item.id, title: item.title }],
    domainData: null,
  };
  const projected = projectStructuredResultSources({ result: modelResult, evidenceItems: [item] });
  assert.equal(projected.sources[0]?.sourceType, "runtime_variable");
  assert.equal(projected.sources[0]?.publisher, null);
  assert.equal(projected.sources[0]?.publishedAt, null);
});

test("public HTTP preserves supplied publication metadata and never invents hostname publisher", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "last-modified": "Wed, 29 Jul 2026 23:30:00 GMT" },
    });
    const withMetadata = await collectEvidence({
      requirements: [publicRequirement({
        config: {
          url: "https://example.com/evidence",
          responseType: "json",
          publisher: "Original Publisher",
        },
      })],
      variables: {},
      capturedAt,
    });
    assert.equal(withMetadata.items[0]?.publisher, "Original Publisher");
    assert.equal(withMetadata.items[0]?.publishedAt, "Wed, 29 Jul 2026 23:30:00 GMT");
    assert.equal(withMetadata.items[0]?.sourceRef, "https://example.com/evidence");
    assert.equal(withMetadata.items[0]?.query, "exact source query");
    assert.equal(withMetadata.items[0]?.freshness, "fresh");
    assert.equal(withMetadata.items[0]?.fetchStatus, "succeeded");
    assert.match(withMetadata.items[0]?.contentHash ?? "", /^[a-f0-9]{64}$/u);

    globalThis.fetch = async () => new Response("no publication metadata", { status: 200 });
    const withoutMetadata = await collectEvidence({
      requirements: [publicRequirement({ config: { url: "https://example.com/evidence", responseType: "text" } })],
      variables: {},
      capturedAt,
    });
    assert.equal(withoutMetadata.items[0]?.publisher, null);
    assert.equal(withoutMetadata.items[0]?.publishedAt, null);
    assert.equal(withoutMetadata.items[0]?.freshness, "unknown");
    assert.equal(
      evidencePublicationMetadataLabel("public_http", withoutMetadata.items[0]?.publisher, "publisher"),
      "publisher 정보 없음",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("public HTTP cancels an oversized streaming body and emits stable explicit failures", async () => {
  const originalFetch = globalThis.fetch;
  let canceled = false;
  try {
    globalThis.fetch = async () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(200 * 1024));
          controller.enqueue(new Uint8Array(100 * 1024));
        },
        cancel() {
          canceled = true;
        },
      });
      const response = new Response(body, { status: 200 });
      Object.defineProperty(response, "text", {
        value: () => { throw new Error("Response.text() must not be called"); },
      });
      return response;
    };
    const oversized = await collectEvidence({
      requirements: [publicRequirement()],
      variables: {},
      capturedAt,
    });
    assert.equal(canceled, true);
    assert.equal(oversized.items[0]?.fetchStatus, "failed");
    assert.equal(oversized.items[0]?.errorCode, "EVIDENCE_RESPONSE_TOO_LARGE");
    assert.equal(oversized.items[0]?.publisher, null);
    assert.equal(oversized.items[0]?.publishedAt, null);

    globalThis.fetch = async () => new Response(null, {
      status: 302,
      headers: { location: "https://example.org/redirected" },
    });
    const redirected = await collectEvidence({
      requirements: [publicRequirement()],
      variables: {},
      capturedAt,
    });
    assert.equal(redirected.items[0]?.fetchStatus, "failed");
    assert.equal(redirected.items[0]?.errorCode, "EVIDENCE_REDIRECT_BLOCKED");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("public URL and current failure contracts reject credentials, ports, private literals, and missing error codes", async () => {
  for (const url of [
    "https://user:secret@example.com/evidence",
    "https://example.com:8443/evidence",
    "http://127.0.0.1/evidence",
    "http://10.0.0.1/evidence",
    "http://[::1]/evidence",
  ]) {
    assert.throws(() => assertSafePublicUrl(url));
  }

  const currentSchema = BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS.find((item) => (
    item.id === "runtime_variables" && item.version === "schedio-evidence-adapter-v2"
  ))?.outputSchema;
  assert.ok(currentSchema);
  async function missingErrorCodeHandler(
    adapterRequirement: EvidenceRequirement,
    _variables: Record<string, string>,
    adapterCapturedAt: string,
  ) {
    return [{
      id: `${adapterRequirement.id}-failed`,
      requirementId: adapterRequirement.id,
      sourceType: "fixture",
      title: adapterRequirement.title,
      value: null,
      sourceRef: "fixture:failed",
      publisher: null,
      publishedAt: null,
      trustTier: "unverified" as const,
      freshness: "unknown" as const,
      fetchStatus: "failed" as const,
      capturedAt: adapterCapturedAt,
    }];
  }
  const registration: EvidenceAdapterRegistration = {
    id: "current_failure_fixture",
    version: "v2",
    defaultVersion: "v2",
    configSchema: { type: "object", additionalProperties: false },
    outputSchema: currentSchema,
    trustPolicy: {
      description: "Current failure contract fixture.",
      allowedTrustTiers: ["trusted"],
      networkAccess: "none",
      codePolicy: "trusted_server_only",
    },
    handler: missingErrorCodeHandler,
  };
  const registry = createEvidenceAdapterRegistry([registration]);
  await assert.rejects(
    collectEvidence({
      requirements: [requirement({
        adapterId: registration.id,
        adapterVersion: registration.version,
      })],
      variables: {},
      capturedAt,
    }, registry),
    (error: unknown) => (
      error instanceof Error
      && "code" in error
      && error.code === "EVIDENCE_ADAPTER_OUTPUT_INVALID"
    ),
  );
});

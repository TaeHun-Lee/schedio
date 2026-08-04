import assert from "node:assert/strict";
import test from "node:test";
import {
  listDomainPacks,
  registerDomainPack,
  resolveDomainPackPublicationEvaluator,
  resolveDomainPack,
  type DomainPack,
} from "../lib/domainRegistry.ts";
import {
  assertPinnedPublicationPipeline,
  assertStoredPublicationDecision,
  evaluatePublication,
  GENERIC_PUBLICATION_EVALUATOR_REF,
  publicationPipelineIdentity,
  PublicationEvaluatorError,
  type TrustedPublicationEvaluatorRegistration,
} from "../lib/publicationEvaluator.ts";
import {
  collectEvidence,
  BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS,
  createTrustedServerEvidenceInput,
  assertEvidenceInputAuthorities,
  resolveEvidenceAdapterRefs,
} from "../lib/evidenceFabric.ts";
import { DEFAULT_EVIDENCE_QUALITY_POLICY } from "../lib/evidenceQuality.ts";
import {
  createDeclarativePublicationPolicyIdentity,
  createTrustedPublicationPolicyRef,
  DEFAULT_DECLARATIVE_PUBLICATION_POLICY,
} from "../lib/declarativePublicationPolicy.ts";
import { evaluateEvidenceQuality } from "../lib/evidenceQuality.ts";
import { PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V24 } from "../lib/domainPacks/portfolioTrackerV24.ts";
import {
  PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26,
  PORTFOLIO_MARKET_PROVIDER_REF_V26,
  portfolioTrackerPackV26,
} from "../lib/domainPacks/portfolioTrackerV26.ts";
import { collectExecutionContext } from "../lib/server/inputAdapters.ts";
import { automationFixture } from "./fixtures.ts";
import type { RunTrigger } from "../types/automation.ts";
import type { StructuredResult } from "../types/automation.ts";
import type {
  EvidenceItem,
  EvidenceQualityDecision,
  JsonValue,
  PackPublicationEvaluatorRef,
} from "../types/domain.ts";

const policyRef = {
  domainDefinitionVersionId: "domain-v1",
  domainDefinitionVersion: 1,
  contractVersion: "1.0" as const,
  policyVersion: "1.0.0",
  policyDigest: `sha256:${"1".repeat(64)}`,
  evaluatorVersion: "schedio-evidence-quality-evaluator-v1",
};

function qualityDecision(
  items: EvidenceItem[],
  outcome: EvidenceQualityDecision["outcome"] = "pass",
  requirementIds = ["runtime-variables", "portfolio-market-snapshot"],
): EvidenceQualityDecision {
  return {
    outcome,
    policyRef,
    violations: [],
    requirementIds,
    evidenceItemIds: items.map((item) => item.id),
  };
}

const baseResult: StructuredResult = {
  envelopeVersion: "2.0",
  headline: "Scenario discussion",
  executiveSummary: "A scenario and risk discussion without a concrete action.",
  changes: [],
  findings: [],
  actionItems: [],
  nextRunSuggestions: [],
  claims: [],
  sources: [],
  domainData: { discussion: "Conditions may change." },
  detail: "Discussion only.",
};

const marketEvidence: EvidenceItem = {
  id: "market-evidence-1",
  requirementId: "portfolio-market-snapshot",
  sourceType: "portfolio_market_snapshot",
  title: "Current market context",
  value: { symbol: "ABC", price: 100, asOf: "2026-07-29T00:00:00.000Z" },
  sourceRef: "server-owned:portfolio.market_snapshot:ABC",
  publisher: "trusted/portfolio-pack",
  publishedAt: "2026-07-29T00:00:00.000Z",
  capturedAt: "2026-07-29T00:00:00.000Z",
  trustTier: "primary",
  freshness: "fresh",
  fetchStatus: "succeeded",
  adapterRef: PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V24,
};

function actionableResult(evidenceIds: string[] = []): StructuredResult {
  return {
    ...baseResult,
    claims: evidenceIds.length ? [{
      id: "claim-1",
      statement: "The proposed action uses the pinned current context.",
      evidenceIds,
      inference: false,
    }] : [],
    sources: evidenceIds.map((evidenceId, index) => ({
      id: `source-${index + 1}`,
      evidenceId,
      title: "Pinned source",
      publisher: null,
      publishedAt: null,
      url: null,
      capturedAt: marketEvidence.capturedAt,
      freshness: "fresh" as const,
      fetchStatus: "succeeded" as const,
      trustTier: "primary" as const,
      sourceType: marketEvidence.sourceType,
      sourceRef: null,
      requirementId: marketEvidence.requirementId ?? null,
      contentHash: null,
    })),
    domainData: {
      proposedActions: [{ side: "buy", quantity: 2, price: 100, evidenceIds }],
    },
  };
}

function resultForAction(action: Record<string, JsonValue>, linkedEvidenceIds: string[] = []) {
  const result = actionableResult(linkedEvidenceIds);
  result.domainData = {
    proposedActions: [{ ...action, evidenceIds: linkedEvidenceIds }],
  };
  return result;
}

function resultForGenericAction(linkedEvidenceIds: string[] = []) {
  const result = actionableResult(linkedEvidenceIds);
  result.actionItems = [{
    id: "generic-action-1",
    title: "Structured action",
    description: "Pack-owned action evidence mapping is required.",
    priority: "high",
  }];
  result.domainData = {
    actionItemEvidence: { "generic-action-1": linkedEvidenceIds },
  };
  return result;
}

test("DomainRegistry alone owns exact evaluator registration and rolls failed registration back", () => {
  const unique = `publication-owner-${Date.now()}`;
  const definition: DomainPack = {
    id: unique,
    name: "Publication owner",
    description: "Trusted test Pack",
    kind: "predefined",
    manifest: {
      id: unique,
      version: "1.0.0",
      contractVersion: "1.0",
      implementationDigest: `sha256:${"a".repeat(64)}`,
      capabilities: ["validator", "evaluator"],
    },
    dataRequirements: [],
    evidenceRequirements: [],
    evidenceQualityPolicy: structuredClone(DEFAULT_EVIDENCE_QUALITY_POLICY),
    publicationEvaluator: {
      id: `${unique}-quality`,
      version: "1.0.0",
      implementationDigest: `sha256:${"b".repeat(64)}`,
      evaluate: () => ({ outcome: "pass", violations: [] }),
    },
  };
  const fabricated = {
    ...definition,
    publicationEvaluatorRef: {
      id: definition.publicationEvaluator!.id,
      version: definition.publicationEvaluator!.version,
      implementationDigest: definition.publicationEvaluator!.implementationDigest,
      packRef: {
        id: definition.id,
        version: definition.manifest.version,
        contractVersion: definition.manifest.contractVersion,
        implementationDigest: definition.manifest.implementationDigest,
      },
    },
  };
  assert.throws(() => publicationPipelineIdentity(fabricated), (error: unknown) => (
    error instanceof PublicationEvaluatorError && error.code === "PUBLICATION_EVALUATOR_PACK_BINDING_INVALID"
  ));

  registerDomainPack(definition);
  const exact = resolveDomainPack({
    id: definition.id,
    version: definition.manifest.version,
    contractVersion: definition.manifest.contractVersion,
    implementationDigest: definition.manifest.implementationDigest,
  });
  assert.doesNotThrow(() => publicationPipelineIdentity(exact));
  assert.throws(() => resolveDomainPackPublicationEvaluator(exact, {
    ...exact.publicationEvaluatorRef!,
    implementationDigest: `sha256:${"f".repeat(64)}`,
  }), (error: unknown) => (
    error instanceof PublicationEvaluatorError && error.code === "PUBLICATION_EVALUATOR_REF_MISMATCH"
  ));
  assert.throws(() => resolveDomainPackPublicationEvaluator(
    resolveDomainPack("generic"),
    fabricated.publicationEvaluatorRef,
  ), (error: unknown) => (
    error instanceof PublicationEvaluatorError && error.code === "PUBLICATION_EVALUATOR_NOT_FOUND"
  ));
  assert.throws(() => publicationPipelineIdentity({ ...exact }), (error: unknown) => (
    error instanceof PublicationEvaluatorError && error.code === "PUBLICATION_EVALUATOR_PACK_BINDING_INVALID"
  ));
  assert.throws(() => publicationPipelineIdentity({
    ...exact,
    manifest: { ...exact.manifest, implementationDigest: `sha256:${"c".repeat(64)}` },
  }), (error: unknown) => (
    error instanceof PublicationEvaluatorError && error.code === "PUBLICATION_EVALUATOR_PACK_BINDING_INVALID"
  ));
  assert.throws(() => registerDomainPack(definition), (error: unknown) => (
    error instanceof PublicationEvaluatorError && error.code === "PUBLICATION_EVALUATOR_DUPLICATE"
  ));

  const rollbackId = `${unique}-rollback`;
  const invalid: DomainPack = {
    ...definition,
    id: rollbackId,
    manifest: {
      ...definition.manifest,
      id: rollbackId,
      implementationDigest: `sha256:${"d".repeat(64)}`,
    },
    publicationEvaluator: {
      ...definition.publicationEvaluator!,
      id: `${rollbackId}-quality`,
      version: "!invalid",
    },
  };
  assert.throws(() => registerDomainPack(invalid), (error: unknown) => (
    error instanceof PublicationEvaluatorError && error.code === "PUBLICATION_EVALUATOR_REGISTRATION_INVALID"
  ));
  registerDomainPack({
    ...invalid,
    publicationEvaluator: { ...invalid.publicationEvaluator!, version: "1.0.0" },
  });
  assert.equal(resolveDomainPack(rollbackId).manifest.implementationDigest, invalid.manifest.implementationDigest);

  const adapterRollbackId = `${unique}-adapter-rollback`;
  const adapterRollback: DomainPack = {
    ...definition,
    id: adapterRollbackId,
    manifest: {
      ...definition.manifest,
      id: adapterRollbackId,
      implementationDigest: `sha256:${"e".repeat(64)}`,
    },
    publicationEvaluator: {
      ...definition.publicationEvaluator!,
      id: `${adapterRollbackId}-quality`,
    },
    evidenceAdapters: [BUILT_IN_EVIDENCE_ADAPTER_REGISTRATIONS[0]],
  };
  assert.throws(() => registerDomainPack(adapterRollback), /이미 등록/);
  registerDomainPack({ ...adapterRollback, evidenceAdapters: undefined });
  assert.equal(resolveDomainPack(adapterRollbackId).id, adapterRollbackId);
});

test("publication evaluator registration snapshots descriptors once and never invokes accessors", () => {
  const evaluatorId = `publication-snapshot-${process.pid}-${Date.now()}`;
  const originalDependency = function originalDependency() { return "reviewed"; };
  const alteredDependency = function alteredDependency() { return "altered"; };
  const originalEvaluate: TrustedPublicationEvaluatorRegistration["evaluate"] = () => ({
    outcome: "pass",
    violations: [],
  });
  const alteredEvaluate: TrustedPublicationEvaluatorRegistration["evaluate"] = () => ({
    outcome: "blocked",
    violations: [],
  });
  const basePack = (publicationEvaluator: TrustedPublicationEvaluatorRegistration): DomainPack => ({
    id: evaluatorId,
    name: "Publication snapshot",
    description: "Descriptor snapshot test Pack",
    kind: "predefined",
    manifest: {
      id: evaluatorId,
      version: "1.0.0",
      contractVersion: "1.0",
      implementationDigest: `sha256:${"7".repeat(64)}`,
      capabilities: ["validator", "evaluator"],
    },
    dataRequirements: [],
    evidenceRequirements: [],
    evidenceQualityPolicy: structuredClone(DEFAULT_EVIDENCE_QUALITY_POLICY),
    publicationEvaluator,
  });

  let accessorReads = 0;
  const accessorEvaluator = Object.create(null) as TrustedPublicationEvaluatorRegistration;
  for (const [key, value] of Object.entries({
    id: `${evaluatorId}-quality`,
    version: "1.0.0",
    implementationDigest: `sha256:${"8".repeat(64)}`,
    dependencySources: { originalDependency },
  })) {
    Object.defineProperty(accessorEvaluator, key, { value, enumerable: true });
  }
  Object.defineProperty(accessorEvaluator, "evaluate", {
    enumerable: true,
    get() {
      accessorReads += 1;
      return accessorReads <= 2 ? originalEvaluate : alteredEvaluate;
    },
  });
  assert.throws(
    () => registerDomainPack(basePack(accessorEvaluator)),
    (error: unknown) => error instanceof PublicationEvaluatorError
      && error.code === "PUBLICATION_EVALUATOR_REGISTRATION_INVALID",
  );
  assert.equal(accessorReads, 0);

  let dependencyAccessorReads = 0;
  const dependencyAccessorEvaluator: TrustedPublicationEvaluatorRegistration = {
    id: `${evaluatorId}-quality`,
    version: "1.0.0",
    implementationDigest: `sha256:${"8".repeat(64)}`,
    evaluate: originalEvaluate,
    dependencySources: Object.defineProperty({}, "originalDependency", {
      enumerable: true,
      get() {
        dependencyAccessorReads += 1;
        return dependencyAccessorReads <= 2 ? originalDependency : alteredDependency;
      },
    }) as Readonly<Record<string, (...args: never[]) => unknown>>,
  };
  assert.throws(
    () => registerDomainPack(basePack(dependencyAccessorEvaluator)),
    (error: unknown) => error instanceof PublicationEvaluatorError
      && error.code === "PUBLICATION_EVALUATOR_REGISTRATION_INVALID",
  );
  assert.equal(dependencyAccessorReads, 0);

  let evaluateDescriptorReads = 0;
  let evaluateValueReads = 0;
  let dependencyDescriptorReads = 0;
  let dependencyValueReads = 0;
  const dependencyTarget = { originalDependency };
  const dependencyProxy = new Proxy(dependencyTarget, {
    get(target, property, receiver) {
      if (property === "originalDependency") dependencyValueReads += 1;
      return Reflect.get(target, property, receiver);
    },
    getOwnPropertyDescriptor(target, property) {
      if (property === "originalDependency") {
        dependencyDescriptorReads += 1;
        return {
          value: dependencyDescriptorReads === 1 ? originalDependency : alteredDependency,
          enumerable: true,
          configurable: true,
          writable: true,
        };
      }
      return Reflect.getOwnPropertyDescriptor(target, property);
    },
  });
  const evaluatorTarget = {
    id: `${evaluatorId}-quality`,
    version: "1.0.0",
    implementationDigest: `sha256:${"8".repeat(64)}`,
    dependencySources: dependencyProxy,
    evaluate: originalEvaluate,
  };
  const evaluatorProxy = new Proxy(evaluatorTarget, {
    get(target, property, receiver) {
      if (property === "evaluate") evaluateValueReads += 1;
      return Reflect.get(target, property, receiver);
    },
    getOwnPropertyDescriptor(target, property) {
      if (property === "evaluate") {
        evaluateDescriptorReads += 1;
        return {
          value: evaluateDescriptorReads === 1 ? originalEvaluate : alteredEvaluate,
          enumerable: true,
          configurable: true,
          writable: true,
        };
      }
      return Reflect.getOwnPropertyDescriptor(target, property);
    },
  });
  registerDomainPack(basePack(evaluatorProxy));
  const exact = resolveDomainPack({
    id: evaluatorId,
    version: "1.0.0",
    contractVersion: "1.0",
    implementationDigest: `sha256:${"7".repeat(64)}`,
  });
  const registered = resolveDomainPackPublicationEvaluator(exact, exact.publicationEvaluatorRef!);
  assert.equal(evaluateDescriptorReads, 1);
  assert.equal(dependencyDescriptorReads, 1);
  assert.equal(evaluateValueReads, 0);
  assert.equal(dependencyValueReads, 0);
  assert.equal(registered.evaluate, originalEvaluate);
  assert.notEqual(registered.evaluate, alteredEvaluate);
  assert.equal(registered.dependencySources?.originalDependency, originalDependency);
  assert.notEqual(registered.dependencySources?.originalDependency, alteredDependency);
  assert.equal(registered.evaluate({} as never).outcome, "pass");
});

test("generic validation runs first and a Pack evaluator can only make the outcome stricter", () => {
  let sawGenericSummary = false;
  const pack: DomainPack = {
    id: "publication-order-test",
    name: "Publication order test",
    description: "Trusted test-only Pack",
    kind: "predefined",
    manifest: {
      id: "publication-order-test",
      version: "1.0.0",
      contractVersion: "1.0",
      implementationDigest: `sha256:${"3".repeat(64)}`,
      capabilities: ["validator", "evaluator"],
    },
    dataRequirements: [],
    evidenceRequirements: [],
    evidenceQualityPolicy: structuredClone(DEFAULT_EVIDENCE_QUALITY_POLICY),
    publicationEvaluator: {
      id: "publication-order-quality",
      version: "1.0.0",
      implementationDigest: `sha256:${"4".repeat(64)}`,
      evaluate(input) {
        sawGenericSummary = input.genericSummary.schemaValid === false;
        return { outcome: "pass", violations: [] };
      },
    },
  };
  registerDomainPack(pack);
  const exact = resolveDomainPack({
    id: pack.id,
    version: pack.manifest.version,
    contractVersion: pack.manifest.contractVersion,
    implementationDigest: pack.manifest.implementationDigest,
  });
  const summary = evaluatePublication({
    pack: exact,
    result: baseResult,
    evidenceItems: [],
    schemaValid: false,
    evidenceQualityDecision: qualityDecision([]),
  });
  assert.equal(sawGenericSummary, true);
  assert.equal(summary.publicationDecision?.outcome, "blocked");
  assert.ok(summary.publicationDecision?.violations.some((item) => item.code === "RESULT_SCHEMA_INVALID"));

  const uncitedClaim = structuredClone(baseResult);
  uncitedClaim.claims = [{
    id: "claim-without-evidence",
    statement: "This claim has no pinned evidence.",
    evidenceIds: [],
    inference: false,
  }];
  const uncited = evaluatePublication({
    pack: exact,
    result: uncitedClaim,
    evidenceItems: [],
    schemaValid: true,
    evidenceQualityDecision: qualityDecision([]),
  });
  assert.equal(uncited.publicationDecision?.outcome, "blocked");
  assert.ok(uncited.publicationDecision?.violations.some((item) => (
    item.code === "RESULT_CITATION_COVERAGE_INSUFFICIENT"
  )));

  const insufficient = evaluatePublication({
    pack: exact,
    result: baseResult,
    evidenceItems: [],
    schemaValid: true,
    evidenceQualityDecision: qualityDecision([], "data_insufficient"),
  });
  assert.equal(insufficient.publicationDecision?.outcome, "data_insufficient");
  const failed = evaluatePublication({
    pack: exact,
    result: baseResult,
    evidenceItems: [],
    schemaValid: true,
    evidenceQualityDecision: qualityDecision([], "fail"),
  });
  assert.equal(failed.publicationDecision?.outcome, "blocked");
});

test("declarative policy is pinned between generic validation and a monotonic trusted Pack evaluator", async () => {
  const pack = resolveDomainPack("generic");
  const policy = {
    ...structuredClone(DEFAULT_DECLARATIVE_PUBLICATION_POLICY),
    policyVersion: "user-required-risk-section-v1",
    requiredSections: [{ pointer: "/domainData/riskFactors", operator: "non_empty" as const }],
  };
  const identity = await createDeclarativePublicationPolicyIdentity(policy);
  const policyRef = await createTrustedPublicationPolicyRef({
    domainDefinitionVersionId: "domain-user-v2",
    domainDefinitionVersion: 2,
    policy,
    storedPolicyDigest: identity.policyDigest,
    storedEvaluatorVersion: identity.evaluatorVersion,
  });
  const summary = evaluatePublication({
    pack,
    result: baseResult,
    evidenceItems: [],
    schemaValid: true,
    evidenceQualityDecision: qualityDecision([]),
    declarativePolicy: policy,
    declarativePolicyRef: policyRef,
  });
  assert.equal(summary.publicationDecision?.outcome, "blocked");
  assert.deepEqual(summary.publicationDecision?.declarativePolicyRef, policyRef);
  assert.match(summary.publicationDecision!.pipelineIdentity, /^schedio-publication-pipeline-v2:/);
  assert.ok(summary.publicationDecision?.violations.some((item) => item.code === "DECLARATIVE_REQUIRED_RESULT_SECTION"));
  assert.doesNotThrow(() => assertPinnedPublicationPipeline(pack, summary.publicationDecision!.pipelineIdentity, { policyRef }));
  assert.throws(() => assertPinnedPublicationPipeline(pack, summary.publicationDecision!.pipelineIdentity, {
    policyRef: { ...policyRef, policyDigest: `sha256:${"f".repeat(64)}` },
  }), /pinned publication pipeline/i);
});

test("explicit evaluator references fail closed while Generic has a no-code safe path", () => {
  const generic = resolveDomainPack("generic");
  const genericIdentity = publicationPipelineIdentity(generic);
  assert.doesNotThrow(() => assertPinnedPublicationPipeline(generic, genericIdentity));
  assert.throws(() => assertPinnedPublicationPipeline(generic, `${genericIdentity}-forged`), (error: unknown) => (
    error instanceof PublicationEvaluatorError && error.code === "PUBLICATION_PIPELINE_IDENTITY_MISMATCH"
  ));
  const listedGeneric = listDomainPacks().find((pack) => pack.id === "generic")!;
  assert.equal(Object.hasOwn(listedGeneric as object, "publicationEvaluator"), false);
  assert.equal(listedGeneric.publicationEvaluatorRef, undefined);
  assert.throws(() => publicationPipelineIdentity({
    ...listedGeneric,
    manifest: { ...listedGeneric.manifest, capabilities: [...listedGeneric.manifest.capabilities, "evaluator"] },
  }), (error: unknown) => (
    error instanceof PublicationEvaluatorError && error.code === "PUBLICATION_EVALUATOR_REF_MISSING"
  ));
});

test("Portfolio publication distinguishes exact trusted market evidence from ordinary adapters", async () => {
  const latest = resolveDomainPack("portfolio-tracker");
  assert.equal(latest.manifest.version, "2.7.0");
  const pack = resolveDomainPack({
    id: "portfolio-tracker",
    version: "2.4.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:85950e6eccb4d1fe8981e632b0c48b7f5fc490aafd212e882cd635765f92f56e",
  });
  assert.equal(pack.manifest.version, "2.4.0");
  const marketRequirement = pack.evidenceRequirements.find((item) => item.id === "portfolio-market-snapshot")!;
  const refs = await resolveEvidenceAdapterRefs(pack.evidenceRequirements);
  assert.deepEqual(
    refs.find((ref) => ref.adapterId === PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V24.adapterId),
    PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V24,
  );
  const trustedInput = createTrustedServerEvidenceInput({
    namespace: "portfolio.market_snapshot",
    publisher: "trusted/portfolio-pack",
    values: {
      snapshot: { symbol: "ABC", price: 100, asOf: marketEvidence.capturedAt },
    },
  });
  const collected = await collectEvidence({
    requirements: [marketRequirement],
    variables: { portfolioMarketSnapshot: JSON.stringify({ symbol: "FORGED", price: 1, asOf: marketEvidence.capturedAt }) },
    capturedAt: marketEvidence.capturedAt,
    serverInputs: [trustedInput],
  });
  assert.equal(collected.items.length, 1);
  assert.deepEqual(collected.items[0].adapterRef, PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V24);
  assert.equal((collected.items[0].value as Record<string, JsonValue>).symbol, "ABC");
  assert.equal(collected.items[0].requirementId, marketRequirement.id);
  assert.equal(collected.items[0].freshness, "fresh");

  const exactDecision = evaluateEvidenceQuality({
    policy: pack.evidenceQualityPolicy,
    policyRef,
    requirements: [marketRequirement],
    evidenceItems: collected.items,
    evidenceAdapterRefs: collected.adapterRefs,
  });
  assert.equal(evaluatePublication({
    pack,
    result: resultForAction({ side: "buy", symbol: "ABC", quantity: 2, price: 100 }, [collected.items[0].id]),
    evidenceItems: collected.items,
    schemaValid: true,
    evidenceQualityDecision: exactDecision,
  }).publicationDecision?.outcome, "pass");

  const discussion = evaluatePublication({
    pack,
    result: baseResult,
    evidenceItems: [],
    schemaValid: true,
    evidenceQualityDecision: qualityDecision([]),
  });
  assert.equal(discussion.publicationDecision?.outcome, "pass");

  const allowed = evaluatePublication({
    pack,
    result: actionableResult([marketEvidence.id]),
    evidenceItems: [marketEvidence],
    schemaValid: true,
    evidenceQualityDecision: qualityDecision([marketEvidence]),
  });
  assert.equal(allowed.publicationDecision?.outcome, "pass");
  assert.deepEqual(allowed.publicationDecision?.packEvaluatorRef, pack.publicationEvaluatorRef);

  const ordinaryRuntimeItem: EvidenceItem = {
    ...marketEvidence,
    id: "ordinary-runtime",
    requirementId: "runtime-variables",
    sourceType: "runtime_variable",
    title: "User note",
    value: "no market quote here",
    adapterRef: {
      adapterId: "runtime_variables",
      version: "schedio-evidence-adapter-v1",
      implementationDigest: `sha256:${"2".repeat(64)}`,
    },
  };
  const attacks: EvidenceItem[] = [
    ordinaryRuntimeItem,
    { ...marketEvidence, id: "public-http", adapterRef: { adapterId: "public_http", version: "schedio-evidence-adapter-v1", implementationDigest: `sha256:${"3".repeat(64)}` } },
    { ...marketEvidence, id: "forged-digest", adapterRef: { ...PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V24, implementationDigest: `sha256:${"4".repeat(64)}` } },
    { ...marketEvidence, id: "wrong-requirement", requirementId: "runtime-variables" },
    { ...marketEvidence, id: "stale-market", freshness: "stale" },
    { ...marketEvidence, id: "failed-market", fetchStatus: "failed", errorCode: "FIXTURE_FAILURE" },
  ];
  for (const item of attacks) {
    const result = resultForAction({ side: "buy", symbol: "ABC", quantity: 2, price: 100 }, [item.id]);
    const decision = evaluatePublication({
      pack,
      result,
      evidenceItems: [item],
      schemaValid: true,
      evidenceQualityDecision: qualityDecision([item]),
    });
    assert.equal(decision.publicationDecision?.outcome, "blocked", item.id);
  }
  assert.equal(evaluatePublication({
    pack,
    result: resultForAction({ side: "buy", symbol: "ABC", quantity: 2, price: 100 }),
    evidenceItems: [marketEvidence],
    schemaValid: true,
    evidenceQualityDecision: qualityDecision([marketEvidence]),
  }).publicationDecision?.outcome, "blocked");
  assert.equal(evaluatePublication({
    pack,
    result: resultForAction({ side: "buy", symbol: "ABC", quantity: 2, price: 100 }, [marketEvidence.id]),
    evidenceItems: [marketEvidence],
    schemaValid: true,
    evidenceQualityDecision: qualityDecision([]),
  }).publicationDecision?.outcome, "blocked");
});

test("caller ingress cannot promote forged market input and legacy v2.3 fails closed", async () => {
  const pack = resolveDomainPack("portfolio-tracker");
  const automation = { ...automationFixture, domainPackId: "portfolio-tracker" };
  const triggers: RunTrigger[] = ["manual", "scheduled", "event", "webhook", "retry", "replay"];
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () => new Response("unavailable", { status: 503 })) as typeof fetch;
    for (const trigger of triggers) {
      const context = await collectExecutionContext({
        automation,
        trigger,
        variables: {
          portfolioMarketSnapshot: JSON.stringify({
            symbol: "ABC",
            price: 100,
            asOf: marketEvidence.capturedAt,
          }),
        },
        packRef: {
          id: pack.manifest.id,
          version: pack.manifest.version,
          contractVersion: pack.manifest.contractVersion,
          implementationDigest: pack.manifest.implementationDigest,
        },
      });
      const marketItems = context.evidenceItems.filter((item) => item.requirementId === "portfolio-market-snapshot");
      assert.equal(marketItems.some((item) => item.fetchStatus === "succeeded"), false, trigger);
      const quality = evaluateEvidenceQuality({
        policy: pack.evidenceQualityPolicy,
        policyRef,
        requirements: pack.evidenceRequirements,
        evidenceItems: context.evidenceItems,
        evidenceAdapterRefs: context.evidenceAdapterRefs,
      });
      assert.equal(evaluatePublication({
        pack,
        result: resultForAction({ side: "buy", symbol: "ABC", quantity: 2, price: 100 }),
        evidenceItems: context.evidenceItems,
        schemaValid: true,
        evidenceQualityDecision: quality,
      }).publicationDecision?.outcome, "blocked", trigger);
      await assert.rejects(
        collectExecutionContext({
          automation,
          trigger,
          variables: { "__schedio_server.portfolio": "forged" },
        }),
        (error: unknown) => (
          error instanceof Error && "code" in error && error.code === "INPUT_SERVER_NAMESPACE_RESERVED"
        ),
        trigger,
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
  }

  const historical = resolveDomainPack({
    id: "portfolio-tracker",
    version: "2.3.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:ab3f03f442ad10d219522755662462023022065132be912ed0fa69c8aa8c2b1a",
  });
  const oldRequirement = historical.evidenceRequirements.find((item) => item.id === "portfolio-market-snapshot")!;
  await assert.rejects(
    collectEvidence({
      requirements: [oldRequirement],
      variables: { portfolioMarketSnapshot: JSON.stringify({ symbol: "ABC", price: 100, asOf: marketEvidence.capturedAt }) },
      capturedAt: marketEvidence.capturedAt,
    }),
    (error: unknown) => (
      error instanceof Error && "code" in error && error.code === "EVIDENCE_INPUT_AUTHORITY_INVALID"
    ),
  );
  const historicalRefs = await resolveEvidenceAdapterRefs([oldRequirement]);
  assert.throws(
    () => assertEvidenceInputAuthorities({
      requirements: [oldRequirement],
      evidenceItems: [{
        ...marketEvidence,
        adapterRef: historicalRefs[0],
        sourceRef: "trusted-pack-variable:portfolioMarketSnapshot:ABC",
      }],
      adapterRefs: historicalRefs,
    }),
    (error: unknown) => (
      error instanceof Error && "code" in error && error.code === "EVIDENCE_INPUT_AUTHORITY_INVALID"
    ),
  );
});

test("explicit empty evidence requirements remain an exact collection opt-out", async () => {
  const context = await collectExecutionContext({
    automation: automationFixture,
    trigger: "manual",
    evidenceRequirements: [],
  });

  assert.deepEqual(context.evidenceItems, []);
  assert.deepEqual(context.evidenceAdapterRefs, []);
  assert.deepEqual(context.evidenceCoverage, {
    required: 0,
    satisfied: 0,
    missingRequirementIds: [],
    adapterObservationVersion: "schedio-adapter-observation-v1",
    adapterObservations: [],
  });
});

test("Portfolio Pack-owned action contract covers every structured action surface", () => {
  const pack = resolveDomainPack(portfolioTrackerPackV26.manifest);
  const exactMarketEvidence: EvidenceItem = {
    ...marketEvidence,
    adapterRef: PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26,
    providerRef: PORTFOLIO_MARKET_PROVIDER_REF_V26,
  };
  const variants: Array<[string, Record<string, JsonValue>]> = [
    ["buy", { side: "buy", symbol: "ABC", quantity: 2, price: 100 }],
    ["sell", { side: "sell", symbol: "ABC", quantity: 2, price: 100 }],
    ["hold", { side: "hold", symbol: "ABC", quantity: 2, price: 100 }],
    ["rebalance", { action: "rebalance", targetWeights: { ABC: 1 } }],
    ["target-allocation", { action: "target-allocation", targetAllocation: { ABC: 1 } }],
    ["implicit-targetWeights", { targetWeights: { ABC: 1 } }],
  ];
  for (const [label, action] of variants) {
    const blocked = evaluatePublication({
      pack,
      result: resultForAction(action),
      evidenceItems: [],
      schemaValid: true,
      evidenceQualityDecision: qualityDecision([]),
    });
    assert.equal(blocked.publicationDecision?.outcome, "blocked", label);
    const allowed = evaluatePublication({
      pack,
      result: resultForAction(action, [marketEvidence.id]),
      evidenceItems: [exactMarketEvidence],
      schemaValid: true,
      evidenceQualityDecision: qualityDecision([exactMarketEvidence]),
      evidenceAdapterRefs: [PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26],
    });
    assert.equal(allowed.publicationDecision?.outcome, "pass", label);
  }
  assert.equal(evaluatePublication({
    pack,
    result: resultForGenericAction(),
    evidenceItems: [],
    schemaValid: true,
    evidenceQualityDecision: qualityDecision([]),
  }).publicationDecision?.outcome, "blocked");
  assert.equal(evaluatePublication({
    pack,
    result: resultForGenericAction([marketEvidence.id]),
    evidenceItems: [exactMarketEvidence],
    schemaValid: true,
    evidenceQualityDecision: qualityDecision([exactMarketEvidence]),
    evidenceAdapterRefs: [PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V26],
  }).publicationDecision?.outcome, "pass");
});

test("historical Portfolio 2.2 identity and evaluator behavior remain byte-compatible", () => {
  const historical = resolveDomainPack({
    id: "portfolio-tracker",
    version: "2.2.0",
    contractVersion: "1.0",
    implementationDigest: "sha256:1f83e8473ddd4c04bc163173ab8dea805073c7711b025bf209b63a51ff0e9532",
  });
  const historicalItem: EvidenceItem = {
    ...marketEvidence,
    id: "historical-runtime-context",
    requirementId: "runtime-variables",
    sourceType: "runtime_variable",
    value: "historical v2.2 context",
    adapterRef: {
      adapterId: "runtime_variables",
      version: "schedio-evidence-adapter-v1",
      implementationDigest: `sha256:${"2".repeat(64)}`,
    },
  };
  const decision = evaluatePublication({
    pack: historical,
    result: actionableResult([historicalItem.id]),
    evidenceItems: [historicalItem],
    schemaValid: true,
    evidenceQualityDecision: qualityDecision([historicalItem], "pass", ["runtime-variables"]),
  });
  assert.equal(historical.publicationEvaluatorRef?.version, "1.0.0");
  assert.equal(decision.publicationDecision?.outcome, "pass");
});

test("model-forged decisions are ignored and stored outcome/violation tampering is detected", () => {
  const pack = resolveDomainPack("portfolio-tracker");
  const result = actionableResult();
  result.domainData = {
    ...(result.domainData as Record<string, unknown>),
    publicationDecision: { outcome: "pass", violations: [] },
  } as typeof result.domainData;
  const expected = evaluatePublication({
    pack,
    result,
    evidenceItems: [],
    schemaValid: true,
    evidenceQualityDecision: qualityDecision([]),
  });
  assert.equal(expected.publicationDecision?.outcome, "blocked");
  const forged = structuredClone(expected);
  forged.publicationDecision!.outcome = "pass";
  forged.publicationDecision!.violations = [];
  assert.throws(() => assertStoredPublicationDecision({
    pack,
    pinnedIdentity: expected.validatorVersion,
    summary: forged,
    expectedSummary: expected,
  }), (error: unknown) => (
    error instanceof PublicationEvaluatorError && error.code === "PUBLICATION_DECISION_INTEGRITY_FAILED"
  ));
});

test("exact publication refs and decisions remain byte-stable for same-evidence replay", () => {
  const pack = resolveDomainPack("portfolio-tracker");
  const input = {
    pack,
    result: actionableResult([marketEvidence.id]),
    evidenceItems: [marketEvidence],
    schemaValid: true,
    evidenceQualityDecision: qualityDecision([marketEvidence]),
  };
  const source = evaluatePublication(input);
  const replay = evaluatePublication({
    ...input,
    result: structuredClone(input.result),
    evidenceItems: structuredClone(input.evidenceItems),
    evidenceQualityDecision: structuredClone(input.evidenceQualityDecision),
  });
  assert.equal(JSON.stringify(replay.publicationDecision), JSON.stringify(source.publicationDecision));
  assert.equal(source.validatorVersion, publicationPipelineIdentity(pack));
  assert.deepEqual(source.publicationDecision?.genericEvaluatorRef, GENERIC_PUBLICATION_EVALUATOR_REF);
  const ref = source.publicationDecision?.packEvaluatorRef as PackPublicationEvaluatorRef;
  assert.doesNotThrow(() => assertPinnedPublicationPipeline(pack, source.validatorVersion));
  assert.deepEqual(ref.packRef, {
    id: pack.manifest.id,
    version: pack.manifest.version,
    contractVersion: pack.manifest.contractVersion,
    implementationDigest: pack.manifest.implementationDigest,
  });
});

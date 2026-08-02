import assert from "node:assert/strict";
import test from "node:test";
import { listDomainPacks, resolveDomainPack } from "../lib/domainRegistry.ts";
import {
  createEvidenceAdapterRegistry,
  materializeEvidenceRequirementVersions,
  resolveEvidenceAdapterRefs,
  validateCurrentEvidenceRequirements,
  validateEvidenceRequirements,
  type EvidenceAdapterRegistration,
} from "../lib/evidenceFabric.ts";
import {
  draftInitialMemoryKernel,
  projectPublicationEvaluatorAuthorityVerification,
} from "../lib/server/memoryKernelRepository.ts";
import { AppError } from "../lib/server/errors.ts";
import { validateAutomationPreview } from "../lib/server/validation.ts";
import type { EvidenceRequirement, JsonSchema } from "../types/domain.ts";

const EMPTY_OBJECT_SCHEMA: JsonSchema = {
  type: "object",
  additionalProperties: false,
};

const EMPTY_ARRAY_SCHEMA: JsonSchema = {
  type: "array",
  items: {},
};

function registration(version: string, defaultVersion = version): EvidenceAdapterRegistration {
  return {
    id: "authoring_fixture",
    version,
    defaultVersion,
    configSchema: EMPTY_OBJECT_SCHEMA,
    outputSchema: EMPTY_ARRAY_SCHEMA,
    trustPolicy: {
      description: `Authoring fixture ${version}`,
      allowedTrustTiers: ["primary"],
      networkAccess: "none",
      codePolicy: "trusted_server_only",
    },
    policy: { version },
    handler: async () => [],
  };
}

function requirement(adapterVersion?: string): EvidenceRequirement {
  return {
    id: "authoring-fixture",
    adapterId: "authoring_fixture",
    ...(adapterVersion === undefined ? {} : { adapterVersion }),
    title: "Authoring fixture",
    required: true,
    trustTier: "primary",
  };
}

function automationDraft(evidenceRequirement?: EvidenceRequirement) {
  return {
    name: "Exact evidence authoring",
    description: "Current authoring contract test",
    scheduleKind: "daily",
    weekdays: [],
    time: "09:00",
    timezone: "Asia/Seoul",
    holidayPolicy: "run",
    holidays: [],
    model: "gpt-test",
    outputTemplate: "report",
    initialPromptInstruction: "Summarize the pinned evidence.",
    initialOutputInstruction: "Return the required report envelope.",
    domain: {
      kind: "user_defined",
      packId: "generic",
      name: "Exact evidence domain",
      description: "Declarative user-defined domain",
      memorySchemaMode: "schemaless",
      dataRequirements: [],
      ...(evidenceRequirement === undefined ? {} : { evidenceRequirements: [evidenceRequirement] }),
      validationRules: [],
      feedbackMappings: [],
    },
    initialMemoryRecords: [],
    activate: false,
  };
}

function predefinedPortfolioDraft(evidenceRequirements?: EvidenceRequirement[]) {
  return {
    name: "Portfolio evidence omission",
    description: "Predefined requirements remain Pack-authoritative",
    scheduleKind: "daily" as const,
    weekdays: [],
    time: "09:00",
    timezone: "Asia/Seoul",
    holidayPolicy: "run" as const,
    holidays: [],
    model: "gpt-test",
    outputTemplate: "report" as const,
    initialPromptInstruction: "Summarize the pinned portfolio evidence.",
    initialOutputInstruction: "Return the required report envelope.",
    domain: {
      kind: "predefined" as const,
      packId: "portfolio-tracker",
      name: "Portfolio tracker",
      memorySchemaMode: "json_schema" as const,
      dataRequirements: ["portfolio_state", "market_context"],
      ...(evidenceRequirements === undefined ? {} : { evidenceRequirements }),
      validationRules: [],
      feedbackMappings: [],
    },
    initialMemoryRecords: [],
    activate: false,
  };
}

const actor = {
  ownerId: "owner@example.com",
  workspaceId: "personal:owner@example.com",
  displayName: "Owner",
};

test("current public authoring rejects missing, blank, unknown, config, and trust errors before persistence", () => {
  const base = {
    id: "runtime",
    adapterId: "runtime_variables",
    title: "Runtime variables",
    required: true,
    trustTier: "primary" as const,
  };
  for (const evidenceRequirement of [
    base,
    { ...base, adapterVersion: "" },
    { ...base, adapterVersion: "missing-version" },
    { ...base, adapterVersion: "schedio-evidence-adapter-v1", config: { unsupported: true } },
    { ...base, adapterVersion: "schedio-evidence-adapter-v1", trustTier: "unverified" as const },
  ]) {
    assert.throws(
      () => validateAutomationPreview(automationDraft(evidenceRequirement)),
      /adapterVersion|adapter version|등록되지 않은 Evidence adapter version|adapter config|trust tier/,
    );
  }
});

test("an exact current requirement is retained in the new DomainDefinition", async () => {
  const adapterVersion = "schedio-evidence-adapter-v1";
  const validated = validateAutomationPreview(automationDraft({
    id: "runtime",
    adapterId: "runtime_variables",
    adapterVersion,
    title: "Runtime variables",
    required: true,
    trustTier: "primary",
  }));
  const kernel = await draftInitialMemoryKernel({
    actor,
    automationId: "automation-exact-evidence",
    createInput: validated,
    now: "2026-07-30T00:00:00.000Z",
  });
  assert.equal(kernel.domain.evidenceRequirements[0]?.adapterVersion, adapterVersion);
  assert.deepEqual(kernel.domain.publicationEvaluatorAuthority, {
    contractVersion: "schedio-domain-publication-evaluator-authority-v1",
    packRef: kernel.domain.packRef,
    packEvaluatorRef: null,
  });
  assert.equal(
    projectPublicationEvaluatorAuthorityVerification(kernel.domain.publicationEvaluatorAuthority),
    "current_verified",
  );
  assert.equal(projectPublicationEvaluatorAuthorityVerification(null), "legacy_unverified");
});

test("omitted Predefined requirements remain absent through validation and materialize the exact Pack contract", async () => {
  const descriptor = listDomainPacks().find((item) => item.id === "portfolio-tracker");
  assert.ok(descriptor);
  const validated = validateAutomationPreview(predefinedPortfolioDraft());
  assert.ok(validated.domain);
  assert.equal(Object.prototype.hasOwnProperty.call(validated.domain, "evidenceRequirements"), false);

  const kernel = await draftInitialMemoryKernel({
    actor,
    automationId: "automation-predefined-evidence-omitted",
    createInput: validated,
    now: "2026-07-31T00:00:00.000Z",
  });
  assert.deepEqual(kernel.domain.evidenceRequirements, descriptor.evidenceRequirements);
  assert.ok(kernel.domain.evidenceRequirements.every((item) => (
    typeof item.adapterVersion === "string" && item.adapterVersion.length > 0
  )));
  assert.deepEqual(kernel.domain.publicationEvaluatorAuthority, {
    contractVersion: "schedio-domain-publication-evaluator-authority-v1",
    packRef: kernel.domain.packRef,
    packEvaluatorRef: descriptor.publicationEvaluatorRef,
  });
});

test("explicit authoritative Predefined requirements remain compatible with the UI create path", async () => {
  const descriptor = listDomainPacks().find((item) => item.id === "portfolio-tracker");
  assert.ok(descriptor);
  const requested = structuredClone(descriptor.evidenceRequirements);
  const validated = validateAutomationPreview(predefinedPortfolioDraft(requested));
  assert.deepEqual(validated.domain?.evidenceRequirements, requested);

  const kernel = await draftInitialMemoryKernel({
    actor,
    automationId: "automation-predefined-evidence-explicit",
    createInput: validated,
    now: "2026-07-31T00:00:00.000Z",
  });
  assert.deepEqual(kernel.domain.evidenceRequirements, requested);
});

test("explicit Predefined removal, addition, identity, trust, and freshness drift fail closed", async () => {
  const descriptor = listDomainPacks().find((item) => item.id === "portfolio-tracker");
  assert.ok(descriptor);
  const authoritative = structuredClone(descriptor.evidenceRequirements);
  assert.ok(authoritative.length > 0);
  const runtimeIndex = authoritative.findIndex((item) => item.adapterId === "runtime_variables");
  assert.notEqual(runtimeIndex, -1);

  const added = structuredClone(authoritative);
  added.push({ ...structuredClone(authoritative[0]), id: "unexpected-requirement" });
  const identityDrift = structuredClone(authoritative);
  identityDrift[0] = { ...identityDrift[0], title: `${identityDrift[0].title} changed` };
  const trustDrift = structuredClone(authoritative);
  trustDrift[runtimeIndex] = { ...trustDrift[runtimeIndex], trustTier: "trusted" };
  const freshnessDrift = structuredClone(authoritative);
  freshnessDrift[0] = {
    ...freshnessDrift[0],
    maxAgeMinutes: (freshnessDrift[0].maxAgeMinutes ?? 30) + 1,
  };

  for (const [index, requested] of [
    [],
    authoritative.slice(0, -1),
    added,
    identityDrift,
    trustDrift,
    freshnessDrift,
  ].entries()) {
    const validated = validateAutomationPreview(predefinedPortfolioDraft(requested));
    await assert.rejects(
      () => draftInitialMemoryKernel({
        actor,
        automationId: `automation-predefined-evidence-drift-${index}`,
        createInput: validated,
        now: "2026-07-31T00:00:00.000Z",
      }),
      (error: unknown) => error instanceof AppError
        && error.status === 400
        && error.code === "PREDEFINED_EVIDENCE_REQUIREMENT_MISMATCH",
    );
  }
});

test("Generic and User-defined omission keeps Pack defaults while explicit empty remains an exact opt-out", async () => {
  const genericDescriptor = listDomainPacks().find((item) => item.id === "generic");
  assert.ok(genericDescriptor);
  for (const kind of ["generic", "user_defined"] as const) {
    for (const explicit of [false, true]) {
      const base = automationDraft();
      const domain = {
        ...base.domain,
        kind,
        ...(explicit ? { evidenceRequirements: [] } : {}),
      };
      const validated = validateAutomationPreview({ ...base, domain });
      assert.equal(
        Object.prototype.hasOwnProperty.call(validated.domain, "evidenceRequirements"),
        explicit,
      );
      const kernel = await draftInitialMemoryKernel({
        actor,
        automationId: `automation-${kind}-${explicit ? "explicit" : "omitted"}`,
        createInput: validated,
        now: "2026-07-31T00:00:00.000Z",
      });
      assert.deepEqual(
        kernel.domain.evidenceRequirements,
        explicit
          ? []
          : materializeEvidenceRequirementVersions(genericDescriptor.evidenceRequirements),
      );
    }
  }
});

test("legacy unversioned requirements remain readable while current authoring pins the resolved version", async () => {
  const registry = createEvidenceAdapterRegistry([
    registration("v2"),
    registration("v10", "v2"),
  ]);
  const legacy = [requirement()];
  assert.deepEqual(validateEvidenceRequirements(legacy, registry), []);
  assert.match(validateCurrentEvidenceRequirements(legacy, registry).join(" "), /adapterVersion/);

  const currentDefinitionRequirements = materializeEvidenceRequirementVersions(legacy, registry);
  assert.equal(currentDefinitionRequirements[0].adapterVersion, "v2");
  const pinnedRefs = await resolveEvidenceAdapterRefs(currentDefinitionRequirements, registry);

  registry.setDefaultVersion("authoring_fixture", "v10");
  assert.equal(materializeEvidenceRequirementVersions(legacy, registry)[0].adapterVersion, "v10");
  assert.deepEqual(await resolveEvidenceAdapterRefs(legacy, registry), pinnedRefs);
  assert.deepEqual(await resolveEvidenceAdapterRefs(currentDefinitionRequirements, registry), pinnedRefs);
});

test("materialization validates config and trust against the selected current default", () => {
  const registry = createEvidenceAdapterRegistry([
    registration("v2"),
    {
      ...registration("v10", "v2"),
      trustPolicy: {
        description: "Current default permits trusted evidence only",
        allowedTrustTiers: ["trusted"],
        networkAccess: "none",
        codePolicy: "trusted_server_only",
      },
    },
  ]);
  const legacy = [requirement()];
  assert.deepEqual(validateEvidenceRequirements(legacy, registry), []);
  registry.setDefaultVersion("authoring_fixture", "v10");
  assert.throws(
    () => materializeEvidenceRequirementVersions(legacy, registry),
    /trust tier/,
  );
});

test("built-in v2 is selected only for current authoring while legacy active definitions stay on v1", async () => {
  const legacyRuntimeRequirement: EvidenceRequirement = {
    id: "runtime",
    adapterId: "runtime_variables",
    title: "Runtime variables",
    required: true,
    trustTier: "primary",
  };
  const historicalRef = (await resolveEvidenceAdapterRefs([legacyRuntimeRequirement]))[0];
  const currentRequirement = materializeEvidenceRequirementVersions([legacyRuntimeRequirement])[0];
  const currentRef = (await resolveEvidenceAdapterRefs([currentRequirement]))[0];

  assert.equal(historicalRef.version, "schedio-evidence-adapter-v1");
  assert.equal(currentRequirement.adapterVersion, "schedio-evidence-adapter-v2");
  assert.equal(currentRef.version, "schedio-evidence-adapter-v2");
  assert.notEqual(currentRef.implementationDigest, historicalRef.implementationDigest);
});

test("current Predefined Pack descriptors expose only exact registered adapter versions", () => {
  const immutablePortfolioPack = resolveDomainPack("portfolio-tracker");
  assert.ok(immutablePortfolioPack.evidenceRequirements.some((item) => item.adapterVersion === undefined));

  const descriptor = listDomainPacks().find((item) => item.id === "portfolio-tracker");
  assert.ok(descriptor);
  assert.ok(descriptor.evidenceRequirements.length > 0);
  assert.ok(descriptor.evidenceRequirements.every((item) => (
    typeof item.adapterVersion === "string" && item.adapterVersion.length > 0
  )));
});

import { portableSha256 } from "../lib/portableSourceIdentity.ts";
import { writeFile } from "node:fs/promises";
import { canonicalAuthorityJson, sourceAuthorityIdentity } from "../lib/trustedPackAuthority.ts";
import { computeTrustedEvidenceProviderIdentity } from "../lib/trustedEvidenceProviderRegistry.ts";
import { portfolioTrackerV26Authority } from "../lib/domainPacks/portfolioTrackerV26Authority.ts";
import {
  portfolioMarketEvidenceAdapterV27,
  portfolioPublicationEvaluatorV27,
  portfolioTrackerPackV27,
} from "../lib/domainPacks/portfolioTrackerV27.ts";
import { portfolioMarketProviderV27 } from "../lib/domainPacks/portfolioMarketProviderV27.ts";
import type { JsonValue } from "../types/domain.ts";
import type { TrustedSourceAuthority } from "../lib/trustedPackAuthority.ts";

function digest(value: string) {
  return `sha256:${portableSha256(value)}`;
}

function sourceVariants(source: (...args: never[]) => unknown) {
  return [digest(Function.prototype.toString.call(source))];
}

function reviewedVariants(
  source: (...args: never[]) => unknown,
  additional: readonly string[] | undefined,
) {
  return [...new Set([...sourceVariants(source), ...(additional ?? [])])];
}

interface SourceVariantAdditions {
  handler?: readonly string[];
  dependencies?: Readonly<Record<string, readonly string[]>>;
}

function sourceAuthority(
  handler: (...args: never[]) => unknown,
  dependencies: Readonly<Record<string, (...args: never[]) => unknown>> | undefined,
  additions: SourceVariantAdditions = {},
): TrustedSourceAuthority {
  return {
    handler: reviewedVariants(handler, additions.handler),
    dependencies: Object.fromEntries(Object.entries(dependencies ?? {}).map(([name, source]) => [
      name,
      reviewedVariants(source, additions.dependencies?.[name]),
    ])),
  };
}

function sourceGraph(authority: TrustedSourceAuthority) {
  return {
    handler: sourceAuthorityIdentity(authority.handler, "candidate handler"),
    dependencies: Object.fromEntries(Object.entries(authority.dependencies).sort(([left], [right]) => left.localeCompare(right)).map(([name, variants]) => [
      name,
      sourceAuthorityIdentity(variants, `candidate dependency ${name}`),
    ])),
  };
}

function canonicalAdapterDigest(authority: TrustedSourceAuthority) {
  const registration = portfolioMarketEvidenceAdapterV27;
  return digest(canonicalAuthorityJson({
    id: registration.id,
    version: registration.version,
    defaultVersion: registration.defaultVersion,
    configSchema: registration.configSchema,
    outputSchema: registration.outputSchema,
    trustPolicy: registration.trustPolicy as unknown as JsonValue,
    inputAuthority: (registration.inputAuthority ?? null) as unknown as JsonValue,
    policy: registration.policy ?? null,
    sources: sourceGraph(authority),
  } as unknown as JsonValue));
}

function canonicalEvaluatorDigest(authority: TrustedSourceAuthority) {
  return digest(canonicalAuthorityJson({
    id: portfolioPublicationEvaluatorV27.id,
    version: portfolioPublicationEvaluatorV27.version,
    sources: sourceGraph(authority),
  } as unknown as JsonValue));
}

function packContractValue() {
  const pack = portfolioTrackerPackV27;
  return {
    id: pack.id,
    name: pack.name,
    description: pack.description,
    kind: pack.kind,
    manifest: {
      id: pack.manifest.id,
      version: pack.manifest.version,
      contractVersion: pack.manifest.contractVersion,
      capabilities: pack.manifest.capabilities,
    },
    memorySchema: pack.memorySchema ?? null,
    reportSchema: pack.reportSchema ?? null,
    promptFragment: pack.promptFragment ?? null,
    ...(pack.previousRunContextPolicy === undefined ? {} : {
      previousRunContextPolicy: pack.previousRunContextPolicy,
    }),
    feedbackInputSchema: pack.feedbackInputSchema ?? null,
    memoryUiSchema: pack.memoryUiSchema ?? null,
    sampleMemoryOperations: pack.sampleMemoryOperations ?? null,
    dataRequirements: pack.dataRequirements,
    evidenceRequirements: pack.evidenceRequirements,
    evidenceQualityPolicy: pack.evidenceQualityPolicy,
    declarativePublicationPolicy: pack.declarativePublicationPolicy ?? null,
    ...(pack.calendarProviders === undefined ? {} : {
      calendarProviders: pack.calendarProviders.map((provider) => ({
        id: provider.id,
        version: provider.version,
        implementationDigest: provider.implementationDigest,
      })),
    }),
  } as unknown as JsonValue;
}

const providerSources = sourceAuthority(
  portfolioMarketProviderV27.acquire as (...args: never[]) => unknown,
  portfolioMarketProviderV27.dependencySources,
  {
    // Rolldown production (pretty/minified) identities are re-derived whenever
    // these source functions change. Inherited identities remain pinned to the
    // independently reviewed predecessor authority.
    handler: [
      "sha256:f9dae879f3a231ec781732a521749f9dc64539de1333fd9c266849d5aebd1255",
      "sha256:8f18a9b365e7390975a400084eabc96a5e810398c1140ad41e627ada94106317",
    ],
    dependencies: {
      deriveMarketUniverseV27: [
        "sha256:2884ba51929e44148ee1cadbfd93dbaeacdc645f0c93615649be7963226b5fca",
        "sha256:f619bd56176fa37bce3b1185449fcaefe385f944849083093cef2aacf99d3e14",
      ],
      enrichQuoteResultV27: [
        "sha256:8bfd7d8e4146e52edf161735292815fa1fe255652d7cd32d8853f042d004c1bf",
        "sha256:f93330e81b221642da7c9f2d33e447dcdccb8240f564a364d6ec86daa7a02336",
      ],
      derivePortfolioSymbolsV25: portfolioTrackerV26Authority.providers[0].sources.dependencies.derivePortfolioSymbols,
      acquireQuoteV25: portfolioTrackerV26Authority.providers[0].sources.dependencies.acquireQuote,
    },
  },
);
const adapterSources = sourceAuthority(
  portfolioMarketEvidenceAdapterV27.handler as (...args: never[]) => unknown,
  portfolioMarketEvidenceAdapterV27.dependencySources,
  {
    handler: [
      "sha256:944b6784e7968b02f5a30165820fcf8ee0bc69419270181eca01fc004d4b1cf2",
      "sha256:65ae3a84190f55fce9c3505af5f5cce3f8105af27e3e67f5b77df99df89a3a09",
    ],
    dependencies: {
      isObjectV27: [
        "sha256:b5c907953a32112ed7b20772a6f35ebebeeee1dd88b2911245345207dead266c",
        "sha256:91e15b2ed290dcc7dd9196fe0e6ac9257eb9baf94ee90f387ca511f92971c2f5",
      ],
      hasExactProviderRefV27: [
        "sha256:3026a3c085d4c6cb0b07a148a8d5564b64a003e9462e8fa512f2bb00e9e33aca",
        "sha256:9eabfcafac1ab5e02701b46e7b1743663f9d554ef3b3df06f20e4b7c261e1fb8",
      ],
      translateServerInputForV26: [
        "sha256:a2ef3b7cb7c61619064c2634d76963d859de61a3c10e74bdaf7b7288d3efd5ac",
        "sha256:a45a75adb9b03a50143f3989648308c0e3faee2e9553b1ec1da95e40b98344fc",
      ],
      enrichMarketValueV27: [
        "sha256:be827d8ed38d6e69942d7b8a53c3ed19d7e7ff84f0e6e427f17df396077342f2",
        "sha256:43afbd520b509c2333f0b112ebf838c13fd96d882b8cf6a5ac6003d6680755fc",
      ],
      translateEvidenceItemForV27: [
        "sha256:6c27cdde98592cae7b06023431f82f63f35267de43eda75536d616e6d78693b6",
        "sha256:caf33607346d9cfd114d804836a404a6d7176fa1d5cd17627be5e5f070888927",
      ],
      portfolioMarketEvidenceV26: portfolioTrackerV26Authority.adapters[0].sources.handler,
    },
  },
);
const evaluatorSources = sourceAuthority(
  portfolioPublicationEvaluatorV27.evaluate as (...args: never[]) => unknown,
  portfolioPublicationEvaluatorV27.dependencySources,
  {
    handler: [
      "sha256:2890c0c843e45b51e22b6cf3801be6b278b885ddce395e130c3143a50bf23cc0",
      "sha256:cfdd839f787bc8f2f7e61dc0a2dc7a9077b7d2d4bfe7d356fec76dd8470ff54f",
    ],
    dependencies: {
      isObjectV27: [
        "sha256:b5c907953a32112ed7b20772a6f35ebebeeee1dd88b2911245345207dead266c",
        "sha256:91e15b2ed290dcc7dd9196fe0e6ac9257eb9baf94ee90f387ca511f92971c2f5",
      ],
      hasExactAdapterRefV27: [
        "sha256:5a0f79a60a2f27ca9e4b964d42d14f1d9a3ffc305f011e3b8c6ba058de7dc571",
        "sha256:d3cabb1c6bb4e65d3921e160818b4a84130696bb607620aca252870f94afc93c",
      ],
      hasExactProviderRefV27: [
        "sha256:3026a3c085d4c6cb0b07a148a8d5564b64a003e9462e8fa512f2bb00e9e33aca",
        "sha256:9eabfcafac1ab5e02701b46e7b1743663f9d554ef3b3df06f20e4b7c261e1fb8",
      ],
      portfolioPublicationProvenanceViolationV27: [
        "sha256:41c59396d479a3b67f4bed1047bee7eb5ae6caf1c99b0592cbc5cdff1b51e5e4",
        "sha256:e251051a32297df4d4abddd4fddc6f33f27c3dd6662bb7a358123f2081f6884f",
      ],
      translateForV26: [
        "sha256:94e12db44abdb35a5746d247597759421a1d9efcf376fc3b557f75a084594c19",
        "sha256:ea998e5195b5520808a53b6ff66042151b857ca2d0f8ed04ea2e3a5552590632",
      ],
      translateViolationForV27: [
        "sha256:35da54e60058be4852331cf2630d0faad31f0c29d8a47ed85344acf5e42804bd",
        "sha256:866433051f2ea9ee8254532517fb3951f72a12f475395b21038cbe40e6eb8537",
      ],
      finiteNumberV27: [
        "sha256:e3864c4505f32a1bd40d0c7a1e9bffc2f203b90faa7bcb690033408e29ab3087",
        "sha256:3e6124aca6d850566e6496dc6bbdf8a871608a45ff657a3b846a53acb78be712",
      ],
      nearNumberV27: [
        "sha256:ed196c54c5ae889b66cde536d00695d545467d81470f69abef981dd1fa4ccc3b",
        "sha256:97c971d5e13306b745596b69147328d7f6a0ee2833c82f68c9c14ef45565618e",
      ],
      portfolioReportSafetyViolationsV27: [
        "sha256:ede68adba096b199d8698d9fa0bdf5cefe9a90dce1dd962bc30d6f6c8c26733e",
        "sha256:87a54f3d0f3d311ed5b6a78d9793d6d27ad35d306e15c1df918c2f9f75ba8a88",
      ],
      portfolioPublicationEvaluatorV26: portfolioTrackerV26Authority.evaluator!.sources.handler,
    },
  },
);
const providerIdentity = computeTrustedEvidenceProviderIdentity(portfolioMarketProviderV27, providerSources);
const adapterImplementationDigest = canonicalAdapterDigest(adapterSources);
const evaluatorImplementationDigest = canonicalEvaluatorDigest(evaluatorSources);
const contractDigest = digest(canonicalAuthorityJson(packContractValue()));
const adapters = [{
  id: portfolioMarketEvidenceAdapterV27.id,
  version: portfolioMarketEvidenceAdapterV27.version,
  implementationDigest: adapterImplementationDigest,
}];
const providers = [{
  id: portfolioMarketProviderV27.id,
  version: portfolioMarketProviderV27.version,
  ...providerIdentity,
}];
const evaluator = {
  id: portfolioPublicationEvaluatorV27.id,
  version: portfolioPublicationEvaluatorV27.version,
  implementationDigest: evaluatorImplementationDigest,
};
const bundleDigest = digest(canonicalAuthorityJson({
  contractDigest,
  adapters,
  providers,
  evaluator,
} as unknown as JsonValue));
const document = {
  contractVersion: "1.0",
  pack: {
    ref: {
      id: "portfolio-tracker",
      version: "2.7.0",
      contractVersion: "1.0",
      implementationDigest: bundleDigest,
    },
    basePackRef: portfolioTrackerV26Authority.pack.ref,
    inheritedImplementationKeys: ["validateRecord", "reduceMemory", "projectMemory", "collectInput", "feedbackAdapter"],
    contractDigest,
    bundleDigest,
  },
  providers: [{ ...providers[0], sources: providerSources }],
  adapters: [{ ...adapters[0], sources: adapterSources }],
  evaluator: { ...evaluator, sources: evaluatorSources },
} as unknown as JsonValue;

const constants = {
  pack: bundleDigest,
  providerImplementation: providerIdentity.implementationDigest,
  providerConfig: providerIdentity.configDigest,
  adapter: adapterImplementationDigest,
  evaluator: evaluatorImplementationDigest,
  authority: digest(canonicalAuthorityJson(document)),
};
const generated = {
  constants,
  document,
};

if (process.argv.includes("--write")) {
  const authoritySource = `import type { TrustedPackBundleAuthorityDocument } from "../trustedPackAuthority.ts";\nimport { defineImmutableBuiltIn } from "../immutableBuiltInDefinition.ts";\n\nexport const PORTFOLIO_V27_PACK_IMPLEMENTATION_DIGEST = ${JSON.stringify(constants.pack)};\nexport const PORTFOLIO_V27_PROVIDER_IMPLEMENTATION_DIGEST = ${JSON.stringify(constants.providerImplementation)};\nexport const PORTFOLIO_V27_PROVIDER_CONFIG_DIGEST = ${JSON.stringify(constants.providerConfig)};\nexport const PORTFOLIO_V27_ADAPTER_IMPLEMENTATION_DIGEST = ${JSON.stringify(constants.adapter)};\nexport const PORTFOLIO_V27_EVALUATOR_IMPLEMENTATION_DIGEST = ${JSON.stringify(constants.evaluator)};\n\nexport const portfolioTrackerV27Authority: TrustedPackBundleAuthorityDocument = defineImmutableBuiltIn<TrustedPackBundleAuthorityDocument>(${JSON.stringify(document, null, 2)}, "portfolio-tracker@2.7.0 authority");\n`;
  await writeFile(
    new URL("../lib/domainPacks/portfolioTrackerV27Authority.ts", import.meta.url),
    authoritySource,
    "utf8",
  );
  console.log(JSON.stringify({ written: true, constants }, null, 2));
} else {
  console.log(JSON.stringify(generated, null, 2));
}

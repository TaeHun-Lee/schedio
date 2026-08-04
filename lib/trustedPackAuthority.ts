import { snapshotStrictJsonData } from "./memoryUiSchema.ts";
import { portableSha256, type PortableSourceUnit } from "./portableSourceIdentity.ts";
import { AppError } from "./server/errors.ts";
import type { DomainPackRef, JsonValue } from "@/types/domain";

const DIGEST = /^sha256:[a-f0-9]{64}$/;

export interface TrustedSourceAuthority {
  handler: readonly string[];
  dependencies: Readonly<Record<string, readonly string[]>>;
}

export interface TrustedPackBundleAuthorityDocument {
  contractVersion: "1.0";
  pack: {
    ref: DomainPackRef;
    basePackRef: DomainPackRef;
    inheritedImplementationKeys: readonly string[];
    contractDigest: string;
    bundleDigest: string;
  };
  providers: readonly {
    id: string;
    version: string;
    implementationDigest: string;
    configDigest: string;
    sources: TrustedSourceAuthority;
  }[];
  adapters: readonly {
    id: string;
    version: string;
    implementationDigest: string;
    sources: TrustedSourceAuthority;
  }[];
  calendars?: readonly {
    id: string;
    version: string;
    implementationDigest: string;
    sources: TrustedSourceAuthority;
  }[];
  evaluator: {
    id: string;
    version: string;
    implementationDigest: string;
    sources: TrustedSourceAuthority;
  } | null;
}

// Opaque review anchors only. Domain-specific authority data remains in the
// Predefined Pack module and cannot mint a new anchor at runtime.
const REVIEWED_AUTHORITY_DIGESTS = new Set([
  "sha256:5e3e2b9e0d08c9e45bd2dfc86673cbe4536e73fd024c81c651866db91565a3f7",
  "sha256:af00386a7c9c1e0b3f0aae576c7a4307f1a1f57ea3b05647ddc46ff573dd8401",
  "sha256:6a904af61806bc37e491771414fa764edc2b2ae6fe692079c44a3ab16d8eae23",
  "sha256:a127cf1c6714021689397ba7577a3b23e7a3e2a45537b4a3bef7dd92f0f46965",
]);
const verifiedAuthorities = new WeakSet<object>();

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value;
  const stack: object[] = [value];
  const seen = new WeakSet<object>();
  while (stack.length) {
    const current = stack.pop()!;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(current))) {
      if ("value" in descriptor && typeof descriptor.value === "object" && descriptor.value !== null) {
        stack.push(descriptor.value);
      }
    }
    Object.freeze(current);
  }
  return value;
}

function lexical(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function canonicalAuthorityJson(value: JsonValue): string {
  if (Array.isArray(value)) return `[${value.map(canonicalAuthorityJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).sort(([left], [right]) => lexical(left, right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalAuthorityJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function assertSourceAuthority(value: TrustedSourceAuthority, label: string) {
  const entries = [["handler", value.handler] as const, ...Object.entries(value.dependencies)];
  if (!Array.isArray(value.handler) || typeof value.dependencies !== "object" || value.dependencies === null) {
    throw new AppError("TRUSTED_PACK_AUTHORITY_INVALID", `${label} source authority is invalid.`, 400);
  }
  for (const [name, variants] of entries) {
    if (!Array.isArray(variants) || variants.length === 0 || variants.some((item) => !DIGEST.test(item))) {
      throw new AppError("TRUSTED_PACK_AUTHORITY_INVALID", `${label}.${name} source variants are invalid.`, 400);
    }
  }
}

export type VerifiedTrustedPackAuthority = Readonly<{
  document: TrustedPackBundleAuthorityDocument;
  authorityDigest: string;
}>;

export function verifyTrustedPackAuthority(
  input: TrustedPackBundleAuthorityDocument,
): VerifiedTrustedPackAuthority {
  const document = deepFreeze(snapshotStrictJsonData(
    input as unknown as JsonValue,
    "Trusted Pack bundle authority",
  ) as unknown as TrustedPackBundleAuthorityDocument);
  if (document.contractVersion !== "1.0"
    || !DIGEST.test(document.pack.contractDigest)
    || !DIGEST.test(document.pack.bundleDigest)
    || document.pack.ref.implementationDigest !== document.pack.bundleDigest) {
    throw new AppError("TRUSTED_PACK_AUTHORITY_INVALID", "Trusted Pack bundle authority is invalid.", 400);
  }
  document.providers.forEach((entry) => assertSourceAuthority(entry.sources, `provider ${entry.id}`));
  document.adapters.forEach((entry) => assertSourceAuthority(entry.sources, `adapter ${entry.id}`));
  document.calendars?.forEach((entry) => assertSourceAuthority(entry.sources, `calendar ${entry.id}`));
  if (document.evaluator) assertSourceAuthority(document.evaluator.sources, `evaluator ${document.evaluator.id}`);
  const authorityDigest = `sha256:${portableSha256(canonicalAuthorityJson(document as unknown as JsonValue))}`;
  if (!REVIEWED_AUTHORITY_DIGESTS.has(authorityDigest)) {
    throw new AppError(
      "TRUSTED_PACK_AUTHORITY_UNREVIEWED",
      `Trusted Pack bundle authority is not independently reviewed (${authorityDigest}).`,
      400,
    );
  }
  const verified = Object.freeze({ document, authorityDigest });
  verifiedAuthorities.add(verified);
  return verified;
}

export function assertVerifiedTrustedPackAuthority(
  authority: VerifiedTrustedPackAuthority,
) {
  if (!verifiedAuthorities.has(authority)) {
    throw new AppError("TRUSTED_PACK_AUTHORITY_INVALID", "Trusted Pack authority proof is invalid.", 400);
  }
}

export function sourceIdentityFromAuthority(
  source: PortableSourceUnit,
  variantsInput: readonly string[],
  label: string,
) {
  if (typeof source !== "function") {
    throw new AppError("TRUSTED_SOURCE_IDENTITY_INVALID", `${label} source authority is invalid.`, 400);
  }
  const actual = `sha256:${portableSha256(Function.prototype.toString.call(source))}`;
  const identity = sourceAuthorityIdentity(variantsInput, label);
  const variants = [...new Set(variantsInput)].sort(lexical);
  if (!variants.includes(actual)) {
    throw new AppError("TRUSTED_SOURCE_IDENTITY_MISMATCH", `${label} does not match reviewed source.`, 400);
  }
  return identity;
}

export function sourceAuthorityIdentity(variantsInput: readonly string[], label: string) {
  const variants = [...new Set(variantsInput)].sort(lexical);
  if (variants.length === 0 || variants.some((item) => !DIGEST.test(item))) {
    throw new AppError("TRUSTED_SOURCE_IDENTITY_INVALID", `${label} source authority is invalid.`, 400);
  }
  return `sha256:${portableSha256(JSON.stringify(variants))}`;
}

export function assertExactSourceGraph(input: {
  handler: PortableSourceUnit;
  dependencies?: Readonly<Record<string, PortableSourceUnit>>;
  authority: TrustedSourceAuthority;
  label: string;
}) {
  const dependencyEntries = Object.entries(input.dependencies ?? {}).sort(([left], [right]) => lexical(left, right));
  const authorityEntries = Object.entries(input.authority.dependencies).sort(([left], [right]) => lexical(left, right));
  if (dependencyEntries.length !== authorityEntries.length
    || dependencyEntries.some(([name], index) => name !== authorityEntries[index][0])) {
    throw new AppError("TRUSTED_SOURCE_GRAPH_MISMATCH", `${input.label} dependency graph is not reviewed.`, 400);
  }
  return {
    handler: sourceIdentityFromAuthority(input.handler, input.authority.handler, `${input.label} handler`),
    dependencies: Object.fromEntries(dependencyEntries.map(([name, source], index) => [
      name,
      sourceIdentityFromAuthority(source, authorityEntries[index][1], `${input.label} dependency ${name}`),
    ])),
  };
}

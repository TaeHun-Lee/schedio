import { trustedEvidenceProviderRegistry } from "./domainRegistry.ts";
import {
  defaultTrustedProviderTransport,
  type TrustedProviderHttpTransport,
} from "./trustedEvidenceProviderRegistry.ts";
import { AppError } from "./server/errors.ts";
import type {
  DomainPackDescriptor,
  DomainPackRef,
  EvidenceItem,
  MemoryRecord,
  TrustedEvidenceProviderRef,
} from "@/types/domain";

function packKey(pack: DomainPackDescriptor | DomainPackRef) {
  const ref = "manifest" in pack ? pack.manifest : pack;
  return `${ref.id}\u0000${ref.version}\u0000${ref.contractVersion}\u0000${ref.implementationDigest}`;
}

function sameProviderRef(left: TrustedEvidenceProviderRef, right: TrustedEvidenceProviderRef) {
  return left.providerId === right.providerId
    && left.version === right.version
    && left.implementationDigest === right.implementationDigest
    && left.configDigest === right.configDigest
    && packKey(left.packRef) === packKey(right.packRef);
}

function assertExactRefs(pack: DomainPackDescriptor, expectedRefs: readonly TrustedEvidenceProviderRef[]) {
  const registered = trustedEvidenceProviderRegistry.refsForPack(pack);
  if (registered.length !== expectedRefs.length
    || registered.some((ref) => !expectedRefs.some((expected) => sameProviderRef(ref, expected)))) {
    throw new AppError("EVIDENCE_PROVIDER_REF_MISMATCH", "Pinned provider refs do not match the exact Pack.", 409);
  }
}

export async function acquirePackProviderInputs(input: {
  pack: DomainPackDescriptor;
  expectedRefs: readonly TrustedEvidenceProviderRef[];
  memoryRecords: readonly MemoryRecord[];
  capturedAt: string;
  credentialFor: (binding: string) => string | undefined;
  transport?: TrustedProviderHttpTransport;
}) {
  assertExactRefs(input.pack, input.expectedRefs);
  return Promise.all(input.expectedRefs.map(async (ref) => {
    const resolved = trustedEvidenceProviderRegistry.resolve(input.pack, ref);
    const credential = resolved.registration.secretBinding === null
      ? undefined
      : input.credentialFor(resolved.registration.secretBinding);
    return resolved.registration.acquire({
      capturedAt: input.capturedAt,
      memoryRecords: input.memoryRecords,
      credential,
      transport: input.transport ?? defaultTrustedProviderTransport,
    }, resolved.ref);
  }));
}

export function evidenceProviderReadiness(
  packs: readonly DomainPackDescriptor[],
  credentialConfigured: (binding: string) => boolean,
) {
  return packs.flatMap((pack) => trustedEvidenceProviderRegistry.refsForPack(pack).map((ref) => {
    const resolved = trustedEvidenceProviderRegistry.resolve(pack, ref);
    return Object.freeze({
      providerId: ref.providerId,
      version: ref.version,
      configured: resolved.registration.secretBinding === null
        || credentialConfigured(resolved.registration.secretBinding),
    });
  }));
}

export function assertPackEvidenceProviderRefs(input: {
  pack: DomainPackDescriptor;
  expectedRefs: readonly TrustedEvidenceProviderRef[];
  items: readonly EvidenceItem[];
}) {
  assertExactRefs(input.pack, input.expectedRefs);
  for (const item of input.items) {
    const owned = trustedEvidenceProviderRegistry.registrations()
      .find(({ registration }) => registration.publisher === item.publisher);
    if (!item.providerRef) {
      if (owned && packKey(owned.ref.packRef) === packKey(input.pack)) {
        throw new AppError("EVIDENCE_PROVIDER_REF_MISSING", "Provider evidence is missing its exact provider ref.", 409);
      }
      continue;
    }
    if (!input.expectedRefs.some((expected) => sameProviderRef(item.providerRef!, expected))) {
      throw new AppError("EVIDENCE_PROVIDER_REF_MISMATCH", "Evidence provider ref does not match the pinned Pack.", 409);
    }
    trustedEvidenceProviderRegistry.resolve(input.pack, item.providerRef);
  }
}

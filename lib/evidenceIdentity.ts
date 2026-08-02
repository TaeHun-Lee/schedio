const EVIDENCE_IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/u;
const EVIDENCE_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,119}$/u;
const CANONICAL_SHA256_DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/u;

export function isEvidenceIdentifier(value: unknown): value is string {
  return typeof value === "string" && EVIDENCE_IDENTIFIER_PATTERN.test(value);
}

export function isEvidenceAdapterVersion(value: unknown): value is string {
  return typeof value === "string" && EVIDENCE_VERSION_PATTERN.test(value);
}

export function isCanonicalSha256Digest(value: unknown): value is string {
  return typeof value === "string" && CANONICAL_SHA256_DIGEST_PATTERN.test(value);
}

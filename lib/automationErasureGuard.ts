import { portableSha256 } from "./portableSourceIdentity.ts";
import type {
  AutomationErasurePreviewGuard,
  AutomationErasurePreviewInput,
} from "@/types/automation";

interface AutomationErasureGuardIdentity {
  automationId: string;
  ownerId: string;
  workspaceId: string;
}

const AUTOMATION_ERASURE_PREVIEW_TTL_MS = 10 * 60 * 1_000;
const AUTOMATION_ERASURE_PREVIEW_FUTURE_SKEW_MS = 30 * 1_000;

type AutomationErasureGuardIssueInput = AutomationErasureGuardIdentity
  & AutomationErasurePreviewInput
  & { previewedAt: string; signingSecret?: string };

type AutomationErasureGuardVerificationInput = AutomationErasureGuardIdentity
  & AutomationErasurePreviewInput
  & { guard: unknown; evaluatedAt: string; signingSecret?: string };

function canonicalGuardPayload(input: {
  automationId: string;
  ownerId: string;
  workspaceId: string;
  expectedRevision: number;
  confirmationNameDigest: string;
  previewedAt: string;
  expiresAt: string;
}) {
  return JSON.stringify([
    "automation-erasure-preview/v1",
    input.automationId,
    input.ownerId,
    input.workspaceId,
    input.expectedRevision,
    input.confirmationNameDigest,
    input.previewedAt,
    input.expiresAt,
  ]);
}

function requireSigningSecret(secret: string | undefined) {
  if (typeof secret !== "string" || secret.trim().length === 0) {
    throw new Error("ERASURE_SIGNING_SECRET_MISSING");
  }
  return secret;
}

async function hmacKey(secret: string | undefined, usage: "sign" | "verify") {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(requireSigningSecret(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

async function hmacSha256(secret: string | undefined, value: string) {
  const key = await hmacKey(secret, "sign");
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function hmacSha256Matches(secret: string | undefined, value: string, digest: string) {
  if (!/^hmac-sha256:[a-f0-9]{64}$/.test(digest)) return false;
  const key = await hmacKey(secret, "verify");
  const signature = Uint8Array.from(
    digest.slice("hmac-sha256:".length).match(/.{2}/g) ?? [],
    (byte) => Number.parseInt(byte, 16),
  );
  return crypto.subtle.verify("HMAC", key, signature, new TextEncoder().encode(value));
}

export function automationConfirmationNameDigest(name: string) {
  return `sha256:${portableSha256(name)}`;
}

export async function issueAutomationErasurePreviewGuard(
  input: AutomationErasureGuardIssueInput,
): Promise<AutomationErasurePreviewGuard> {
  const confirmationNameDigest = automationConfirmationNameDigest(input.confirmationName);
  const expiresAt = new Date(
    Date.parse(input.previewedAt) + AUTOMATION_ERASURE_PREVIEW_TTL_MS,
  ).toISOString();
  const guardDigest = `hmac-sha256:${await hmacSha256(input.signingSecret, canonicalGuardPayload({
    ...input,
    confirmationNameDigest,
    expiresAt,
  }))}`;
  return {
    contract: "automation-erasure-preview/v1",
    automationId: input.automationId,
    expectedRevision: input.expectedRevision,
    confirmationNameDigest,
    previewedAt: input.previewedAt,
    expiresAt,
    guardDigest,
  };
}

export async function automationErasurePreviewGuardMatches(
  input: AutomationErasureGuardVerificationInput,
) {
  if (!input.guard || typeof input.guard !== "object" || Array.isArray(input.guard)) return false;
  const guard = input.guard as Partial<AutomationErasurePreviewGuard>;
  if (
    guard.contract !== "automation-erasure-preview/v1"
    || guard.automationId !== input.automationId
    || guard.expectedRevision !== input.expectedRevision
    || typeof guard.previewedAt !== "string"
    || guard.previewedAt.length > 64
    || !Number.isFinite(Date.parse(guard.previewedAt))
    || typeof guard.expiresAt !== "string"
    || guard.expiresAt.length > 64
    || !Number.isFinite(Date.parse(guard.expiresAt))
    || guard.confirmationNameDigest !== automationConfirmationNameDigest(input.confirmationName)
    || typeof guard.guardDigest !== "string"
    || !/^hmac-sha256:[a-f0-9]{64}$/.test(guard.guardDigest)
  ) return false;

  const previewedAt = Date.parse(guard.previewedAt);
  const expiresAt = Date.parse(guard.expiresAt);
  const evaluatedAt = Date.parse(input.evaluatedAt);
  if (
    !Number.isFinite(evaluatedAt)
    || previewedAt > evaluatedAt + AUTOMATION_ERASURE_PREVIEW_FUTURE_SKEW_MS
    || expiresAt !== previewedAt + AUTOMATION_ERASURE_PREVIEW_TTL_MS
    || evaluatedAt >= expiresAt
  ) return false;

  return hmacSha256Matches(input.signingSecret, canonicalGuardPayload({
    automationId: input.automationId,
    ownerId: input.ownerId,
    workspaceId: input.workspaceId,
    expectedRevision: input.expectedRevision,
    confirmationNameDigest: guard.confirmationNameDigest,
    previewedAt: guard.previewedAt,
    expiresAt: guard.expiresAt,
  }), guard.guardDigest);
}

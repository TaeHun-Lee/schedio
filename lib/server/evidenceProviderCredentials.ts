import { getRuntimeEnv, type SchedioEnv } from "./runtimeEnv.ts";

const BINDING = /^[a-z0-9](?:[a-z0-9._-]{0,78}[a-z0-9])?$/;
const MAX_BINDINGS = 32;
const MAX_SECRET_LENGTH = 4_096;

function credentialMap(raw: string | undefined) {
  if (!raw || raw.length > 64 * 1024) return new Map<string, string>();
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return new Map<string, string>();
    const entries = Object.entries(parsed);
    if (entries.length > MAX_BINDINGS) return new Map<string, string>();
    const result = new Map<string, string>();
    for (const [binding, secret] of entries) {
      if (!BINDING.test(binding)
        || typeof secret !== "string"
        || !secret.trim()
        || secret.length > MAX_SECRET_LENGTH) return new Map<string, string>();
      result.set(binding, secret);
    }
    return result;
  } catch {
    return new Map<string, string>();
  }
}

export function evidenceProviderCredential(
  binding: string,
  runtimeEnv: SchedioEnv = getRuntimeEnv(),
) {
  return credentialMap(runtimeEnv.SCHEDIO_EVIDENCE_PROVIDER_CREDENTIALS).get(binding);
}

export function evidenceProviderCredentialConfigured(
  binding: string,
  runtimeEnv: SchedioEnv = getRuntimeEnv(),
) {
  return credentialMap(runtimeEnv.SCHEDIO_EVIDENCE_PROVIDER_CREDENTIALS).has(binding);
}

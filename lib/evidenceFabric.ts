import { AppError } from "./server/errors.ts";
import type {
  EvidenceItem,
  EvidenceRequirement,
  JsonValue,
} from "@/types/domain";

const MAX_REQUIREMENTS = 20;
const MAX_RESPONSE_BYTES = 256 * 1024;
const FETCH_TIMEOUT_MS = 12_000;

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function isPrivateIpv4(hostname: string) {
  const parts = hostname.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  return parts[0] === 10
    || parts[0] === 127
    || parts[0] === 0
    || (parts[0] === 169 && parts[1] === 254)
    || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31)
    || (parts[0] === 192 && parts[1] === 168)
    || (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127)
    || parts[0] >= 224;
}

function isPrivateIpv6(hostname: string) {
  const address = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!address.includes(":")) return false;
  if (address === "::" || address === "::1") return true;
  if (address.startsWith("::ffff:")) return true;
  const first = Number.parseInt(address.split(":")[0] || "0", 16);
  return (first >= 0xfc00 && first <= 0xfdff)
    || (first >= 0xfe80 && first <= 0xfebf)
    || (first >= 0xff00 && first <= 0xffff);
}

export function assertSafePublicUrl(rawUrl: string) {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new AppError("EVIDENCE_URL_INVALID", "근거 URL이 올바르지 않습니다.", 400);
  }
  if (!(["https:", "http:"] as string[]).includes(url.protocol)) {
    throw new AppError("EVIDENCE_URL_INVALID", "근거 URL은 HTTP 또는 HTTPS여야 합니다.", 400);
  }
  if (url.username || url.password || url.port) {
    throw new AppError("EVIDENCE_URL_INVALID", "자격 증명 또는 임의 포트가 포함된 URL은 허용하지 않습니다.", 400);
  }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (
    hostname === "localhost"
    || hostname.endsWith(".localhost")
    || hostname.endsWith(".local")
    || hostname.endsWith(".internal")
    || isPrivateIpv6(hostname)
    || isPrivateIpv4(hostname)
  ) {
    throw new AppError("EVIDENCE_URL_PRIVATE", "사설망 또는 로컬 주소는 근거 입력으로 사용할 수 없습니다.", 400);
  }
  url.hash = "";
  return url;
}

export function validateEvidenceRequirements(requirements: EvidenceRequirement[]) {
  const errors: string[] = [];
  if (requirements.length > MAX_REQUIREMENTS) errors.push(`근거 요구사항은 최대 ${MAX_REQUIREMENTS}개입니다.`);
  const ids = new Set<string>();
  requirements.forEach((requirement, index) => {
    if (!/^[A-Za-z0-9._-]{1,80}$/.test(requirement.id)) errors.push(`${index + 1}번째 근거 ID가 올바르지 않습니다.`);
    if (ids.has(requirement.id)) errors.push(`근거 ID가 중복됩니다: ${requirement.id}`);
    ids.add(requirement.id);
    if (!requirement.title.trim() || requirement.title.length > 160) errors.push(`${requirement.id} 제목이 올바르지 않습니다.`);
    if (requirement.maxAgeMinutes !== undefined && (!Number.isInteger(requirement.maxAgeMinutes) || requirement.maxAgeMinutes < 1 || requirement.maxAgeMinutes > 525_600)) {
      errors.push(`${requirement.id} freshness 범위가 올바르지 않습니다.`);
    }
    if (requirement.adapterId === "public_http") {
      if (!requirement.config?.url) errors.push(`${requirement.id} URL이 필요합니다.`);
      else {
        try { assertSafePublicUrl(requirement.config.url); } catch (error) {
          errors.push(error instanceof Error ? error.message : `${requirement.id} URL이 올바르지 않습니다.`);
        }
      }
    }
  });
  return errors;
}

async function runtimeVariableEvidence(
  requirement: EvidenceRequirement,
  variables: Record<string, string>,
  capturedAt: string,
) {
  return Promise.all(Object.entries(variables).map(async ([key, value], index): Promise<EvidenceItem> => ({
    id: `${requirement.id}-${index + 1}`,
    requirementId: requirement.id,
    sourceType: "runtime_variable",
    title: key,
    value,
    sourceRef: `runtime:${key}`,
    publisher: "user/runtime",
    contentHash: await sha256(value),
    trustTier: requirement.trustTier,
    freshness: "fresh",
    fetchStatus: "succeeded",
    capturedAt,
  })));
}

async function publicHttpEvidence(
  requirement: EvidenceRequirement,
  capturedAt: string,
): Promise<EvidenceItem[]> {
  const url = assertSafePublicUrl(requirement.config?.url ?? "");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { accept: requirement.config?.responseType === "text" ? "text/plain" : "application/json, text/plain;q=0.8" },
      redirect: "manual",
      signal: controller.signal,
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (location) assertSafePublicUrl(new URL(location, url).toString());
      throw new AppError("EVIDENCE_REDIRECT_BLOCKED", "근거 URL 리디렉션은 명시적인 URL로 갱신해야 합니다.", 400);
    }
    if (!response.ok) throw new Error(`HTTP_${response.status}`);
    const declaredLength = Number(response.headers.get("content-length") ?? 0);
    if (declaredLength > MAX_RESPONSE_BYTES) throw new Error("RESPONSE_TOO_LARGE");
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) throw new Error("RESPONSE_TOO_LARGE");
    let value: JsonValue = text;
    if (requirement.config?.responseType !== "text") {
      try { value = JSON.parse(text) as JsonValue; } catch { value = text; }
    }
    const publishedAt = response.headers.get("last-modified") ?? undefined;
    const publishedAtMs = publishedAt ? Date.parse(publishedAt) : Number.NaN;
    const maxAgeMs = requirement.maxAgeMinutes === undefined
      ? undefined
      : requirement.maxAgeMinutes * 60_000;
    const freshness = maxAgeMs === undefined
      ? "fresh" as const
      : Number.isFinite(publishedAtMs)
        ? Date.parse(capturedAt) - publishedAtMs <= maxAgeMs ? "fresh" as const : "stale" as const
        : "unknown" as const;
    return [{
      id: `${requirement.id}-1`,
      requirementId: requirement.id,
      sourceType: "public_http",
      title: requirement.title,
      value,
      sourceRef: url.toString(),
      sourceUrl: url.toString(),
      publisher: requirement.config?.publisher ?? url.hostname,
      publishedAt,
      contentHash: await sha256(text),
      trustTier: requirement.trustTier,
      freshness,
      fetchStatus: "succeeded",
      capturedAt,
    }];
  } catch (error) {
    return [{
      id: `${requirement.id}-failed`,
      requirementId: requirement.id,
      sourceType: "public_http",
      title: requirement.title,
      value: null,
      sourceRef: url.toString(),
      sourceUrl: url.toString(),
      publisher: requirement.config?.publisher ?? url.hostname,
      trustTier: requirement.trustTier,
      freshness: "unknown",
      fetchStatus: "failed",
      errorCode: error instanceof Error && error.name === "AbortError" ? "FETCH_TIMEOUT" : "FETCH_FAILED",
      capturedAt,
    }];
  } finally {
    clearTimeout(timeout);
  }
}

export async function collectEvidence(input: {
  requirements: EvidenceRequirement[];
  variables: Record<string, string>;
  capturedAt: string;
}) {
  const errors = validateEvidenceRequirements(input.requirements);
  if (errors.length) throw new AppError("EVIDENCE_REQUIREMENT_INVALID", errors.join("\n"), 400);
  const groups = await Promise.all(input.requirements.map((requirement) => (
    requirement.adapterId === "runtime_variables"
      ? runtimeVariableEvidence(requirement, input.variables, input.capturedAt)
      : publicHttpEvidence(requirement, input.capturedAt)
  )));
  const items = groups.flat();
  const satisfiedIds = new Set(items
    .filter((item) => item.fetchStatus === "succeeded")
    .map((item) => item.requirementId));
  const required = input.requirements.filter((item) => item.required);
  return {
    items,
    coverage: {
      required: required.length,
      satisfied: required.filter((item) => satisfiedIds.has(item.id)).length,
      missingRequirementIds: required.filter((item) => !satisfiedIds.has(item.id)).map((item) => item.id),
    },
  };
}

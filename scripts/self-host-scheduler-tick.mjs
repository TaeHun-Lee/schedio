import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const DRIVER_ID = "self-host-systemd-v1";
const DEFAULT_TIMEOUT_MS = 30_000;
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 45_000;
const MAX_SCHEDULER_TICK_COUNT = 1_000_000;

function boundedTimeout(value) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return DEFAULT_TIMEOUT_MS;
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, parsed));
}

function rawAuthorityHost(baseUrl) {
  const match = /^(?:https?):\/\/([^/?#]+)/i.exec(baseUrl);
  if (!match || match[1].includes("@")) return "";
  const authority = match[1];
  if (authority.startsWith("[")) {
    const end = authority.indexOf("]");
    if (end < 0 || (authority.slice(end + 1) && !/^:\d+$/.test(authority.slice(end + 1)))) return "";
    return authority.slice(0, end + 1).toLowerCase();
  }
  const colon = authority.lastIndexOf(":");
  if (colon >= 0 && !/^\d+$/.test(authority.slice(colon + 1))) return "";
  return (colon >= 0 ? authority.slice(0, colon) : authority).toLowerCase();
}

function isExactLoopbackHost(hostname) {
  if (hostname === "localhost" || hostname === "[::1]") return true;
  const parts = hostname.split(".");
  return parts.length === 4
    && parts.every((part) => /^(?:0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255)
    && Number(parts[0]) === 127;
}

function configuredEndpoint(baseUrl) {
  const url = new URL(baseUrl);
  const rawHost = rawAuthorityHost(baseUrl);
  if (!["http:", "https:"].includes(url.protocol)
    || url.username
    || url.password
    || url.hash
    || !rawHost
    || (url.protocol === "http:" && !isExactLoopbackHost(rawHost))) {
    throw new Error("SCHEDULER_BASE_URL_INVALID");
  }
  return new URL("/internal/scheduler/tick", url).toString();
}

async function acquireLock(lockPath, staleAfterMs) {
  await fs.mkdir(path.dirname(lockPath), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await fs.open(lockPath, "wx", 0o600);
      await handle.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
      return handle;
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      const stat = await fs.stat(lockPath).catch(() => null);
      if (attempt === 0 && stat && Date.now() - stat.mtimeMs > staleAfterMs) {
        await fs.rm(lockPath, { force: true });
        continue;
      }
      return null;
    }
  }
  return null;
}

function failure(code, status) {
  return {
    ok: false,
    exitCode: 1,
    code,
    ...(status === undefined ? {} : { status }),
  };
}

function safeCounts(value) {
  if (!value || typeof value !== "object") return null;
  const names = ["dispatched", "reconciled", "retriedDeliveries", "consumed"];
  const entries = names.map((name) => [name, value[name]]);
  if (entries.some(([, count]) => !Number.isSafeInteger(count)
    || count < 0
    || count > MAX_SCHEDULER_TICK_COUNT)) return null;
  return Object.fromEntries(entries);
}

function isCanonicalInstant(value) {
  if (typeof value !== "string") return false;
  const instant = new Date(value);
  return Number.isFinite(instant.getTime()) && instant.toISOString() === value;
}

function countsMatch(left, right) {
  return left.dispatched === right.dispatched
    && left.reconciled === right.reconciled
    && left.retriedDeliveries === right.retriedDeliveries
    && left.consumed === right.consumed;
}

export async function runSchedulerTickDriver(options = {}) {
  const baseUrl = options.baseUrl ?? process.env.SCHEDIO_BASE_URL;
  const internalKey = options.internalKey ?? process.env.SCHEDIO_INTERNAL_SECRET;
  const timeoutMs = options.timeoutMs ?? boundedTimeout(process.env.SCHEDIO_SCHEDULER_TIMEOUT_MS);
  const lockPath = options.lockPath
    ?? process.env.SCHEDIO_SCHEDULER_LOCK_PATH
    ?? path.join(os.tmpdir(), "schedio-scheduler-tick.lock");
  if (!baseUrl) return failure("SCHEDULER_BASE_URL_MISSING");
  if (!internalKey) return failure("SCHEDULER_INTERNAL_KEY_MISSING");

  let endpoint;
  try {
    endpoint = configuredEndpoint(baseUrl);
  } catch {
    return failure("SCHEDULER_BASE_URL_INVALID");
  }

  const lock = await acquireLock(lockPath, Math.max(timeoutMs * 2, 60_000));
  if (!lock) return failure("SCHEDULER_TICK_OVERLAP");
  try {
    const scheduledAt = options.scheduledAt ?? new Date().toISOString();
    if (!isCanonicalInstant(scheduledAt)) {
      return failure("SCHEDULER_TICK_SCHEDULED_AT_INVALID");
    }
    const response = await (options.fetchImpl ?? fetch)(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-schedio-internal-key": internalKey,
        "x-schedio-scheduler-driver": DRIVER_ID,
      },
      body: JSON.stringify({ scheduledAt }),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: "error",
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const remoteCode = payload?.error?.code;
      return failure(
        typeof remoteCode === "string"
          && /^[A-Z][A-Z0-9_]{0,63}$/.test(remoteCode)
          && !remoteCode.toLowerCase().includes(internalKey.toLowerCase())
          ? remoteCode
          : "SCHEDULER_TICK_HTTP_FAILED",
        response.status,
      );
    }
    const counts = safeCounts(payload?.counts);
    const observedCounts = safeCounts(payload?.observation);
    const observationId = payload?.observation?.id;
    const observedScheduledAt = payload?.observation?.scheduledAt;
    if (
      !counts
      || !observedCounts
      || typeof observationId !== "string"
      || !/^scheduler-tick-[a-z0-9-]{1,100}$/.test(observationId)
      || observationId.toLowerCase().includes(internalKey.toLowerCase())
      || !isCanonicalInstant(observedScheduledAt)
      || observedScheduledAt !== scheduledAt
      || payload.observation.runtime !== "self_host_internal"
      || payload.observation.driverId !== DRIVER_ID
      || payload.observation.outcome !== "success"
      || payload.observation.errorCode !== undefined
      || !countsMatch(counts, observedCounts)
    ) {
      return failure("SCHEDULER_TICK_RESPONSE_INVALID", response.status);
    }
    return {
      ok: true,
      exitCode: 0,
      observationId,
      scheduledAt: observedScheduledAt,
      counts,
    };
  } catch (error) {
    return failure(error?.name === "TimeoutError"
      ? "SCHEDULER_TICK_TIMEOUT"
      : "SCHEDULER_TICK_REQUEST_FAILED");
  } finally {
    await lock.close().catch(() => undefined);
    await fs.rm(lockPath, { force: true }).catch(() => undefined);
  }
}

async function main() {
  const result = await runSchedulerTickDriver();
  const output = JSON.stringify(result);
  if (result.ok) console.log(output);
  else console.error(output);
  process.exitCode = result.exitCode;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  await main();
}

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertSchedulerTickObservationDraft,
  assertSelfHostSchedulerTickTime,
  assertTrustedCloudflareSchedulerTick,
  executeObservedSchedulerTick,
  executeValidatedSelfHostSchedulerTick,
  MAX_SELF_HOST_TICK_FUTURE_SKEW_MS,
  MAX_SELF_HOST_TICK_PAST_SKEW_MS,
  schedulerFreshnessSeconds,
  schedulerHeartbeatObservation,
} from "../lib/schedulerHeartbeat.ts";
import {
  purgeSchedulerTickObservations,
  schedulerObservationRetentionDays,
} from "../lib/schedulerRetention.ts";
import { schedulerInternalSecretMatches } from "../lib/schedulerInternalAuth.ts";
import { runSchedulerTickDriver } from "../scripts/self-host-scheduler-tick.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const testRoot = fs.mkdtempSync(path.join(os.tmpdir(), "schedio-scheduler-runtime-"));
process.env.SCHEDIO_SQLITE_PATH = path.join(testRoot, "runtime-env.sqlite3");
process.env.SCHEDIO_ARTIFACT_DIR = path.join(testRoot, "artifacts");
const { NodeD1Database, env } = await import("../scripts/node-cloudflare-runtime.mjs");

test.after(() => {
  env.DB.database.close();
  fs.rmSync(testRoot, { recursive: true, force: true });
});

function observation(overrides = {}) {
  return {
    id: "scheduler-tick-1",
    scheduledAt: "2026-07-30T00:00:00.000Z",
    startedAt: "2026-07-30T00:00:00.010Z",
    completedAt: "2026-07-30T00:00:01.000Z",
    runtime: "self_host_internal",
    driverId: "self-host-systemd-v1",
    outcome: "success",
    dispatched: 1,
    reconciled: 2,
    retriedDeliveries: 3,
    consumed: 4,
    ...overrides,
  };
}

function currentObservation(overrides = {}) {
  const completedAt = new Date();
  const startedAt = new Date(completedAt.getTime() - 1_000);
  const scheduledAt = new Date(startedAt.getTime() - 10_000);
  return observation({
    scheduledAt: scheduledAt.toISOString(),
    startedAt: startedAt.toISOString(),
    completedAt: completedAt.toISOString(),
    ...overrides,
  });
}

test("heartbeat reports missing, fresh, stale, and failed with bounded freshness", () => {
  assert.equal(schedulerFreshnessSeconds(undefined), 180);
  assert.equal(schedulerFreshnessSeconds("1"), 60);
  assert.equal(schedulerFreshnessSeconds("999999"), 86_400);
  assert.equal(schedulerFreshnessSeconds("not-a-number"), 180);
  assert.equal(schedulerHeartbeatObservation({
    now: "2026-07-30T00:01:00.000Z",
    freshnessThresholdSeconds: 180,
  }).state, "missing");
  const latest = observation();
  assert.deepEqual(schedulerHeartbeatObservation({
    latest,
    now: "2026-07-30T00:02:00.000Z",
    freshnessThresholdSeconds: 180,
  }), { state: "fresh", freshnessThresholdSeconds: 180, latest });
  assert.equal(schedulerHeartbeatObservation({
    latest,
    now: "2026-07-30T00:04:02.000Z",
    freshnessThresholdSeconds: 180,
  }).state, "stale");
  assert.equal(schedulerHeartbeatObservation({
    latest: observation({ outcome: "failure", errorCode: "SCHEDULER_TICK_FAILED" }),
    now: "2026-07-30T00:01:02.000Z",
    freshnessThresholdSeconds: 180,
  }).state, "failed");
});

test("scheduler endpoint secret auth requires a configured exact credential", () => {
  assert.equal(schedulerInternalSecretMatches(undefined, undefined), false);
  assert.equal(schedulerInternalSecretMatches(undefined, "secret"), false);
  assert.equal(schedulerInternalSecretMatches("secret", undefined), false);
  assert.equal(schedulerInternalSecretMatches("secret", "wrong"), false);
  assert.equal(schedulerInternalSecretMatches("secret", "secret-extra"), false);
  assert.equal(schedulerInternalSecretMatches("", ""), false);
  assert.equal(schedulerInternalSecretMatches("   ", "   "), false);
  assert.equal(schedulerInternalSecretMatches("scheduler-secret", "scheduler-secret"), true);
  assert.equal(schedulerInternalSecretMatches(" scheduler-secret ", " scheduler-secret "), true);
  assert.equal(schedulerInternalSecretMatches(" scheduler-secret ", "scheduler-secret"), false);
  assert.equal(schedulerInternalSecretMatches("scheduler-secret", " scheduler-secret "), false);
});

test("self-host scheduledAt is canonical and bounded before dispatch while Cloudflare time is trusted", async () => {
  const serverNow = "2026-07-30T00:10:00.000Z";
  const atOffset = (offsetMs) => new Date(Date.parse(serverNow) + offsetMs).toISOString();
  const attempt = (scheduledAt) => ({
    scheduledAt,
    runtime: "self_host_internal",
    driverId: "self-host-systemd-v1",
  });
  assert.doesNotThrow(() => assertSelfHostSchedulerTickTime(
    attempt(atOffset(-MAX_SELF_HOST_TICK_PAST_SKEW_MS)), serverNow,
  ));
  assert.doesNotThrow(() => assertSelfHostSchedulerTickTime(
    attempt(atOffset(MAX_SELF_HOST_TICK_FUTURE_SKEW_MS)), serverNow,
  ));
  for (const scheduledAt of [
    atOffset(-MAX_SELF_HOST_TICK_PAST_SKEW_MS - 1),
    atOffset(MAX_SELF_HOST_TICK_FUTURE_SKEW_MS + 1),
    "2026-07-30T00:10:00Z",
    "2000-01-01T00:00:00.000Z",
    "2999-01-01T00:00:00.000Z",
  ]) {
    let dispatched = 0;
    await assert.rejects(
      executeValidatedSelfHostSchedulerTick({
        attempt: attempt(scheduledAt),
        serverNow,
        execute: async () => { dispatched += 1; },
      }),
      (error) => [
        "SCHEDULER_TICK_SCHEDULED_AT_INVALID",
        "SCHEDULER_TICK_SCHEDULED_AT_SKEW",
      ].includes(error.code),
    );
    assert.equal(dispatched, 0, scheduledAt);
  }
  assert.doesNotThrow(() => assertTrustedCloudflareSchedulerTick({
    scheduledAt: "2000-01-01T00:00:00.000Z",
    runtime: "cloudflare_scheduled",
    driverId: "cloudflare-cron-v1",
  }));
});

test("observed tick records exactly once for success and failure", async () => {
  const drafts = [];
  const times = [
    "2026-07-30T00:00:00.010Z",
    "2026-07-30T00:00:01.000Z",
    "2026-07-30T00:01:00.010Z",
    "2026-07-30T00:01:01.000Z",
  ];
  const record = async (draft) => {
    drafts.push(draft);
    return { id: `scheduler-tick-${drafts.length}`, ...draft };
  };
  const success = await executeObservedSchedulerTick({
    attempt: {
      scheduledAt: "2026-07-30T00:00:00.000Z",
      runtime: "cloudflare_scheduled",
      driverId: "cloudflare-cron-v1",
    },
    execute: async () => ({ dispatched: 1, reconciled: 2, retriedDeliveries: 3, consumed: 4 }),
    record,
    now: () => times.shift(),
  });
  assert.equal(success.observation.outcome, "success");
  const failure = Object.assign(new Error("secret must not be persisted"), { code: "DUE_QUERY_FAILED" });
  await assert.rejects(executeObservedSchedulerTick({
    attempt: {
      scheduledAt: "2026-07-30T00:01:00.000Z",
      runtime: "self_host_internal",
      driverId: "self-host-systemd-v1",
    },
    execute: async () => { throw failure; },
    record,
    now: () => times.shift(),
  }), failure);
  assert.equal(drafts.length, 2);
  assert.deepEqual(drafts[1], {
    scheduledAt: "2026-07-30T00:01:00.000Z",
    runtime: "self_host_internal",
    driverId: "self-host-systemd-v1",
    dispatched: 0,
    reconciled: 0,
    retriedDeliveries: 0,
    consumed: 0,
    startedAt: "2026-07-30T00:01:00.010Z",
    completedAt: "2026-07-30T00:01:01.000Z",
    outcome: "failure",
    errorCode: "DUE_QUERY_FAILED",
  });
  assert.doesNotMatch(JSON.stringify(drafts), /secret must not be persisted/);
});

test("observation write failure is bounded and cannot mask the original scheduler error", async () => {
  const executionError = Object.assign(new Error("private execution detail"), {
    code: "DUE_QUERY_FAILED",
  });
  const failures = [];
  const operation = executeObservedSchedulerTick({
    attempt: {
      scheduledAt: "2026-07-30T00:01:00.000Z",
      runtime: "self_host_internal",
      driverId: "self-host-systemd-v1",
    },
    execute: async () => { throw executionError; },
    record: async () => {
      throw Object.assign(new Error("private database detail"), { code: "D1_WRITE_FAILED" });
    },
    onRecordFailure: async (failure) => {
      failures.push(failure);
      throw new Error("logger unavailable");
    },
    now: (() => {
      const times = ["2026-07-30T00:01:00.010Z", "2026-07-30T00:01:01.000Z"];
      return () => times.shift();
    })(),
  });
  await assert.rejects(operation, (error) => error === executionError);
  assert.deepEqual(failures, [{
    outcome: "failure",
    executionErrorCode: "DUE_QUERY_FAILED",
    observationErrorCode: "D1_WRITE_FAILED",
  }]);
  assert.doesNotMatch(JSON.stringify(failures), /private execution detail|private database detail/);
});

test("observation draft validation failure cannot replace the original scheduler error", async () => {
  const executionError = Object.assign(new Error("private dispatch detail"), {
    code: "DUE_QUERY_FAILED",
  });
  const failures = [];
  let recordCalls = 0;
  let caught;
  try {
    await executeObservedSchedulerTick({
      attempt: {
        scheduledAt: "2026-07-30T00:01:00.000Z",
        runtime: "self_host_internal",
        driverId: "self-host-systemd-v1",
      },
      execute: async () => { throw executionError; },
      record: async (draft) => {
        recordCalls += 1;
        return { id: "scheduler-tick-unexpected", ...draft };
      },
      onRecordFailure: (failure) => {
        failures.push(failure);
      },
      now: (() => {
        const times = ["2026-07-30T00:01:00.010Z", "2026-07-30T00:00:59.000Z"];
        return () => times.shift();
      })(),
    });
  } catch (error) {
    caught = error;
  }
  assert.deepEqual({
    same: caught === executionError,
    code: caught?.code,
    recordCalls,
    failures,
  }, {
    same: true,
    code: "DUE_QUERY_FAILED",
    recordCalls: 0,
    failures: [{
      outcome: "failure",
      executionErrorCode: "DUE_QUERY_FAILED",
      observationErrorCode: "SCHEDULER_TICK_TIME_ORDER_INVALID",
    }],
  });
  assert.doesNotMatch(JSON.stringify(failures), /private dispatch detail/);
});

test("application observation validation rejects incoherent counts, identities, and time order", () => {
  const valid = observation();
  assert.doesNotThrow(() => assertSchedulerTickObservationDraft(valid));
  for (const invalid of [
    { ...valid, driverId: "unsafe driver" },
    { ...valid, dispatched: 1.5 },
    { ...valid, consumed: 1_000_001 },
    { ...valid, outcome: "failure", errorCode: undefined },
    { ...valid, errorCode: "UNEXPECTED" },
    { ...valid, startedAt: "2026-07-30T00:00:02.000Z", completedAt: "2026-07-30T00:00:01.000Z" },
  ]) {
    assert.throws(() => assertSchedulerTickObservationDraft(invalid));
  }
});

async function listen(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test("one-shot driver sends exact auth, is redacted, times out, and refuses overlap", async () => {
  const secret = "scheduler-test-secret-value";
  let received;
  const successServer = await listen(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    received = {
      url: request.url,
      method: request.method,
      key: request.headers["x-schedio-internal-key"],
      driver: request.headers["x-schedio-scheduler-driver"],
      body: JSON.parse(Buffer.concat(chunks).toString("utf8")),
    };
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({
      counts: { dispatched: 1, reconciled: 0, retriedDeliveries: 0, consumed: 1 },
      observation: observation({
        id: "scheduler-tick-driver",
        reconciled: 0,
        retriedDeliveries: 0,
        consumed: 1,
      }),
    }));
  });
  const successLock = path.join(testRoot, "success.lock");
  const success = await runSchedulerTickDriver({
    baseUrl: successServer.baseUrl,
    internalKey: secret,
    scheduledAt: "2026-07-30T00:00:00.000Z",
    timeoutMs: 1_000,
    lockPath: successLock,
  });
  await successServer.close();
  assert.equal(success.exitCode, 0);
  assert.deepEqual(received, {
    url: "/internal/scheduler/tick",
    method: "POST",
    key: secret,
    driver: "self-host-systemd-v1",
    body: { scheduledAt: "2026-07-30T00:00:00.000Z" },
  });
  assert.doesNotMatch(JSON.stringify(success), new RegExp(secret));

  const errorServer = await listen((_request, response) => {
    response.statusCode = 403;
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ error: { code: "FORBIDDEN", message: secret } }));
  });
  const rejected = await runSchedulerTickDriver({
    baseUrl: errorServer.baseUrl,
    internalKey: secret,
    timeoutMs: 1_000,
    lockPath: path.join(testRoot, "error.lock"),
  });
  await errorServer.close();
  assert.deepEqual(rejected, { ok: false, exitCode: 1, code: "FORBIDDEN", status: 403 });
  assert.doesNotMatch(JSON.stringify(rejected), new RegExp(secret));

  const overlapPath = path.join(testRoot, "overlap.lock");
  await fsp.writeFile(overlapPath, "active", "utf8");
  const overlap = await runSchedulerTickDriver({
    baseUrl: "http://127.0.0.1:1",
    internalKey: secret,
    timeoutMs: 1_000,
    lockPath: overlapPath,
  });
  assert.equal(overlap.code, "SCHEDULER_TICK_OVERLAP");
  assert.equal(overlap.exitCode, 1);

  const timeoutServer = await listen(() => undefined);
  const timedOut = await runSchedulerTickDriver({
    baseUrl: timeoutServer.baseUrl,
    internalKey: secret,
    timeoutMs: 50,
    lockPath: path.join(testRoot, "timeout.lock"),
  });
  await timeoutServer.close();
  assert.equal(timedOut.code, "SCHEDULER_TICK_TIMEOUT");
  assert.equal(timedOut.exitCode, 1);
});

test("driver permits exact loopback HTTP, requires remote HTTPS, and rejects URL credential tricks", async () => {
  const scheduledAt = "2026-07-30T00:00:00.000Z";
  const requested = [];
  const fetchImpl = async (url, init) => {
    requested.push({ url, redirect: init.redirect });
    return new Response(JSON.stringify({
      counts: { dispatched: 0, reconciled: 0, retriedDeliveries: 0, consumed: 0 },
      observation: observation({
        id: `scheduler-tick-url-${requested.length}`,
        scheduledAt,
        dispatched: 0,
        reconciled: 0,
        retriedDeliveries: 0,
        consumed: 0,
      }),
    }), { headers: { "content-type": "application/json" } });
  };
  for (const baseUrl of [
    "http://127.0.0.1:8787",
    "http://127.255.1.2:8787",
    "http://localhost:8787",
    "http://[::1]:8787",
    "https://scheduler.example.test",
  ]) {
    const result = await runSchedulerTickDriver({
      baseUrl,
      internalKey: "url-policy-secret",
      scheduledAt,
      fetchImpl,
      lockPath: path.join(testRoot, `url-${requested.length}.lock`),
    });
    assert.equal(result.ok, true, baseUrl);
    assert.equal(requested.at(-1).redirect, "error");
  }
  const callsBeforeRejects = requested.length;
  for (const baseUrl of [
    "http://example.com",
    "http://192.168.1.10",
    "http://10.0.0.1",
    "http://2130706433",
    "http://127.1",
    "http://0177.0.0.1",
    "http://localhost.example.com",
    "http://localhost.:8787",
    "http://user:password@127.0.0.1",
    "http://127.0.0.1/#fragment",
    "ftp://127.0.0.1",
  ]) {
    const result = await runSchedulerTickDriver({
      baseUrl,
      internalKey: "url-policy-secret",
      scheduledAt,
      fetchImpl,
      lockPath: path.join(testRoot, `invalid-url-${Math.random()}.lock`),
    });
    assert.equal(result.code, "SCHEDULER_BASE_URL_INVALID", baseUrl);
  }
  assert.equal(requested.length, callsBeforeRejects);
});

test("driver binds success to the exact requested tick authority and counts", async () => {
  const scheduledAt = "2026-07-30T00:00:00.000Z";
  const counts = { dispatched: 1, reconciled: 2, retriedDeliveries: 3, consumed: 4 };
  const valid = observation({ scheduledAt, ...counts });
  const attacks = [
    { ...valid, scheduledAt: "2026-07-30T00:00:01.000Z" },
    { ...valid, runtime: "cloudflare_scheduled" },
    { ...valid, driverId: "forged-driver" },
    { ...valid, dispatched: 0 },
    { ...valid, errorCode: "UNEXPECTED" },
    { ...valid, consumed: 1_000_001 },
  ];
  for (const [index, forgedObservation] of attacks.entries()) {
    const result = await runSchedulerTickDriver({
      baseUrl: "https://scheduler.example.test",
      internalKey: "response-binding-secret",
      scheduledAt,
      lockPath: path.join(testRoot, `response-binding-${index}.lock`),
      fetchImpl: async () => new Response(JSON.stringify({
        counts,
        observation: forgedObservation,
      }), { headers: { "content-type": "application/json" } }),
    });
    assert.equal(result.code, "SCHEDULER_TICK_RESPONSE_INVALID", String(index));
  }
  let called = false;
  const invalidTime = await runSchedulerTickDriver({
    baseUrl: "https://scheduler.example.test",
    internalKey: "response-binding-secret",
    scheduledAt: "2026-07-30T00:00:00Z",
    lockPath: path.join(testRoot, "invalid-request-time.lock"),
    fetchImpl: async () => {
      called = true;
      return new Response();
    },
  });
  assert.equal(invalidTime.code, "SCHEDULER_TICK_SCHEDULED_AT_INVALID");
  assert.equal(called, false);
});

test("real redirects are refused before the internal key can be forwarded", async () => {
  const secret = "redirect-secret-value";
  let targetRequests = 0;
  const target = await listen((_request, response) => {
    targetRequests += 1;
    response.end("unexpected");
  });
  for (const [label, location] of [
    ["same-host", "/forwarded"],
    ["cross-port", `${target.baseUrl}/forwarded`],
    ["cross-origin", target.baseUrl.replace("127.0.0.1", "localhost") + "/forwarded"],
  ]) {
    let originRequests = 0;
    const origin = await listen((_request, response) => {
      originRequests += 1;
      response.statusCode = 307;
      response.setHeader("location", location);
      response.end();
    });
    const result = await runSchedulerTickDriver({
      baseUrl: origin.baseUrl,
      internalKey: secret,
      scheduledAt: new Date().toISOString(),
      timeoutMs: 1_000,
      lockPath: path.join(testRoot, `redirect-${label}.lock`),
    });
    await origin.close();
    assert.equal(result.code, "SCHEDULER_TICK_REQUEST_FAILED", label);
    assert.equal(originRequests, 1, label);
    assert.equal(targetRequests, 0, label);
    assert.doesNotMatch(JSON.stringify(result), new RegExp(secret));
  }
  await target.close();
});

test("CLI exits non-zero with structured output and never prints its key", () => {
  const secret = "scheduler-cli-secret-value";
  const result = spawnSync(process.execPath, [
    path.join(repoRoot, "scripts", "self-host-scheduler-tick.mjs"),
  ], {
    cwd: repoRoot,
    encoding: "utf8",
    env: {
      ...process.env,
      SCHEDIO_BASE_URL: "http://127.0.0.1:1",
      SCHEDIO_INTERNAL_SECRET: secret,
      SCHEDIO_SCHEDULER_LOCK_PATH: path.join(testRoot, "cli.lock"),
      SCHEDIO_SCHEDULER_TIMEOUT_MS: "1000",
    },
  });
  assert.equal(result.status, 1);
  const output = `${result.stdout}${result.stderr}`.trim();
  assert.equal(JSON.parse(output).ok, false);
  assert.doesNotMatch(output, new RegExp(secret));
});

function migrationFiles() {
  return fs.readdirSync(path.join(repoRoot, "drizzle"))
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort();
}

function applyMigrations(database, files) {
  for (const name of files) {
    database.exec(fs.readFileSync(path.join(repoRoot, "drizzle", name), "utf8"));
  }
}

test("0023 applies fresh and after 0022 with NUL-safe insert guards, immutability, and authorized delete", () => {
  const allFiles = migrationFiles();
  const through0023 = allFiles.indexOf("0023_scheduler_tick_observation_nul_guards.sql") + 1;
  assert.ok(through0023 > 0);
  const files = allFiles.slice(0, through0023);
  assert.match(files[0], /^0000_.+\.sql$/);
  assert.ok(files.includes("0021_needy_tomas.sql"));
  assert.ok(files.includes("0022_scheduler_tick_observation_guards.sql"));
  assert.equal(files.at(-1), "0023_scheduler_tick_observation_nul_guards.sql");

  const fresh = new NodeD1Database(path.join(testRoot, "fresh.sqlite3"));
  applyMigrations(fresh.database, files);
  assert.equal(fresh.database.prepare("PRAGMA foreign_key_check").all().length, 0);
  fresh.database.close();

  const upgrade = new NodeD1Database(path.join(testRoot, "upgrade.sqlite3"));
  applyMigrations(upgrade.database, files.slice(0, -1));
  applyMigrations(upgrade.database, files.slice(-1));
  assert.equal(upgrade.database.prepare("PRAGMA foreign_key_check").all().length, 0);
  const row = currentObservation();
  upgrade.database.prepare(`INSERT INTO scheduler_tick_observations (
    id, scheduled_at, started_at, completed_at, runtime, driver_id, outcome,
    dispatched, reconciled, retried_deliveries, consumed, error_code
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(row.id, row.scheduledAt, row.startedAt, row.completedAt, row.runtime,
      row.driverId, row.outcome, row.dispatched, row.reconciled,
      row.retriedDeliveries, row.consumed, null);
  assert.throws(
    () => upgrade.database.prepare(`INSERT INTO scheduler_tick_observations (
      id, scheduled_at, started_at, completed_at, runtime, driver_id, outcome,
      dispatched, reconciled, retried_deliveries, consumed, error_code
    ) VALUES ('invalid-runtime', ?, ?, ?, 'forged', ?, 'success', 0, 0, 0, 0, NULL)`)
      .run(row.scheduledAt, row.startedAt, row.completedAt, row.driverId),
    /scheduler tick observation insert is invalid/,
  );
  const insert = (candidate) => upgrade.database.prepare(`INSERT INTO scheduler_tick_observations (
    id, scheduled_at, started_at, completed_at, runtime, driver_id, outcome,
    dispatched, reconciled, retried_deliveries, consumed, error_code
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(candidate.id, candidate.scheduledAt, candidate.startedAt, candidate.completedAt,
      candidate.runtime, candidate.driverId, candidate.outcome, candidate.dispatched,
      candidate.reconciled, candidate.retriedDeliveries, candidate.consumed,
      candidate.errorCode ?? null);
  const attacks = [
    currentObservation({ id: "scheduler-tick-unsafe-driver", driverId: "unsafe driver" }),
    currentObservation({ id: "scheduler-tick-fractional-count", dispatched: 1.5 }),
    currentObservation({ id: "scheduler-tick-count-too-large", consumed: 1_000_001 }),
    currentObservation({ id: "scheduler-tick-failure-no-code", outcome: "failure" }),
    currentObservation({ id: "scheduler-tick-success-has-code", errorCode: "UNEXPECTED" }),
    currentObservation({ id: "scheduler-tick-bad-error", outcome: "failure", errorCode: "unsafe-error" }),
    currentObservation({ id: "scheduler-tick-future-time", scheduledAt: "2999-01-01T00:00:00.000Z" }),
    {
      ...currentObservation(),
      id: "scheduler-tick-all-future",
      scheduledAt: "2999-01-01T00:00:00.000Z",
      startedAt: "2999-01-01T00:00:01.000Z",
      completedAt: "2999-01-01T00:00:02.000Z",
    },
    currentObservation({
      id: "scheduler-tick-noncanonical",
      scheduledAt: currentObservation().scheduledAt.replace(/\.\d{3}Z$/, "Z"),
    }),
    currentObservation({
      id: "scheduler-tick-reversed",
      startedAt: currentObservation().completedAt,
      completedAt: currentObservation().startedAt,
    }),
  ];
  for (const attack of attacks) {
    assert.throws(() => insert(attack), /scheduler tick observation insert is invalid/, attack.id);
  }
  const nulAttacks = [
    currentObservation({ id: "scheduler-tick-valid\0!bad" }),
    currentObservation({
      id: "scheduler-tick-nul-scheduled-at",
      scheduledAt: `${currentObservation().scheduledAt}\0not-a-timestamp`,
    }),
    currentObservation({
      id: "scheduler-tick-nul-started-at",
      startedAt: `${currentObservation().startedAt}\0not-a-timestamp`,
    }),
    currentObservation({
      id: "scheduler-tick-nul-completed-at",
      completedAt: `${currentObservation().completedAt}\0not-a-timestamp`,
    }),
    currentObservation({
      id: "scheduler-tick-nul-runtime",
      runtime: "self_host_internal\0forged",
    }),
    currentObservation({
      id: "scheduler-tick-nul-driver",
      driverId: "self-host\0 BAD",
    }),
    currentObservation({
      id: "scheduler-tick-nul-outcome",
      outcome: "success\0failure",
    }),
    currentObservation({
      id: "scheduler-tick-nul-error",
      outcome: "failure",
      errorCode: "FAIL\0bad",
    }),
  ];
  const rowsBeforeNulAttacks = upgrade.database.prepare(
    "SELECT COUNT(*) AS count FROM scheduler_tick_observations",
  ).get().count;
  for (const attack of nulAttacks) {
    assert.throws(() => insert(attack), /scheduler tick observation insert is invalid/, attack.id);
    assert.equal(
      upgrade.database.prepare("SELECT COUNT(*) AS count FROM scheduler_tick_observations").get().count,
      rowsBeforeNulAttacks,
      attack.id,
    );
  }
  insert(currentObservation({
    id: "scheduler-tick-valid-failure",
    outcome: "failure",
    errorCode: "DUE_QUERY_FAILED",
    dispatched: 0,
    reconciled: 0,
    retriedDeliveries: 0,
    consumed: 0,
  }));
  assert.throws(
    () => upgrade.database.prepare(
      "UPDATE scheduler_tick_observations SET outcome = 'failure' WHERE id = ?",
    ).run(row.id),
    /scheduler tick observations are immutable/,
  );
  const indexes = upgrade.database.prepare(
    "PRAGMA index_list('scheduler_tick_observations')",
  ).all();
  assert.ok(indexes.some((index) => index.name === "scheduler_tick_observations_latest_idx"));
  assert.ok(upgrade.database.prepare(
    "SELECT name FROM sqlite_master WHERE type='trigger' AND name='scheduler_tick_observations_validate_insert_v2'",
  ).get());
  assert.ok(upgrade.database.prepare(
    "SELECT name FROM sqlite_master WHERE type='trigger' AND name='scheduler_tick_observations_reject_nul_insert_v3'",
  ).get());
  upgrade.database.prepare("DELETE FROM scheduler_tick_observations WHERE id = ?").run(row.id);
  upgrade.database.prepare("DELETE FROM scheduler_tick_observations WHERE id = ?")
    .run("scheduler-tick-valid-failure");
  assert.equal(upgrade.database.prepare("SELECT COUNT(*) AS count FROM scheduler_tick_observations").get().count, 0);
  upgrade.database.close();
});

test("scheduler observation retention is bounded and deletes only expired rows", async () => {
  assert.equal(schedulerObservationRetentionDays(undefined), 30);
  assert.equal(schedulerObservationRetentionDays("1"), 7);
  assert.equal(schedulerObservationRetentionDays("9999"), 365);
  assert.equal(schedulerObservationRetentionDays("invalid"), 30);
  const files = migrationFiles();
  const database = new NodeD1Database(path.join(testRoot, "retention.sqlite3"));
  const through0021 = files.findIndex((name) => name === "0021_needy_tomas.sql") + 1;
  assert.ok(through0021 > 0);
  applyMigrations(database.database, files.slice(0, through0021));
  const insert = database.database.prepare(`INSERT INTO scheduler_tick_observations (
    id, scheduled_at, started_at, completed_at, runtime, driver_id, outcome,
    dispatched, reconciled, retried_deliveries, consumed, error_code
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const expired = observation({
    id: "scheduler-tick-expired",
    scheduledAt: "2026-06-01T00:00:00.000Z",
    startedAt: "2026-06-01T00:00:00.010Z",
    completedAt: "2026-06-01T00:00:01.000Z",
  });
  const retained = observation({
    id: "scheduler-tick-retained",
    scheduledAt: "2026-07-29T00:00:00.000Z",
    startedAt: "2026-07-29T00:00:00.010Z",
    completedAt: "2026-07-29T00:00:01.000Z",
  });
  for (const row of [expired, retained]) {
    insert.run(row.id, row.scheduledAt, row.startedAt, row.completedAt, row.runtime,
      row.driverId, row.outcome, row.dispatched, row.reconciled,
      row.retriedDeliveries, row.consumed, null);
  }
  applyMigrations(database.database, files.slice(through0021));
  const retainedBefore = database.database.prepare(
    "SELECT * FROM scheduler_tick_observations WHERE id = ?",
  ).get(retained.id);
  const result = await purgeSchedulerTickObservations({
    d1: database,
    now: new Date("2026-07-30T00:00:00.000Z"),
  });
  assert.deepEqual(result, {
    purgedSchedulerTickObservations: 1,
    schedulerObservationRetentionDays: 30,
    schedulerObservationCutoff: "2026-06-30T00:00:00.000Z",
  });
  assert.equal(database.database.prepare(
    "SELECT COUNT(*) AS count FROM scheduler_tick_observations WHERE id = ?",
  ).get(expired.id).count, 0);
  assert.deepEqual(
    { ...database.database.prepare("SELECT * FROM scheduler_tick_observations WHERE id = ?").get(retained.id) },
    { ...retainedBefore },
  );
  database.database.close();
});

test("Cloudflare and self-host routes share one observed tick recording boundary", () => {
  const worker = fs.readFileSync(path.join(repoRoot, "worker", "index.ts"), "utf8");
  const tickRoute = fs.readFileSync(
    path.join(repoRoot, "app", "internal", "scheduler", "tick", "route.ts"),
    "utf8",
  );
  const heartbeatRoute = fs.readFileSync(
    path.join(repoRoot, "app", "internal", "scheduler", "heartbeat", "route.ts"),
    "utf8",
  );
  const service = fs.readFileSync(
    path.join(repoRoot, "lib", "server", "executionService.ts"),
    "utf8",
  );
  const errors = fs.readFileSync(
    path.join(repoRoot, "lib", "server", "errors.ts"),
    "utf8",
  );
  assert.match(worker, /assertTrustedCloudflareSchedulerTick\(attempt\)/);
  assert.match(worker, /observedSchedulerTick\(attempt\)/);
  assert.match(tickRoute, /requireSchedulerInternalRequest\(request\)/);
  assert.match(tickRoute, /assertSelfHostSchedulerTickTime\(attempt/);
  assert.match(tickRoute, /observedSchedulerTick\(attempt\)/);
  assert.match(tickRoute, /schedulerTickErrorCode\(error\)/);
  assert.match(tickRoute, /Scheduler tick execution failed\./);
  assert.ok(
    tickRoute.indexOf("assertSelfHostSchedulerTickTime(attempt")
      < tickRoute.indexOf("observedSchedulerTick(attempt"),
  );
  assert.match(heartbeatRoute, /requireSchedulerInternalRequest\(request\)/);
  assert.match(heartbeatRoute, /state === "fresh" \? 200 : 503/);
  assert.match(heartbeatRoute, /SCHEDULER_HEARTBEAT_FAILED/);
  assert.match(errors, /private, no-store, max-age=0/);
  const wrapper = service.slice(service.indexOf("export async function observedSchedulerTick"));
  assert.equal((wrapper.match(/appendSchedulerTickObservation/g) ?? []).length, 1);
});

test("systemd assets define every-minute persistent non-overlapping execution", () => {
  const service = fs.readFileSync(
    path.join(repoRoot, "deploy", "systemd", "schedio-scheduler.service"),
    "utf8",
  );
  const timer = fs.readFileSync(
    path.join(repoRoot, "deploy", "systemd", "schedio-scheduler.timer"),
    "utf8",
  );
  const environment = fs.readFileSync(
    path.join(repoRoot, "deploy", "systemd", "schedio-scheduler.env.example"),
    "utf8",
  );
  assert.match(service, /^Type=oneshot$/m);
  assert.match(service, /^StandardInput=null$/m);
  assert.match(service, /^EnvironmentFile=\/etc\/schedio\/scheduler\.env$/m);
  assert.match(service, /^RuntimeDirectory=schedio$/m);
  assert.match(timer, /^OnCalendar=\*-\*-\* \*:\*:00$/m);
  assert.match(timer, /^Persistent=true$/m);
  assert.match(environment, /^SCHEDIO_BASE_URL=https:\/\/schedio\.example\.internal$/m);
  assert.match(environment, /^SCHEDIO_SCHEDULER_LOCK_PATH=\/run\/schedio\/scheduler-tick\.lock$/m);
  assert.doesNotMatch(environment, /127\.0\.0\.1|192\.168\.|sk-/);
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeRunCursor,
  encodeRunCursor,
  isRunPastCursor,
  parseRunPageLimit,
  parseRunPageQuery,
  RunCursorValidationError,
} from "../lib/runCursor.ts";

const time = "2026-07-30T01:00:00.000Z";

test("v1 run cursor is opaque, canonical, and round-trips the composite key", () => {
  const cursor = encodeRunCursor({ createdAt: time, id: "run-한글-3" });
  assert.match(cursor, /^run1\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeRunCursor(cursor), {
    kind: "v1",
    createdAt: time,
    id: "run-한글-3",
  });

  const reordered = Buffer.from(JSON.stringify({ id: "run-3", createdAt: time, version: 1 }))
    .toString("base64url");
  assert.throws(
    () => decodeRunCursor(`run1.${reordered}`),
    (error) => error instanceof RunCursorValidationError && error.code === "RUN_CURSOR_INVALID",
  );
  for (const invalid of [
    "",
    "run1.invalid!",
    "2026-07-30T01:00:00Z",
    "2026-99-30T01:00:00.000Z",
  ]) {
    assert.throws(
      () => decodeRunCursor(invalid),
      (error) => error instanceof RunCursorValidationError && error.code === "RUN_CURSOR_INVALID",
    );
  }
});

test("composite boundary preserves duplicate timestamps and ignores concurrent newer inserts", () => {
  const ordered = [
    { createdAt: time, id: "run-e" },
    { createdAt: time, id: "run-d" },
    { createdAt: time, id: "run-c" },
    { createdAt: time, id: "run-b" },
    { createdAt: time, id: "run-a" },
    { createdAt: "2026-07-30T00:59:59.000Z", id: "run-z" },
  ];
  const firstPage = ordered.slice(0, 3);
  const cursor = decodeRunCursor(encodeRunCursor(firstPage.at(-1)!));
  const concurrentInsert = { createdAt: "2026-07-30T01:00:01.000Z", id: "run-new" };
  const secondPage = [concurrentInsert, ...ordered].filter((run) => isRunPastCursor(run, cursor));

  assert.deepEqual(firstPage.map((run) => run.id), ["run-e", "run-d", "run-c"]);
  assert.deepEqual(secondPage.map((run) => run.id), ["run-b", "run-a", "run-z"]);
  assert.equal(secondPage.some((run) => run.id === concurrentInsert.id), false);
});

test("cursor remains usable when its source row or artifact is deleted", () => {
  const cursor = decodeRunCursor(encodeRunCursor({ createdAt: time, id: "run-c" }));
  const remaining = [
    { createdAt: time, id: "run-b" },
    { createdAt: time, id: "run-a" },
  ];
  assert.deepEqual(
    remaining.filter((run) => isRunPastCursor(run, cursor)).map((run) => run.id),
    ["run-b", "run-a"],
  );
});

test("canonical ISO legacy cursors retain strict timestamp-only compatibility", () => {
  const legacy = decodeRunCursor(time);
  assert.deepEqual(legacy, { kind: "legacy", createdAt: time });
  assert.equal(isRunPastCursor({ createdAt: time, id: "run-a" }, legacy), false);
  assert.equal(isRunPastCursor({ createdAt: "2026-07-30T00:59:59.999Z", id: "run-z" }, legacy), true);
});

test("run page limit accepts only canonical decimal values from 1 through 50", () => {
  assert.equal(parseRunPageLimit(undefined), 20);
  assert.equal(parseRunPageLimit("1"), 1);
  assert.equal(parseRunPageLimit("50"), 50);
  for (const invalid of ["", "0", "01", "+1", "1.0", "51", " 2"] ) {
    assert.throws(
      () => parseRunPageLimit(invalid),
      (error) => error instanceof RunCursorValidationError && error.code === "RUN_LIMIT_INVALID",
    );
  }
});

test("run page query rejects empty or duplicate cursor and limit parameters", () => {
  assert.deepEqual(parseRunPageQuery({}), { cursor: undefined, limit: 20 });
  assert.throws(
    () => parseRunPageQuery({ cursorValues: ["", encodeRunCursor({ createdAt: time, id: "run-a" })] }),
    (error) => error instanceof RunCursorValidationError && error.code === "RUN_CURSOR_INVALID",
  );
  assert.throws(
    () => parseRunPageQuery({ cursorValues: [""] }),
    (error) => error instanceof RunCursorValidationError && error.code === "RUN_CURSOR_INVALID",
  );
  assert.throws(
    () => parseRunPageQuery({ limitValues: ["20", "30"] }),
    (error) => error instanceof RunCursorValidationError && error.code === "RUN_LIMIT_INVALID",
  );
  assert.throws(
    () => parseRunPageQuery({ limitValues: [""] }),
    (error) => error instanceof RunCursorValidationError && error.code === "RUN_LIMIT_INVALID",
  );
});

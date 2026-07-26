import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const testRoot = fs.mkdtempSync(path.join(os.tmpdir(), "schedio-self-host-"));
process.env.SCHEDIO_SQLITE_PATH = path.join(testRoot, "env.sqlite3");
process.env.SCHEDIO_ARTIFACT_DIR = path.join(testRoot, "env-artifacts");

const { NodeD1Database, NodeR2Bucket, env } = await import(
  "../scripts/node-cloudflare-runtime.mjs"
);

test.after(() => {
  env.DB.database.close();
  fs.rmSync(testRoot, { recursive: true, force: true });
});

test("self-hosted D1 adapter supports prepared statements and atomic batches", async () => {
  const d1 = new NodeD1Database(path.join(testRoot, "database.sqlite3"));
  d1.database.exec("CREATE TABLE items (id TEXT PRIMARY KEY, value INTEGER NOT NULL)");

  const inserted = await d1.prepare("INSERT INTO items (id, value) VALUES (?, ?)")
    .bind("first", 1)
    .run();
  assert.equal(inserted.meta.changes, 1);

  const batch = await d1.batch([
    d1.prepare("INSERT INTO items (id, value) VALUES (?, ?)").bind("second", 2),
    d1.prepare("UPDATE items SET value = ? WHERE id = ?").bind(3, "first"),
  ]);
  assert.deepEqual(batch.map((result) => result.meta.changes), [1, 1]);

  const all = await d1.prepare("SELECT id, value FROM items ORDER BY id").all();
  assert.deepEqual(all.results, [
    { id: "first", value: 3 },
    { id: "second", value: 2 },
  ]);
  assert.deepEqual(
    await d1.prepare("SELECT id, value FROM items ORDER BY id").raw(),
    [["first", 3], ["second", 2]],
  );
  d1.database.close();
});

test("self-hosted R2 adapter persists and deletes artifact bodies", async () => {
  const bucket = new NodeR2Bucket(path.join(testRoot, "artifacts"));
  await bucket.put("reports/example.json", JSON.stringify({ ok: true }), {
    httpMetadata: { contentType: "application/json" },
    customMetadata: { runId: "run-1" },
  });

  const object = await bucket.get("reports/example.json");
  assert.ok(object);
  assert.deepEqual(await object.json(), { ok: true });
  assert.equal(object.httpMetadata.contentType, "application/json");
  assert.equal(object.customMetadata.runId, "run-1");

  await bucket.delete("reports/example.json");
  assert.equal(await bucket.get("reports/example.json"), null);
});

import { sha256Bytes } from "./canonical.mjs";
import { D1BindingEpochAdapter, inspectD1Binding } from "./inspectors.mjs";

function response(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

const migrationExecutorWorker = {
  async fetch(request, env) {
    if (request.headers.get("authorization") !== `Bearer ${env.SCHEDIO_MIGRATION_SESSION}`) {
      return response({ error: "unauthorized" }, 403);
    }
    if (!env.DB || !env.SCHEDIO_MIGRATION_SESSION) return response({ error: "binding unavailable" }, 503);
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return response({ ok: true });
    if (request.method !== "POST") return response({ error: "method not allowed" }, 405);
    const body = await request.json();
    const dbIdentifier = String(body.dbIdentifier ?? "");
    if (!dbIdentifier) return response({ error: "database identity missing" }, 400);
    if (url.pathname === "/inspect") return response(await inspectD1Binding(env.DB, dbIdentifier));
    if (url.pathname === "/atomic-unit") {
      const unit = body.unit;
      if (!unit || sha256Bytes(new TextEncoder().encode(unit.migrationSql ?? "")) !== unit.migrationSha256
        || !/^\d+_[A-Za-z0-9_.-]+\.sql$/.test(unit.ledgerName ?? "")) {
        return response({ error: "migration unit identity mismatch" }, 409);
      }
      const adapter = new D1BindingEpochAdapter(env.DB, dbIdentifier);
      await adapter.executeAtomicUnit(unit);
      return response({ ok: true });
    }
    return response({ error: "not found" }, 404);
  },
};

export default migrationExecutorWorker;

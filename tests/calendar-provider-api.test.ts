import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "../app/api/calendar-providers/route.ts";

test("calendar provider API is authenticated, no-store, and exposes exact declarative refs only", async () => {
  const response = await GET(new Request("http://localhost/api/calendar-providers"));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control") ?? "", /private, no-store/);
  const payload = await response.json() as {
    calendarProviders: Array<Record<string, unknown>>;
  };
  assert.equal(payload.calendarProviders.some((provider) => provider.id === "xkrx_official_sessions"), true);
  assert.equal(payload.calendarProviders.some((provider) => provider.id === "xnys_official_sessions"), true);
  for (const provider of payload.calendarProviders) {
    assert.match(String(provider.implementationDigest), /^sha256:[a-f0-9]{64}$/);
    assert.equal(typeof provider.sourcePackRef, "object");
    assert.equal("adjustOccurrence" in provider, false);
  }

  const unauthenticated = await GET(new Request("https://schedio.example/api/calendar-providers"));
  assert.equal(unauthenticated.status, 401);
});

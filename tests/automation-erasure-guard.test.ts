import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  automationErasurePreviewGuardMatches,
  issueAutomationErasurePreviewGuard,
} from "../lib/automationErasureGuard.ts";

const signingSecret = "test-only-erasure-hmac-secret-at-least-32-bytes";
const base = {
  automationId: "automation-1",
  ownerId: "owner-1",
  workspaceId: "workspace-1",
  expectedRevision: 7,
  confirmationName: "Automation One",
  previewedAt: "2026-07-30T02:00:00.000Z",
  signingSecret,
};

test("erasure preview guard is HMAC-authenticated, exact, and expires", async () => {
  const guard = await issueAutomationErasurePreviewGuard(base);
  const verify = (overrides: Record<string, unknown> = {}) => automationErasurePreviewGuardMatches({
    ...base,
    guard,
    evaluatedAt: "2026-07-30T02:05:00.000Z",
    ...overrides,
  });
  assert.equal(await verify(), true);
  assert.equal(await verify({ ownerId: "owner-2" }), false);
  assert.equal(await verify({ workspaceId: "workspace-2" }), false);
  assert.equal(await verify({ expectedRevision: 8 }), false);
  assert.equal(await verify({ confirmationName: "Forged" }), false);
  assert.equal(await verify({ signingSecret: "wrong-secret" }), false);
  assert.equal(await verify({ evaluatedAt: guard.expiresAt }), false);
});

test("missing signing secret fails closed before a preview can be issued or verified", async () => {
  await assert.rejects(
    issueAutomationErasurePreviewGuard({ ...base, signingSecret: undefined }),
    /ERASURE_SIGNING_SECRET_MISSING/,
  );
  await assert.rejects(
    issueAutomationErasurePreviewGuard({ ...base, signingSecret: "   " }),
    /ERASURE_SIGNING_SECRET_MISSING/,
  );
  const guard = await issueAutomationErasurePreviewGuard(base);
  await assert.rejects(
    automationErasurePreviewGuardMatches({
      ...base,
      signingSecret: undefined,
      guard,
      evaluatedAt: "2026-07-30T02:05:00.000Z",
    }),
    /ERASURE_SIGNING_SECRET_MISSING/,
  );
});

test("API and lifecycle require server preview before the atomic authorization batch", async () => {
  const [previewRoute, deleteRoute, lifecycle, client, detail] = await Promise.all([
    readFile(new URL("../app/api/automations/[id]/erasure/preview/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/automations/[id]/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/server/dataLifecycle.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/client/schedioApi.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/AutomationDetailPanel.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(previewRoute, /previewAutomationPermanentDeletion\(actor, id, input\)/);
  assert.match(deleteRoute, /AutomationErasureConfirmationInput/);
  assert.match(deleteRoute, /input\.previewGuard/);
  const deletion = lifecycle.slice(
    lifecycle.indexOf("export async function deleteAutomationPermanently"),
    lifecycle.indexOf("export async function runRetentionSweep"),
  );
  assert.ok(deletion.indexOf("automationErasurePreviewGuardMatches") < deletion.indexOf("const d1 = getD1()"));
  assert.match(deletion, /status = 'archived' AND name = \?/);
  assert.match(deletion, /INSERT INTO automation_erasure_authorizations/);
  assert.ok(deletion.indexOf("INSERT INTO automation_erasure_authorizations") < deletion.indexOf("DELETE FROM prompt_versions"));
  assert.ok(deletion.indexOf("DELETE FROM prompt_versions") < deletion.indexOf("SET state = 'consumed'"));
  assert.match(client, /previewAutomationErasure/);
  assert.ok(detail.indexOf("previewAutomationErasure") < detail.indexOf("deleteAutomation"));
});

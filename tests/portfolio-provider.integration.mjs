import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { register } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createEpochCurrentDatabase } from "./helpers/create-epoch-current-database.mjs";

test("Portfolio 2.7 exact provider is pinned through preview, execution, ingress and replay", async () => {
  const testRoot = await mkdtemp(path.join(tmpdir(), "schedio-portfolio-provider-"));
  process.env.SCHEDIO_SQLITE_PATH = path.join(testRoot, "provider.sqlite3");
  process.env.SCHEDIO_ARTIFACT_DIR = path.join(testRoot, "artifacts");
  process.env.SCHEDIO_SIMULATOR_MODE = "enabled";
  delete process.env.SCHEDIO_EVIDENCE_PROVIDER_CREDENTIALS;
  delete process.env.OPENAI_API_KEY;
  register("../scripts/node-cloudflare-loader.mjs", import.meta.url);

  const originalFetch = globalThis.fetch;
  let database;
  try {
    await createEpochCurrentDatabase(process.env.SCHEDIO_SQLITE_PATH, "portfolio-provider-fixture");
    const runtime = await import("../scripts/node-cloudflare-runtime.mjs");
    database = runtime.env.DB.database;
    assert.equal(database.prepare("PRAGMA foreign_key_check").all().length, 0);

    const [repository, execution, platform, dbModule, portfolioPack] = await Promise.all([
      import("../lib/server/schedioRepository.ts"),
      import("../lib/server/executionService.ts"),
      import("../lib/server/platformRepository.ts"),
      import("../db/index.ts"),
      import("../lib/domainPacks/portfolioTrackerV27.ts"),
    ]);
    const {
      createAutomation,
      previewAutomation,
    } = repository;
    const {
      consumeQueuedRuns,
      dispatchDueAutomations,
      replayRun,
      runNow,
      runTriggered,
    } = execution;
    const { createTrigger } = platform;
    const { getD1 } = dbModule;
    const {
      PORTFOLIO_MARKET_EVIDENCE_ADAPTER_REF_V27: exactAdapterRef,
      PORTFOLIO_MARKET_PROVIDER_REF_V27: exactProviderRef,
    } = portfolioPack;
    const { PORTFOLIO_MARKET_CONTEXT_V27 } = await import("../lib/domainPacks/portfolioMarketProviderV27.ts");
    const exactPackRef = exactProviderRef.packRef;
    const expectedProviderSymbols = ["AAPL", "MSFT", ...PORTFOLIO_MARKET_CONTEXT_V27.map((item) => item.symbol)].sort();
    const assertExactAdapterLineage = (refs) => {
      assert.deepEqual(
        refs.filter((ref) => ref.adapterId === exactAdapterRef.adapterId),
        [exactAdapterRef],
      );
    };
    const d1 = getD1();
    const actor = {
      ownerId: `portfolio-provider-${Date.now()}@example.com`,
      workspaceId: `workspace-portfolio-provider-${Date.now()}`,
      displayName: "Portfolio provider integration",
    };

    let mode = "success";
    let providerCalls = 0;
    globalThis.fetch = async (input, init) => {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url,
      );
      if (url.origin === "https://query1.finance.yahoo.com") {
        assert.match(url.pathname, /^\/v8\/finance\/chart\//);
        assert.equal(url.searchParams.get("interval"), "1d");
        assert.equal(url.searchParams.get("range"), "5d");
        assert.equal(init?.redirect, "manual");
        providerCalls += 1;
        const providerSymbol = decodeURIComponent(url.pathname.split("/").at(-1) ?? "UNKNOWN");
        const symbol = providerSymbol.split(":")[0];
        if (mode === "partial" && symbol === "MSFT") {
          return new Response(JSON.stringify({ chart: { result: null, error: { code: "Forbidden" } } }), {
            status: 403,
            headers: { "content-type": "application/json" },
          });
        }
        if (mode === "unavailable") {
          return new Response(JSON.stringify({ chart: { result: null, error: { code: "Unavailable" } } }), {
            status: 503,
            headers: { "content-type": "application/json" },
          });
        }
        const published = mode === "stale"
          ? Date.now() - 2 * 60 * 60 * 1_000
          : Date.now();
        return new Response(JSON.stringify({
          chart: {
            error: null,
            result: [{
              meta: {
                symbol: providerSymbol,
                longName: `${providerSymbol} fixture`,
                fullExchangeName: providerSymbol === "KRW=X" ? "CCY" : "NASDAQ",
                instrumentType: providerSymbol === "KRW=X" ? "CURRENCY" : "ETF",
                currency: providerSymbol === "KRW=X" ? "KRW" : "USD",
                regularMarketTime: Math.floor(published / 1_000),
                regularMarketPrice: 101.5,
                regularMarketDayHigh: 102,
                regularMarketDayLow: 99,
                regularMarketVolume: 1000,
                previousClose: 100,
              },
            }],
          },
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(
        `<?xml version="1.0"?><rss><channel><item><title>Current market update</title><description>Current policy and market facts.</description><link>${url.origin}/current-update</link><pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`,
        { status: 200, headers: { "content-type": "application/rss+xml" } },
      );
    };

    const input = {
      name: "Portfolio 2.7 provider integration",
      description: "Exact server-owned quote provider lifecycle",
      scheduleKind: "daily",
      weekdays: [],
      time: "09:00",
      timezone: "UTC",
      holidayPolicy: "run",
      holidays: [],
      scheduleTriggers: [{
        label: "Daily exact quotes",
        scheduleKind: "daily",
        weekdays: [],
        time: "09:00",
        timezone: "UTC",
        holidayPolicy: "run",
        holidays: [],
        missedRunPolicy: "run_once",
        contextVariables: { cadence: "daily" },
      }],
      model: "gpt-5.6-sol",
      outputTemplate: "report",
      initialPromptInstruction: "Use only the pinned evidence.",
      initialOutputInstruction: "Return the exact report schema.",
      domain: {
        kind: "predefined",
        packId: "portfolio-tracker",
        name: "Portfolio exact provider",
        memorySchemaMode: "json_schema",
      },
      initialMemoryRecords: ["AAPL", "MSFT"].map((symbol) => ({
        namespace: "portfolio",
        recordType: "position",
        key: `position-us-${symbol.toLowerCase()}-usd-default`,
        label: `${symbol} position`,
        value: { symbol, market: "US", quantity: 5, averageCost: 100, currency: "USD" },
        managementState: "important",
        priority: 90,
        tags: ["verified"],
      })),
      activate: true,
    };

    const count = () => Number(database.prepare("SELECT COUNT(*) AS count FROM automations").get().count);
    const beforePreview = count();
    const preview = await previewAutomation(actor, input);
    assert.equal(count(), beforePreview);
    assert.deepEqual(preview.domainDefinition.packRef, exactPackRef);
    const workspace = await createAutomation(actor, { ...input, compilerPreview: preview.compilerPreview });
    const automationId = workspace.automation.id;
    assert.deepEqual(workspace.domainDefinition.packRef, exactPackRef);

    const manual = await runNow(actor, automationId, {
      portfolioMarketSnapshot: JSON.stringify([{ symbol: "FORGED", price: 999999 }]),
    }, `portfolio-provider-manual-${Date.now()}`);
    assert.equal(manual.status, "review_required", JSON.stringify(manual));
    assert.ok(manual.artifact);
    const persisted = await d1.prepare(
      `SELECT intent.execution_input_json AS intent_input,
              intent.evidence_adapter_refs_json AS intent_refs,
              intent.evidence_items_json AS intent_items,
              intent.evidence_quality_decision_json AS intent_quality,
              run.input_json AS run_input, run.provider, run.evidence_snapshot_id,
              checkpoint.pack_ref_json AS checkpoint_pack,
              checkpoint.evidence_adapter_refs_json AS checkpoint_refs,
              checkpoint.evidence_snapshot_id AS checkpoint_evidence,
              checkpoint.evidence_quality_decision_json AS checkpoint_quality,
              snapshot.items_json AS snapshot_items,
              artifact.id AS artifact_id
       FROM execution_runs AS run
       JOIN run_intents AS intent ON intent.id=run.run_intent_id
       JOIN execution_checkpoints AS checkpoint ON checkpoint.run_id=run.id
       JOIN evidence_snapshots AS snapshot ON snapshot.id=run.evidence_snapshot_id
       LEFT JOIN result_artifacts AS artifact ON artifact.run_id=run.id
       WHERE run.id=?`,
    ).bind(manual.id).first();
    const intentInput = JSON.parse(persisted.intent_input);
    const intentRefs = JSON.parse(persisted.intent_refs);
    const intentItems = JSON.parse(persisted.intent_items);
    const snapshotItems = JSON.parse(persisted.snapshot_items);
    assert.deepEqual(intentInput.evidenceProviderRefs, [exactProviderRef]);
    assert.equal("credentialBinding" in intentInput.evidenceProviderRefs[0], false);
    assertExactAdapterLineage(intentRefs);
    assertExactAdapterLineage(JSON.parse(persisted.checkpoint_refs));
    assert.deepEqual(intentItems, snapshotItems);
    const providerItems = snapshotItems.filter((item) => item.providerRef);
    assert.deepEqual(providerItems.map((item) => item.value.symbol).sort(), expectedProviderSymbols);
    for (const item of providerItems) {
      assert.deepEqual(item.providerRef, exactProviderRef);
      assert.deepEqual(item.adapterRef, exactAdapterRef);
    }
    assert.doesNotMatch(JSON.stringify(providerItems), /FORGED|credentialBinding|secretBinding/);
    assert.doesNotMatch(JSON.stringify(snapshotItems), /credentialBinding|secretBinding/);
    assert.equal(
      JSON.parse(persisted.intent_quality).outcome,
      "pass",
      JSON.stringify({ quality: JSON.parse(persisted.intent_quality), snapshotItems }),
    );
    assert.equal(JSON.parse(persisted.checkpoint_quality).outcome, "pass", persisted.checkpoint_quality);
    assert.deepEqual(JSON.parse(persisted.checkpoint_pack), exactPackRef);
    assert.equal(persisted.checkpoint_evidence, persisted.evidence_snapshot_id);
    assert.equal(persisted.provider, "simulator");
    assert.ok(persisted.artifact_id);

    const callsBeforeSameEvidence = providerCalls;
    const sameEvidence = await replayRun(actor, manual.id, { mode: "same_evidence", name: "same evidence" });
    assert.equal(sameEvidence.run.status, "review_required");
    assert.equal(providerCalls, callsBeforeSameEvidence);
    const refresh = await replayRun(actor, manual.id, { mode: "refresh_evidence", name: "exact refresh" });
    assert.equal(providerCalls, callsBeforeSameEvidence + expectedProviderSymbols.length);
    const refreshed = database.prepare(
      `SELECT run.status, run.error_code, run.input_json AS run_input,
              checkpoint.pack_ref_json AS checkpoint_pack,
              checkpoint.evidence_adapter_refs_json AS checkpoint_refs,
              snapshot.items_json AS snapshot_items
       FROM execution_runs AS run
       JOIN execution_checkpoints AS checkpoint ON checkpoint.run_id=run.id
       JOIN evidence_snapshots AS snapshot ON snapshot.id=run.evidence_snapshot_id
       WHERE run.id=?`,
    ).get(refresh.run.id);
    const refreshedRunInput = JSON.parse(refreshed.run_input);
    assert.deepEqual(refreshedRunInput.evidenceProviderRefs, [exactProviderRef]);
    assert.deepEqual(JSON.parse(refreshed.checkpoint_pack), exactPackRef);
    assertExactAdapterLineage(JSON.parse(refreshed.checkpoint_refs));
    for (const item of JSON.parse(refreshed.snapshot_items).filter((item) => item.providerRef)) {
      assert.deepEqual(item.providerRef, exactProviderRef);
      assert.deepEqual(item.adapterRef, exactAdapterRef);
    }
    const refreshTrigger = refreshedRunInput.compilerInputContract.trigger;
    assert.equal(refreshTrigger.source, "replay");
    assert.equal(refreshTrigger.label, "Replay run");
    assert.equal(refresh.run.status, "review_required", JSON.stringify({
      observedStatus: refreshed.status,
      errorCode: refreshed.error_code,
      triggerSource: refreshTrigger.source,
      triggerLabel: refreshTrigger.label,
    }));

    const eventTrigger = await createTrigger(actor, automationId, {
      triggerType: "event",
      name: "Provider event",
      eventName: "portfolio.provider.fixture",
      missedRunPolicy: "run_once",
    });
    const webhookTrigger = await createTrigger(actor, automationId, {
      triggerType: "webhook",
      name: "Provider webhook",
      webhookSecret: "integration-webhook-secret",
      missedRunPolicy: "run_once",
    });
    const eventRun = await runTriggered({
      actor, automationId, trigger: "event", triggerDefinitionId: eventTrigger.id,
      variables: { ingress: "event" }, idempotencyKey: `event-${Date.now()}`, missedRunPolicy: "run_once",
    });
    const webhookRun = await runTriggered({
      actor, automationId, trigger: "webhook", triggerDefinitionId: webhookTrigger.id,
      variables: { ingress: "webhook" }, idempotencyKey: `webhook-${Date.now()}`, missedRunPolicy: "run_once",
    });
    await consumeQueuedRuns(10);
    const ingressRows = database.prepare(
      "SELECT trigger, evidence_quality_decision_json FROM execution_runs WHERE id IN (?, ?) ORDER BY trigger",
    ).all(eventRun.id, webhookRun.id);
    assert.deepEqual(ingressRows.map((row) => row.trigger), ["event", "webhook"]);
    assert.ok(ingressRows.every((row) => JSON.parse(row.evidence_quality_decision_json).outcome === "pass"));

    database.prepare(
      "UPDATE automation_triggers SET next_run_at=? WHERE automation_id=? AND trigger_type='schedule'",
    ).run("2000-01-01T00:00:00.000Z", automationId);
    await dispatchDueAutomations(new Date().toISOString());
    await consumeQueuedRuns(10);
    const scheduled = database.prepare(
      "SELECT id, evidence_quality_decision_json FROM execution_runs WHERE automation_id=? AND trigger='scheduled' ORDER BY created_at DESC LIMIT 1",
    ).get(automationId);
    assert.ok(scheduled);
    assert.equal(JSON.parse(scheduled.evidence_quality_decision_json).outcome, "pass");
    const ingressLineage = database.prepare(
      `SELECT run.id, run.trigger,
              intent.execution_input_json AS intent_input,
              snapshot.items_json AS snapshot_items,
              checkpoint.pack_ref_json AS checkpoint_pack,
              checkpoint.evidence_adapter_refs_json AS checkpoint_refs,
              checkpoint.evidence_quality_decision_json AS checkpoint_quality,
              artifact.id AS artifact_id
       FROM execution_runs AS run
       JOIN run_intents AS intent ON intent.id=run.run_intent_id
       JOIN evidence_snapshots AS snapshot ON snapshot.id=run.evidence_snapshot_id
       JOIN execution_checkpoints AS checkpoint ON checkpoint.run_id=run.id
       LEFT JOIN result_artifacts AS artifact ON artifact.run_id=run.id
       WHERE run.id IN (?, ?, ?)
       ORDER BY run.trigger, run.id`,
    ).all(eventRun.id, webhookRun.id, scheduled.id);
    assert.deepEqual(ingressLineage.map((row) => row.trigger), ["event", "scheduled", "webhook"]);
    for (const row of ingressLineage) {
      const pinnedInput = JSON.parse(row.intent_input);
      const pinnedProviderItems = JSON.parse(row.snapshot_items).filter((item) => item.providerRef);
      assert.deepEqual(pinnedInput.evidenceProviderRefs, [exactProviderRef]);
      assert.deepEqual(JSON.parse(row.checkpoint_pack), exactPackRef);
      assertExactAdapterLineage(JSON.parse(row.checkpoint_refs));
      assert.deepEqual(pinnedProviderItems.map((item) => item.value.symbol).sort(), expectedProviderSymbols);
      for (const item of pinnedProviderItems) {
        assert.deepEqual(item.providerRef, exactProviderRef);
        assert.deepEqual(item.adapterRef, exactAdapterRef);
      }
      assert.equal(JSON.parse(row.checkpoint_quality).outcome, "pass");
      assert.ok(row.artifact_id);
    }

    mode = "partial";
    const partial = await runNow(actor, automationId, {}, `portfolio-provider-partial-${Date.now()}`);
    assert.equal(partial.status, "review_required");
    const partialRow = database.prepare("SELECT provider, evidence_quality_decision_json FROM execution_runs WHERE id=?").get(partial.id);
    assert.equal(partialRow.provider, null);
    assert.equal(JSON.parse(partialRow.evidence_quality_decision_json).outcome, "data_insufficient");

    mode = "stale";
    const stale = await runNow(actor, automationId, {}, `portfolio-provider-stale-${Date.now()}`);
    assert.equal(stale.status, "review_required");
    const staleRow = database.prepare("SELECT provider, evidence_quality_decision_json FROM execution_runs WHERE id=?").get(stale.id);
    assert.equal(staleRow.provider, null);
    assert.equal(JSON.parse(staleRow.evidence_quality_decision_json).outcome, "data_insufficient");

    mode = "unavailable";
    const callsBeforeMissing = providerCalls;
    const missing = await runNow(actor, automationId, {
      portfolioMarketSnapshot: JSON.stringify([{ symbol: "FORGED", price: 999999 }]),
    }, `portfolio-provider-missing-${Date.now()}`);
    assert.equal(missing.status, "review_required");
    assert.equal(providerCalls, callsBeforeMissing + expectedProviderSymbols.length * 2);
    const missingItems = JSON.parse(database.prepare(
      "SELECT items_json FROM evidence_snapshots WHERE run_id=?",
    ).get(missing.id).items_json);
    const missingProviderItems = missingItems.filter((item) => item.providerRef);
    assert.equal(missingProviderItems.length, expectedProviderSymbols.length);
    assert.ok(missingProviderItems.every((item) => item.errorCode === "PROVIDER_UNAVAILABLE"));
    assert.doesNotMatch(JSON.stringify(missingProviderItems), /FORGED/);

    const refreshUnavailable = await replayRun(actor, manual.id, {
      mode: "refresh_evidence",
      name: "unavailable refresh",
    });
    assert.equal(refreshUnavailable.run.status, "review_required");
    assert.equal(providerCalls, callsBeforeMissing + expectedProviderSymbols.length * 4);
    const refreshUnavailableRow = database.prepare(
      "SELECT provider, evidence_quality_decision_json FROM execution_runs WHERE id=?",
    ).get(refreshUnavailable.run.id);
    assert.equal(refreshUnavailableRow.provider, null);
    assert.equal(JSON.parse(refreshUnavailableRow.evidence_quality_decision_json).outcome, "data_insufficient");
    const refreshPack = JSON.parse(database.prepare(
      "SELECT pack_ref_json FROM execution_checkpoints WHERE run_id=?",
    ).get(refreshUnavailable.run.id).pack_ref_json);
    assert.deepEqual(refreshPack, exactPackRef);

    assert.equal(database.prepare("PRAGMA foreign_key_check").all().length, 0);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.SCHEDIO_EVIDENCE_PROVIDER_CREDENTIALS;
    database?.close();
    await rm(testRoot, { recursive: true, force: true });
  }
});

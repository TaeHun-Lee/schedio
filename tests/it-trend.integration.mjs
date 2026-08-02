import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { register } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { createEpochCurrentDatabase } from "./helpers/create-epoch-current-database.mjs";

const testRoot = await mkdtemp(path.join(tmpdir(), "schedio-it-trend-r1-"));
process.env.SCHEDIO_SQLITE_PATH = path.join(testRoot, "it-trend.sqlite3");
process.env.SCHEDIO_ARTIFACT_DIR = path.join(testRoot, "artifacts");
process.env.SCHEDIO_SIMULATOR_MODE = "enabled";
delete process.env.OPENAI_API_KEY;
register("../scripts/node-cloudflare-loader.mjs", import.meta.url);

let originalFetch;
let database;
try {
  await createEpochCurrentDatabase(process.env.SCHEDIO_SQLITE_PATH, "it-trend-r1-fixture");
  const runtime = await import("../scripts/node-cloudflare-runtime.mjs");
  database = runtime.env.DB.database;
  assert.equal(database.prepare("PRAGMA foreign_key_check").all().length, 0);

  const [repository, execution, registry, publication, memoryKernel, dbModule] = await Promise.all([
    import("../lib/server/schedioRepository.ts"),
    import("../lib/server/executionService.ts"),
    import("../lib/domainRegistry.ts"),
    import("../lib/publicationEvaluator.ts"),
    import("../lib/memoryKernel.ts"),
    import("../db/index.ts"),
  ]);
  const { createAutomationFromHistoricalInput, previewAutomation } = repository;
  const { getRunArtifact, replayRun, runNow } = execution;
  const { resolveDomainPack } = registry;
  const { evaluatePublication } = publication;
  const { validateJsonSchema } = memoryKernel;
  const { getD1 } = dbModule;
  const d1 = getD1();
  const pack = resolveDomainPack("it-trend");
  const actor = {
    ownerId: `it-trend-r1-${Date.now()}@example.com`,
    workspaceId: `workspace-it-trend-r1-${Date.now()}`,
    displayName: "IT Trend R1 Integration",
  };

  let feedAgeMinutes = 0;
  function rssFixture(count) {
    const base = Date.now() - feedAgeMinutes * 60_000;
    return `<?xml version="1.0"?><rss><channel>${Array.from({ length: count }, (_, index) => `
      <item><title>Integration trend ${index + 1}</title>
      <link>https://example.test/trends/${index + 1}?utm_source=fixture</link>
      <description>Bounded deterministic integration summary ${index + 1}</description>
      <pubDate>${new Date(base - index * 60_000).toUTCString()}</pubDate></item>`).join("")}</channel></rss>`;
  }
  let feedCount = 6;
  originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_url, init) => {
    assert.equal(init?.redirect, "error");
    const body = rssFixture(feedCount);
    return new Response(body, { status: 200, headers: { "content-type": "application/rss+xml" } });
  });

  function automationInput(label, lookbackMinutes = 1_440) {
    const requirement = structuredClone(pack.evidenceRequirements[0]);
    requirement.config = { ...requirement.config, lookbackMinutes };
    return {
      name: `IT Trend ${label}`,
      description: "Bounded exact IT Trend lifecycle fixture",
      scheduleKind: "daily",
      weekdays: [],
      time: "09:00",
      timezone: "UTC",
      holidayPolicy: "run",
      holidays: [],
      model: "gpt-5.6-sol",
      outputTemplate: "report",
      initialPromptInstruction: "Explain only the pinned deterministic Top 5.",
      initialOutputInstruction: "Return the exact Pack report schema.",
      domain: {
        kind: "predefined",
        packId: "it-trend",
        name: "IT Trend Top 5",
        memorySchemaMode: "json_schema",
        evidenceRequirements: [requirement],
      },
      initialMemoryRecords: [],
      activate: true,
    };
  }

  const topInput = automationInput("fresh");
  const preview = await previewAutomation(actor, topInput);
  assert.deepEqual(preview.domainDefinition.packRef, {
    id: pack.manifest.id,
    version: pack.manifest.version,
    contractVersion: pack.manifest.contractVersion,
    implementationDigest: pack.manifest.implementationDigest,
  });
  assert.equal(preview.domainDefinition.evidenceRequirements[0].adapterId, "it_trend_rss");
  assert.equal(preview.domainDefinition.evidenceRequirements[0].adapterVersion, "it-trend-rss-v1");
  const workspace = await createAutomationFromHistoricalInput(actor, topInput);
  const automationId = workspace.automation.id;
  const sourceRun = await runNow(actor, automationId, {}, `it-trend-fresh-${Date.now()}`);

  async function persistedLineage(runId) {
    const row = await d1.prepare(
      `SELECT run.id, run.status, run.provider, run.model, run.usage_json,
              run.input_json, run.evidence_quality_decision_json,
              checkpoint.pack_ref_json, checkpoint.evidence_adapter_refs_json,
              checkpoint.publication_policy_ref_json, checkpoint.result_validator_version,
              snapshot.items_json, snapshot.evidence_quality_decision_json AS snapshot_quality,
              artifact.id AS artifact_id, artifact.renderer_version
       FROM execution_runs AS run
       JOIN execution_checkpoints AS checkpoint ON checkpoint.run_id=run.id
       JOIN evidence_snapshots AS snapshot ON snapshot.run_id=run.id
       LEFT JOIN result_artifacts AS artifact ON artifact.run_id=run.id
       WHERE run.id=?`,
    ).bind(runId).first();
    assert.ok(row, `missing lineage ${runId}`);
    return row;
  }

  const sourceLineage = await persistedLineage(sourceRun.id);
  const sourceItems = JSON.parse(sourceLineage.items_json);
  assert.equal(sourceItems.length, 5);
  assert.ok(sourceItems.every((item) => item.fetchStatus === "succeeded" && item.freshness === "fresh"));
  assert.ok(sourceItems.every((item) => JSON.stringify(item.adapterRef) === JSON.stringify(JSON.parse(sourceLineage.evidence_adapter_refs_json)[0])));
  assert.equal(JSON.parse(sourceLineage.evidence_quality_decision_json).outcome, "pass");

  function exactResult(items, previousArtifactId = null) {
    const candidates = items
      .map((item) => ({ item, candidate: item.value }))
      .sort((left, right) => left.candidate.rank - right.candidate.rank);
    const rows = candidates.map(({ item, candidate }) => ({
      rank: candidate.rank,
      evidenceId: item.id,
      title: candidate.title,
      publisher: candidate.publisher,
      publishedAt: candidate.publishedAt,
      canonicalUrl: candidate.canonicalUrl,
      importanceScore: candidate.score,
      importanceReasons: candidate.importanceReasons,
      novelty: "new",
      previousRank: null,
      rankDelta: null,
      summary: candidate.summary,
    }));
    return {
      envelopeVersion: "2.0",
      headline: "Deterministic IT Trend Top 5",
      executiveSummary: "Five exact source-linked fixture trends.",
      claims: rows.map((row, index) => ({ id: `claim-${index + 1}`, statement: row.title, evidenceIds: [row.evidenceId], inference: false })),
      domainData: {
        contractVersion: "it-trend-report-v1",
        rankingPolicyVersion: "it-trend-ranking-v1",
        capturedAt: items[0].capturedAt,
        baseline: { state: previousArtifactId ? "available" : "none", previousResultArtifactId: previousArtifactId },
        topTrends: rows,
        comparison: {
          newEvidenceIds: rows.map((row) => row.evidenceId),
          updatedEvidenceIds: [],
          continuingEvidenceIds: [],
          droppedEvidenceIds: [],
        },
      },
      changes: [],
      findings: [],
      actionItems: [],
      sources: candidates.map(({ item }, index) => ({
        id: `source-${index + 1}`,
        evidenceId: item.id,
        title: item.title,
        publisher: item.publisher ?? null,
        publishedAt: item.publishedAt ?? null,
        url: item.sourceUrl ?? null,
        capturedAt: item.capturedAt,
        freshness: item.freshness,
        fetchStatus: item.fetchStatus,
        trustTier: item.trustTier,
        sourceType: item.sourceType,
        sourceRef: item.sourceRef ?? null,
        requirementId: item.requirementId ?? null,
        contentHash: item.contentHash ?? null,
      })),
      nextRunSuggestions: [],
      detail: "Fixture-only deterministic report.",
    };
  }

  const exactStructured = exactResult(sourceItems);
  const qualityDecision = JSON.parse(sourceLineage.evidence_quality_decision_json);
  const expectedSummary = evaluatePublication({
    pack,
    result: exactStructured,
    evidenceItems: sourceItems,
    schemaValid: validateJsonSchema(exactStructured.domainData, pack.reportSchema).length === 0,
    evidenceQualityDecision: qualityDecision,
    declarativePolicy: pack.declarativePublicationPolicy,
    declarativePolicyRef: JSON.parse(sourceLineage.publication_policy_ref_json),
    evidenceAdapterRefs: JSON.parse(sourceLineage.evidence_adapter_refs_json),
  });
  assert.equal(expectedSummary.publicationDecision.outcome, "pass");
  const raw = JSON.stringify(exactStructured);
  database.prepare("DELETE FROM result_artifacts WHERE run_id=?").run(sourceRun.id);
  database.prepare(
    `INSERT INTO result_artifacts(
      id, run_id, raw_output, raw_output_ref, raw_output_bytes, structured_result_json,
      normalization_status, renderer_version, validation_summary_json, created_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    sourceLineage.artifact_id,
    sourceRun.id,
    raw,
    null,
    Buffer.byteLength(raw),
    raw,
    "strict",
    sourceLineage.renderer_version,
    JSON.stringify(expectedSummary),
    new Date().toISOString(),
  );
  database.prepare("UPDATE execution_runs SET status='succeeded', completed_at=? WHERE id=?")
    .run(new Date().toISOString(), sourceRun.id);
  assert.equal((await getRunArtifact(actor, sourceRun.id)).validationSummary.publicationDecision.outcome, "pass");

  const runColumns = database.prepare("PRAGMA table_info(execution_runs)").all().map((row) => row.name);
  function cloneRow(table, columns, sourceWhereColumn, sourceWhereValue, changes) {
    const parameters = [];
    const projections = columns.map((column) => {
      if (Object.hasOwn(changes, column)) {
        parameters.push(changes[column]);
        return "?";
      }
      return `\"${column}\"`;
    });
    parameters.push(sourceWhereValue);
    database.prepare(
      `INSERT INTO ${table}(${columns.map((column) => `\"${column}\"`).join(",")})
       SELECT ${projections.join(",")} FROM ${table} WHERE ${sourceWhereColumn}=?`,
    ).run(...parameters);
  }

  const packColumns = {
    id: "pack_id",
    version: "pack_version",
    contractVersion: "pack_contract_version",
    implementationDigest: "pack_implementation_digest",
  };
  const forgedValues = {
    id: "forged-it-trend",
    version: "9.9.9",
    contractVersion: "9.9",
    implementationDigest: `sha256:${"0".repeat(64)}`,
  };
  const exactPackRef = JSON.parse(sourceLineage.pack_ref_json);
  let attackIndex = 0;
  for (const field of Object.keys(packColumns)) {
    for (const mode of ["forged", "missing"]) {
      attackIndex += 1;
      const priorRunId = `run-it-prior-${attackIndex}`;
      const priorArtifactId = `artifact-it-prior-${attackIndex}`;
      const previousPackRef = {
        ...exactPackRef,
        [field]: mode === "forged" ? forgedValues[field] : "",
      };
      const summary = evaluatePublication({
        pack,
        result: exactStructured,
        evidenceItems: sourceItems,
        schemaValid: true,
        evidenceQualityDecision: qualityDecision,
        declarativePolicy: pack.declarativePublicationPolicy,
        declarativePolicyRef: JSON.parse(sourceLineage.publication_policy_ref_json),
        evidenceAdapterRefs: JSON.parse(sourceLineage.evidence_adapter_refs_json),
        previousArtifact: {
          id: priorArtifactId,
          packRef: previousPackRef,
          domainData: exactStructured.domainData,
          evidenceItems: [],
          publicationOutcome: "pass",
        },
      });
      assert.equal(summary.publicationDecision.outcome, "blocked", `${field}/${mode}`);
      assert.ok(summary.publicationDecision.violations.some((item) => item.code === "IT_PREVIOUS_PACK_REF_MISMATCH"), `${field}/${mode}`);
      assert.throws(() => cloneRow("execution_runs", runColumns, "id", sourceRun.id, {
        id: priorRunId,
        idempotency_key: `it-prior-${attackIndex}`,
        [packColumns[field]]: previousPackRef[field],
      }), /PUBLICATION_PIPELINE_RUN_INVALID/, `${field}/${mode}`);
    }
  }

  const exactReplay = await replayRun(actor, sourceRun.id, { mode: "same_evidence", name: "exact same evidence" });
  const exactReplayLineage = await persistedLineage(exactReplay.run.id);
  assert.equal(exactReplayLineage.items_json, sourceLineage.items_json);

  feedCount = 4;
  feedAgeMinutes = 0;
  const partialWorkspace = await createAutomationFromHistoricalInput(actor, automationInput("partial"));
  const partialRun = await runNow(actor, partialWorkspace.automation.id, {}, `it-partial-${Date.now()}`);
  const partialLineage = await persistedLineage(partialRun.id);
  assert.equal(JSON.parse(partialLineage.evidence_quality_decision_json).outcome, "data_insufficient");
  assert.equal(partialLineage.provider, null);
  assert.equal(partialLineage.model, null);
  assert.equal(partialLineage.usage_json, null);

  feedCount = 6;
  feedAgeMinutes = 28_800;
  const staleWorkspace = await createAutomationFromHistoricalInput(actor, automationInput("stale", 43_200));
  const staleRun = await runNow(actor, staleWorkspace.automation.id, {}, `it-stale-${Date.now()}`);
  const staleLineage = await persistedLineage(staleRun.id);
  const staleItems = JSON.parse(staleLineage.items_json);
  assert.equal(staleItems.length, 5);
  assert.ok(staleItems.every((item) => item.freshness === "stale"));
  assert.equal(JSON.parse(staleLineage.evidence_quality_decision_json).outcome, "data_insufficient");
  assert.equal(staleLineage.provider, null);
  assert.equal(staleLineage.model, null);
  assert.equal(staleLineage.usage_json, null);
  const staleArtifact = await getRunArtifact(actor, staleRun.id);
  assert.ok(staleArtifact.evidenceItems.every((item) => item.freshness === "stale"));

  assert.equal(database.prepare("PRAGMA foreign_key_check").all().length, 0);
} finally {
  if (originalFetch) globalThis.fetch = originalFetch;
  database?.close();
  await rm(testRoot, { recursive: true, force: true });
}

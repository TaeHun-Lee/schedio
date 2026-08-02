import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { resolveDomainPack } from "../lib/domainRegistry.ts";
import {
  assertExactPublicationPipelineRef,
  buildPublicationPipelineRef,
  projectPublicationLineageReadVerification,
  resolvePublicationPipelineRefForWrite,
} from "../lib/server/executionService.ts";
import type {
  DomainPublicationEvaluatorAuthority,
  DomainPackRef,
  ExactPublicationPolicyRef,
  PublicationPipelineRef,
} from "../types/domain.ts";

const migrationSql = readFileSync(
  new URL("../migrations/epoch-0001/forward/1101_publication_pipeline_lineage.sql", import.meta.url),
  "utf8",
).replaceAll("--> statement-breakpoint", "");
const authorityMigrationSql = readFileSync(
  new URL("../migrations/epoch-0002/forward/1200_domain_publication_evaluator_authority.sql", import.meta.url),
  "utf8",
).replaceAll("--> statement-breakpoint", "");

const policyRef: ExactPublicationPolicyRef = {
  domainDefinitionVersionId: "domain-v1",
  domainDefinitionVersion: 1,
  contractVersion: "1.0",
  policyVersion: "policy-v1",
  policyDigest: `sha256:${"1".repeat(64)}`,
  evaluatorVersion: "schedio-declarative-publication-evaluator-v1",
};
const pack = resolveDomainPack("generic");
const pipelineRef = buildPublicationPipelineRef(pack, policyRef);
const packRef = pipelineRef.packRef;

function insertDomainDefinition(
  db: DatabaseSync,
  selectedPackRef: DomainPackRef = packRef,
  authority?: DomainPublicationEvaluatorAuthority,
) {
  const columns = [
    "id", "automation_id", "version", "pack_id", "pack_version", "pack_contract_version",
    "pack_implementation_digest", "declarative_publication_policy_json",
    "declarative_publication_policy_digest", "declarative_publication_evaluator_version",
    ...(authority === undefined ? [] : ["publication_evaluator_authority_json"]),
  ];
  db.prepare(`INSERT INTO domain_definition_versions (${columns.join(",")})
    VALUES (${columns.map(() => "?").join(",")})`).run(
    policyRef.domainDefinitionVersionId,
    "automation-1",
    policyRef.domainDefinitionVersion,
    selectedPackRef.id,
    selectedPackRef.version,
    selectedPackRef.contractVersion,
    selectedPackRef.implementationDigest,
    JSON.stringify({ contractVersion: policyRef.contractVersion, policyVersion: policyRef.policyVersion }),
    policyRef.policyDigest,
    policyRef.evaluatorVersion,
    ...(authority === undefined ? [] : [JSON.stringify(authority)]),
  );
}

function createDatabase(options: {
  authority?: DomainPublicationEvaluatorAuthority;
  selectedPackRef?: DomainPackRef;
  applyAuthorityMigration?: boolean;
  seedDomain?: boolean;
} = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE domain_definition_versions (
      id TEXT PRIMARY KEY, automation_id TEXT NOT NULL, version INTEGER NOT NULL,
      pack_id TEXT NOT NULL, pack_version TEXT NOT NULL,
      pack_contract_version TEXT NOT NULL, pack_implementation_digest TEXT NOT NULL,
      declarative_publication_policy_json TEXT,
      declarative_publication_policy_digest TEXT,
      declarative_publication_evaluator_version TEXT
    );
    CREATE TABLE run_intents (
      id TEXT PRIMARY KEY, automation_id TEXT NOT NULL,
      result_validator_version TEXT, publication_policy_ref_json TEXT,
      pack_ref_json TEXT, domain_definition_version_id TEXT,
      domain_definition_version INTEGER
    );
    CREATE TABLE execution_runs (
      id TEXT PRIMARY KEY, automation_id TEXT NOT NULL, run_intent_id TEXT,
      domain_definition_version INTEGER NOT NULL, pack_id TEXT NOT NULL,
      pack_version TEXT NOT NULL, pack_contract_version TEXT NOT NULL,
      pack_implementation_digest TEXT NOT NULL, publication_policy_ref_json TEXT,
      checkpoint_id TEXT, evidence_snapshot_id TEXT
    );
    CREATE TABLE evidence_snapshots (
      id TEXT PRIMARY KEY, automation_id TEXT NOT NULL, run_id TEXT NOT NULL,
      domain_definition_version INTEGER NOT NULL, pack_ref_json TEXT
    );
    CREATE TRIGGER evidence_snapshot_immutable
    BEFORE UPDATE ON evidence_snapshots
    BEGIN SELECT RAISE(ABORT, 'EVIDENCE_SNAPSHOT_IMMUTABLE'); END;
    CREATE TABLE execution_checkpoints (
      id TEXT PRIMARY KEY, run_id TEXT NOT NULL, automation_id TEXT NOT NULL,
      run_intent_id TEXT, evidence_snapshot_id TEXT NOT NULL,
      domain_definition_version INTEGER NOT NULL,
      result_validator_version TEXT NOT NULL, pack_ref_json TEXT NOT NULL,
      publication_policy_ref_json TEXT
    );
  `);
  db.exec(migrationSql);
  if (options.applyAuthorityMigration) db.exec(authorityMigrationSql);
  if (options.seedDomain !== false) {
    insertDomainDefinition(db, options.selectedPackRef, options.authority);
  }
  return db;
}

function json(value: unknown) {
  return value === null || value === undefined ? null : JSON.stringify(value);
}

function insertIntent(db: DatabaseSync, input: {
  id?: string;
  identity?: string;
  policy?: ExactPublicationPolicyRef | null;
  packValue?: typeof packRef | null;
  pipeline?: PublicationPipelineRef | null;
} = {}) {
  db.prepare(`INSERT INTO run_intents (
    id, automation_id, result_validator_version, publication_policy_ref_json,
    pack_ref_json, domain_definition_version_id, domain_definition_version,
    publication_pipeline_ref_json
  ) VALUES (?,?,?,?,?,?,?,?)`).run(
    input.id ?? "intent-1",
    "automation-1",
    input.identity ?? pipelineRef.identity,
    json(input.policy === undefined ? policyRef : input.policy),
    json(input.packValue === undefined ? packRef : input.packValue),
    policyRef.domainDefinitionVersionId,
    policyRef.domainDefinitionVersion,
    json(input.pipeline === undefined ? pipelineRef : input.pipeline),
  );
}

function insertRun(db: DatabaseSync, input: {
  id?: string;
  intentId?: string | null;
  checkpointId?: string;
  evidenceId?: string;
  policy?: ExactPublicationPolicyRef | null;
  packValue?: typeof packRef;
  pipeline?: PublicationPipelineRef | null;
} = {}) {
  const selectedPack = input.packValue ?? packRef;
  db.prepare(`INSERT INTO execution_runs (
    id, automation_id, run_intent_id, domain_definition_version,
    pack_id, pack_version, pack_contract_version, pack_implementation_digest,
    publication_policy_ref_json, checkpoint_id, evidence_snapshot_id,
    publication_pipeline_ref_json
  ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    input.id ?? "run-1",
    "automation-1",
    input.intentId === undefined ? "intent-1" : input.intentId,
    policyRef.domainDefinitionVersion,
    selectedPack.id,
    selectedPack.version,
    selectedPack.contractVersion,
    selectedPack.implementationDigest,
    json(input.policy === undefined ? policyRef : input.policy),
    input.checkpointId ?? "checkpoint-1",
    input.evidenceId ?? "evidence-1",
    json(input.pipeline === undefined ? pipelineRef : input.pipeline),
  );
}

function insertEvidence(db: DatabaseSync, input: {
  id?: string;
  runId?: string;
  policy?: ExactPublicationPolicyRef | null;
  packValue?: typeof packRef;
  pipeline?: PublicationPipelineRef | null;
} = {}) {
  db.prepare(`INSERT INTO evidence_snapshots (
    id, automation_id, run_id, domain_definition_version, pack_ref_json,
    publication_policy_ref_json, publication_pipeline_ref_json
  ) VALUES (?,?,?,?,?,?,?)`).run(
    input.id ?? "evidence-1",
    "automation-1",
    input.runId ?? "run-1",
    policyRef.domainDefinitionVersion,
    json(input.packValue ?? packRef),
    json(input.policy === undefined ? policyRef : input.policy),
    json(input.pipeline === undefined ? pipelineRef : input.pipeline),
  );
}

function insertCheckpoint(db: DatabaseSync, input: {
  id?: string;
  runId?: string;
  intentId?: string | null;
  evidenceId?: string;
  identity?: string;
  policy?: ExactPublicationPolicyRef | null;
  packValue?: typeof packRef;
  pipeline?: PublicationPipelineRef | null;
} = {}) {
  db.prepare(`INSERT INTO execution_checkpoints (
    id, run_id, automation_id, run_intent_id, evidence_snapshot_id,
    domain_definition_version, result_validator_version, pack_ref_json,
    publication_policy_ref_json, publication_pipeline_ref_json
  ) VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
    input.id ?? "checkpoint-1",
    input.runId ?? "run-1",
    "automation-1",
    input.intentId === undefined ? "intent-1" : input.intentId,
    input.evidenceId ?? "evidence-1",
    policyRef.domainDefinitionVersion,
    input.identity ?? pipelineRef.identity,
    json(input.packValue ?? packRef),
    json(input.policy === undefined ? policyRef : input.policy),
    json(input.pipeline === undefined ? pipelineRef : input.pipeline),
  );
}

function changedPipeline(change: (value: PublicationPipelineRef) => void) {
  const value = structuredClone(pipelineRef);
  change(value);
  return value;
}

function recomputePipelineIdentity(value: PublicationPipelineRef) {
  value.identity = `schedio-publication-pipeline-v2:${JSON.stringify({
    genericEvaluatorRef: value.genericEvaluatorRef,
    declarativePolicyRef: value.declarativePolicyRef,
    packRef: value.packRef,
    packEvaluatorRef: value.packEvaluatorRef,
  })}`;
  return value;
}

function changedEvaluatorPipeline(
  base: PublicationPipelineRef,
  change: (value: NonNullable<PublicationPipelineRef["packEvaluatorRef"]>) => void,
) {
  const value = structuredClone(base);
  assert.ok(value.packEvaluatorRef);
  change(value.packEvaluatorRef);
  return value;
}

test("reviewer probe: sealed 1101 accepts caller-recomputed evaluator authority", () => {
  const db = createDatabase();
  const forged = recomputePipelineIdentity(changedPipeline((value) => {
    value.packEvaluatorRef = {
      id: "forged-evaluator",
      version: "9",
      implementationDigest: `sha256:${"f".repeat(64)}`,
      packRef: structuredClone(value.packRef),
    };
  }));
  assert.doesNotThrow(() => insertIntent(db, {
    identity: forged.identity,
    pipeline: forged,
  }));
  db.close();
});

test("1200 binds exact nullable evaluator authority and rejects recomputed caller variants", () => {
  const genericAuthority: DomainPublicationEvaluatorAuthority = {
    contractVersion: "schedio-domain-publication-evaluator-authority-v1",
    packRef: structuredClone(packRef),
    packEvaluatorRef: null,
  };
  const exact = createDatabase({
    applyAuthorityMigration: true,
    authority: genericAuthority,
  });
  assert.doesNotThrow(() => insertIntent(exact));
  assert.throws(() => exact.exec(
    "UPDATE domain_definition_versions SET publication_evaluator_authority_json = NULL",
  ), /AUTHORITY_IMMUTABLE/);
  exact.close();

  const forgedAddition = recomputePipelineIdentity(changedPipeline((value) => {
    value.packEvaluatorRef = {
      id: "forged-evaluator",
      version: "9",
      implementationDigest: `sha256:${"f".repeat(64)}`,
      packRef: structuredClone(value.packRef),
    };
  }));
  const noEvaluator = createDatabase({
    applyAuthorityMigration: true,
    authority: genericAuthority,
  });
  assert.throws(() => insertIntent(noEvaluator, {
    identity: forgedAddition.identity,
    pipeline: forgedAddition,
  }), /PUBLICATION_EVALUATOR_AUTHORITY_MISMATCH/);
  noEvaluator.close();

  const evaluatorPack = resolveDomainPack("portfolio-tracker");
  const evaluatorPipeline = buildPublicationPipelineRef(evaluatorPack, policyRef);
  assert.ok(evaluatorPipeline.packEvaluatorRef);
  const evaluatorAuthority: DomainPublicationEvaluatorAuthority = {
    contractVersion: "schedio-domain-publication-evaluator-authority-v1",
    packRef: structuredClone(evaluatorPipeline.packRef),
    packEvaluatorRef: structuredClone(evaluatorPipeline.packEvaluatorRef),
  };
  const exactEvaluator = createDatabase({
    applyAuthorityMigration: true,
    selectedPackRef: evaluatorPipeline.packRef,
    authority: evaluatorAuthority,
  });
  assert.doesNotThrow(() => insertIntent(exactEvaluator, {
    identity: evaluatorPipeline.identity,
    packValue: evaluatorPipeline.packRef,
    pipeline: evaluatorPipeline,
  }));
  exactEvaluator.close();
  const variants = [
    recomputePipelineIdentity({ ...structuredClone(evaluatorPipeline), packEvaluatorRef: null }),
    recomputePipelineIdentity(changedEvaluatorPipeline(evaluatorPipeline, (ref) => { ref.id += "-forged"; })),
    recomputePipelineIdentity(changedEvaluatorPipeline(evaluatorPipeline, (ref) => { ref.version += "-forged"; })),
    recomputePipelineIdentity(changedEvaluatorPipeline(evaluatorPipeline, (ref) => {
      ref.implementationDigest = `sha256:${"e".repeat(64)}`;
    })),
    recomputePipelineIdentity(changedEvaluatorPipeline(evaluatorPipeline, (ref) => {
      ref.packRef.version += "-forged";
    })),
  ];
  for (const variant of variants) {
    const db = createDatabase({
      applyAuthorityMigration: true,
      selectedPackRef: evaluatorPipeline.packRef,
      authority: evaluatorAuthority,
    });
    assert.throws(() => insertIntent(db, {
      identity: variant.identity,
      packValue: evaluatorPipeline.packRef,
      pipeline: variant,
    }), /PUBLICATION_EVALUATOR_AUTHORITY_MISMATCH/);
    db.close();
  }
});

test("1200 leaves prior DomainDefinition rows legacy_unverified and refuses current promotion", () => {
  const db = createDatabase();
  db.exec(authorityMigrationSql);
  assert.equal(db.prepare(`SELECT publication_evaluator_authority_json AS authority
    FROM domain_definition_versions`).get()?.authority, null);
  assert.throws(() => insertIntent(db), /PUBLICATION_EVALUATOR_AUTHORITY_MISMATCH/);
  db.prepare(`INSERT INTO run_intents (
    id, automation_id, result_validator_version, publication_policy_ref_json,
    pack_ref_json, domain_definition_version_id, domain_definition_version,
    publication_pipeline_ref_json
  ) VALUES ('legacy-authority-intent','automation-1','schedio-result-validator-v2',NULL,NULL,NULL,NULL,NULL)`).run();
  db.close();
});

test("app constructs one exact structured ref and rejects policy, Pack, evaluator, and validator forgery", () => {
  assert.equal(pipelineRef.contractVersion, "schedio-publication-pipeline-ref-v1");
  assert.equal(pipelineRef.identity.startsWith("schedio-publication-pipeline-v2:"), true);
  assert.deepEqual(pipelineRef.declarativePolicyRef, policyRef);
  assert.deepEqual(pipelineRef.packRef, packRef);
  assert.doesNotThrow(() => assertExactPublicationPipelineRef({
    pack,
    policyRef,
    identity: pipelineRef.identity,
    ref: pipelineRef,
  }));
  const attacks = [
    changedPipeline((value) => { value.identity += "-forged"; }),
    changedPipeline((value) => { value.genericEvaluatorRef.implementationDigest = `sha256:${"0".repeat(64)}`; }),
    changedPipeline((value) => { value.declarativePolicyRef.policyDigest = `sha256:${"2".repeat(64)}`; }),
    changedPipeline((value) => { value.packRef.version = "forged"; }),
  ];
  for (const attack of attacks) {
    assert.throws(() => assertExactPublicationPipelineRef({
      pack,
      policyRef,
      identity: pipelineRef.identity,
      ref: attack,
    }), /structured publication pipeline reference/i);
  }
  assert.throws(() => assertExactPublicationPipelineRef({
    pack,
    policyRef,
    identity: pipelineRef.identity,
    ref: null,
  }), /structured publication pipeline reference/i);
  const replayed = resolvePublicationPipelineRefForWrite({
    pack,
    policyRef,
    identity: pipelineRef.identity,
    pinnedHistoricalInput: true,
    ref: pipelineRef,
  });
  assert.equal(JSON.stringify(replayed), JSON.stringify(pipelineRef));
  assert.throws(() => resolvePublicationPipelineRefForWrite({
    pack,
    policyRef,
    identity: pipelineRef.identity,
    pinnedHistoricalInput: true,
  }), /cannot synthesize a missing historical/i);
  assert.equal(resolvePublicationPipelineRefForWrite({
    pack,
    identity: "schedio-result-validator-v2",
    pinnedHistoricalInput: true,
  }), undefined);
});

test("read projection verifies only exact lineage and downgrades pre-cutover current identities", () => {
  assert.equal(projectPublicationLineageReadVerification("exact"), "verified");
  assert.equal(projectPublicationLineageReadVerification("historical_null"), "legacy_unverified");
  assert.equal(projectPublicationLineageReadVerification("legacy"), "legacy_unverified");

  const service = readFileSync(new URL("../lib/server/executionService.ts", import.meta.url), "utf8");
  const evidenceRead = service.slice(
    service.indexOf("export async function getRunEvidence"),
    service.indexOf("export async function getRunArtifact"),
  );
  const artifactRead = service.slice(
    service.indexOf("async function artifactReadContext"),
    service.indexOf("export async function dispatchDueAutomations"),
  );
  assert.match(evidenceRead, /const publicationLineage = assertPinnedPublicationLineage/);
  assert.match(evidenceRead, /verification: projectPublicationLineageReadVerification\(publicationLineage\)/);
  assert.match(artifactRead, /compatibility: context\.compatibility/);
  assert.match(artifactRead, /verification: "legacy_unverified" as const/);
  assert.doesNotMatch(artifactRead, /allowHistoricalPublicationPipeline: false/);
});

test("1101 adds exactly five columns and seven guards and accepts exact four-way lineage", () => {
  const db = createDatabase();
  const addedColumns = [
    ["run_intents", "publication_pipeline_ref_json"],
    ["execution_runs", "publication_pipeline_ref_json"],
    ["execution_checkpoints", "publication_pipeline_ref_json"],
    ["evidence_snapshots", "publication_policy_ref_json"],
    ["evidence_snapshots", "publication_pipeline_ref_json"],
  ];
  for (const [table, column] of addedColumns) {
    assert.equal(db.prepare(`SELECT 1 FROM pragma_table_info(?) WHERE name = ?`).get(table, column)?.["1"], 1);
  }
  const expectedTriggers = [
    "evidence_snapshot_publication_pipeline_insert_guard",
    "execution_checkpoint_publication_pipeline_insert_guard",
    "execution_checkpoint_publication_pipeline_ref_immutable",
    "execution_run_publication_pipeline_insert_guard",
    "execution_run_publication_pipeline_ref_immutable",
    "run_intent_publication_pipeline_insert_guard",
    "run_intent_publication_pipeline_ref_immutable",
  ];
  const actualTriggers = db.prepare(`SELECT name FROM sqlite_schema
    WHERE type = 'trigger' AND name LIKE '%publication_pipeline%'
    ORDER BY name`).all().map((row) => String(row.name));
  assert.deepEqual(actualTriggers, expectedTriggers);
  insertIntent(db);
  insertRun(db);
  insertEvidence(db);
  insertCheckpoint(db);
  assert.equal(db.prepare("SELECT count(*) AS count FROM execution_checkpoints").get()?.count, 1);
  for (const table of ["run_intents", "execution_runs", "execution_checkpoints"]) {
    assert.throws(() => db.exec(`UPDATE ${table} SET publication_pipeline_ref_json = NULL`), /IMMUTABLE/);
  }
  assert.throws(() => db.exec("UPDATE evidence_snapshots SET publication_pipeline_ref_json = NULL"), /EVIDENCE_SNAPSHOT_IMMUTABLE/);
});

test("1101 rejects missing, forged policy, Pack, evaluator, validator, and parentless run identities", () => {
  const cases: Array<() => void> = [];
  {
    const db = createDatabase();
    cases.push(() => insertIntent(db, { pipeline: null }));
  }
  {
    const db = createDatabase();
    cases.push(() => insertIntent(db, { identity: `${pipelineRef.identity}-forged` }));
  }
  {
    const db = createDatabase();
    cases.push(() => insertIntent(db, {
      policy: { ...policyRef, policyDigest: `sha256:${"2".repeat(64)}` },
    }));
  }
  {
    const db = createDatabase();
    cases.push(() => insertIntent(db, { packValue: { ...packRef, version: "forged" } }));
  }
  {
    const db = createDatabase();
    cases.push(() => insertIntent(db, {
      pipeline: changedPipeline((value) => { value.genericEvaluatorRef.version = "forged"; }),
    }));
  }
  {
    const db = createDatabase();
    cases.push(() => insertRun(db, {
      intentId: null,
      pipeline: changedPipeline((value) => { value.genericEvaluatorRef.version = "forged"; }),
    }));
  }
  for (const run of cases) assert.throws(run, /PUBLICATION_PIPELINE/);
});

test("1101 rejects cross-run evidence/checkpoint mismatch while preserving legacy NULL rows", () => {
  const db = createDatabase();
  insertIntent(db, { id: "intent-1" });
  insertRun(db, { id: "run-1", intentId: "intent-1", checkpointId: "checkpoint-1", evidenceId: "evidence-1" });
  assert.throws(() => insertEvidence(db, {
    id: "evidence-bad",
    runId: "run-1",
    pipeline: changedPipeline((value) => { value.packRef.version = "forged"; }),
  }), /PUBLICATION_PIPELINE_EVIDENCE_MISMATCH/);
  insertEvidence(db, { id: "evidence-1", runId: "run-1" });
  assert.throws(() => insertCheckpoint(db, {
    id: "checkpoint-1",
    evidenceId: "evidence-bad",
  }), /PUBLICATION_PIPELINE_CHECKPOINT_PARENT_MISMATCH/);
  assert.throws(() => insertCheckpoint(db, {
    id: "checkpoint-1",
    identity: `${pipelineRef.identity}-forged`,
  }), /PUBLICATION_PIPELINE_CHECKPOINT_INVALID/);
  insertCheckpoint(db);

  db.prepare(`INSERT INTO run_intents (
    id, automation_id, result_validator_version, publication_policy_ref_json,
    pack_ref_json, domain_definition_version_id, domain_definition_version,
    publication_pipeline_ref_json
  ) VALUES ('legacy-intent','automation-1','schedio-result-validator-v2',NULL,NULL,NULL,NULL,NULL)`).run();
  db.prepare(`INSERT INTO execution_runs (
    id, automation_id, run_intent_id, domain_definition_version,
    pack_id, pack_version, pack_contract_version, pack_implementation_digest,
    publication_policy_ref_json, checkpoint_id, evidence_snapshot_id,
    publication_pipeline_ref_json
  ) VALUES ('legacy-run','automation-1','legacy-intent',1,'generic','1.0.0','1.0','sha256:legacy',NULL,'legacy-checkpoint','legacy-evidence',NULL)`).run();
  db.prepare(`INSERT INTO evidence_snapshots (
    id, automation_id, run_id, domain_definition_version, pack_ref_json,
    publication_policy_ref_json, publication_pipeline_ref_json
  ) VALUES ('legacy-evidence','automation-1','legacy-run',1,NULL,NULL,NULL)`).run();
  db.prepare(`INSERT INTO execution_checkpoints (
    id, run_id, automation_id, run_intent_id, evidence_snapshot_id,
    domain_definition_version, result_validator_version, pack_ref_json,
    publication_policy_ref_json, publication_pipeline_ref_json
  ) VALUES ('legacy-checkpoint','legacy-run','automation-1','legacy-intent','legacy-evidence',1,'schedio-result-validator-v2','{}',NULL,NULL)`).run();
  const legacy = db.prepare(`SELECT publication_pipeline_ref_json AS ref
    FROM execution_checkpoints WHERE id = 'legacy-checkpoint'`).get();
  assert.equal(legacy?.ref, null);
});

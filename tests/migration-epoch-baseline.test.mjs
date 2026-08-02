import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import {
  canonicalJson,
  extractSemanticNullablePaths,
  extractRequiredPredicates,
  normalizeSql,
  schemaDigest,
  sha256,
  splitRequiredTriggerSql,
  triggerInventory,
  rewriteSemanticTriggerSql,
} from "../scripts/migration-epoch/epoch-lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const legacyNames = readdirSync(path.join(root, "drizzle"))
  .filter((name) => /^\d{4}_.+\.sql$/.test(name))
  .sort();
const baselineSql = readFileSync(path.join(root, "migrations/epoch-0001/bootstrap/1000_epoch_0001_baseline.sql"), "utf8");
const adoptSql = readFileSync(path.join(root, "migrations/epoch-0001/adopt-legacy/1001_epoch_0001_legacy_split.sql"), "utf8");
const forwardSql = [
  readFileSync(path.join(root, "migrations/epoch-0001/forward/1100_prompt_version_governance.sql"), "utf8"),
  readFileSync(path.join(root, "migrations/epoch-0001/forward/1101_publication_pipeline_lineage.sql"), "utf8"),
  readFileSync(path.join(root, "migrations/epoch-0002/forward/1200_domain_publication_evaluator_authority.sql"), "utf8"),
];

function database() {
  const db = new DatabaseSync(":memory:");
  db.exec(`PRAGMA foreign_keys=ON; CREATE TABLE d1_migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  return db;
}

function apply(db, name, sql) {
  db.exec(sql);
  db.prepare("INSERT INTO d1_migrations(name) VALUES(?)").run(name);
}

function legacyDatabase() {
  const db = database();
  for (const name of legacyNames) apply(db, name, readFileSync(path.join(root, "drizzle", name), "utf8"));
  return db;
}

function health(db) {
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
  assert.equal(db.prepare("PRAGMA quick_check").get().quick_check, "ok");
}

function schemaObjects(db) {
  return db.prepare(`SELECT type, name, tbl_name AS tblName, sql FROM sqlite_schema
    WHERE name NOT LIKE 'sqlite_%' AND name <> 'd1_migrations' ORDER BY type,name,tbl_name`).all()
    .map((row) => ({ ...row, normalizedSql: normalizeSql(row.sql) }));
}

function dataProjection(db, tableNames) {
  return tableNames.map((name) => ({
    name,
    rows: db.prepare(`SELECT * FROM "${name.replaceAll('"', '""')}" ORDER BY rowid`).all()
      .map((row) => ({ ...row })),
  }));
}

test("legacy adoption changes only the split guard and receipt structure and preserves business data", () => {
  const db = legacyDatabase();
  db.prepare(`INSERT INTO automations(
    id,name,schedule_label,time,timezone,owner,model,status,prompt_version,memory_version,legacy_next_run_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(
    "epoch-data-probe", "Epoch data probe", "daily", "09:00", "Asia/Seoul",
    "owner", "model", "draft", 1, 1, "2026-07-30T00:00:00.000Z",
  );
  const beforeObjects = schemaObjects(db);
  const tableNames = beforeObjects.filter(({ type }) => type === "table").map(({ name }) => name);
  const beforeData = dataProjection(db, tableNames);
  const beforeBusinessSchema = beforeObjects.filter(({ type }) => type === "table" || type === "index");
  const beforeOtherTriggers = beforeObjects.filter(({ type, name }) => type === "trigger"
    && !["run_intent_compiler_lineage_v31_required_insert",
      "run_intent_compiler_lineage_v31_semantics_insert"].includes(name));

  db.exec(adoptSql);
  health(db);
  const afterObjects = schemaObjects(db);
  assert.deepEqual(dataProjection(db, tableNames), beforeData);
  assert.deepEqual(
    afterObjects.filter(({ type, name }) => (type === "table" || type === "index")
      && name !== "schedio_migration_epochs"),
    beforeBusinessSchema,
  );
  assert.deepEqual(
    afterObjects.filter(({ type, name }) => type === "trigger"
      && !name.startsWith("run_intent_compiler_lineage_v31_required_insert_p")
      && !name.startsWith("schedio_migration_epochs_no_")
      && name !== "run_intent_compiler_lineage_v31_semantics_insert"),
    beforeOtherTriggers,
  );
  const beforeSemantic = beforeObjects.find(({ name }) => name === "run_intent_compiler_lineage_v31_semantics_insert");
  const afterSemantic = afterObjects.find(({ name }) => name === "run_intent_compiler_lineage_v31_semantics_insert");
  assert.notEqual(afterSemantic.normalizedSql, beforeSemantic.normalizedSql);
  assert.doesNotMatch(afterSemantic.normalizedSql, /UNION ALL/i);
  const added = afterObjects.filter((row) => !beforeObjects.some((old) => old.type === row.type && old.name === row.name));
  assert.deepEqual(added.map(({ name }) => name).sort(), [
    "run_intent_compiler_lineage_v31_required_insert_p01",
    "run_intent_compiler_lineage_v31_required_insert_p02",
    "run_intent_compiler_lineage_v31_required_insert_p03",
    "run_intent_compiler_lineage_v31_required_insert_p04",
    "schedio_migration_epochs",
    "schedio_migration_epochs_no_delete",
    "schedio_migration_epochs_no_update",
  ].sort());
  assert.equal(triggerInventory(db).count, 55);
  db.close();
});

test("fresh baseline and exact legacy adoption converge at every common phase", () => {
  const legacy = legacyDatabase();
  legacy.exec(adoptSql);
  const fresh = database();
  apply(fresh, "1000_epoch_0001_baseline.sql", baselineSql);

  assert.equal(schemaDigest(fresh), schemaDigest(legacy));
  assert.equal(triggerInventory(fresh).sha256, triggerInventory(legacy).sha256);
  assert.equal(triggerInventory(fresh).count, 55);
  health(fresh);
  health(legacy);

  for (let index = 0; index < forwardSql.length; index += 1) {
    const name = [
      "1100_prompt_version_governance.sql",
      "1101_publication_pipeline_lineage.sql",
      "1200_domain_publication_evaluator_authority.sql",
    ][index];
    apply(fresh, name, forwardSql[index]);
    apply(legacy, name, forwardSql[index]);
    assert.equal(schemaDigest(fresh), schemaDigest(legacy));
    assert.equal(triggerInventory(fresh).sha256, triggerInventory(legacy).sha256);
    assert.equal(triggerInventory(fresh).count, [59, 66, 69][index]);
    health(fresh);
    health(legacy);
  }
  fresh.close();
  legacy.close();
});

test("receipt rows are append-only", () => {
  const db = database();
  apply(db, "1000_epoch_0001_baseline.sql", baselineSql);
  const digest = `sha256:${"a".repeat(64)}`;
  db.prepare(`INSERT INTO schedio_migration_epochs(
    epoch_id,branch,phase_index,phase_name,manifest_digest,source_kind,source_schema_digest,
    state_schema_digest,state_ledger_digest,state_contract_hash,previous_contract_hash,
    tool_contract_version,applied_at
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    "epoch-0001", "fresh", 0, "epoch_entry", digest, "fresh", digest,
    digest, digest, digest, null, "schedio-migration-planner-v1", "2026-07-30T00:00:00.000Z",
  );
  assert.throws(() => db.exec("UPDATE schedio_migration_epochs SET phase_name='forged'"), /append-only/);
  assert.throws(() => db.exec("DELETE FROM schedio_migration_epochs"), /append-only/);
  assert.equal(db.prepare("SELECT count(*) AS count FROM schedio_migration_epochs").get().count, 1);
  db.close();
});

function baseGuardRow() {
  const fingerprintA = `sha256:${"a".repeat(64)}`;
  const fingerprintB = `sha256:${"b".repeat(64)}`;
  const baseContract = { contractVersion: "schedio-prompt-input-v1", compilerVersion: "schedio-prompt-compiler-v3.1" };
  const inputContract = {
    contractVersion: "schedio-prompt-input-v1",
    compilerVersion: "schedio-prompt-compiler-v3.1",
    prompt: { state: "pinned", id: "prompt-1" },
    memory: { state: "pinned", snapshotId: "memory-1" },
    domain: { state: "pinned", definitionVersionId: "domain-1" },
    evidence: { state: "pinned", snapshotId: "evidence-1" },
    trigger: {
      scheduledFor: "2026-07-30T09:00:00.000Z", label: "open", capturedAt: "2026-07-30T08:59:00.000Z",
      source: "schedule", contextVariables: { phase: "open" },
    },
    previousRun: { resultArtifactId: "artifact-1" },
  };
  const derivation = {
    contractVersion: "schedio-prompt-derivation-v1",
    compilerVersion: "schedio-prompt-compiler-v3.1",
    baseCompilerInputFingerprint: fingerprintB,
    resolvedCompilerInputFingerprint: fingerprintA,
    promptVersionId: "prompt-1",
    memorySnapshotId: "memory-1",
    evidenceSnapshotId: "evidence-1",
    triggerDefinitionId: "trigger-1",
    triggerVersionId: "trigger-version-1",
    scheduledFor: "2026-07-30T09:00:00.000Z",
    previousResultArtifactId: "artifact-1",
  };
  return {
    execution_input_json: JSON.stringify({
      capturedAt: "2026-07-30T08:59:00.000Z", source: "schedule", variables: {},
      compilerInputContract: inputContract, compilerInputFingerprint: fingerprintA,
      compilerBaseContract: baseContract, compilerBaseFingerprint: fingerprintB,
      compilerDerivation: derivation, compilerDerivationFingerprint: `sha256:${"c".repeat(64)}`,
    }),
    compiler_base_contract_json: JSON.stringify(baseContract),
    compiler_base_fingerprint: fingerprintB,
    compiler_derivation_json: JSON.stringify(derivation),
    compiler_derivation_fingerprint: `sha256:${"c".repeat(64)}`,
    prompt_compiler_version: "schedio-prompt-compiler-v3.1",
    prompt_version_id: "prompt-1",
    memory_snapshot_id: "memory-1",
    domain_definition_version_id: "domain-1",
    scheduled_for: "2026-07-30T09:00:00.000Z",
    context_variables_json: JSON.stringify({ phase: "open" }),
    trigger_definition_id: "trigger-1",
    trigger_version_id: "trigger-version-1",
  };
}

const DELETE = Symbol("delete");
function jsonMutation(column, pathParts, value) {
  return (source) => {
    const row = structuredClone(source);
    const document = JSON.parse(row[column]);
    let target = document;
    for (const part of pathParts.slice(0, -1)) target = target[part];
    const key = pathParts.at(-1);
    if (value === DELETE) delete target[key];
    else target[key] = value;
    row[column] = JSON.stringify(document);
    return row;
  };
}
const input = (pathParts, value) => jsonMutation("execution_input_json", pathParts, value);
const derivation = (pathParts, value) => jsonMutation("compiler_derivation_json", pathParts, value);
const column = (name, value) => (source) => ({ ...structuredClone(source), [name]: value });

const predicateMutations = [
  column("execution_input_json", null), column("execution_input_json", "[]"),
  input(["capturedAt"], DELETE), input(["capturedAt"], 1), input(["source"], DELETE), input(["source"], 1),
  input(["variables"], DELETE), input(["variables"], []), input(["compilerInputContract"], DELETE), input(["compilerInputContract"], []),
  input(["compilerInputFingerprint"], DELETE), input(["compilerInputFingerprint"], 1), input(["compilerInputFingerprint"], "sha256:a"),
  input(["compilerInputFingerprint"], `sha257:${"a".repeat(64)}`), input(["compilerInputFingerprint"], `sha256:${"a".repeat(63)}z`),
  input(["compilerBaseContract"], DELETE), input(["compilerBaseContract"], []), input(["compilerBaseFingerprint"], DELETE),
  input(["compilerBaseFingerprint"], 1), input(["compilerBaseFingerprint"], "sha256:b"),
  input(["compilerBaseFingerprint"], `sha257:${"b".repeat(64)}`), input(["compilerBaseFingerprint"], `sha256:${"b".repeat(63)}z`),
  column("compiler_base_contract_json", null), column("compiler_base_contract_json", "[]"), column("compiler_base_fingerprint", null),
  column("compiler_base_contract_json", "{}"), column("compiler_base_fingerprint", `sha256:${"d".repeat(64)}`),
  input(["compilerDerivation"], DELETE), input(["compilerDerivation"], []), input(["compilerDerivationFingerprint"], DELETE),
  input(["compilerDerivationFingerprint"], 1), input(["compilerDerivationFingerprint"], "sha256:c"),
  input(["compilerDerivationFingerprint"], `sha257:${"c".repeat(64)}`), input(["compilerDerivationFingerprint"], `sha256:${"c".repeat(63)}z`),
  column("compiler_derivation_json", null), column("compiler_derivation_json", "[]"), column("compiler_derivation_fingerprint", null),
  column("compiler_derivation_json", "{}"), column("compiler_derivation_fingerprint", `sha256:${"d".repeat(64)}`),
  input(["compilerInputContract", "contractVersion"], DELETE), input(["compilerInputContract", "contractVersion"], "bad"),
  input(["compilerInputContract", "compilerVersion"], DELETE), input(["compilerInputContract", "compilerVersion"], "bad"),
  input(["compilerInputContract", "prompt", "state"], DELETE), input(["compilerInputContract", "prompt", "state"], "live"),
  input(["compilerInputContract", "prompt", "id"], DELETE), input(["compilerInputContract", "prompt", "id"], "other"),
  input(["compilerInputContract", "memory", "state"], DELETE), input(["compilerInputContract", "memory", "state"], "live"),
  input(["compilerInputContract", "memory", "snapshotId"], DELETE), input(["compilerInputContract", "memory", "snapshotId"], "other"),
  input(["compilerInputContract", "domain", "state"], DELETE), input(["compilerInputContract", "domain", "state"], "live"),
  input(["compilerInputContract", "domain", "definitionVersionId"], DELETE), input(["compilerInputContract", "domain", "definitionVersionId"], "other"),
  input(["compilerInputContract", "evidence", "state"], DELETE), input(["compilerInputContract", "evidence", "state"], "live"),
  input(["compilerInputContract", "evidence", "snapshotId"], DELETE), input(["compilerInputContract", "evidence", "snapshotId"], 1),
  input(["compilerInputContract", "evidence", "snapshotId"], ""), input(["compilerInputContract", "trigger", "scheduledFor"], DELETE),
  input(["compilerInputContract", "trigger", "scheduledFor"], "other"), input(["compilerInputContract", "trigger", "label"], DELETE),
  input(["compilerInputContract", "trigger", "label"], 1), input(["compilerInputContract", "trigger", "capturedAt"], DELETE),
  input(["compilerInputContract", "trigger", "capturedAt"], 1), input(["compilerInputContract", "trigger", "source"], DELETE),
  input(["compilerInputContract", "trigger", "source"], 1), input(["compilerInputContract", "trigger", "contextVariables"], DELETE),
  input(["compilerInputContract", "trigger", "contextVariables"], []), input(["compilerInputContract", "trigger", "contextVariables"], { other: true }),
  input(["compilerBaseContract", "contractVersion"], DELETE), input(["compilerBaseContract", "contractVersion"], "bad"),
  input(["compilerBaseContract", "compilerVersion"], DELETE), input(["compilerBaseContract", "compilerVersion"], "bad"),
  input(["compilerInputContract", "previousRun"], DELETE), input(["compilerInputContract", "previousRun"], []),
  input(["compilerInputContract", "previousRun", "resultArtifactId"], DELETE),
  derivation(["contractVersion"], DELETE), derivation(["contractVersion"], "bad"), derivation(["compilerVersion"], DELETE),
  derivation(["compilerVersion"], "bad"), derivation(["baseCompilerInputFingerprint"], DELETE),
  derivation(["baseCompilerInputFingerprint"], "other"), derivation(["resolvedCompilerInputFingerprint"], DELETE),
  derivation(["resolvedCompilerInputFingerprint"], "other"), derivation(["promptVersionId"], DELETE), derivation(["promptVersionId"], "other"),
  derivation(["memorySnapshotId"], DELETE), derivation(["memorySnapshotId"], "other"), derivation(["evidenceSnapshotId"], DELETE),
  derivation(["evidenceSnapshotId"], "other"), derivation(["triggerDefinitionId"], DELETE), derivation(["triggerDefinitionId"], "other"),
  derivation(["triggerVersionId"], DELETE), derivation(["triggerVersionId"], "other"), derivation(["scheduledFor"], DELETE),
  derivation(["scheduledFor"], "other"), derivation(["previousResultArtifactId"], DELETE), derivation(["previousResultArtifactId"], "other"),
];

function guardDatabase(triggerSqls, columns) {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE run_intents (${columns.map((name) => `"${name}" TEXT`).join(",")})`);
  for (const sql of triggerSqls) db.exec(sql);
  return db;
}

function accepted(db, row, columns) {
  try {
    db.prepare(`INSERT INTO run_intents (${columns.map((name) => `"${name}"`).join(",")}) VALUES (${columns.map(() => "?").join(",")})`)
      .run(...columns.map((name) => row[name] ?? null));
    return true;
  } catch {
    return false;
  }
}

function setJsonPath(document, dottedPath, value) {
  const parts = dottedPath.replace(/^\$\./, "").split(".");
  let target = document;
  for (const part of parts.slice(0, -1)) target = target[part];
  if (value === DELETE) delete target[parts.at(-1)];
  else target[parts.at(-1)] = value;
}

function semanticGuardRow() {
  const nullableContract = {
    prompt: { id: null }, domain: { definitionVersionId: null }, memory: { snapshotId: null },
    evidence: { snapshotId: null }, trigger: { scheduledFor: null }, previousRun: { resultArtifactId: null },
  };
  const compilerInputContract = {
    ...structuredClone(nullableContract), automation: { description: "Purpose", outputTemplate: "briefing" },
    trigger: { ...nullableContract.trigger, capturedAt: "2026-07-30T00:00:00.000Z", source: "manual" },
  };
  const compilerBaseContract = structuredClone(nullableContract);
  const compilerDerivation = {
    triggerDefinitionId: null, triggerVersionId: null, scheduledFor: null, previousResultArtifactId: null,
  };
  return {
    prompt_compiler_version: "schedio-prompt-compiler-v3.1",
    execution_input_json: JSON.stringify({
      capturedAt: "2026-07-30T00:00:00.000Z", source: "manual",
      variables: { automationPurpose: "Purpose", outputTemplate: "briefing", timezone: "Asia/Seoul" },
      compilerInputContract, compilerBaseContract,
    }),
    compiler_derivation_json: JSON.stringify(compilerDerivation),
    trigger_type: "manual", scheduled_for: null, automation_id: "automation-1",
    trigger_version_id: null, trigger_definition_id: null,
    context_variables_json: "{}", payload_json: "{}",
  };
}

function semanticGuardDatabase(triggerSql, columns) {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE run_intents (${columns.map((name) => `"${name}" TEXT`).join(",")});
    CREATE TABLE automations(id TEXT PRIMARY KEY, description TEXT, output_template TEXT, timezone TEXT);
    CREATE TABLE schedule_trigger_definition_versions(
      id TEXT PRIMARY KEY, trigger_id TEXT, timezone TEXT, context_variables_json TEXT
    );`);
  db.prepare("INSERT INTO automations(id,description,output_template,timezone) VALUES(?,?,?,?)")
    .run("automation-1", "Purpose", "briefing", "Asia/Seoul");
  db.exec(triggerSql);
  return db;
}

test("the Workerd-safe semantic trigger preserves the original predicates and nullable linkage behavior", () => {
  const legacy = legacyDatabase();
  const original = legacy.prepare("SELECT sql FROM sqlite_schema WHERE name=?")
    .get("run_intent_compiler_lineage_v31_semantics_insert").sql;
  legacy.close();
  const sourcePredicates = extractRequiredPredicates(original);
  const nullablePaths = extractSemanticNullablePaths(sourcePredicates.at(-1));
  const rewritten = rewriteSemanticTriggerSql(original);
  assert.equal(sourcePredicates.length, 17);
  assert.equal(nullablePaths.length, 16);
  assert.doesNotMatch(rewritten, /UNION\s+ALL/i);
  const normalizedRewrite = normalizeSql(rewritten);
  for (const predicate of sourcePredicates.slice(0, -1)) {
    assert.ok(normalizedRewrite.includes(normalizeSql(predicate)));
  }

  const columns = [...new Set([...original.matchAll(/NEW\.`([^`]+)`/g)].map((match) => match[1]))].sort();
  const referenceDb = semanticGuardDatabase(original, columns);
  const rewrittenDb = semanticGuardDatabase(rewritten, columns);
  const current = semanticGuardRow();
  assert.equal(accepted(referenceDb, current, columns), true);
  assert.equal(accepted(rewrittenDb, current, columns), true);

  for (const [index, { column: quotedColumn, path: quotedPath }] of nullablePaths.entries()) {
    const row = structuredClone(current);
    const columnName = quotedColumn.slice(1, -1);
    const pathName = quotedPath.slice(1, -1);
    const document = JSON.parse(row[columnName]);
    setJsonPath(document, pathName, DELETE);
    row[columnName] = JSON.stringify(document);
    assert.equal(accepted(referenceDb, row, columns), false, `nullable S${index + 1} reference`);
    assert.equal(accepted(rewrittenDb, row, columns), false, `nullable S${index + 1} rewrite`);
  }
  const representative = [
    input(["capturedAt"], "different")(current),
    input(["variables", "timezone"], "")(current),
    input(["variables", "__schedio_server.forged"], true)(current),
    column("payload_json", JSON.stringify({ promptVersionId: "forged" }))(current),
    column("execution_input_json", "{")(current),
  ];
  for (const [index, row] of representative.entries()) {
    assert.equal(accepted(rewrittenDb, row, columns), accepted(referenceDb, row, columns), `representative ${index}`);
    assert.equal(accepted(rewrittenDb, row, columns), false, `representative ${index} must reject`);
  }
  const historical = { ...current, prompt_compiler_version: "schedio-prompt-compiler-v3", execution_input_json: "{" };
  assert.equal(accepted(referenceDb, historical, columns), true);
  assert.equal(accepted(rewrittenDb, historical, columns), true);
  referenceDb.close();
  rewrittenDb.close();
});

test("the four split triggers preserve all 100 original predicates and compatibility cases", () => {
  const legacy = legacyDatabase();
  const original = legacy.prepare("SELECT sql FROM sqlite_schema WHERE name=?")
    .get("run_intent_compiler_lineage_v31_required_insert").sql;
  legacy.close();
  const predicates = extractRequiredPredicates(original);
  const split = splitRequiredTriggerSql(predicates).map(({ sql }) => sql);
  assert.equal(predicates.length, 100);
  assert.equal(predicateMutations.length, 100);
  const columns = [...new Set([...original.matchAll(/NEW\.`([^`]+)`/g)].map((match) => match[1]))].sort();
  const referenceDb = guardDatabase([original], columns);
  const splitDb = guardDatabase(split, columns);
  const current = baseGuardRow();
  assert.equal(accepted(referenceDb, current, columns), true);
  assert.equal(accepted(splitDb, current, columns), true);

  for (let index = 0; index < predicateMutations.length; index += 1) {
    const row = predicateMutations[index](current);
    const expected = accepted(referenceDb, row, columns);
    const actual = accepted(splitDb, row, columns);
    assert.equal(actual, expected, `P${String(index + 1).padStart(3, "0")}`);
    assert.equal(actual, false, `P${String(index + 1).padStart(3, "0")} must reject`);
  }

  for (const executionInput of ["{", "[]", "null"] ) {
    const row = { ...current, execution_input_json: executionInput };
    assert.equal(accepted(splitDb, row, columns), accepted(referenceDb, row, columns), executionInput);
  }
  for (const compilerVersion of ["schedio-prompt-compiler-v2", "schedio-prompt-compiler-v3"]) {
    const row = { ...current, prompt_compiler_version: compilerVersion, execution_input_json: "{" };
    assert.equal(accepted(referenceDb, row, columns), true);
    assert.equal(accepted(splitDb, row, columns), true);
  }
  referenceDb.close();
  splitDb.close();
});

test("baseline is generated schema, not a replay of historical migration 0025", () => {
  assert.doesNotMatch(baselineSql, /run_intent_compiler_lineage_v31_required_insert`\s*\n/);
  assert.match(baselineSql, /run_intent_compiler_lineage_v31_required_insert_p01/);
  assert.match(baselineSql, /CREATE TABLE schedio_migration_epochs/);
  const legacy = legacyDatabase();
  try {
    assert.equal(sha256(canonicalJson(extractRequiredPredicates(
      legacy.prepare("SELECT sql FROM sqlite_schema WHERE name='run_intent_compiler_lineage_v31_required_insert'").get().sql,
    ))).length, 64);
  } finally {
    legacy.close();
  }
});

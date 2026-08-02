import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const migration = readFileSync(new URL("../drizzle/0026_declarative_publication_policy.sql", import.meta.url), "utf8");
const statements = migration.split("--> statement-breakpoint").map((item) => item.trim()).filter(Boolean);
const persistenceParityMigration = readFileSync(
  new URL("../drizzle/0028_declarative_publication_policy_persistence_parity.sql", import.meta.url),
  "utf8",
);
const persistenceParityStatements = persistenceParityMigration
  .split("--> statement-breakpoint").map((item) => item.trim()).filter(Boolean);
const textStorageMigration = readFileSync(
  new URL("../drizzle/0029_declarative_publication_policy_text_storage.sql", import.meta.url),
  "utf8",
);
const textStorageStatements = textStorageMigration
  .split("--> statement-breakpoint").map((item) => item.trim()).filter(Boolean);
const defaultPolicy = {
  contractVersion: "1.0",
  maximumClaimCount: 100,
  maximumStaleEvidenceCount: 100,
  maximumUnknownEvidenceCount: 100,
  minimumCitationCoverage: 1,
  minimumClaimCount: 0,
  policyVersion: "safe-generic-v1",
  requiredSections: [],
  staleEvidenceOverflowOutcome: "data_insufficient",
  unknownEvidenceOverflowOutcome: "data_insufficient",
};
const digest = "sha256:bab3010a6086e4524a90985b4d6568945ea0193ba8de62f0c5524c22203b1bd7";

function pre0026() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  db.exec("CREATE TABLE domain_definition_versions(id TEXT PRIMARY KEY)");
  db.exec("CREATE TABLE execution_checkpoints(id TEXT PRIMARY KEY)");
  db.exec("CREATE TABLE execution_runs(id TEXT PRIMARY KEY)");
  db.exec("CREATE TABLE run_intents(id TEXT PRIMARY KEY)");
  return db;
}

function apply0026(db) {
  for (const statement of statements) db.exec(statement);
}

function apply0028(db) {
  for (const statement of persistenceParityStatements) db.exec(statement);
}

function apply0029(db) {
  for (const statement of textStorageStatements) db.exec(statement);
}

function policyBlobWithPointerBytes(bytes) {
  const marker = "BINARY_MARKER";
  const json = Buffer.from(JSON.stringify({
    ...defaultPolicy,
    requiredSections: [{ pointer: `/${marker}`, operator: "exists" }],
  }));
  const markerBytes = Buffer.from(marker);
  const offset = json.indexOf(markerBytes);
  assert.ok(offset >= 0);
  return Buffer.concat([
    json.subarray(0, offset),
    Buffer.from(bytes),
    json.subarray(offset + markerBytes.length),
  ]);
}

function policyJsonAtByteBoundary(targetBytes) {
  const boundary = {
    ...defaultPolicy,
    policyVersion: "byte-boundary-v1",
    requiredSections: Array.from({ length: 16 }, () => ({ pointer: "/", operator: "exists" })),
  };
  let json = JSON.stringify(boundary);
  let remaining = targetBytes - Buffer.byteLength(json);
  assert.ok(remaining >= 0);
  for (const section of boundary.requiredSections) {
    const added = Math.min(1_023, remaining);
    section.pointer += "a".repeat(added);
    remaining -= added;
  }
  json = JSON.stringify(boundary);
  assert.equal(remaining, 0);
  assert.equal(Buffer.byteLength(json), targetBytes);
  return json;
}

test("0026/0028/0029 preserve history while enforcing policy shape, bytes, storage class, and immutable pins", () => {
  const db = pre0026();
  db.exec("INSERT INTO domain_definition_versions(id) VALUES ('historical')");
  apply0026(db);
  const historical = db.prepare("SELECT * FROM domain_definition_versions WHERE id='historical'").get();
  assert.equal(historical.declarative_publication_policy_digest, digest);
  assert.deepEqual(JSON.parse(historical.declarative_publication_policy_json), defaultPolicy);

  const insert = db.prepare(`INSERT INTO domain_definition_versions(
    id, declarative_publication_policy_json, declarative_publication_policy_digest,
    declarative_publication_evaluator_version
  ) VALUES (?,?,?,?)`);
  const equipment = { ...defaultPolicy, policyVersion: "equipment-v1", requiredSections: [{ pointer: "/domainData/checklist", operator: "min_items", minItems: 1 }] };
  const research = { ...defaultPolicy, policyVersion: "research-v1", requiredSections: [{ pointer: "/domainData/notes", operator: "non_empty" }] };
  insert.run("equipment", JSON.stringify(equipment), `sha256:${"a".repeat(64)}`, "schedio-declarative-publication-evaluator-v1");
  insert.run("research", JSON.stringify(research), `sha256:${"b".repeat(64)}`, "schedio-declarative-publication-evaluator-v1");
  const missingMaximum = { ...defaultPolicy };
  delete missingMaximum.maximumClaimCount;
  for (const [id, invalid] of [
    ["malicious", { ...defaultPolicy, execute: "function(){}" }],
    ["missing", missingMaximum],
    ["html", { ...defaultPolicy, policyVersion: "<script>" }],
    ["unsafe", { ...defaultPolicy, requiredSections: [{ pointer: "/constructor", operator: "exists" }] }],
  ]) assert.throws(() => insert.run(id, JSON.stringify(invalid), `sha256:${"c".repeat(64)}`, "schedio-declarative-publication-evaluator-v1"), /DECLARATIVE_PUBLICATION_POLICY_INVALID/);
  assert.throws(() => db.exec("UPDATE domain_definition_versions SET declarative_publication_policy_digest='sha256:forged' WHERE id='equipment'"), /IMMUTABLE/);

  const ref = JSON.stringify({
    domainDefinitionVersionId: "equipment", domainDefinitionVersion: 1, contractVersion: "1.0",
    policyVersion: "equipment-v1", policyDigest: `sha256:${"a".repeat(64)}`,
    evaluatorVersion: "schedio-declarative-publication-evaluator-v1",
  });
  for (const table of ["execution_runs", "run_intents", "execution_checkpoints"]) {
    db.prepare(`INSERT INTO ${table}(id, publication_policy_ref_json) VALUES (?,?)`).run(`${table}-1`, ref);
    assert.throws(() => db.exec(`UPDATE ${table} SET publication_policy_ref_json=NULL WHERE id='${table}-1'`), /IMMUTABLE/);
  }

  const exported = db.prepare("SELECT * FROM domain_definition_versions WHERE id IN ('equipment','research') ORDER BY id").all();
  assert.equal(exported.length, 2);
  assert.equal(JSON.parse(exported[0].declarative_publication_policy_json).policyVersion, "equipment-v1");
  db.exec("DELETE FROM execution_checkpoints; DELETE FROM execution_runs; DELETE FROM run_intents; DELETE FROM domain_definition_versions WHERE id!='historical'");
  assert.equal(db.prepare("SELECT count(*) AS count FROM domain_definition_versions").get().count, 1);
  apply0028(db);
  apply0029(db);
  assert.equal(
    JSON.parse(db.prepare("SELECT declarative_publication_policy_json AS policy FROM domain_definition_versions WHERE id = ?").get("historical").policy).policyVersion,
    "safe-generic-v1",
  );

  const insertPolicy = (id, policyJson) => insert.run(
    id,
    policyJson,
    `sha256:${"d".repeat(64)}`,
    "schedio-declarative-publication-evaluator-v1",
  );
  const astralOverPointerBudget = `/${"😀".repeat(300)}`;
  assert.equal(Buffer.byteLength(astralOverPointerBudget), 1_201);
  const policyOverByteBudget = JSON.stringify({
    ...defaultPolicy,
    requiredSections: Array.from({ length: 20 }, (_, index) => ({
      pointer: `/${String(index).padStart(2, "0")}-${"a".repeat(995)}`,
      operator: "exists",
    })),
  });
  assert.ok(Buffer.byteLength(policyOverByteBudget) >= 21_000);
  assert.ok(Buffer.byteLength(policyOverByteBudget) <= 21_100);
  const invalidPolicies = [
    ["nul-policy-version", JSON.stringify({ ...defaultPolicy, policyVersion: "safe\0<script>" })],
    ["nul-unsafe-pointer", JSON.stringify({
      ...defaultPolicy,
      requiredSections: [{ pointer: "/safe\0/constructor", operator: "exists" }],
    })],
    ["astral-over-pointer-budget", JSON.stringify({
      ...defaultPolicy,
      requiredSections: [{ pointer: astralOverPointerBudget, operator: "exists" }],
    })],
    ["policy-over-byte-budget", policyOverByteBudget],
    ["lone-high-surrogate", JSON.stringify({
      ...defaultPolicy,
      requiredSections: [{ pointer: "/domainData/\ud800", operator: "exists" }],
    })],
  ];
  for (const [id, policyJson] of invalidPolicies) {
    const before = Number(db.prepare("SELECT count(*) AS count FROM domain_definition_versions").get().count);
    assert.throws(
      () => insertPolicy(id, policyJson),
      /DECLARATIVE_PUBLICATION_POLICY_PERSISTENCE_INVALID/,
      id,
    );
    assert.equal(
      Number(db.prepare("SELECT count(*) AS count FROM domain_definition_versions").get().count),
      before,
      id,
    );
  }

  const invalidBlobPolicies = [
    ["valid-json-bound-as-blob", Buffer.from(JSON.stringify(defaultPolicy))],
    ["malformed-overlong-c0-af", policyBlobWithPointerBytes([0xc0, 0xaf])],
    ["malformed-ff", policyBlobWithPointerBytes([0xff])],
    ["malformed-f5", policyBlobWithPointerBytes([0xf5, 0x80, 0x80, 0x80])],
    ["malformed-wtf8-surrogate", policyBlobWithPointerBytes([0xed, 0xa0, 0x80])],
  ];
  for (const [id, policyBlob] of invalidBlobPolicies) {
    const before = Number(db.prepare("SELECT count(*) AS count FROM domain_definition_versions").get().count);
    assert.throws(
      () => insertPolicy(id, policyBlob),
      /DECLARATIVE_PUBLICATION_POLICY_TEXT_STORAGE_INVALID/,
      id,
    );
    assert.equal(
      Number(db.prepare("SELECT count(*) AS count FROM domain_definition_versions").get().count),
      before,
      id,
    );
  }

  const exactPointer = `/${"😀".repeat(255)}aaa`;
  assert.equal(Buffer.byteLength(exactPointer), 1_024);
  insertPolicy("valid-pointer-boundary", JSON.stringify({
    ...defaultPolicy,
    policyVersion: "pointer-boundary-v1",
    requiredSections: [{ pointer: exactPointer, operator: "exists" }],
  }));
  insertPolicy("valid-policy-boundary", policyJsonAtByteBoundary(16_384));
  insertPolicy("valid-unicode", JSON.stringify({
    ...defaultPolicy,
    policyVersion: "unicode-v1",
    requiredSections: [{ pointer: "/데이터/😀", operator: "non_empty" }],
  }));
  insertPolicy("valid-normal", JSON.stringify(defaultPolicy));
  assert.equal(
    Number(db.prepare("SELECT count(*) AS count FROM domain_definition_versions WHERE id LIKE 'valid-%'").get().count),
    4,
  );
  assert.throws(
    () => db.exec("UPDATE domain_definition_versions SET declarative_publication_policy_json='{}' WHERE id='valid-normal'"),
    /DECLARATIVE_PUBLICATION_POLICY_IMMUTABLE/,
  );
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  db.close();
});

test("0026 lineage and application paths are explicit and no-write validation precedes D1 acquisition", () => {
  const journal = JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json", import.meta.url), "utf8"));
  const entry = journal.entries.find((item) => item.idx === 26);
  assert.equal(entry?.tag, "0026_declarative_publication_policy");
  const parityEntry = journal.entries.find((item) => item.idx === 28);
  assert.equal(parityEntry?.tag, "0028_declarative_publication_policy_persistence_parity");
  const textStorageEntry = journal.entries.find((item) => item.idx === 29);
  assert.equal(textStorageEntry?.tag, "0029_declarative_publication_policy_text_storage");
  const repository = readFileSync(new URL("../lib/server/schedioRepository.ts", import.meta.url), "utf8");
  const validation = readFileSync(new URL("../lib/server/validation.ts", import.meta.url), "utf8");
  const memoryRepository = readFileSync(new URL("../lib/server/memoryKernelRepository.ts", import.meta.url), "utf8");
  const execution = readFileSync(new URL("../lib/server/executionService.ts", import.meta.url), "utf8");
  assert.ok(validation.indexOf("assertDeclarativePublicationPolicy") < validation.indexOf("return {"));
  const createPath = repository.slice(
    repository.indexOf("export async function createAutomation("),
    repository.indexOf("export async function createAutomationFromHistoricalInput("),
  );
  assert.ok(createPath.indexOf("detachedCompilerPreview") < createPath.indexOf("const d1 = getD1()"));
  assert.match(memoryRepository, /declarative_publication_policy_json/);
  assert.match(memoryRepository, /declarativePublicationPolicy: proposed\.declarativePublicationPolicy/);
  const approval = memoryRepository.slice(
    memoryRepository.indexOf("async function approveDomainProposal"),
    memoryRepository.indexOf("export async function approveMemoryMutation"),
  );
  assert.ok(approval.indexOf("DECLARATIVE_PUBLICATION_POLICY_IDENTITY_MISMATCH") < approval.indexOf("const d1 = getD1()"));
  const restorePreview = memoryRepository.slice(
    memoryRepository.indexOf("export async function previewMemoryRestore"),
    memoryRepository.indexOf("export async function restoreMemorySnapshot"),
  );
  assert.match(restorePreview, /resolveHistoricalDeclarativePublicationPolicy/);
  assert.match(restorePreview, /policy: domainRows\[0\]\.declarativePublicationPolicyJson/);
  assert.match(restorePreview, /storedPolicyDigest: domainRows\[0\]\.declarativePublicationPolicyDigest/);
  assert.match(restorePreview, /storedEvaluatorVersion: domainRows\[0\]\.declarativePublicationEvaluatorVersion/);
  assert.match(
    restorePreview,
    /publicationPipelineIdentity\(installedPack, historicalPublicationContract\.policyRef\)/,
  );
  assert.match(
    restorePreview,
    /declarativePublicationPolicy: historicalPublicationContract\.policy/,
  );
  assert.match(restorePreview, /preserveDefinitionContract: true/);
  assert.ok(
    restorePreview.indexOf("resolveHistoricalDeclarativePublicationPolicy") <
      restorePreview.indexOf("return previewDomainChange"),
  );
  assert.match(execution, /publication_policy_ref_json/);
  assert.match(execution, /publicationPipelineIdentity\(pack, publicationPolicyRef\)/);
});

test("creation and domain-edit UI expose only a labelled advanced declarative JSON policy editor", () => {
  const create = readFileSync(new URL("../components/CreateScheduleDialog.tsx", import.meta.url), "utf8");
  const detail = readFileSync(new URL("../components/AutomationDetailPanel.tsx", import.meta.url), "utf8");
  for (const source of [create, detail]) {
    assert.match(source, /고급: 선언형 게시 품질 정책/);
    assert.match(source, /선언형 게시 정책 JSON/);
    assert.match(source, /declarativePublicationPolicy/);
    assert.doesNotMatch(source, /eval\(|new Function\(/);
  }
  assert.match(create, /preview\.domainDefinition\.declarativePublicationPolicy/);
  assert.match(detail, /exists, non_empty, min_items/);
});

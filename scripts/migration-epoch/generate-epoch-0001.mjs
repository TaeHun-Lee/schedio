import { DatabaseSync } from "node:sqlite";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import {
  MANIFEST_CONTRACT_VERSION,
  MANIFEST_SELF_TOKEN,
  RECEIPT_PROJECTION_CONTRACT_VERSION,
  RECEIPT_SCHEMA_SQL,
  TOOL_CONTRACT_VERSION,
  canonicalJson,
  extractRequiredPredicates,
  manifestDigest,
  normalizeSql,
  orderedFileDigest,
  orderedLedgerDigest,
  receiptProjectionDigest,
  rewriteSemanticTriggerSql,
  schemaDigest,
  schemaRows,
  sealReceipt,
  sha256,
  splitRequiredTriggerSql,
  triggerInventory,
} from "./epoch-lib.mjs";

const root = resolve(import.meta.dirname, "../..");
const designPath = join(root, "docs/ai/MIGRATION_EPOCH_CUTOVER_DESIGN.md");
const legacyDirectory = join(root, "drizzle");
const legacyMetaDirectory = join(legacyDirectory, "meta");
const epochDirectory = join(root, "migrations/epoch-0001");
const manifestPath = join(root, "migrations/manifests/epoch-0001.json");
const baselinePath = join(epochDirectory, "bootstrap/1000_epoch_0001_baseline.sql");
const adoptPath = join(epochDirectory, "adopt-legacy/1001_epoch_0001_legacy_split.sql");
const journalPath = join(epochDirectory, "meta/_journal.json");
const forwardPaths = [
  join(epochDirectory, "forward/1100_prompt_version_governance.sql"),
  join(epochDirectory, "forward/1101_publication_pipeline_lineage.sql"),
];
const ENTRY_SOURCE = "1000_epoch_0001_baseline.sql|1001_epoch_0001_legacy_split.sql";

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

function rawFileEntry(filePath) {
  const bytes = readFileSync(filePath);
  return { name: filePath.split(/[\\/]/).at(-1), bytesSha256: sha256(bytes) };
}

function auditPairs(section) {
  return [...section.matchAll(/^([0-9]{4}_[A-Za-z0-9_]+\.sql|[0-9]{4}_snapshot\.json)\s+([a-f0-9]{64})$/gm)]
    .map((match) => ({ name: match[1], bytesSha256: match[2] }));
}

function approvedAuditBaseline() {
  const design = readFileSync(designPath, "utf8");
  const sqlSection = design.slice(design.indexOf("### 2.2"), design.indexOf("### 2.3"));
  const snapshotSection = design.slice(design.indexOf("### 2.3"), design.indexOf("### 2.4"));
  const files = auditPairs(sqlSection);
  const snapshots = auditPairs(snapshotSection);
  ensure(files.length === 30, `approved design must seal 30 SQL files, found ${files.length}`);
  ensure(snapshots.length === 30, `approved design must seal 30 snapshots, found ${snapshots.length}`);
  const orderedSqlSha256 = sqlSection.match(/ordered digest `([a-f0-9]{64})`/)?.[1];
  const journalSha256 = sqlSection.match(/`_journal\.json` raw SHA-256은 `([a-f0-9]{64})`/)?.[1];
  const orderedSnapshotSha256 = snapshotSection.match(/ordered aggregate digest는 `([a-f0-9]{64})`/)?.[1];
  ensure(orderedSqlSha256 && journalSha256 && orderedSnapshotSha256, "approved audit aggregate hashes missing");
  return { files, snapshots, orderedSqlSha256, journalSha256, orderedSnapshotSha256 };
}

function verifyLegacyFreeze(approved) {
  const sqlFiles = readdirSync(legacyDirectory)
    .filter((name) => /^[0-9]{4}_.+\.sql$/.test(name))
    .sort();
  ensure(sqlFiles.length === 30, `legacy SQL count drift: ${sqlFiles.length}`);
  const actualFiles = sqlFiles.map((name) => rawFileEntry(join(legacyDirectory, name)));
  const actualSnapshots = readdirSync(legacyMetaDirectory)
    .filter((name) => /^[0-9]{4}_snapshot\.json$/.test(name))
    .sort()
    .map((name) => rawFileEntry(join(legacyMetaDirectory, name)));
  ensure(JSON.stringify(actualFiles) === JSON.stringify(approved.files), "legacy SQL raw-byte audit mismatch");
  ensure(JSON.stringify(actualSnapshots) === JSON.stringify(approved.snapshots), "legacy snapshot raw-byte audit mismatch");
  ensure(orderedFileDigest(actualFiles) === approved.orderedSqlSha256, "legacy ordered SQL digest mismatch");
  ensure(orderedFileDigest(actualSnapshots) === approved.orderedSnapshotSha256, "legacy ordered snapshot digest mismatch");
  ensure(sha256(readFileSync(join(legacyMetaDirectory, "_journal.json"))) === approved.journalSha256, "legacy journal raw-byte audit mismatch");
  return { actualFiles, actualSnapshots };
}

function createLedger(database) {
  database.exec(`CREATE TABLE d1_migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
}

function sourceChanges(database, source, knownSources, previousHashes) {
  const current = new Map(database.prepare(
    "SELECT name, sql FROM sqlite_schema WHERE type='trigger' ORDER BY name",
  ).all().map((row) => [row.name, sha256(normalizeSql(row.sql))]));
  for (const [name, hash] of current) {
    if (previousHashes.get(name) !== hash) knownSources.set(name, source);
  }
  previousHashes.clear();
  for (const [name, hash] of current) previousHashes.set(name, hash);
}

function applyMigration(database, name, sql, sources, previousHashes) {
  database.exec(sql);
  database.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(name);
  sourceChanges(database, name, sources, previousHashes);
}

function buildLegacy() {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys=ON; PRAGMA legacy_alter_table=OFF");
  createLedger(database);
  const sources = new Map();
  const previousHashes = new Map();
  const prefixSchemaDigests = {};
  const prefixTriggerInventories = {};
  for (const name of readdirSync(legacyDirectory).filter((entry) => /^[0-9]{4}_.+\.sql$/.test(entry)).sort()) {
    applyMigration(database, name, readFileSync(join(legacyDirectory, name), "utf8"), sources, previousHashes);
    const prefix = `through-${name.slice(0, 4)}`;
    prefixSchemaDigests[prefix] = schemaDigest(database);
    const inventory = triggerInventory(database);
    prefixTriggerInventories[prefix] = { sha256: inventory.sha256, count: inventory.count };
  }
  return { database, sources, previousHashes, prefixSchemaDigests, prefixTriggerInventories };
}

function health(database) {
  return {
    foreignKeyViolations: database.prepare("PRAGMA foreign_key_check").all().length,
    quickCheck: database.prepare("PRAGMA quick_check").get().quick_check,
  };
}

function applicationRows(database) {
  return database.prepare(`
    SELECT type, name, tbl_name AS tblName, sql
    FROM sqlite_schema
    WHERE name NOT LIKE 'sqlite_%' AND name <> 'd1_migrations'
    ORDER BY CASE type WHEN 'table' THEN 1 WHEN 'index' THEN 2 WHEN 'view' THEN 3 WHEN 'trigger' THEN 4 ELSE 9 END,
             name, tbl_name
  `).all().map((row) => ({ ...row }));
}

function baselineSqlFrom(database) {
  const rows = applicationRows(database);
  ensure(rows.every((row) => typeof row.sql === "string"), "baseline source contains implicit or unknown schema SQL");
  const header = [
    "-- Generated by scripts/migration-epoch/generate-epoch-0001.mjs.",
    "-- Empty database only. Ledger and receipt rows are appended by the epoch planner in the same transaction.",
  ].join("\n");
  const statements = rows.map((row) => `${row.sql.trim().replace(/;$/, "")};`);
  statements[0] = `${header}\n\n${statements[0]}`;
  return statements.join("\n\n--> statement-breakpoint\n\n") + "\n";
}

function entryMigrationSql(splitTriggers, semanticSql) {
  const header = [
    "-- Generated by scripts/migration-epoch/generate-epoch-0001.mjs.",
    "-- Exact legacy 0000..0029 only. The planner verifies the sealed schema before this migration.",
  ].join("\n");
  const statements = [
    "DROP TRIGGER `run_intent_compiler_lineage_v31_required_insert`;",
    "DROP TRIGGER `run_intent_compiler_lineage_v31_semantics_insert`;",
    ...splitTriggers.map(({ sql }) => sql),
    semanticSql,
    RECEIPT_SCHEMA_SQL,
  ];
  statements[0] = `${header}\n\n${statements[0]}`;
  return statements.join("\n\n--> statement-breakpoint\n\n") + "\n";
}

function applyEntrySql(database, name, sql, sources, previousHashes) {
  applyMigration(database, name, sql, sources, previousHashes);
  for (const triggerName of [
    "run_intent_compiler_lineage_v31_required_insert_p01",
    "run_intent_compiler_lineage_v31_required_insert_p02",
    "run_intent_compiler_lineage_v31_required_insert_p03",
    "run_intent_compiler_lineage_v31_required_insert_p04",
    "run_intent_compiler_lineage_v31_semantics_insert",
    "schedio_migration_epochs_no_update",
    "schedio_migration_epochs_no_delete",
  ]) sources.set(triggerName, ENTRY_SOURCE);
}

function freshFromBaseline(baselineSql) {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys=ON; PRAGMA legacy_alter_table=OFF");
  createLedger(database);
  const sources = new Map();
  const previousHashes = new Map();
  applyMigration(database, "1000_epoch_0001_baseline.sql", baselineSql, sources, previousHashes);
  for (const row of database.prepare("SELECT name FROM sqlite_schema WHERE type='trigger'").all()) {
    sources.set(row.name, row.name.startsWith("run_intent_compiler_lineage_v31_required_insert_p")
      || row.name.startsWith("schedio_migration_epochs_no_") ? ENTRY_SOURCE : "legacy-effective-through-0029");
  }
  return { database, sources, previousHashes };
}

function branchStates({ database, sources, previousHashes }, branch, sourceSchemaDigest, entryLedger) {
  const receipts = [];
  const states = [];
  let previousContractHash = null;
  const phaseNames = ["epoch_entry", ...forwardPaths.map((path) => path.split(/[\\/]/).at(-1))];
  const ledgers = [entryLedger.slice()];
  for (const path of forwardPaths) ledgers.push([...ledgers.at(-1), path.split(/[\\/]/).at(-1)]);

  for (let phaseIndex = 0; phaseIndex < phaseNames.length; phaseIndex += 1) {
    if (phaseIndex > 0) {
      const path = forwardPaths[phaseIndex - 1];
      applyMigration(database, path.split(/[\\/]/).at(-1), readFileSync(path, "utf8"), sources, previousHashes);
    }
    const schemaSha256 = schemaDigest(database);
    const inventory = triggerInventory(database);
    const stateLedgerDigest = orderedLedgerDigest(ledgers[phaseIndex]);
    const receipt = sealReceipt({
      epochId: "epoch-0001",
      branch,
      phaseIndex,
      phaseName: phaseNames[phaseIndex],
      sourceKind: branch === "fresh" ? "fresh" : "legacy-0000-0029",
      sourceSchemaDigest,
      stateSchemaDigest: schemaSha256,
      stateLedgerDigest,
      previousContractHash,
      toolContractVersion: TOOL_CONTRACT_VERSION,
    });
    receipts.push(receipt);
    previousContractHash = receipt.stateContractHash;
    states.push({
      name: phaseIndex === 0 ? "epoch_entry" : phaseIndex === forwardPaths.length ? "epoch_current" : `forward_prefix_${phaseIndex}`,
      phaseIndex,
      schemaSha256,
      ledgerSha256: stateLedgerDigest,
      receiptProjectionSha256: receiptProjectionDigest(receipts),
      triggerInventorySha256: inventory.sha256,
      triggerCount: inventory.count,
      ledgerNames: ledgers[phaseIndex],
      receiptCount: receipts.length,
    });
  }
  return { states, receipts, finalDatabase: database, sources };
}

function generatedJournal() {
  return {
    version: "7",
    dialect: "sqlite",
    entries: [
      { idx: 0, version: "6", when: 1785351000000, tag: "1000_epoch_0001_baseline", breakpoints: true },
      { idx: 1, version: "6", when: 1785352000000, tag: "1100_prompt_version_governance", breakpoints: true },
      { idx: 2, version: "6", when: 1785353000000, tag: "1101_publication_pipeline_lineage", breakpoints: true },
    ],
  };
}

function main() {
  const mode = process.argv[2] ?? "--check";
  ensure(["--check", "--seal-new-epoch"].includes(mode), "usage: generate-epoch-0001.mjs [--check|--seal-new-epoch]");
  const approved = approvedAuditBaseline();
  const { actualFiles, actualSnapshots } = verifyLegacyFreeze(approved);
  const legacy = buildLegacy();
  const legacySchemaSha256 = schemaDigest(legacy.database);
  const legacyInventory = triggerInventory(legacy.database);
  ensure(legacyInventory.count === 50, `legacy trigger inventory must be 50, received ${legacyInventory.count}`);
  ensure(health(legacy.database).foreignKeyViolations === 0 && health(legacy.database).quickCheck === "ok", "legacy database health failed");

  const originalTriggerSql = legacy.database.prepare(
    "SELECT sql FROM sqlite_schema WHERE type='trigger' AND name='run_intent_compiler_lineage_v31_required_insert'",
  ).get()?.sql;
  ensure(originalTriggerSql, "legacy required trigger missing");
  const predicates = extractRequiredPredicates(originalTriggerSql);
  const splitTriggers = splitRequiredTriggerSql(predicates);
  const originalSemanticTriggerSql = legacy.database.prepare(
    "SELECT sql FROM sqlite_schema WHERE type='trigger' AND name='run_intent_compiler_lineage_v31_semantics_insert'",
  ).get()?.sql;
  ensure(originalSemanticTriggerSql, "legacy semantic trigger missing");
  const semanticSql = rewriteSemanticTriggerSql(originalSemanticTriggerSql);
  const adoptSql = entryMigrationSql(splitTriggers, semanticSql);
  applyEntrySql(
    legacy.database,
    "1001_epoch_0001_legacy_split.sql",
    adoptSql,
    legacy.sources,
    legacy.previousHashes,
  );
  const epochEntrySchemaSha256 = schemaDigest(legacy.database);
  const epochEntryInventory = triggerInventory(legacy.database);
  ensure(epochEntryInventory.count === 55, `epoch entry trigger inventory must be 55, received ${epochEntryInventory.count}`);

  const baselineSql = baselineSqlFrom(legacy.database);
  const fresh = freshFromBaseline(baselineSql);
  ensure(schemaDigest(fresh.database) === epochEntrySchemaSha256, "fresh and adopted epoch-entry schema digest mismatch");
  ensure(triggerInventory(fresh.database).sha256 === epochEntryInventory.sha256, "fresh and adopted trigger inventory mismatch");
  ensure(health(fresh.database).foreignKeyViolations === 0 && health(fresh.database).quickCheck === "ok", "fresh baseline health failed");

  const emptySchemaSha256 = sha256(canonicalJson([]));
  const legacyLedger = actualFiles.map(({ name }) => name);
  const freshBranch = branchStates(
    fresh,
    "fresh",
    emptySchemaSha256,
    ["1000_epoch_0001_baseline.sql"],
  );
  const legacyBranch = branchStates(
    legacy,
    "legacy",
    legacySchemaSha256,
    [...legacyLedger, "1001_epoch_0001_legacy_split.sql"],
  );
  for (let index = 0; index < freshBranch.states.length; index += 1) {
    ensure(freshBranch.states[index].schemaSha256 === legacyBranch.states[index].schemaSha256, `branch schema mismatch at phase ${index}`);
    ensure(freshBranch.states[index].triggerInventorySha256 === legacyBranch.states[index].triggerInventorySha256, `branch trigger mismatch at phase ${index}`);
  }

  const phaseDb = freshFromBaseline(baselineSql);
  const inventories = {
    epochEntry: triggerInventory(phaseDb.database),
  };
  for (let index = 0; index < forwardPaths.length; index += 1) {
    const path = forwardPaths[index];
    applyMigration(phaseDb.database, path.split(/[\\/]/).at(-1), readFileSync(path, "utf8"), phaseDb.sources, phaseDb.previousHashes);
    inventories[index === 0 ? "after1100" : "after1101"] = triggerInventory(phaseDb.database);
  }
  ensure(inventories.epochEntry.count === 55, "epoch entry trigger count drift");
  ensure(inventories.after1100.count === 59, "after1100 trigger count drift");
  ensure(inventories.after1101.count === 66, "after1101 trigger count drift");

  const baselineEntry = { name: "1000_epoch_0001_baseline.sql", bytesSha256: sha256(Buffer.from(baselineSql)) };
  const adoptEntry = { name: "1001_epoch_0001_legacy_split.sql", bytesSha256: sha256(Buffer.from(adoptSql)) };
  const forwardEntries = forwardPaths.map(rawFileEntry);
  const payload = {
    contractVersion: MANIFEST_CONTRACT_VERSION,
    epochId: "epoch-0001",
    projectionContractVersion: RECEIPT_PROJECTION_CONTRACT_VERSION,
    manifestDigestNormalizationToken: MANIFEST_SELF_TOKEN,
    legacy: {
      journalSha256: approved.journalSha256,
      orderedSqlSha256: approved.orderedSqlSha256,
      orderedSnapshotSha256: approved.orderedSnapshotSha256,
      files: actualFiles,
      snapshots: actualSnapshots,
      ledgerNames: legacyLedger,
      prefixSchemaDigests: legacy.prefixSchemaDigests,
      prefixTriggerInventories: legacy.prefixTriggerInventories,
    },
    branches: {
      bootstrap: [baselineEntry],
      adoptLegacy: [adoptEntry],
      forward: forwardEntries,
    },
    sqliteSchemaDigests: {
      empty: emptySchemaSha256,
      legacyComplete: legacySchemaSha256,
      epochEntry: freshBranch.states[0].schemaSha256,
      after1100: freshBranch.states[1].schemaSha256,
      after1101: freshBranch.states[2].schemaSha256,
      afterForward: freshBranch.states[2].schemaSha256,
    },
    manualTriggers: legacyInventory.entries.map((entry) => ({
      ...entry,
      source: legacy.sources.get(entry.name) ?? "unknown",
    })),
    triggerInventories: {
      legacyComplete: legacyInventory,
      epochEntry: inventories.epochEntry,
      after1100: inventories.after1100,
      after1101: inventories.after1101,
    },
    allowedLedgers: {
      fresh: ["1000_epoch_0001_baseline.sql", ...forwardEntries.map(({ name }) => name)],
      legacy: [...legacyLedger, "1001_epoch_0001_legacy_split.sql", ...forwardEntries.map(({ name }) => name)],
    },
    states: {
      fresh: freshBranch.states,
      legacy: legacyBranch.states,
    },
    receiptProjections: {
      fresh: freshBranch.receipts,
      legacy: legacyBranch.receipts,
    },
    generatedFrom: {
      design: relative(root, designPath).replaceAll("\\", "/"),
      legacyDirectory: "drizzle",
      generator: "scripts/migration-epoch/generate-epoch-0001.mjs",
    },
  };
  const digest = manifestDigest(payload);
  const manifest = { ...payload, manifestDigest: digest };
  const outputs = new Map([
    [baselinePath, baselineSql],
    [adoptPath, adoptSql],
    [journalPath, `${JSON.stringify(generatedJournal(), null, 2)}\n`],
    [manifestPath, `${canonicalJson(manifest)}\n`],
  ]);
  if (mode === "--seal-new-epoch") {
    const existing = [...outputs.keys()].filter(existsSync);
    ensure(existing.length === 0, `epoch-0001 is already sealed; create a new epoch instead (${existing.map((path) => relative(root, path)).join(", ")})`);
    for (const [path, bytes] of outputs) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, bytes, { flag: "wx" });
    }
  } else {
    for (const [path, expected] of outputs) {
      ensure(existsSync(path), `sealed epoch artifact is missing: ${relative(root, path)}`);
      const actual = readFileSync(path);
      ensure(Buffer.compare(actual, Buffer.from(expected)) === 0, `sealed epoch artifact drift: ${relative(root, path)}; create a new epoch instead`);
    }
  }

  console.log(JSON.stringify({
    mode,
    manifestDigest: digest,
    legacy: { tablesAndIndexesAndTriggers: schemaRows(buildLegacy().database).length, triggerCount: legacyInventory.count },
    predicates: predicates.length,
    triggerCounts: Object.fromEntries(Object.entries(inventories).map(([key, value]) => [key, value.count])),
    schemaDigests: payload.sqliteSchemaDigests,
  }, null, 2));
}

main();

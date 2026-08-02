import { DatabaseSync } from "node:sqlite";
import {
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";
import {
  canonicalJson,
  manifestDigest,
  orderedLedgerDigest,
  receiptProjectionDigest,
  schemaDigest,
  sealReceipt,
  sha256,
  triggerInventory,
} from "./epoch-lib.mjs";

const root = resolve(import.meta.dirname, "../..");
const previousManifestPath = join(root, "migrations/manifests/epoch-0001.json");
const manifestPath = join(root, "migrations/manifests/epoch-0002.json");
const migrationPath = join(
  root,
  "migrations/epoch-0002/forward/1200_domain_publication_evaluator_authority.sql",
);
const previousMigrationPaths = {
  "1000_epoch_0001_baseline.sql": "migrations/epoch-0001/bootstrap",
  "1001_epoch_0001_legacy_split.sql": "migrations/epoch-0001/adopt-legacy",
  "1100_prompt_version_governance.sql": "migrations/epoch-0001/forward",
  "1101_publication_pipeline_lineage.sql": "migrations/epoch-0001/forward",
};

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

function createDatabase() {
  const database = new DatabaseSync(":memory:");
  database.exec(`PRAGMA foreign_keys=ON; PRAGMA legacy_alter_table=OFF;
    CREATE TABLE d1_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
  return database;
}

function apply(database, name, filePath) {
  database.exec(readFileSync(filePath, "utf8"));
  database.prepare("INSERT INTO d1_migrations(name) VALUES(?)").run(name);
}

function migrationFile(name) {
  const directory = previousMigrationPaths[name];
  ensure(directory, `Unknown sealed predecessor migration: ${name}`);
  return join(root, directory, name);
}

function freshDatabase(previousManifest) {
  const database = createDatabase();
  for (const name of previousManifest.allowedLedgers.fresh) {
    apply(database, name, migrationFile(name));
  }
  return database;
}

function legacyDatabase(previousManifest) {
  const database = createDatabase();
  for (const name of previousManifest.legacy.ledgerNames) {
    apply(database, name, join(root, "drizzle", name));
  }
  for (const name of previousManifest.allowedLedgers.legacy.slice(previousManifest.legacy.ledgerNames.length)) {
    apply(database, name, migrationFile(name));
  }
  return database;
}

function extendBranch(previousManifest, database, branch, migrationEntry) {
  apply(database, migrationEntry.name, migrationPath);
  const priorStates = previousManifest.states[branch].map((state, index, states) => ({
    ...state,
    name: index === states.length - 1 ? `forward_prefix_${index}` : state.name,
  }));
  const receipts = previousManifest.receiptProjections[branch].map((receipt) => ({ ...receipt }));
  const ledgerNames = [...previousManifest.allowedLedgers[branch], migrationEntry.name];
  const schemaSha256 = schemaDigest(database);
  const inventory = triggerInventory(database);
  const receipt = sealReceipt({
    epochId: "epoch-0002",
    branch,
    phaseIndex: receipts.length,
    phaseName: migrationEntry.name,
    sourceKind: branch === "fresh" ? "fresh" : "legacy-0000-0029",
    sourceSchemaDigest: priorStates.at(-1).schemaSha256,
    stateSchemaDigest: schemaSha256,
    stateLedgerDigest: orderedLedgerDigest(ledgerNames),
    previousContractHash: receipts.at(-1).stateContractHash,
    toolContractVersion: previousManifest.receiptProjections[branch][0].toolContractVersion,
  });
  receipts.push(receipt);
  return {
    states: [...priorStates, {
      name: "epoch_current",
      phaseIndex: receipt.phaseIndex,
      schemaSha256,
      ledgerSha256: receipt.stateLedgerDigest,
      receiptProjectionSha256: receiptProjectionDigest(receipts),
      triggerInventorySha256: inventory.sha256,
      triggerCount: inventory.count,
      ledgerNames,
      receiptCount: receipts.length,
    }],
    receipts,
    inventory,
  };
}

function main() {
  const mode = process.argv[2] ?? "--check";
  ensure(["--check", "--seal-new-epoch"].includes(mode),
    "usage: generate-epoch-0002.mjs [--check|--seal-new-epoch]");
  const previousBytes = readFileSync(previousManifestPath);
  const previousManifest = JSON.parse(previousBytes.toString("utf8"));
  ensure(previousManifest.epochId === "epoch-0001", "epoch-0001 predecessor is required");
  ensure(manifestDigest(previousManifest) === previousManifest.manifestDigest,
    "epoch-0001 predecessor self-digest mismatch");
  for (const [name, directory] of Object.entries(previousMigrationPaths)) {
    const entry = [
      ...previousManifest.branches.bootstrap,
      ...previousManifest.branches.adoptLegacy,
      ...previousManifest.branches.forward,
    ].find((candidate) => candidate.name === name);
    ensure(entry && sha256(readFileSync(join(root, directory, name))) === entry.bytesSha256,
      `sealed predecessor bytes changed: ${name}`);
  }

  const migrationEntry = {
    name: migrationPath.split(/[\\/]/).at(-1),
    bytesSha256: sha256(readFileSync(migrationPath)),
  };
  const fresh = extendBranch(previousManifest, freshDatabase(previousManifest), "fresh", migrationEntry);
  const legacy = extendBranch(previousManifest, legacyDatabase(previousManifest), "legacy", migrationEntry);
  ensure(fresh.states.at(-1).schemaSha256 === legacy.states.at(-1).schemaSha256,
    "fresh and epoch-0001-current upgrade paths do not converge");
  ensure(fresh.inventory.sha256 === legacy.inventory.sha256,
    "fresh and epoch-0001-current trigger inventories do not converge");

  const payload = {
    ...previousManifest,
    epochId: "epoch-0002",
    previousEpoch: {
      epochId: previousManifest.epochId,
      manifestDigest: previousManifest.manifestDigest,
      manifestBytesSha256: sha256(previousBytes),
    },
    migrationRoots: {
      ...Object.fromEntries(Object.entries(previousMigrationPaths).map(([name, directory]) => [name, directory])),
      [migrationEntry.name]: "migrations/epoch-0002/forward",
    },
    branches: {
      ...previousManifest.branches,
      forward: [...previousManifest.branches.forward, migrationEntry],
    },
    sqliteSchemaDigests: {
      ...previousManifest.sqliteSchemaDigests,
      after1200: fresh.states.at(-1).schemaSha256,
      afterForward: fresh.states.at(-1).schemaSha256,
    },
    triggerInventories: {
      ...previousManifest.triggerInventories,
      after1200: fresh.inventory,
    },
    allowedLedgers: {
      fresh: [...previousManifest.allowedLedgers.fresh, migrationEntry.name],
      legacy: [...previousManifest.allowedLedgers.legacy, migrationEntry.name],
    },
    states: { fresh: fresh.states, legacy: legacy.states },
    receiptProjections: { fresh: fresh.receipts, legacy: legacy.receipts },
    generatedFrom: {
      design: "docs/ai/MIGRATION_EPOCH_CUTOVER_DESIGN.md",
      generator: "scripts/migration-epoch/generate-epoch-0002.mjs",
      predecessorManifest: relative(root, previousManifestPath).replaceAll("\\", "/"),
    },
  };
  delete payload.manifestDigest;
  const manifest = { ...payload, manifestDigest: manifestDigest(payload) };
  const expected = `${canonicalJson(manifest)}\n`;
  if (mode === "--seal-new-epoch") {
    ensure(!existsSync(manifestPath), "epoch-0002 is already sealed; create a new epoch instead");
    writeFileSync(manifestPath, expected, { flag: "wx" });
  } else {
    ensure(existsSync(manifestPath), "sealed epoch-0002 manifest is missing");
    ensure(Buffer.compare(readFileSync(manifestPath), Buffer.from(expected)) === 0,
      "sealed epoch-0002 manifest drift; create a new epoch instead");
  }
  console.log(JSON.stringify({
    mode,
    manifestDigest: manifest.manifestDigest,
    previousManifestBytesSha256: manifest.previousEpoch.manifestBytesSha256,
    finalSchemaSha256: fresh.states.at(-1).schemaSha256,
    finalTriggerCount: fresh.inventory.count,
  }, null, 2));
}

main();

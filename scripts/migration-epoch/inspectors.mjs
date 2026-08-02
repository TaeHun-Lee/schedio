import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { splitSqlStatements } from "./sqlite-schema.mjs";

const schemaQuery = `SELECT type, name, tbl_name, sql
  FROM sqlite_schema
  WHERE name NOT LIKE 'sqlite_%'
    AND name NOT LIKE '_cf_%'
    AND name NOT IN ('d1_migrations', 'schedio_migration_epochs')
  ORDER BY type, name, tbl_name`;

const receiptQuery = `SELECT epoch_id, branch, phase_index, phase_name, manifest_digest,
  source_kind, source_schema_digest, state_schema_digest, state_ledger_digest,
  state_contract_hash, previous_contract_hash, tool_contract_version, applied_at
  FROM schedio_migration_epochs ORDER BY phase_index`;

function hasTable(rows, name) {
  return rows.some((row) => row.type === "table" && row.name === name);
}

function quoteIdentifier(identifier) {
  return `"${String(identifier).replaceAll('"', '""')}"`;
}

function readSnapshot(database, dbIdentifier) {
  const allSchemaRows = database.prepare(`SELECT type, name, tbl_name, sql
    FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'
    ORDER BY type, name, tbl_name`).all();
  const schemaRows = database.prepare(schemaQuery).all();
  const ledger = hasTable(allSchemaRows, "d1_migrations")
    ? database.prepare("SELECT name FROM d1_migrations ORDER BY id").all().map((row) => String(row.name))
    : [];
  const receipts = hasTable(allSchemaRows, "schedio_migration_epochs")
    ? database.prepare(receiptQuery).all()
    : [];
  const foreignKeyViolations = database.prepare("PRAGMA foreign_key_check").all().length;
  const rowCounts = {};
  for (const row of schemaRows) {
    if (row.type === "table") {
      rowCounts[row.name] = Number(database.prepare(`SELECT count(*) AS count FROM ${quoteIdentifier(row.name)}`).get().count);
    }
  }
  return { dbIdentifier, schemaRows, ledger, receipts, foreignKeyViolations, rowCounts };
}

export function inspectSqliteFile(databasePath, dbIdentifier = `sqlite:${databasePath}`) {
  if (!fs.existsSync(databasePath)) {
    return {
      dbIdentifier,
      schemaRows: [],
      ledger: [],
      receipts: [],
      foreignKeyViolations: 0,
      rowCounts: {},
    };
  }
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    database.exec("PRAGMA query_only=ON; PRAGMA foreign_keys=ON");
    return readSnapshot(database, dbIdentifier);
  } catch (error) {
    return {
      dbIdentifier,
      schemaRows: [],
      ledger: [],
      receipts: [],
      foreignKeyViolations: null,
      rowCounts: {},
      inspectionError: error instanceof Error ? error.message : String(error),
    };
  } finally {
    database.close();
  }
}

async function d1Rows(database, sql) {
  const result = await database.prepare(sql).all();
  if (!result?.success || !Array.isArray(result.results)) throw new Error("D1 inspection query failed.");
  return result.results;
}

export async function inspectD1Binding(database, dbIdentifier) {
  let stage = "sqlite_schema";
  try {
    const allSchemaRows = await d1Rows(database, `SELECT type, name, tbl_name, sql
      FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'
      ORDER BY type, name, tbl_name`);
    stage = "application_schema";
    const schemaRows = await d1Rows(database, schemaQuery);
    stage = "ledger";
    const ledger = hasTable(allSchemaRows, "d1_migrations")
      ? (await d1Rows(database, "SELECT name FROM d1_migrations ORDER BY id")).map((row) => String(row.name))
      : [];
    stage = "receipts";
    const receipts = hasTable(allSchemaRows, "schedio_migration_epochs")
      ? await d1Rows(database, receiptQuery)
      : [];
    stage = "foreign_key_check";
    const foreignKeyViolations = (await d1Rows(database, "PRAGMA foreign_key_check")).length;
    const rowCounts = {};
    stage = "row_counts";
    for (const row of schemaRows) {
      if (row.type === "table") {
        const countRows = await d1Rows(database, `SELECT count(*) AS count FROM ${quoteIdentifier(row.name)}`);
        rowCounts[row.name] = Number(countRows[0]?.count ?? 0);
      }
    }
    return { dbIdentifier, schemaRows, ledger, receipts, foreignKeyViolations, rowCounts };
  } catch (error) {
    return {
      dbIdentifier,
      schemaRows: [],
      ledger: [],
      receipts: [],
      foreignKeyViolations: null,
      rowCounts: {},
      inspectionError: `${stage}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export class SqliteEpochAdapter {
  constructor(databasePath, dbIdentifier = `sqlite:${databasePath}`, faultInjector = undefined) {
    this.databasePath = databasePath;
    this.dbIdentifier = dbIdentifier;
    this.faultInjector = faultInjector;
  }

  async inspect() {
    return inspectSqliteFile(this.databasePath, this.dbIdentifier);
  }

  async executeAtomicUnit(unit) {
    const database = new DatabaseSync(this.databasePath);
    try {
      database.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      database.exec(`CREATE TABLE IF NOT EXISTS d1_migrations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`);
      this.faultInjector?.("before_schema");
      const schemaStatements = splitSqlStatements(unit.migrationSql.replaceAll("--> statement-breakpoint", ""));
      for (let index = 0; index < schemaStatements.length; index += 1) {
        database.exec(schemaStatements[index]);
        if (index === Math.floor(schemaStatements.length / 2)) this.faultInjector?.("mid_schema");
      }
      this.faultInjector?.("after_schema");
      this.faultInjector?.("before_ledger");
      database.prepare(`INSERT INTO d1_migrations (name) VALUES (?)`).run(unit.ledgerName);
      this.faultInjector?.("after_ledger");
      this.faultInjector?.("before_receipt");
      database.prepare(`INSERT INTO schedio_migration_epochs (
        epoch_id, branch, phase_index, phase_name, manifest_digest, source_kind,
        source_schema_digest, state_schema_digest, state_ledger_digest,
        state_contract_hash, previous_contract_hash, tool_contract_version, applied_at
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        unit.receipt.epochId,
        unit.receipt.branch,
        unit.receipt.phaseIndex,
        unit.receipt.phaseName,
        unit.receipt.manifestDigest,
        unit.receipt.sourceKind,
        unit.receipt.sourceSchemaDigest,
        unit.receipt.stateSchemaDigest,
        unit.receipt.stateLedgerDigest,
        unit.receipt.stateContractHash,
        unit.receipt.previousContractHash,
        unit.receipt.toolContractVersion,
        unit.appliedAt,
      );
      this.faultInjector?.("after_receipt");
      this.faultInjector?.("before_commit");
      database.exec("COMMIT");
      this.faultInjector?.("after_commit");
      this.faultInjector?.("before_response");
    } catch (error) {
      try { database.exec("ROLLBACK"); } catch { /* transaction may already be committed */ }
      throw error;
    } finally {
      database.close();
    }
  }
}

export class D1BindingEpochAdapter {
  constructor(database, dbIdentifier, faultInjector = undefined) {
    this.database = database;
    this.dbIdentifier = dbIdentifier;
    this.faultInjector = faultInjector;
  }

  async inspect() {
    return inspectD1Binding(this.database, this.dbIdentifier);
  }

  async executeAtomicUnit(unit) {
    const migrationStatements = splitSqlStatements(unit.migrationSql.replaceAll("--> statement-breakpoint", ""));
    const ledgerTable = this.database.prepare(`CREATE TABLE IF NOT EXISTS d1_migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
    const ledger = this.database.prepare("INSERT INTO d1_migrations (name) VALUES (?)").bind(unit.ledgerName);
    const receipt = this.database.prepare(`INSERT INTO schedio_migration_epochs (
      epoch_id, branch, phase_index, phase_name, manifest_digest, source_kind,
      source_schema_digest, state_schema_digest, state_ledger_digest,
      state_contract_hash, previous_contract_hash, tool_contract_version, applied_at
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(
      unit.receipt.epochId,
      unit.receipt.branch,
      unit.receipt.phaseIndex,
      unit.receipt.phaseName,
      unit.receipt.manifestDigest,
      unit.receipt.sourceKind,
      unit.receipt.sourceSchemaDigest,
      unit.receipt.stateSchemaDigest,
      unit.receipt.stateLedgerDigest,
      unit.receipt.stateContractHash,
      unit.receipt.previousContractHash,
      unit.receipt.toolContractVersion,
      unit.appliedAt,
    );
    this.faultInjector?.("before_batch");
    // Cloudflare D1Database.batch is the authoritative transaction boundary:
    // every prepared statement is committed together or the sequence rolls back.
    await this.database.batch([
      ledgerTable,
      ...migrationStatements.map((statement) => this.database.prepare(statement)),
      ledger,
      receipt,
    ]);
    this.faultInjector?.("after_batch");
  }
}

import {
  MANIFEST_CONTRACT_VERSION,
  MANIFEST_SELF_TOKEN,
  RECEIPT_PROJECTION_CONTRACT_VERSION,
  TOOL_CONTRACT_VERSION,
  canonicalJson,
  manifestDigest,
  orderedFileDigest,
  orderedLedgerDigest,
  receiptProjectionDigest,
  sealReceipt,
  sha256,
} from "./canonical.mjs";
import {
  normalizeSql,
  projectSchemaRows,
  schemaDigest,
  tokenizeSql,
  triggerEntries,
  triggerInventory,
} from "./sqlite-schema.mjs";

export {
  MANIFEST_CONTRACT_VERSION,
  MANIFEST_SELF_TOKEN,
  RECEIPT_PROJECTION_CONTRACT_VERSION,
  TOOL_CONTRACT_VERSION,
  canonicalJson,
  manifestDigest,
  normalizeSql,
  orderedFileDigest,
  orderedLedgerDigest,
  receiptProjectionDigest,
  schemaDigest,
  sealReceipt,
  sha256,
  tokenizeSql,
  triggerEntries,
  triggerInventory,
};

export function schemaRows(database) {
  return projectSchemaRows(database);
}

export function extractRequiredPredicates(source) {
  const tokens = tokenizeSql(source);
  const whenIndex = tokens.findIndex(({ value }) => value.toUpperCase() === "WHEN");
  if (whenIndex < 0) throw new Error("required trigger WHEN clause not found");
  let openIndex = -1;
  for (let index = whenIndex + 1; index < tokens.length - 1; index += 1) {
    if (tokens[index].value.toUpperCase() === "AND" && tokens[index + 1].value === "(") {
      openIndex = index + 1;
      break;
    }
  }
  if (openIndex < 0) throw new Error("required trigger predicate group not found");
  const predicates = [];
  let depth = 1;
  let predicateStart = tokens[openIndex].end;
  let closeIndex = -1;
  for (let index = openIndex + 1; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token.value === "(") depth += 1;
    else if (token.value === ")") {
      depth -= 1;
      if (depth === 0) {
        predicates.push(source.slice(predicateStart, token.start).trim());
        closeIndex = index;
        break;
      }
    } else if (depth === 1 && token.value.toUpperCase() === "OR") {
      predicates.push(source.slice(predicateStart, token.start).trim());
      predicateStart = token.end;
    }
  }
  if (closeIndex < 0 || predicates.some((predicate) => !predicate)) {
    throw new Error("required trigger predicate group is malformed");
  }
  return predicates;
}

export function splitRequiredTriggerSql(predicates) {
  if (predicates.length !== 100) throw new Error(`expected 100 predicates, received ${predicates.length}`);
  const abortMessage = "run intent compiler v3.1 required lineage is invalid";
  return Array.from({ length: 4 }, (_, partIndex) => {
    const name = `run_intent_compiler_lineage_v31_required_insert_p0${partIndex + 1}`;
    const part = predicates.slice(partIndex * 25, partIndex * 25 + 25);
    return {
      name,
      sql: `CREATE TRIGGER \`${name}\`\n`
        + "BEFORE INSERT ON `run_intents`\n"
        + "WHEN NEW.`prompt_compiler_version` = 'schedio-prompt-compiler-v3.1'\n"
        + "BEGIN\n"
        + "  SELECT CASE\n"
        + "    WHEN json_valid(NEW.`execution_input_json`) <> 1\n"
        + `      THEN RAISE(ABORT, '${abortMessage}')\n`
        + "    WHEN json_type(NEW.`execution_input_json`, '$') IS NOT 'object'\n"
        + `      THEN RAISE(ABORT, '${abortMessage}')\n`
        + "  END;\n"
        + `  SELECT CASE WHEN (\n${part.map((predicate) => `    ${predicate}`).join("\n    OR ")}\n`
        + `  ) THEN RAISE(ABORT, '${abortMessage}') END;\n`
        + "END;",
    };
  });
}

export function extractSemanticNullablePaths(predicate) {
  const tokens = tokenizeSql(predicate);
  const paths = [];
  for (let index = 0; index < tokens.length; index += 1) {
    if (tokens[index].value.toLowerCase() !== "json_type") continue;
    const call = tokens.slice(index, index + 8).map(({ value }) => value);
    if (call.length < 8 || call[1] !== "(" || call[2].toUpperCase() !== "NEW"
      || call[3] !== "." || call[5] !== "," || call[7] !== ")") {
      throw new Error("semantic nullable json_type call is malformed");
    }
    const extractIndex = tokens.findIndex(({ value }, candidate) => candidate > index
      && value.toLowerCase() === "json_extract");
    if (extractIndex < 0) throw new Error("semantic nullable json_extract pair is missing");
    const extract = tokens.slice(extractIndex, extractIndex + 8).map(({ value }) => value);
    if (extract[1] !== "(" || extract[2].toUpperCase() !== "NEW" || extract[3] !== "."
      || extract[4] !== call[4] || extract[5] !== "," || extract[6] !== call[6] || extract[7] !== ")") {
      throw new Error("semantic nullable json_type/json_extract pair drifted");
    }
    paths.push({ column: call[4], path: call[6] });
  }
  if (paths.length !== 16) throw new Error(`expected 16 semantic nullable paths, received ${paths.length}`);
  return paths;
}

export function rewriteSemanticTriggerSql(source) {
  const predicates = extractRequiredPredicates(source);
  if (predicates.length !== 17) throw new Error(`expected 17 semantic predicates, received ${predicates.length}`);
  const nullablePaths = extractSemanticNullablePaths(predicates.at(-1));
  const abortMessage = "run intent compiler v3.1 semantic lineage is invalid";
  const checks = [predicates.slice(0, -1), ...Array.from({ length: 4 }, (_, index) => (
    nullablePaths.slice(index * 4, index * 4 + 4).map(({ column, path }) => (
      `(json_type(NEW.${column}, ${path}) IS NULL
      OR json_type(NEW.${column}, ${path}) NOT IN ('null', 'text')
      OR (json_type(NEW.${column}, ${path}) = 'text'
        AND length(json_extract(NEW.${column}, ${path})) < 1))`
    ))
  ))];
  return `CREATE TRIGGER \`run_intent_compiler_lineage_v31_semantics_insert\`
BEFORE INSERT ON \`run_intents\`
WHEN NEW.\`prompt_compiler_version\` = 'schedio-prompt-compiler-v3.1'
BEGIN
${checks.map((group) => `  SELECT CASE WHEN (
    ${group.join("\n    OR ")}
  ) THEN RAISE(ABORT, '${abortMessage}') END;`).join("\n")}
END;`;
}

export const RECEIPT_SCHEMA_SQL = `CREATE TABLE schedio_migration_epochs (
  epoch_id TEXT NOT NULL,
  branch TEXT NOT NULL CHECK (branch IN ('fresh', 'legacy')),
  phase_index INTEGER NOT NULL CHECK (phase_index >= 0),
  phase_name TEXT NOT NULL,
  manifest_digest TEXT NOT NULL CHECK (
    length(manifest_digest) = 71
    AND substr(manifest_digest, 1, 7) = 'sha256:'
    AND substr(manifest_digest, 8) NOT GLOB '*[^0-9a-f]*'
  ),
  source_kind TEXT NOT NULL CHECK (source_kind IN ('fresh', 'legacy-0000-0029')),
  source_schema_digest TEXT NOT NULL,
  state_schema_digest TEXT NOT NULL,
  state_ledger_digest TEXT NOT NULL,
  state_contract_hash TEXT NOT NULL,
  previous_contract_hash TEXT,
  tool_contract_version TEXT NOT NULL,
  applied_at TEXT NOT NULL,
  PRIMARY KEY (epoch_id, branch, phase_index),
  CHECK (
    (phase_index = 0 AND previous_contract_hash IS NULL)
    OR (phase_index > 0 AND previous_contract_hash IS NOT NULL)
  )
);

--> statement-breakpoint

CREATE TRIGGER schedio_migration_epochs_no_update
BEFORE UPDATE ON schedio_migration_epochs
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'migration epoch receipts are append-only');
END;

--> statement-breakpoint

CREATE TRIGGER schedio_migration_epochs_no_delete
BEFORE DELETE ON schedio_migration_epochs
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'migration epoch receipts are append-only');
END;`;

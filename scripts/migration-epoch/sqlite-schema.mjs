import { canonicalJson, sha256Bytes } from "./canonical.mjs";

function isSpace(char) {
  return char === " " || char === "\t" || char === "\n" || char === "\r" || char === "\f";
}

function isWordStart(char) {
  return /[A-Za-z_\u0080-\u{10ffff}]/u.test(char ?? "");
}

function isWordContinue(char) {
  return /[A-Za-z0-9_$\u0080-\u{10ffff}]/u.test(char ?? "");
}

function quotedEnd(sql, start, quote) {
  if (quote === "[") {
    for (let cursor = start + 1; cursor < sql.length; cursor += 1) {
      if (sql[cursor] !== "]") continue;
      if (sql[cursor + 1] === "]") cursor += 1;
      else return cursor + 1;
    }
    throw new SyntaxError("Unterminated SQLite bracket identifier.");
  }
  for (let cursor = start + 1; cursor < sql.length; cursor += 1) {
    if (sql[cursor] !== quote) continue;
    if (sql[cursor + 1] === quote) cursor += 1;
    else return cursor + 1;
  }
  throw new SyntaxError("Unterminated SQLite quoted token.");
}

/** Bounded vendored SQLite lexical tokenizer used only for migration identity. */
export function tokenizeSql(sql) {
  if (typeof sql !== "string") throw new TypeError("SQLite schema SQL must be text.");
  const tokens = [];
  for (let cursor = 0; cursor < sql.length;) {
    const start = cursor;
    const char = sql[cursor];
    if (isSpace(char)) {
      cursor += 1;
      while (cursor < sql.length && isSpace(sql[cursor])) cursor += 1;
      continue;
    }
    if (char === "-" && sql[cursor + 1] === "-") {
      cursor += 2;
      while (cursor < sql.length && sql[cursor] !== "\n") cursor += 1;
      continue;
    }
    if (char === "/" && sql[cursor + 1] === "*") {
      const end = sql.indexOf("*/", cursor + 2);
      if (end < 0) throw new SyntaxError("Unterminated SQLite block comment.");
      cursor = end + 2;
      continue;
    }
    if ((char === "x" || char === "X") && sql[cursor + 1] === "'") {
      cursor = quotedEnd(sql, cursor + 1, "'");
      tokens.push({ value: sql.slice(start, cursor), start, end: cursor });
      continue;
    }
    if (char === "'" || char === '"' || char === "`" || char === "[") {
      cursor = quotedEnd(sql, cursor, char);
      tokens.push({ value: sql.slice(start, cursor), start, end: cursor });
      continue;
    }
    if (isWordStart(char)) {
      cursor += char.length;
      while (cursor < sql.length && isWordContinue(sql[cursor])) cursor += sql[cursor].length;
      tokens.push({ value: sql.slice(start, cursor), start, end: cursor });
      continue;
    }
    if (/[0-9]/.test(char)) {
      cursor += 1;
      while (cursor < sql.length && /[0-9A-Fa-f_xX.eE+-]/.test(sql[cursor])) cursor += 1;
      tokens.push({ value: sql.slice(start, cursor), start, end: cursor });
      continue;
    }
    if (char === "?" || char === ":" || char === "@" || char === "$") {
      cursor += 1;
      while (cursor < sql.length && isWordContinue(sql[cursor])) cursor += sql[cursor].length;
      tokens.push({ value: sql.slice(start, cursor), start, end: cursor });
      continue;
    }
    const three = sql.slice(cursor, cursor + 3);
    const two = sql.slice(cursor, cursor + 2);
    if (three === "->>") cursor += 3;
    else if (["||", "<<", ">>", "<=", ">=", "==", "!=", "<>", "->"].includes(two)) cursor += 2;
    else cursor += 1;
    tokens.push({ value: sql.slice(start, cursor), start, end: cursor });
  }
  return tokens;
}

export function normalizeSql(sql) {
  return tokenizeSql(sql).map(({ value }) => value).join(" ");
}

export function splitSqlStatements(sql) {
  const tokens = tokenizeSql(sql);
  const statements = [];
  let sourceStart = 0;
  let statementTokens = [];
  let triggerBlockDepth = 0;
  let trigger = false;
  for (const token of tokens) {
    const upper = token.value.toUpperCase();
    statementTokens.push(upper);
    if (statementTokens.length <= 3) {
      const header = statementTokens.filter((value) => value !== "TEMP" && value !== "TEMPORARY");
      trigger = header[0] === "CREATE" && header[1] === "TRIGGER";
    }
    if (trigger && (upper === "BEGIN" || upper === "CASE")) triggerBlockDepth += 1;
    else if (trigger && upper === "END") triggerBlockDepth -= 1;
    if (token.value === ";" && (!trigger || triggerBlockDepth === 0)) {
      const statement = sql.slice(sourceStart, token.end).trim();
      if (statement) statements.push(statement);
      sourceStart = token.end;
      statementTokens = [];
      triggerBlockDepth = 0;
      trigger = false;
    }
  }
  const tail = sql.slice(sourceStart).trim();
  if (tail) statements.push(tail);
  if (triggerBlockDepth !== 0) throw new SyntaxError("Unbalanced CREATE TRIGGER body.");
  return statements;
}

function rowsFrom(input) {
  if (Array.isArray(input)) return input;
  return input.prepare(`SELECT type, name, tbl_name AS tblName, sql
    FROM sqlite_schema
    WHERE name NOT LIKE 'sqlite_%'
      AND name NOT IN ('d1_migrations', 'schedio_migration_epochs')
    ORDER BY type, name, tbl_name`).all();
}

export function projectSchemaRows(input) {
  const rows = rowsFrom(input);
  const identities = new Set();
  const projected = rows.map((row) => {
    const type = String(row.type ?? "");
    const name = String(row.name ?? "");
    const tblName = String(row.tblName ?? row.tbl_name ?? "");
    if (!["table", "index", "trigger", "view"].includes(type)
      || !name || !tblName || typeof row.sql !== "string") {
      throw new Error(`Unknown or non-SQL sqlite_schema object: ${type}:${name}`);
    }
    const identity = `${type}\0${name}\0${tblName}`;
    if (identities.has(identity)) throw new Error(`Duplicate sqlite_schema object: ${identity}`);
    identities.add(identity);
    return { type, name, tblName, normalizedSql: normalizeSql(row.sql) };
  });
  return projected.sort((left, right) => {
    for (const key of ["type", "name", "tblName"]) {
      const order = left[key] < right[key] ? -1 : left[key] > right[key] ? 1 : 0;
      if (order) return order;
    }
    return 0;
  });
}

export function schemaDigest(input) {
  return sha256Bytes(canonicalJson(projectSchemaRows(input)));
}

function triggerTimingEvent(normalizedSql) {
  const tokens = tokenizeSql(normalizedSql).map(({ value }) => value.toUpperCase());
  const onIndex = tokens.indexOf("ON");
  if (onIndex < 0) throw new Error("Trigger ON token not found.");
  const header = tokens.slice(0, onIndex);
  const timing = header.includes("BEFORE") ? "BEFORE" : header.includes("AFTER") ? "AFTER" : "INSTEAD OF";
  const event = header.find((token) => ["INSERT", "DELETE", "UPDATE"].includes(token));
  if (!event) throw new Error("Trigger event token not found.");
  return { timing, event };
}

export function triggerEntries(input) {
  return projectSchemaRows(input)
    .filter(({ type }) => type === "trigger")
    .map(({ name, tblName, normalizedSql }) => ({
      name,
      table: tblName,
      ...triggerTimingEvent(normalizedSql),
      normalizedSqlSha256: sha256Bytes(normalizedSql),
    }));
}

export function triggerInventory(input) {
  const entries = triggerEntries(input);
  return {
    count: entries.length,
    sha256: sha256Bytes(canonicalJson(entries)),
    names: entries.map(({ name }) => name),
    entries,
  };
}

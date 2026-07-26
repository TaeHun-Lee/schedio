import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

function configuredPath(variable, fallback) {
  return path.resolve(process.env[variable] || fallback);
}

function ensureParent(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function normalizeBinding(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  return value;
}

function normalizeRow(row) {
  return Object.fromEntries(Object.entries(row));
}

function numeric(value) {
  return typeof value === "bigint" ? Number(value) : Number(value || 0);
}

function resultMeta(result = {}) {
  return {
    changed_db: numeric(result.changes) > 0,
    changes: numeric(result.changes),
    duration: 0,
    last_row_id: numeric(result.lastInsertRowid),
    rows_read: 0,
    rows_written: numeric(result.changes),
    size_after: 0,
  };
}

class NodeD1PreparedStatement {
  constructor(database, query, bindings = []) {
    this.database = database;
    this.query = query;
    this.bindings = bindings;
  }

  bind(...values) {
    return new NodeD1PreparedStatement(
      this.database,
      this.query,
      values.map(normalizeBinding),
    );
  }

  native(returnArrays = false) {
    const statement = this.database.prepare(this.query);
    statement.setReturnArrays(returnArrays);
    return statement;
  }

  async first(column) {
    const row = this.native().get(...this.bindings);
    if (!row) return null;
    const normalized = normalizeRow(row);
    return column === undefined ? normalized : normalized[column] ?? null;
  }

  async all() {
    const results = this.native().all(...this.bindings).map(normalizeRow);
    return { success: true, results, meta: resultMeta() };
  }

  async raw(options = {}) {
    const statement = this.native(true);
    const rows = statement.all(...this.bindings);
    if (options.columnNames) {
      return [statement.columns().map((column) => column.name), ...rows];
    }
    return rows;
  }

  async run() {
    const result = this.native().run(...this.bindings);
    return { success: true, results: [], meta: resultMeta(result) };
  }

  executeForBatch() {
    const statement = this.native();
    if (statement.columns().length > 0) {
      const results = statement.all(...this.bindings).map(normalizeRow);
      return { success: true, results, meta: resultMeta() };
    }
    const result = statement.run(...this.bindings);
    return { success: true, results: [], meta: resultMeta(result) };
  }
}

export class NodeD1Database {
  constructor(filePath) {
    ensureParent(filePath);
    this.database = new DatabaseSync(filePath);
    this.database.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
  }

  prepare(query) {
    return new NodeD1PreparedStatement(this.database, query);
  }

  async batch(statements) {
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const results = statements.map((statement) => statement.executeForBatch());
      this.database.exec("COMMIT");
      return results;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }

  async exec(query) {
    this.database.exec(query);
    return { count: 1, duration: 0 };
  }
}

function artifactPaths(root, key) {
  const digest = createHash("sha256").update(key).digest("hex");
  return {
    body: path.join(root, `${digest}.body`),
    metadata: path.join(root, `${digest}.json`),
  };
}

async function bodyBuffer(value) {
  if (typeof value === "string") return Buffer.from(value);
  if (value instanceof ArrayBuffer) return Buffer.from(value);
  if (ArrayBuffer.isView(value)) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  if (value instanceof Blob) return Buffer.from(await value.arrayBuffer());
  if (value && typeof value.getReader === "function") {
    return Buffer.from(await new Response(value).arrayBuffer());
  }
  throw new TypeError("Unsupported R2 value type");
}

class NodeR2ObjectBody {
  constructor(key, buffer, metadata) {
    this.key = key;
    this.buffer = buffer;
    this.size = buffer.byteLength;
    this.etag = metadata.etag;
    this.httpEtag = `\"${metadata.etag}\"`;
    this.uploaded = new Date(metadata.uploaded);
    this.httpMetadata = metadata.httpMetadata || {};
    this.customMetadata = metadata.customMetadata || {};
    this.body = new Blob([buffer]).stream();
  }

  async arrayBuffer() {
    return this.buffer.buffer.slice(
      this.buffer.byteOffset,
      this.buffer.byteOffset + this.buffer.byteLength,
    );
  }

  async text() {
    return this.buffer.toString("utf8");
  }

  async json() {
    return JSON.parse(await this.text());
  }

  writeHttpMetadata(headers) {
    if (this.httpMetadata.contentType) headers.set("content-type", this.httpMetadata.contentType);
  }
}

export class NodeR2Bucket {
  constructor(root) {
    this.root = root;
    fs.mkdirSync(root, { recursive: true });
  }

  async put(key, value, options = {}) {
    const paths = artifactPaths(this.root, key);
    const buffer = await bodyBuffer(value);
    const metadata = {
      key,
      etag: createHash("sha256").update(buffer).digest("hex"),
      uploaded: new Date().toISOString(),
      httpMetadata: options.httpMetadata || {},
      customMetadata: options.customMetadata || {},
    };
    await Promise.all([
      fsp.writeFile(paths.body, buffer),
      fsp.writeFile(paths.metadata, JSON.stringify(metadata), "utf8"),
    ]);
    return new NodeR2ObjectBody(key, buffer, metadata);
  }

  async get(key) {
    const paths = artifactPaths(this.root, key);
    try {
      const [buffer, metadataText] = await Promise.all([
        fsp.readFile(paths.body),
        fsp.readFile(paths.metadata, "utf8"),
      ]);
      return new NodeR2ObjectBody(key, buffer, JSON.parse(metadataText));
    } catch (error) {
      if (error?.code === "ENOENT") return null;
      throw error;
    }
  }

  async head(key) {
    const object = await this.get(key);
    if (!object) return null;
    return {
      key: object.key,
      size: object.size,
      etag: object.etag,
      httpEtag: object.httpEtag,
      uploaded: object.uploaded,
      httpMetadata: object.httpMetadata,
      customMetadata: object.customMetadata,
      writeHttpMetadata: object.writeHttpMetadata.bind(object),
    };
  }

  async delete(keys) {
    const targets = Array.isArray(keys) ? keys : [keys];
    await Promise.all(targets.flatMap((key) => {
      const paths = artifactPaths(this.root, key);
      return [fsp.rm(paths.body, { force: true }), fsp.rm(paths.metadata, { force: true })];
    }));
  }
}

const sqlitePath = configuredPath("SCHEDIO_SQLITE_PATH", ".schedio-selfhost/schedio.sqlite3");
const artifactRoot = configuredPath("SCHEDIO_ARTIFACT_DIR", ".schedio-selfhost/artifacts");

export const env = {
  ...process.env,
  DB: new NodeD1Database(sqlitePath),
  ARTIFACTS: new NodeR2Bucket(artifactRoot),
};

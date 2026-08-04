import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const CODEX_DIAGNOSTIC_LIMIT_BYTES = 64 * 1024;
const CODEX_RESULT_LIMIT_BYTES = 1024 * 1024;
const CODEX_AUTH_LIMIT_BYTES = 1024 * 1024;
const CODEX_AUTH_STATE_FILE = ".schedio-auth.json";
const CODEX_AUTH_LOCK_FILE = ".schedio-auth.lock";
const CODEX_TERMINATE_GRACE_MS = 1_000;
const CODEX_MODEL_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,126}[A-Za-z0-9])?$/;
const CODEX_HARDENING_OVERRIDES = [
  'approval_policy="never"',
  'sandbox_mode="read-only"',
  'web_search="disabled"',
  "features.shell_tool=false",
  "features.multi_agent=false",
  "mcp_servers={}",
  "apps={}",
];
let codexExecutionTail = Promise.resolve();

class CodexCliRuntimeError extends Error {
  constructor(code) {
    super(code);
    this.name = "CodexCliRuntimeError";
    this.code = code;
  }
}

function codexCliArguments({ model, schemaPath, resultPath, workingDirectory }) {
  return [
    "exec",
    "--strict-config",
    ...CODEX_HARDENING_OVERRIDES.flatMap((value) => ["--config", value]),
    "--ephemeral",
    "--sandbox",
    "read-only",
    "--skip-git-repo-check",
    "--model",
    model,
    "--cd",
    workingDirectory,
    "--output-schema",
    schemaPath,
    "--output-last-message",
    resultPath,
    "-",
  ];
}

function codexChildEnvironment({ executable, codexHome }) {
  const inheritedPath = process.env.PATH || "";
  const executableDirectory = path.dirname(path.resolve(executable));
  const safe = {
    PATH: [executableDirectory, inheritedPath]
      .filter(Boolean)
      .join(path.delimiter),
    CODEX_HOME: codexHome,
    HOME: process.env.HOME,
    USER: process.env.USER,
    LOGNAME: process.env.LOGNAME,
    LANG: process.env.LANG,
    LC_ALL: process.env.LC_ALL,
    TZ: process.env.TZ,
    TMPDIR: process.env.TMPDIR,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    TERM: "dumb",
    NO_COLOR: "1",
  };
  return Object.fromEntries(
    Object.entries(safe).filter(([, value]) => typeof value === "string" && value.length > 0),
  );
}

function classifyCodexFailure(diagnostics) {
  if (/refresh token|token_expired|log out and sign in|\b401 unauthorized\b/i.test(diagnostics)) {
    return "CODEX_CLI_AUTH_FAILED";
  }
  if (/rate.?limit|too many requests|\b429\b/i.test(diagnostics)) {
    return "CODEX_CLI_RATE_LIMITED";
  }
  if (/context.?length|maximum context|token limit/i.test(diagnostics)) {
    return "CODEX_CLI_TOKEN_LIMIT";
  }
  if (/model.{0,40}(not supported|not available|unknown|invalid)/i.test(diagnostics)) {
    return "CODEX_CLI_MODEL_UNAVAILABLE";
  }
  return "CODEX_CLI_EXIT_FAILED";
}

function validateCodexCliConfiguration({ executable, codexHome, model }) {
  if (!executable || !codexHome || !model) {
    throw new CodexCliRuntimeError("CODEX_CLI_NOT_CONFIGURED");
  }
  if (!path.isAbsolute(executable) || !path.isAbsolute(codexHome)) {
    throw new CodexCliRuntimeError("CODEX_CLI_PATH_INVALID");
  }
  if (!CODEX_MODEL_PATTERN.test(model)) {
    throw new CodexCliRuntimeError("CODEX_CLI_MODEL_INVALID");
  }
  return {
    executable: path.normalize(executable),
    sourceCodexHome: path.normalize(codexHome),
    model,
  };
}

async function readBoundedRegularFile(filePath, limitBytes, missingCode, invalidCode) {
  let handle;
  try {
    handle = await fsp.open(filePath, "r");
  } catch {
    throw new CodexCliRuntimeError(missingCode);
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size <= 0 || stat.size > limitBytes) {
      throw new CodexCliRuntimeError(invalidCode);
    }
    const value = await handle.readFile();
    if (value.byteLength <= 0 || value.byteLength > limitBytes) {
      throw new CodexCliRuntimeError(invalidCode);
    }
    return value;
  } finally {
    await handle.close().catch(() => undefined);
  }
}

async function assertCodexExecutable(executable) {
  try {
    const stat = await fsp.stat(executable);
    if (!stat.isFile()) throw new Error("not-file");
    await fsp.access(executable, fs.constants.X_OK);
  } catch {
    throw new CodexCliRuntimeError("CODEX_CLI_EXECUTABLE_MISSING");
  }
}

function assertCodexAuthDocument(auth) {
  try {
    const parsed = JSON.parse(auth.toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("invalid-auth-document");
    }
  } catch {
    throw new CodexCliRuntimeError("CODEX_CLI_AUTH_INVALID");
  }
}

async function writeCodexAuthState(stateAuthPath, auth) {
  assertCodexAuthDocument(auth);
  const temporaryPath = path.join(
    path.dirname(stateAuthPath),
    `.schedio-auth-${process.pid}-${randomUUID()}.tmp`,
  );
  let temporaryHandle;
  try {
    temporaryHandle = await fsp.open(temporaryPath, "wx", 0o600);
    await temporaryHandle.writeFile(auth);
    await temporaryHandle.sync();
    await temporaryHandle.close();
    temporaryHandle = undefined;
    await fsp.rename(temporaryPath, stateAuthPath);
    await fsp.chmod(stateAuthPath, 0o600);
  } catch (error) {
    if (error instanceof CodexCliRuntimeError) throw error;
    throw new CodexCliRuntimeError("CODEX_CLI_AUTH_PERSIST_FAILED");
  } finally {
    await temporaryHandle?.close().catch(() => undefined);
    await fsp.rm(temporaryPath, { force: true }).catch(() => undefined);
  }
}

async function acquireCodexAuthLease(sourceCodexHome) {
  const lockPath = path.join(sourceCodexHome, CODEX_AUTH_LOCK_FILE);
  const stateAuthPath = path.join(sourceCodexHome, CODEX_AUTH_STATE_FILE);
  const sourceAuthPath = path.join(sourceCodexHome, "auth.json");
  let lockHandle;
  try {
    lockHandle = await fsp.open(lockPath, "wx", 0o600);
    await lockHandle.writeFile(JSON.stringify({
      pid: process.pid,
      acquiredAt: new Date().toISOString(),
      leaseId: randomUUID(),
    }));
    await lockHandle.sync();
  } catch (error) {
    if (error?.code === "EEXIST") {
      throw new CodexCliRuntimeError("CODEX_CLI_AUTH_LOCKED");
    }
    if (lockHandle) {
      await lockHandle.close().catch(() => undefined);
      await fsp.rm(lockPath, { force: true }).catch(() => undefined);
    }
    throw new CodexCliRuntimeError("CODEX_CLI_AUTH_LOCK_FAILED");
  }

  let released = false;
  return Object.freeze({
    sourceAuthPath,
    stateAuthPath,
    async release() {
      if (released) return;
      released = true;
      try {
        await lockHandle.close();
        await fsp.rm(lockPath);
      } catch {
        throw new CodexCliRuntimeError("CODEX_CLI_AUTH_LOCK_FAILED");
      }
    },
  });
}

async function readOrBootstrapCodexAuth({ sourceAuthPath, stateAuthPath }) {
  try {
    const persistedAuth = await readBoundedRegularFile(
      stateAuthPath,
      CODEX_AUTH_LIMIT_BYTES,
      "CODEX_CLI_AUTH_STATE_MISSING",
      "CODEX_CLI_AUTH_INVALID",
    );
    assertCodexAuthDocument(persistedAuth);
    return persistedAuth;
  } catch (error) {
    if (error?.code !== "CODEX_CLI_AUTH_STATE_MISSING") throw error;
  }

  const sourceAuth = await readBoundedRegularFile(
    sourceAuthPath,
    CODEX_AUTH_LIMIT_BYTES,
    "CODEX_CLI_AUTH_MISSING",
    "CODEX_CLI_AUTH_INVALID",
  );
  assertCodexAuthDocument(sourceAuth);
  await writeCodexAuthState(stateAuthPath, sourceAuth);
  return sourceAuth;
}

async function persistRefreshedCodexAuth({ stateAuthPath, isolatedAuthPath, initialAuth }) {
  const refreshedAuth = await readBoundedRegularFile(
    isolatedAuthPath,
    CODEX_AUTH_LIMIT_BYTES,
    "CODEX_CLI_AUTH_MISSING",
    "CODEX_CLI_AUTH_INVALID",
  );
  if (refreshedAuth.equals(initialAuth)) return false;
  await writeCodexAuthState(stateAuthPath, refreshedAuth);
  return true;
}

function runCodexProcess({ executable, args, childEnvironment, prompt, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd: args[args.indexOf("--cd") + 1],
      env: childEnvironment,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    let diagnosticBytes = 0;
    let diagnostics = "";
    let diagnosticsExceeded = false;
    let timedOut = false;
    let settled = false;
    let forceKill;

    const terminate = () => {
      child.kill("SIGTERM");
      forceKill = setTimeout(() => child.kill("SIGKILL"), CODEX_TERMINATE_GRACE_MS);
      forceKill.unref?.();
    };
    const capture = (chunk) => {
      diagnosticBytes += chunk.length;
      if (diagnostics.length < CODEX_DIAGNOSTIC_LIMIT_BYTES) {
        diagnostics += chunk.toString("utf8").slice(
          0,
          CODEX_DIAGNOSTIC_LIMIT_BYTES - diagnostics.length,
        );
      }
      if (diagnosticBytes > CODEX_DIAGNOSTIC_LIMIT_BYTES && !diagnosticsExceeded) {
        diagnosticsExceeded = true;
        terminate();
      }
    };
    child.stdout.on("data", capture);
    child.stderr.on("data", capture);

    const timeout = setTimeout(() => {
      timedOut = true;
      terminate();
    }, timeoutMs);
    timeout.unref?.();

    child.once("error", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      clearTimeout(forceKill);
      reject(new CodexCliRuntimeError("CODEX_CLI_SPAWN_FAILED"));
    });
    child.once("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      clearTimeout(forceKill);
      if (timedOut) {
        reject(new CodexCliRuntimeError("CODEX_CLI_TIMEOUT"));
      } else if (diagnosticsExceeded) {
        reject(new CodexCliRuntimeError("CODEX_CLI_DIAGNOSTIC_LIMIT"));
      } else if (code !== 0) {
        reject(new CodexCliRuntimeError(classifyCodexFailure(diagnostics)));
      } else {
        resolve();
      }
    });
    child.stdin.once("error", () => undefined);
    child.stdin.end(prompt, "utf8");
  });
}

async function executeCodexCliOnce(input, { runProcess = runCodexProcess } = {}) {
  const configuration = validateCodexCliConfiguration({
    executable: process.env.SCHEDIO_CODEX_CLI_PATH?.trim(),
    codexHome: process.env.SCHEDIO_CODEX_HOME?.trim(),
    model: input.model?.trim(),
  });
  const timeoutMs = Number.isSafeInteger(input.timeoutMs) && input.timeoutMs > 0
    ? Math.min(input.timeoutMs, 300_000)
    : 45_000;
  await assertCodexExecutable(configuration.executable);
  const authLease = await acquireCodexAuthLease(configuration.sourceCodexHome);
  let executionRoot;
  let auth;
  try {
    auth = await readOrBootstrapCodexAuth(authLease);
    executionRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "schedio-codex-"));
  } catch (error) {
    await authLease.release();
    throw error;
  }
  const isolatedCodexHome = path.join(executionRoot, "codex-home");
  const isolatedAuthPath = path.join(isolatedCodexHome, "auth.json");
  const schemaPath = path.join(executionRoot, "output-schema.json");
  const resultPath = path.join(executionRoot, "last-message.json");
  let isolatedAuthReady = false;
  try {
    await fsp.mkdir(isolatedCodexHome, { mode: 0o700 });
    await fsp.writeFile(isolatedAuthPath, auth, { mode: 0o600 });
    isolatedAuthReady = true;
    await fsp.writeFile(schemaPath, JSON.stringify(input.outputSchema), {
      encoding: "utf8",
      mode: 0o600,
    });
    const args = codexCliArguments({
      model: configuration.model,
      schemaPath,
      resultPath,
      workingDirectory: executionRoot,
    });
    await runProcess({
      executable: configuration.executable,
      args,
      childEnvironment: codexChildEnvironment({
        executable: configuration.executable,
        codexHome: isolatedCodexHome,
      }),
      prompt: input.compiledPrompt,
      timeoutMs,
    });
    const output = (await readBoundedRegularFile(
      resultPath,
      CODEX_RESULT_LIMIT_BYTES,
      "CODEX_CLI_OUTPUT_MISSING",
      "CODEX_CLI_RESULT_LIMIT",
    )).toString("utf8");
    if (!output.trim()) throw new CodexCliRuntimeError("CODEX_CLI_OUTPUT_MISSING");
    return { output };
  } catch (error) {
    if (error instanceof CodexCliRuntimeError) throw error;
    throw new CodexCliRuntimeError("CODEX_CLI_RUNTIME_FAILED");
  } finally {
    try {
      if (isolatedAuthReady) {
        await persistRefreshedCodexAuth({
          stateAuthPath: authLease.stateAuthPath,
          isolatedAuthPath,
          initialAuth: auth,
        });
      }
    } finally {
      try {
        await fsp.rm(executionRoot, { recursive: true, force: true });
      } finally {
        await authLease.release();
      }
    }
  }
}

function executeCodexCli(input) {
  const execution = codexExecutionTail.then(
    () => executeCodexCliOnce(input),
    () => executeCodexCliOnce(input),
  );
  codexExecutionTail = execution.catch(() => undefined);
  return execution;
}

export const codexCliRuntimeInternals = Object.freeze({
  classifyCodexFailure,
  codexChildEnvironment,
  codexCliArguments,
  validateCodexCliConfiguration,
  readBoundedRegularFile,
  acquireCodexAuthLease,
  readOrBootstrapCodexAuth,
  persistRefreshedCodexAuth,
  executeCodexCliOnce,
  hardeningOverrides: Object.freeze([...CODEX_HARDENING_OVERRIDES]),
});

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
  SCHEDIO_CODEX_CLI_EXECUTOR: executeCodexCli,
};

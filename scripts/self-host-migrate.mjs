import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { isPathInside } from "./migration-epoch/backup.mjs";
import { canonicalJson, sha256Canonical } from "./migration-epoch/canonical.mjs";
import { applyMigrationPlan } from "./migration-epoch/executor.mjs";
import { SqliteEpochAdapter, inspectSqliteFile } from "./migration-epoch/inspectors.mjs";
import {
  classifyMigrationState,
  createMigrationPlan,
  loadAndVerifyManifest,
} from "./migration-epoch/planner.mjs";
import {
  resolveActiveDatabasePath,
  resolveContainedDatabase,
  selfHostDbIdentifier,
} from "./self-host-state.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const stateDirectory = path.resolve(
  process.env.SCHEDIO_SELFHOST_STATE_DIR || path.join(root, ".schedio-selfhost"),
);
const pointerPath = path.join(stateDirectory, "active-database.json");
const fallbackDatabasePath = path.resolve(
  process.env.SCHEDIO_SQLITE_PATH || path.join(stateDirectory, "schedio.sqlite3"),
);
const backupRecordPath = path.join(stateDirectory, "migration-backup.json");
const planPath = path.join(stateDirectory, "migration-plan.json");
const backupRoot = path.join(stateDirectory, "backups");
const candidateRoot = path.join(stateDirectory, "candidates");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  fs.renameSync(temporary, filePath);
}

function activeDatabasePath() {
  return resolveActiveDatabasePath({ stateDirectory, fallbackDatabasePath, pointerPath });
}

function sha256File(filePath) {
  return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function requireServiceStopped(args) {
  if (!args.includes("--service-stopped")) {
    throw new Error("Self-host migration requires the explicit --service-stopped gate.");
  }
}

function flagValue(args, flag) {
  const index = args.indexOf(flag);
  if (index < 0 || !args[index + 1] || args[index + 1].startsWith("--")) return undefined;
  return args[index + 1];
}

function dbIdentifier(databasePath) {
  return selfHostDbIdentifier(databasePath);
}

function exactKeys(value, keys) {
  return value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).sort().join("\0") === [...keys].sort().join("\0");
}

function planDigest(plan) {
  const payload = { ...plan };
  delete payload.planDigest;
  return sha256Canonical(payload);
}

function backupCopy(args) {
  requireServiceStopped(args);
  fs.mkdirSync(stateDirectory, { recursive: true });
  const source = activeDatabasePath();
  const stamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  const backupDirectory = path.join(stateDirectory, "backups", stamp);
  const candidatePath = path.join(stateDirectory, "candidates", `${stamp}.sqlite3`);
  fs.mkdirSync(backupDirectory, { recursive: true });
  fs.mkdirSync(path.dirname(candidatePath), { recursive: true });
  const files = [];
  if (fs.existsSync(source)) {
    const database = new DatabaseSync(source);
    try {
      const checkpoint = database.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get();
      if (Number(checkpoint?.busy ?? 0) !== 0) throw new Error("WAL checkpoint remained busy.");
    } finally {
      database.close();
    }
    for (const suffix of ["", "-wal", "-shm"]) {
      const sourceFile = `${source}${suffix}`;
      if (!fs.existsSync(sourceFile)) continue;
      const backupFile = path.join(backupDirectory, `database.sqlite3${suffix}`);
      fs.copyFileSync(sourceFile, backupFile, fs.constants.COPYFILE_EXCL);
      files.push({ suffix, path: backupFile, bytes: fs.statSync(backupFile).size, sha256: sha256File(backupFile) });
    }
    fs.copyFileSync(source, candidatePath, fs.constants.COPYFILE_EXCL);
  } else {
    const backupFile = path.join(backupDirectory, "database.sqlite3");
    fs.closeSync(fs.openSync(backupFile, "wx"));
    fs.closeSync(fs.openSync(candidatePath, "wx"));
    files.push({ suffix: "", path: backupFile, bytes: 0, sha256: sha256File(backupFile) });
  }
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1_000).toISOString();
  const record = {
    contractVersion: "schedio-self-host-backup-v1",
    sourceDbIdentifier: dbIdentifier(source),
    targetDbIdentifier: dbIdentifier(candidatePath),
    sourcePath: source,
    candidatePath,
    createdAt,
    expiresAt,
    sha256: files.find((file) => file.suffix === "")?.sha256
      ?? createHash("sha256").update(Buffer.alloc(0)).digest("hex"),
    candidateInitialSha256: sha256File(candidatePath),
    bytes: fs.statSync(candidatePath).size,
    files,
  };
  writeJsonAtomic(backupRecordPath, record);
  return record;
}

function verifyBackupRecord(backup, now = new Date().toISOString()) {
  const keys = [
    "contractVersion", "sourceDbIdentifier", "targetDbIdentifier", "sourcePath",
    "candidatePath", "createdAt", "expiresAt", "sha256", "candidateInitialSha256",
    "bytes", "files",
  ];
  if (!exactKeys(backup, keys) || backup.contractVersion !== "schedio-self-host-backup-v1"
    || !Array.isArray(backup.files) || backup.files.length < 1 || backup.files.length > 3
    || !/^[a-f0-9]{64}$/.test(backup.sha256)
    || !/^[a-f0-9]{64}$/.test(backup.candidateInitialSha256)
    || !Number.isSafeInteger(backup.bytes) || backup.bytes < 0) {
    throw new Error("Self-host backup record is invalid.");
  }
  const createdAt = Date.parse(backup.createdAt);
  const expiresAt = Date.parse(backup.expiresAt);
  const currentTime = Date.parse(now);
  if (!Number.isFinite(createdAt) || !Number.isFinite(expiresAt) || !Number.isFinite(currentTime)
    || createdAt > currentTime || expiresAt <= currentTime || expiresAt <= createdAt) {
    throw new Error("Self-host backup record is expired or has invalid timestamps.");
  }
  const sourcePath = activeDatabasePath();
  if (backup.sourcePath !== sourcePath || backup.sourceDbIdentifier !== dbIdentifier(sourcePath)) {
    throw new Error("Self-host backup source identity changed.");
  }
  const candidatePath = resolveContainedDatabase(
    stateDirectory,
    backup.candidatePath,
    "Backup candidate",
  );
  if (!isPathInside(candidateRoot, candidatePath)
    || backup.targetDbIdentifier !== dbIdentifier(candidatePath)) {
    throw new Error("Self-host backup target identity is invalid.");
  }
  const resolvedBackupRoot = fs.realpathSync(backupRoot);
  const seenSuffixes = new Set();
  let mainFile;
  for (const file of backup.files) {
    if (!exactKeys(file, ["suffix", "path", "bytes", "sha256"])
      || !["", "-wal", "-shm"].includes(file.suffix) || seenSuffixes.has(file.suffix)
      || typeof file.path !== "string" || !path.isAbsolute(file.path)
      || path.resolve(file.path) !== file.path || !fs.existsSync(file.path)
      || !Number.isSafeInteger(file.bytes) || file.bytes < 0
      || !/^[a-f0-9]{64}$/.test(file.sha256)) {
      throw new Error("Self-host backup artifact contract is invalid.");
    }
    seenSuffixes.add(file.suffix);
    const artifactPath = fs.realpathSync(file.path);
    if (artifactPath !== file.path || !isPathInside(resolvedBackupRoot, artifactPath)
      || path.basename(artifactPath) !== `database.sqlite3${file.suffix}`
      || !fs.statSync(artifactPath).isFile()
      || fs.statSync(artifactPath).size !== file.bytes
      || sha256File(artifactPath) !== file.sha256) {
      throw new Error("Self-host backup artifact changed.");
    }
    if (file.suffix === "") mainFile = file;
  }
  if (!mainFile || backup.sha256 !== mainFile.sha256 || backup.bytes !== mainFile.bytes
    || backup.candidateInitialSha256 !== mainFile.sha256
    || backup.files.some((file) => path.dirname(file.path) !== path.dirname(mainFile.path))) {
    throw new Error("Self-host backup main artifact identity is invalid.");
  }
  if (fs.existsSync(sourcePath)) {
    if (fs.statSync(sourcePath).size !== backup.bytes || sha256File(sourcePath) !== backup.sha256) {
      throw new Error("Self-host source database changed after backup.");
    }
  } else if (backup.bytes !== 0 || backup.sha256 !== sha256File(mainFile.path)) {
    throw new Error("Self-host missing source does not match its empty backup.");
  }
  return { ...backup, sourcePath, candidatePath };
}

function verifyCandidateInitial(backup) {
  if (fs.statSync(backup.candidatePath).size !== backup.bytes
    || sha256File(backup.candidatePath) !== backup.candidateInitialSha256) {
    throw new Error("Backup candidate changed before approved execution.");
  }
}

function verifyPlanBinding(plan, backup, manifest, now = new Date().toISOString()) {
  if (!exactKeys(plan, [
    "contractVersion", "manifestDigest", "dbIdentifier", "backup", "issuedAt",
    "expiresAt", "initialState", "rowCounts", "transitions", "blockedReason", "planDigest",
  ]) || planDigest(plan) !== plan.planDigest || plan.manifestDigest !== manifest.manifestDigest
    || plan.dbIdentifier !== backup.targetDbIdentifier
    || canonicalJson(plan.backup) !== canonicalJson(backup)
    || Date.parse(plan.expiresAt) <= Date.parse(now)) {
    throw new Error("Self-host migration plan identity is invalid or expired.");
  }
}

function inspectCommand() {
  const manifest = loadAndVerifyManifest();
  const source = activeDatabasePath();
  const snapshot = inspectSqliteFile(source, dbIdentifier(source));
  return classifyMigrationState(snapshot, manifest);
}

function planCommand() {
  const manifest = loadAndVerifyManifest();
  const backup = verifyBackupRecord(readJson(backupRecordPath));
  verifyCandidateInitial(backup);
  const snapshot = inspectSqliteFile(backup.candidatePath, backup.targetDbIdentifier);
  const issuedAt = new Date().toISOString();
  const plan = createMigrationPlan(snapshot, manifest, {
    backup,
    issuedAt,
    expiresAt: new Date(Date.now() + 30 * 60 * 1_000).toISOString(),
  });
  writeJsonAtomic(planPath, plan);
  return plan;
}

async function applyCommand(args) {
  requireServiceStopped(args);
  const approvePlan = flagValue(args, "--approve-plan");
  const manifest = loadAndVerifyManifest();
  const backup = verifyBackupRecord(readJson(backupRecordPath));
  const plan = readJson(planPath);
  verifyPlanBinding(plan, backup, manifest);
  if (!args.includes("--resume")) verifyCandidateInitial(backup);
  const adapter = new SqliteEpochAdapter(backup.candidatePath, backup.targetDbIdentifier);
  return applyMigrationPlan({
    adapter,
    manifest,
    plan,
    approvePlan,
    backup,
    resume: args.includes("--resume"),
  });
}

function activateCommand(args) {
  requireServiceStopped(args);
  const approvePlan = flagValue(args, "--approve-plan");
  const manifest = loadAndVerifyManifest();
  const backup = verifyBackupRecord(readJson(backupRecordPath));
  const plan = readJson(planPath);
  if (!approvePlan || approvePlan !== plan.planDigest) throw new Error("Activation requires the exact plan digest.");
  verifyPlanBinding(plan, backup, manifest);
  const state = classifyMigrationState(
    inspectSqliteFile(backup.candidatePath, backup.targetDbIdentifier),
    manifest,
  );
  if (state.kind !== "epoch_current") throw new Error("Only an exact epoch_current copy can be activated.");
  writeJsonAtomic(pointerPath, {
    contractVersion: "schedio-self-host-db-pointer-v1",
    databasePath: backup.candidatePath,
    targetDbIdentifier: backup.targetDbIdentifier,
    previousDatabasePath: backup.sourcePath,
    planDigest: plan.planDigest,
    manifestDigest: manifest.manifestDigest,
    activatedAt: new Date().toISOString(),
  });
  return readJson(pointerPath);
}

const args = process.argv.slice(2);
const command = args[0] ?? "inspect";
let result;
if (command === "inspect") result = inspectCommand();
else if (command === "backup") result = backupCopy(args);
else if (command === "plan") result = planCommand();
else if (command === "apply") result = await applyCommand(args);
else if (command === "activate") result = activateCommand(args);
else throw new Error("Usage: self-host-migrate.mjs <inspect|backup|plan|apply|activate> [fixed gates]");
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);

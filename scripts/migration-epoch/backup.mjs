import fs from "node:fs";
import path from "node:path";
import { sha256Bytes } from "./canonical.mjs";

export const D1_EXPORT_BACKUP_CONTRACT = "schedio-d1-export-backup-v1";

function exactKeys(value, keys) {
  return value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).sort().join("\0") === [...keys].sort().join("\0");
}

export function isPathInside(rootPath, targetPath) {
  const relative = path.relative(path.resolve(rootPath), path.resolve(targetPath));
  return relative.length > 0 && !relative.startsWith(`..${path.sep}`)
    && relative !== ".." && !path.isAbsolute(relative);
}

export function resolveContainedFile(rootPath, targetPath, label) {
  if (typeof targetPath !== "string" || !path.isAbsolute(targetPath)
    || path.resolve(targetPath) !== targetPath) {
    throw new Error(`${label} must be a canonical absolute path.`);
  }
  const root = fs.realpathSync(path.resolve(rootPath));
  const target = fs.realpathSync(targetPath);
  if (!isPathInside(root, target) || target !== targetPath) {
    throw new Error(`${label} escaped its approved directory or used an alias.`);
  }
  return target;
}

export function verifyD1ExportBackupRecord(record, {
  dbIdentifier,
  backupRoot,
  now = new Date().toISOString(),
}) {
  const keys = [
    "contractVersion",
    "artifactPath",
    "sourceDbIdentifier",
    "targetDbIdentifier",
    "sha256",
    "bytes",
    "createdAt",
    "expiresAt",
  ];
  if (!exactKeys(record, keys) || record.contractVersion !== D1_EXPORT_BACKUP_CONTRACT) {
    throw new Error("D1 export backup record contract is invalid.");
  }
  if (record.sourceDbIdentifier !== dbIdentifier || record.targetDbIdentifier !== dbIdentifier) {
    throw new Error("D1 export backup database identity is invalid.");
  }
  if (!/^[a-f0-9]{64}$/.test(record.sha256)
    || !Number.isSafeInteger(record.bytes) || record.bytes < 0) {
    throw new Error("D1 export backup size or digest is invalid.");
  }
  const nowTime = Date.parse(now);
  const createdTime = Date.parse(record.createdAt);
  const expiryTime = Date.parse(record.expiresAt);
  if (!Number.isFinite(nowTime) || !Number.isFinite(createdTime) || !Number.isFinite(expiryTime)
    || createdTime > nowTime || expiryTime <= nowTime || expiryTime <= createdTime) {
    throw new Error("D1 export backup timestamps are invalid or expired.");
  }
  const artifactPath = resolveContainedFile(backupRoot, record.artifactPath, "D1 export artifact");
  const descriptor = fs.openSync(artifactPath, "r");
  try {
    const stat = fs.fstatSync(descriptor);
    if (!stat.isFile()) throw new Error("D1 export artifact is not a regular file.");
    const bytes = fs.readFileSync(descriptor);
    if (bytes.byteLength !== record.bytes || sha256Bytes(bytes) !== record.sha256) {
      throw new Error("D1 export artifact bytes do not match the backup record.");
    }
  } finally {
    fs.closeSync(descriptor);
  }
  return Object.freeze({ ...record, artifactPath });
}

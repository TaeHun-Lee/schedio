import fs from "node:fs";
import path from "node:path";
import { inspectSqliteFile } from "./migration-epoch/inspectors.mjs";
import { classifyMigrationState, loadAndVerifyManifest } from "./migration-epoch/planner.mjs";
import { isPathInside } from "./migration-epoch/backup.mjs";

function exactKeys(value, keys) {
  return value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).sort().join("\0") === [...keys].sort().join("\0");
}

export function selfHostDbIdentifier(databasePath) {
  return `self-host:${path.resolve(databasePath)}`;
}

export function resolveContainedDatabase(stateDirectory, databasePath, label = "Self-host database") {
  if (typeof databasePath !== "string" || !path.isAbsolute(databasePath)
    || path.resolve(databasePath) !== databasePath) {
    throw new Error(`${label} must be a canonical absolute path.`);
  }
  const candidateRoot = fs.realpathSync(path.join(stateDirectory, "candidates"));
  const resolved = fs.realpathSync(databasePath);
  if (!isPathInside(candidateRoot, resolved) || resolved !== databasePath
    || !fs.statSync(resolved).isFile()) {
    throw new Error(`${label} escaped the candidate directory or used an alias.`);
  }
  return resolved;
}

export function verifyActiveDatabasePointer(pointer, {
  stateDirectory,
  now = new Date().toISOString(),
  manifest = loadAndVerifyManifest(),
}) {
  const keys = [
    "contractVersion",
    "databasePath",
    "targetDbIdentifier",
    "previousDatabasePath",
    "planDigest",
    "manifestDigest",
    "activatedAt",
  ];
  if (!exactKeys(pointer, keys) || pointer.contractVersion !== "schedio-self-host-db-pointer-v1"
    || !/^[a-f0-9]{64}$/.test(pointer.planDigest)
    || pointer.manifestDigest !== manifest.manifestDigest
    || typeof pointer.previousDatabasePath !== "string"
    || !path.isAbsolute(pointer.previousDatabasePath)
    || path.resolve(pointer.previousDatabasePath) !== pointer.previousDatabasePath
    || !Number.isFinite(Date.parse(pointer.activatedAt))
    || Date.parse(pointer.activatedAt) > Date.parse(now)) {
    throw new Error("Self-host active database pointer contract is invalid.");
  }
  const databasePath = resolveContainedDatabase(stateDirectory, pointer.databasePath, "Active database");
  const expectedIdentifier = selfHostDbIdentifier(databasePath);
  if (pointer.targetDbIdentifier !== expectedIdentifier) {
    throw new Error("Self-host active database identity is invalid.");
  }
  const state = classifyMigrationState(
    inspectSqliteFile(databasePath, expectedIdentifier),
    manifest,
  );
  if (state.kind !== "epoch_current") {
    throw new Error("Self-host active database is not an exact epoch_current state.");
  }
  return Object.freeze({ ...pointer, databasePath });
}

export function resolveActiveDatabasePath({ stateDirectory, fallbackDatabasePath, pointerPath }) {
  if (!fs.existsSync(pointerPath)) return path.resolve(fallbackDatabasePath);
  const pointer = verifyActiveDatabasePointer(
    JSON.parse(fs.readFileSync(pointerPath, "utf8")),
    { stateDirectory },
  );
  return pointer.databasePath;
}

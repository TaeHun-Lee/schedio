import fs from "node:fs";
import path from "node:path";
import {
  MANIFEST_CONTRACT_VERSION,
  PLANNER_CONTRACT_VERSION,
  PROJECTION_CONTRACT_VERSION,
  manifestDigest,
  orderedNamesDigest,
  receiptContractHash,
  receiptProjectionDigest,
  sealReceipt,
  sha256Bytes,
  sha256Canonical,
} from "./canonical.mjs";
import { schemaDigest, triggerInventory } from "./sqlite-schema.mjs";

export const MIGRATION_ROOT = path.resolve(process.cwd(), "migrations");
export const MANIFEST_PATH = path.join(MIGRATION_ROOT, "manifests", "epoch-0002.json");
export const PREVIOUS_MANIFEST_PATH = path.join(MIGRATION_ROOT, "manifests", "epoch-0001.json");

function exactKeys(value, keys) {
  return value && typeof value === "object"
    && !Array.isArray(value)
    && Object.keys(value).sort().join("\0") === [...keys].sort().join("\0");
}

function assertSha256(value, label) {
  if (!/^[a-f0-9]{64}$/.test(String(value))) throw new Error(`${label} is not a SHA-256 digest.`);
}

function assertSha256Ref(value, label) {
  if (!/^sha256:[a-f0-9]{64}$/.test(String(value))) throw new Error(`${label} is not a SHA-256 reference.`);
}

function migrationDirectory(manifest, entry) {
  const relativeDirectory = manifest.migrationRoots?.[entry.name];
  if (typeof relativeDirectory !== "string"
    || !/^migrations\/epoch-[0-9]{4}\/(bootstrap|adopt-legacy|forward)$/.test(relativeDirectory)) {
    throw new Error(`Manifest migration root is invalid: ${entry.name}`);
  }
  const directory = path.resolve(process.cwd(), relativeDirectory);
  if (!directory.startsWith(`${MIGRATION_ROOT}${path.sep}`)) {
    throw new Error("Migration root escaped the fixed migrations directory.");
  }
  return { directory, relativeDirectory };
}

function verifyFileList(entries, manifest) {
  if (!Array.isArray(entries) || entries.length === 0) throw new Error("Manifest branch must contain files.");
  const seen = new Set();
  for (const entry of entries) {
    if (!exactKeys(entry, ["name", "bytesSha256"])) throw new Error("Manifest migration file entry is not canonical.");
    if (!/^\d+_[A-Za-z0-9_.-]+\.sql$/.test(entry.name) || seen.has(entry.name)) {
      throw new Error("Manifest migration filename is invalid or duplicated.");
    }
    seen.add(entry.name);
    assertSha256(entry.bytesSha256, entry.name);
    const { directory } = migrationDirectory(manifest, entry);
    const absolute = path.resolve(directory, entry.name);
    if (path.dirname(absolute) !== path.resolve(directory)) throw new Error("Migration path escaped its fixed directory.");
    const bytes = fs.readFileSync(absolute);
    if (sha256Bytes(bytes) !== entry.bytesSha256) throw new Error(`Migration source hash mismatch: ${entry.name}`);
  }
}

export function loadAndVerifyManifest(manifestPath = MANIFEST_PATH) {
  if (path.resolve(manifestPath) !== path.resolve(MANIFEST_PATH)) {
    throw new Error("Arbitrary migration manifest paths are forbidden.");
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  if (manifest.contractVersion !== MANIFEST_CONTRACT_VERSION
    || manifest.projectionContractVersion !== PROJECTION_CONTRACT_VERSION
    || manifest.epochId !== "epoch-0002") {
    throw new Error("Unsupported migration manifest contract.");
  }
  assertSha256Ref(manifest.manifestDigest, "manifestDigest");
  if (manifestDigest(manifest) !== manifest.manifestDigest) throw new Error("Manifest self-digest mismatch.");
  if (manifest.manifestDigestNormalizationToken !== "schedio-manifest-self-v1") {
    throw new Error("Manifest receipt projection token is invalid.");
  }
  if (!manifest.legacy || !manifest.branches || !manifest.states || !manifest.allowedLedgers
    || !manifest.previousEpoch || !manifest.migrationRoots) {
    throw new Error("Migration manifest is incomplete.");
  }
  const previousBytes = fs.readFileSync(PREVIOUS_MANIFEST_PATH);
  const previousManifest = JSON.parse(previousBytes.toString("utf8"));
  if (!exactKeys(manifest.previousEpoch, ["epochId", "manifestDigest", "manifestBytesSha256"])
    || manifest.previousEpoch.epochId !== "epoch-0001"
    || manifest.previousEpoch.manifestDigest !== previousManifest.manifestDigest
    || manifest.previousEpoch.manifestBytesSha256 !== sha256Bytes(previousBytes)
    || manifestDigest(previousManifest) !== previousManifest.manifestDigest) {
    throw new Error("Sealed predecessor manifest identity mismatch.");
  }
  for (const branch of ["bootstrap", "adoptLegacy", "forward"]) {
    verifyFileList(manifest.branches[branch], manifest);
  }
  verifyLegacySources(manifest);
  verifyManifestStateContracts(manifest);
  return Object.freeze(manifest);
}

function verifyManifestStateContracts(manifest) {
  for (const branch of ["fresh", "legacy"]) {
    const states = manifest.states[branch];
    const receipts = manifest.receiptProjections?.[branch];
    if (!Array.isArray(states) || !Array.isArray(receipts) || states.length !== receipts.length) {
      throw new Error(`Manifest ${branch} states and receipts are incomplete.`);
    }
    for (let index = 0; index < states.length; index += 1) {
      const state = states[index];
      const receipt = receipts[index];
      const sealed = sealReceipt(receipt);
      if (receipt.manifestDigest !== "schedio-manifest-self-v1"
        || receipt.phaseIndex !== index
        || receipt.branch !== branch
        || receipt.stateContractHash !== sealed.stateContractHash
        || receipt.previousContractHash !== (index ? receipts[index - 1].stateContractHash : null)
        || receipt.stateSchemaDigest !== state.schemaSha256
        || receipt.stateLedgerDigest !== state.ledgerSha256
        || state.receiptProjectionSha256 !== receiptProjectionDigest(receipts.slice(0, index + 1))) {
        throw new Error(`Manifest ${branch} receipt projection mismatch at phase ${index}.`);
      }
      assertSha256(state.schemaSha256, `${branch} state schema`);
      assertSha256(state.ledgerSha256, `${branch} state ledger`);
      assertSha256(state.receiptProjectionSha256, `${branch} state receipts`);
      assertSha256(state.triggerInventorySha256, `${branch} state triggers`);
    }
  }
}

function verifyLegacySources(manifest) {
  const legacyRoot = path.resolve(process.cwd(), "drizzle");
  const files = manifest.legacy.files;
  const snapshots = manifest.legacy.snapshots;
  if (!Array.isArray(files) || files.length !== 30 || !Array.isArray(snapshots) || snapshots.length !== 30) {
    throw new Error("Manifest must seal exactly 30 legacy SQL files and snapshots.");
  }
  for (const entry of files) {
    const bytes = fs.readFileSync(path.join(legacyRoot, entry.name));
    if (sha256Bytes(bytes) !== entry.bytesSha256) throw new Error(`Legacy SQL hash mismatch: ${entry.name}`);
  }
  for (const entry of snapshots) {
    const bytes = fs.readFileSync(path.join(legacyRoot, "meta", entry.name));
    if (sha256Bytes(bytes) !== entry.bytesSha256) throw new Error(`Legacy snapshot hash mismatch: ${entry.name}`);
  }
  if (sha256Bytes(fs.readFileSync(path.join(legacyRoot, "meta", "_journal.json"))) !== manifest.legacy.journalSha256) {
    throw new Error("Legacy journal hash mismatch.");
  }
  const aggregate = (entries) => sha256Bytes(Buffer.from(entries
    .map((entry) => `${entry.name}\0${entry.bytesSha256}\n`).join(""), "utf8"));
  if (aggregate(files) !== manifest.legacy.orderedSqlSha256
    || aggregate(snapshots) !== manifest.legacy.orderedSnapshotSha256) {
    throw new Error("Legacy ordered aggregate hash mismatch.");
  }
}

function normalizeReceiptRow(row) {
  return {
    epochId: String(row.epochId ?? row.epoch_id ?? ""),
    branch: String(row.branch ?? ""),
    phaseIndex: Number(row.phaseIndex ?? row.phase_index),
    phaseName: String(row.phaseName ?? row.phase_name ?? ""),
    manifestDigest: String(row.manifestDigest ?? row.manifest_digest ?? ""),
    sourceKind: String(row.sourceKind ?? row.source_kind ?? ""),
    sourceSchemaDigest: String(row.sourceSchemaDigest ?? row.source_schema_digest ?? ""),
    stateSchemaDigest: String(row.stateSchemaDigest ?? row.state_schema_digest ?? ""),
    stateLedgerDigest: String(row.stateLedgerDigest ?? row.state_ledger_digest ?? ""),
    stateContractHash: String(row.stateContractHash ?? row.state_contract_hash ?? ""),
    previousContractHash: row.previousContractHash ?? row.previous_contract_hash ?? null,
    toolContractVersion: String(row.toolContractVersion ?? row.tool_contract_version ?? ""),
  };
}

export function inspectProjection(snapshot, manifest) {
  try {
    const rows = snapshot.schemaRows ?? [];
    const ledger = snapshot.ledger ?? [];
    const receipts = (snapshot.receipts ?? []).map(normalizeReceiptRow);
    const projected = {
      schemaSha256: schemaDigest(rows),
      ledgerSha256: orderedNamesDigest(ledger),
      receiptProjectionSha256: receiptProjectionDigest(receipts),
      triggerInventory: triggerInventory(rows),
    };
    let receiptChainValid = true;
    for (let index = 0; index < receipts.length; index += 1) {
      const receipt = receipts[index];
      const expectedReceipt = manifest.receiptProjections?.[receipt.branch]?.[receipt.phaseIndex];
      const expectedManifestDigest = expectedReceipt?.epochId === manifest.epochId
        ? manifest.manifestDigest
        : expectedReceipt?.epochId === manifest.previousEpoch?.epochId
          ? manifest.previousEpoch.manifestDigest
          : null;
      if (!expectedReceipt
        || receipt.epochId !== expectedReceipt.epochId
        || receipt.manifestDigest !== expectedManifestDigest
        || receipt.toolContractVersion !== PLANNER_CONTRACT_VERSION
        || receipt.stateContractHash !== receiptContractHash(receipt)
        || receipt.previousContractHash !== (index ? receipts[index - 1].stateContractHash : null)) {
        receiptChainValid = false;
      }
    }
    return { ...projected, receipts, receiptChainValid, error: null };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

function equalList(left, right) {
  return Array.isArray(left) && Array.isArray(right)
    && left.length === right.length && left.every((value, index) => value === right[index]);
}

function stateMatches(projection, state, ledger, receipts) {
  return projection.schemaSha256 === state.schemaSha256
    && projection.ledgerSha256 === state.ledgerSha256
    && projection.receiptProjectionSha256 === state.receiptProjectionSha256
    && projection.triggerInventory.sha256 === state.triggerInventorySha256
    && projection.triggerInventory.count === state.triggerCount
    && equalList(ledger, state.ledgerNames)
    && receipts.length === state.receiptCount;
}

export function classifyMigrationState(snapshot, manifest) {
  const projection = inspectProjection(snapshot, manifest);
  const base = { dbIdentifier: snapshot.dbIdentifier, projection };
  if (projection.error || snapshot.inspectionError || snapshot.foreignKeyViolations === null) {
    return { ...base, kind: "unknown", reason: projection.error ?? snapshot.inspectionError ?? "FK inspection failed" };
  }
  const ledger = snapshot.ledger ?? [];
  const receipts = projection.receipts;
  if ((snapshot.schemaRows ?? []).length === 0 && ledger.length === 0 && receipts.length === 0) {
    return { ...base, kind: "empty", branch: "fresh", phaseIndex: -1 };
  }
  if (!projection.receiptChainValid) return { ...base, kind: "unknown", reason: "Receipt chain mismatch" };
  if (receipts.length === 0
    && equalList(ledger, manifest.legacy.ledgerNames)
    && projection.schemaSha256 === manifest.sqliteSchemaDigests.legacyComplete
    && projection.triggerInventory.sha256 === manifest.triggerInventories.legacyComplete.sha256
    && projection.triggerInventory.count === manifest.triggerInventories.legacyComplete.count
    && snapshot.foreignKeyViolations === 0) {
    return { ...base, kind: "exact_legacy_complete", branch: "legacy", phaseIndex: -1 };
  }
  if (receipts.length === 0 && ledger.length > 0
    && ledger.length < manifest.legacy.ledgerNames.length
    && equalList(ledger, manifest.legacy.ledgerNames.slice(0, ledger.length))) {
    const key = `through-${ledger.at(-1).slice(0, 4)}`;
    const prefixSchema = manifest.legacy.prefixSchemaDigests?.[key];
    const prefixTrigger = manifest.legacy.prefixTriggerInventories?.[key];
    if (prefixSchema === projection.schemaSha256
      && prefixTrigger?.sha256 === projection.triggerInventory.sha256
      && prefixTrigger?.count === projection.triggerInventory.count) {
      return { ...base, kind: "partial", branch: "legacy", phaseIndex: ledger.length - 1 };
    }
  }
  for (const branch of ["fresh", "legacy"]) {
    for (const [phaseIndex, state] of manifest.states[branch].entries()) {
      if (stateMatches(projection, state, ledger, receipts)) {
        const final = phaseIndex === manifest.states[branch].length - 1;
        return {
          ...base,
          kind: final ? "epoch_current" : phaseIndex === 0 ? "epoch_entry" : "forward_prefix",
          branch,
          phaseIndex,
        };
      }
    }
  }
  return { ...base, kind: "unknown", reason: "No exact manifest state matches all four hashes" };
}

function transitionFile(manifest, initial, phaseIndex) {
  if (phaseIndex === 0) {
    return initial.kind === "empty" ? manifest.branches.bootstrap[0] : manifest.branches.adoptLegacy[0];
  }
  return manifest.branches.forward[phaseIndex - 1];
}

function planPayload(plan) {
  const payload = { ...plan };
  delete payload.planDigest;
  return payload;
}

export function createMigrationPlan(snapshot, manifest, options) {
  const initial = classifyMigrationState(snapshot, manifest);
  const issuedAt = options.issuedAt ?? new Date().toISOString();
  const expiresAt = options.expiresAt;
  if (!expiresAt || Date.parse(expiresAt) <= Date.parse(issuedAt)) throw new Error("Plan expiry must be after issue time.");
  const plan = {
    contractVersion: PLANNER_CONTRACT_VERSION,
    manifestDigest: manifest.manifestDigest,
    dbIdentifier: snapshot.dbIdentifier,
    backup: options.backup,
    issuedAt,
    expiresAt,
    initialState: { kind: initial.kind, branch: initial.branch ?? null, phaseIndex: initial.phaseIndex ?? null },
    rowCounts: snapshot.rowCounts ?? {},
    transitions: [],
    blockedReason: null,
  };
  if (!options.backup || (options.backup.targetDbIdentifier ?? options.backup.sourceDbIdentifier) !== snapshot.dbIdentifier
    || !/^[a-f0-9]{64}$/.test(options.backup.sha256)
    || Date.parse(options.backup.expiresAt) < Date.parse(expiresAt)) {
    throw new Error("Plan requires an exact, unexpired backup identity.");
  }
  if (initial.kind === "partial" || initial.kind === "unknown") {
    plan.blockedReason = initial.kind;
  } else if (initial.kind !== "epoch_current") {
    const branch = initial.branch;
    const states = manifest.states[branch];
    const firstTarget = initial.kind === "empty" || initial.kind === "exact_legacy_complete"
      ? 0 : initial.phaseIndex + 1;
    for (let phaseIndex = firstTarget; phaseIndex < states.length; phaseIndex += 1) {
      const before = phaseIndex === 0 ? initial.projection : states[phaseIndex - 1];
      const after = states[phaseIndex];
      const file = transitionFile(manifest, initial, phaseIndex);
      const { relativeDirectory } = migrationDirectory(manifest, file);
      plan.transitions.push({
        branch,
        phaseIndex,
        phaseName: manifest.receiptProjections[branch][phaseIndex].phaseName,
        migration: { ...file, relativeDirectory },
        before: {
          schemaSha256: before.schemaSha256,
          ledgerSha256: before.ledgerSha256,
          receiptProjectionSha256: before.receiptProjectionSha256,
          triggerInventorySha256: before.triggerInventorySha256 ?? before.triggerInventory?.sha256,
        },
        after: {
          schemaSha256: after.schemaSha256,
          ledgerSha256: after.ledgerSha256,
          receiptProjectionSha256: after.receiptProjectionSha256,
          triggerInventorySha256: after.triggerInventorySha256,
        },
      });
    }
  }
  return { ...plan, planDigest: sha256Canonical(planPayload(plan)) };
}

export function migrationAbsolutePath(transition) {
  const root = path.resolve(process.cwd(), transition.migration.relativeDirectory);
  if (!root.startsWith(`${MIGRATION_ROOT}${path.sep}`)) {
    throw new Error("Migration escaped the fixed migrations directory.");
  }
  const target = path.resolve(root, transition.migration.name);
  if (path.dirname(target) !== root) throw new Error("Migration escaped the fixed epoch directory.");
  return target;
}

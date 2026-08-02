import fs from "node:fs";
import {
  canonicalJson,
  receiptProjectionDigest,
  sha256Bytes,
  sha256Canonical,
  withReceiptContractHash,
} from "./canonical.mjs";
import {
  classifyMigrationState,
  migrationAbsolutePath,
} from "./planner.mjs";

function planDigest(plan) {
  const payload = { ...plan };
  delete payload.planDigest;
  return sha256Canonical(payload);
}

function fourHashes(projection) {
  return {
    schemaSha256: projection.schemaSha256,
    ledgerSha256: projection.ledgerSha256,
    receiptProjectionSha256: projection.receiptProjectionSha256,
    triggerInventorySha256: projection.triggerInventory?.sha256 ?? projection.triggerInventorySha256,
  };
}

function equalHashes(left, right) {
  return Object.keys(left).every((key) => left[key] === right[key]);
}

function receiptForTransition(manifest, transition, receipts, appliedAt) {
  const manifestReceipt = manifest.receiptProjections[transition.branch][transition.phaseIndex];
  const receiptManifestDigest = manifestReceipt.epochId === manifest.epochId
    ? manifest.manifestDigest
    : manifestReceipt.epochId === manifest.previousEpoch?.epochId
      ? manifest.previousEpoch.manifestDigest
      : null;
  if (!receiptManifestDigest) throw new Error("Receipt epoch is outside the sealed manifest chain.");
  const receipt = withReceiptContractHash({
    ...manifestReceipt,
    manifestDigest: receiptManifestDigest,
    previousContractHash: receipts.at(-1)?.stateContractHash ?? receipts.at(-1)?.state_contract_hash ?? null,
  });
  const projected = receiptProjectionDigest([...receipts, receipt]);
  if (projected !== transition.after.receiptProjectionSha256) {
    throw new Error("Planned receipt projection does not match the manifest state.");
  }
  return { receipt, appliedAt };
}

function transitionIndexForState(plan, state) {
  if (equalHashes(fourHashes(state.projection), plan.transitions[0]?.before ?? {})) return 0;
  for (let index = 0; index < plan.transitions.length; index += 1) {
    if (equalHashes(fourHashes(state.projection), plan.transitions[index].after)) return index + 1;
  }
  return -1;
}

export async function applyMigrationPlan({
  adapter,
  manifest,
  plan,
  approvePlan,
  backup,
  resume = false,
  now = new Date().toISOString(),
}) {
  if (!approvePlan || approvePlan !== plan.planDigest || planDigest(plan) !== plan.planDigest) {
    throw new Error("Exact --approve-plan digest is required.");
  }
  if (plan.blockedReason) throw new Error(`Migration plan is blocked: ${plan.blockedReason}`);
  if (manifest.manifestDigest !== plan.manifestDigest) throw new Error("Manifest identity changed after planning.");
  if (Date.parse(now) > Date.parse(plan.expiresAt)) throw new Error("Migration plan expired.");
  if (!backup || backup.sha256 !== plan.backup.sha256
    || (backup.targetDbIdentifier ?? backup.sourceDbIdentifier) !== plan.dbIdentifier
    || backup.expiresAt !== plan.backup.expiresAt
    || canonicalJson(backup) !== canonicalJson(plan.backup)
    || Date.parse(now) > Date.parse(backup.expiresAt)) {
    throw new Error("Backup identity changed or expired.");
  }
  const snapshot = await adapter.inspect();
  if (snapshot.dbIdentifier !== plan.dbIdentifier) throw new Error("Database identity changed after planning.");
  const current = classifyMigrationState(snapshot, manifest);
  if (current.kind === "partial" || current.kind === "unknown") {
    throw new Error(`Migration state is not writable: ${current.kind}`);
  }
  const start = transitionIndexForState(plan, current);
  if (start < 0 || (!resume && start !== 0)) throw new Error("Current state is not the approved plan prefix.");
  for (let index = start; index < plan.transitions.length; index += 1) {
    const transition = plan.transitions[index];
    const beforeSnapshot = await adapter.inspect();
    const before = classifyMigrationState(beforeSnapshot, manifest);
    if (beforeSnapshot.dbIdentifier !== plan.dbIdentifier
      || !equalHashes(fourHashes(before.projection), transition.before)) {
      throw new Error("Approved transition became stale before execution.");
    }
    const migrationPath = migrationAbsolutePath(transition);
    const bytes = fs.readFileSync(migrationPath);
    if (transition.migration.bytesSha256 !== sha256Bytes(bytes)) {
      throw new Error("Migration source changed after planning.");
    }
    const { receipt, appliedAt } = receiptForTransition(
      manifest,
      transition,
      before.projection.receipts,
      now,
    );
    await adapter.executeAtomicUnit({
      migrationSql: bytes.toString("utf8"),
      migrationSha256: transition.migration.bytesSha256,
      ledgerName: transition.migration.name,
      receipt,
      appliedAt,
    });
    const afterSnapshot = await adapter.inspect();
    const after = classifyMigrationState(afterSnapshot, manifest);
    if (!equalHashes(fourHashes(after.projection), transition.after)) {
      throw new Error("Committed migration did not reach its exact manifest state.");
    }
  }
  return classifyMigrationState(await adapter.inspect(), manifest);
}

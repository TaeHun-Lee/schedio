import { sha256 } from "../../scripts/migration-epoch/canonical.mjs";
import { applyMigrationPlan } from "../../scripts/migration-epoch/executor.mjs";
import {
  SqliteEpochAdapter,
  inspectSqliteFile,
} from "../../scripts/migration-epoch/inspectors.mjs";
import {
  createMigrationPlan,
  loadAndVerifyManifest,
} from "../../scripts/migration-epoch/planner.mjs";

export async function createEpochCurrentDatabase(databasePath, dbIdentifier) {
  const manifest = loadAndVerifyManifest();
  const snapshot = inspectSqliteFile(databasePath, dbIdentifier);
  const issuedAt = new Date();
  const backup = {
    contractVersion: "schedio-ephemeral-empty-backup-v1",
    sourceDbIdentifier: snapshot.dbIdentifier,
    sha256: sha256(Buffer.alloc(0)),
    bytes: 0,
    createdAt: issuedAt.toISOString(),
    expiresAt: new Date(issuedAt.getTime() + 60 * 60 * 1_000).toISOString(),
  };
  const plan = createMigrationPlan(snapshot, manifest, {
    backup,
    issuedAt: issuedAt.toISOString(),
    expiresAt: new Date(issuedAt.getTime() + 30 * 60 * 1_000).toISOString(),
  });
  if (plan.initialState.kind !== "empty") {
    throw new Error(`Pack integration fixture must start empty, got ${plan.initialState.kind}.`);
  }
  const migrated = await applyMigrationPlan({
    adapter: new SqliteEpochAdapter(databasePath, snapshot.dbIdentifier),
    manifest,
    plan,
    approvePlan: plan.planDigest,
    backup,
  });
  if (migrated.kind !== "epoch_current") {
    throw new Error(`Pack integration fixture must reach epoch_current, got ${migrated.kind}.`);
  }
  return migrated;
}

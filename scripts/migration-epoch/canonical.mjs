import { createHash } from "node:crypto";

export const MANIFEST_SELF_TOKEN = "schedio-manifest-self-v1";
export const MANIFEST_PROJECTION_TOKEN = MANIFEST_SELF_TOKEN;
export const MANIFEST_CONTRACT_VERSION = "schedio-migration-manifest-v1";
export const RECEIPT_PROJECTION_CONTRACT_VERSION = "schedio-migration-receipt-projection-v1";
export const PROJECTION_CONTRACT_VERSION = RECEIPT_PROJECTION_CONTRACT_VERSION;
export const TOOL_CONTRACT_VERSION = "schedio-migration-planner-v1";
export const PLANNER_CONTRACT_VERSION = TOOL_CONTRACT_VERSION;

export function canonicalJson(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Canonical JSON rejects non-finite numbers.");
    return JSON.stringify(Object.is(value, -0) ? 0 : value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  throw new TypeError(`Unsupported canonical JSON value: ${typeof value}`);
}

export function sha256Bytes(value) {
  return createHash("sha256").update(value).digest("hex");
}

export const sha256 = sha256Bytes;

export function sha256Ref(value) {
  return `sha256:${sha256Bytes(value)}`;
}

export function sha256Canonical(value) {
  return sha256Bytes(Buffer.from(canonicalJson(value), "utf8"));
}

export function manifestPayload(manifest) {
  const payload = { ...manifest };
  delete payload.manifestDigest;
  return payload;
}

export function manifestDigest(manifest) {
  return `sha256:${sha256Canonical(manifestPayload(manifest))}`;
}

export function orderedNamesDigest(names) {
  return sha256Canonical(names);
}

export const orderedLedgerDigest = orderedNamesDigest;

export function orderedFileDigest(entries) {
  return sha256Bytes(entries.map(({ name, bytesSha256 }) => (
    `${name}\0${bytesSha256.toLowerCase()}\n`
  )).join(""));
}

export function stableReceiptProjection(receipt, { tokenizedManifest = false } = {}) {
  return {
    epochId: receipt.epochId,
    branch: receipt.branch,
    phaseIndex: receipt.phaseIndex,
    phaseName: receipt.phaseName,
    manifestDigest: tokenizedManifest ? MANIFEST_SELF_TOKEN : receipt.manifestDigest,
    sourceKind: receipt.sourceKind,
    sourceSchemaDigest: receipt.sourceSchemaDigest,
    stateSchemaDigest: receipt.stateSchemaDigest,
    stateLedgerDigest: receipt.stateLedgerDigest,
    previousContractHash: receipt.previousContractHash ?? null,
    toolContractVersion: receipt.toolContractVersion,
  };
}

export function stableReceiptBase(receipt) {
  return stableReceiptProjection(receipt, { tokenizedManifest: true });
}

export function receiptContractHash(receipt) {
  return sha256Canonical(stableReceiptBase(receipt));
}

export function sealReceipt(receipt) {
  const stable = stableReceiptBase(receipt);
  return { ...stable, stateContractHash: sha256Canonical(stable) };
}

export function receiptProjectionDigest(receipts) {
  return sha256Canonical(receipts.map(sealReceipt));
}

export function withReceiptContractHash(receipt) {
  return { ...receipt, stateContractHash: receiptContractHash(receipt) };
}

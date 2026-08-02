import type { RunTrigger } from "../types/automation.ts";
import {
  isEvidenceAdapterVersion,
  isEvidenceIdentifier,
} from "./evidenceIdentity.ts";

export const PRE_SNAPSHOT_FAILURE_EVENT_TYPE = "execution_pre_snapshot_failed";
export const PRE_SNAPSHOT_FAILURE_CONTRACT_VERSION = "schedio-pre-snapshot-failure-v1";

export type PreSnapshotFailureStage =
  | "prepare_pinned_execution"
  | "collect_execution_context";

export interface SafeEvidenceFailureIdentity {
  adapterId?: string;
  adapterVersion?: string;
  requirementId?: string;
}

export interface PreSnapshotFailureMetadata {
  contractVersion: typeof PRE_SNAPSHOT_FAILURE_CONTRACT_VERSION;
  stage: PreSnapshotFailureStage;
  triggerType: RunTrigger;
  triggerDefinitionId?: string;
  triggerVersionId?: string;
  scheduledFor?: string;
  errorCode: string;
  retryable: boolean;
  adapterId?: string;
  adapterVersion?: string;
  requirementId?: string;
}

const SAFE_TRIGGER_IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/u;
const SAFE_ERROR_CODE = /^[A-Z][A-Z0-9_]{0,119}$/u;

function safeTriggerIdentifier(value: string | undefined) {
  return value && SAFE_TRIGGER_IDENTIFIER.test(value) ? value : undefined;
}

function safeScheduledFor(value: string | undefined) {
  if (!value || value.length > 80) return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

export function projectPreSnapshotFailureMetadata(input: {
  stage: PreSnapshotFailureStage;
  triggerType: RunTrigger;
  triggerDefinitionId?: string;
  triggerVersionId?: string;
  scheduledFor?: string;
  errorCode: string;
  retryable: boolean;
  evidenceIdentity?: SafeEvidenceFailureIdentity;
}): PreSnapshotFailureMetadata {
  const triggerDefinitionId = safeTriggerIdentifier(input.triggerDefinitionId);
  const triggerVersionId = safeTriggerIdentifier(input.triggerVersionId);
  const scheduledFor = safeScheduledFor(input.scheduledFor);
  const adapterId = isEvidenceIdentifier(input.evidenceIdentity?.adapterId)
    ? input.evidenceIdentity.adapterId
    : undefined;
  const adapterVersion = isEvidenceAdapterVersion(input.evidenceIdentity?.adapterVersion)
    ? input.evidenceIdentity.adapterVersion
    : undefined;
  const requirementId = isEvidenceIdentifier(input.evidenceIdentity?.requirementId)
    ? input.evidenceIdentity.requirementId
    : undefined;
  return {
    contractVersion: PRE_SNAPSHOT_FAILURE_CONTRACT_VERSION,
    stage: input.stage,
    triggerType: input.triggerType,
    ...(triggerDefinitionId ? { triggerDefinitionId } : {}),
    ...(triggerVersionId ? { triggerVersionId } : {}),
    ...(scheduledFor ? { scheduledFor } : {}),
    errorCode: SAFE_ERROR_CODE.test(input.errorCode) ? input.errorCode : "INTERNAL_ERROR",
    retryable: input.retryable,
    ...(adapterId ? { adapterId } : {}),
    ...(adapterVersion ? { adapterVersion } : {}),
    ...(requirementId ? { requirementId } : {}),
  };
}

export async function withPreSnapshotFailureObservation<T>(input: {
  operation: () => Promise<T>;
  describeFailure: (error: unknown) => Pick<
    Parameters<typeof projectPreSnapshotFailureMetadata>[0],
    "errorCode" | "retryable" | "evidenceIdentity"
  >;
  context: Pick<
    Parameters<typeof projectPreSnapshotFailureMetadata>[0],
    | "stage"
    | "triggerType"
    | "triggerDefinitionId"
    | "triggerVersionId"
    | "scheduledFor"
  >;
  observe: (metadata: PreSnapshotFailureMetadata) => Promise<void>;
  onObservationFailure?: (error: unknown) => void | Promise<void>;
}): Promise<T> {
  try {
    return await input.operation();
  } catch (error) {
    const metadata = projectPreSnapshotFailureMetadata({
      ...input.context,
      ...input.describeFailure(error),
    });
    try {
      await input.observe(metadata);
    } catch (observationError) {
      try {
        await input.onObservationFailure?.(observationError);
      } catch {
        // Observability must never replace the execution failure it describes.
      }
    }
    throw error;
  }
}

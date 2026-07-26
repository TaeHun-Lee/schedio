import type { JsonValue, MemoryMutationProposal } from "./domain";

export interface ApprovalInboxItem {
  automationId: string;
  automationName: string;
  proposal: MemoryMutationProposal;
}

export type MissedRunPolicy = "skip" | "run_once" | "catch_up";

export interface TriggerDefinition {
  id: string;
  automationId: string;
  triggerType: "schedule" | "event" | "webhook";
  name: string;
  enabled: boolean;
  missedRunPolicy: MissedRunPolicy;
  config: {
    scheduleKind?: "daily" | "weekdays" | "weekly" | "monthly_last_day";
    weekdays?: number[];
    time?: string;
    timezone?: string;
    eventName?: string;
    webhookSecretDigest?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface RunIntent {
  id: string;
  automationId: string;
  triggerDefinitionId?: string;
  triggerType: "schedule" | "event" | "webhook" | "manual" | "replay" | "evaluation";
  scheduledFor?: string;
  idempotencyKey: string;
  status: "pending" | "materialized" | "failed" | "superseded";
  missedRunPolicy: MissedRunPolicy;
  payload: Record<string, string>;
  runId?: string;
  errorCode?: string;
  createdAt: string;
  materializedAt?: string;
}

export interface ReportValidationSummary {
  validatorVersion: string;
  schemaValid: boolean;
  citationCoverage: number;
  claimCount: number;
  citedClaimCount: number;
  missingEvidenceIds: string[];
  staleEvidenceIds: string[];
  warnings: string[];
}

export interface ReplayScenario {
  id: string;
  automationId: string;
  sourceRunId: string;
  resultRunId?: string;
  mode: "same_evidence" | "refresh_evidence";
  name: string;
  variableOverrides: Record<string, string>;
  status: "queued" | "completed" | "failed";
  comparison?: JsonValue;
  createdById: string;
  createdAt: string;
  completedAt?: string;
}

export interface DeliveryTarget {
  id: string;
  automationId: string;
  channel: "in_app" | "webhook" | "email" | "slack" | "notion";
  name: string;
  enabled: boolean;
  config: { url?: string; destination?: string };
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryAttempt {
  id: string;
  targetId: string;
  runId: string;
  status: "pending" | "succeeded" | "retrying" | "failed" | "unsupported";
  attempt: number;
  idempotencyKey: string;
  responseCode?: number;
  errorCode?: string;
  nextAttemptAt?: string;
  createdAt: string;
  completedAt?: string;
}

export interface EvaluationFixture {
  id: string;
  name: string;
  variables: Record<string, string>;
  expected: {
    minimumCitationCoverage?: number;
    schemaMustPass?: boolean;
    maximumLatencyMs?: number;
  };
}

export interface EvaluationSuite {
  id: string;
  automationId: string;
  name: string;
  version: number;
  fixtures: EvaluationFixture[];
  createdById: string;
  createdAt: string;
}

export interface EvaluationRun {
  id: string;
  suiteId: string;
  status: "running" | "completed" | "failed";
  evaluatorVersion: string;
  model: string;
  promptVersion: number;
  results: JsonValue;
  regressionCount: number;
  startedAt: string;
  completedAt?: string;
}

export interface DataLifecycleJob {
  id: string;
  automationId?: string;
  jobType: "automation_export" | "r2_delete";
  status: "pending" | "running" | "succeeded" | "failed";
  resultRef?: string;
  contentHash?: string;
  attempts: number;
  errorCode?: string;
  createdAt: string;
  completedAt?: string;
}

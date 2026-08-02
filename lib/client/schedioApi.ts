import type {
  ApiErrorPayload,
  AutomationErasureConfirmationInput,
  AutomationErasurePreviewInput,
  AutomationErasurePreviewPayload,
  AutomationPreviewInput,
  AutomationPreviewPayload,
  AutomationWorkspacePayload,
  CreateAutomationInput,
  DashboardDateRange,
  DashboardPayload,
  DomainPackDescriptor,
  ExecutionRun,
  FeedbackSubmission,
  MemoryMutationProposal,
  PreviewDomainChangeInput,
  PreviewMemoryMutationInput,
  RunArtifactPayload,
  RunEvidencePayload,
  RunPagePayload,
  UpdateAutomationInput,
} from "@/types/automation";
import type {
  ApprovalInboxItem,
  DataLifecycleJob,
  DeliveryAttempt,
  DeliveryTarget,
  EvaluationFixture,
  EvaluationRun,
  EvaluationSuite,
  CreateTriggerInput,
  ScheduleTriggerMutationPreview,
  ScheduleTriggerPreviewInput,
  TriggerDefinition,
  UpdateTriggerInput,
} from "@/types/platform";
import type { CalendarProviderDescriptor, EvidenceAdapterDescriptor } from "@/types/domain";
import type { AdapterOperationalMetrics } from "@/lib/adapterObservability";

export class ClientApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable: boolean,
    readonly requestId: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ClientApiError";
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      accept: "application/json",
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => undefined) as
      | ApiErrorPayload
      | undefined;
    throw new ClientApiError(
      payload?.error.code ?? "REQUEST_FAILED",
      payload?.error.message ?? "요청을 처리하지 못했습니다.",
      payload?.error.retryable ?? response.status >= 500,
      payload?.error.requestId ?? response.headers.get("x-request-id") ?? "",
      response.status,
    );
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const schedioApi = {
  operationalMetrics() {
    return api<{ adapterMetrics: AdapterOperationalMetrics }>("/api/operations/metrics");
  },
  calendarProviders() {
    return api<{ calendarProviders: CalendarProviderDescriptor[] }>("/api/calendar-providers");
  },
  evidenceAdapters() {
    return api<{ evidenceAdapters: EvidenceAdapterDescriptor[] }>("/api/evidence-adapters");
  },
  domainPacks() {
    return api<{ domainPacks: DomainPackDescriptor[] }>("/api/domain-packs");
  },
  approvals() {
    return api<{ items: ApprovalInboxItem[] }>("/api/approvals");
  },

  triggers(id: string) {
    return api<{ items: TriggerDefinition[] }>(`/api/automations/${id}/triggers`);
  },

  createTrigger(id: string, input: CreateTriggerInput) {
    return api<TriggerDefinition>(`/api/automations/${id}/triggers`, { method: "POST", body: JSON.stringify(input) });
  },

  updateTrigger(id: string, input: UpdateTriggerInput) {
    return api<TriggerDefinition>(`/api/automations/${id}/triggers`, { method: "PATCH", body: JSON.stringify(input) });
  },

  previewScheduleTrigger(id: string, input: ScheduleTriggerPreviewInput) {
    return api<ScheduleTriggerMutationPreview>(`/api/automations/${id}/triggers/preview`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  deliveries(id: string) {
    return api<{ targets: DeliveryTarget[]; attempts: DeliveryAttempt[] }>(`/api/automations/${id}/deliveries`);
  },

  createDelivery(id: string, input: {
    channel: DeliveryTarget["channel"];
    name: string;
    url?: string;
    destination?: string;
  }) {
    return api<DeliveryTarget>(`/api/automations/${id}/deliveries`, { method: "POST", body: JSON.stringify(input) });
  },

  replay(runId: string, input: {
    mode: "same_evidence" | "refresh_evidence";
    name?: string;
    variableOverrides?: Record<string, string>;
  }) {
    return api<{ scenarioId: string; run: ExecutionRun; comparison: Record<string, unknown> }>(`/api/runs/${runId}/replay`, { method: "POST", body: JSON.stringify(input) });
  },

  evaluations(id: string) {
    return api<{ suites: EvaluationSuite[]; runs: EvaluationRun[] }>(`/api/automations/${id}/evaluations`);
  },

  createEvaluationSuite(id: string, input: { name: string; fixtures: EvaluationFixture[] }) {
    return api<EvaluationSuite>(`/api/automations/${id}/evaluations`, { method: "POST", body: JSON.stringify(input) });
  },

  runEvaluationSuite(id: string) {
    return api<{ id: string; status: string; regressionCount: number; results: unknown[] }>(`/api/evaluation-suites/${id}/run`, { method: "POST" });
  },
  dashboard(selectedId: string | undefined, range: DashboardDateRange) {
    const params = new URLSearchParams();
    if (selectedId) params.set("selected", selectedId);
    params.set("from", range.from);
    params.set("to", range.to);
    const query = params.size ? `?${params.toString()}` : "";
    return api<DashboardPayload>(`/api/dashboard${query}`);
  },

  automation(id: string) {
    return api<AutomationWorkspacePayload>(`/api/automations/${id}`);
  },

  previewAutomation(input: AutomationPreviewInput) {
    return api<AutomationPreviewPayload>("/api/automations/preview", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  createAutomation(input: CreateAutomationInput) {
    return api<AutomationWorkspacePayload>("/api/automations", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },

  updateAutomation(id: string, input: UpdateAutomationInput) {
    return api<AutomationWorkspacePayload>(`/api/automations/${id}`, {
      method: "PATCH",
      body: JSON.stringify(input),
    });
  },

  archiveAutomation(id: string, expectedRevision: number) {
    return api<void>(`/api/automations/${id}/archive`, {
      method: "POST",
      body: JSON.stringify({ expectedRevision }),
    });
  },

  previewAutomationErasure(id: string, input: AutomationErasurePreviewInput) {
    return api<AutomationErasurePreviewPayload>(
      `/api/automations/${encodeURIComponent(id)}/erasure/preview`,
      {
        method: "POST",
        body: JSON.stringify(input),
      },
    );
  },

  deleteAutomation(id: string, input: AutomationErasureConfirmationInput) {
    return api<void>(`/api/automations/${id}`, {
      method: "DELETE",
      body: JSON.stringify(input),
    });
  },

  createExportJob(id: string, idempotencyKey: string) {
    return api<DataLifecycleJob>(`/api/automations/${encodeURIComponent(id)}/export`, {
      method: "POST",
      headers: { "idempotency-key": idempotencyKey },
    });
  },

  exportJob(id: string) {
    return api<DataLifecycleJob>(`/api/exports/${encodeURIComponent(id)}`);
  },

  exportDownloadUrl(id: string) {
    return `/api/exports/${encodeURIComponent(id)}/download`;
  },

  createPromptVersion(id: string, input: {
    instruction: string;
    outputInstruction: string;
    changeReason: string;
    expectedRevision: number;
    expectedPromptVersion: number;
  }) {
    return api<AutomationWorkspacePayload>(
      `/api/automations/${id}/prompt-versions`,
      { method: "POST", body: JSON.stringify(input) },
    );
  },

  restorePrompt(id: string, input: {
    version: number;
    expectedRevision: number;
    expectedPromptVersion: number;
  }) {
    return api<AutomationWorkspacePayload>(
      `/api/automations/${id}/prompts/restore`,
      { method: "POST", body: JSON.stringify(input) },
    );
  },

  previewMemoryMutation(id: string, input: PreviewMemoryMutationInput) {
    return api<MemoryMutationProposal>(
      `/api/automations/${id}/memory-mutations/preview`,
      { method: "POST", body: JSON.stringify(input) },
    );
  },

  previewRunFeedback(runId: string, input: FeedbackSubmission) {
    return api<MemoryMutationProposal>(
      `/api/runs/${runId}/feedback/preview`,
      { method: "POST", body: JSON.stringify(input) },
    );
  },

  async approveMemoryMutation(id: string, proposalId: string) {
    const proposal = await api<MemoryMutationProposal>(
      `/api/automations/${id}/memory-mutations/${proposalId}/approve`,
      { method: "POST" },
    );
    const workspace = await api<AutomationWorkspacePayload>(`/api/automations/${id}`);
    return { proposal, workspace };
  },

  rejectMemoryMutation(id: string, proposalId: string) {
    return api<MemoryMutationProposal>(
      `/api/automations/${id}/memory-mutations/${proposalId}/reject`,
      { method: "POST" },
    );
  },

  rebaseMemoryMutation(id: string, proposalId: string) {
    return api<MemoryMutationProposal>(
      `/api/automations/${id}/memory-mutations/${proposalId}/rebase`,
      { method: "POST" },
    );
  },

  supersedeMemoryMutation(id: string, proposalId: string) {
    return api<MemoryMutationProposal>(
      `/api/automations/${id}/memory-mutations/${proposalId}/supersede`,
      { method: "POST" },
    );
  },

  previewMemoryRestore(id: string, input: {
    version: number;
    expectedRevision: number;
    expectedMemoryVersion: number;
    expectedSchemaVersion: number;
  }) {
    return api<MemoryMutationProposal>(
      `/api/automations/${id}/memory/restore/preview`,
      { method: "POST", body: JSON.stringify(input) },
    );
  },

  previewDomainChange(id: string, input: PreviewDomainChangeInput) {
    return api<MemoryMutationProposal>(
      `/api/automations/${id}/domain`,
      { method: "POST", body: JSON.stringify(input) },
    );
  },

  run(id: string, variables: Record<string, string> = {}) {
    return api<ExecutionRun>(`/api/automations/${id}/runs`, {
      method: "POST",
      body: JSON.stringify({ variables }),
    });
  },

  runs(id: string, cursor?: string, limit?: number) {
    const searchParams = new URLSearchParams();
    if (cursor) searchParams.set("cursor", cursor);
    if (limit !== undefined) searchParams.set("limit", String(limit));
    const query = searchParams.size ? `?${searchParams.toString()}` : "";
    return api<RunPagePayload>(`/api/automations/${id}/runs${query}`);
  },

  retry(runId: string) {
    return api<ExecutionRun>(`/api/runs/${runId}/retry`, {
      method: "POST",
    });
  },

  cancel(runId: string) {
    return api<ExecutionRun>(`/api/runs/${runId}/cancel`, {
      method: "POST",
    });
  },

  runDetail(runId: string) {
    return api<ExecutionRun>(`/api/runs/${runId}`);
  },

  artifact(runId: string, includeRaw = false) {
    const query = includeRaw ? "?includeRaw=1" : "";
    return api<RunArtifactPayload>(`/api/runs/${runId}/artifact${query}`);
  },

  evidence(runId: string) {
    return api<RunEvidencePayload>(`/api/runs/${runId}/evidence`);
  },

  attentionAction(
    attentionId: string,
    action: "retry" | "review" | "ignore" | "reconnect",
  ) {
    return api<unknown>(`/api/attention-items/${attentionId}/actions`, {
      method: "POST",
      body: JSON.stringify({ action }),
    });
  },
};

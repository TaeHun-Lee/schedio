import type {
  ApiErrorPayload,
  AutomationPreviewInput,
  AutomationWorkspacePayload,
  CreateAutomationInput,
  DashboardPayload,
  ExecutionRun,
  MemoryStatus,
  RunArtifactPayload,
  UpdateAutomationInput,
} from "@/types/automation";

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
  dashboard(selectedId?: string) {
    const query = selectedId
      ? `?selected=${encodeURIComponent(selectedId)}`
      : "";
    return api<DashboardPayload>(`/api/dashboard${query}`);
  },

  automation(id: string) {
    return api<AutomationWorkspacePayload>(`/api/automations/${id}`);
  },

  previewAutomation(input: AutomationPreviewInput) {
    return api<{
      nextRunAt: string;
      compiledPrompt: string;
      scheduleLabel: string;
    }>("/api/automations/preview", {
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

  deleteAutomation(id: string, input: {
    expectedRevision: number;
    confirmationName: string;
  }) {
    return api<void>(`/api/automations/${id}`, {
      method: "DELETE",
      body: JSON.stringify(input),
    });
  },

  exportUrl(id: string) {
    return `/api/automations/${encodeURIComponent(id)}/export`;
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

  updateMemory(id: string, input: {
    expectedRevision: number;
    expectedMemoryVersion: number;
    memoryItemId?: string;
    subject?: string;
    nextStatus: MemoryStatus;
    nextNote?: string;
    nextPriority?: number;
    runId?: string;
    resultItemId?: string;
    source?: "user" | "result_suggestion";
  }) {
    return api<AutomationWorkspacePayload>(
      `/api/automations/${id}/memory-events`,
      { method: "POST", body: JSON.stringify(input) },
    );
  },

  restoreMemory(id: string, input: {
    version: number;
    expectedRevision: number;
    expectedMemoryVersion: number;
  }) {
    return api<AutomationWorkspacePayload>(
      `/api/automations/${id}/memory/restore`,
      { method: "POST", body: JSON.stringify(input) },
    );
  },

  run(id: string, variables: Record<string, string> = {}) {
    return api<ExecutionRun>(`/api/automations/${id}/runs`, {
      method: "POST",
      body: JSON.stringify({ variables }),
    });
  },

  runs(id: string, cursor?: string) {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
    return api<{ runs: ExecutionRun[]; nextCursor?: string }>(
      `/api/automations/${id}/runs${query}`,
    );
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

  artifact(runId: string) {
    return api<RunArtifactPayload>(`/api/runs/${runId}/artifact`);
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

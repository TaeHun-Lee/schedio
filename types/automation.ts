export type AutomationStatus = "active" | "paused" | "archived";
export type RunStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "review_required"
  | "canceled";

export type MemoryStatus =
  | "tracking"
  | "important"
  | "in_progress"
  | "blocked"
  | "resolved"
  | "ignored";

export interface Automation {
  id: string;
  name: string;
  description: string;
  scheduleLabel: string;
  time: string;
  timezone: string;
  owner: string;
  model: string;
  status: AutomationStatus;
  promptVersion: number;
  memoryVersion: number;
  nextRunAt: string;
}

export interface PromptVersion {
  id: string;
  automationId: string;
  version: number;
  instruction: string;
  outputInstruction: string;
  changeReason?: string;
  previousVersionId?: string;
  createdBy: "user" | "system_proposal";
  createdAt: string;
}

export interface MemoryItem {
  id: string;
  automationId: string;
  subject: string;
  status: MemoryStatus;
  note?: string;
  priority: number;
  sourceRunId?: string;
  updatedBy: "user" | "system";
  updatedAt: string;
}

export interface MemoryEvent {
  id: string;
  automationId: string;
  memoryItemId: string;
  eventType: "create" | "status_change" | "note" | "priority" | "remove" | "restore";
  before?: Partial<MemoryItem>;
  after: Partial<MemoryItem>;
  source: "user" | "result_suggestion" | "system";
  createdAt: string;
}

export interface MemorySnapshot {
  id: string;
  automationId: string;
  version: number;
  items: MemoryItem[];
  createdAt: string;
}

export interface ResultItem {
  id: string;
  subject: string;
  title: string;
  summary: string;
  tone: "neutral" | "positive" | "warning";
  memoryStatus: MemoryStatus;
}

export interface ActionItem {
  id: string;
  title: string;
  description: string;
  priority: "high" | "medium" | "low";
}

export interface SourceItem {
  id: string;
  publisher: string;
  title: string;
  publishedAt: string;
}

export interface MemorySuggestion {
  id: string;
  subject: string;
  recommendedStatus: MemoryStatus;
  rationale: string;
}

export interface StructuredResult {
  headline: string;
  executiveSummary: string;
  changes: ResultItem[];
  findings: ResultItem[];
  actionItems: ActionItem[];
  sources: SourceItem[];
  nextRunSuggestions: MemorySuggestion[];
  detail: string;
}

export interface ResultArtifact {
  id: string;
  runId: string;
  rawOutput: string;
  structuredResult: StructuredResult;
  rendererVersion: string;
  createdAt: string;
}

export interface ExecutionRun {
  id: string;
  automationId: string;
  trigger: "scheduled" | "manual" | "retry";
  status: RunStatus;
  promptVersion: number;
  memoryVersion: number;
  parentRunId?: string;
  idempotencyKey: string;
  scheduledFor?: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  provider?: "openai" | "simulator";
  model?: string;
  artifact?: ResultArtifact;
  errorCode?: string;
  errorMessage?: string;
}

export interface PendingMemoryUpdate {
  resultItemId: string;
  memoryItemId: string;
  subject: string;
  previousStatus: MemoryStatus;
  nextStatus: MemoryStatus;
  previousNote?: string;
  nextNote?: string;
  promptImpact: string;
}

export interface UserUpdate {
  id: string;
  automationId: string;
  runId: string;
  resultItemId: string;
  action: "track" | "prioritize" | "resolve" | "block" | "ignore" | "note";
  memoryEventId: string;
  createdAt: string;
}

export interface AutomationWorkspacePayload {
  automation: Automation;
  promptVersion: PromptVersion;
  promptVersions: PromptVersion[];
  memoryItems: MemoryItem[];
  memorySnapshots: MemorySnapshot[];
  runs: ExecutionRun[];
  memoryEvents: MemoryEvent[];
  userUpdates: UserUpdate[];
  compiledPrompt: string;
}

export interface ScheduleItem {
  id: string;
  automationId: string;
  name: string;
  scheduleLabel: string;
  nextRunAt: string;
  status: AutomationStatus;
  createdAt: string;
}

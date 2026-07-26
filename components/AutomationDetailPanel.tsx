"use client";

import {
  Archive,
  Ban,
  Bot,
  Brain,
  Download,
  FileClock,
  FileText,
  LoaderCircle,
  RotateCcw,
  Save,
  Settings2,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { createMemoryUpdatePreview } from "@/lib/promptCompiler";
import { validateJsonSchema, validateSchemaDefinition } from "@/lib/memoryKernel";
import {
  ClientApiError,
  schedioApi,
} from "@/lib/client/schedioApi";
import type {
  AutomationWorkspacePayload,
  JsonSchema,
  JsonValue,
  MemoryMutationOperation,
  MemoryMutationProposal,
  MemoryStatus,
  PendingMemoryUpdate,
  PreviewDomainChangeInput,
  ResultItem,
  RunStatus,
} from "@/types/automation";
import type { ScheduleItem } from "@/types/schedule";
import { ResultWorkspace } from "./ResultWorkspace";
import { AutomationLab } from "./AutomationLab";

type DetailTab = "result" | "memory" | "prompt" | "runs" | "lab";

interface AutomationDetailPanelProps {
  workspace: AutomationWorkspacePayload;
  schedule: ScheduleItem;
  onWorkspaceChange: (workspace: AutomationWorkspacePayload) => void;
  onRefresh: () => Promise<void>;
  onArchived: () => Promise<void>;
  onMessage: (message: string, tone?: "success" | "error") => void;
}

const memoryStatuses: Array<{ value: MemoryStatus; label: string }> = [
  { value: "tracking", label: "계속 추적" },
  { value: "important", label: "중요" },
  { value: "in_progress", label: "진행 중" },
  { value: "blocked", label: "차단됨" },
  { value: "resolved", label: "완료" },
  { value: "ignored", label: "제외" },
];

const runStatusLabels: Record<RunStatus, string> = {
  queued: "대기 중",
  running: "실행 중",
  succeeded: "성공",
  failed: "실패",
  review_required: "검토 필요",
  canceled: "취소됨",
};

function actionErrorMessage(error: unknown) {
  if (error instanceof ClientApiError && error.code === "VERSION_CONFLICT") {
    return "다른 화면의 변경이 먼저 저장되었습니다. 최신 상태를 다시 불러왔습니다.";
  }
  return error instanceof Error ? error.message : "작업을 완료하지 못했습니다.";
}

export function AutomationDetailPanel({
  workspace,
  schedule,
  onWorkspaceChange,
  onRefresh,
  onArchived,
  onMessage,
}: AutomationDetailPanelProps) {
  const [tab, setTab] = useState<DetailTab>("result");
  const [busy, setBusy] = useState("");
  const [pendingUpdate, setPendingUpdate] = useState<PendingMemoryUpdate | null>(null);
  const [pendingKernelProposal, setPendingKernelProposal] = useState<MemoryMutationProposal | null>(null);
  const [rawOutput, setRawOutput] = useState<string>();
  const [rawLoading, setRawLoading] = useState(false);
  const { automation } = workspace;
  const selectedRun = workspace.runs[0];
  const resultRun = selectedRun?.artifact
    ? selectedRun
    : workspace.runs.find((run) => run.artifact);

  async function execute<T>(
    key: string,
    operation: () => Promise<T>,
    successMessage?: string,
  ): Promise<T | undefined> {
    setBusy(key);
    try {
      const result = await operation();
      if (successMessage) onMessage(successMessage);
      return result;
    } catch (error) {
      onMessage(actionErrorMessage(error), "error");
      if (error instanceof ClientApiError && error.code === "VERSION_CONFLICT") {
        await onRefresh();
      }
      return undefined;
    } finally {
      setBusy("");
    }
  }

  async function requestAsyncExport() {
    setBusy("automation-export");
    try {
      const created = await schedioApi.createExportJob(automation.id, crypto.randomUUID());
      onMessage("백그라운드 내보내기를 시작했습니다.");
      for (let attempt = 0; attempt < 35; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 2_000));
        const job = await schedioApi.exportJob(created.id);
        if (job.status === "succeeded") {
          window.location.assign(schedioApi.exportDownloadUrl(job.id));
          onMessage("내보내기 파일을 준비했습니다.");
          return;
        }
        if (job.status === "failed") throw new Error(`내보내기 실패: ${job.errorCode ?? "EXPORT_FAILED"}`);
      }
      throw new Error("내보내기가 계속 처리 중입니다. 잠시 후 다시 확인하세요.");
    } catch (error) {
      onMessage(actionErrorMessage(error), "error");
    } finally {
      setBusy("");
    }
  }

  function proposeUpdate(item: ResultItem, nextStatus: MemoryStatus) {
    const memoryItem = workspace.memoryItems.find(
      (memory) => memory.id === item.memoryRecordId,
    ) ?? workspace.memoryItems.find((memory) => memory.subject === item.subject);
    if (!memoryItem) {
      setTab("memory");
      onMessage("연결된 메모리가 없습니다. 먼저 메모리 탭에서 추적 항목을 추가해 주세요.", "error");
      return;
    }
    setPendingUpdate({
      ...createMemoryUpdatePreview({
        resultItemId: item.id,
        memoryItem,
        nextStatus,
      }),
      expectedMemoryVersion: automation.memoryVersion,
    });
  }

  async function previewPendingUpdate() {
    if (!pendingUpdate || !resultRun) return;
    const proposal = await execute(
      "feedback-preview",
      () => schedioApi.previewRunFeedback(resultRun.id, {
        mode: "status_note",
        targetRecordId: pendingUpdate.memoryItemId,
        managementState: pendingUpdate.nextStatus,
        managementNote: pendingUpdate.nextNote,
        resultItemId: pendingUpdate.resultItemId,
      }),
      "서버가 변경 영향을 검증했습니다. 승인 전에는 메모리가 바뀌지 않습니다.",
    );
    if (proposal) setPendingKernelProposal(proposal);
  }

  async function previewFreeTextFeedback(text: string) {
    if (!resultRun) return false;
    const proposal = await execute(
      "feedback-preview",
      () => schedioApi.previewRunFeedback(resultRun.id, {
        mode: "free_text",
        text,
      }),
      "자유형 피드백의 서버 미리보기를 만들었습니다.",
    );
    if (proposal) setPendingKernelProposal(proposal);
    return Boolean(proposal);
  }

  async function approvePendingProposal(proposalId: string) {
    const result = await execute(
      `memory-approve-${proposalId}`,
      () => schedioApi.approveMemoryMutation(automation.id, proposalId),
      "승인한 변경을 새 메모리 버전으로 반영했습니다.",
    );
    if (result) {
      onWorkspaceChange(result.workspace);
      setPendingKernelProposal(null);
      setPendingUpdate(null);
    }
  }

  async function rejectPendingProposal(proposalId: string) {
    const result = await execute(
      `memory-reject-${proposalId}`,
      () => schedioApi.rejectMemoryMutation(automation.id, proposalId),
      "변경 제안을 거절했습니다.",
    );
    if (result) {
      setPendingKernelProposal(null);
      setPendingUpdate(null);
      await onRefresh();
    }
  }

  async function loadRaw() {
    const resultRun = selectedRun?.artifact
      ? selectedRun
      : workspace.runs.find((run) => run.artifact);
    if (!resultRun || rawLoading || rawOutput) return;
    setRawLoading(true);
    try {
      const artifact = await schedioApi.artifact(resultRun.id);
      setRawOutput(artifact.rawOutput ?? "보관된 원본 출력이 없습니다.");
    } catch (error) {
      onMessage(actionErrorMessage(error), "error");
    } finally {
      setRawLoading(false);
    }
  }

  const tabs: Array<{ id: DetailTab; label: string; icon: typeof FileText }> = [
    { id: "result", label: "결과", icon: FileText },
    { id: "memory", label: "메모리", icon: Brain },
    { id: "prompt", label: "프롬프트", icon: Bot },
    { id: "runs", label: "실행 이력", icon: FileClock },
    { id: "lab", label: "Automation Lab", icon: Settings2 },
  ];

  return (
    <section className="panel automation-detail-shell" aria-label={`${automation.name} 상세`}>
      <div className="automation-command-bar">
        <div>
          <span>{automation.scheduleLabel} · {automation.timezone}</span>
          <strong>{automation.name}</strong>
        </div>
        <details className="automation-settings">
          <summary><Settings2 size={15} aria-hidden="true" /> 자동화 설정</summary>
          <AutomationSettingsForm
            key={automation.revision}
            workspace={workspace}
            busy={busy}
            onExport={requestAsyncExport}
            onSave={async (input) => {
              const next = await execute(
                "automation-save",
                () => schedioApi.updateAutomation(automation.id, input),
                "자동화 설정을 저장했습니다.",
              );
              if (next) onWorkspaceChange(next);
            }}
            onArchive={async () => {
              const result = await execute(
                "automation-archive",
                async () => {
                  await schedioApi.archiveAutomation(automation.id, automation.revision);
                  return true;
                },
              );
              if (result !== undefined) {
                await onArchived();
              }
            }}
            onDelete={async (confirmationName) => {
              const deleted = await execute(
                "automation-delete",
                async () => {
                  await schedioApi.archiveAutomation(
                    automation.id,
                    automation.revision,
                  );
                  await schedioApi.deleteAutomation(automation.id, {
                    expectedRevision: automation.revision + 1,
                    confirmationName,
                  });
                  return true;
                },
              );
              if (deleted) {
                await onArchived();
                onMessage("자동화와 연결된 데이터를 영구 삭제했습니다.");
              }
            }}
          />
        </details>
      </div>

      <div className="detail-tabs" role="tablist" aria-label="자동화 상세 보기">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            id={`detail-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-controls={`detail-panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            className={tab === id ? "active" : ""}
            onClick={() => setTab(id)}
            onKeyDown={(event) => {
              const currentIndex = tabs.findIndex((item) => item.id === id);
              const nextIndex = event.key === "ArrowRight"
                ? (currentIndex + 1) % tabs.length
                : event.key === "ArrowLeft"
                  ? (currentIndex - 1 + tabs.length) % tabs.length
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? tabs.length - 1
                      : -1;
              if (nextIndex < 0) return;
              event.preventDefault();
              const nextTab = tabs[nextIndex].id;
              setTab(nextTab);
              document.getElementById(`detail-tab-${nextTab}`)?.focus();
            }}
          >
            <Icon size={15} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>

      <div id={`detail-panel-${tab}`} role="tabpanel" aria-labelledby={`detail-tab-${tab}`}>
        {tab === "result" ? (
          <ResultWorkspace
            schedule={schedule}
            automation={automation}
            run={selectedRun}
            runs={workspace.runs}
            memoryItems={workspace.memoryItems}
            memorySnapshots={workspace.memorySnapshots}
            memoryEvents={workspace.memoryEvents}
            promptVersions={workspace.promptVersions}
            promptPreview={workspace.compiledPrompt}
            pendingUpdate={pendingUpdate}
            pendingProposal={pendingKernelProposal}
            memoryMutationProposals={workspace.memoryMutationProposals}
            isRunning={busy === "run" || selectedRun?.status === "running"}
            isSavingMemory={busy === "feedback-preview" || busy.startsWith("memory-approve") || busy.startsWith("memory-reject")}
            isRestoringMemory={busy.startsWith("memory-restore")}
            onRun={async () => {
              const run = await execute(
                "run",
                () => schedioApi.run(automation.id),
                "실행 요청을 영속 큐에 등록했습니다.",
              );
              if (run) {
                setRawOutput(undefined);
                await onRefresh();
              }
            }}
            onProposeUpdate={proposeUpdate}
            onPendingNoteChange={(note) => {
              if (pendingUpdate) setPendingUpdate({ ...pendingUpdate, nextNote: note });
            }}
            onPreviewPendingUpdate={previewPendingUpdate}
            onPreviewFreeTextFeedback={previewFreeTextFeedback}
            onReviewProposal={setPendingKernelProposal}
            onApprovePendingProposal={approvePendingProposal}
            onRejectPendingProposal={rejectPendingProposal}
            onCancelPendingUpdate={() => setPendingUpdate(null)}
            onRestoreMemory={async (version) => {
              const proposal = await execute(
                `memory-restore-preview-${version}`,
                () => schedioApi.previewMemoryRestore(automation.id, {
                  version,
                  expectedRevision: automation.revision,
                  expectedMemoryVersion: automation.memoryVersion,
                  expectedSchemaVersion: automation.memorySchemaVersion,
                }),
                `Memory v${version} 복원 영향을 준비했습니다. 메모리 탭에서 승인해 주세요.`,
              );
              if (proposal) {
                setPendingKernelProposal(proposal);
                setTab("memory");
              }
            }}
            rawOutput={rawOutput}
            isRawLoading={rawLoading}
            onLoadRaw={loadRaw}
          />
        ) : null}

        {tab === "memory" ? (
          <MemoryTab
            workspace={workspace}
            busy={busy}
            pendingProposal={pendingKernelProposal}
            onPreview={async (operations) => {
              const proposal = await execute(
                "memory-preview",
                () => schedioApi.previewMemoryMutation(automation.id, {
                  expectedRevision: automation.revision,
                  expectedMemoryVersion: automation.memoryVersion,
                  expectedSchemaVersion: automation.memorySchemaVersion,
                  operations,
                }),
                "변경 영향을 준비했습니다. 내용을 확인한 뒤 승인해 주세요.",
              );
              if (proposal) setPendingKernelProposal(proposal);
              return Boolean(proposal);
            }}
            onPreviewDomain={async (input) => {
              const proposal = await execute(
                "domain-preview",
                () => schedioApi.previewDomainChange(automation.id, {
                  ...input,
                  expectedRevision: automation.revision,
                  expectedMemoryVersion: automation.memoryVersion,
                  expectedSchemaVersion: automation.memorySchemaVersion,
                }),
                "도메인·스키마 변경 영향을 준비했습니다.",
              );
              if (proposal) setPendingKernelProposal(proposal);
              return Boolean(proposal);
            }}
            onApprove={async (proposalId) => {
              await approvePendingProposal(proposalId);
            }}
            onReject={async (proposalId) => {
              await rejectPendingProposal(proposalId);
            }}
            onRestore={async (version) => {
              const proposal = await execute(
                `memory-restore-preview-${version}`,
                () => schedioApi.previewMemoryRestore(automation.id, {
                  version,
                  expectedRevision: automation.revision,
                  expectedMemoryVersion: automation.memoryVersion,
                  expectedSchemaVersion: automation.memorySchemaVersion,
                }),
                `Memory v${version} 복원 영향을 준비했습니다.`,
              );
              if (proposal) setPendingKernelProposal(proposal);
            }}
          />
        ) : null}

        {tab === "prompt" ? (
          <PromptTab
            key={`${automation.id}-${automation.promptVersion}`}
            workspace={workspace}
            busy={busy}
            onSave={async (input) => {
              const next = await execute(
                "prompt-save",
                () => schedioApi.createPromptVersion(automation.id, {
                  ...input,
                  expectedRevision: automation.revision,
                  expectedPromptVersion: automation.promptVersion,
                }),
                "새 프롬프트 버전을 저장했습니다.",
              );
              if (next) onWorkspaceChange(next);
            }}
            onRestore={async (version) => {
              const next = await execute(
                `prompt-restore-${version}`,
                () => schedioApi.restorePrompt(automation.id, {
                  version,
                  expectedRevision: automation.revision,
                  expectedPromptVersion: automation.promptVersion,
                }),
                `Prompt v${version}의 내용을 새 버전으로 복원했습니다.`,
              );
              if (next) onWorkspaceChange(next);
            }}
          />
        ) : null}

        {tab === "runs" ? (
          <RunHistoryTab
            key={`${automation.id}-${workspace.runs[0]?.id ?? "empty"}`}
            workspace={workspace}
            busy={busy}
            onLoadError={(error: unknown) => onMessage(actionErrorMessage(error), "error")}
            onRetry={async (runId) => {
              const run = await execute(
                `retry-${runId}`,
                () => schedioApi.retry(runId),
                "같은 실행 경로로 재실행을 등록했습니다.",
              );
              if (run) await onRefresh();
            }}
            onCancel={async (runId) => {
              const run = await execute(
                `cancel-${runId}`,
                () => schedioApi.cancel(runId),
                "실행 취소를 요청했습니다.",
              );
              if (run) await onRefresh();
            }}
          />
        ) : null}
        {tab === "lab" ? (
          <AutomationLab workspace={workspace} onRefresh={onRefresh} onMessage={onMessage} />
        ) : null}
      </div>
    </section>
  );
}

function AutomationSettingsForm({
  workspace,
  busy,
  onSave,
  onExport,
  onArchive,
  onDelete,
}: {
  workspace: AutomationWorkspacePayload;
  busy: string;
  onSave: (input: Parameters<typeof schedioApi.updateAutomation>[1]) => Promise<void>;
  onExport: () => Promise<void>;
  onArchive: () => Promise<void>;
  onDelete: (confirmationName: string) => Promise<void>;
}) {
  const { automation } = workspace;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const scheduleKind = String(data.get("scheduleKind")) as typeof automation.scheduleKind;
    const selectedWeekdays = data.getAll("weekdays")
      .map(Number)
      .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
    await onSave({
      expectedRevision: automation.revision,
      name: String(data.get("name") ?? ""),
      description: String(data.get("description") ?? ""),
      scheduleKind,
      weekdays: scheduleKind === "weekly"
        ? selectedWeekdays
        : scheduleKind === "weekdays"
          ? [1, 2, 3, 4, 5]
          : [],
      time: String(data.get("time") ?? ""),
      timezone: String(data.get("timezone") ?? ""),
      holidayPolicy: automation.holidayPolicy,
      holidays: automation.holidays,
      model: String(data.get("model") ?? ""),
      outputTemplate: automation.outputTemplate,
      status: String(data.get("status")) as "active" | "paused",
    });
  }

  return (
    <form className="automation-settings-popover" onSubmit={submit}>
      <label><span>이름</span><input name="name" defaultValue={automation.name} required /></label>
      <label><span>목적</span><textarea name="description" defaultValue={automation.description} /></label>
      <div className="form-row">
        <label>
          <span>반복 규칙</span>
          <select name="scheduleKind" defaultValue={automation.scheduleKind}>
            <option value="daily">매일</option>
            <option value="weekdays">평일</option>
            <option value="weekly">매주 지정 요일</option>
            <option value="monthly_last_day">매월 말일</option>
          </select>
        </label>
        <label><span>실행 시간</span><input name="time" type="time" defaultValue={automation.time} /></label>
      </div>
      <div className="form-row">
        <fieldset className="weekday-checkboxes">
          <legend>주간 실행 요일</legend>
          {[[1, "월"], [2, "화"], [3, "수"], [4, "목"], [5, "금"], [6, "토"], [0, "일"]].map(([day, label]) => (
            <label key={day}><input type="checkbox" name="weekdays" value={day} defaultChecked={automation.weekdays.includes(Number(day))} /> {label}</label>
          ))}
        </fieldset>
        <label>
          <span>시간대</span>
          <input name="timezone" list="schedio-timezones" defaultValue={automation.timezone} required />
          <datalist id="schedio-timezones">
            <option value="Asia/Seoul" />
            <option value="America/New_York" />
            <option value="Europe/London" />
            <option value="UTC" />
          </datalist>
        </label>
      </div>
      <label><span>모델</span><input name="model" defaultValue={automation.model} /></label>
      <label>
        <span>상태</span>
        <select name="status" defaultValue={automation.status === "archived" ? "paused" : automation.status}>
          <option value="active">활성</option>
          <option value="paused">일시 중지</option>
        </select>
      </label>
      <div className="settings-actions">
        <button className="secondary-button" type="button" onClick={() => void onExport()} disabled={Boolean(busy)}>
          {busy === "automation-export" ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}
          안전한 내보내기
        </button>
        <a
          className="secondary-button"
          href={schedioApi.exportUrl(automation.id)}
          download
        >
          즉시 JSON
        </a>
        <button className="secondary-button danger-button" type="button" onClick={() => void onArchive()} disabled={Boolean(busy)}>
          <Archive size={14} aria-hidden="true" /> 보관
        </button>
        <button className="primary-button" type="submit" disabled={Boolean(busy)}>
          {busy === "automation-save"
            ? <LoaderCircle className="spin" size={14} aria-hidden="true" />
            : <Save size={14} aria-hidden="true" />}
          저장
        </button>
      </div>
      <fieldset className="delete-automation-fieldset">
        <legend>영구 삭제</legend>
        <p>먼저 JSON 내보내기를 권장합니다. 삭제하면 모든 실행·결과·메모리 이력이 제거됩니다.</p>
        <input
          name="deleteConfirmation"
          placeholder={`확인을 위해 “${automation.name}” 입력`}
          aria-label="영구 삭제 확인용 자동화 이름"
        />
        <button
          className="secondary-button danger-button"
          type="button"
          disabled={Boolean(busy)}
          onClick={(event) => {
            const form = event.currentTarget.form;
            const confirmation = form?.elements.namedItem("deleteConfirmation");
            if (confirmation instanceof HTMLInputElement) {
              void onDelete(confirmation.value);
            }
          }}
        >
          영구 삭제
        </button>
      </fieldset>
    </form>
  );
}

function parseFlexibleJson(value: string): JsonValue {
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    return JSON.parse(trimmed) as JsonValue;
  } catch {
    return trimmed;
  }
}

function parseOptionalSchema(value: string) {
  if (!value.trim()) return undefined;
  const parsed = JSON.parse(value) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("JSON Schema는 객체여야 합니다.");
  }
  return parsed as JsonSchema;
}

function inferJsonSchema(value: JsonValue): JsonSchema {
  if (value === null) return { type: "null" };
  if (Array.isArray(value)) return { type: "array", items: value[0] === undefined ? {} : inferJsonSchema(value[0]) };
  if (typeof value === "object") {
    const properties = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, inferJsonSchema(item)]));
    return { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
  }
  return { type: typeof value as "string" | "number" | "boolean" };
}

function MemoryTab({
  workspace,
  busy,
  pendingProposal,
  onPreview,
  onPreviewDomain,
  onApprove,
  onReject,
  onRestore,
}: {
  workspace: AutomationWorkspacePayload;
  busy: string;
  pendingProposal: MemoryMutationProposal | null;
  onPreview: (operations: MemoryMutationOperation[]) => Promise<boolean>;
  onPreviewDomain: (
    input: Omit<PreviewDomainChangeInput, "expectedRevision" | "expectedMemoryVersion" | "expectedSchemaVersion">,
  ) => Promise<boolean>;
  onApprove: (proposalId: string) => Promise<void>;
  onReject: (proposalId: string) => Promise<void>;
  onRestore: (version: number) => Promise<void>;
}) {
  const [formError, setFormError] = useState("");
  const [domainTestResult, setDomainTestResult] = useState("");
  const currentProposal = pendingProposal
    ?? workspace.memoryMutationProposals.find((proposal) => proposal.status === "pending")
    ?? null;

  return (
    <div className="detail-tab-panel memory-tab">
      <header>
        <div>
          <h2>범용 메모리 커널</h2>
          <p>도메인 값과 관리 상태를 분리하며, 미리 본 변경만 승인 후 새 버전으로 반영합니다.</p>
        </div>
        <span>Memory v{workspace.automation.memoryVersion} · Schema v{workspace.automation.memorySchemaVersion}</span>
      </header>

      <section className="domain-contract-card" aria-labelledby="domain-contract-title">
        <div className="domain-contract-summary">
          <div>
            <span>{workspace.domainDefinition.kind === "user_defined" ? "사용자 정의" : workspace.domainDefinition.kind === "predefined" ? "사전 정의" : "범용"}</span>
            <h3 id="domain-contract-title">{workspace.domainDefinition.name}</h3>
            <p>{workspace.domainDefinition.description}</p>
          </div>
          <dl>
            <div><dt>Pack</dt><dd>{workspace.domainDefinition.packId}</dd></div>
            <div><dt>정의</dt><dd>v{workspace.domainDefinition.version}</dd></div>
            <div><dt>메모리 계약</dt><dd>{workspace.memorySchema.mode}</dd></div>
          </dl>
        </div>
        <details className="domain-editor-details">
          <summary>도메인 정의를 새 버전으로 변경</summary>
          <form
            className="domain-definition-form"
            onSubmit={async (event) => {
              event.preventDefault();
              setFormError("");
              const form = event.currentTarget;
              const data = new FormData(form);
              try {
                const migrationText = String(data.get("migrationOperations") ?? "[]").trim() || "[]";
                const migrationOperations = JSON.parse(migrationText) as MemoryMutationOperation[];
                if (!Array.isArray(migrationOperations)) throw new Error("마이그레이션은 JSON 배열이어야 합니다.");
                const validationText = String(data.get("validationRules") ?? "[]").trim() || "[]";
                const validationRules = JSON.parse(validationText) as NonNullable<PreviewDomainChangeInput["validationRules"]>;
                if (!Array.isArray(validationRules)) throw new Error("검증 규칙은 JSON 배열이어야 합니다.");
                const evidenceText = String(data.get("evidenceRequirements") ?? "[]").trim() || "[]";
                const evidenceRequirements = JSON.parse(evidenceText) as NonNullable<PreviewDomainChangeInput["evidenceRequirements"]>;
                if (!Array.isArray(evidenceRequirements)) throw new Error("근거 요구사항은 JSON 배열이어야 합니다.");
                const feedbackText = String(data.get("feedbackMappings") ?? "[]").trim() || "[]";
                const feedbackMappings = JSON.parse(feedbackText) as NonNullable<PreviewDomainChangeInput["feedbackMappings"]>;
                if (!Array.isArray(feedbackMappings)) throw new Error("피드백 mapping은 JSON 배열이어야 합니다.");
                await onPreviewDomain({
                  kind: String(data.get("kind")) as PreviewDomainChangeInput["kind"],
                  packId: String(data.get("packId")),
                  name: String(data.get("name")),
                  description: String(data.get("description") ?? ""),
                  memorySchemaMode: String(data.get("memorySchemaMode")) as PreviewDomainChangeInput["memorySchemaMode"],
                  memorySchema: parseOptionalSchema(String(data.get("memorySchema") ?? "")),
                  reportSchema: parseOptionalSchema(String(data.get("reportSchema") ?? "")),
                  promptFragment: String(data.get("promptFragment") ?? ""),
                  dataRequirements: String(data.get("dataRequirements") ?? "")
                    .split(/[\n,]/)
                    .map((item) => item.trim())
                    .filter(Boolean),
                  validationRules,
                  evidenceRequirements,
                  feedbackMappings,
                  migrationOperations,
                  changeReason: String(data.get("changeReason") ?? ""),
                });
              } catch (error) {
                setFormError(error instanceof Error ? error.message : "도메인 정의를 읽지 못했습니다.");
              }
            }}
          >
            <header className="domain-studio-header">
              <div><span>Domain Studio</span><h3>도메인 계약 설계·검증</h3></div>
              <small>선언형 설정만 실행됩니다.</small>
            </header>
            <div className="form-row">
              <label><span>제공 형태</span>
                <select name="kind" defaultValue={workspace.domainDefinition.kind}>
                  <option value="generic">범용 자유형</option>
                  <option value="user_defined">사용자 정의형</option>
                  <option value="predefined">사전 정의형</option>
                </select>
              </label>
              <label><span>Domain pack</span>
                <select name="packId" defaultValue={workspace.domainDefinition.packId}>
                  {workspace.domainPacks.map((pack) => (
                    <option key={pack.id} value={pack.id}>{pack.name}</option>
                  ))}
                </select>
              </label>
              <label><span>메모리 계약</span>
                <select name="memorySchemaMode" defaultValue={workspace.memorySchema.mode}>
                  <option value="schemaless">자유형</option>
                  <option value="json_schema">JSON Schema</option>
                </select>
              </label>
            </div>
            <button
              className="secondary-button"
              type="button"
              onClick={(event) => {
                const form = event.currentTarget.form;
                if (!form) return;
                const selectedPackId = (form.elements.namedItem("packId") as HTMLSelectElement | null)?.value;
                const pack = workspace.domainPacks.find((item) => item.id === selectedPackId);
                if (!pack || pack.kind !== "predefined") {
                  setFormError("복제할 사전 정의 pack을 먼저 선택하세요.");
                  return;
                }
                const setValue = (name: string, value: string) => {
                  const control = form.elements.namedItem(name);
                  if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement || control instanceof HTMLSelectElement) {
                    control.value = value;
                  }
                };
                setValue("kind", "user_defined");
                setValue("packId", "generic");
                setValue("name", `${pack.name} 복제본`);
                setValue("description", pack.description);
                setValue("memorySchemaMode", pack.memorySchema ? "json_schema" : "schemaless");
                setValue("memorySchema", pack.memorySchema ? JSON.stringify(pack.memorySchema, null, 2) : "");
                setValue("reportSchema", pack.reportSchema ? JSON.stringify(pack.reportSchema, null, 2) : "");
                setValue("dataRequirements", pack.dataRequirements.join("\n"));
                setValue("evidenceRequirements", JSON.stringify(pack.evidenceRequirements, null, 2));
                setValue("validationRules", "[]");
                setValue("feedbackMappings", "[]");
                setFormError("");
              }}
            >사전 정의 Pack을 사용자 정의형으로 복제</button>
            <label><span>도메인 이름</span><input name="name" required defaultValue={workspace.domainDefinition.name} /></label>
            <label><span>설명</span><textarea name="description" rows={2} defaultValue={workspace.domainDefinition.description} /></label>
            <label><span>메모리 JSON Schema</span><textarea name="memorySchema" rows={8} defaultValue={workspace.memorySchema.schema ? JSON.stringify(workspace.memorySchema.schema, null, 2) : ""} placeholder="자유형이면 비워 두세요" /></label>
            <label><span>리포트 JSON Schema</span><textarea name="reportSchema" rows={5} defaultValue={workspace.domainDefinition.reportSchema ? JSON.stringify(workspace.domainDefinition.reportSchema, null, 2) : ""} /></label>
            <label><span>근거 요구사항</span><textarea name="evidenceRequirements" rows={6} defaultValue={JSON.stringify(workspace.domainDefinition.evidenceRequirements, null, 2)} /></label>
            <fieldset className="domain-sample-tester">
              <legend>샘플 레코드 검사</legend>
              <textarea name="sampleRecord" rows={6} defaultValue={JSON.stringify(workspace.memoryRecords[0] ? {
                namespace: workspace.memoryRecords[0].namespace,
                recordType: workspace.memoryRecords[0].recordType,
                ...(workspace.memoryRecords[0].key ? { key: workspace.memoryRecords[0].key } : {}),
                label: workspace.memoryRecords[0].label,
                value: workspace.memoryRecords[0].value,
              } : { namespace: "general", recordType: "note", label: "Sample", value: {} }, null, 2)} />
              <div className="domain-studio-actions">
                <button type="button" className="secondary-button" onClick={(event) => {
                  const form = event.currentTarget.form;
                  if (!form) return;
                  try {
                    const sampleControl = form.elements.namedItem("sampleRecord") as HTMLTextAreaElement;
                    const schemaControl = form.elements.namedItem("memorySchema") as HTMLTextAreaElement;
                    schemaControl.value = JSON.stringify(inferJsonSchema(JSON.parse(sampleControl.value) as JsonValue), null, 2);
                    (form.elements.namedItem("memorySchemaMode") as unknown as HTMLSelectElement).value = "json_schema";
                    setDomainTestResult("샘플에서 기본 JSON Schema를 만들었습니다.");
                  } catch (error) {
                    setDomainTestResult(error instanceof Error ? error.message : "샘플을 읽지 못했습니다.");
                  }
                }}>샘플에서 Schema 만들기</button>
                <button type="button" className="secondary-button" onClick={(event) => {
                  const form = event.currentTarget.form;
                  if (!form) return;
                  try {
                    const schema = parseOptionalSchema((form.elements.namedItem("memorySchema") as HTMLTextAreaElement).value);
                    const sample = JSON.parse((form.elements.namedItem("sampleRecord") as HTMLTextAreaElement).value) as JsonValue;
                    const issues = schema ? [...validateSchemaDefinition(schema), ...validateJsonSchema(sample, schema)] : [];
                    setDomainTestResult(issues.length
                      ? issues.map((issue) => `${issue.path || "/"}: ${issue.message}`).join("\n")
                      : "샘플 레코드가 계약을 통과했습니다.");
                  } catch (error) {
                    setDomainTestResult(error instanceof Error ? error.message : "샘플을 검사하지 못했습니다.");
                  }
                }}>샘플 검증</button>
              </div>
              {domainTestResult ? <pre aria-live="polite">{domainTestResult}</pre> : null}
            </fieldset>
            <label><span>도메인 프롬프트 조각</span><textarea name="promptFragment" rows={3} defaultValue={workspace.domainDefinition.promptFragment ?? ""} /></label>
            <label><span>데이터 요구사항</span><textarea name="dataRequirements" rows={2} defaultValue={workspace.domainDefinition.dataRequirements.join("\n")} /></label>
            <label><span>선언형 검증 규칙</span><textarea name="validationRules" rows={5} defaultValue={JSON.stringify(workspace.domainDefinition.validationRules, null, 2)} aria-describedby="validation-rules-help" /></label>
            <p className="field-help" id="validation-rules-help">임의 코드는 실행하지 않습니다. required, equals, not_equals, contains 연산자만 지원합니다.</p>
            <label><span>선언형 피드백 mapping</span><textarea name="feedbackMappings" rows={7} defaultValue={JSON.stringify(workspace.domainDefinition.feedbackMappings, null, 2)} aria-describedby="feedback-mappings-help" /></label>
            <p className="field-help" id="feedback-mappings-help">create 연산과 허용된 placeholder만 사용합니다. 임의 표현식이나 서버 코드는 실행하지 않습니다.</p>
            <label><span>레코드 마이그레이션 작업</span><textarea name="migrationOperations" rows={4} defaultValue="[]" aria-describedby="migration-help" /></label>
            <p className="field-help" id="migration-help">새 스키마와 충돌하는 레코드가 있을 때만 범용 mutation 작업 배열을 입력합니다.</p>
            <label><span>변경 이유</span><input name="changeReason" required placeholder="새 계약이 필요한 이유" /></label>
            {formError ? <p className="form-error" role="alert">{formError}</p> : null}
            <button className="secondary-button" type="submit" disabled={Boolean(busy)}>변경 영향 미리보기</button>
          </form>
        </details>
      </section>

      {currentProposal ? (
        <section className="kernel-proposal-card" aria-labelledby="kernel-proposal-title">
          <span>{currentProposal.proposalType === "schema_migration" ? "도메인·스키마 변경 제안" : currentProposal.proposalType === "domain_change" ? "도메인 정의 변경 제안" : "메모리 변경 제안"}</span>
          <h3 id="kernel-proposal-title">{currentProposal.preview.summary}</h3>
          <p>{currentProposal.proposalType === "domain_change" && currentProposal.operations.length === 0
            ? `승인 후 메모리 스키마와 Memory v${currentProposal.expectedMemoryVersion}은 유지됩니다.`
            : `승인 후 Memory v${currentProposal.expectedMemoryVersion + 1}이 생성됩니다.`}</p>
          {currentProposal.preview.warnings.length ? (
            <ul>{currentProposal.preview.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
          ) : null}
          <details>
            <summary>다음 실행 프롬프트 영향 확인</summary>
            <pre>{currentProposal.preview.promptImpact}</pre>
          </details>
          <details>
            <summary>변경 전후 JSON 확인</summary>
            <pre>{JSON.stringify({ before: currentProposal.preview.before, after: currentProposal.preview.after }, null, 2)}</pre>
          </details>
          <div className="kernel-proposal-actions">
            <button className="secondary-button" type="button" disabled={Boolean(busy)} onClick={() => void onReject(currentProposal.id)}>거절</button>
            <button className="primary-button" type="button" disabled={Boolean(busy)} onClick={() => void onApprove(currentProposal.id)}>
              {busy.startsWith("memory-approve") ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : null} 승인하고 적용
            </button>
          </div>
        </section>
      ) : null}

      <div className="memory-record-list">
        {workspace.memoryRecords.map((record) => (
          <form
            className="memory-record-row"
            key={`${record.id}-${record.updatedAt}`}
            onSubmit={async (event) => {
              event.preventDefault();
              setFormError("");
              const data = new FormData(event.currentTarget);
              await onPreview([{
                operation: "replace",
                recordId: record.id,
                namespace: String(data.get("namespace")),
                recordType: String(data.get("recordType")),
                key: String(data.get("key") ?? "") || undefined,
                label: String(data.get("label")),
                value: parseFlexibleJson(String(data.get("value") ?? "")),
                managementState: String(data.get("managementState")) as MemoryStatus,
                managementNote: String(data.get("managementNote") ?? "") || undefined,
                priority: Number(data.get("priority")),
                tags: String(data.get("tags") ?? "").split(",").map((tag) => tag.trim()).filter(Boolean),
              }]);
            }}
          >
            <div className="memory-record-heading">
              <div><strong>{record.label}</strong><small>{record.namespace}/{record.recordType}{record.key ? `/${record.key}` : ""}</small></div>
              <button className="danger-button" type="button" disabled={Boolean(busy)} onClick={() => void onPreview([{ operation: "remove", recordId: record.id }])}>제거 미리보기</button>
            </div>
            <div className="memory-record-fields">
              <input name="namespace" required defaultValue={record.namespace} aria-label={`${record.label} namespace`} />
              <input name="recordType" required defaultValue={record.recordType} aria-label={`${record.label} recordType`} />
              <input name="key" defaultValue={record.key ?? ""} placeholder="선택 key" aria-label={`${record.label} key`} />
              <input name="label" required defaultValue={record.label} aria-label={`${record.label} label`} />
              <select name="managementState" defaultValue={record.managementState} aria-label={`${record.label} 관리 상태`}>
                {memoryStatuses.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
              </select>
              <input name="priority" type="number" min={0} max={100} defaultValue={record.priority} aria-label={`${record.label} 우선순위`} />
              <input name="tags" defaultValue={record.tags.join(", ")} placeholder="태그, 쉼표 구분" aria-label={`${record.label} 태그`} />
              <input name="managementNote" defaultValue={record.managementNote ?? ""} placeholder="선택 관리 메모" aria-label={`${record.label} 관리 메모`} />
            </div>
            <textarea name="value" rows={4} defaultValue={typeof record.value === "string" ? record.value : JSON.stringify(record.value, null, 2)} aria-label={`${record.label} 값`} />
            <div className="memory-record-meta"><small>Schema v{record.schemaVersion} · {record.updatedById} · {new Date(record.updatedAt).toLocaleString("ko-KR")}</small><button className="secondary-button" type="submit" disabled={Boolean(busy)}>변경 미리보기</button></div>
          </form>
        ))}
        {!workspace.memoryRecords.length ? <div className="empty-state compact-empty-state"><p>저장된 메모리 레코드가 없습니다.</p></div> : null}
      </div>

      <form
        className="memory-record-add-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          const created = await onPreview([{
            operation: "create",
            namespace: String(data.get("namespace")),
            recordType: String(data.get("recordType")),
            key: String(data.get("key") ?? "") || undefined,
            label: String(data.get("label")),
            value: parseFlexibleJson(String(data.get("value") ?? "")),
            managementState: String(data.get("managementState")) as MemoryStatus,
            managementNote: String(data.get("managementNote") ?? "") || undefined,
            priority: Number(data.get("priority")),
            tags: String(data.get("tags") ?? "").split(",").map((tag) => tag.trim()).filter(Boolean),
          }]);
          if (created) form.reset();
        }}
      >
        <h3>범용 레코드 추가</h3>
        <div className="memory-record-fields">
          <input name="namespace" required defaultValue="general" placeholder="namespace" />
          <input name="recordType" required defaultValue="note" placeholder="recordType" />
          <input name="key" placeholder="선택 key" />
          <input name="label" required placeholder="표시 이름" />
          <select name="managementState" defaultValue="tracking">{memoryStatuses.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}</select>
          <input name="priority" type="number" min={0} max={100} defaultValue={50} />
          <input name="tags" placeholder="태그, 쉼표 구분" />
          <input name="managementNote" placeholder="선택 관리 메모" />
        </div>
        <textarea name="value" rows={4} placeholder={'문자열 또는 {"임의": "JSON"}'} />
        <button className="primary-button" type="submit" disabled={Boolean(busy)}>추가 영향 미리보기</button>
      </form>

      <div className="version-audit-grid">
        <section>
          <h3>메모리 스냅샷</h3>
          {workspace.memorySnapshots.map((snapshot) => (
            <div className="audit-row" key={snapshot.id}>
              <span><strong>Memory v{snapshot.version}</strong><small>Schema v{snapshot.schemaVersion} · Domain v{snapshot.domainDefinitionVersion} · {snapshot.records.length}개</small></span>
              {snapshot.version !== workspace.automation.memoryVersion ? <button type="button" onClick={() => void onRestore(snapshot.version)} disabled={Boolean(busy)}><RotateCcw size={13} aria-hidden="true" /> 복원 미리보기</button> : <small>현재</small>}
            </div>
          ))}
        </section>
        <section>
          <h3>불변 계약 버전</h3>
          {workspace.domainDefinitions.map((definition) => (
            <div className="audit-row" key={definition.id}><span><strong>Domain v{definition.version} · {definition.name}</strong><small>{definition.kind} · pack {definition.packId} · Schema v{definition.memorySchemaVersion}</small></span>{definition.version === workspace.automation.domainDefinitionVersion ? <small>현재</small> : null}</div>
          ))}
        </section>
        <section>
          <h3>변경 감사 이력</h3>
          {workspace.memoryEvents.slice(0, 20).map((event) => (
            <details className="audit-row" key={event.id}><summary><strong>{event.eventType}</strong><small>Schema v{event.schemaVersion} · {event.actorId} · {new Date(event.createdAt).toLocaleString("ko-KR")}</small></summary><pre>{JSON.stringify({ before: event.before, after: event.after }, null, 2)}</pre></details>
          ))}
        </section>
      </div>
    </div>
  );
}

function PromptTab({
  workspace,
  busy,
  onSave,
  onRestore,
}: {
  workspace: AutomationWorkspacePayload;
  busy: string;
  onSave: (input: {
    instruction: string;
    outputInstruction: string;
    changeReason: string;
  }) => Promise<void>;
  onRestore: (version: number) => Promise<void>;
}) {
  return (
    <div className="detail-tab-panel prompt-tab">
      <header>
        <div>
          <h2>기본 프롬프트</h2>
          <p>수정하면 기존 내용을 덮어쓰지 않고 새 불변 버전을 만듭니다.</p>
        </div>
        <span>v{workspace.automation.promptVersion}</span>
      </header>
      <form
        className="prompt-edit-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          await onSave({
            instruction: String(data.get("instruction") ?? ""),
            outputInstruction: String(data.get("outputInstruction") ?? ""),
            changeReason: String(data.get("changeReason") ?? ""),
          });
        }}
      >
        <label>
          <span>작업 지시</span>
          <textarea name="instruction" rows={7} defaultValue={workspace.promptVersion.instruction} required />
        </label>
        <label>
          <span>출력 지침</span>
          <textarea name="outputInstruction" rows={4} defaultValue={workspace.promptVersion.outputInstruction} required />
        </label>
        <label>
          <span>변경 이유</span>
          <input name="changeReason" required placeholder="변경 목적을 기록하세요." />
        </label>
        <button className="primary-button" type="submit" disabled={Boolean(busy)}>
          {busy === "prompt-save"
            ? <LoaderCircle className="spin" size={14} aria-hidden="true" />
            : <Save size={14} aria-hidden="true" />}
          새 버전 저장
        </button>
      </form>
      <details className="compiled-prompt-panel">
        <summary>다음 실행 컴파일 프롬프트</summary>
        <pre>{workspace.compiledPrompt}</pre>
      </details>
      <section className="prompt-version-audit">
        <h3>버전 비교와 복원</h3>
        {workspace.promptVersions.map((version, index) => {
          const previous = workspace.promptVersions[index + 1];
          return (
            <details className="prompt-version-row" key={version.id}>
              <summary>
                <span>
                  <strong>Prompt v{version.version}</strong>
                  <small>{version.createdById} · {new Date(version.createdAt).toLocaleString("ko-KR")}</small>
                </span>
                <span>{version.changeReason ?? "변경 이유 없음"}</span>
              </summary>
              <div className="prompt-compare">
                <div><small>이전</small><pre>{previous?.instruction ?? "최초 버전"}</pre></div>
                <div><small>이 버전</small><pre>{version.instruction}</pre></div>
              </div>
              {version.version !== workspace.automation.promptVersion ? (
                <button className="secondary-button" type="button" onClick={() => void onRestore(version.version)} disabled={Boolean(busy)}>
                  <RotateCcw size={13} aria-hidden="true" /> 이 내용으로 새 버전 복원
                </button>
              ) : null}
            </details>
          );
        })}
      </section>
    </div>
  );
}

function RunHistoryTab({
  workspace,
  busy,
  onRetry,
  onCancel,
  onLoadError,
}: {
  workspace: AutomationWorkspacePayload;
  busy: string;
  onRetry: (runId: string) => Promise<void>;
  onCancel: (runId: string) => Promise<void>;
  onLoadError: (error: unknown) => void;
}) {
  const [visibleRuns, setVisibleRuns] = useState(workspace.runs);
  const [nextCursor, setNextCursor] = useState(workspace.runsNextCursor);
  const [loadingMore, setLoadingMore] = useState(false);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await schedioApi.runs(workspace.automation.id, nextCursor);
      setVisibleRuns((current) => [
        ...current,
        ...page.runs.filter((run) => !current.some((existing) => existing.id === run.id)),
      ]);
      setNextCursor(page.nextCursor);
    } catch (error) {
      onLoadError(error);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="detail-tab-panel runs-tab">
      <header>
        <div>
          <h2>실행 이력</h2>
          <p>실행에 고정된 프롬프트·메모리·입력과 오류 복구 상태입니다.</p>
        </div>
        <span>{workspace.runs.length}</span>
      </header>
      <div className="run-table-scroll">
        <table>
          <thead>
            <tr>
              <th>시각·상태</th>
              <th>트리거</th>
              <th>고정 버전</th>
              <th>모델·비용</th>
              <th>오류·복구</th>
              <th>행동</th>
            </tr>
          </thead>
          <tbody>
            {visibleRuns.map((run) => (
              <tr key={run.id}>
                <td>
                  <strong>{runStatusLabels[run.status]}</strong>
                  <small>{new Date(run.startedAt ?? run.availableAt ?? run.input.capturedAt).toLocaleString("ko-KR")}</small>
                </td>
                <td>{run.trigger}<small>시도 {run.attempt}/{run.maxAttempts}</small></td>
                <td>
                  Prompt v{run.promptVersion}<small>{run.promptVersionId}</small>
                  Memory v{run.memoryVersion}<small>{run.memorySnapshotId}</small>
                </td>
                <td>
                  {run.provider ?? "미실행"} · {run.model ?? workspace.automation.model}
                  <small>
                    {run.usage
                      ? `${run.usage.totalTokens.toLocaleString()} tokens · ${run.usage.estimatedCostMicros.toLocaleString()} μ$`
                      : "사용량 없음"}
                  </small>
                </td>
                <td>
                  {run.errorCode ?? "—"}
                  <small>
                    {run.errorStage
                      ? `${run.errorStage} · ${run.retryable ? "재시도 가능" : "재시도 불가"}`
                      : `입력 ${run.inputHash.slice(0, 12)}`}
                  </small>
                </td>
                <td>
                  {["failed", "review_required", "canceled"].includes(run.status) ? (
                    <button className="secondary-button" type="button" onClick={() => void onRetry(run.id)} disabled={Boolean(busy)}>
                      <RotateCcw size={13} aria-hidden="true" /> 재실행
                    </button>
                  ) : null}
                  {["queued", "running"].includes(run.status) ? (
                    <button className="secondary-button danger-button" type="button" onClick={() => void onCancel(run.id)} disabled={Boolean(busy)}>
                      <Ban size={13} aria-hidden="true" /> 취소
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visibleRuns.length ? (
          <div className="empty-state compact-empty-state">
            <p>아직 실행 이력이 없습니다.</p>
          </div>
        ) : null}
        {nextCursor ? (
          <button
            className="secondary-button load-more-runs"
            type="button"
            onClick={() => void loadMore()}
            disabled={loadingMore}
          >
            {loadingMore ? <LoaderCircle className="spin" size={14} aria-hidden="true" /> : null}
            실행 이력 더 보기
          </button>
        ) : null}
      </div>
    </div>
  );
}

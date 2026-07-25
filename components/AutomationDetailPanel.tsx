"use client";

import {
  Archive,
  Ban,
  Bot,
  Brain,
  FileClock,
  FileText,
  LoaderCircle,
  RotateCcw,
  Save,
  Settings2,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { createMemoryUpdatePreview } from "@/lib/promptCompiler";
import {
  ClientApiError,
  schedioApi,
} from "@/lib/client/schedioApi";
import type {
  AutomationWorkspacePayload,
  MemoryStatus,
  PendingMemoryUpdate,
  ResultItem,
  RunStatus,
} from "@/types/automation";
import type { ScheduleItem } from "@/types/schedule";
import { ResultWorkspace } from "./ResultWorkspace";

type DetailTab = "result" | "memory" | "prompt" | "runs";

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
  const [rawOutput, setRawOutput] = useState<string>();
  const [rawLoading, setRawLoading] = useState(false);
  const { automation } = workspace;
  const selectedRun = workspace.runs[0];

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

  function proposeUpdate(item: ResultItem, nextStatus: MemoryStatus) {
    const memoryItem = workspace.memoryItems.find(
      (memory) => memory.subject === item.subject,
    );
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

  async function applyPendingUpdate() {
    if (!pendingUpdate) return;
    const next = await execute(
      "memory-update",
      () => schedioApi.updateMemory(automation.id, {
        expectedRevision: automation.revision,
        expectedMemoryVersion: automation.memoryVersion,
        memoryItemId: pendingUpdate.memoryItemId,
        nextStatus: pendingUpdate.nextStatus,
        nextNote: pendingUpdate.nextNote,
        runId: selectedRun?.id,
        resultItemId: pendingUpdate.resultItemId,
        source: "result_suggestion",
      }),
      "승인한 변경을 다음 실행 메모리에 반영했습니다.",
    );
    if (next) {
      onWorkspaceChange(next);
      setPendingUpdate(null);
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
            className={tab === id ? "active" : ""}
            onClick={() => setTab(id)}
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
            isRunning={busy === "run" || selectedRun?.status === "running"}
            isSavingMemory={busy === "memory-update"}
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
            onApplyPendingUpdate={applyPendingUpdate}
            onCancelPendingUpdate={() => setPendingUpdate(null)}
            onRestoreMemory={async (version) => {
              const next = await execute(
                `memory-restore-${version}`,
                () => schedioApi.restoreMemory(automation.id, {
                  version,
                  expectedRevision: automation.revision,
                  expectedMemoryVersion: automation.memoryVersion,
                }),
                `Memory v${version}의 상태를 새 버전으로 복원했습니다.`,
              );
              if (next) onWorkspaceChange(next);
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
            onChange={async (input) => {
              const next = await execute(
                `memory-${input.memoryItemId ?? "new"}`,
                () => schedioApi.updateMemory(automation.id, {
                  expectedRevision: automation.revision,
                  expectedMemoryVersion: automation.memoryVersion,
                  ...input,
                }),
                "새 메모리 버전을 저장했습니다.",
              );
              if (next) onWorkspaceChange(next);
              return Boolean(next);
            }}
            onRestore={async (version) => {
              const next = await execute(
                `memory-restore-${version}`,
                () => schedioApi.restoreMemory(automation.id, {
                  version,
                  expectedRevision: automation.revision,
                  expectedMemoryVersion: automation.memoryVersion,
                }),
                `Memory v${version}의 상태를 새 버전으로 복원했습니다.`,
              );
              if (next) onWorkspaceChange(next);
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
      </div>
    </section>
  );
}

function AutomationSettingsForm({
  workspace,
  busy,
  onSave,
  onArchive,
  onDelete,
}: {
  workspace: AutomationWorkspacePayload;
  busy: string;
  onSave: (input: Parameters<typeof schedioApi.updateAutomation>[1]) => Promise<void>;
  onArchive: () => Promise<void>;
  onDelete: (confirmationName: string) => Promise<void>;
}) {
  const { automation } = workspace;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const scheduleKind = String(data.get("scheduleKind")) as typeof automation.scheduleKind;
    const selectedWeekday = Number(data.get("weekday") ?? 1);
    await onSave({
      expectedRevision: automation.revision,
      name: String(data.get("name") ?? ""),
      description: String(data.get("description") ?? ""),
      scheduleKind,
      weekdays: scheduleKind === "weekly"
        ? [selectedWeekday]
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
        <label>
          <span>주간 실행 요일</span>
          <select name="weekday" defaultValue={automation.weekdays[0] ?? 1}>
            <option value={1}>월요일</option>
            <option value={2}>화요일</option>
            <option value={3}>수요일</option>
            <option value={4}>목요일</option>
            <option value={5}>금요일</option>
            <option value={6}>토요일</option>
            <option value={0}>일요일</option>
          </select>
        </label>
        <label>
          <span>시간대</span>
          <select name="timezone" defaultValue={automation.timezone}>
            <option>Asia/Seoul</option>
            <option>America/New_York</option>
            <option>Europe/London</option>
            <option>UTC</option>
          </select>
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
        <a
          className="secondary-button"
          href={schedioApi.exportUrl(automation.id)}
          download
        >
          데이터 내보내기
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

function MemoryTab({
  workspace,
  busy,
  onChange,
  onRestore,
}: {
  workspace: AutomationWorkspacePayload;
  busy: string;
  onChange: (input: {
    memoryItemId?: string;
    subject?: string;
    nextStatus: MemoryStatus;
    nextNote?: string;
    nextPriority?: number;
  }) => Promise<boolean>;
  onRestore: (version: number) => Promise<void>;
}) {
  return (
    <div className="detail-tab-panel memory-tab">
      <header>
        <div>
          <h2>다음 실행 메모리</h2>
          <p>모든 변경은 이벤트와 스냅샷으로 기록되며, 사용자가 승인한 상태만 다음 실행에 반영됩니다.</p>
        </div>
        <span>v{workspace.automation.memoryVersion}</span>
      </header>
      <div className="memory-manage-list">
        {workspace.memoryItems.map((item) => (
          <form
            className="memory-manage-row"
            key={item.id}
            onSubmit={async (event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              await onChange({
                memoryItemId: item.id,
                nextStatus: String(data.get("status")) as MemoryStatus,
                nextPriority: Number(data.get("priority")),
                nextNote: String(data.get("note") ?? ""),
              });
            }}
          >
            <div>
              <strong>{item.subject}</strong>
              <small>{item.updatedById} · {new Date(item.updatedAt).toLocaleString("ko-KR")}</small>
            </div>
            <select name="status" defaultValue={item.status} aria-label={`${item.subject} 상태`}>
              {memoryStatuses.map((status) => (
                <option key={status.value} value={status.value}>{status.label}</option>
              ))}
            </select>
            <input name="priority" type="number" min={0} max={100} defaultValue={item.priority} aria-label={`${item.subject} 우선순위`} />
            <input name="note" defaultValue={item.note ?? ""} placeholder="사용자 메모" aria-label={`${item.subject} 메모`} />
            <button className="secondary-button" type="submit" disabled={Boolean(busy)}>저장</button>
          </form>
        ))}
        {!workspace.memoryItems.length ? (
          <div className="empty-state compact-empty-state">
            <p>저장된 메모리가 없습니다.</p>
          </div>
        ) : null}
      </div>
      <form
        className="memory-add-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = new FormData(form);
          const changed = await onChange({
            subject: String(data.get("subject") ?? ""),
            nextStatus: String(data.get("status")) as MemoryStatus,
            nextPriority: Number(data.get("priority")),
            nextNote: String(data.get("note") ?? ""),
          });
          if (changed) form.reset();
        }}
      >
        <input name="subject" required placeholder="새 추적 주제" aria-label="새 메모리 주제" />
        <select name="status" defaultValue="tracking" aria-label="새 메모리 상태">
          {memoryStatuses.map((status) => (
            <option key={status.value} value={status.value}>{status.label}</option>
          ))}
        </select>
        <input name="priority" type="number" min={0} max={100} defaultValue={50} aria-label="새 메모리 우선순위" />
        <input name="note" placeholder="사용자 메모" aria-label="새 메모리 메모" />
        <button className="primary-button" type="submit" disabled={Boolean(busy)}>메모리 추가</button>
      </form>
      <div className="version-audit-grid">
        <section>
          <h3>스냅샷</h3>
          {workspace.memorySnapshots.map((snapshot) => (
            <div className="audit-row" key={snapshot.id}>
              <span>
                <strong>Memory v{snapshot.version}</strong>
                <small>{snapshot.createdById} · {new Date(snapshot.createdAt).toLocaleString("ko-KR")}</small>
              </span>
              {snapshot.version !== workspace.automation.memoryVersion ? (
                <button type="button" onClick={() => void onRestore(snapshot.version)} disabled={Boolean(busy)}>
                  <RotateCcw size={13} aria-hidden="true" /> 복원
                </button>
              ) : <small>현재</small>}
            </div>
          ))}
        </section>
        <section>
          <h3>변경 감사 이력</h3>
          {workspace.memoryEvents.slice(0, 20).map((event) => (
            <details className="audit-row" key={event.id}>
              <summary>
                <strong>{event.eventType}</strong>
                <small>{event.actorId} · {new Date(event.createdAt).toLocaleString("ko-KR")}</small>
              </summary>
              <pre>{JSON.stringify({ before: event.before, after: event.after }, null, 2)}</pre>
            </details>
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

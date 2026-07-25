"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { CheckCircle2, Link2, ShieldCheck } from "lucide-react";
import {
  initialAutomation,
  initialMemoryItems,
  initialPromptVersion,
  initialRuns,
} from "@/data/mockAutomation";
import {
  DEMO_WEEK_START,
  initialAttentionItems,
  initialSchedules,
} from "@/data/mockSchedules";
import { generateMockStructuredResult } from "@/lib/mockModelGateway";
import {
  applyMemoryUpdate,
  compilePrompt,
  createMemoryUpdatePreview,
} from "@/lib/promptCompiler";
import type {
  ExecutionRun,
  MemoryEvent,
  MemorySnapshot,
  MemoryStatus,
  PendingMemoryUpdate,
  PromptVersion,
  ResultItem,
  UserUpdate,
  AutomationWorkspacePayload,
} from "@/types/automation";
import type { AttentionItemData, ScheduleDraft, ScheduleItem } from "@/types/schedule";
import { AttentionPanel } from "./AttentionPanel";
import { CreateScheduleDialog } from "./CreateScheduleDialog";
import { Header } from "./Header";
import { ModalDialog } from "./ModalDialog";
import { PromptHistoryModal } from "./PromptHistoryModal";
import { ResultWorkspace } from "./ResultWorkspace";
import { TodaySchedulePanel } from "./TodaySchedulePanel";
import { WeeklyExecutionCalendar } from "./WeeklyExecutionCalendar";
import { SchedioScheduler } from "./SchedioScheduler";

function addDays(date: Date, amount: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

export function SchedioDashboard() {
  const [schedules, setSchedules] = useState(() => initialSchedules.map((schedule) => (
    schedule.id === initialAutomation.id ? { ...schedule, status: "completed" as const } : schedule
  )));
  const [selectedId, setSelectedId] = useState(initialSchedules[0].id);
  const [searchQuery, setSearchQuery] = useState("");
  const [weekStart, setWeekStart] = useState(DEMO_WEEK_START);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [attentionItems, setAttentionItems] = useState(initialAttentionItems);
  const [activeAttentionModal, setActiveAttentionModal] = useState<AttentionItemData | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [automation, setAutomation] = useState(initialAutomation);
  const [promptVersion, setPromptVersion] = useState<PromptVersion>(initialPromptVersion);
  const [promptVersions, setPromptVersions] = useState<PromptVersion[]>([initialPromptVersion]);
  const [memoryItems, setMemoryItems] = useState(initialMemoryItems);
  const [memorySnapshots, setMemorySnapshots] = useState<MemorySnapshot[]>([]);
  const [runs, setRuns] = useState(initialRuns);
  const [pendingUpdate, setPendingUpdate] = useState<PendingMemoryUpdate | null>(null);
  const [memoryEvents, setMemoryEvents] = useState<MemoryEvent[]>([]);
  const [userUpdates, setUserUpdates] = useState<UserUpdate[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [isSavingMemory, setIsSavingMemory] = useState(false);
  const [isRestoringMemory, setIsRestoringMemory] = useState(false);
  const [displayRaw, setDisplayRaw] = useState(false);
  const [isPromptHistoryOpen, setIsPromptHistoryOpen] = useState(false);
  const [dataSource, setDataSource] = useState<"loading" | "database" | "fallback">("loading");
  const lastManualRunRef = useRef<string | null>(null);

  const hydrateWorkspace = (workspace: AutomationWorkspacePayload) => {
    setAutomation(workspace.automation);
    setPromptVersion(workspace.promptVersion);
    setPromptVersions(workspace.promptVersions);
    setMemoryItems(workspace.memoryItems);
    setMemorySnapshots(workspace.memorySnapshots);
    setRuns(workspace.runs);
    setMemoryEvents(workspace.memoryEvents);
    setUserUpdates(workspace.userUpdates);
    setSchedules((current) => current.map((schedule) => schedule.id === workspace.automation.id
      ? {
          ...schedule,
          model: workspace.automation.model,
          status: workspace.runs[0]?.status === "running"
            ? "running"
            : workspace.runs[0]?.status === "failed"
              ? "failed"
              : workspace.runs[0]?.status === "review_required"
                ? "review_required"
                : "completed",
          duration: workspace.runs[0]?.durationMs
            ? `00:00:${Math.max(1, Math.round(workspace.runs[0].durationMs / 1000)).toString().padStart(2, "0")}`
            : schedule.duration,
        }
      : schedule));
  };

  useEffect(() => {
    let active = true;

    // Initial fetch — keep only client-side
    fetch("/api/workspace")
      .then(async (response) => {
        if (!response.ok) throw new Error("영구 저장 데이터를 불러오지 못했습니다.");
        return response.json() as Promise<AutomationWorkspacePayload>;
      })
      .then((workspace) => {
        if (!active) return;
        hydrateWorkspace(workspace);
        setDataSource("database");
      })
      .catch(() => {
        if (!active) return;
        setDataSource("fallback");
      });

    return () => {
      active = false;
    };
  }, []);

  // Hydration 이후 실패한 실행을 감지하여 attentionItems에 자동 추가
  useEffect(() => {
    if (dataSource !== "database") return;
    if (runs.length === 0) return;

    const failedRuns = runs.filter(run =>
      run.status === "failed" || run.status === "review_required"
    );
    if (failedRuns.length === 0) return;

    const newAttentionItems: AttentionItemData[] = failedRuns.map((run) => ({
      id: `att-${run.id}-${Date.now()}`,
      title: `Run ${run.id} ${run.status}`,
      description: run.errorMessage ?? `Execution ended with status "${run.status}".`,
      action: run.status === "review_required" ? "review" : "retry",
      actionLabel: run.status === "review_required" ? "검토 요청" : "재시도",
      scheduleId: run.automationId,
      status: "idle",
    }));

    setAttentionItems((prev) => {
      const existingIds = new Set(prev.map(item => item.id));
      const filtered = newAttentionItems.filter(item => !existingIds.has(item.id));
      return [...prev, ...filtered];
    });
  }, [dataSource, runs, automation.id]);

  const selectedSchedule = schedules.find((schedule) => schedule.id === selectedId) ?? schedules[0];
  const isCoreAutomationSelected = selectedId === automation.id;
  const selectedRun = isCoreAutomationSelected ? runs[0] : undefined;
  const promptPreview = useMemo(() => compilePrompt({
    automation,
    promptVersion,
    memoryItems,
  }), [automation, memoryItems, promptVersion]);
  const filteredSchedules = useMemo(() => {
    const normalized = searchQuery.trim().toLocaleLowerCase();
    if (!normalized) return schedules;
    return schedules.filter((schedule) => schedule.title.toLocaleLowerCase().includes(normalized));
  }, [schedules, searchQuery]);
  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  }, []);

  const handleWeekChange = (direction: -1 | 0 | 1) => {
    setWeekStart(direction === 0 ? new Date(DEMO_WEEK_START) : addDays(weekStart, direction * 7));
  };

  const handleCreateSchedule = useCallback(async (draft: ScheduleDraft & {
    description?: string;
    model?: string;
    initialPromptInstruction: string;
    initialOutputInstruction: string;
    initialMemoryItems?: Array<{
      subject: string;
      status: MemoryStatus;
      priority?: number;
      note?: string;
    }>;
  }) => {
    const payload = {
      name: draft.title.trim(),
      description: draft.description,
      scheduleLabel: draft.recurrence,
      time: draft.time,
      timezone: "Asia/Seoul",
      owner: draft.owner.trim() || "Alex",
      model: draft.model || "gpt-5.6-sol",
      initialPromptInstruction: draft.initialPromptInstruction,
      initialOutputInstruction: draft.initialOutputInstruction,
      initialMemoryItems: draft.initialMemoryItems?.map((item) => ({
        subject: item.subject.trim(),
        status: item.status,
        priority: item.priority ?? 50,
        note: item.note,
      })),
    };

    setIsCreateOpen(false);
    try {
      const response = await fetch("/api/automations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const errorBody = (await response.json().catch(() => ({} as { error?: string }))) as { error?: string };
        throw new Error(errorBody.error ?? "자동화 생성에 실패했습니다.");
      }
      const workspace = await response.json() as AutomationWorkspacePayload;
      hydrateWorkspace(workspace);
      setDataSource("database");
      showToast(`"${workspace.automation.name}" 자동화가 생성되었습니다.`);

      setSchedules((current) => {
        const existing = current.find((s) => s.id === workspace.automation.id);
        if (existing) return current;
        return [...current, {
          id: workspace.automation.id,
          title: workspace.automation.name,
          time: workspace.automation.time,
          date: new Date().toISOString().slice(0, 10),
          displayDate: new Date().toISOString().slice(0, 10),
          recurrence: workspace.automation.scheduleLabel,
          owner: workspace.automation.owner,
          model: workspace.automation.model,
          status: "completed" as const,
        }];
      });
      setSelectedId(workspace.automation.id);
      setIsPromptHistoryOpen(true);
      setWeekStart(new Date());
    } catch (error) {
      const message = error instanceof Error ? error.message : "자동화 생성에 실패했습니다.";
      showToast(message);
      setIsCreateOpen(true);
    }
  }, [showToast]);

  const handleProposeMemoryUpdate = (resultItem: ResultItem, nextStatus: MemoryStatus) => {
    const memoryItem = memoryItems.find((item) => item.subject === resultItem.subject);
    if (!memoryItem) {
      showToast("이 항목은 다음 실행 메모리에 아직 연결되지 않았습니다.");
      return;
    }

    setPendingUpdate(createMemoryUpdatePreview({
      resultItemId: resultItem.id,
      memoryItem,
      nextStatus,
    }));
  };

  const handlePendingNoteChange = (note: string) => {
    if (!pendingUpdate) return;
    const memoryItem = memoryItems.find((item) => item.id === pendingUpdate.memoryItemId);
    if (!memoryItem) return;

    setPendingUpdate(createMemoryUpdatePreview({
      resultItemId: pendingUpdate.resultItemId,
      memoryItem,
      nextStatus: pendingUpdate.nextStatus,
      nextNote: note,
    }));
  };

  const handleApplyMemoryUpdate = useCallback(async () => {
    if (!pendingUpdate || !selectedRun) return;
    setIsSavingMemory(true);

    try {
      const response = await fetch("/api/memory-events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          automationId: automation.id,
          runId: selectedRun.id,
          resultItemId: pendingUpdate.resultItemId,
          memoryItemId: pendingUpdate.memoryItemId,
          nextStatus: pendingUpdate.nextStatus,
          nextNote: pendingUpdate.nextNote,
        }),
      });
      if (!response.ok) throw new Error("메모리를 저장하지 못했습니다.");
      const workspace = await response.json() as AutomationWorkspacePayload;
      hydrateWorkspace(workspace);
      setDataSource("database");
      showToast(`${pendingUpdate.subject} 상태가 Memory v${workspace.automation.memoryVersion}에 반영되었습니다.`);
      setPendingUpdate(null);
    } catch {
      if (dataSource === "database") {
        showToast("메모리 저장에 실패했습니다. 변경 내용은 적용되지 않았습니다.");
        return;
      }
      const updatedAt = new Date().toISOString();
      setMemoryItems((current) => applyMemoryUpdate(current, pendingUpdate, updatedAt));
      setAutomation((current) => ({ ...current, memoryVersion: current.memoryVersion + 1 }));
      setDataSource("fallback");
      showToast("저장소 연결이 없어 현재 화면에만 변경을 반영했습니다.");
      setPendingUpdate(null);
    } finally {
      setIsSavingMemory(false);
    }
  }, [pendingUpdate, selectedRun, automation.id, dataSource, showToast]);

  const handleManualRun = useCallback(async () => {
    if (isRunning) return;
    if (lastManualRunRef.current) return;
    lastManualRunRef.current = automation.id;

    const runId = `run-morning-${Date.now()}`;
    const startedAt = new Date().toISOString();
    const memoryVersion = automation.memoryVersion;
    const promptVersion = automation.promptVersion;
    const runningRun: ExecutionRun = {
      id: runId,
      automationId: automation.id,
      trigger: "manual",
      status: "running",
      promptVersion,
      memoryVersion,
      parentRunId: runs[0]?.id,
      idempotencyKey: `${automation.id}:manual:${runId}`,
      startedAt,
    };

    setIsRunning(true);
    setPendingUpdate(null);
    setRuns((current) => [runningRun, ...current]);
    setSchedules((current) => current.map((schedule) => schedule.id === automation.id
      ? { ...schedule, status: "running" }
      : schedule));

    try {
      const response = await fetch("/api/runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ automationId: automation.id }),
      });
      if (!response.ok) throw new Error("실행 요청이 실패했습니다.");
      const workspace = await response.json() as AutomationWorkspacePayload;
      hydrateWorkspace(workspace);
      setDisplayRaw(true);
      setIsPromptHistoryOpen(true); // ✅ Loop 4: 실행 성공 시 프롬프트 히스토리 모달 자동 열기
      setDataSource("database");
      showToast(`Prompt v${promptVersion} · Memory v${memoryVersion} 실행이 완료되었습니다.`);
    } catch {
      if (dataSource === "database") {
        try {
          const response = await fetch("/api/workspace");
          if (response.ok) hydrateWorkspace(await response.json() as AutomationWorkspacePayload);
        } finally {
          setSchedules((current) => current.map((schedule) => schedule.id === automation.id
            ? { ...schedule, status: "failed" }
            : schedule));
          showToast("모델 실행에 실패했습니다. 실행 이력에서 원인을 확인하세요.");
        }
        return;
      }
      const completedAt = new Date().toISOString();
      const structuredResult = generateMockStructuredResult(memoryItems, memoryVersion);
      setRuns((current) => current.map((run) => run.id === runId ? {
        ...run,
        status: "succeeded",
        completedAt,
        durationMs: 1,
        artifact: {
          id: `artifact-${runId}`,
          runId,
          rawOutput: JSON.stringify(structuredResult),
          structuredResult,
          rendererVersion: "result-blocks-v1",
          createdAt: completedAt,
        },
      } : run));
      setDataSource("fallback");
      setSchedules((current) => current.map((schedule) => schedule.id === automation.id
        ? { ...schedule, status: "completed" }
        : schedule));
      showToast("저장소 연결이 없어 개발용 실행 결과를 표시했습니다.");
    } finally {
      setIsRunning(false);
      lastManualRunRef.current = null;
    }
  }, [isRunning, automation.id, runs[0]?.id, memoryItems, promptVersion, dataSource, showToast]);

  const handleRestoreMemory = useCallback(async (version: number) => {
    if (isRestoringMemory || dataSource !== "database") return;
    setIsRestoringMemory(true);
    try {
      const response = await fetch(`/api/automations/${automation.id}/memory/restore`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version }),
      });
      if (!response.ok) throw new Error("메모리 버전을 복원하지 못했습니다.");
      const workspace = await response.json() as AutomationWorkspacePayload;
      hydrateWorkspace(workspace);
      setPendingUpdate(null);
      showToast(`Memory v${version}의 상태를 새 Memory v${workspace.automation.memoryVersion}로 복원했습니다.`);
    } catch {
      showToast("메모리 복원에 실패했습니다. 잠시 후 다시 시도하세요.");
    } finally {
      setIsRestoringMemory(false);
    }
  }, [isRestoringMemory, dataSource, automation.id, showToast]);

  // ✅ Loop 4: handleRestorePrompt 의 의존성 안정성 확보
  const handleRestorePrompt = useCallback(async (version: number) => {
    if (dataSource !== "database") return;
    try {
      const response = await fetch(`/api/automations/${automation.id}/prompt-versions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version }),
      });
      if (!response.ok) throw new Error("프롬프트 버전을 복원하지 못했습니다.");
      const workspace = await response.json() as AutomationWorkspacePayload;
      hydrateWorkspace(workspace);
      showToast(`Prompt v${version}을 새 Prompt v${workspace.automation.promptVersion}로 복원했습니다.`);
    } catch {
      showToast("프롬프트 버전 복원에 실패했습니다. 잠시 후 다시 시도하세요.");
    } finally {
      setIsPromptHistoryOpen(false);
    }
  }, [dataSource, automation.id, showToast]);

  const handlePromptHistoryOpen = () => setIsPromptHistoryOpen(true);
  const handlePromptHistoryClose = () => setIsPromptHistoryOpen(false);

  const handleRetryRun = useCallback(async (runId: string) => {
    if (dataSource !== "database") return;
    try {
      const res = await fetch("/api/runs/retry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runId }),
      });
      if (!res.ok) throw new Error("Retry failed");
      const workspace = await res.json() as AutomationWorkspacePayload;
      hydrateWorkspace(workspace);
      setRuns((prev) => prev.map((run) => run.id === runId ? { ...run, status: "running" } : run));
      setDataSource("database");
      showToast("실행을 재시도합니다.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "재시도 요청 실패";
      showToast(message);
    }
  }, [dataSource, showToast]);

  const handleAttentionClick = async (item: AttentionItemData) => {
    if (item.scheduleId) setSelectedId(item.scheduleId);

    if (item.action === "retry") {
      await handleRetryRun(item.scheduleId ?? "");
      return;
    }

    setActiveAttentionModal(item);
  };

  const completeAttentionAction = () => {
    if (!activeAttentionModal) return;
    const item = activeAttentionModal;
    setAttentionItems((current) => current.map((entry) => (
      entry.id === item.id ? { ...entry, status: "resolved" } : entry
    )));
    setActiveAttentionModal(null);
    showToast(item.action === "reconnect"
      ? "Google Drive 재연결을 확인했습니다."
      : "검토를 완료했습니다.");
  };

  return (
    <div className="app-shell">
      <Header
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onCreateSchedule={() => setIsCreateOpen(true)}
      />

      <main className="dashboard-main">
        <div className="dashboard-columns">
          <TodaySchedulePanel
            schedules={filteredSchedules}
            selectedId={selectedId}
            onSelect={setSelectedId}
            hasSearchQuery={Boolean(searchQuery.trim())}
          />

          <ResultWorkspace
            schedule={selectedSchedule}
            automation={isCoreAutomationSelected ? automation : undefined}
            run={selectedRun}
            runs={isCoreAutomationSelected ? runs : []}
            memoryItems={isCoreAutomationSelected ? memoryItems : []}
            memorySnapshots={isCoreAutomationSelected ? memorySnapshots : []}
            memoryEvents={isCoreAutomationSelected ? memoryEvents : []}
            promptVersions={isCoreAutomationSelected ? promptVersions : []}
            promptPreview={isCoreAutomationSelected ? promptPreview : ""}
            pendingUpdate={isCoreAutomationSelected ? pendingUpdate : null}
            isRunning={isCoreAutomationSelected && isRunning}
            isSavingMemory={isSavingMemory}
            isRestoringMemory={isRestoringMemory}
            onRun={handleManualRun}
            onProposeUpdate={handleProposeMemoryUpdate}
            onPendingNoteChange={handlePendingNoteChange}
            onApplyPendingUpdate={handleApplyMemoryUpdate}
            displayRaw={displayRaw}
            onCancelPendingUpdate={() => setPendingUpdate(null)}
            onRestoreMemory={handleRestoreMemory}
          />
        </div>

        <details className="panel calendar-disclosure">
          <summary>
            <span>
              <strong>전체 주간 일정</strong>
              <small>다음 실행 {automation.nextRunAt} · {schedules.length}개 자동화</small>
            </span>
            <span>캘린더 보기</span>
          </summary>
          <WeeklyExecutionCalendar
            schedules={schedules}
            selectedId={selectedId}
            weekStart={weekStart}
            onWeekChange={handleWeekChange}
            onSelect={setSelectedId}
          />
        </details>

        <AttentionPanel
          items={attentionItems}
          onSelectSchedule={setSelectedId}
          onAction={handleAttentionClick}
        />
      </main>

      <SchedioScheduler
        automationId={automation.id}
        name={automation.name}
        scheduleLabel={automation.scheduleLabel}
        nextRunAt={automation.nextRunAt}
        runs={runs}
        onManualRun={handleManualRun}
        onRetryRun={handleRetryRun}
        isCurrentlyRunning={isRunning}
      />

      {isCreateOpen ? (
        <CreateScheduleDialog onClose={() => setIsCreateOpen(false)} onSave={handleCreateSchedule} />
      ) : null}

      {activeAttentionModal ? (
        <ModalDialog
          title={activeAttentionModal.action === "reconnect" ? "Google Drive 다시 연결" : "결과 검토"}
          description={activeAttentionModal.description}
          onClose={() => setActiveAttentionModal(null)}
          labelledBy="attention-modal-title"
          footer={
            <>
              <button className="secondary-button" type="button" onClick={() => setActiveAttentionModal(null)}>취소</button>
              <button className="primary-button" type="button" onClick={completeAttentionAction}>
                {activeAttentionModal.action === "reconnect" ? "연결 확인" : "검토 완료"}
              </button>
            </>
          }
        >
          <div className="attention-modal-content">
            <span className="modal-illustration" aria-hidden="true">
              {activeAttentionModal.action === "reconnect"
                ? <Link2 size={24} />
                : <ShieldCheck size={25} />}
            </span>
            <div>
              <strong>{activeAttentionModal.title}</strong>
              <p>
                {activeAttentionModal.action === "reconnect"
                  ? "MVP에서는 외부 인증 대신 연결 확인 상태만 갱신합니다."
                  : "검토 결과를 확인한 것으로 표시하고 작업을 완료 상태로 전환합니다."}
              </p>
            </div>
          </div>
        </ModalDialog>
      ) : null}

      <div className={`toast ${toast ? "visible" : ""}`} role="status" aria-live="polite" aria-atomic="true">
        <CheckCircle2 size={18} aria-hidden="true" />
        <span>{toast}</span>
      </div>

      <span className="sr-only" data-testid="memory-event-count">{memoryEvents.length}</span>
      <span className="sr-only" data-testid="user-update-count">{userUpdates.length}</span>
      <span className="sr-only" data-testid="workspace-data-source">{dataSource}</span>

      {/* ✅ Loop 4 수정: Hydration 경고 방지를 위해 조건부 렌더링으로 변경 */}
      {isPromptHistoryOpen && (
        <PromptHistoryModal
          versions={promptVersions}
          currentVersion={promptVersion}
          onClose={handlePromptHistoryClose}
          onRestore={handleRestorePrompt}
        />
      )}
    </div>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";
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
import { ResultWorkspace } from "./ResultWorkspace";
import { TodaySchedulePanel } from "./TodaySchedulePanel";
import { WeeklyExecutionCalendar } from "./WeeklyExecutionCalendar";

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
  const [dataSource, setDataSource] = useState<"loading" | "database" | "fallback">("loading");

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

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2600);
  };

  const handleWeekChange = (direction: -1 | 0 | 1) => {
    setWeekStart(direction === 0 ? new Date(DEMO_WEEK_START) : addDays(weekStart, direction * 7));
  };

  const handleCreateSchedule = (draft: ScheduleDraft) => {
    const schedule: ScheduleItem = {
      id: `schedule-${Date.now()}`,
      title: draft.title,
      time: draft.time,
      date: "2025-05-20",
      displayDate: "2025.05.20 (화)",
      recurrence: draft.recurrence,
      owner: draft.owner,
      model: "GPT-4o mini",
      status: "scheduled",
    };

    setSchedules((current) => [...current, schedule].sort((a, b) => a.time.localeCompare(b.time)));
    setSelectedId(schedule.id);
    setWeekStart(new Date(DEMO_WEEK_START));
    setIsCreateOpen(false);
    showToast(`“${schedule.title}” 자동화가 추가되었습니다.`);
  };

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

  const handleApplyMemoryUpdate = async () => {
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
  };

  const handleManualRun = async () => {
    if (isRunning) return;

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
    }
  };

  const handleRestoreMemory = async (version: number) => {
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
  };

  const handleAttentionAction = (item: AttentionItemData) => {
    if (item.scheduleId) setSelectedId(item.scheduleId);

    if (item.action === "retry") {
      setAttentionItems((current) => current.map((entry) => (
        entry.id === item.id ? { ...entry, status: "running" } : entry
      )));
      showToast("지식 요약 리포트를 다시 실행하고 있습니다.");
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
          onAction={handleAttentionAction}
        />
      </main>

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
    </div>
  );
}

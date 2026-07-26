"use client";

import {
  AlertCircle,
  CheckCircle2,
  Link2,
  LoaderCircle,
  RefreshCcw,
  ShieldCheck,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ClientApiError,
  schedioApi,
} from "@/lib/client/schedioApi";
import { calculateNextRunAt } from "@/lib/schedule";
import type {
  AttentionItem,
  Automation,
  AutomationWorkspacePayload,
  CreateAutomationInput,
  DashboardPayload,
} from "@/types/automation";
import type {
  ScheduleItem,
  ScheduleStatus,
} from "@/types/schedule";
import { AttentionPanel } from "./AttentionPanel";
import { ApprovalInbox } from "./ApprovalInbox";
import { AutomationDetailPanel } from "./AutomationDetailPanel";
import { CreateScheduleDialog } from "./CreateScheduleDialog";
import { Header } from "./Header";
import { ModalDialog } from "./ModalDialog";
import { TodaySchedulePanel } from "./TodaySchedulePanel";
import { WeeklyExecutionCalendar } from "./WeeklyExecutionCalendar";

type LoadState = "loading" | "ready" | "offline" | "forbidden" | "error";
type Toast = { message: string; tone: "success" | "error" };
type PendingAttentionAction = {
  item: AttentionItem;
  action: "review" | "reconnect";
};

function addDays(date: Date, amount: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function startOfWeek(date: Date) {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  const day = next.getDay();
  next.setDate(next.getDate() - (day === 0 ? 6 : day - 1));
  return next;
}

function localizedDateKey(iso: string, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso));
  const value = (type: Intl.DateTimeFormatPartTypes) => (
    parts.find((part) => part.type === type)?.value ?? ""
  );
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function runStatusToScheduleStatus(
  workspace: AutomationWorkspacePayload | undefined,
): ScheduleStatus | undefined {
  const status = workspace?.runs[0]?.status;
  if (status === "running") return "running";
  if (status === "failed") return "failed";
  if (status === "review_required") return "review_required";
  if (status === "succeeded") return "completed";
  if (status === "canceled") return "paused";
  return undefined;
}

function toScheduleItem(
  automation: Automation,
  selectedWorkspace?: AutomationWorkspacePayload,
): ScheduleItem {
  const isSelected = selectedWorkspace?.automation.id === automation.id;
  const status = automation.status === "paused"
    ? "paused"
    : isSelected
      ? runStatusToScheduleStatus(selectedWorkspace) ?? "scheduled"
      : "scheduled";
  const date = localizedDateKey(automation.nextRunAt, automation.timezone);
  const latestRun = isSelected ? selectedWorkspace?.runs[0] : undefined;

  return {
    id: automation.id,
    title: automation.name,
    time: automation.time,
    date,
    displayDate: new Date(automation.nextRunAt).toLocaleString("ko-KR", {
      timeZone: automation.timezone,
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
    }),
    recurrence: automation.scheduleLabel,
    owner: automation.owner,
    model: automation.model,
    status,
    duration: latestRun?.durationMs
      ? `${Math.max(1, Math.round(latestRun.durationMs / 1000))}초`
      : undefined,
  };
}

function calendarOccurrences(
  automations: Automation[],
  selectedWorkspace: AutomationWorkspacePayload | undefined,
  weekStart: Date,
) {
  const rangeStart = new Date(weekStart);
  rangeStart.setMilliseconds(-1);
  const rangeEnd = addDays(weekStart, 7);
  const items: ScheduleItem[] = [];

  for (const automation of automations) {
    if (automation.status !== "active") {
      items.push(toScheduleItem(automation, selectedWorkspace));
      continue;
    }
    let cursor = rangeStart.toISOString();
    for (let count = 0; count < 32; count += 1) {
      const nextRunAt = calculateNextRunAt(cursor, {
        scheduleKind: automation.scheduleKind,
        weekdays: automation.weekdays,
        time: automation.time,
        timezone: automation.timezone,
        holidayPolicy: automation.holidayPolicy,
        holidays: automation.holidays,
      });
      if (new Date(nextRunAt) >= rangeEnd) break;
      const base = toScheduleItem(automation, selectedWorkspace);
      items.push({
        ...base,
        date: localizedDateKey(nextRunAt, automation.timezone),
        status: nextRunAt === automation.nextRunAt ? base.status : "scheduled",
      });
      cursor = nextRunAt;
    }
  }
  return items;
}

function loadErrorState(error: unknown): LoadState {
  if (error instanceof ClientApiError && [401, 403].includes(error.status)) {
    return "forbidden";
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) return "offline";
  return "error";
}

export function SchedioDashboard() {
  const [dashboard, setDashboard] = useState<DashboardPayload>();
  const [selectedId, setSelectedId] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<ScheduleStatus | "all">("all");
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [attentionBusyId, setAttentionBusyId] = useState("");
  const [pendingAttention, setPendingAttention] = useState<PendingAttentionAction>();
  const [toast, setToast] = useState<Toast>();
  const toastTimer = useRef<number | undefined>(undefined);
  const selectedIdRef = useRef("");
  const loadSequence = useRef(0);

  const showMessage = useCallback((
    message: string,
    tone: "success" | "error" = "success",
  ) => {
    setToast({ message, tone });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(undefined), 3200);
  }, []);
  const closeCreateDialog = useCallback(() => {
    setIsCreateOpen(false);
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLButtonElement>('[data-testid="open-create-automation"]')?.focus();
    });
  }, []);

  const loadDashboard = useCallback(async (
    targetId?: string,
    options: { quiet?: boolean } = {},
  ) => {
    const sequence = ++loadSequence.current;
    if (!options.quiet) setLoadState("loading");
    try {
      const payload = await schedioApi.dashboard(targetId);
      if (sequence !== loadSequence.current) return undefined;
      setDashboard(payload);
      setSelectedId(payload.selected?.automation.id ?? payload.automations[0]?.id ?? "");
      setLoadState("ready");
      return payload;
    } catch (error) {
      if (sequence !== loadSequence.current) return undefined;
      setLoadState(loadErrorState(error));
      if (options.quiet) {
        showMessage(
          error instanceof Error ? error.message : "최신 상태를 불러오지 못했습니다.",
          "error",
        );
      }
      return undefined;
    }
  }, [showMessage]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    let active = true;
    void schedioApi.dashboard().then((payload) => {
      if (!active) return;
      setDashboard(payload);
      setSelectedId(payload.selected?.automation.id ?? payload.automations[0]?.id ?? "");
      setLoadState("ready");
    }).catch((error: unknown) => {
      if (active) setLoadState(loadErrorState(error));
    });
    const onOnline = () => void loadDashboard(selectedIdRef.current || undefined);
    const onOffline = () => setLoadState("offline");
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      active = false;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, [loadDashboard]);

  const workspace = dashboard?.selected;
  const schedules = useMemo(() => (
    (dashboard?.automations ?? [])
      .filter((automation) => automation.status !== "archived")
      .map((automation) => toScheduleItem(automation, workspace))
      .sort((left, right) => (
        `${left.date}T${left.time}`.localeCompare(`${right.date}T${right.time}`)
      ))
  ), [dashboard?.automations, workspace]);

  const filteredSchedules = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase("ko-KR");
    return schedules.filter((schedule) => {
      const matchesStatus = statusFilter === "all" || schedule.status === statusFilter;
      const matchesQuery = !query
        || schedule.title.toLocaleLowerCase("ko-KR").includes(query)
        || schedule.owner.toLocaleLowerCase("ko-KR").includes(query);
      return matchesStatus && matchesQuery;
    });
  }, [schedules, searchQuery, statusFilter]);

  const weeklySchedules = useMemo(() => calendarOccurrences(
    (dashboard?.automations ?? []).filter((automation) => automation.status !== "archived"),
    workspace,
    weekStart,
  ), [dashboard?.automations, weekStart, workspace]);

  const selectedSchedule = schedules.find((schedule) => schedule.id === selectedId);

  const selectAutomation = useCallback(async (automationId: string) => {
    setSelectedId(automationId);
    await loadDashboard(automationId);
  }, [loadDashboard]);

  function handleWeekChange(direction: -1 | 0 | 1) {
    setWeekStart((current) => (
      direction === 0
        ? startOfWeek(new Date())
        : addDays(current, direction * 7)
    ));
  }

  async function createAutomation(input: CreateAutomationInput) {
    const created = await schedioApi.createAutomation(input);
    setIsCreateOpen(false);
    const payload = await loadDashboard(created.automation.id, { quiet: true });
    if (payload) {
      setWeekStart(startOfWeek(new Date(created.automation.nextRunAt)));
      showMessage(`‘${created.automation.name}’ 자동화를 만들었습니다.`);
    }
  }

  function updateWorkspace(nextWorkspace: AutomationWorkspacePayload) {
    setDashboard((current) => {
      if (!current) return current;
      return {
        ...current,
        selected: nextWorkspace,
        automations: current.automations.map((automation) => (
          automation.id === nextWorkspace.automation.id
            ? nextWorkspace.automation
            : automation
        )),
        attentionItems: [
          ...current.attentionItems.filter((item) => item.automationId !== nextWorkspace.automation.id),
          ...nextWorkspace.attentionItems,
        ],
      };
    });
  }

  async function completeAttentionAction(
    item: AttentionItem,
    action: "retry" | "review" | "ignore" | "reconnect",
  ) {
    setAttentionBusyId(item.id);
    try {
      await schedioApi.attentionAction(item.id, action);
      await loadDashboard(item.automationId ?? selectedId, { quiet: true });
      showMessage(
        action === "retry"
          ? "재실행을 영속 실행 큐에 등록했습니다."
          : action === "ignore"
            ? "주의 작업을 무시 처리했습니다."
            : action === "reconnect"
              ? "연결 확인 상태를 반영했습니다."
              : "검토 완료 상태를 반영했습니다.",
      );
      setPendingAttention(undefined);
    } catch (error) {
      showMessage(
        error instanceof Error ? error.message : "주의 작업을 처리하지 못했습니다.",
        "error",
      );
    } finally {
      setAttentionBusyId("");
    }
  }

  function handleAttentionAction(
    item: AttentionItem,
    action: "retry" | "review" | "ignore" | "reconnect",
  ) {
    if (action === "review" || action === "reconnect") {
      setPendingAttention({ item, action });
      return;
    }
    void completeAttentionAction(item, action);
  }

  const openAttentionCount = dashboard?.attentionItems.filter(
    (item) => item.status === "open" || item.status === "processing",
  ).length ?? 0;

  return (
    <div className="app-shell">
      <Header
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onCreateSchedule={() => setIsCreateOpen(true)}
        viewerName={dashboard?.viewer.displayName}
        attentionCount={openAttentionCount}
        onAttentionClick={() => document.getElementById("attention-inbox")?.scrollIntoView({ behavior: "smooth", block: "start" })}
      />

      <main className="dashboard-main">
        {loadState !== "ready" ? (
          <section className="panel app-state-panel" role={loadState === "loading" ? "status" : "alert"}>
            {loadState === "loading" ? (
              <>
                <LoaderCircle className="spin" aria-hidden="true" />
                <h1>자동화 상태를 불러오는 중입니다</h1>
                <p>일정, 실행 결과와 메모리 버전을 확인하고 있습니다.</p>
              </>
            ) : (
              <>
                <AlertCircle aria-hidden="true" />
                <h1>
                  {loadState === "forbidden"
                    ? "이 작업 공간에 접근할 수 없습니다"
                    : loadState === "offline"
                      ? "네트워크 연결이 끊어졌습니다"
                      : "대시보드를 불러오지 못했습니다"}
                </h1>
                <p>
                  {loadState === "forbidden"
                    ? "로그인 상태와 작업 공간 권한을 확인해 주세요."
                    : "연결을 확인한 뒤 다시 시도해 주세요. 저장되지 않은 가짜 데이터는 표시하지 않습니다."}
                </p>
                {loadState !== "forbidden" ? (
                  <button className="secondary-button" type="button" onClick={() => void loadDashboard(selectedId || undefined)}>
                    <RefreshCcw size={15} aria-hidden="true" /> 다시 불러오기
                  </button>
                ) : null}
              </>
            )}
          </section>
        ) : (
          <>
            <div className="dashboard-columns">
              <TodaySchedulePanel
                schedules={filteredSchedules}
                selectedId={selectedId}
                onSelect={(id) => void selectAutomation(id)}
                hasSearchQuery={Boolean(searchQuery.trim())}
                statusFilter={statusFilter}
                onStatusFilterChange={setStatusFilter}
              />

              {workspace && selectedSchedule ? (
                <AutomationDetailPanel
                  key={workspace.automation.id}
                  workspace={workspace}
                  schedule={selectedSchedule}
                  onWorkspaceChange={updateWorkspace}
                  onRefresh={async () => {
                    await loadDashboard(workspace.automation.id, { quiet: true });
                  }}
                  onArchived={async () => {
                    await loadDashboard(undefined, { quiet: true });
                    showMessage("자동화를 보관했습니다.");
                  }}
                  onMessage={showMessage}
                />
              ) : (
                <section className="panel no-automation-panel">
                  <h1>첫 자동화를 만들어 보세요</h1>
                  <p>일정, 프롬프트와 초기 메모리를 미리 확인한 뒤 활성화할 수 있습니다.</p>
                  <button className="primary-button" type="button" onClick={() => setIsCreateOpen(true)}>
                    새 자동화 만들기
                  </button>
                </section>
              )}
            </div>

            <details className="panel calendar-disclosure">
              <summary>
                <span>
                  <strong>전체 주간 일정</strong>
                  <small>
                    {workspace
                      ? `다음 실행 ${new Date(workspace.automation.nextRunAt).toLocaleString("ko-KR", {
                          timeZone: workspace.automation.timezone,
                        })} · 자동화 ${schedules.length}개`
                      : "등록된 자동화가 없습니다"}
                  </small>
                </span>
                <span>캘린더 보기</span>
              </summary>
              <WeeklyExecutionCalendar
                schedules={weeklySchedules}
                selectedId={selectedId}
                weekStart={weekStart}
                onWeekChange={handleWeekChange}
                onSelect={(id) => void selectAutomation(id)}
              />
            </details>

            <div id="attention-inbox">
              <AttentionPanel
                items={dashboard?.attentionItems ?? []}
                busyId={attentionBusyId}
                onSelectSchedule={(id) => void selectAutomation(id)}
                onAction={handleAttentionAction}
              />
            </div>
            <ApprovalInbox
              onChanged={async (automationId) => { await loadDashboard(automationId, { quiet: true }); }}
              onMessage={showMessage}
            />
          </>
        )}
      </main>

      {isCreateOpen ? (
        <CreateScheduleDialog
          onClose={closeCreateDialog}
          onPreview={schedioApi.previewAutomation}
          onSave={createAutomation}
        />
      ) : null}

      {pendingAttention ? (
        <ModalDialog
          title={pendingAttention.action === "reconnect" ? "연결 상태 확인" : "결과 검토 완료"}
          description={pendingAttention.item.description}
          onClose={() => setPendingAttention(undefined)}
          labelledBy="attention-confirmation-title"
          footer={(
            <>
              <button className="secondary-button" type="button" onClick={() => setPendingAttention(undefined)}>
                취소
              </button>
              <button
                className="primary-button"
                type="button"
                onClick={() => void completeAttentionAction(
                  pendingAttention.item,
                  pendingAttention.action,
                )}
              >
                확인
              </button>
            </>
          )}
        >
          <div className="attention-modal-content">
            <span className="modal-illustration" aria-hidden="true">
              {pendingAttention.action === "reconnect"
                ? <Link2 size={24} />
                : <ShieldCheck size={24} />}
            </span>
            <div>
              <strong>{pendingAttention.item.title}</strong>
              <p>
                외부 연결이나 검토 자체는 MVP 범위에서 수행하지 않습니다.
                확인 결과만 감사 가능한 상태 변경으로 저장합니다.
              </p>
            </div>
          </div>
        </ModalDialog>
      ) : null}

      <div
        className={`toast ${toast ? "visible" : ""} ${toast?.tone === "error" ? "toast-error" : ""}`}
        role={toast?.tone === "error" ? "alert" : "status"}
        aria-live="polite"
        aria-atomic="true"
      >
        {toast?.tone === "error"
          ? <AlertCircle size={18} aria-hidden="true" />
          : <CheckCircle2 size={18} aria-hidden="true" />}
        <span>{toast?.message}</span>
      </div>
    </div>
  );
}

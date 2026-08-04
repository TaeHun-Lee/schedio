"use client";

import {
  AlertCircle,
  Brain,
  CalendarDays,
  CheckCircle2,
  FileText,
  Link2,
  LoaderCircle,
  RefreshCcw,
  ShieldCheck,
  Workflow,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  ClientApiError,
  schedioApi,
} from "@/lib/client/schedioApi";
import {
  createNewArtifactDiscoverySession,
  createVisibilityRefreshController,
  dashboardArtifactDiscoveryScope,
  detailFocusKey,
  exactUnreadArtifactLoadMatches,
  findExactPendingUnreadOccurrence,
  LatestRequestGate,
  newArtifactAnnouncement,
  occurrenceRunSelectionMode,
  pendingApprovalDetailTarget,
  PRODUCT_NAVIGATION,
  projectMobileNavBadges,
  projectUnreadArtifactIdsAfterExactLoad,
  resolveDashboardDateRange,
  resolveLocalDashboardDateRange,
  type ProductArea,
  type ExactArtifactLoadIdentity,
  type PendingUnreadArtifactIdentity,
} from "@/lib/occurrenceShell";
import { calculateNextRunAt } from "@/lib/schedule";
import type { AdapterOperationalMetrics } from "@/lib/adapterObservability";
import type {
  AttentionItem,
  Automation,
  AutomationWorkspacePayload,
  CreateAutomationInput,
  DashboardDateRange,
  DashboardOccurrence,
  DashboardPendingApproval,
  DashboardPayload,
} from "@/types/automation";
import type {
  ScheduleItem,
  ScheduleStatus,
} from "@/types/schedule";
import { AttentionPanel } from "./AttentionPanel";
import { ApprovalInbox } from "./ApprovalInbox";
import {
  AutomationDetailPanel,
  type AutomationDetailFocus,
} from "./AutomationDetailPanel";
import { CreateScheduleDialog } from "./CreateScheduleDialog";
import { Header } from "./Header";
import { ModalDialog } from "./ModalDialog";
import { TodaySchedulePanel } from "./TodaySchedulePanel";
import {
  ReportHistoryPanel,
  TodayOccurrencePanel,
} from "./TodayOccurrencePanel";
import { WeeklyExecutionCalendar } from "./WeeklyExecutionCalendar";

type LoadState = "loading" | "ready" | "offline" | "forbidden" | "error";
type AdapterMetricsLoadState = "loading" | "ready" | "error";
type BackgroundRefreshState = "idle" | "retrying";
type OccurrenceRangeState = "loading" | "ready" | "error";
type Toast = { message: string; tone: "success" | "error" };
type DashboardLoadResult =
  | { outcome: "applied"; payload: DashboardPayload }
  | { outcome: "superseded" }
  | { outcome: "failed"; errorState: LoadState };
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
  const projectedRunAt = automation.nextRunAt ?? automation.updatedAt;
  const date = localizedDateKey(projectedRunAt, automation.timezone);
  const latestRun = isSelected ? selectedWorkspace?.runs[0] : undefined;

  return {
    id: automation.id,
    title: automation.name,
    time: automation.time,
    date,
    displayDate: automation.nextRunAt
      ? new Date(automation.nextRunAt).toLocaleString("ko-KR", {
          timeZone: automation.timezone,
          month: "2-digit",
          day: "2-digit",
          weekday: "short",
        })
      : "다음 실행 없음",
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
    if (!automation.nextRunAt) continue;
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

export function AdapterObservabilityPanel({
  metrics,
  state,
  onRetry,
}: {
  metrics?: AdapterOperationalMetrics;
  state: AdapterMetricsLoadState;
  onRetry: () => void;
}) {
  return (
    <section className="panel attention-panel" aria-labelledby="adapter-observability-title" data-testid="adapter-observability-panel">
      <div className="attention-heading">
        <div>
          <h2 id="adapter-observability-title">데이터 수집 상태</h2>
          <span>24시간</span>
        </div>
        <p>연결된 데이터 소스별 수집 결과, 지연과 최신성을 확인합니다. 저장된 데이터의 재사용은 새 수집으로 계산하지 않습니다.</p>
      </div>
      {state === "loading" ? (
        <div className="empty-state attention-empty-state" role="status" data-testid="adapter-observability-loading">
          <LoaderCircle className="spin" size={18} aria-hidden="true" />
          <p>데이터 수집 상태를 불러오는 중입니다.</p>
        </div>
      ) : state === "error" ? (
        <div className="empty-state attention-empty-state" role="alert" data-testid="adapter-observability-error">
          <p>데이터 수집 상태를 불러오지 못했습니다.</p>
          <button className="secondary-button" type="button" onClick={onRetry}>다시 시도</button>
        </div>
      ) : metrics && (metrics.adapters.length || metrics.unobservedSnapshotCount) ? (
        <div className="attention-list" data-testid="adapter-observability-populated">
          {metrics.unobservedSnapshotCount ? (
            <article className="attention-item attention-open">
              <span className="attention-copy">
                <strong>관측 계약 이전 snapshot</strong>
                <span>{metrics.unobservedSnapshotCount.toLocaleString()}건 · 성공 0건으로 환산하지 않음</span>
              </span>
            </article>
          ) : null}
          {metrics.adapters.map((adapter) => (
            <article
              className="attention-item"
              key={`${adapter.adapterId}:${adapter.version}:${adapter.implementationDigest}`}
              data-testid="adapter-observability-item"
            >
              <span className="attention-copy">
                <strong>{adapter.adapterId}@{adapter.version}</strong>
                <span>
                  수집 {adapter.collectedAttempts.toLocaleString()}회 · 재사용 {adapter.reusedCount.toLocaleString()}회 ·
                  성공 {adapter.outcomes.succeeded.toLocaleString()} / 부분 {adapter.outcomes.partial.toLocaleString()} / 실패 {adapter.outcomes.failed.toLocaleString()}
                </span>
                <span>
                  지연 p50 {adapter.latencyMs.p50 === null ? "—" : `${adapter.latencyMs.p50.toLocaleString()}ms`} ·
                  p95 {adapter.latencyMs.p95 === null ? "—" : `${adapter.latencyMs.p95.toLocaleString()}ms`} ·
                  fresh {adapter.freshness.fresh.toLocaleString()} / stale {adapter.freshness.stale.toLocaleString()} / unknown {adapter.freshness.unknown.toLocaleString()}
                </span>
                {adapter.errors.length ? (
                  <span>오류 {adapter.errors.map(({ code, count }) => `${code} ${count}`).join(" · ")}</span>
                ) : null}
              </span>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state attention-empty-state" data-testid="adapter-observability-empty">
          <p>최근 24시간에 새로 수집한 데이터가 없습니다.</p>
        </div>
      )}
    </section>
  );
}

export function SchedioDashboard() {
  const [initialTodayRange] = useState<DashboardDateRange>(() => resolveLocalDashboardDateRange());
  const [reportsRange, setReportsRange] = useState<DashboardDateRange>(initialTodayRange);
  const [activeDashboardRange, setActiveDashboardRange] = useState<DashboardDateRange>(initialTodayRange);
  const [appliedOccurrenceRangeIdentity, setAppliedOccurrenceRangeIdentity] = useState("");
  const [occurrenceRangeState, setOccurrenceRangeState] = useState<OccurrenceRangeState>("loading");
  const [dashboard, setDashboard] = useState<DashboardPayload>();
  const [productArea, setProductAreaState] = useState<ProductArea>("today");
  const [detailFocus, setDetailFocus] = useState<AutomationDetailFocus>();
  const [selectedId, setSelectedId] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<ScheduleStatus | "all">("all");
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [attentionBusyId, setAttentionBusyId] = useState("");
  const [pendingAttention, setPendingAttention] = useState<PendingAttentionAction>();
  const [toast, setToast] = useState<Toast>();
  const [unreadArtifactIds, setUnreadArtifactIds] = useState<string[]>([]);
  const [artifactAnnouncement, setArtifactAnnouncement] = useState("");
  const [adapterMetrics, setAdapterMetrics] = useState<AdapterOperationalMetrics>();
  const [adapterMetricsState, setAdapterMetricsState] = useState<AdapterMetricsLoadState>("loading");
  const [backgroundRefreshState, setBackgroundRefreshState] = useState<BackgroundRefreshState>("idle");
  const toastTimer = useRef<number | undefined>(undefined);
  const selectedIdRef = useRef("");
  const todayRangeRef = useRef(initialTodayRange);
  const reportsRangeRef = useRef(reportsRange);
  const activeDashboardRangeRef = useRef(activeDashboardRange);
  const activeProductAreaRef = useRef<ProductArea>("today");
  const appliedOccurrenceRangeIdentityRef = useRef("");
  const hasSuccessfulDashboardRef = useRef(false);
  const requestGate = useRef(new LatestRequestGate());
  const detailFocusSequence = useRef(0);
  const artifactDiscoverySessionRef = useRef(createNewArtifactDiscoverySession());
  const artifactAnnouncementSequenceRef = useRef(0);
  const unreadOccurrencesRef = useRef(new Map<string, DashboardOccurrence>());
  const pendingUnreadArtifactOpenRef = useRef<PendingUnreadArtifactIdentity | undefined>(undefined);
  const adapterMetricsRequest = useRef(0);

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

  const loadAdapterMetrics = useCallback(async () => {
    const sequence = ++adapterMetricsRequest.current;
    setAdapterMetricsState("loading");
    try {
      const payload = await schedioApi.operationalMetrics();
      if (sequence !== adapterMetricsRequest.current) return;
      setAdapterMetrics(payload.adapterMetrics);
      setAdapterMetricsState("ready");
    } catch {
      if (sequence !== adapterMetricsRequest.current) return;
      setAdapterMetricsState("error");
    }
  }, []);

  const loadDashboard = useCallback(async (
    targetId?: string,
    options: {
      quiet?: boolean;
      background?: boolean;
      range?: DashboardDateRange;
      rangeTransition?: boolean;
    } = {},
  ): Promise<DashboardLoadResult> => {
    const sequence = requestGate.current.begin();
    if (!options.quiet) setLoadState("loading");
    const range = options.range ?? activeDashboardRangeRef.current;
    const requestedRangeIdentity = dashboardArtifactDiscoveryScope(range);
    try {
      const payload = await schedioApi.dashboard(targetId, range);
      if (!requestGate.current.isCurrent(sequence)) return { outcome: "superseded" };
      if (dashboardArtifactDiscoveryScope(activeDashboardRangeRef.current) !== requestedRangeIdentity) {
        return { outcome: "superseded" };
      }
      if (dashboardArtifactDiscoveryScope(payload.range) !== requestedRangeIdentity) {
        throw new Error("요청한 날짜 범위와 다른 대시보드 응답을 적용하지 않았습니다.");
      }
      const newArtifactIds = artifactDiscoverySessionRef.current.observe(
        dashboardArtifactDiscoveryScope(payload.range),
        payload.occurrences,
      );
      if (newArtifactIds.length) {
        for (const occurrence of payload.occurrences) {
          if (occurrence.artifactId && newArtifactIds.includes(occurrence.artifactId)) {
            unreadOccurrencesRef.current.set(occurrence.artifactId, occurrence);
          }
        }
        setUnreadArtifactIds((current) => [
          ...current,
          ...newArtifactIds.filter((id) => !current.includes(id)),
        ]);
        artifactAnnouncementSequenceRef.current += 1;
        setArtifactAnnouncement(newArtifactAnnouncement(
          newArtifactIds.length,
          artifactAnnouncementSequenceRef.current,
        ));
      }
      setDashboard(payload);
      appliedOccurrenceRangeIdentityRef.current = requestedRangeIdentity;
      setAppliedOccurrenceRangeIdentity(requestedRangeIdentity);
      setOccurrenceRangeState("ready");
      const nextSelectedId = payload.selected?.automation.id ?? payload.automations[0]?.id ?? "";
      selectedIdRef.current = nextSelectedId;
      setSelectedId(nextSelectedId);
      hasSuccessfulDashboardRef.current = true;
      setBackgroundRefreshState("idle");
      setLoadState("ready");
      return { outcome: "applied", payload };
    } catch (error) {
      if (!requestGate.current.isCurrent(sequence)) return { outcome: "superseded" };
      const errorState = loadErrorState(error);
      const preserveDashboard = Boolean(
        (options.background || options.rangeTransition)
        && hasSuccessfulDashboardRef.current
        && errorState !== "forbidden",
      );
      if (
        dashboardArtifactDiscoveryScope(activeDashboardRangeRef.current) === requestedRangeIdentity
        && (options.rangeTransition
          || appliedOccurrenceRangeIdentityRef.current !== requestedRangeIdentity)
      ) {
        setOccurrenceRangeState("error");
      }
      if (preserveDashboard) {
        setBackgroundRefreshState("retrying");
      } else {
        setLoadState(errorState);
      }
      if (options.quiet && !options.background) {
        showMessage(
          error instanceof Error ? error.message : "최신 상태를 불러오지 못했습니다.",
          "error",
        );
      }
      return { outcome: "failed", errorState };
    }
  }, [showMessage]);

  const commitProductArea = useCallback((area: ProductArea) => {
    activeProductAreaRef.current = area;
    setProductAreaState(area);
  }, []);

  const activateDashboardRange = useCallback((range: DashboardDateRange) => {
    activeDashboardRangeRef.current = range;
    setActiveDashboardRange(range);
    setOccurrenceRangeState("loading");
  }, []);

  const navigateProductArea = useCallback(async (area: ProductArea) => {
    commitProductArea(area);
    if (area !== "today" && area !== "reports") return;
    const range = area === "today"
      ? resolveLocalDashboardDateRange()
      : reportsRangeRef.current;
    if (area === "today") {
      todayRangeRef.current = range;
    }
    activateDashboardRange(range);
    await loadDashboard(selectedIdRef.current || undefined, {
      quiet: true,
      range,
      rangeTransition: true,
    });
  }, [activateDashboardRange, commitProductArea, loadDashboard]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    const initialLoadTimer = window.setTimeout(() => {
      void loadDashboard(undefined, { range: todayRangeRef.current });
      void loadAdapterMetrics();
    }, 0);
    return () => {
      window.clearTimeout(initialLoadTimer);
      adapterMetricsRequest.current += 1;
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, [loadAdapterMetrics, loadDashboard]);

  useEffect(() => {
    const gate = requestGate.current;
    const controller = createVisibilityRefreshController({
      isVisible: () => document.visibilityState === "visible",
      refresh: async () => {
        void loadAdapterMetrics();
        let range = activeDashboardRangeRef.current;
        let rangeTransition = false;
        if (activeProductAreaRef.current === "today") {
          const currentTodayRange = resolveLocalDashboardDateRange();
          if (
            dashboardArtifactDiscoveryScope(currentTodayRange)
            !== dashboardArtifactDiscoveryScope(range)
          ) {
            todayRangeRef.current = currentTodayRange;
            activateDashboardRange(currentTodayRange);
            range = currentTodayRange;
            rangeTransition = true;
          }
        }
        const result = await loadDashboard(selectedIdRef.current || undefined, {
          quiet: true,
          background: !rangeTransition,
          range,
          rangeTransition,
        });
        return result.outcome;
      },
      setTimer: (callback, delayMs) => window.setTimeout(callback, delayMs),
      clearTimer: (timerId) => window.clearTimeout(timerId),
    });
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") gate.invalidate();
      controller.visibilityChanged();
    };
    const onOnline = () => controller.online();
    const onOffline = () => {
      gate.invalidate();
      if (hasSuccessfulDashboardRef.current) setBackgroundRefreshState("retrying");
      else setLoadState("offline");
    };
    controller.start();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      gate.invalidate();
      controller.stop();
    };
  }, [activateDashboardRange, loadAdapterMetrics, loadDashboard]);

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
  const mobileNavBadges = useMemo(
    () => projectMobileNavBadges(dashboard, unreadArtifactIds),
    [dashboard, unreadArtifactIds],
  );

  const exactArtifactLoadMatchesPending = useCallback((loaded: ExactArtifactLoadIdentity) => (
    exactUnreadArtifactLoadMatches(pendingUnreadArtifactOpenRef.current, loaded)
  ), []);

  const confirmUnreadArtifactRead = useCallback((loaded: ExactArtifactLoadIdentity) => {
    if (!exactArtifactLoadMatchesPending(loaded)) return;
    const pending = pendingUnreadArtifactOpenRef.current;
    pendingUnreadArtifactOpenRef.current = undefined;
    if (pending) unreadOccurrencesRef.current.delete(pending.artifactId);
    setUnreadArtifactIds((current) => (
      projectUnreadArtifactIdsAfterExactLoad(current, pending, loaded)
    ));
  }, [exactArtifactLoadMatchesPending]);

  const reportUnreadArtifactLoadFailure = useCallback((loaded: ExactArtifactLoadIdentity) => {
    if (!exactArtifactLoadMatchesPending(loaded)) return;
    showMessage(
      "새 보고서를 열지 못했습니다. 배너에서 다시 열거나 결과 화면에서 다시 시도해 주세요.",
      "error",
    );
  }, [exactArtifactLoadMatchesPending, showMessage]);

  const selectAutomation = useCallback(async (automationId: string) => {
    commitProductArea("automations");
    setDetailFocus(undefined);
    selectedIdRef.current = automationId;
    setSelectedId(automationId);
    await loadDashboard(automationId);
  }, [commitProductArea, loadDashboard]);

  const selectOccurrence = useCallback(async (
    occurrence: DashboardOccurrence,
    pendingUnreadArtifact?: PendingUnreadArtifactIdentity,
  ) => {
    commitProductArea("automations");
    selectedIdRef.current = occurrence.automationId;
    const result = await loadDashboard(occurrence.automationId, { quiet: true });
    if (result.outcome !== "applied"
      || result.payload.selected?.automation.id !== occurrence.automationId) return false;
    const freshOccurrence = pendingUnreadArtifact
      ? findExactPendingUnreadOccurrence(result.payload.occurrences, pendingUnreadArtifact)
      : occurrence;
    if (!freshOccurrence) return false;
    setDetailFocus({
      token: ++detailFocusSequence.current,
      identity: freshOccurrence.identity,
      tab: freshOccurrence.kind === "expected"
        ? "schedules"
        : freshOccurrence.artifactId
          ? "result"
          : freshOccurrence.evidenceStates.length
            ? "evidence"
            : "runs",
      runId: freshOccurrence.runId,
      runSelectionMode: occurrenceRunSelectionMode(freshOccurrence),
    });
    return true;
  }, [commitProductArea, loadDashboard]);

  const openUnreadReport = useCallback(() => {
    const artifactId = unreadArtifactIds.at(-1);
    const occurrence = artifactId ? unreadOccurrencesRef.current.get(artifactId) : undefined;
    if (!artifactId || !occurrence?.runId) {
      showMessage("새 보고서의 정확한 실행 정보를 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.", "error");
      return;
    }
    const pending: PendingUnreadArtifactIdentity = {
      automationId: occurrence.automationId,
      occurrenceIdentity: occurrence.identity,
      runId: occurrence.runId,
      artifactId,
    };
    pendingUnreadArtifactOpenRef.current = pending;
    void selectOccurrence(occurrence, pending).then((selected) => {
      if (selected || !exactUnreadArtifactLoadMatches(pendingUnreadArtifactOpenRef.current, pending)) return;
      pendingUnreadArtifactOpenRef.current = undefined;
      showMessage("새 보고서를 열지 못했습니다. 배너에서 다시 시도해 주세요.", "error");
    });
  }, [selectOccurrence, showMessage, unreadArtifactIds]);

  const openMemoryQuickAction = useCallback(async () => {
    const automationId = selectedIdRef.current;
    if (!automationId) return;
    commitProductArea("automations");
    if (dashboard?.selected?.automation.id !== automationId) {
      const result = await loadDashboard(automationId, { quiet: true });
      if (result.outcome !== "applied"
        || result.payload.selected?.automation.id !== automationId) return;
    }
    setDetailFocus({
      token: ++detailFocusSequence.current,
      identity: `memory-quick:${automationId}`,
      tab: "memory",
      focusTarget: "memory-update",
    });
  }, [commitProductArea, dashboard?.selected?.automation.id, loadDashboard]);

  const selectPendingApproval = useCallback(async (item: DashboardPendingApproval) => {
    commitProductArea("automations");
    selectedIdRef.current = item.automationId;
    const result = await loadDashboard(item.automationId, { quiet: true });
    if (result.outcome !== "applied"
      || result.payload.selected?.automation.id !== item.automationId) return;
    setDetailFocus({
      token: ++detailFocusSequence.current,
      ...pendingApprovalDetailTarget(item),
    });
  }, [commitProductArea, loadDashboard]);

  const changeDashboardRange = useCallback(async (range: DashboardDateRange) => {
    try {
      const normalized = resolveDashboardDateRange(range);
      reportsRangeRef.current = normalized;
      setReportsRange(normalized);
      activateDashboardRange(normalized);
      await loadDashboard(selectedIdRef.current || undefined, {
        quiet: true,
        range: normalized,
        rangeTransition: true,
      });
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "기간을 적용하지 못했습니다.", "error");
    }
  }, [activateDashboardRange, loadDashboard, showMessage]);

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
    commitProductArea("automations");
    setDetailFocus(undefined);
    selectedIdRef.current = created.automation.id;
    const result = await loadDashboard(created.automation.id, { quiet: true });
    if (result.outcome === "applied") {
      if (created.automation.nextRunAt) {
        setWeekStart(startOfWeek(new Date(created.automation.nextRunAt)));
      }
      showMessage(`‘${created.automation.name}’ 자동화를 만들었습니다.`);
    }
  }

  function updateWorkspace(nextWorkspace: AutomationWorkspacePayload) {
    requestGate.current.invalidate();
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
  const activeOccurrenceRangeIdentity = dashboardArtifactDiscoveryScope(activeDashboardRange);
  const occurrenceRangeApplied = occurrenceRangeState === "ready"
    && appliedOccurrenceRangeIdentity === activeOccurrenceRangeIdentity;
  const visibleOccurrences = occurrenceRangeApplied ? dashboard?.occurrences ?? [] : [];

  return (
    <div className="app-shell">
      <Header
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onCreateSchedule={() => setIsCreateOpen(true)}
        attentionCount={openAttentionCount}
        onAttentionClick={() => {
          commitProductArea("approvals");
          window.requestAnimationFrame(() => document.getElementById("attention-inbox")?.focus());
        }}
      />

      <nav className="product-navigation" aria-label="제품 주요 화면">
        {PRODUCT_NAVIGATION.map(({ id, label }, index) => {
          const badge = mobileNavBadges[id];
          const ProductAreaIcon = id === "today"
            ? CalendarDays
            : id === "reports"
              ? FileText
              : id === "automations"
                ? Workflow
                : ShieldCheck;
          return (
          <button
            key={id}
            type="button"
            aria-current={productArea === id ? "page" : undefined}
            aria-label={label}
            aria-describedby={badge ? `nav-badge-description-${id}` : undefined}
            data-product-area={id}
            className={productArea === id ? "active" : ""}
            onClick={() => void navigateProductArea(id)}
            onKeyDown={(event) => {
              const nextIndex = event.key === "ArrowRight"
                ? (index + 1) % PRODUCT_NAVIGATION.length
                : event.key === "ArrowLeft"
                  ? (index - 1 + PRODUCT_NAVIGATION.length) % PRODUCT_NAVIGATION.length
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? PRODUCT_NAVIGATION.length - 1
                      : -1;
              if (nextIndex < 0) return;
              event.preventDefault();
              const nextArea = PRODUCT_NAVIGATION[nextIndex].id;
              void navigateProductArea(nextArea);
              document.querySelector<HTMLButtonElement>(`[data-product-area="${nextArea}"]`)?.focus();
            }}
          >
            <ProductAreaIcon className="product-navigation-icon" size={16} aria-hidden="true" />
            <span className="product-navigation-label">{label}</span>
            {badge ? <span className="nav-badge" aria-hidden="true">{badge > 99 ? "99+" : badge}</span> : null}
            {badge ? <span className="sr-only" id={`nav-badge-description-${id}`}>{badge}건</span> : null}
          </button>
          );
        })}
      </nav>

      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {artifactAnnouncement}
      </p>
      {unreadArtifactIds.length ? (
        <div className="new-artifact-notice" data-testid="new-artifact-notice">
          <FileText size={17} aria-hidden="true" />
          <span>{unreadArtifactIds.length}개의 새 보고서를 확인할 수 있습니다.</span>
          <button className="secondary-button" type="button" onClick={openUnreadReport}>새 보고서 열기</button>
        </div>
      ) : null}
      {backgroundRefreshState === "retrying" && loadState === "ready" ? (
        <div
          className="new-artifact-notice"
          role="status"
          aria-live="polite"
          data-testid="background-refresh-status"
        >
          <RefreshCcw size={17} aria-hidden="true" />
          <span>최신 상태 연결을 다시 시도하고 있습니다. 마지막으로 확인한 내용을 유지합니다.</span>
        </div>
      ) : null}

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
            <section className="product-area" hidden={productArea !== "today"} aria-label="Today occurrence overview">
              {!occurrenceRangeApplied ? (
                <div
                  className="panel empty-state compact-empty-state"
                  role={occurrenceRangeState === "loading" ? "status" : "alert"}
                  data-testid="today-range-state"
                >
                  <p>{occurrenceRangeState === "loading"
                    ? "오늘 범위의 occurrence를 불러오는 중입니다."
                    : "오늘 범위를 불러오지 못했습니다. 이전 기간의 occurrence는 표시하지 않습니다."}</p>
                </div>
              ) : null}
              {occurrenceRangeApplied ? (
                <TodayOccurrencePanel
                  occurrences={visibleOccurrences}
                  generatedAt={dashboard?.generatedAt ?? new Date().toISOString()}
                  pendingApprovals={dashboard?.pendingApprovals ?? []}
                  pendingApprovalCount={dashboard?.pendingApprovalCount ?? 0}
                  attentionCount={openAttentionCount}
                  searchQuery={searchQuery}
                  onSelect={(occurrence) => void selectOccurrence(occurrence)}
                  onSelectApproval={(item) => void selectPendingApproval(item)}
                  onOpenApprovals={() => commitProductArea("approvals")}
                />
              ) : null}
              <AdapterObservabilityPanel
                metrics={adapterMetrics}
                state={adapterMetricsState}
                onRetry={() => void loadAdapterMetrics()}
              />
            </section>

            <section className="product-area" hidden={productArea !== "reports"} aria-label="Reports history">
              {!occurrenceRangeApplied ? (
                <div
                  className="panel empty-state compact-empty-state"
                  role={occurrenceRangeState === "loading" ? "status" : "alert"}
                  data-testid="reports-range-state"
                >
                  <p>{occurrenceRangeState === "loading"
                    ? "선택한 리포트 기간을 불러오는 중입니다."
                    : "선택한 리포트 기간을 불러오지 못했습니다."}</p>
                </div>
              ) : null}
              {occurrenceRangeApplied ? (
                <ReportHistoryPanel
                  occurrences={visibleOccurrences}
                  range={reportsRange}
                  onRangeChange={changeDashboardRange}
                  onSelect={(occurrence) => void selectOccurrence(occurrence)}
                />
              ) : null}
            </section>

            <section className="product-area" hidden={productArea !== "automations"} aria-label="Automations workspace">
              <header className="panel automation-area-heading">
                <div className="automation-area-heading-copy">
                  <span className="automation-area-heading-icon" aria-hidden="true">
                    <Workflow size={24} />
                  </span>
                  <div>
                    <span className="automation-area-eyebrow">AUTOMATIONS</span>
                    <h1>자동화 운영</h1>
                    <p>실행 일정부터 결과, 프롬프트와 메모리까지 한 흐름에서 관리하세요.</p>
                  </div>
                </div>
                <dl className="automation-area-summary" aria-label="자동화 운영 요약">
                  <div>
                    <dt>등록 자동화</dt>
                    <dd>{schedules.length}</dd>
                  </div>
                  <div>
                    <dt>주의 작업</dt>
                    <dd>{openAttentionCount}</dd>
                  </div>
                </dl>
              </header>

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
                  key={detailFocus ? detailFocusKey({
                    automationId: workspace.automation.id,
                    ...detailFocus,
                  }) : workspace.automation.id}
                  workspace={workspace}
                  schedule={selectedSchedule}
                  triggerDefinitions={(dashboard?.triggerDefinitions ?? []).filter((trigger) => (
                    trigger.automationId === workspace.automation.id
                  ))}
                  onWorkspaceChange={updateWorkspace}
                  focus={detailFocus}
                  onExactArtifactLoaded={confirmUnreadArtifactRead}
                  onExactArtifactLoadFailed={reportUnreadArtifactLoadFailure}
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
                      ? `${workspace.automation.nextRunAt
                          ? `다음 실행 ${new Date(workspace.automation.nextRunAt).toLocaleString("ko-KR", {
                              timeZone: workspace.automation.timezone,
                            })}`
                          : "다음 실행 없음"} · 자동화 ${schedules.length}개`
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

            </section>

            <section className="product-area approvals-area" hidden={productArea !== "approvals"} aria-label="Approvals and attention">
              <header className="panel approvals-heading">
                <div className="approvals-heading-copy">
                  <span className="approvals-heading-icon" aria-hidden="true">
                    <ShieldCheck size={24} />
                  </span>
                  <div>
                    <span className="approvals-eyebrow">작업 센터</span>
                    <h1>승인과 복구를 한곳에서</h1>
                    <p>실행 오류는 원인과 복구 행동을 확인하고, 메모리 변경은 적용 전에 diff를 검토하세요.</p>
                  </div>
                </div>
                <dl className="approvals-summary" aria-label="승인과 주의 작업 요약">
                  <div>
                    <dt>주의 작업</dt>
                    <dd>{openAttentionCount}</dd>
                  </div>
                  <div>
                    <dt>승인 대기</dt>
                    <dd>{dashboard?.pendingApprovalCount ?? 0}</dd>
                  </div>
                </dl>
              </header>
              <div id="attention-inbox" tabIndex={-1}>
                <AttentionPanel
                  items={dashboard?.attentionItems ?? []}
                  busyId={attentionBusyId}
                  onSelectSchedule={(id) => void selectAutomation(id)}
                  onAction={handleAttentionAction}
                />
              </div>
              <ApprovalInbox
                refreshToken={dashboard?.generatedAt}
                onChanged={async (automationId) => { await loadDashboard(automationId, { quiet: true }); }}
                onMessage={showMessage}
              />
            </section>
          </>
        )}
      </main>

      {workspace && productArea === "automations" && !isCreateOpen && typeof document !== "undefined" ? createPortal(
        <button
          className="memory-quick-action"
          type="button"
          onClick={() => void openMemoryQuickAction()}
          data-testid="memory-quick-action"
        >
          <Brain size={17} aria-hidden="true" /> 메모리 업데이트
        </button>,
        document.body,
      ) : null}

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

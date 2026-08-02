import type {
  DashboardEvidenceState,
  DashboardDateRange,
  DashboardOccurrence,
  DashboardOccurrenceStatus,
  DashboardPendingApproval,
  DashboardPayload,
  RunStatus,
} from "../types/automation";
import type { EvidenceQualityDecision, MemoryMutationProposal } from "../types/domain";
import type { TriggerDefinition } from "../types/platform";
import { scheduledIdempotencyKey } from "./executionReliability.ts";

export const PRODUCT_NAVIGATION = [
  { id: "today", label: "오늘" },
  { id: "reports", label: "리포트" },
  { id: "automations", label: "자동화" },
  { id: "approvals", label: "승인·주의 작업" },
] as const;

/** Public dashboard pages expose at most this many open attention items. */
export const DASHBOARD_ATTENTION_CAP = 100;

export function projectBoundedDashboardItems<T>(rows: readonly T[]) {
  return {
    items: rows.slice(0, DASHBOARD_ATTENTION_CAP),
    hasMore: rows.length > DASHBOARD_ATTENTION_CAP,
  };
}

export type ProductArea = (typeof PRODUCT_NAVIGATION)[number]["id"];

export type MobileNavBadges = Record<ProductArea, number>;

function completedArtifactIds(occurrences: readonly DashboardOccurrence[]) {
  return occurrences.flatMap((occurrence) => (
    occurrence.kind !== "expected"
    && occurrence.resultState === "available"
    && occurrence.artifactId
      ? [occurrence.artifactId]
      : []
  ));
}

export const SESSION_SEEN_ARTIFACT_LIMIT = 10_000;

export function dashboardArtifactDiscoveryScope(range: DashboardDateRange) {
  return `${range.from}\u0000${range.to}`;
}

/**
 * Session-only discovery state. Every scope retains its own seen IDs, and a
 * scope switch silently seeds the currently visible IDs without discarding a
 * previous visit's state. Beyond the global session cap it fails quiet instead
 * of evicting IDs and producing false-positive announcements.
 */
export function createNewArtifactDiscoverySession(
  maximumSeenArtifactIds = SESSION_SEEN_ARTIFACT_LIMIT,
) {
  if (!Number.isInteger(maximumSeenArtifactIds) || maximumSeenArtifactIds < 1) {
    throw new TypeError("maximumSeenArtifactIds must be a positive integer");
  }
  let activeScope: string | undefined;
  let saturated = false;
  let totalSeenArtifactIds = 0;
  const seenArtifactIdsByScope = new Map<string, Set<string>>();

  return {
    observe(scope: string, occurrences: readonly DashboardOccurrence[]) {
      const observedIds = [...new Set(completedArtifactIds(occurrences))];
      const switchedScope = activeScope !== scope;
      activeScope = scope;
      if (saturated) return [];
      let seenArtifactIds = seenArtifactIdsByScope.get(scope);
      if (!seenArtifactIds && observedIds.length) {
        seenArtifactIds = new Set<string>();
        seenArtifactIdsByScope.set(scope, seenArtifactIds);
      }
      if (!seenArtifactIds) return [];
      const newArtifactIds = observedIds.filter((id) => !seenArtifactIds.has(id));
      const newlySeenArtifactIds: string[] = [];
      for (const id of newArtifactIds) {
        if (totalSeenArtifactIds >= maximumSeenArtifactIds) {
          saturated = true;
          break;
        }
        seenArtifactIds.add(id);
        totalSeenArtifactIds += 1;
        newlySeenArtifactIds.push(id);
      }
      return switchedScope ? [] : newlySeenArtifactIds;
    },
  };
}

export function newArtifactAnnouncement(batchCount: number, sequence: number) {
  if (!Number.isInteger(batchCount) || batchCount < 1) {
    throw new TypeError("batchCount must be a positive integer");
  }
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new TypeError("sequence must be a positive integer");
  }
  return `새 보고서 ${batchCount}건이 도착했습니다. 알림 ${sequence}.`;
}

export interface PendingUnreadArtifactIdentity {
  automationId: string;
  occurrenceIdentity: string;
  runId: string;
  artifactId: string;
}

export interface ExactArtifactLoadIdentity {
  automationId: string;
  occurrenceIdentity?: string;
  runId: string;
  artifactId: string;
}

export function findExactPendingUnreadOccurrence(
  occurrences: readonly DashboardOccurrence[],
  pending: PendingUnreadArtifactIdentity,
) {
  return occurrences.find((occurrence) => (
    occurrence.kind !== "expected"
    && occurrence.resultState === "available"
    && occurrence.automationId === pending.automationId
    && occurrence.identity === pending.occurrenceIdentity
    && occurrence.runId === pending.runId
    && occurrence.artifactId === pending.artifactId
  ));
}

export function occurrenceRunSelectionMode(
  occurrence: Pick<DashboardOccurrence, "kind" | "runId">,
): "exact" | "none" | undefined {
  if (occurrence.kind === "expected") return undefined;
  return occurrence.runId ? "exact" : "none";
}

export function exactUnreadArtifactLoadMatches(
  pending: PendingUnreadArtifactIdentity | undefined,
  loaded: ExactArtifactLoadIdentity,
) {
  return Boolean(
    pending
    && pending.automationId === loaded.automationId
    && pending.occurrenceIdentity === loaded.occurrenceIdentity
    && pending.runId === loaded.runId
    && pending.artifactId === loaded.artifactId,
  );
}

export function projectUnreadArtifactIdsAfterExactLoad(
  unreadArtifactIds: readonly string[],
  pending: PendingUnreadArtifactIdentity | undefined,
  loaded: ExactArtifactLoadIdentity,
) {
  if (!exactUnreadArtifactLoadMatches(pending, loaded)) return [...unreadArtifactIds];
  return unreadArtifactIds.filter((artifactId) => artifactId !== pending?.artifactId);
}

export function projectMobileNavBadges(
  payload: Pick<DashboardPayload, "attentionItems" | "pendingApprovalCount"> | undefined,
  unreadArtifactIds: readonly string[],
): MobileNavBadges {
  const today = payload?.attentionItems.filter((item) => (
    item.status === "open" || item.status === "processing"
  )).length ?? 0;
  return {
    today,
    reports: new Set(unreadArtifactIds).size,
    automations: 0,
    approvals: payload?.pendingApprovalCount ?? 0,
  };
}

export const AUTOMATION_DETAIL_SECTIONS = [
  { id: "result", label: "개요·최신 결과" },
  { id: "schedules", label: "일정" },
  { id: "prompt", label: "프롬프트" },
  { id: "memory", label: "메모리" },
  { id: "runs", label: "리포트·실행 이력" },
  { id: "evidence", label: "근거" },
  { id: "lab", label: "고급" },
] as const;

export type AutomationDetailSection = (typeof AUTOMATION_DETAIL_SECTIONS)[number]["id"];

export function projectScheduleTimeline(triggers: readonly TriggerDefinition[]) {
  return triggers
    .filter((trigger) => trigger.triggerType === "schedule")
    .slice()
    .sort((left, right) => {
      const leftScheduled = left.enabled && Boolean(left.nextRunAt);
      const rightScheduled = right.enabled && Boolean(right.nextRunAt);
      if (leftScheduled !== rightScheduled) return leftScheduled ? -1 : 1;
      if (leftScheduled && rightScheduled) {
        const byNextRun = left.nextRunAt!.localeCompare(right.nextRunAt!);
        if (byNextRun) return byNextRun;
      }
      return left.name.localeCompare(right.name) || left.id.localeCompare(right.id);
    });
}

const MAX_DASHBOARD_RANGE_MS = 31 * 24 * 60 * 60 * 1_000;

export class DashboardRangeError extends Error {}

export function resolveDashboardDateRange(input: {
  from?: string;
  to?: string;
  now?: string;
} = {}): DashboardDateRange {
  if (Boolean(input.from) !== Boolean(input.to)) {
    throw new DashboardRangeError("from과 to는 함께 제공해야 합니다.");
  }
  if (!input.from && !input.to) {
    const now = new Date(input.now ?? Date.now());
    if (!Number.isFinite(now.getTime())) throw new DashboardRangeError("현재 시각이 올바르지 않습니다.");
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const to = new Date(from.getTime() + 24 * 60 * 60 * 1_000);
    return { from: from.toISOString(), to: to.toISOString() };
  }
  const fromDate = new Date(input.from!);
  const toDate = new Date(input.to!);
  if (
    !Number.isFinite(fromDate.getTime())
    || !Number.isFinite(toDate.getTime())
    || fromDate.toISOString() !== input.from
    || toDate.toISOString() !== input.to
    || fromDate >= toDate
    || toDate.getTime() - fromDate.getTime() > MAX_DASHBOARD_RANGE_MS
  ) {
    throw new DashboardRangeError("from/to는 최대 31일의 정규 ISO 시각 범위여야 합니다.");
  }
  return { from: fromDate.toISOString(), to: toDate.toISOString() };
}

export function resolveLocalDashboardDateRange(
  nowInput: string | number | Date = Date.now(),
  fixedTimezoneOffsetMinutes?: number,
): DashboardDateRange {
  const now = new Date(nowInput);
  if (!Number.isFinite(now.getTime())) throw new DashboardRangeError("현재 시각이 올바르지 않습니다.");
  if (fixedTimezoneOffsetMinutes !== undefined) {
    if (!Number.isInteger(fixedTimezoneOffsetMinutes) || Math.abs(fixedTimezoneOffsetMinutes) > 14 * 60) {
      throw new DashboardRangeError("시간대 오프셋이 올바르지 않습니다.");
    }
    const shifted = new Date(now.getTime() - fixedTimezoneOffsetMinutes * 60_000);
    const localMidnight = Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
    );
    return {
      from: new Date(localMidnight + fixedTimezoneOffsetMinutes * 60_000).toISOString(),
      to: new Date(localMidnight + 24 * 60 * 60 * 1_000 + fixedTimezoneOffsetMinutes * 60_000).toISOString(),
    };
  }
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { from: from.toISOString(), to: to.toISOString() };
}

const calendarDayPattern = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseCalendarDay(value: string) {
  const match = calendarDayPattern.exec(value);
  if (!match) throw new DashboardRangeError("날짜는 YYYY-MM-DD 형식이어야 합니다.");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const canonical = new Date(Date.UTC(year, month - 1, day));
  if (
    canonical.getUTCFullYear() !== year
    || canonical.getUTCMonth() !== month - 1
    || canonical.getUTCDate() !== day
  ) {
    throw new DashboardRangeError("존재하는 달력 날짜를 입력해야 합니다.");
  }
  return { year, month, day };
}

function calendarDayPlus(value: string, days: number) {
  const parsed = parseCalendarDay(value);
  const date = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + days));
  return [
    String(date.getUTCFullYear()).padStart(4, "0"),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function zonedParts(value: Date, timeZone: string) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(value);
    const part = (type: Intl.DateTimeFormatPartTypes) => Number(
      parts.find((item) => item.type === type)?.value,
    );
    return {
      year: part("year"),
      month: part("month"),
      day: part("day"),
      hour: part("hour"),
      minute: part("minute"),
      second: part("second"),
    };
  } catch {
    throw new DashboardRangeError("viewer timezone을 해석할 수 없습니다.");
  }
}

function zonedMidnight(value: string, timeZone: string) {
  const target = parseCalendarDay(value);
  const wallClockUtc = Date.UTC(target.year, target.month - 1, target.day);
  let candidate = wallClockUtc;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = zonedParts(new Date(candidate), timeZone);
    const representedAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    const next = wallClockUtc - (representedAsUtc - candidate);
    if (next === candidate) break;
    candidate = next;
  }
  const resolved = zonedParts(new Date(candidate), timeZone);
  if (
    resolved.year !== target.year
    || resolved.month !== target.month
    || resolved.day !== target.day
    || resolved.hour !== 0
    || resolved.minute !== 0
    || resolved.second !== 0
  ) {
    throw new DashboardRangeError("viewer timezone의 달력 날짜 경계를 해석할 수 없습니다.");
  }
  return new Date(candidate);
}

export function calendarDayInTimeZone(value: string | number | Date, timeZone: string) {
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) throw new DashboardRangeError("날짜 시각이 올바르지 않습니다.");
  const parts = zonedParts(instant, timeZone);
  return [
    String(parts.year).padStart(4, "0"),
    String(parts.month).padStart(2, "0"),
    String(parts.day).padStart(2, "0"),
  ].join("-");
}

export function dashboardRangeToLocalCalendarDays(
  range: DashboardDateRange,
  timeZone: string,
) {
  const normalized = resolveDashboardDateRange(range);
  return {
    fromDay: calendarDayInTimeZone(normalized.from, timeZone),
    toDay: calendarDayInTimeZone(new Date(normalized.to).getTime() - 1, timeZone),
  };
}

export function localInclusiveCalendarDaysToDashboardRange(input: {
  fromDay: string;
  toDay: string;
  timeZone: string;
}): DashboardDateRange {
  const from = zonedMidnight(input.fromDay, input.timeZone);
  const to = zonedMidnight(calendarDayPlus(input.toDay, 1), input.timeZone);
  return resolveDashboardDateRange({ from: from.toISOString(), to: to.toISOString() });
}

export function detailFocusKey(input: {
  automationId: string;
  token: number;
  identity: string;
  tab: AutomationDetailSection;
  runId?: string;
  runSelectionMode?: "default" | "exact" | "none";
}) {
  return [
    input.automationId,
    input.token,
    input.identity,
    input.tab,
    input.runSelectionMode ?? (input.runId ? "exact" : "default"),
    input.runId ?? "",
  ].join("|");
}

export function runScopedStateForSelection<T extends { runId: string }>(
  state: T | undefined,
  selectedRunId: string | undefined,
) {
  return state?.runId === selectedRunId ? state : undefined;
}

export function artifactIdForRun(
  run: { artifactId?: string; artifact?: { id: string } } | undefined,
) {
  return run?.artifactId ?? run?.artifact?.id;
}

export function mergeUniqueRunsById<T extends { id: string }>(current: T[], incoming: T[]) {
  const known = new Set(current.map((run) => run.id));
  return [...current, ...incoming.filter((run) => !known.has(run.id))];
}

export interface ExactRunLoadState<T extends { id: string }> {
  runId: string;
  status: "loading" | "ready" | "error";
  value?: T;
}

export function resolveExactRunSelection<T extends { id: string }>(
  runs: T[],
  explicitRunId: string | undefined,
  state?: ExactRunLoadState<T>,
  selectionMode: "default" | "exact" | "none" = explicitRunId ? "exact" : "default",
): {
  explicit: boolean;
  status: "empty" | "loading" | "ready" | "error";
  run?: T;
} {
  if (selectionMode === "none") return { explicit: true, status: "empty" };
  if (selectionMode === "default") {
    return runs[0]
      ? { explicit: false, status: "ready", run: runs[0] }
      : { explicit: false, status: "empty" };
  }
  if (!explicitRunId) return { explicit: true, status: "error" };
  const inPage = runs.find((run) => run.id === explicitRunId);
  if (inPage) return { explicit: true, status: "ready", run: inPage };
  if (state?.runId !== explicitRunId) return { explicit: true, status: "loading" };
  if (state.status === "error") return { explicit: true, status: "error" };
  if (state.status === "ready" && state.value?.id === explicitRunId) {
    return { explicit: true, status: "ready", run: state.value };
  }
  return { explicit: true, status: "loading" };
}

export function projectDashboardPendingApprovals(input: {
  proposals: MemoryMutationProposal[];
  occurrences: DashboardOccurrence[];
  automations: Array<{ id: string; name: string }>;
}): DashboardPendingApproval[] {
  const automationNameById = new Map(input.automations.map((item) => [item.id, item.name]));
  const occurrenceByRunId = new Map(
    input.occurrences.flatMap((occurrence) => occurrence.runId ? [[occurrence.runId, occurrence] as const] : []),
  );
  return input.proposals.slice(0, 100).map((proposal) => {
    const occurrence = proposal.runId ? occurrenceByRunId.get(proposal.runId) : undefined;
    return {
      id: `approval:${proposal.id}`,
      proposalId: proposal.id,
      automationId: proposal.automationId,
      automationName: automationNameById.get(proposal.automationId) ?? proposal.automationId,
      proposalType: proposal.proposalType,
      source: proposal.source,
      summary: proposal.preview.summary,
      runId: proposal.runId,
      resultItemId: proposal.resultItemId,
      runIntentId: occurrence?.runIntentId,
      occurrenceId: occurrence?.id,
      occurrenceIdentity: occurrence?.identity,
      createdAt: proposal.createdAt,
      expiresAt: proposal.expiresAt,
    };
  });
}

export function pendingApprovalDetailTarget(item: DashboardPendingApproval) {
  return {
    identity: item.occurrenceIdentity ?? `proposal:${item.proposalId}`,
    tab: "memory" as const,
    runId: item.runId,
    proposalId: item.proposalId,
  };
}

export function expectedOccurrenceIdentity(triggerVersionId: string, scheduledFor: string) {
  return scheduledIdempotencyKey(triggerVersionId, scheduledFor);
}

export function dashboardEvidenceStates(
  decision?: EvidenceQualityDecision,
): DashboardEvidenceState[] {
  const states = new Set<DashboardEvidenceState>();
  for (const violation of decision?.violations ?? []) {
    if (violation.code === "REQUIRED_EVIDENCE_MISSING") states.add("missing");
    if (violation.code === "REQUIRED_EVIDENCE_FAILED") states.add("failed");
    if (violation.code === "REQUIRED_EVIDENCE_STALE") states.add("stale");
    if (violation.code === "REQUIRED_EVIDENCE_FRESHNESS_UNKNOWN") states.add("unknown");
  }
  return ["missing", "failed", "stale", "unknown"].filter(
    (state): state is DashboardEvidenceState => states.has(state as DashboardEvidenceState),
  );
}

export function dashboardOccurrenceStatus(
  runStatus: RunStatus,
  decision?: EvidenceQualityDecision,
): DashboardOccurrenceStatus {
  if (runStatus === "review_required" && decision?.outcome === "data_insufficient") {
    return "data_insufficient";
  }
  if (runStatus === "review_required") return "failed";
  return runStatus === "canceled" ? "canceled" : runStatus;
}

function occurrenceTime(occurrence: DashboardOccurrence) {
  return occurrence.scheduledFor
    ?? occurrence.completedAt
    ?? occurrence.startedAt
    ?? occurrence.createdAt;
}

function localDayKey(value: string) {
  const date = new Date(value);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function projectTodayOccurrenceGroups(
  occurrences: DashboardOccurrence[],
  generatedAt: string,
  searchQuery = "",
) {
  const query = searchQuery.trim().toLocaleLowerCase("ko-KR");
  const visible = occurrences.filter((occurrence) => (
    !query
    || occurrence.automationName.toLocaleLowerCase("ko-KR").includes(query)
    || occurrence.triggerLabel.toLocaleLowerCase("ko-KR").includes(query)
    || Boolean(occurrence.headline?.toLocaleLowerCase("ko-KR").includes(query))
  ));
  return {
    running: visible.filter((occurrence) => (
      occurrence.kind !== "expected" && ["queued", "running"].includes(occurrence.status)
    )).slice(0, 20),
    next: visible.filter((occurrence) => (
      occurrence.kind === "expected" && occurrence.status === "scheduled"
    )).sort((left, right) => occurrenceTime(left).localeCompare(occurrenceTime(right))).slice(0, 20),
    completed: visible.filter((occurrence) => (
      occurrence.status === "succeeded"
      && occurrence.resultState === "available"
      && localDayKey(occurrence.completedAt ?? occurrence.createdAt) === localDayKey(generatedAt)
    )).sort((left, right) => occurrenceTime(right).localeCompare(occurrenceTime(left))).slice(0, 20),
    signals: visible.filter((occurrence) => (
      occurrence.status === "failed"
      || occurrence.status === "data_insufficient"
      || occurrence.resultState === "missing"
      || occurrence.evidenceStates.length > 0
    )).sort((left, right) => occurrenceTime(right).localeCompare(occurrenceTime(left))).slice(0, 20),
  };
}

export class LatestRequestGate {
  #generation = 0;

  begin() {
    this.#generation += 1;
    return this.#generation;
  }

  isCurrent(generation: number) {
    return generation === this.#generation;
  }

  invalidate() {
    this.#generation += 1;
  }
}

export interface VisibilityRefreshController {
  start: () => void;
  visibilityChanged: () => void;
  online: () => void;
  stop: () => void;
}

export type VisibilityRefreshOutcome = "applied" | "superseded" | "failed";

export function createVisibilityRefreshController(input: {
  isVisible: () => boolean;
  refresh: () => Promise<VisibilityRefreshOutcome>;
  setTimer: (callback: () => void, delayMs: number) => number;
  clearTimer: (timerId: number) => void;
  visibleDelayMs?: number;
  maximumFailureDelayMs?: number;
}): VisibilityRefreshController {
  const visibleDelayMs = input.visibleDelayMs ?? 15_000;
  const maximumFailureDelayMs = input.maximumFailureDelayMs ?? 120_000;
  let timerId: number | undefined;
  let stopped = false;
  let refreshing = false;
  let pendingImmediate = false;
  let consecutiveFailures = 0;

  const clear = () => {
    if (timerId === undefined) return;
    input.clearTimer(timerId);
    timerId = undefined;
  };

  const schedule = (delayMs: number) => {
    clear();
    if (stopped || !input.isVisible()) return;
    timerId = input.setTimer(() => {
      timerId = undefined;
      void tick();
    }, delayMs);
  };

  const failureDelay = () => Math.min(
    maximumFailureDelayMs,
    visibleDelayMs * (2 ** Math.min(consecutiveFailures, 30)),
  );

  const requestImmediate = () => {
    clear();
    if (stopped || !input.isVisible()) return;
    consecutiveFailures = 0;
    if (refreshing) {
      pendingImmediate = true;
      return;
    }
    schedule(0);
  };

  const tick = async () => {
    if (stopped || refreshing || !input.isVisible()) return;
    refreshing = true;
    let outcome: VisibilityRefreshOutcome;
    try {
      outcome = await input.refresh();
    } catch {
      outcome = "failed";
    } finally {
      refreshing = false;
    }
    if (stopped || !input.isVisible()) return;
    if (pendingImmediate) {
      pendingImmediate = false;
      consecutiveFailures = 0;
      schedule(0);
      return;
    }
    if (outcome === "failed") {
      consecutiveFailures += 1;
      schedule(failureDelay());
      return;
    }
    if (outcome === "applied") consecutiveFailures = 0;
    schedule(consecutiveFailures ? failureDelay() : visibleDelayMs);
  };

  return {
    start() {
      schedule(visibleDelayMs);
    },
    visibilityChanged() {
      clear();
      if (!input.isVisible()) {
        pendingImmediate = false;
        return;
      }
      requestImmediate();
    },
    online() {
      requestImmediate();
    },
    stop() {
      stopped = true;
      pendingImmediate = false;
      clear();
    },
  };
}

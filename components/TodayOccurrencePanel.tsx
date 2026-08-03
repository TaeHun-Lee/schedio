import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock3,
  FileText,
  LoaderCircle,
  ShieldAlert,
} from "lucide-react";
import type {
  DashboardDateRange,
  DashboardOccurrence,
  DashboardOccurrenceStatus,
  DashboardPendingApproval,
} from "@/types/automation";
import {
  dashboardRangeToLocalCalendarDays,
  localInclusiveCalendarDaysToDashboardRange,
  projectTodayOccurrenceGroups,
} from "@/lib/occurrenceShell";

const statusLabels: Record<DashboardOccurrenceStatus, string> = {
  scheduled: "예정",
  queued: "대기 중",
  running: "실행 중",
  succeeded: "완료",
  failed: "실패",
  data_insufficient: "데이터 부족",
  canceled: "취소",
};

const evidenceLabels = {
  missing: "근거 누락",
  failed: "근거 수집 실패",
  stale: "데이터 stale",
  unknown: "최신성 미확인",
} as const;

function occurrenceTime(occurrence: DashboardOccurrence) {
  return occurrence.scheduledFor
    ?? occurrence.completedAt
    ?? occurrence.startedAt
    ?? occurrence.createdAt;
}

function OccurrenceCard({
  occurrence,
  onSelect,
}: {
  occurrence: DashboardOccurrence;
  onSelect: (occurrence: DashboardOccurrence) => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="occurrence-card"
        onClick={() => onSelect(occurrence)}
        data-testid={`occurrence-${occurrence.id}`}
        aria-label={`${occurrence.automationName}, ${occurrence.triggerLabel}, ${statusLabels[occurrence.status]}`}
      >
        <span className={`occurrence-state occurrence-${occurrence.status}`}>
          {statusLabels[occurrence.status]}
        </span>
        <span className="occurrence-copy">
          <strong>{occurrence.headline ?? occurrence.automationName}</strong>
          <span>{occurrence.automationName} · {occurrence.triggerLabel}</span>
          <small>{occurrence.identity}</small>
        </span>
        <time dateTime={occurrenceTime(occurrence)}>
          {new Date(occurrenceTime(occurrence)).toLocaleString("ko-KR")}
        </time>
        {occurrence.evidenceStates.length ? (
          <span className="occurrence-evidence-states">
            {occurrence.evidenceStates.map((state) => (
              <span key={state} className={`evidence-state evidence-${state}`}>
                {evidenceLabels[state]}
              </span>
            ))}
          </span>
        ) : null}
        {occurrence.resultState === "missing" ? (
          <span className="occurrence-evidence-states">
            <span className="evidence-state evidence-missing">리포트 없음</span>
          </span>
        ) : null}
      </button>
    </li>
  );
}

function OccurrenceGroup({
  id,
  title,
  description,
  icon: Icon,
  tone,
  occurrences,
  emptyMessage,
  onSelect,
}: {
  id: string;
  title: string;
  description: string;
  icon: typeof Clock3;
  tone: "running" | "next" | "completed" | "signal";
  occurrences: DashboardOccurrence[];
  emptyMessage: string;
  onSelect: (occurrence: DashboardOccurrence) => void;
}) {
  return (
    <section className={`panel occurrence-group occurrence-group-${tone}`} aria-labelledby={id}>
      <header>
        <span className="occurrence-group-icon" aria-hidden="true"><Icon size={18} /></span>
        <div><h2 id={id}>{title}</h2><p>{description}</p></div>
        <strong className="occurrence-count" aria-label={`${occurrences.length}건`}>{occurrences.length}</strong>
      </header>
      {occurrences.length ? (
        <ul>{occurrences.map((occurrence) => (
          <OccurrenceCard key={occurrence.id} occurrence={occurrence} onSelect={onSelect} />
        ))}</ul>
      ) : (
        <div className="empty-state compact-empty-state occurrence-empty-state">
          <span className="occurrence-empty-icon" aria-hidden="true"><Icon size={20} /></span>
          <p>{emptyMessage}</p>
        </div>
      )}
    </section>
  );
}

function PendingApprovalGroup({
  items,
  onSelect,
}: {
  items: DashboardPendingApproval[];
  onSelect: (item: DashboardPendingApproval) => void;
}) {
  return (
    <section className="panel occurrence-group occurrence-group-approval" aria-labelledby="pending-approvals-title">
      <header>
        <span className="occurrence-group-icon" aria-hidden="true"><ShieldAlert size={18} /></span>
        <div>
          <h2 id="pending-approvals-title">승인 대기 제안</h2>
          <p>검토가 필요한 메모리 변경 제안을 확인하세요.</p>
        </div>
        <strong className="occurrence-count" aria-label={`${items.length}건`}>{items.length}</strong>
      </header>
      {items.length ? (
        <ul>{items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className="occurrence-card"
              data-testid={`pending-approval-${item.proposalId}`}
              aria-label={`${item.automationName}, 승인 제안 ${item.proposalId}`}
              onClick={() => onSelect(item)}
            >
              <span className="occurrence-state">승인 대기</span>
              <span className="occurrence-copy">
                <strong>{item.summary}</strong>
                <span>{item.automationName} · proposal {item.proposalId}</span>
                <small>{item.occurrenceIdentity ?? item.runId ?? "run lineage 없음"}</small>
                {item.resultItemId ? <small>result item {item.resultItemId}</small> : null}
              </span>
              <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString("ko-KR")}</time>
            </button>
          </li>
        ))}</ul>
      ) : (
        <div className="empty-state compact-empty-state occurrence-empty-state">
          <span className="occurrence-empty-icon" aria-hidden="true"><ShieldAlert size={20} /></span>
          <p>현재 승인 대기 제안이 없습니다.</p>
        </div>
      )}
    </section>
  );
}

export function TodayOccurrencePanel({
  occurrences,
  generatedAt,
  pendingApprovals,
  pendingApprovalCount,
  attentionCount,
  searchQuery,
  onSelect,
  onSelectApproval,
  onOpenApprovals,
}: {
  occurrences: DashboardOccurrence[];
  generatedAt: string;
  pendingApprovals: DashboardPendingApproval[];
  pendingApprovalCount: number;
  attentionCount: number;
  searchQuery: string;
  onSelect: (occurrence: DashboardOccurrence) => void;
  onSelectApproval: (item: DashboardPendingApproval) => void;
  onOpenApprovals: () => void;
}) {
  const { running, next, completed, signals } = projectTodayOccurrenceGroups(
    occurrences,
    generatedAt,
    searchQuery,
  );

  return (
    <section className="today-occurrence-shell" aria-labelledby="today-occurrence-title">
      <header className="today-occurrence-heading">
        <div>
          <span className="today-heading-kicker"><i aria-hidden="true" />Today</span>
          <h1 id="today-occurrence-title">오늘의 실행과 리포트</h1>
          <p>오늘 처리할 실행, 새 리포트와 승인 항목을 한눈에 확인하세요.</p>
        </div>
        <small className="today-refresh-time">
          <Clock3 size={14} aria-hidden="true" />
          <span>마지막 갱신</span>
          <strong>{new Date(generatedAt).toLocaleTimeString("ko-KR")}</strong>
        </small>
      </header>

      <div className="today-summary-grid">
        <button type="button" className="panel today-summary-card summary-approval" onClick={onOpenApprovals}>
          <span className="summary-card-icon" aria-hidden="true"><ShieldAlert /></span>
          <span><strong>승인 대기 {pendingApprovalCount}건</strong><small>메모리 변경 제안 검토</small></span>
        </button>
        <button type="button" className="panel today-summary-card summary-attention" onClick={onOpenApprovals}>
          <span className="summary-card-icon" aria-hidden="true"><AlertTriangle /></span>
          <span><strong>주의 작업 {attentionCount}건</strong><small>실패와 복구 행동 확인</small></span>
        </button>
      </div>

      <PendingApprovalGroup items={pendingApprovals} onSelect={onSelectApproval} />

      <div className="today-occurrence-grid">
        <OccurrenceGroup
          id="running-occurrences-title"
          title="지금 실행 중"
          description="예약 실행을 처리하고 있는 작업입니다."
          icon={LoaderCircle}
          tone="running"
          occurrences={running}
          emptyMessage="현재 실행 중인 작업이 없습니다."
          onSelect={onSelect}
        />
        <OccurrenceGroup
          id="next-occurrences-title"
          title="다음 실행 타임라인"
          description="가장 가까운 예정 실행을 시간순으로 보여줍니다."
          icon={CalendarClock}
          tone="next"
          occurrences={next}
          emptyMessage="예정된 다음 실행이 없습니다."
          onSelect={onSelect}
        />
        <OccurrenceGroup
          id="completed-occurrences-title"
          title="오늘 완료된 리포트"
          description="오늘 새로 생성된 결과 리포트입니다."
          icon={CheckCircle2}
          tone="completed"
          occurrences={completed}
          emptyMessage="오늘 완료된 새 리포트가 없습니다."
          onSelect={onSelect}
        />
        <OccurrenceGroup
          id="occurrence-signals-title"
          title="실패·근거 상태"
          description="실패, 데이터 부족과 최신성 문제를 구분해 표시합니다."
          icon={FileText}
          tone="signal"
          occurrences={signals}
          emptyMessage="확인이 필요한 실행 또는 데이터 문제가 없습니다."
          onSelect={onSelect}
        />
      </div>
    </section>
  );
}

export function ReportHistoryPanel({
  occurrences,
  range,
  onRangeChange,
  onSelect,
}: {
  occurrences: DashboardOccurrence[];
  range: DashboardDateRange;
  onRangeChange: (range: DashboardDateRange) => Promise<void>;
  onSelect: (occurrence: DashboardOccurrence) => void;
}) {
  const reports = occurrences.filter((occurrence) => (
    occurrence.status === "succeeded"
    && occurrence.resultState === "available"
    && occurrence.rangeRelation === "in_range"
  )).sort((left, right) => occurrenceTime(right).localeCompare(occurrenceTime(left)));
  const viewerTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const { fromDay, toDay } = dashboardRangeToLocalCalendarDays(range, viewerTimeZone);
  return (
    <section className="report-history-shell" aria-labelledby="report-history-title">
      <header className="today-occurrence-heading">
        <div>
          <span>Reports</span>
          <h1 id="report-history-title">완료된 리포트</h1>
          <p>선택한 기간의 성공 occurrence가 가진 exact immutable ResultArtifact를 엽니다.</p>
        </div>
      </header>
      <form
        className="panel report-range-form"
        aria-label="리포트 기간 선택"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void onRangeChange(localInclusiveCalendarDaysToDashboardRange({
            fromDay: String(data.get("from")),
            toDay: String(data.get("to")),
            timeZone: viewerTimeZone,
          }));
        }}
      >
        <label><span>시작일</span><input key={fromDay} type="date" name="from" defaultValue={fromDay} required /></label>
        <label><span>종료일</span><input key={toDay} type="date" name="to" defaultValue={toDay} required /></label>
        <button className="secondary-button" type="submit">기간 적용</button>
      </form>
      <section className="panel occurrence-group" aria-labelledby="report-list-title">
        <header>
          <FileText size={18} aria-hidden="true" />
          <div><h2 id="report-list-title">리포트 이력</h2><p>현재 자동화 포인터로 대체하지 않습니다.</p></div>
          <strong>{reports.length}</strong>
        </header>
        {reports.length ? (
          <ul>
            {reports.map((occurrence) => (
              <OccurrenceCard key={occurrence.id} occurrence={occurrence} onSelect={onSelect} />
            ))}
          </ul>
        ) : <p className="empty-state compact-empty-state">선택한 기간에 완료된 리포트가 없습니다.</p>}
      </section>
    </section>
  );
}

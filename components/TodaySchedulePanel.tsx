import { Check, Pause, Play } from "lucide-react";
import type { ScheduleItem, ScheduleStatus } from "@/types/schedule";

const statusLabels: Record<ScheduleStatus, string> = {
  running: "진행 중",
  scheduled: "예정",
  completed: "완료",
  paused: "중지",
  failed: "실패",
  review_required: "검토 필요",
};

interface TodaySchedulePanelProps {
  schedules: ScheduleItem[];
  selectedId: string;
  onSelect: (scheduleId: string) => void;
  hasSearchQuery: boolean;
  statusFilter: ScheduleStatus | "all";
  onStatusFilterChange: (status: ScheduleStatus | "all") => void;
}

interface ScheduleGroupProps {
  id: string;
  title: string;
  schedules: ScheduleItem[];
  selectedId: string;
  onSelect: (scheduleId: string) => void;
}

const groupOrder: Array<{ id: string; title: string; statuses: ScheduleStatus[] }> = [
  { id: "running", title: "지금 실행 중", statuses: ["running"] },
  { id: "attention", title: "주의 필요", statuses: ["failed", "review_required"] },
  { id: "scheduled", title: "실행 예정", statuses: ["scheduled"] },
  { id: "paused", title: "중지됨", statuses: ["paused"] },
  { id: "completed", title: "완료됨", statuses: ["completed"] },
];

function ScheduleListItem({
  schedule,
  selected,
  onSelect,
}: {
  schedule: ScheduleItem;
  selected: boolean;
  onSelect: (scheduleId: string) => void;
}) {
  return (
    <li className={`schedule-list-item ${schedule.status} ${selected ? "selected" : ""}`}>
      <button
        type="button"
        className="schedule-row"
        aria-pressed={selected}
        onClick={() => onSelect(schedule.id)}
        data-testid={`schedule-${schedule.id}`}
      >
        <span className="timeline-node" aria-hidden="true">
          {schedule.status === "running" ? <Play size={11} fill="currentColor" /> : null}
          {schedule.status === "completed" ? <Check size={13} /> : null}
          {schedule.status === "paused" ? <Pause size={11} /> : null}
        </span>
        <time className="schedule-time" dateTime={`${schedule.date}T${schedule.time}`}>
          {schedule.time}
        </time>
        <span className="schedule-copy">
          <strong>{schedule.title}</strong>
          <span>{schedule.recurrence} · {schedule.owner}</span>
        </span>
        <span className={`status-badge status-${schedule.status}`}>
          {statusLabels[schedule.status]}
        </span>
      </button>
    </li>
  );
}

function ScheduleGroup({ id, title, schedules, selectedId, onSelect }: ScheduleGroupProps) {
  if (!schedules.length) return null;

  const headingId = `schedule-group-${id}`;

  return (
    <section className={`schedule-group schedule-group-${id}`} aria-labelledby={headingId}>
      <h3 id={headingId}>{title}</h3>
      <ul>
        {schedules.map((schedule) => (
          <ScheduleListItem
            key={schedule.id}
            schedule={schedule}
            selected={schedule.id === selectedId}
            onSelect={onSelect}
          />
        ))}
      </ul>
    </section>
  );
}

export function TodaySchedulePanel({
  schedules,
  selectedId,
  onSelect,
  hasSearchQuery,
  statusFilter,
  onStatusFilterChange,
}: TodaySchedulePanelProps) {
  return (
    <aside className="panel today-panel" aria-labelledby="today-schedule-title">
      <div className="panel-titlebar">
        <h2 id="today-schedule-title">자동화 일정</h2>
        <div className="schedule-list-tools">
          <label>
            <span className="sr-only">상태 필터</span>
            <select
              aria-label="자동화 상태 필터"
              value={statusFilter}
              onChange={(event) => onStatusFilterChange(
                event.target.value as ScheduleStatus | "all",
              )}
            >
              <option value="all">전체 상태</option>
              <option value="running">진행 중</option>
              <option value="scheduled">예정</option>
              <option value="completed">완료</option>
              <option value="paused">중지</option>
              <option value="failed">실패</option>
              <option value="review_required">검토 필요</option>
            </select>
          </label>
          <span>{schedules.length}건</span>
        </div>
      </div>
      <div className="today-panel-content">
        {schedules.length ? (
          groupOrder.map((group) => (
            <ScheduleGroup
              key={group.title}
              id={group.id}
              title={group.title}
              schedules={schedules.filter((schedule) => group.statuses.includes(schedule.status))}
              selectedId={selectedId}
              onSelect={onSelect}
            />
          ))
        ) : (
          <div className="empty-state">
            <p>{hasSearchQuery ? "검색 결과가 없습니다." : "등록된 자동화가 없습니다."}</p>
            <span>{hasSearchQuery ? "다른 이름이나 담당자로 검색해 보세요." : "새 자동화를 만들어 시작하세요."}</span>
          </div>
        )}
      </div>
    </aside>
  );
}

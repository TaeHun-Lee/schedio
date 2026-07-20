import { Check, Play } from "lucide-react";
import { statusLabels } from "@/data/mockSchedules";
import type { ScheduleItem, ScheduleStatus } from "@/types/schedule";

interface TodaySchedulePanelProps {
  schedules: ScheduleItem[];
  selectedId: string;
  onSelect: (scheduleId: string) => void;
  hasSearchQuery: boolean;
}

interface ScheduleGroupProps {
  title: string;
  schedules: ScheduleItem[];
  selectedId: string;
  onSelect: (scheduleId: string) => void;
}

const groupOrder: Array<{ title: string; statuses: ScheduleStatus[] }> = [
  { title: "지금 실행 중", statuses: ["running"] },
  { title: "오늘 예정", statuses: ["scheduled", "failed", "review_required"] },
  { title: "완료됨", statuses: ["completed"] },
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

function ScheduleGroup({ title, schedules, selectedId, onSelect }: ScheduleGroupProps) {
  if (!schedules.length) return null;

  return (
    <section className="schedule-group" aria-labelledby={`group-${title}`}>
      <h3 id={`group-${title}`}>{title}</h3>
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
}: TodaySchedulePanelProps) {
  return (
    <aside className="panel today-panel" aria-labelledby="today-schedule-title">
      <div className="panel-titlebar">
        <h2 id="today-schedule-title">오늘의 실행 일정</h2>
        <span>{schedules.length}건</span>
      </div>
      <div className="today-panel-content">
        {schedules.length ? (
          groupOrder.map((group) => (
            <ScheduleGroup
              key={group.title}
              title={group.title}
              schedules={schedules.filter((schedule) => group.statuses.includes(schedule.status))}
              selectedId={selectedId}
              onSelect={onSelect}
            />
          ))
        ) : (
          <div className="empty-state">
            <p>{hasSearchQuery ? "검색 결과가 없습니다." : "오늘 실행할 일정이 없습니다."}</p>
            <span>{hasSearchQuery ? "다른 일정 이름으로 검색해 보세요." : "새 일정을 만들어 시작하세요."}</span>
          </div>
        )}
      </div>
    </aside>
  );
}

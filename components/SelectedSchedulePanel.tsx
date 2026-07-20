import { Bot, CalendarClock, Circle, Timer } from "lucide-react";
import { statusLabels } from "@/data/mockSchedules";
import type { ScheduleItem } from "@/types/schedule";

interface SelectedSchedulePanelProps {
  schedule: ScheduleItem;
}

export function SelectedSchedulePanel({ schedule }: SelectedSchedulePanelProps) {
  const metadata = [
    {
      label: "상태",
      value: statusLabels[schedule.status],
      icon: <Circle size={10} fill="currentColor" aria-hidden="true" />,
      className: `metadata-status status-text-${schedule.status}`,
    },
    {
      label: "실행 시각",
      value: `${schedule.displayDate} ${schedule.time}`,
      icon: <CalendarClock size={16} aria-hidden="true" />,
    },
    {
      label: "사용 모델",
      value: schedule.model,
      icon: <Bot size={16} aria-hidden="true" />,
    },
    {
      label: "실행 시간",
      value: schedule.duration ?? "--:--:--",
      icon: <Timer size={16} aria-hidden="true" />,
    },
  ];

  return (
    <section className="selected-schedule-section" aria-labelledby="selected-schedule-title">
      <div className="panel-titlebar compact-titlebar">
        <h2 id="selected-schedule-title">선택된 일정 상세</h2>
      </div>

      <div className="selected-schedule-heading">
        <div>
          <h3>{schedule.title}</h3>
          <span className={`status-badge status-${schedule.status}`}>
            {statusLabels[schedule.status]}
          </span>
        </div>
        <p>
          <CalendarClock size={17} aria-hidden="true" />
          <span>{schedule.displayDate} {schedule.time}</span>
          <span className="heading-divider" aria-hidden="true" />
          <Bot size={17} aria-hidden="true" />
          <span>모델&nbsp;&nbsp; {schedule.model}</span>
        </p>
      </div>

      <dl className="schedule-metadata">
        {metadata.map((item) => (
          <div key={item.label}>
            <dt>{item.label}</dt>
            <dd className={item.className}>
              {item.icon}
              <span>{item.value}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

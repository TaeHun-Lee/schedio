"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ScheduleItem, ScheduleStatus } from "@/types/schedule";

const statusLabels: Record<ScheduleStatus, string> = {
  running: "진행 중",
  scheduled: "예정",
  completed: "완료",
  paused: "중지",
  failed: "실패",
  review_required: "검토 필요",
};

interface WeeklyExecutionCalendarProps {
  schedules: ScheduleItem[];
  selectedId: string;
  weekStart: Date;
  onWeekChange: (direction: -1 | 0 | 1) => void;
  onSelect: (scheduleId: string) => void;
}

const calendarHours = Array.from({ length: 24 }, (_, index) => index);
const dayNames = ["일", "월", "화", "수", "목", "금", "토"];
const hourHeight = 39;

function pad(value: number) {
  return value.toString().padStart(2, "0");
}

function toDateKey(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addDays(date: Date, amount: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function formatDay(date: Date) {
  return `${pad(date.getMonth() + 1)}.${pad(date.getDate())} (${dayNames[date.getDay()]})`;
}

function formatPeriod(start: Date, end: Date) {
  const startText = `${start.getFullYear()}.${pad(start.getMonth() + 1)}.${pad(start.getDate())} (${dayNames[start.getDay()]})`;
  const endText = `${end.getFullYear()}.${pad(end.getMonth() + 1)}.${pad(end.getDate())} (${dayNames[end.getDay()]})`;
  return `${startText} – ${endText}`;
}

function eventTop(time: string) {
  const [hour, minute] = time.split(":").map(Number);
  return Math.max(0, (hour + minute / 60) * hourHeight);
}

function CalendarToolbar({
  period,
  onWeekChange,
}: {
  period: string;
  onWeekChange: (direction: -1 | 0 | 1) => void;
}) {
  return (
    <div className="calendar-toolbar">
      <div className="calendar-navigation">
        <button className="calendar-icon-button" type="button" onClick={() => onWeekChange(-1)} aria-label="이전 주">
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <button className="calendar-today-button" type="button" onClick={() => onWeekChange(0)}>오늘</button>
        <button className="calendar-icon-button" type="button" onClick={() => onWeekChange(1)} aria-label="다음 주">
          <ChevronRight size={18} aria-hidden="true" />
        </button>
        <strong className="calendar-period" data-testid="calendar-period">{period}</strong>
      </div>
      <label className="view-select">
        <span className="sr-only">캘린더 보기 선택</span>
        <select defaultValue="week" aria-label="캘린더 보기">
          <option value="week">주간 보기</option>
        </select>
      </label>
    </div>
  );
}

function CalendarEvent({
  schedule,
  selected,
  onSelect,
}: {
  schedule: ScheduleItem;
  selected: boolean;
  onSelect: (scheduleId: string) => void;
}) {
  return (
    <button
      type="button"
      className={`calendar-event event-${schedule.status} ${selected ? "selected" : ""}`}
      style={{ top: `${eventTop(schedule.time)}px` }}
      onClick={() => onSelect(schedule.id)}
      aria-pressed={selected}
      aria-label={`${schedule.time} ${schedule.title}, ${statusLabels[schedule.status]}`}
      title={`${schedule.time} ${schedule.title}`}
      data-testid={`calendar-event-${schedule.id}`}
    >
      <span>{schedule.time}</span>
      <strong>{schedule.title}</strong>
    </button>
  );
}

function CalendarGrid({
  days,
  schedules,
  selectedId,
  onSelect,
}: {
  days: Date[];
  schedules: ScheduleItem[];
  selectedId: string;
  onSelect: (scheduleId: string) => void;
}) {
  const todayKey = toDateKey(new Date());
  return (
    <div className="calendar-scroll" tabIndex={0} aria-label="주간 캘린더, 가로 스크롤 가능">
      <div className="calendar-grid" role="region" aria-label="주간 실행 일정">
        <div className="calendar-grid-header">
          <div className="time-heading">시간</div>
          {days.map((day) => {
            const key = toDateKey(day);
            return (
              <div
                className={`day-heading ${key === todayKey ? "today" : ""}`}
                key={key}
              >
                {formatDay(day)}
              </div>
            );
          })}
        </div>

        <div className="calendar-grid-body">
          <div className="time-column" aria-hidden="true">
            {calendarHours.map((hour) => (
              <div key={hour}>{pad(hour)}:00</div>
            ))}
          </div>

          {days.map((day) => {
            const key = toDateKey(day);
            const daySchedules = schedules.filter((schedule) => schedule.date === key);
            return (
              <div
                className={`calendar-day-column ${key === todayKey ? "today" : ""}`}
                key={key}
              >
                {calendarHours.map((hour) => (
                  <span className="calendar-hour-line" aria-hidden="true" key={hour} />
                ))}
                {daySchedules.map((schedule) => (
                  <CalendarEvent
                    key={`${schedule.id}-${schedule.date}-${schedule.time}`}
                    schedule={schedule}
                    selected={schedule.id === selectedId}
                    onSelect={onSelect}
                  />
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function WeeklyExecutionCalendar({
  schedules,
  selectedId,
  weekStart,
  onWeekChange,
  onSelect,
}: WeeklyExecutionCalendarProps) {
  const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const period = formatPeriod(days[0], days[6]);

  return (
    <section className="weekly-calendar-section" aria-labelledby="weekly-calendar-title">
      <div className="calendar-section-heading">
        <h2 id="weekly-calendar-title">주간 실행 캘린더</h2>
      </div>
      <CalendarToolbar period={period} onWeekChange={onWeekChange} />
      <CalendarGrid
        days={days}
        schedules={schedules}
        selectedId={selectedId}
        onSelect={onSelect}
      />
    </section>
  );
}

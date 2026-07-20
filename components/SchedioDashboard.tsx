"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, Link2, ShieldCheck } from "lucide-react";
import {
  DEMO_WEEK_START,
  initialAttentionItems,
  initialSchedules,
} from "@/data/mockSchedules";
import type { AttentionItemData, ScheduleDraft, ScheduleItem } from "@/types/schedule";
import { AttentionPanel } from "./AttentionPanel";
import { CreateScheduleDialog } from "./CreateScheduleDialog";
import { Header } from "./Header";
import { ModalDialog } from "./ModalDialog";
import { SelectedSchedulePanel } from "./SelectedSchedulePanel";
import { TodaySchedulePanel } from "./TodaySchedulePanel";
import { WeeklyExecutionCalendar } from "./WeeklyExecutionCalendar";

function addDays(date: Date, amount: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

export function SchedioDashboard() {
  const [schedules, setSchedules] = useState(initialSchedules);
  const [selectedId, setSelectedId] = useState(initialSchedules[0].id);
  const [searchQuery, setSearchQuery] = useState("");
  const [weekStart, setWeekStart] = useState(DEMO_WEEK_START);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [attentionItems, setAttentionItems] = useState(initialAttentionItems);
  const [activeAttentionModal, setActiveAttentionModal] = useState<AttentionItemData | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const selectedSchedule = schedules.find((schedule) => schedule.id === selectedId) ?? schedules[0];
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
    showToast(`“${schedule.title}” 일정이 추가되었습니다.`);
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

          <section className="panel detail-calendar-panel" aria-label="일정 상세와 캘린더">
            <SelectedSchedulePanel schedule={selectedSchedule} />
            <WeeklyExecutionCalendar
              schedules={schedules}
              selectedId={selectedId}
              weekStart={weekStart}
              onWeekChange={handleWeekChange}
              onSelect={setSelectedId}
            />
          </section>
        </div>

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
    </div>
  );
}

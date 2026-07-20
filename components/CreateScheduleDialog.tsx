"use client";

import { useState, type FormEvent } from "react";
import type { ScheduleDraft } from "@/types/schedule";
import { ModalDialog } from "./ModalDialog";

interface CreateScheduleDialogProps {
  onClose: () => void;
  onSave: (draft: ScheduleDraft) => void;
}

const initialDraft: ScheduleDraft = {
  title: "",
  time: "09:00",
  recurrence: "매일 · 평일",
  owner: "Alex",
};

export function CreateScheduleDialog({ onClose, onSave }: CreateScheduleDialogProps) {
  const [draft, setDraft] = useState(initialDraft);

  const updateDraft = (field: keyof ScheduleDraft, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.title.trim()) return;
    onSave({ ...draft, title: draft.title.trim(), owner: draft.owner.trim() || "Alex" });
  };

  return (
    <ModalDialog
      title="새 자동화 만들기"
      description="반복 실행할 AI 작업의 기본 정보를 입력하세요. 프롬프트와 메모리는 생성 후 상세 화면에서 설정할 수 있습니다."
      onClose={onClose}
      labelledBy="create-schedule-title"
      footer={
        <>
          <button className="secondary-button" type="button" onClick={onClose}>취소</button>
          <button className="primary-button" type="submit" form="create-schedule-form">저장</button>
        </>
      }
    >
      <form id="create-schedule-form" className="schedule-form" onSubmit={handleSubmit}>
        <label>
          <span>자동화 이름</span>
          <input
            autoFocus
            required
            value={draft.title}
            onChange={(event) => updateDraft("title", event.target.value)}
            placeholder="예: 주간 제품 리포트"
          />
        </label>

        <div className="form-row">
          <label>
            <span>실행 시간</span>
            <input
              type="time"
              required
              value={draft.time}
              onChange={(event) => updateDraft("time", event.target.value)}
            />
          </label>

          <label>
            <span>반복 주기</span>
            <select
              value={draft.recurrence}
              onChange={(event) => updateDraft("recurrence", event.target.value)}
            >
              <option>매일 · 평일</option>
              <option>매주 · 월요일</option>
              <option>매주 · 금요일</option>
            </select>
          </label>
        </div>

        <label>
          <span>담당자 또는 에이전트</span>
          <input
            required
            value={draft.owner}
            onChange={(event) => updateDraft("owner", event.target.value)}
            placeholder="담당자 이름"
          />
        </label>
      </form>
    </ModalDialog>
  );
}

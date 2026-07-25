"use client";

import { useState, type FormEvent } from "react";
import type { ScheduleDraft } from "@/types/schedule";
import type { MemoryStatus } from "@/types/automation";
import { ModalDialog } from "./ModalDialog";

interface CreateScheduleDialogProps {
  onClose: () => void;
  onSave: (draft: ScheduleDraft & {
    description?: string;
    model?: string;
    initialPromptInstruction: string;
    initialOutputInstruction: string;
    initialMemoryItems?: Array<{
      subject: string;
      status: MemoryStatus;
      priority?: number;
      note?: string;
    }>;
  }) => void;
}

const initialDraft: ScheduleDraft & {
  description?: string;
  model?: string;
  initialPromptInstruction: string;
  initialOutputInstruction: string;
  initialMemoryItems: Array<{
    subject: string;
    status: MemoryStatus;
    priority?: number;
    note?: string;
  }>;
} = {
  title: "",
  time: "09:00",
  recurrence: "매일 · 평일",
  owner: "Alex",
  description: undefined,
  model: undefined,
  initialPromptInstruction: "",
  initialOutputInstruction: "",
  initialMemoryItems: [],
};

const memoryStatusOptions: Array<{ value: MemoryStatus; label: string }> = [
  { value: "tracking", label: "계속 추적" },
  { value: "important", label: "중요" },
  { value: "in_progress", label: "진행 중" },
  { value: "blocked", label: "차단됨" },
  { value: "resolved", label: "완료" },
  { value: "ignored", label: "제외" },
];

export function CreateScheduleDialog({ onClose, onSave }: CreateScheduleDialogProps) {
  const [draft, setDraft] = useState(initialDraft);
  const [newMemorySubject, setNewMemorySubject] = useState("");
  const [newMemoryStatus, setNewMemoryStatus] = useState<MemoryStatus>("tracking");
  const [newMemoryPriority, setNewMemoryPriority] = useState(50);
  const [newMemoryNote, setNewMemoryNote] = useState("");

  const updateDraft = (field: keyof typeof draft, value: string) => {
    setDraft((current) => ({ ...current, [field]: value }));
  };

  const addMemoryItem = () => {
    const subject = newMemorySubject.trim();
    if (!subject) return;
    setDraft((current) => ({
      ...current,
      initialMemoryItems: [
        ...current.initialMemoryItems,
        {
          subject,
          status: newMemoryStatus,
          priority: newMemoryPriority,
          note: newMemoryNote.trim() || undefined,
        },
      ],
    }));
    setNewMemorySubject("");
    setNewMemoryNote("");
  };

  const removeMemoryItem = (index: number) => {
    setDraft((current) => ({
      ...current,
      initialMemoryItems: current.initialMemoryItems.filter((_, i) => i !== index),
    }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.title.trim()) return;
    if (!draft.initialPromptInstruction.trim()) return;
    if (!draft.initialOutputInstruction.trim()) return;
    onSave({
      ...draft,
      title: draft.title.trim(),
      owner: draft.owner.trim() || "Alex",
      description: draft.description?.trim() || undefined,
      model: draft.model?.trim() || undefined,
      initialPromptInstruction: draft.initialPromptInstruction.trim(),
      initialOutputInstruction: draft.initialOutputInstruction.trim(),
      initialMemoryItems: draft.initialMemoryItems.map((item) => ({
        subject: item.subject.trim(),
        status: item.status,
        priority: item.priority,
        note: item.note?.trim() || undefined,
      })),
    });
  };

  return (
    <ModalDialog
      title="새 자동화 만들기"
      description="반복 실행할 AI 작업의 기본 정보를 입력하세요. 프롬프트와 메모리는 생성 시 함께 저장됩니다."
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

        <label>
          <span>설명</span>
          <input
            value={draft.description ?? ""}
            onChange={(event) => updateDraft("description", event.target.value)}
            placeholder="자동화 목적을 간단히 설명하세요 (선택)"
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

        <label>
          <span>사용 모델</span>
          <input
            value={draft.model ?? ""}
            onChange={(event) => updateDraft("model", event.target.value)}
            placeholder="gpt-5.6-sol (기본값)"
          />
        </label>

        <fieldset>
          <legend>기본 프롬프트 지침</legend>
          <label style={{ display: "block", marginBottom: "8px" }}>
            <textarea
              required
              rows={4}
              value={draft.initialPromptInstruction}
              onChange={(event) => updateDraft("initialPromptInstruction", event.target.value)}
              placeholder="AI에게 수행할 작업을 지시하세요. 예: 매주 월요일 오전에 제품 지표를 분석하고 요약한다."
            />
          </label>
        </fieldset>

        <fieldset>
          <legend>출력 계약 지침</legend>
          <label style={{ display: "block", marginBottom: "8px" }}>
            <textarea
              required
              rows={3}
              value={draft.initialOutputInstruction}
              onChange={(event) => updateDraft("initialOutputInstruction", event.target.value)}
              placeholder="AI가 반환할 JSON 구조를 지시하세요. 예: headline, executiveSummary, changes, findings, actionItems, sources, nextRunSuggestions, detail을 JSON으로 반환한다."
            />
          </label>
        </fieldset>

        <fieldset>
          <legend>초기 추적 대상 (선택)</legend>
          {draft.initialMemoryItems.map((item, index) => (
            <div key={index} className="memory-item-row">
              <div style={{ display: "flex", gap: "8px", alignItems: "center", flex: 1 }}>
                <input
                  type="text"
                  value={item.subject}
                  onChange={(event) => {
                    setDraft((current) => ({
                      ...current,
                      initialMemoryItems: current.initialMemoryItems.map((m, i) =>
                        i === index ? { ...m, subject: event.target.value } : m
                      ),
                    }));
                  }}
                  placeholder="추적 주제"
                  style={{ flex: 2, minWidth: 0 }}
                />
                <select
                  value={item.status}
                  onChange={(event) => {
                    setDraft((current) => ({
                      ...current,
                      initialMemoryItems: current.initialMemoryItems.map((m, i) =>
                        i === index ? { ...m, status: event.target.value as MemoryStatus } : m
                      ),
                    }));
                  }}
                  style={{ flex: 1 }}
                >
                  {memoryStatusOptions.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={item.priority}
                  onChange={(event) => {
                    setDraft((current) => ({
                      ...current,
                      initialMemoryItems: current.initialMemoryItems.map((m, i) =>
                        i === index ? { ...m, priority: Math.max(0, Math.min(100, parseInt(event.target.value) || 50)) } : m
                      ),
                    }));
                  }}
                  style={{ width: "60px" }}
                />
                <input
                  type="text"
                  value={item.note ?? ""}
                  onChange={(event) => {
                    setDraft((current) => ({
                      ...current,
                      initialMemoryItems: current.initialMemoryItems.map((m, i) =>
                        i === index ? { ...m, note: event.target.value } : m
                      ),
                    }));
                  }}
                  placeholder="메모 (선택)"
                  style={{ flex: 2, minWidth: 0 }}
                />
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => removeMemoryItem(index)}
                  aria-label="초기 메모리 항목 제거"
                >
                  ✕
                </button>
              </div>
            </div>
          ))}
          <div className="memory-item-add-row" style={{ display: "flex", gap: "8px", marginTop: "8px" }}>
            <input
              type="text"
              value={newMemorySubject}
              onChange={(event) => setNewMemorySubject(event.target.value)}
              placeholder="새 추적 주제"
              onKeyDown={(event) => event.key === "Enter" && addMemoryItem()}
              style={{ flex: 2, minWidth: 0 }}
            />
            <select
              value={newMemoryStatus}
              onChange={(event) => setNewMemoryStatus(event.target.value as MemoryStatus)}
              style={{ flex: 1 }}
            >
              {memoryStatusOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              max={100}
              value={newMemoryPriority}
              onChange={(event) => setNewMemoryPriority(Math.max(0, Math.min(100, parseInt(event.target.value) || 50)))}
              style={{ width: "60px" }}
            />
            <input
              type="text"
              value={newMemoryNote}
              onChange={(event) => setNewMemoryNote(event.target.value)}
              placeholder="메모"
              style={{ flex: 2, minWidth: 0 }}
            />
            <button
              type="button"
              className="secondary-button"
              onClick={addMemoryItem}
            >
              + 추가
            </button>
          </div>
        </fieldset>
      </form>
    </ModalDialog>
  );
}

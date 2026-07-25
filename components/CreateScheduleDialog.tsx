"use client";

import { LoaderCircle, Plus, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import type {
  CreateAutomationInput,
  MemoryStatus,
  ScheduleKind,
} from "@/types/automation";
import { ModalDialog } from "./ModalDialog";

interface CreateScheduleDialogProps {
  onClose: () => void;
  onPreview: (input: CreateAutomationInput) => Promise<{
    nextRunAt: string;
    compiledPrompt: string;
    scheduleLabel: string;
  }>;
  onSave: (input: CreateAutomationInput) => Promise<void>;
}

const defaultOutputInstruction =
  "사실과 해석을 구분하고, 핵심 변화·발견·권장 행동·출처·다음 실행 메모리 제안을 구조화해 주세요.";

const initialDraft: CreateAutomationInput = {
  name: "",
  description: "",
  scheduleKind: "weekdays",
  weekdays: [1, 2, 3, 4, 5],
  time: "09:00",
  timezone: "Asia/Seoul",
  holidayPolicy: "run",
  holidays: [],
  model: "gpt-4.1-mini",
  outputTemplate: "briefing",
  initialPromptInstruction: "",
  initialOutputInstruction: defaultOutputInstruction,
  initialMemoryItems: [],
  activate: true,
};

const memoryStatuses: Array<{ value: MemoryStatus; label: string }> = [
  { value: "tracking", label: "계속 추적" },
  { value: "important", label: "중요" },
  { value: "in_progress", label: "진행 중" },
  { value: "blocked", label: "차단됨" },
  { value: "resolved", label: "완료" },
  { value: "ignored", label: "제외" },
];

const weekdays = [
  { value: 1, label: "월" },
  { value: 2, label: "화" },
  { value: 3, label: "수" },
  { value: 4, label: "목" },
  { value: 5, label: "금" },
  { value: 6, label: "토" },
  { value: 0, label: "일" },
];

function weekdaysForKind(kind: ScheduleKind, current: number[]) {
  if (kind === "weekdays") return [1, 2, 3, 4, 5];
  if (kind === "weekly") return current.length === 1 ? current : [1];
  return [];
}

export function CreateScheduleDialog({
  onClose,
  onPreview,
  onSave,
}: CreateScheduleDialogProps) {
  const [draft, setDraft] = useState(initialDraft);
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof onPreview>>>();
  const [busy, setBusy] = useState<"preview" | "save">();
  const [error, setError] = useState("");
  const [holidayText, setHolidayText] = useState("");

  const canPreview = useMemo(() => (
    Boolean(draft.name.trim())
    && Boolean(draft.initialPromptInstruction.trim())
    && Boolean(draft.initialOutputInstruction.trim())
  ), [draft]);

  function update<K extends keyof CreateAutomationInput>(
    key: K,
    value: CreateAutomationInput[K],
  ) {
    setDraft((current) => ({ ...current, [key]: value }));
    setPreview(undefined);
    setError("");
  }

  function normalizedDraft(): CreateAutomationInput {
    return {
      ...draft,
      name: draft.name.trim(),
      description: draft.description.trim(),
      model: draft.model.trim(),
      initialPromptInstruction: draft.initialPromptInstruction.trim(),
      initialOutputInstruction: draft.initialOutputInstruction.trim(),
      holidays: holidayText
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
      initialMemoryItems: draft.initialMemoryItems.map((item) => ({
        ...item,
        subject: item.subject.trim(),
        note: item.note?.trim() || undefined,
      })),
    };
  }

  async function handlePreview() {
    if (!canPreview) return;
    setBusy("preview");
    setError("");
    try {
      setPreview(await onPreview(normalizedDraft()));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "미리보기를 만들지 못했습니다.");
    } finally {
      setBusy(undefined);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!preview) return;
    setBusy("save");
    setError("");
    try {
      await onSave(normalizedDraft());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "자동화를 저장하지 못했습니다.");
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <ModalDialog
      title="새 자동화 만들기"
      description="저장 전에 다음 실행 시각과 실제로 모델에 전달될 프롬프트를 확인합니다."
      onClose={onClose}
      labelledBy="create-automation-title"
      footer={(
        <>
          <button className="secondary-button" type="button" onClick={onClose} disabled={Boolean(busy)}>
            취소
          </button>
          <button
            className="secondary-button"
            type="button"
            onClick={() => void handlePreview()}
            disabled={!canPreview || Boolean(busy)}
            data-testid="preview-automation"
          >
            {busy === "preview" ? <LoaderCircle className="spin" size={14} /> : null}
            다음 실행 미리보기
          </button>
          <button
            className="primary-button"
            type="submit"
            form="create-automation-form"
            disabled={!preview || Boolean(busy)}
            data-testid="save-automation"
          >
            {busy === "save" ? <LoaderCircle className="spin" size={14} /> : null}
            {draft.activate ? "활성화하고 저장" : "중지 상태로 저장"}
          </button>
        </>
      )}
    >
      <form id="create-automation-form" className="schedule-form" onSubmit={handleSubmit}>
        <fieldset>
          <legend>1. 이름과 목적</legend>
          <label>
            <span>자동화 이름</span>
            <input
              autoFocus
              required
              maxLength={120}
              value={draft.name}
              onChange={(event) => update("name", event.target.value)}
              placeholder="예: 주간 제품 동향 리포트"
            />
          </label>
          <label>
            <span>작업 목적</span>
            <textarea
              rows={2}
              maxLength={1000}
              value={draft.description}
              onChange={(event) => update("description", event.target.value)}
              placeholder="반복해서 처리할 업무와 결과의 사용 목적"
            />
          </label>
        </fieldset>

        <fieldset>
          <legend>2. 실행 일정</legend>
          <div className="form-row">
            <label>
              <span>반복 규칙</span>
              <select
                value={draft.scheduleKind}
                onChange={(event) => {
                  const kind = event.target.value as ScheduleKind;
                  setDraft((current) => ({
                    ...current,
                    scheduleKind: kind,
                    weekdays: weekdaysForKind(kind, current.weekdays ?? []),
                  }));
                  setPreview(undefined);
                }}
              >
                <option value="daily">매일</option>
                <option value="weekdays">평일</option>
                <option value="weekly">매주 지정 요일</option>
                <option value="monthly_last_day">매월 말일</option>
              </select>
            </label>
            <label>
              <span>실행 시간</span>
              <input
                type="time"
                required
                value={draft.time}
                onChange={(event) => update("time", event.target.value)}
              />
            </label>
          </div>
          {draft.scheduleKind === "weekly" ? (
            <fieldset className="weekday-fieldset">
              <legend>실행 요일</legend>
              <div className="weekday-options">
                {weekdays.map((day) => (
                  <label key={day.value}>
                    <input
                      type="radio"
                      name="weekday"
                      checked={draft.weekdays?.[0] === day.value}
                      onChange={() => update("weekdays", [day.value])}
                    />
                    <span>{day.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          <div className="form-row">
            <label>
              <span>시간대</span>
              <select value={draft.timezone} onChange={(event) => update("timezone", event.target.value)}>
                <option value="Asia/Seoul">Asia/Seoul</option>
                <option value="America/New_York">America/New_York</option>
                <option value="Europe/London">Europe/London</option>
                <option value="UTC">UTC</option>
              </select>
            </label>
            <label>
              <span>휴일 정책</span>
              <select
                value={draft.holidayPolicy}
                onChange={(event) => update(
                  "holidayPolicy",
                  event.target.value as CreateAutomationInput["holidayPolicy"],
                )}
              >
                <option value="run">휴일에도 실행</option>
                <option value="skip">지정 휴일 건너뛰기</option>
              </select>
            </label>
          </div>
          {draft.holidayPolicy === "skip" ? (
            <label>
              <span>제외 날짜 (쉼표로 구분)</span>
              <input
                value={holidayText}
                onChange={(event) => {
                  setHolidayText(event.target.value);
                  setPreview(undefined);
                }}
                placeholder="2026-01-01, 2026-12-25"
              />
            </label>
          ) : null}
        </fieldset>

        <fieldset>
          <legend>3. 프롬프트와 결과 형식</legend>
          <label>
            <span>기본 프롬프트</span>
            <textarea
              required
              rows={5}
              maxLength={20000}
              value={draft.initialPromptInstruction}
              onChange={(event) => update("initialPromptInstruction", event.target.value)}
              placeholder="AI가 매 실행에서 수행할 작업을 구체적으로 작성하세요."
            />
          </label>
          <label>
            <span>출력 지침</span>
            <textarea
              required
              rows={3}
              maxLength={8000}
              value={draft.initialOutputInstruction}
              onChange={(event) => update("initialOutputInstruction", event.target.value)}
            />
          </label>
          <div className="form-row">
            <label>
              <span>결과 템플릿</span>
              <select
                value={draft.outputTemplate}
                onChange={(event) => update(
                  "outputTemplate",
                  event.target.value as CreateAutomationInput["outputTemplate"],
                )}
              >
                <option value="briefing">브리핑</option>
                <option value="report">리포트</option>
                <option value="checklist">체크리스트</option>
              </select>
            </label>
            <label>
              <span>모델</span>
              <input required value={draft.model} onChange={(event) => update("model", event.target.value)} />
            </label>
          </div>
        </fieldset>

        <fieldset>
          <legend>4. 초기 메모리</legend>
          <p className="field-help">다음 실행에도 유지할 추적 대상만 등록하세요.</p>
          <div className="memory-editor-list">
            {draft.initialMemoryItems.map((item, index) => (
              <div className="memory-editor-row" key={index}>
                <input
                  required
                  aria-label={`메모리 ${index + 1} 주제`}
                  value={item.subject}
                  onChange={(event) => update(
                    "initialMemoryItems",
                    draft.initialMemoryItems.map((current, itemIndex) => (
                      itemIndex === index ? { ...current, subject: event.target.value } : current
                    )),
                  )}
                  placeholder="추적 주제"
                />
                <select
                  aria-label={`메모리 ${index + 1} 상태`}
                  value={item.status}
                  onChange={(event) => update(
                    "initialMemoryItems",
                    draft.initialMemoryItems.map((current, itemIndex) => (
                      itemIndex === index
                        ? { ...current, status: event.target.value as MemoryStatus }
                        : current
                    )),
                  )}
                >
                  {memoryStatuses.map((status) => (
                    <option value={status.value} key={status.value}>{status.label}</option>
                  ))}
                </select>
                <input
                  aria-label={`메모리 ${index + 1} 우선순위`}
                  type="number"
                  min={0}
                  max={100}
                  value={item.priority}
                  onChange={(event) => update(
                    "initialMemoryItems",
                    draft.initialMemoryItems.map((current, itemIndex) => (
                      itemIndex === index
                        ? { ...current, priority: Number(event.target.value) }
                        : current
                    )),
                  )}
                />
                <input
                  aria-label={`메모리 ${index + 1} 메모`}
                  value={item.note ?? ""}
                  onChange={(event) => update(
                    "initialMemoryItems",
                    draft.initialMemoryItems.map((current, itemIndex) => (
                      itemIndex === index ? { ...current, note: event.target.value } : current
                    )),
                  )}
                  placeholder="사용자 메모"
                />
                <button
                  className="icon-button"
                  type="button"
                  aria-label={`${item.subject || `메모리 ${index + 1}`} 제거`}
                  onClick={() => update(
                    "initialMemoryItems",
                    draft.initialMemoryItems.filter((_, itemIndex) => itemIndex !== index),
                  )}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
          <button
            className="secondary-button"
            type="button"
            onClick={() => update("initialMemoryItems", [
              ...draft.initialMemoryItems,
              { subject: "", status: "tracking", priority: 50 },
            ])}
          >
            <Plus size={14} /> 추적 대상 추가
          </button>
        </fieldset>

        <label className="activation-check">
          <input
            type="checkbox"
            checked={draft.activate}
            onChange={(event) => update("activate", event.target.checked)}
          />
          <span>저장 후 자동화를 즉시 활성화합니다.</span>
        </label>

        {preview ? (
          <section className="automation-preview" aria-live="polite" data-testid="automation-preview">
            <div>
              <strong>다음 실행</strong>
              <span>
                {new Date(preview.nextRunAt).toLocaleString("ko-KR", {
                  timeZone: draft.timezone,
                })} · {preview.scheduleLabel}
              </span>
            </div>
            <details>
              <summary>최종 컴파일 프롬프트 확인</summary>
              <pre>{preview.compiledPrompt}</pre>
            </details>
          </section>
        ) : null}
        {error ? <p className="form-error" role="alert">{error}</p> : null}
      </form>
    </ModalDialog>
  );
}

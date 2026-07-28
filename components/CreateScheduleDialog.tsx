"use client";

import {
  Check,
  ChevronDown,
  Code2,
  Database,
  Eye,
  LoaderCircle,
  Plus,
  Rocket,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { schedioApi } from "@/lib/client/schedioApi";
import type {
  CreateAutomationInput,
  DomainPackDescriptor,
  JsonSchema,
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
    domainDefinition: { name: string; kind: string };
    memorySchema: { mode: "schemaless" | "json_schema" };
    initialMemorySnapshot: { records: unknown[] };
    validation: { valid: boolean; recordCount: number; schemaMode: "schemaless" | "json_schema" };
  }>;
  onSave: (input: CreateAutomationInput) => Promise<void>;
}

interface QuickMemoryEntry {
  subject: string;
  status: MemoryStatus;
  priority: number;
  note?: string;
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
  initialMemoryRecords: [],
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
  const [domainPacks, setDomainPacks] = useState<DomainPackDescriptor[]>([]);
  const [domainKind, setDomainKind] = useState<"generic" | "user_defined" | "predefined">("generic");
  const [packId, setPackId] = useState("generic");
  const [domainName, setDomainName] = useState("범용 자유형");
  const [memorySchemaText, setMemorySchemaText] = useState("");
  const [reportSchemaText, setReportSchemaText] = useState("");
  const [promptFragment, setPromptFragment] = useState("");
  const [dataRequirementsText, setDataRequirementsText] = useState("");
  const [evidenceRequirementsText, setEvidenceRequirementsText] = useState("[]");
  const [validationRulesText, setValidationRulesText] = useState("[]");
  const [feedbackMappingsText, setFeedbackMappingsText] = useState("[]");
  const [initialRecordsText, setInitialRecordsText] = useState("[]");
  const [quickMemoryEntries, setQuickMemoryEntries] = useState<QuickMemoryEntry[]>([]);

  useEffect(() => {
    let active = true;
    void schedioApi.domainPacks().then(({ domainPacks: items }) => {
      if (active) setDomainPacks(items);
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : "Domain Pack을 불러오지 못했습니다.");
    });
    return () => { active = false; };
  }, []);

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

  function updateQuickMemoryEntries(value: QuickMemoryEntry[]) {
    setQuickMemoryEntries(value);
    setPreview(undefined);
    setError("");
  }

  function normalizedDraft(): CreateAutomationInput {
    const parseArray = <T,>(text: string, label: string): T[] => {
      const parsed = JSON.parse(text.trim() || "[]") as unknown;
      if (!Array.isArray(parsed)) throw new Error(`${label}은 JSON 배열이어야 합니다.`);
      return parsed as T[];
    };
    const parseSchema = (text: string, label: string) => {
      if (!text.trim()) return undefined;
      const parsed = JSON.parse(text) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`${label}은 JSON 객체여야 합니다.`);
      }
      return parsed as JsonSchema;
    };
    const selectedPack = domainPacks.find((pack) => pack.id === packId);
    const memorySchema = domainKind === "predefined"
      ? selectedPack?.memorySchema
      : parseSchema(memorySchemaText, "메모리 Schema");
    const initialMemoryRecords = parseArray<CreateAutomationInput["initialMemoryRecords"][number]>(
      initialRecordsText,
      "초기 MemoryRecord",
    );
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
      initialMemoryRecords: [
        ...initialMemoryRecords,
        ...quickMemoryEntries.map((item) => ({
          namespace: "general",
          recordType: "note",
          key: item.subject.trim(),
          label: item.subject.trim(),
          value: item.note?.trim() || item.subject.trim(),
          managementState: item.status,
          priority: item.priority,
          tags: [],
        })),
      ],
      domain: {
        kind: domainKind,
        packId: domainKind === "predefined" ? packId : "generic",
        name: domainName.trim() || selectedPack?.name || "범용 자유형",
        description: selectedPack?.description,
        memorySchemaMode: domainKind === "generic"
          ? "schemaless"
          : memorySchema ? "json_schema" : "schemaless",
        memorySchema,
        reportSchema: domainKind === "predefined"
          ? selectedPack?.reportSchema
          : parseSchema(reportSchemaText, "리포트 Schema"),
        promptFragment: promptFragment.trim() || undefined,
        dataRequirements: dataRequirementsText.split(/[\n,]/).map((item) => item.trim()).filter(Boolean),
        evidenceRequirements: parseArray(evidenceRequirementsText, "근거 요구사항"),
        validationRules: parseArray(validationRulesText, "검증 규칙"),
        feedbackMappings: parseArray(feedbackMappingsText, "피드백 mapping"),
      },
    };
  }

  function selectPack(nextPackId: string) {
    const pack = domainPacks.find((item) => item.id === nextPackId);
    setPackId(nextPackId);
    if (!pack) return;
    setDomainName(pack.name);
    setMemorySchemaText(pack.memorySchema ? JSON.stringify(pack.memorySchema, null, 2) : "");
    setReportSchemaText(pack.reportSchema ? JSON.stringify(pack.reportSchema, null, 2) : "");
    setDataRequirementsText(pack.dataRequirements.join("\n"));
    setEvidenceRequirementsText(JSON.stringify(pack.evidenceRequirements, null, 2));
    const samples = (pack.sampleMemoryOperations ?? []).filter((operation) => operation.operation === "create").map((operation) => ({
      namespace: operation.namespace ?? "general",
      recordType: operation.recordType ?? "note",
      ...(operation.key ? { key: operation.key } : {}),
      label: operation.label ?? "샘플 메모리",
      value: operation.value ?? null,
      managementState: operation.managementState ?? "tracking",
      priority: operation.priority ?? 50,
      tags: operation.tags ?? [],
    }));
    setInitialRecordsText(JSON.stringify(samples, null, 2));
    setPreview(undefined);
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
      className="create-automation-dialog"
      footer={(
        <div className="creation-footer-actions">
          <button className="secondary-button creation-cancel-button" type="button" onClick={onClose} disabled={Boolean(busy)}>
            취소
          </button>
          <button
            className="secondary-button creation-preview-button"
            type="button"
            onClick={() => void handlePreview()}
            disabled={!canPreview || Boolean(busy)}
            data-testid="preview-automation"
          >
            {busy === "preview" ? <LoaderCircle className="spin" size={16} /> : <Eye size={16} aria-hidden="true" />}
            다음 실행 미리보기
          </button>
          <button
            className="primary-button creation-save-button"
            type="submit"
            form="create-automation-form"
            disabled={!preview || Boolean(busy)}
            data-testid="save-automation"
          >
            {busy === "save" ? <LoaderCircle className="spin" size={16} /> : <Rocket size={16} aria-hidden="true" />}
            {draft.activate ? "활성화하고 저장" : "중지 상태로 저장"}
          </button>
        </div>
      )}
    >
      <form id="create-automation-form" className="schedule-form" onSubmit={handleSubmit}>
        <div className="creation-intro">
          <span className="creation-intro-icon"><Sparkles size={18} aria-hidden="true" /></span>
          <div>
            <strong>한 번 설정하면, Schedio가 일정마다 같은 기준으로 실행합니다.</strong>
            <span>필수 정보만 입력한 뒤 미리보기에서 프롬프트와 메모리를 최종 확인하세요.</span>
          </div>
        </div>

        <ol className="creation-step-rail" aria-label="자동화 생성 단계">
          {["기본 정보", "실행 일정", "프롬프트", "도메인", "메모리"].map((label, index) => (
            <li key={label}>
              <span>{index + 1}</span>
              <strong>{label}</strong>
            </li>
          ))}
        </ol>

        <fieldset className="form-section form-section-identity">
          <legend><span>1</span> 이름과 목적</legend>
          <p className="form-section-description">결과 목록에서 빠르게 구분할 이름과 이 자동화의 목적을 적어주세요.</p>
          <label>
            <span>자동화 이름 <em>필수</em></span>
            <input
              aria-label="자동화 이름"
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

        <fieldset className="form-section form-section-schedule">
          <legend><span>2</span> 실행 일정</legend>
          <p className="form-section-description">반복 주기와 실행 기준 시간대를 지정합니다.</p>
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

        <fieldset className="form-section form-section-wide form-section-prompt">
          <legend><span>3</span> 프롬프트와 결과 형식</legend>
          <p className="form-section-description">모델이 반복해서 수행할 일과 결과를 표현하는 방식을 분리해 작성합니다.</p>
          <div className="prompt-field-grid">
            <label>
              <span>기본 프롬프트 <em>필수</em></span>
              <textarea
                aria-label="기본 프롬프트"
                required
                rows={5}
                maxLength={20000}
                value={draft.initialPromptInstruction}
                onChange={(event) => update("initialPromptInstruction", event.target.value)}
                placeholder="예: 지난 실행 이후의 핵심 변화를 조사하고, 근거와 함께 우선순위를 분석하세요."
              />
              <small>매 실행에서 수행할 작업과 판단 기준을 구체적으로 적어주세요.</small>
            </label>
            <label>
              <span>출력 지침 <em>필수</em></span>
              <textarea
                aria-label="출력 지침"
                required
                rows={5}
                maxLength={8000}
                value={draft.initialOutputInstruction}
                onChange={(event) => update("initialOutputInstruction", event.target.value)}
              />
              <small>리포트 구조, 출처 표기, 다음 실행을 위한 메모리 제안 방식을 정의합니다.</small>
            </label>
          </div>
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

        <fieldset className="form-section form-section-domain">
          <legend><span>4</span> 도메인 계약</legend>
          <p className="form-section-description">메모리의 구조와 검증 수준을 선택합니다. 모든 형태는 같은 승인 흐름을 사용합니다.</p>
          <div className="form-row">
            <label>
              <span>도메인 형태</span>
              <select
                aria-label="도메인 형태"
                value={domainKind}
                onChange={(event) => {
                  const kind = event.target.value as typeof domainKind;
                  setDomainKind(kind);
                  if (kind === "generic") {
                    setPackId("generic");
                    setDomainName("범용 자유형");
                    setMemorySchemaText("");
                  } else if (kind === "predefined") {
                    selectPack(domainPacks.find((pack) => pack.kind === "predefined")?.id ?? "generic");
                  } else {
                    setPackId("generic");
                    setDomainName("사용자 정의 도메인");
                  }
                  setPreview(undefined);
                }}
              >
                <option value="generic">Generic Domain</option>
                <option value="user_defined">User-defined Domain</option>
                <option value="predefined">Predefined Domain Pack</option>
              </select>
            </label>
            {domainKind === "predefined" ? (
              <label>
                <span>Domain Pack</span>
                <select aria-label="생성 Domain Pack" value={packId} onChange={(event) => selectPack(event.target.value)}>
                  {domainPacks.filter((pack) => pack.kind === "predefined").map((pack) => (
                    <option key={pack.id} value={pack.id}>{pack.name}</option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
          <label><span>도메인 이름</span><input value={domainName} maxLength={120} onChange={(event) => { setDomainName(event.target.value); setPreview(undefined); }} /></label>
          <div className="domain-kind-note">
            <Check size={15} aria-hidden="true" />
            <span>{domainKind === "generic"
              ? "스키마 없이 문자열과 자유형 JSON을 바로 사용할 수 있습니다."
              : domainKind === "predefined"
                ? "검증된 Pack의 스키마와 리포트 계약을 그대로 사용합니다."
                : "선언형 JSON Schema와 검증 규칙을 직접 구성합니다."}</span>
          </div>
          {domainKind === "user_defined" ? (
            <div className="domain-create-fields">
              <label><span>메모리 JSON Schema</span><textarea rows={7} value={memorySchemaText} onChange={(event) => { setMemorySchemaText(event.target.value); setPreview(undefined); }} placeholder="비우면 schemaless" /></label>
              <label><span>프롬프트 조각</span><textarea rows={3} value={promptFragment} onChange={(event) => { setPromptFragment(event.target.value); setPreview(undefined); }} /></label>
              <label><span>리포트 JSON Schema</span><textarea rows={5} value={reportSchemaText} onChange={(event) => { setReportSchemaText(event.target.value); setPreview(undefined); }} /></label>
              <label><span>데이터 요구사항</span><textarea rows={2} value={dataRequirementsText} onChange={(event) => { setDataRequirementsText(event.target.value); setPreview(undefined); }} placeholder="줄바꿈 또는 쉼표 구분" /></label>
              <label><span>근거 요구사항</span><textarea rows={5} value={evidenceRequirementsText} onChange={(event) => { setEvidenceRequirementsText(event.target.value); setPreview(undefined); }} /></label>
              <label><span>선언형 검증 규칙</span><textarea rows={5} value={validationRulesText} onChange={(event) => { setValidationRulesText(event.target.value); setPreview(undefined); }} /></label>
              <label><span>선언형 피드백 mapping</span><textarea rows={6} value={feedbackMappingsText} onChange={(event) => { setFeedbackMappingsText(event.target.value); setPreview(undefined); }} /></label>
            </div>
          ) : null}
          {domainKind === "predefined" ? (
            <details><summary>Pack 제공 계약 확인</summary><pre>{JSON.stringify({ memorySchema: memorySchemaText ? JSON.parse(memorySchemaText) : null, reportSchema: reportSchemaText ? JSON.parse(reportSchemaText) : null, dataRequirements: dataRequirementsText.split("\n") }, null, 2)}</pre></details>
          ) : null}
        </fieldset>

        <fieldset className="form-section form-section-memory">
          <legend><span>5</span> 초기 메모리</legend>
          <p className="form-section-description">다음 실행에도 유지할 사실, 목표 또는 추적 대상을 등록하세요.</p>
          <div className="memory-editor-list">
            {quickMemoryEntries.map((item, index) => (
              <div className="memory-editor-row" key={index}>
                <input
                  required
                  aria-label={`메모리 ${index + 1} 주제`}
                  value={item.subject}
                  onChange={(event) => updateQuickMemoryEntries(
                    quickMemoryEntries.map((current, itemIndex) => (
                      itemIndex === index ? { ...current, subject: event.target.value } : current
                    )),
                  )}
                  placeholder="추적 주제"
                />
                <select
                  aria-label={`메모리 ${index + 1} 상태`}
                  value={item.status}
                  onChange={(event) => updateQuickMemoryEntries(
                    quickMemoryEntries.map((current, itemIndex) => (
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
                  onChange={(event) => updateQuickMemoryEntries(
                    quickMemoryEntries.map((current, itemIndex) => (
                      itemIndex === index
                        ? { ...current, priority: Number(event.target.value) }
                        : current
                    )),
                  )}
                />
                <input
                  aria-label={`메모리 ${index + 1} 메모`}
                  value={item.note ?? ""}
                  onChange={(event) => updateQuickMemoryEntries(
                    quickMemoryEntries.map((current, itemIndex) => (
                      itemIndex === index ? { ...current, note: event.target.value } : current
                    )),
                  )}
                  placeholder="사용자 메모"
                />
                <button
                  className="icon-button"
                  type="button"
                  aria-label={`${item.subject || `메모리 ${index + 1}`} 제거`}
                  onClick={() => updateQuickMemoryEntries(
                    quickMemoryEntries.filter((_, itemIndex) => itemIndex !== index),
                  )}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
          {quickMemoryEntries.length === 0 ? (
            <div className="memory-empty-state">
              <span><Database size={20} aria-hidden="true" /></span>
              <div>
                <strong>아직 추적 대상이 없습니다.</strong>
                <small>필요할 때만 추가하세요. 초기 메모리 없이도 자동화를 만들 수 있습니다.</small>
              </div>
            </div>
          ) : null}
          <button
            className="secondary-button memory-add-button"
            type="button"
            onClick={() => updateQuickMemoryEntries([
              ...quickMemoryEntries,
              { subject: "", status: "tracking", priority: 50 },
            ])}
          >
            <Plus size={14} /> 추적 대상 추가
          </button>
          <details className="advanced-json-disclosure">
            <summary>
              <Code2 size={16} aria-hidden="true" />
              <span><strong>고급: MemoryRecord JSON 직접 입력</strong><small>복합 레코드나 기존 데이터를 가져올 때 사용합니다.</small></span>
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <label>
              <span>범용 MemoryRecord JSON 배열</span>
              <textarea
                rows={8}
                value={initialRecordsText}
                onChange={(event) => { setInitialRecordsText(event.target.value); setPreview(undefined); }}
                placeholder={'[{"namespace":"general","recordType":"note","label":"관찰","value":"원문","managementState":"tracking","priority":50}]'}
                aria-label="초기 MemoryRecord JSON"
              />
            </label>
          </details>
        </fieldset>

        <label className="activation-check">
          <input
            className="activation-input"
            type="checkbox"
            checked={draft.activate}
            onChange={(event) => update("activate", event.target.checked)}
          />
          <span className="activation-toggle" aria-hidden="true"><span /></span>
          <span className="activation-copy">
            <strong>저장 후 즉시 활성화</strong>
            <small>미리보기와 검증을 통과한 설정으로 첫 실행을 예약합니다.</small>
          </span>
        </label>

        {preview ? (
          <section className="automation-preview" aria-live="polite" data-testid="automation-preview">
            <header>
              <span><Check size={16} aria-hidden="true" /></span>
              <div><strong>실행 준비가 완료되었습니다.</strong><small>아래 고정 입력으로 첫 실행이 예약됩니다.</small></div>
            </header>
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
            <div>
              <strong>계약 검증</strong>
              <span>{preview.domainDefinition.kind} · {preview.memorySchema.mode} · 초기 레코드 {preview.validation.recordCount}개</span>
            </div>
            <details>
              <summary>초기 MemorySnapshot 확인</summary>
              <pre>{JSON.stringify(preview.initialMemorySnapshot, null, 2)}</pre>
            </details>
          </section>
        ) : null}
        {error ? <p className="form-error" role="alert">{error}</p> : null}
      </form>
    </ModalDialog>
  );
}

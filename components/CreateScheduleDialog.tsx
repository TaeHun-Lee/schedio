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
  AutomationPreviewPayload,
  CreateAutomationDraftInput,
  CreateAutomationInput,
  DomainPackDescriptor,
  JsonSchema,
  MemoryStatus,
  ScheduleKind,
} from "@/types/automation";
import type { ScheduleTriggerInput } from "@/types/schedule";
import type { CalendarProviderDescriptor, DeclarativePublicationPolicy, EvidenceAdapterDescriptor, EvidenceQualityPolicy, JsonValue } from "@/types/domain";
import { ModalDialog } from "./ModalDialog";
import { CalendarProviderSelect } from "./CalendarProviderSelect";

interface CreateScheduleDialogProps {
  onClose: () => void;
  onPreview: (input: CreateAutomationDraftInput) => Promise<AutomationPreviewPayload>;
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

const defaultDeclarativePublicationPolicy: DeclarativePublicationPolicy = {
  contractVersion: "1.0",
  policyVersion: "safe-generic-v1",
  minimumCitationCoverage: 1,
  maximumStaleEvidenceCount: 100,
  staleEvidenceOverflowOutcome: "data_insufficient",
  maximumUnknownEvidenceCount: 100,
  unknownEvidenceOverflowOutcome: "data_insufficient",
  minimumClaimCount: 0,
  maximumClaimCount: 100,
  requiredSections: [],
};

const defaultScheduleTrigger: ScheduleTriggerInput = {
  label: "기본 일정",
  scheduleKind: "weekdays",
  weekdays: [1, 2, 3, 4, 5],
  time: "09:00",
  timezone: "Asia/Seoul",
  holidayPolicy: "run",
  holidays: [],
  missedRunPolicy: "run_once",
  contextVariables: {},
};

const initialDraft: CreateAutomationDraftInput = {
  name: "",
  description: "",
  scheduleKind: "weekdays",
  weekdays: [1, 2, 3, 4, 5],
  time: "09:00",
  timezone: "Asia/Seoul",
  holidayPolicy: "run",
  holidays: [],
  scheduleTriggers: [{ ...defaultScheduleTrigger }],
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

const creationSections = [
  { id: "automation-step-1", label: "목적·도메인" },
  { id: "automation-step-2", label: "프롬프트·리포트" },
  { id: "automation-step-3", label: "복수 일정" },
  { id: "automation-step-4", label: "초기 메모리" },
  { id: "automation-step-5", label: "데이터·근거" },
  { id: "automation-step-6", label: "최종 미리보기" },
] as const;

function weekdaysForKind(kind: ScheduleKind, current: number[]) {
  if (kind === "weekdays") return [1, 2, 3, 4, 5];
  if (kind === "weekly") return current.length === 1 ? current : [1];
  return [];
}

function jsonSchemaTemplate(schema: JsonSchema): JsonValue {
  if (schema.const !== undefined) return schema.const;
  if (schema.enum?.[0] !== undefined) return schema.enum[0];
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  if (type === "object" || schema.properties) {
    return Object.fromEntries((schema.required ?? []).map((key) => [
      key,
      jsonSchemaTemplate(schema.properties?.[key] ?? {}),
    ]));
  }
  if (type === "array") return [];
  if (type === "boolean") return false;
  if (type === "number" || type === "integer") return schema.minimum ?? 0;
  if (type === "null") return null;
  return "";
}

function previewValueSummary(value: JsonValue) {
  if (value === null) return "값 없음";
  if (Array.isArray(value)) return `목록 ${value.length}개`;
  if (typeof value === "object") return `구조화 값 ${Object.keys(value).length}개 필드`;
  if (typeof value === "boolean") return value ? "참" : "거짓";
  return String(value);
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
  const [domainPacks, setDomainPacks] = useState<DomainPackDescriptor[]>([]);
  const [evidenceAdapters, setEvidenceAdapters] = useState<EvidenceAdapterDescriptor[]>([]);
  const [calendarProviders, setCalendarProviders] = useState<CalendarProviderDescriptor[]>([]);
  const [contractsLoaded, setContractsLoaded] = useState(false);
  const [domainKind, setDomainKind] = useState<"generic" | "user_defined" | "predefined">("generic");
  const [packId, setPackId] = useState("generic");
  const [selectedScheduleTemplateId, setSelectedScheduleTemplateId] = useState("");
  const [domainName, setDomainName] = useState("범용 자유형");
  const [memorySchemaText, setMemorySchemaText] = useState("");
  const [reportSchemaText, setReportSchemaText] = useState("");
  const [memoryUiSchemaText, setMemoryUiSchemaText] = useState("");
  const [promptFragment, setPromptFragment] = useState("");
  const [dataRequirementsText, setDataRequirementsText] = useState("");
  const [evidenceRequirementsText, setEvidenceRequirementsText] = useState("[]");
  const [evidenceQualityPolicyText, setEvidenceQualityPolicyText] = useState("");
  const [declarativePublicationPolicyText, setDeclarativePublicationPolicyText] = useState(
    JSON.stringify(defaultDeclarativePublicationPolicy, null, 2),
  );
  const [validationRulesText, setValidationRulesText] = useState("[]");
  const [feedbackMappingsText, setFeedbackMappingsText] = useState("[]");
  const [initialRecordsText, setInitialRecordsText] = useState("[]");
  const [quickMemoryEntries, setQuickMemoryEntries] = useState<QuickMemoryEntry[]>([]);

  useEffect(() => {
    let active = true;
    void Promise.all([schedioApi.domainPacks(), schedioApi.evidenceAdapters(), schedioApi.calendarProviders()]).then(([
      { domainPacks: packs },
      { evidenceAdapters: adapters },
      { calendarProviders: calendars },
    ]) => {
      if (active) {
        setDomainPacks(packs);
        setEvidenceAdapters(adapters);
        setCalendarProviders(calendars);
        const genericPack = packs.find((pack) => pack.id === "generic");
        if (genericPack) setEvidenceQualityPolicyText((current) => (
          current || JSON.stringify(genericPack.evidenceQualityPolicy, null, 2)
        ));
        setContractsLoaded(true);
      }
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : "등록된 계약을 불러오지 못했습니다.");
    });
    return () => { active = false; };
  }, []);

  const canPreview = useMemo(() => (
    contractsLoaded
    && Boolean(draft.name.trim())
    && Boolean(draft.initialPromptInstruction.trim())
    && Boolean(draft.initialOutputInstruction.trim())
  ), [contractsLoaded, draft]);
  const requiredFieldCount = useMemo(() => [
    draft.name,
    draft.initialPromptInstruction,
    draft.initialOutputInstruction,
  ].filter((value) => value.trim()).length, [draft]);
  const selectedPackContract = useMemo(() => {
    const pack = domainPacks.find((item) => item.id === packId);
    if (!pack) return undefined;
    return {
      packRef: pack.manifest,
      promptFragment: pack.promptFragment,
      memorySchema: pack.memorySchema,
      memoryUiSchema: pack.memoryUiSchema,
      reportSchema: pack.reportSchema,
      scheduleTemplates: pack.scheduleTemplates,
      dataRequirements: pack.dataRequirements,
      evidenceQualityPolicy: pack.evidenceQualityPolicy,
      declarativePublicationPolicy: pack.declarativePublicationPolicy,
      evidenceRequirements: pack.evidenceRequirements.map((requirement) => ({
        ...requirement,
        exactAdapter: evidenceAdapters.find((adapter) => (
          adapter.id === requirement.adapterId
          && adapter.version === requirement.adapterVersion
        )),
      })),
    };
  }, [domainPacks, evidenceAdapters, packId]);

  function update<K extends keyof CreateAutomationDraftInput>(
    key: K,
    value: CreateAutomationDraftInput[K],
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

  function updateSchedule(
    index: number,
    patch: Partial<ScheduleTriggerInput>,
  ) {
    setDraft((current) => {
      const scheduleTriggers = [...(current.scheduleTriggers ?? [])];
      const next = { ...scheduleTriggers[index], ...patch };
      scheduleTriggers[index] = next;
      return {
        ...current,
        scheduleTriggers,
        ...(index === 0 ? {
          scheduleKind: next.scheduleKind,
          weekdays: next.weekdays,
          time: next.time,
          timezone: next.timezone,
          holidayPolicy: next.holidayPolicy,
          holidays: next.holidays,
        } : {}),
      };
    });
    setSelectedScheduleTemplateId("");
    setPreview(undefined);
    setError("");
  }

  function addSchedule() {
    setDraft((current) => {
      const scheduleTriggers = current.scheduleTriggers ?? [];
      if (scheduleTriggers.length >= 20) return current;
      return {
        ...current,
        scheduleTriggers: [
          ...scheduleTriggers,
          {
            ...defaultScheduleTrigger,
            label: `일정 ${scheduleTriggers.length + 1}`,
            timezone: scheduleTriggers[0]?.timezone ?? defaultScheduleTrigger.timezone,
          },
        ],
      };
    });
    setSelectedScheduleTemplateId("");
    setPreview(undefined);
  }

  function removeSchedule(index: number) {
    setDraft((current) => {
      const scheduleTriggers = (current.scheduleTriggers ?? []).filter((_, itemIndex) => itemIndex !== index);
      const primary = scheduleTriggers[0];
      if (!primary) return current;
      return {
        ...current,
        scheduleTriggers,
        scheduleKind: primary.scheduleKind,
        weekdays: primary.weekdays,
        time: primary.time,
        timezone: primary.timezone,
        holidayPolicy: primary.holidayPolicy,
        holidays: primary.holidays,
      };
    });
    setSelectedScheduleTemplateId("");
    setPreview(undefined);
  }

  function normalizedDraft(): CreateAutomationDraftInput {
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
    const evidenceQualityPolicy = domainKind === "predefined"
      ? selectedPack?.evidenceQualityPolicy
      : parseSchema(evidenceQualityPolicyText, "Evidence quality policy") as EvidenceQualityPolicy | undefined;
    const declarativePublicationPolicy = domainKind === "predefined"
      ? selectedPack?.declarativePublicationPolicy ?? defaultDeclarativePublicationPolicy
      : parseSchema(declarativePublicationPolicyText, "선언형 게시 정책") as DeclarativePublicationPolicy | undefined;
    const memorySchema = domainKind === "predefined"
      ? selectedPack?.memorySchema
      : parseSchema(memorySchemaText, "메모리 Schema");
    const memoryUiSchema = domainKind === "predefined"
      ? selectedPack?.memoryUiSchema
      : parseSchema(memoryUiSchemaText, "메모리 UI Schema") as import("@/types/domain").MemoryUiSchema | undefined;
    const initialMemoryRecords = parseArray<CreateAutomationDraftInput["initialMemoryRecords"][number]>(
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
        memoryUiSchema,
        reportSchema: domainKind === "predefined"
          ? selectedPack?.reportSchema
          : parseSchema(reportSchemaText, "리포트 Schema"),
        promptFragment: promptFragment.trim() || undefined,
        evidenceQualityPolicy,
        declarativePublicationPolicy,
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
    setSelectedScheduleTemplateId("");
    if (!pack) return;
    setDomainName(pack.name);
    setMemorySchemaText(pack.memorySchema ? JSON.stringify(pack.memorySchema, null, 2) : "");
    setReportSchemaText(pack.reportSchema ? JSON.stringify(pack.reportSchema, null, 2) : "");
    setMemoryUiSchemaText(pack.memoryUiSchema ? JSON.stringify(pack.memoryUiSchema, null, 2) : "");
    setDataRequirementsText(pack.dataRequirements.join("\n"));
    setEvidenceRequirementsText(JSON.stringify(pack.evidenceRequirements, null, 2));
    setEvidenceQualityPolicyText(JSON.stringify(pack.evidenceQualityPolicy, null, 2));
    setDeclarativePublicationPolicyText(JSON.stringify(
      pack.declarativePublicationPolicy ?? defaultDeclarativePublicationPolicy,
      null,
      2,
    ));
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

  function applyScheduleTemplate(templateId: string) {
    const pack = domainPacks.find((item) => item.id === packId);
    const template = pack?.scheduleTemplates?.find((item) => item.id === templateId);
    setSelectedScheduleTemplateId(templateId);
    if (!template) return;
    const scheduleTriggers = template.scheduleTriggers.map((trigger) => structuredClone(trigger));
    const primary = scheduleTriggers[0];
    setDraft((current) => ({
      ...current,
      scheduleTriggers,
      scheduleKind: primary.scheduleKind,
      weekdays: [...(primary.weekdays ?? [])],
      time: primary.time,
      timezone: primary.timezone,
      holidayPolicy: primary.holidayPolicy,
      holidays: [...(primary.holidays ?? [])],
    }));
    setPreview(undefined);
    setError("");
  }

  function appendEvidenceRequirement(descriptor: EvidenceAdapterDescriptor) {
    try {
      const parsed = JSON.parse(evidenceRequirementsText) as unknown;
      if (!Array.isArray(parsed)) throw new Error("근거 요구사항은 JSON 배열이어야 합니다.");
      const existingIds = new Set(parsed.map((item) => (
        item && typeof item === "object" && "id" in item ? String(item.id) : ""
      )));
      let suffix = parsed.length + 1;
      while (existingIds.has(`evidence-${suffix}`)) suffix += 1;
      const requirement = {
        id: `evidence-${suffix}`,
        adapterId: descriptor.id,
        adapterVersion: descriptor.version,
        title: `${descriptor.id} evidence`,
        required: true,
        trustTier: descriptor.trustPolicy.allowedTrustTiers[0],
        query: descriptor.id,
        config: jsonSchemaTemplate(descriptor.configSchema),
      };
      setEvidenceRequirementsText(JSON.stringify([...parsed, requirement], null, 2));
      setPreview(undefined);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "근거 요구사항 템플릿을 추가하지 못했습니다.");
    }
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
      await onSave({
        ...normalizedDraft(),
        compilerPreview: preview.compilerPreview,
      });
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
          <div className={`creation-footer-status${preview ? " is-ready" : ""}`} aria-live="polite">
            <span aria-hidden="true">{preview ? <Check size={13} /> : requiredFieldCount}</span>
            <small>{preview
              ? "미리보기 확인 완료 · 저장할 수 있어요"
              : canPreview
                ? "필수 입력 완료 · 다음 실행을 미리 보세요"
                : `필수 항목 ${requiredFieldCount}/3 입력`}</small>
          </div>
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
          <div className="creation-intro-meta" role="status" aria-label={`필수 항목 ${requiredFieldCount}개 입력됨, 전체 3개`}>
            <span><Check size={12} aria-hidden="true" /> 필수 {requiredFieldCount}/3</span>
            <span>미리보기 후 저장</span>
          </div>
        </div>

        <ol className="creation-step-rail" aria-label="자동화 생성 단계" tabIndex={0}>
          {creationSections.map((section, index) => (
            <li key={section.id}>
              <a href={`#${section.id}`}>
                <span>{index + 1}</span>
                <strong>{section.label}</strong>
              </a>
            </li>
          ))}
        </ol>

        <fieldset className="form-section form-section-wide form-section-identity" id="automation-step-1">
          <legend><span>1</span> 목적과 도메인 템플릿 선택</legend>
          <p className="form-section-description">자동화의 목적을 정하고 범용·사용자 정의·사전 정의 도메인 계약을 선택하세요.</p>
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
          <div className="form-row">
            <label>
              <span>도메인 형태</span>
              <select
                aria-label="도메인 형태"
                value={domainKind}
                onChange={(event) => {
                  const kind = event.target.value as typeof domainKind;
                  setDomainKind(kind);
                  setSelectedScheduleTemplateId("");
                  if (kind === "generic") {
                    setPackId("generic");
                    setDomainName("범용 자유형");
                    setMemorySchemaText("");
                    setMemoryUiSchemaText("");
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
                ? "검증된 Pack 계약을 사용하며, 일정 템플릿은 편집 가능한 범용 일정으로만 복사됩니다."
                : "선언형 JSON Schema와 검증 규칙을 직접 구성합니다."}</span>
          </div>
          {domainKind === "predefined" && (domainPacks.find((pack) => pack.id === packId)?.scheduleTemplates?.length ?? 0) > 0 ? (
            <label>
              <span>Pack 일정 템플릿</span>
              <select
                aria-label="Pack 일정 템플릿"
                value={selectedScheduleTemplateId}
                onChange={(event) => applyScheduleTemplate(event.target.value)}
              >
                <option value="">템플릿을 선택하세요</option>
                {domainPacks.find((pack) => pack.id === packId)?.scheduleTemplates?.map((template) => (
                  <option key={`${template.id}@${template.version}`} value={template.id}>
                    {template.label} · {template.scheduleTriggers.length}개 일정
                  </option>
                ))}
              </select>
              {selectedScheduleTemplateId ? (
                <small>
                  {domainPacks.find((pack) => pack.id === packId)?.scheduleTemplates?.find((template) => template.id === selectedScheduleTemplateId)?.description}
                  {" · 적용 후 아래 일반 일정 편집기에서 자유롭게 수정할 수 있습니다."}
                </small>
              ) : null}
            </label>
          ) : null}
        </fieldset>

        <fieldset className="form-section form-section-wide form-section-prompt" id="automation-step-2">
          <legend><span>2</span> 사용자 프롬프트와 리포트 형식</legend>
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
          {domainKind === "user_defined" ? (
            <div className="domain-create-fields">
              <label><span>프롬프트 조각</span><textarea rows={3} value={promptFragment} onChange={(event) => { setPromptFragment(event.target.value); setPreview(undefined); }} /></label>
              <label><span>리포트 JSON Schema</span><textarea rows={5} value={reportSchemaText} onChange={(event) => { setReportSchemaText(event.target.value); setPreview(undefined); }} /></label>
            </div>
          ) : null}
        </fieldset>

        <fieldset className="form-section form-section-schedule" id="automation-step-3">
          <legend><span>3</span> 복수 일정</legend>
          <p className="form-section-description">같은 프롬프트와 승인된 메모리를 공유할 일정을 여러 개 등록할 수 있습니다.</p>
          {(draft.scheduleTriggers ?? []).map((schedule, index) => (
            <details key={index} open data-testid={`schedule-trigger-editor-${index + 1}`}>
              <summary>{schedule.label || `일정 ${index + 1}`} · {schedule.time} · {schedule.timezone}</summary>
              <div className="form-row">
                <label>
                  <span>일정 {index + 1} 이름</span>
                  <input required maxLength={120} value={schedule.label} onChange={(event) => updateSchedule(index, { label: event.target.value })} />
                </label>
                <label>
                  <span>반복 규칙</span>
                  <select
                    aria-label={`일정 ${index + 1} 반복 규칙`}
                    value={schedule.scheduleKind}
                    onChange={(event) => {
                      const scheduleKind = event.target.value as ScheduleKind;
                      updateSchedule(index, { scheduleKind, weekdays: weekdaysForKind(scheduleKind, schedule.weekdays ?? []) });
                    }}
                  >
                    <option value="daily">매일</option>
                    <option value="weekdays">평일</option>
                    <option value="weekly">매주 지정 요일</option>
                    <option value="monthly_last_day">매월 말일</option>
                  </select>
                </label>
              </div>
              <div className="form-row">
                <label>
                  <span>실행 시간</span>
                  <input aria-label={`일정 ${index + 1} 실행 시간`} type="time" required value={schedule.time} onChange={(event) => updateSchedule(index, { time: event.target.value })} />
                </label>
                <label>
                  <span>시간대</span>
                  <select aria-label={`일정 ${index + 1} 시간대`} value={schedule.timezone} onChange={(event) => updateSchedule(index, { timezone: event.target.value })}>
                    <option value="Asia/Seoul">Asia/Seoul</option>
                    <option value="America/New_York">America/New_York</option>
                    <option value="Europe/London">Europe/London</option>
                    <option value="UTC">UTC</option>
                  </select>
                </label>
              </div>
              {schedule.scheduleKind === "weekly" ? (
                <fieldset className="weekday-fieldset">
                  <legend>실행 요일</legend>
                  <div className="weekday-options">
                    {weekdays.map((day) => (
                      <label key={day.value}>
                        <input type="radio" name={`weekday-${index}`} checked={schedule.weekdays?.[0] === day.value} onChange={() => updateSchedule(index, { weekdays: [day.value] })} />
                        <span>{day.label}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : null}
              <div className="form-row">
                <label>
                  <span>휴일 정책</span>
                  <select aria-label={`일정 ${index + 1} 휴일 정책`} value={schedule.holidayPolicy} onChange={(event) => updateSchedule(index, { holidayPolicy: event.target.value as ScheduleTriggerInput["holidayPolicy"] })}>
                    <option value="run">휴일에도 실행</option>
                    <option value="skip">지정 휴일 건너뛰기</option>
                  </select>
                </label>
                <label>
                  <span>누락 실행 정책</span>
                  <select aria-label={`일정 ${index + 1} 누락 실행 정책`} value={schedule.missedRunPolicy ?? "run_once"} onChange={(event) => updateSchedule(index, { missedRunPolicy: event.target.value as ScheduleTriggerInput["missedRunPolicy"] })}>
                    <option value="run_once">한 번 실행</option>
                    <option value="skip">건너뛰기</option>
                    <option value="catch_up">따라잡기</option>
                  </select>
                </label>
              </div>
              {schedule.holidayPolicy === "skip" ? (
                <label>
                  <span>제외 날짜 (쉼표로 구분)</span>
                  <input aria-label={`일정 ${index + 1} 제외 날짜`} value={(schedule.holidays ?? []).join(", ")} onChange={(event) => updateSchedule(index, { holidays: event.target.value.split(",").map((value) => value.trim()).filter(Boolean) })} placeholder="2026-01-01, 2026-12-25" />
                </label>
              ) : null}
              <label>
                <span>실행 변수 JSON</span>
                <textarea
                  key={JSON.stringify(schedule.contextVariables ?? {})}
                  aria-label={`일정 ${index + 1} 실행 변수 JSON`}
                  rows={2}
                  defaultValue={JSON.stringify(schedule.contextVariables ?? {}, null, 2)}
                  onBlur={(event) => {
                    try {
                      const contextVariables = JSON.parse(event.target.value || "{}") as Record<string, never>;
                      updateSchedule(index, { contextVariables });
                    } catch {
                      setError("실행 변수는 올바른 JSON 객체여야 합니다.");
                    }
                  }}
                />
              </label>
              <label>
                <span>Calendar provider (선택)</span>
                <CalendarProviderSelect providers={calendarProviders} ariaLabel={`일정 ${index + 1} calendar provider`} value={schedule.calendarRef ?? ""} onChange={(calendarRef) => updateSchedule(index, { calendarRef: calendarRef || undefined })} />
              </label>
              {(draft.scheduleTriggers?.length ?? 0) > 1 ? (
                <button className="secondary-button" type="button" onClick={() => removeSchedule(index)}>
                  <Trash2 size={14} aria-hidden="true" /> 일정 {index + 1} 삭제
                </button>
              ) : null}
            </details>
          ))}
          <button className="secondary-button" type="button" onClick={addSchedule} disabled={(draft.scheduleTriggers?.length ?? 0) >= 20}>
            <Plus size={14} aria-hidden="true" /> 일정 추가
          </button>
        </fieldset>

        <fieldset className="form-section form-section-memory" id="automation-step-4">
          <legend><span>4</span> 초기 메모리</legend>
          <p className="form-section-description">다음 실행에도 유지할 사실, 목표 또는 추적 대상을 등록하세요.</p>
          <div className="memory-editor-list">
            {quickMemoryEntries.map((item, index) => (
              <div className="memory-editor-row" key={index}>
                <input
                  required
                  aria-label={`메모리 ${index + 1} 주제`}
                  value={item.subject}
                  onChange={(event) => updateQuickMemoryEntries(quickMemoryEntries.map((current, itemIndex) => (
                    itemIndex === index ? { ...current, subject: event.target.value } : current
                  )))}
                  placeholder="추적 주제"
                />
                <select
                  aria-label={`메모리 ${index + 1} 상태`}
                  value={item.status}
                  onChange={(event) => updateQuickMemoryEntries(quickMemoryEntries.map((current, itemIndex) => (
                    itemIndex === index ? { ...current, status: event.target.value as MemoryStatus } : current
                  )))}
                >
                  {memoryStatuses.map((status) => <option value={status.value} key={status.value}>{status.label}</option>)}
                </select>
                <input
                  aria-label={`메모리 ${index + 1} 우선순위`}
                  type="number"
                  min={0}
                  max={100}
                  value={item.priority}
                  onChange={(event) => updateQuickMemoryEntries(quickMemoryEntries.map((current, itemIndex) => (
                    itemIndex === index ? { ...current, priority: Number(event.target.value) } : current
                  )))}
                />
                <input
                  aria-label={`메모리 ${index + 1} 메모`}
                  value={item.note ?? ""}
                  onChange={(event) => updateQuickMemoryEntries(quickMemoryEntries.map((current, itemIndex) => (
                    itemIndex === index ? { ...current, note: event.target.value } : current
                  )))}
                  placeholder="사용자 메모"
                />
                <button className="icon-button" type="button" aria-label={`${item.subject || `메모리 ${index + 1}`} 제거`} onClick={() => updateQuickMemoryEntries(quickMemoryEntries.filter((_, itemIndex) => itemIndex !== index))}>
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
          {quickMemoryEntries.length === 0 ? (
            <div className="memory-empty-state">
              <span><Database size={20} aria-hidden="true" /></span>
              <div><strong>아직 추적 대상이 없습니다.</strong><small>필요할 때만 추가하세요. 초기 메모리 없이도 자동화를 만들 수 있습니다.</small></div>
            </div>
          ) : null}
          <button className="secondary-button memory-add-button" type="button" onClick={() => updateQuickMemoryEntries([...quickMemoryEntries, { subject: "", status: "tracking", priority: 50 }])}>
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

        <fieldset className="form-section form-section-domain" id="automation-step-5">
          <legend><span>5</span> 데이터·근거 요구사항 확인</legend>
          <p className="form-section-description">실행 전에 메모리 구조, 데이터 요구사항, Evidence와 게시 품질 계약을 확인하세요.</p>
          {domainKind === "user_defined" ? (
            <div className="domain-create-fields">
              <label><span>Evidence quality policy JSON</span><textarea aria-label="Evidence quality policy JSON" rows={9} value={evidenceQualityPolicyText} onChange={(event) => { setEvidenceQualityPolicyText(event.target.value); setPreview(undefined); }} /></label>
              <details className="advanced-json-disclosure">
                <summary>고급: 선언형 게시 품질 정책</summary>
                <p className="field-help">인용률·근거 freshness 수·claim 수·필수 결과 경로만 JSON 데이터로 선언합니다. 코드·정규식·템플릿은 실행되지 않습니다.</p>
                <label><span>선언형 게시 정책 JSON</span><textarea aria-label="선언형 게시 정책 JSON" rows={13} value={declarativePublicationPolicyText} onChange={(event) => { setDeclarativePublicationPolicyText(event.target.value); setPreview(undefined); }} /></label>
              </details>
              <label><span>메모리 JSON Schema</span><textarea rows={7} value={memorySchemaText} onChange={(event) => { setMemorySchemaText(event.target.value); setPreview(undefined); }} placeholder="비우면 schemaless" /></label>
              <label><span>메모리 UI Schema</span><textarea rows={9} value={memoryUiSchemaText} onChange={(event) => { setMemoryUiSchemaText(event.target.value); setPreview(undefined); }} placeholder="비우면 범용 표·폼을 사용합니다" /></label>
              <label><span>데이터 요구사항</span><textarea rows={2} value={dataRequirementsText} onChange={(event) => { setDataRequirementsText(event.target.value); setPreview(undefined); }} placeholder="줄바꿈 또는 쉼표 구분" /></label>
              <section aria-label="등록된 Evidence adapters">
                <strong>등록된 Evidence adapters</strong>
                <p className="form-section-description" style={{ color: "#667186" }}>신뢰된 서버 adapter의 정확한 버전·trust·config 계약만 선택할 수 있습니다.</p>
                {evidenceAdapters.map((adapter) => (
                  <article key={`${adapter.id}@${adapter.version}`} data-testid={`evidence-adapter-${adapter.id}-${adapter.version}`}>
                    <div>
                      <strong>{adapter.id}</strong>
                      <span>
                        v{adapter.version}
                        {adapter.version === adapter.defaultVersion ? " · 기본 버전" : ""}
                        {` · ${adapter.trustPolicy.networkAccess} · ${adapter.trustPolicy.allowedTrustTiers.join(", ")}`}
                      </span>
                      <small>{adapter.trustPolicy.description}</small>
                    </div>
                    <button
                      type="button"
                      className="secondary-button"
                      aria-label={`${adapter.id} ${adapter.version} 근거 요구사항 추가`}
                      onClick={() => appendEvidenceRequirement(adapter)}
                    >
                      <Plus size={14} /> 요구사항 템플릿 추가
                    </button>
                    <details>
                      <summary>config/output/trust 계약 확인</summary>
                      <pre>{JSON.stringify({
                        id: adapter.id,
                        version: adapter.version,
                        defaultVersion: adapter.defaultVersion,
                        implementationDigest: adapter.implementationDigest,
                        configSchema: adapter.configSchema,
                        outputSchema: adapter.outputSchema,
                        trustPolicy: adapter.trustPolicy,
                      }, null, 2)}</pre>
                    </details>
                  </article>
                ))}
              </section>
              <label><span>근거 요구사항 JSON (고급)</span><textarea aria-label="근거 요구사항 JSON" rows={8} value={evidenceRequirementsText} onChange={(event) => { setEvidenceRequirementsText(event.target.value); setPreview(undefined); }} /></label>
              <label><span>선언형 검증 규칙</span><textarea rows={5} value={validationRulesText} onChange={(event) => { setValidationRulesText(event.target.value); setPreview(undefined); }} /></label>
              <label><span>선언형 피드백 mapping</span><textarea rows={6} value={feedbackMappingsText} onChange={(event) => { setFeedbackMappingsText(event.target.value); setPreview(undefined); }} /></label>
            </div>
          ) : null}
          {domainKind === "predefined" ? (
            <details data-testid="selected-pack-contract"><summary>Pack 제공 계약 확인</summary><pre>{JSON.stringify(selectedPackContract, null, 2)}</pre></details>
          ) : null}
        </fieldset>

        <fieldset className="form-section form-section-wide form-section-preview" id="automation-step-6">
          <legend><span>6</span> 일정별 최종 실행 미리보기</legend>
          <p className="form-section-description">서버가 계산한 next run, compiled prompt와 초기 MemorySnapshot을 확인한 뒤에만 저장할 수 있습니다.</p>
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
            <section className="automation-preview-section" aria-labelledby="final-requirements-heading">
              <h3 id="final-requirements-heading">데이터·근거 요구사항</h3>
              <div className="automation-preview-contract-grid">
                <div>
                  <strong>데이터 요구사항</strong>
                  {preview.domainDefinition.dataRequirements.length ? (
                    <ul>{preview.domainDefinition.dataRequirements.map((item) => <li key={item}>{item}</li>)}</ul>
                  ) : <span>선언된 요구사항 없음</span>}
                </div>
                <div>
                  <strong>근거 요구사항</strong>
                  {preview.domainDefinition.evidenceRequirements.length ? (
                    <ul>{preview.domainDefinition.evidenceRequirements.map((requirement) => (
                      <li key={requirement.id}>
                        <strong>{requirement.title}</strong>
                        <span>
                          {requirement.required ? "필수" : "선택"}
                          {` · ${requirement.adapterId}@${requirement.adapterVersion ?? "default"}`}
                          {` · ${requirement.trustTier}`}
                          {requirement.maxAgeMinutes ? ` · ${requirement.maxAgeMinutes}분 이내` : ""}
                        </span>
                      </li>
                    ))}</ul>
                  ) : <span>선언된 근거 요구사항 없음</span>}
                </div>
                <div>
                  <strong>게시 품질 정책 · {preview.domainDefinition.declarativePublicationPolicy.policyVersion}</strong>
                  <ul>
                    <li>최소 인용률 {Math.round(preview.domainDefinition.declarativePublicationPolicy.minimumCitationCoverage * 100)}%</li>
                    <li>claim {preview.domainDefinition.declarativePublicationPolicy.minimumClaimCount}~{preview.domainDefinition.declarativePublicationPolicy.maximumClaimCount}개</li>
                    <li>필수 결과 구역 {preview.domainDefinition.declarativePublicationPolicy.requiredSections.length}개</li>
                    <li>stale 최대 {preview.domainDefinition.declarativePublicationPolicy.maximumStaleEvidenceCount}개 · unknown 최대 {preview.domainDefinition.declarativePublicationPolicy.maximumUnknownEvidenceCount}개</li>
                  </ul>
                </div>
              </div>
              <details className="advanced-json-disclosure">
                <summary>고급: 데이터·근거 계약 JSON</summary>
                <pre>{JSON.stringify({
                  dataRequirements: preview.domainDefinition.dataRequirements,
                  evidenceRequirements: preview.domainDefinition.evidenceRequirements,
                  declarativePublicationPolicy: preview.domainDefinition.declarativePublicationPolicy,
                }, null, 2)}</pre>
              </details>
            </section>
            <section className="automation-preview-section" aria-labelledby="final-schedules-heading">
              <h3 id="final-schedules-heading">일정별 다음 실행·최종 프롬프트 · {preview.scheduleTriggers.length}개</h3>
              <div className="automation-preview-schedule-list">
                {preview.scheduleTriggers.map((schedule, index) => (
                  <article key={schedule.triggerPreviewId} data-testid={`schedule-trigger-preview-${index + 1}`}>
                    <strong>{schedule.label}</strong>
                    <span>{schedule.time} · {schedule.timezone} · {new Date(schedule.nextRunAt).toLocaleString("ko-KR", {
                      timeZone: schedule.timezone,
                    })}</span>
                    <span>{schedule.triggerPreviewId} · {schedule.promptCompilerVersion}</span>
                    <dl>
                      <div><dt>실행 시각</dt><dd>{schedule.nextRunAt}</dd></div>
                      {Object.entries(schedule.contextVariables).map(([key, value]) => (
                        <div key={key}><dt>{key}</dt><dd>{previewValueSummary(value)}</dd></div>
                      ))}
                      {Object.keys(schedule.contextVariables).length === 0 ? (
                        <div><dt>실행 변수</dt><dd>없음</dd></div>
                      ) : null}
                    </dl>
                    <details>
                      <summary>{schedule.label} 최종 컴파일 프롬프트</summary>
                      <pre>{schedule.compiledPrompt}</pre>
                    </details>
                  </article>
                ))}
              </div>
              <details className="advanced-json-disclosure">
                <summary>고급: 기본 일정 compiledPrompt 호환 투영</summary>
                <pre>{preview.compiledPrompt}</pre>
              </details>
            </section>
            <section className="automation-preview-section" aria-labelledby="final-memory-heading">
              <h3 id="final-memory-heading">초기 MemorySnapshot 최종 미리보기</h3>
              {preview.initialMemorySnapshot.records.length ? (
                <ul className="automation-preview-memory-list">
                  {preview.initialMemorySnapshot.records.map((record) => (
                    <li key={record.id}>
                      <strong>{record.label}</strong>
                      <span>{record.namespace} / {record.recordType} · {record.managementState} · 우선순위 {record.priority}</span>
                      <span>{previewValueSummary(record.value)}</span>
                    </li>
                  ))}
                </ul>
              ) : <span>초기 메모리 없음</span>}
              <details className="advanced-json-disclosure">
                <summary>고급: 초기 MemorySnapshot JSON</summary>
                <pre>{JSON.stringify(preview.initialMemorySnapshot, null, 2)}</pre>
              </details>
            </section>
            <div>
              <strong>계약 검증</strong>
              <span>{preview.domainDefinition.kind} · {preview.memorySchema.mode} · 초기 레코드 {preview.validation.recordCount}개</span>
            </div>
          </section>
          ) : (
            <div className="memory-empty-state" data-testid="final-preview-empty">
              <span><Eye size={20} aria-hidden="true" /></span>
              <div><strong>아직 최종 미리보기가 없습니다.</strong><small>하단의 ‘다음 실행 미리보기’를 눌러 저장될 고정 입력을 확인하세요.</small></div>
            </div>
          )}
        </fieldset>
        {error ? <p className="form-error" role="alert">{error}</p> : null}
      </form>
    </ModalDialog>
  );
}

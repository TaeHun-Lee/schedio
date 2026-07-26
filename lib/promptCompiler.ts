import type {
  Automation,
  ExecutionInput,
  MemoryItem,
  MemoryStatus,
  PendingMemoryUpdate,
  PromptVersion,
} from "@/types/automation";
import { resolveDomainPack } from "./domainRegistry.ts";
import { projectMemoryRecords } from "./memoryKernel.ts";
import type {
  DomainDefinitionVersion,
  EvidenceItem,
  MemoryRecord,
} from "@/types/domain";

export const memoryStatusLabels: Record<MemoryStatus, string> = {
  tracking: "계속 추적",
  important: "중요",
  in_progress: "진행 중",
  blocked: "차단됨",
  resolved: "완료",
  ignored: "제외",
};

const memoryInstructions: Record<MemoryStatus, string> = {
  tracking: "다음 결과에서 변화 여부를 확인하세요.",
  important: "가장 높은 우선순위로 조사하고 이전 실행 대비 변화점을 강조하세요.",
  in_progress: "현재 진행 상황과 다음 단계를 확인하세요.",
  blocked: "차단 원인, 해소 조건과 가능한 대안을 조사하세요.",
  resolved: "기본 조사에서는 제외하고 다시 변화가 생겼을 때만 언급하세요.",
  ignored: "조사와 결과에서 제외하세요.",
};

export function describeMemoryInstruction(status: MemoryStatus) {
  return memoryInstructions[status];
}

export function compilePrompt({
  automation,
  promptVersion,
  memoryItems = [],
  memoryRecords,
  domainDefinition,
  evidenceItems = [],
  runContext = "지난 실행 이후 달라진 내용을 우선 확인합니다.",
  executionInput,
}: {
  automation: Automation;
  promptVersion: PromptVersion;
  memoryItems?: MemoryItem[];
  memoryRecords?: MemoryRecord[];
  domainDefinition?: DomainDefinitionVersion;
  evidenceItems?: EvidenceItem[];
  runContext?: string;
  executionInput?: ExecutionInput;
}) {
  const pack = resolveDomainPack(domainDefinition?.packId ?? automation.domainPackId);
  const orderedItems = [...memoryItems].sort((left, right) => right.priority - left.priority);
  const memoryContext = memoryRecords !== undefined
    ? (pack.projectMemory ?? projectMemoryRecords)(memoryRecords)
    : orderedItems.length
      ? orderedItems.map((item) => {
          const note = item.note ? ` 사용자 메모: ${item.note}` : "";
          return `- ${item.subject} · ${memoryStatusLabels[item.status]}: ${memoryInstructions[item.status]}${note}`;
        }).join("\n")
      : "- 저장된 메모리가 없습니다.";
  const evidenceContext = evidenceItems.length
    ? evidenceItems.map((item) => (
        `- [${item.id}] ${item.title} (${item.sourceType}, ${item.capturedAt}): ${JSON.stringify(item.value)}`
      )).join("\n")
    : "- 이번 실행에 고정된 외부 근거가 없습니다.";

  return [
    "[시스템 지침]",
    "사실과 해석을 구분하고 사용자가 빠르게 판단할 수 있도록 근거와 행동을 함께 제시하세요.",
    "",
    "[자동화 프롬프트]",
    promptVersion.instruction,
    "",
    "[도메인 계약]",
    domainDefinition
      ? `${domainDefinition.name} · ${domainDefinition.kind} · pack ${domainDefinition.packId} · definition v${domainDefinition.version}`
      : "범용 자유형 도메인",
    domainDefinition?.promptFragment?.trim() || "도메인 내부 값과 Schedio 관리 상태를 구분하세요.",
    domainDefinition?.dataRequirements.length
      ? `선언된 데이터 요구사항: ${domainDefinition.dataRequirements.join(", ")}`
      : "선언된 데이터 요구사항: 없음",
    domainDefinition?.validationRules.length
      ? `선언형 검증 규칙: ${domainDefinition.validationRules.map((rule) => `${rule.id}(${rule.severity}): ${rule.description}`).join(" | ")}`
      : "선언형 검증 규칙: 없음",
    "",
    `[현재 메모리 · v${automation.memoryVersion}]`,
    memoryContext,
    "",
    "[고정 근거]",
    evidenceContext,
    "",
    "[이번 실행 컨텍스트]",
    runContext,
    ...(executionInput
      ? [
          `실행 시각: ${executionInput.capturedAt}`,
          `실행 방식: ${executionInput.source}`,
          `실행 변수: ${JSON.stringify(executionInput.variables)}`,
          executionInput.previousRunSummary
            ? `이전 실행 요약: ${executionInput.previousRunSummary}`
            : "이전 실행 요약: 없음",
        ]
      : []),
    "",
    "[출력 지침]",
    promptVersion.outputInstruction,
    ...(domainDefinition?.reportSchema
      ? [`ResultEnvelope의 domainData 필드는 다음 JSON Schema를 따라야 합니다: ${JSON.stringify(domainDefinition.reportSchema)}`]
      : []),
  ].join("\n");
}

export function createMemoryUpdatePreview({
  resultItemId,
  memoryItem,
  nextStatus,
  nextNote,
}: {
  resultItemId: string;
  memoryItem: MemoryItem;
  nextStatus: MemoryStatus;
  nextNote?: string;
}): PendingMemoryUpdate {
  const normalizedNote = nextNote?.trim() || memoryItem.note;

  return {
    resultItemId,
    memoryItemId: memoryItem.id,
    subject: memoryItem.subject,
    previousStatus: memoryItem.status,
    nextStatus,
    previousNote: memoryItem.note,
    nextNote: normalizedNote,
    expectedMemoryVersion: 0,
    promptImpact: `${memoryItem.subject}: ${memoryStatusLabels[nextStatus]}. ${memoryInstructions[nextStatus]}${
      normalizedNote ? ` 사용자 메모: ${normalizedNote}` : ""
    }`,
  };
}

export function applyMemoryUpdate(
  memoryItems: MemoryItem[],
  update: PendingMemoryUpdate,
  updatedAt: string,
) {
  return memoryItems.map((item) => item.id === update.memoryItemId
    ? {
        ...item,
        status: update.nextStatus,
        note: update.nextNote,
        priority: update.nextStatus === "important"
          ? Math.max(item.priority, 90)
          : item.priority,
        updatedBy: "user" as const,
        updatedAt,
      }
    : item);
}

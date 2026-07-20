import type {
  Automation,
  MemoryItem,
  MemoryStatus,
  PendingMemoryUpdate,
  PromptVersion,
} from "@/types/automation";

export const memoryStatusLabels: Record<MemoryStatus, string> = {
  tracking: "계속 추적",
  important: "중요",
  in_progress: "진행 중",
  blocked: "차단됨",
  resolved: "완료",
  ignored: "제외",
};

const memoryInstructions: Record<MemoryStatus, string> = {
  tracking: "다음 결과에서 변경 여부를 확인하세요.",
  important: "가장 높은 우선순위로 조사하고 이전 실행 대비 변경점을 강조하세요.",
  in_progress: "현재 진행 상황과 다음 단계를 확인하세요.",
  blocked: "차단 원인과 해결 조건, 가능한 대안을 조사하세요.",
  resolved: "기본 조사 대상에서는 제외하고 다시 변화가 생겼을 때만 언급하세요.",
  ignored: "조사와 결과에서 제외하세요.",
};

export function describeMemoryInstruction(status: MemoryStatus) {
  return memoryInstructions[status];
}

export function compilePrompt({
  automation,
  promptVersion,
  memoryItems,
  runContext = "지난 실행 이후 달라진 내용을 우선 확인합니다.",
}: {
  automation: Automation;
  promptVersion: PromptVersion;
  memoryItems: MemoryItem[];
  runContext?: string;
}) {
  const orderedItems = [...memoryItems].sort((a, b) => b.priority - a.priority);
  const memoryContext = orderedItems.length
    ? orderedItems.map((item) => {
        const note = item.note ? ` 메모: ${item.note}` : "";
        return `- ${item.subject} · ${memoryStatusLabels[item.status]}: ${memoryInstructions[item.status]}${note}`;
      }).join("\n")
    : "- 저장된 메모리가 없습니다.";

  return [
    "[시스템 지시]",
    "사실과 변경점을 구분하고, 사용자가 빠르게 판단할 수 있도록 근거와 행동을 함께 제시하세요.",
    "",
    "[자동화 프롬프트]",
    promptVersion.instruction,
    "",
    `[현재 메모리 · v${automation.memoryVersion}]`,
    memoryContext,
    "",
    "[이번 실행 컨텍스트]",
    runContext,
    "",
    "[출력 계약]",
    promptVersion.outputInstruction,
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
        priority: update.nextStatus === "important" ? Math.max(item.priority, 90) : item.priority,
        updatedBy: "user" as const,
        updatedAt,
      }
    : item);
}


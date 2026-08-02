import type { ModelStructuredResult } from "@/types/automation";
import type { EvidenceItem, JsonSchema, JsonValue, MemoryRecord } from "@/types/domain";

function summarizeValue(record: MemoryRecord) {
  const value = typeof record.value === "string"
    ? record.value
    : JSON.stringify(record.value);
  return value.length > 180 ? `${value.slice(0, 177)}...` : value;
}

/** Deterministic, domain-neutral simulator used only for local pipeline tests. */
export function generateMockStructuredResult(
  memoryRecords: MemoryRecord[],
  runNumber: number,
  evidenceItems: EvidenceItem[] = [],
  reportSchema?: JsonSchema,
): ModelStructuredResult {
  const visible = memoryRecords
    .filter((record) => record.managementState !== "ignored")
    .sort((left, right) => right.priority - left.priority || left.label.localeCompare(right.label));
  const focus = visible[0];
  const changes = visible.slice(0, 3).map((record, index) => ({
    id: `change-${runNumber}-${index + 1}`,
    memoryRecordId: record.id,
    subject: record.label,
    title: `${record.label} 상태를 현재 메모리 기준으로 확인했습니다`,
    summary: summarizeValue(record),
    tone: record.managementState === "blocked" ? "warning" as const : "neutral" as const,
    memoryStatus: record.managementState,
  }));
  const evidence = evidenceItems.find((item) => item.fetchStatus === "succeeded");
  return {
    envelopeVersion: "2.0",
    claims: evidence ? [{
      id: `claim-${runNumber}-1`,
      statement: "The deterministic simulator consumed one pinned evidence item.",
      evidenceIds: [evidence.id],
      inference: false,
    }] : [],
    domainData: simulatorSchemaValue(reportSchema, runNumber),
    headline: focus
      ? `${focus.label}을(를) 우선순위에 따라 점검했습니다`
      : "활성 메모리 없이 범용 자동화를 실행했습니다",
    executiveSummary: `Memory v${runNumber}의 ${visible.length}개 활성 레코드를 범용 계약에 따라 처리했습니다. 이 결과는 외부 사실을 생성하지 않는 결정적 시뮬레이터 출력입니다.`,
    changes,
    findings: focus ? [{
      id: `finding-${runNumber}-1`,
      memoryRecordId: focus.id,
      subject: focus.label,
      title: "다음 실행에서 확인할 기준",
      summary: `${focus.namespace}/${focus.recordType} 레코드의 값과 관리 상태를 분리해 추적합니다.`,
      tone: "neutral",
      memoryStatus: focus.managementState,
    }] : [],
    actionItems: focus ? [{
      id: `action-${runNumber}-1`,
      title: `${focus.label} 검토`,
      description: "실제 모델과 입력 어댑터가 연결된 환경에서 근거와 변경점을 확인하세요.",
      priority: "medium",
    }] : [],
    sources: evidence ? [{
      id: `source-${runNumber}-1`,
      evidenceId: evidence.id,
      title: evidence.title,
    }] : [],
    nextRunSuggestions: focus && focus.managementState === "tracking" ? [{
      id: `suggestion-${runNumber}-1`,
      memoryRecordId: focus.id,
      subject: focus.label,
      recommendedStatus: "important",
      rationale: "현재 가장 높은 우선순위의 활성 레코드입니다.",
    }] : [],
    detail: "시뮬레이터는 도메인별 사실이나 출처를 만들지 않습니다. 범용 메모리 투영, 결과 스키마, 승인 흐름의 기술 검증에만 사용합니다.",
  };
}

function simulatorSchemaValue(
  schema: JsonSchema | undefined,
  runNumber: number,
  depth = 0,
): JsonValue {
  if (!schema || depth > 8) return null;
  if (schema.const !== undefined) return structuredClone(schema.const);
  if (schema.enum?.length) return structuredClone(schema.enum[0]);
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  if (type === "object" || schema.properties) {
    return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([key, child]) => [
      key,
      simulatorSchemaValue(child, runNumber, depth + 1),
    ]));
  }
  if (type === "array") return [];
  if (type === "string") return `simulated-${runNumber}`;
  if (type === "number" || type === "integer") return runNumber;
  if (type === "boolean") return true;
  return null;
}

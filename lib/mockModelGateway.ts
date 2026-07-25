import type { MemoryItem, StructuredResult } from "@/types/automation";

function statusFor(memoryItems: MemoryItem[], subject: string) {
  return memoryItems.find((item) => item.subject === subject)?.status ?? "tracking";
}

export function generateMockStructuredResult(
  memoryItems: MemoryItem[],
  runNumber: number,
): StructuredResult {
  const agentStatus = statusFor(memoryItems, "기업용 AI 에이전트");
  const regulationStatus = statusFor(memoryItems, "생성형 AI 규제");
  const agentIsImportant = agentStatus === "important";
  const regulationIsResolved = regulationStatus === "resolved" || regulationStatus === "ignored";

  return {
    headline: agentIsImportant
      ? "기업용 AI 에이전트 도입 신호를 우선 분석했습니다"
      : "AI 에이전트 표준화 경쟁이 본격화됐습니다",
    executiveSummary: agentIsImportant
      ? `Memory v${runNumber}의 우선순위를 반영해 기업용 AI 에이전트의 배포 방식과 운영 통제 변화를 집중 분석했습니다. 세 가지 핵심 변화 중 두 가지는 실제 도입 결정에 영향을 줄 수 있습니다.`
      : "주요 플랫폼이 에이전트 실행 표준과 기업용 관리 기능을 강화했습니다. 모델 성능 경쟁보다 실제 업무 배치와 통제 가능성이 중요한 평가 기준으로 이동하고 있습니다.",
    changes: [
      {
        id: `change-agent-${runNumber}`,
        subject: "기업용 AI 에이전트",
        title: agentIsImportant ? "기업 도입 사례를 최우선으로 재분석" : "에이전트 운영 표준 경쟁 확대",
        summary: agentIsImportant
          ? "사용자가 지정한 중요 상태에 따라 배포 승인, 권한 제어, 실행 이력 기능을 중심으로 결과를 다시 구성했습니다."
          : "복수의 플랫폼이 도구 호출과 권한 제어 방식을 제품 전면에 배치했습니다.",
        tone: "positive",
        memoryStatus: agentStatus,
      },
      ...(!regulationIsResolved ? [{
        id: `change-regulation-${runNumber}`,
        subject: "생성형 AI 규제",
        title: "규제 논의가 모델 공개보다 운영 책임으로 이동",
        summary: "도입 기업의 검증 기록과 사람이 개입하는 승인 절차가 주요 요구사항으로 부상했습니다.",
        tone: "warning" as const,
        memoryStatus: regulationStatus,
      }] : []),
    ],
    findings: [
      {
        id: `finding-control-${runNumber}`,
        subject: "기업용 AI 에이전트",
        title: "성능보다 통제 가능성이 구매 기준이 되고 있습니다",
        summary: "권한 범위, 실행 감사 로그, 실패 시 중단 정책이 기업 도입 평가에서 핵심 항목으로 확인됩니다.",
        tone: "neutral",
        memoryStatus: agentStatus,
      },
      {
        id: `finding-memory-${runNumber}`,
        subject: "에이전트 메모리",
        title: "장기 메모리에는 명시적인 사용자 승인 흐름이 필요합니다",
        summary: "자동 축적보다 상태 변경 이력과 복원 기능을 제공하는 설계가 신뢰 형성에 유리합니다.",
        tone: "neutral",
        memoryStatus: "tracking",
      },
    ],
    actionItems: [
      {
        id: `action-evaluate-${runNumber}`,
        title: "에이전트 도입 평가표 업데이트",
        description: "모델 정확도 외에 권한 제어, 감사 이력, 메모리 복원 항목을 추가하세요.",
        priority: "high",
      },
      {
        id: `action-watch-${runNumber}`,
        title: "다음 실행에서 실제 배포 사례 추적",
        description: "개념 발표가 아닌 운영 환경의 도입 수치와 실패 사례를 우선 확인하세요.",
        priority: "medium",
      },
    ],
    sources: [
      {
        id: `source-platform-${runNumber}`,
        publisher: "공식 제품 업데이트",
        title: "기업용 에이전트 실행과 관리 기능 발표",
        publishedAt: "2025.05.20",
        url: "https://example.com/product-update",
      },
      {
        id: `source-research-${runNumber}`,
        publisher: "산업 리서치",
        title: "AI 에이전트 도입 기업의 운영 통제 요구 분석",
        publishedAt: "2025.05.20",
        url: "https://example.com/industry-research",
      },
    ],
    nextRunSuggestions: [
      {
        id: `suggestion-agent-${runNumber}`,
        subject: "기업용 AI 에이전트",
        recommendedStatus: "important",
        rationale: "제품 발표보다 실제 배포 사례가 늘고 있어 우선 추적 가치가 높습니다.",
      },
    ],
    detail: "이번 실행은 에이전트 기술 자체보다 조직이 안전하게 배포하고 통제할 수 있는 조건을 중심으로 비교했습니다. 원본 응답은 구조화 결과와 함께 실행 기록에 보존됩니다.",
  };
}

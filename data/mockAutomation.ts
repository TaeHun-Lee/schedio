import { generateMockStructuredResult } from "@/lib/mockModelGateway";
import type {
  Automation,
  ExecutionRun,
  MemoryItem,
  PromptVersion,
} from "@/types/automation";

export const initialAutomation: Automation = {
  id: "morning-briefing",
  name: "Morning IT/AI Briefing",
  description: "매일 아침 IT/AI 산업의 핵심 변화와 실행 가능한 시사점을 정리합니다.",
  scheduleLabel: "매일 · 평일",
  time: "09:00",
  timezone: "Asia/Seoul",
  owner: "Alex",
  model: "gpt-5.6-sol",
  status: "active",
  promptVersion: 3,
  memoryVersion: 8,
  nextRunAt: "2025.05.21 (수) 09:00",
};

export const initialPromptVersion: PromptVersion = {
  id: "prompt-morning-v3",
  automationId: initialAutomation.id,
  version: 3,
  instruction: "매일 IT/AI 산업의 주요 변화를 조사하고, 업무 의사결정에 영향을 줄 수 있는 변화와 실제 도입 신호를 중심으로 분석하세요.",
  outputInstruction: "headline, executiveSummary, changes, findings, actionItems, sources, nextRunSuggestions, detail을 포함한 구조화 결과를 반환하세요.",
  changeReason: "실제 기업 도입 신호를 우선하도록 범위를 구체화",
  previousVersionId: "prompt-morning-v2",
  createdBy: "user",
  createdAt: "2025-05-18T02:10:00.000Z",
};

export const previousPromptVersion: PromptVersion = {
  id: "prompt-morning-v2",
  automationId: initialAutomation.id,
  version: 2,
  instruction: "매일 IT/AI 산업의 주요 뉴스를 조사하고 핵심 내용을 요약하세요.",
  outputInstruction: "핵심 요약, 주요 뉴스, 출처를 구조화해 반환하세요.",
  changeReason: "초기 뉴스 요약 프롬프트",
  createdBy: "user",
  createdAt: "2025-05-12T02:10:00.000Z",
};

export const initialMemoryItems: MemoryItem[] = [
  {
    id: "memory-regulation",
    automationId: initialAutomation.id,
    subject: "생성형 AI 규제",
    status: "tracking",
    note: "기업의 운영 책임과 감사 의무를 중심으로 확인",
    priority: 70,
    sourceRunId: "run-morning-7",
    updatedBy: "user",
    updatedAt: "2025-05-19T23:50:00.000Z",
  },
  {
    id: "memory-enterprise-agent",
    automationId: initialAutomation.id,
    subject: "기업용 AI 에이전트",
    status: "tracking",
    note: "실제 배포 사례가 있는지 확인",
    priority: 65,
    sourceRunId: "run-morning-7",
    updatedBy: "user",
    updatedAt: "2025-05-19T23:52:00.000Z",
  },
  {
    id: "memory-apple-intelligence",
    automationId: initialAutomation.id,
    subject: "Apple Intelligence 출시 일정",
    status: "resolved",
    note: "확인 완료. 일정 변경이 있을 때만 다시 언급",
    priority: 20,
    sourceRunId: "run-morning-6",
    updatedBy: "user",
    updatedAt: "2025-05-18T00:30:00.000Z",
  },
  {
    id: "memory-agent-memory",
    automationId: initialAutomation.id,
    subject: "에이전트 메모리",
    status: "tracking",
    note: "사용자 승인과 복원 기능을 우선 확인",
    priority: 55,
    sourceRunId: "run-morning-7",
    updatedBy: "user",
    updatedAt: "2025-05-19T23:54:00.000Z",
  },
  {
    id: "memory-crypto",
    automationId: initialAutomation.id,
    subject: "암호화폐 관련 뉴스",
    status: "ignored",
    note: "현재 브리핑 범위에서 제외",
    priority: 0,
    sourceRunId: "run-morning-5",
    updatedBy: "user",
    updatedAt: "2025-05-17T00:10:00.000Z",
  },
];

const initialResult = generateMockStructuredResult(initialMemoryItems, initialAutomation.memoryVersion);

export const initialRuns: ExecutionRun[] = [
  {
    id: "run-morning-8",
    automationId: initialAutomation.id,
    trigger: "scheduled",
    status: "succeeded",
    promptVersion: initialAutomation.promptVersion,
    memoryVersion: initialAutomation.memoryVersion,
    idempotencyKey: "morning-briefing:2025-05-20T09:00:00+09:00",
    scheduledFor: "2025-05-20T00:00:00.000Z",
    startedAt: "2025-05-20T00:00:05.000Z",
    completedAt: "2025-05-20T00:02:39.000Z",
    durationMs: 154000,
    provider: "simulator",
    model: "schedio-deterministic-v1",
    artifact: {
      id: "artifact-morning-8",
      runId: "run-morning-8",
      rawOutput: JSON.stringify(initialResult),
      structuredResult: initialResult,
      rendererVersion: "result-blocks-v1",
      createdAt: "2025-05-20T00:02:39.000Z",
    },
  },
];

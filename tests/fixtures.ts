import type {
  Automation,
  MemoryItem,
  PromptVersion,
  StructuredResult,
} from "../types/automation.ts";

export const automationFixture: Automation = {
  id: "automation-1",
  workspaceId: "workspace-1",
  name: "Morning Briefing",
  description: "테스트 자동화",
  scheduleLabel: "매일 · 평일",
  scheduleKind: "weekdays",
  weekdays: [1, 2, 3, 4, 5],
  time: "09:00",
  timezone: "Asia/Seoul",
  holidayPolicy: "run",
  holidays: [],
  owner: "Alex",
  model: "gpt-4.1-mini",
  outputTemplate: "briefing",
  status: "active",
  promptVersion: 3,
  memoryVersion: 8,
  revision: 4,
  nextRunAt: "2026-07-27T00:00:00.000Z",
  createdAt: "2026-07-20T00:00:00.000Z",
  updatedAt: "2026-07-25T00:00:00.000Z",
};

export const promptFixture: PromptVersion = {
  id: "prompt-3",
  automationId: automationFixture.id,
  version: 3,
  instruction: "IT/AI 산업의 주요 변화를 분석하세요.",
  outputInstruction: "구조화 결과를 반환하세요.",
  changeReason: "출처 보강",
  createdBy: "user",
  createdById: "alex@example.com",
  createdAt: "2026-07-20T00:00:00.000Z",
};

export const memoryFixtures: MemoryItem[] = [
  {
    id: "memory-agent",
    automationId: automationFixture.id,
    subject: "기업용 AI 에이전트",
    status: "tracking",
    note: "실제 배포 사례 확인",
    priority: 60,
    updatedBy: "user",
    updatedById: "alex@example.com",
    updatedAt: "2026-07-20T00:00:00.000Z",
  },
  {
    id: "memory-crypto",
    automationId: automationFixture.id,
    subject: "암호화폐 관련 뉴스",
    status: "ignored",
    priority: 0,
    updatedBy: "user",
    updatedById: "alex@example.com",
    updatedAt: "2026-07-20T00:00:00.000Z",
  },
];

export const structuredResultFixture: StructuredResult = {
  headline: "기업용 AI 에이전트 도입이 확대됐습니다",
  executiveSummary: "운영 통제와 실제 배포 사례가 핵심 변화입니다.",
  changes: [{
    id: "change-1",
    subject: "기업용 AI 에이전트",
    title: "실제 배포 사례 증가",
    summary: "두 곳의 운영 사례가 새로 확인됐습니다.",
    tone: "positive",
    memoryStatus: "tracking",
  }],
  findings: [],
  actionItems: [{
    id: "action-1",
    title: "운영 통제 검토",
    description: "승인과 감사 로그 요건을 확인하세요.",
    priority: "high",
  }],
  sources: [{
    id: "source-1",
    publisher: "공식 문서",
    title: "Agent deployment guide",
    publishedAt: "2026-07-24",
    url: "https://example.com/agent-guide",
  }],
  nextRunSuggestions: [{
    id: "suggestion-1",
    subject: "기업용 AI 에이전트",
    recommendedStatus: "important",
    rationale: "운영 사례 변화를 우선 추적할 가치가 있습니다.",
  }],
  detail: "검증된 출처를 기준으로 주요 변화를 비교했습니다.",
};

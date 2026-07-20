import type { AttentionItemData, ScheduleItem } from "@/types/schedule";

export const DEMO_WEEK_START = new Date(2025, 4, 19);

export const initialSchedules: ScheduleItem[] = [
  {
    id: "morning-briefing",
    title: "Morning IT/AI Briefing",
    time: "09:00",
    date: "2025-05-20",
    displayDate: "2025.05.20 (화)",
    recurrence: "매일 · 평일",
    owner: "Alex",
    model: "GPT-4o",
    status: "running",
    duration: "00:02:34",
  },
  {
    id: "market-opening-check",
    title: "미국장 개장 점검",
    time: "09:30",
    date: "2025-05-20",
    displayDate: "2025.05.20 (화)",
    recurrence: "매일 · 평일",
    owner: "Team Market",
    model: "GPT-4o mini",
    status: "scheduled",
  },
  {
    id: "daily-sales-digest",
    title: "Daily Sales Digest",
    time: "12:00",
    date: "2025-05-20",
    displayDate: "2025.05.20 (화)",
    recurrence: "매일 · 평일",
    owner: "Sales Team",
    model: "GPT-4o",
    status: "scheduled",
  },
  {
    id: "competitor-watch",
    title: "Weekly Competitor Watch",
    time: "15:00",
    date: "2025-05-20",
    displayDate: "2025.05.20 (화)",
    recurrence: "매주 · 월요일",
    owner: "Biz Team",
    model: "GPT-4o",
    status: "scheduled",
  },
  {
    id: "evening-summary",
    title: "Evening Summary",
    time: "18:30",
    date: "2025-05-20",
    displayDate: "2025.05.20 (화)",
    recurrence: "매일 · 평일",
    owner: "Alex",
    model: "GPT-4o mini",
    status: "completed",
    duration: "00:01:48",
  },
];

export const initialAttentionItems: AttentionItemData[] = [
  {
    id: "collection-error",
    title: "지식 요약 리포트 — 데이터 수집 오류",
    description: "2025.05.19 18:30 실행 중 데이터 수집 단계에서 오류 발생",
    action: "retry",
    actionLabel: "다시 실행",
    scheduleId: "evening-summary",
    status: "idle",
  },
  {
    id: "drive-expired",
    title: "Google Drive 연결 — 인증 만료",
    description: "Google Drive 연결 인증이 만료되었습니다.",
    action: "reconnect",
    actionLabel: "다시 연결",
    status: "idle",
  },
  {
    id: "briefing-review",
    title: "시장 점검 브리핑 — 검토 필요",
    description: "2025.05.20 08:30 결과에 대한 검토가 필요합니다.",
    action: "review",
    actionLabel: "검토하기",
    scheduleId: "market-opening-check",
    status: "idle",
  },
];

export const statusLabels = {
  running: "진행 중",
  scheduled: "예정",
  completed: "완료",
  failed: "실패",
  review_required: "검토 필요",
} as const;

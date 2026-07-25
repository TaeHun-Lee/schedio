export type ScheduleStatus =
  | "running"
  | "scheduled"
  | "completed"
  | "paused"
  | "failed"
  | "review_required";

export interface ScheduleItem {
  id: string;
  title: string;
  time: string;
  date: string;
  displayDate: string;
  recurrence: string;
  owner: string;
  model: string;
  status: ScheduleStatus;
  duration?: string;
}

export interface ScheduleDraft {
  title: string;
  time: string;
  recurrence: string;
  owner: string;
}

export type AttentionAction = "retry" | "reconnect" | "review";
export type AttentionStatus = "idle" | "running" | "resolved";

export interface AttentionItemData {
  id: string;
  title: string;
  description: string;
  action: AttentionAction;
  actionLabel: string;
  scheduleId?: string;
  status: AttentionStatus;
}

import type { JsonValue } from "./domain";

export type {
  CalendarProviderDescriptor,
  CalendarProviderRef,
} from "./domain";

export type ScheduleKind =
  | "daily"
  | "weekdays"
  | "weekly"
  | "monthly_last_day";

export type HolidayPolicy = "run" | "skip";
export type MissedRunPolicy = "skip" | "run_once" | "catch_up";

export interface CalendarProviderOccurrenceInput {
  localDate: string;
  timezone: string;
  requestedTime: string;
}

export interface CalendarProviderOccurrenceAdjustment {
  closed: boolean;
  adjustedTime?: string;
}

export interface ScheduleTriggerInput {
  label: string;
  scheduleKind: ScheduleKind;
  weekdays?: number[];
  time: string;
  timezone: string;
  holidayPolicy: HolidayPolicy;
  holidays?: string[];
  missedRunPolicy?: MissedRunPolicy;
  contextVariables?: Record<string, JsonValue>;
  calendarRef?: string;
  changeReason?: string;
}

export interface ScheduleTriggerPreview extends ScheduleTriggerInput {
  weekdays: number[];
  holidays: string[];
  missedRunPolicy: MissedRunPolicy;
  contextVariables: Record<string, JsonValue>;
  nextRunAt: string;
  scheduleLabel: string;
}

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

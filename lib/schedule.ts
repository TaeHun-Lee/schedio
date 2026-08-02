import type {
  HolidayPolicy,
  ScheduleKind,
} from "@/types/automation";
import type {
  ScheduleTriggerInput,
  ScheduleTriggerPreview,
} from "@/types/schedule";
import {
  type CalendarProviderRegistry,
} from "./calendarProviderRegistry.ts";
import { calendarProviderRegistry } from "./domainRegistry.ts";

export interface ScheduleDefinition {
  scheduleKind: ScheduleKind;
  weekdays?: number[];
  time: string;
  timezone: string;
  holidayPolicy?: HolidayPolicy;
  holidays?: string[];
  calendarRef?: string;
}

interface LocalDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const DAY_MS = 86_400_000;
const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(timezone: string) {
  let value = formatterCache.get(timezone);
  if (!value) {
    value = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatterCache.set(timezone, value);
  }
  return value;
}

export function isValidTimezone(timezone: string) {
  try {
    formatter(timezone).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function isValidTime(value: string) {
  if (!/^\d{2}:\d{2}$/.test(value)) return false;
  const [hour, minute] = value.split(":").map(Number);
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
}

function localParts(instant: Date, timezone: string): LocalDateTime {
  const parts = formatter(timezone).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
  };
}

function dateKey(value: Pick<LocalDateTime, "year" | "month" | "day">) {
  return [
    value.year.toString().padStart(4, "0"),
    value.month.toString().padStart(2, "0"),
    value.day.toString().padStart(2, "0"),
  ].join("-");
}

function dateFromOrdinal(ordinal: number) {
  const value = new Date(ordinal * DAY_MS);
  return {
    year: value.getUTCFullYear(),
    month: value.getUTCMonth() + 1,
    day: value.getUTCDate(),
  };
}

function ordinal(value: Pick<LocalDateTime, "year" | "month" | "day">) {
  return Date.UTC(value.year, value.month - 1, value.day) / DAY_MS;
}

function weekday(value: Pick<LocalDateTime, "year" | "month" | "day">) {
  return new Date(Date.UTC(value.year, value.month - 1, value.day)).getUTCDay();
}

function isLastDayOfMonth(
  value: Pick<LocalDateTime, "year" | "month" | "day">,
) {
  return new Date(Date.UTC(value.year, value.month, 0)).getUTCDate() === value.day;
}

function timezoneOffsetAt(instantMs: number, timezone: string) {
  const rounded = Math.floor(instantMs / 60_000) * 60_000;
  const parts = localParts(new Date(rounded), timezone);
  const representedAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
  );
  return representedAsUtc - rounded;
}

function exactUtcCandidates(local: LocalDateTime, timezone: string) {
  const naiveUtc = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
  );
  const offsets = new Set<number>();
  for (const probeHours of [-36, -12, 0, 12, 36]) {
    offsets.add(timezoneOffsetAt(naiveUtc + probeHours * 3_600_000, timezone));
  }

  return [...offsets]
    .map((offset) => naiveUtc - offset)
    .filter((candidate) => {
      const parts = localParts(new Date(candidate), timezone);
      return (
        parts.year === local.year
        && parts.month === local.month
        && parts.day === local.day
        && parts.hour === local.hour
        && parts.minute === local.minute
      );
    })
    .sort((a, b) => a - b);
}

function utcCandidatesWithDstForwardPolicy(
  local: LocalDateTime,
  timezone: string,
) {
  const exact = exactUtcCandidates(local, timezone);
  if (exact.length) return exact;

  // DST spring-forward can make a local wall-clock time nonexistent. Schedio's
  // explicit policy is to run at the first valid minute after the gap.
  const naive = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
  );
  for (let minutes = 1; minutes <= 180; minutes += 1) {
    const shifted = new Date(naive + minutes * 60_000);
    const candidates = exactUtcCandidates({
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth() + 1,
      day: shifted.getUTCDate(),
      hour: shifted.getUTCHours(),
      minute: shifted.getUTCMinutes(),
    }, timezone);
    if (candidates.length) return candidates;
  }
  throw new Error("DST_GAP_COULD_NOT_BE_RESOLVED");
}

function shouldRunOnDate(
  date: Pick<LocalDateTime, "year" | "month" | "day">,
  definition: ScheduleDefinition,
) {
  if (
    definition.holidayPolicy === "skip"
    && new Set(definition.holidays ?? []).has(dateKey(date))
  ) {
    return false;
  }
  const day = weekday(date);
  switch (definition.scheduleKind) {
    case "daily":
      return true;
    case "weekdays":
      return day >= 1 && day <= 5;
    case "weekly":
      return (definition.weekdays ?? [1]).includes(day);
    case "monthly_last_day":
      return isLastDayOfMonth(date);
  }
}

export function validateScheduleDefinition(
  definition: ScheduleDefinition,
  registry: CalendarProviderRegistry = calendarProviderRegistry,
) {
  if (!isValidTimezone(definition.timezone)) {
    throw new Error("INVALID_TIMEZONE");
  }
  if (!isValidTime(definition.time)) {
    throw new Error("INVALID_TIME");
  }
  if (
    definition.scheduleKind === "weekly"
    && (
      !definition.weekdays?.length
      || definition.weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
    )
  ) {
    throw new Error("INVALID_WEEKDAYS");
  }
  if (
    (definition.holidays ?? []).some(
      (holiday) => !/^\d{4}-\d{2}-\d{2}$/.test(holiday),
    )
  ) {
    throw new Error("INVALID_HOLIDAY");
  }
  if (definition.calendarRef) {
    registry.resolve(definition.calendarRef);
  }
}

export function calculateNextRunAt(
  afterIso: string,
  definition: ScheduleDefinition,
  registry: CalendarProviderRegistry = calendarProviderRegistry,
) {
  validateScheduleDefinition(definition, registry);
  const after = new Date(afterIso);
  if (Number.isNaN(after.getTime())) throw new Error("INVALID_AFTER");

  const afterLocal = localParts(after, definition.timezone);
  const startOrdinal = ordinal(afterLocal);
  const provider = definition.calendarRef
    ? registry.resolve(definition.calendarRef)
    : undefined;

  for (let offsetDays = 0; offsetDays <= 400; offsetDays += 1) {
    const date = dateFromOrdinal(startOrdinal + offsetDays);
    if (!shouldRunOnDate(date, definition)) continue;
    const adjustment = provider?.adjustOccurrence({
      localDate: dateKey(date),
      timezone: definition.timezone,
      requestedTime: definition.time,
    });
    if (adjustment?.closed) continue;
    const [hour, minute] = (adjustment?.adjustedTime ?? definition.time)
      .split(":")
      .map(Number);
    const candidates = utcCandidatesWithDstForwardPolicy({
      ...date,
      hour,
      minute,
    }, definition.timezone);
    const candidate = candidates.find((value) => value > after.getTime());
    if (candidate !== undefined) return new Date(candidate).toISOString();
  }
  throw new Error("NEXT_RUN_NOT_FOUND");
}

export function previewScheduleTriggers(
  afterIso: string,
  triggers: ScheduleTriggerInput[],
): ScheduleTriggerPreview[] {
  return triggers.map((trigger) => ({
    ...trigger,
    weekdays: trigger.weekdays ?? [],
    holidays: trigger.holidays ?? [],
    missedRunPolicy: trigger.missedRunPolicy ?? "run_once",
    contextVariables: trigger.contextVariables ?? {},
    nextRunAt: calculateNextRunAt(afterIso, trigger),
    scheduleLabel: scheduleLabelFor(trigger.scheduleKind, trigger.weekdays),
  }));
}

export function scheduleLabelFor(
  scheduleKind: ScheduleKind,
  weekdays: number[] = [],
) {
  if (scheduleKind === "daily") return "매일";
  if (scheduleKind === "weekdays") return "매일 · 평일";
  if (scheduleKind === "monthly_last_day") return "매월 · 말일";
  const labels = ["일", "월", "화", "수", "목", "금", "토"];
  return `매주 · ${weekdays.map((day) => labels[day]).join(",")}`;
}

export function formatLocalRunAt(instantIso: string, timezone: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(instantIso));
}

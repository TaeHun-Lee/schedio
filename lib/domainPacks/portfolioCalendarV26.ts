import type { TrustedCalendarProviderRegistration } from "../calendarProviderRegistry.ts";
import { defineImmutableBuiltIn } from "../immutableBuiltInDefinition.ts";

const KRX_RULES = "https://global.krx.co.kr/contents/GLB/06/0602/0602010201/GLB0602010201T1.jsp";
const KOREA_2026_ALMANAC = "https://www.kasi.re.kr/kor/post/newsMaterial/32031";
const NYSE_CALENDAR = "https://www.nyse.com/trade/hours-calendars";

function utcWeekday(localDate: string) {
  return new Date(`${localDate}T00:00:00.000Z`).getUTCDay();
}

function timeMinutes(value: string) {
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

function minuteTime(value: number) {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

/** Preserve the requested lead to the regular close only within the last session hour. */
function closeRelativeEarlyTime(requestedTime: string) {
  const requested = timeMinutes(requestedTime);
  const regularClose = 16 * 60;
  const earlyClose = 13 * 60;
  if (requested < regularClose - 60 || requested > regularClose) return requestedTime;
  return minuteTime(earlyClose - (regularClose - requested));
}

function adjustXkrxOccurrence({ localDate }: { localDate: string }) {
  // 2026 is the only reviewed static table. The dates combine the KRX rule
  // categories with the official 2026 government almanac; extraordinary
  // closures are deliberately not extrapolated beyond this immutable version.
  const closedDates = new Set([
    "2026-01-01",
    "2026-02-16", "2026-02-17", "2026-02-18",
    "2026-03-02",
    "2026-05-01", "2026-05-05", "2026-05-25",
    "2026-06-03",
    "2026-08-17",
    "2026-09-24", "2026-09-25",
    "2026-10-05", "2026-10-09",
    "2026-12-25", "2026-12-31",
  ]);
  const weekday = utcWeekday(localDate);
  return { closed: weekday === 0 || weekday === 6 || closedDates.has(localDate) };
}

function adjustXnysOccurrence({ localDate, requestedTime }: { localDate: string; requestedTime: string }) {
  const closedDates = new Set([
    "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25",
    "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
    "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31",
    "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
    "2028-01-17", "2028-02-21", "2028-04-14", "2028-05-29", "2028-06-19",
    "2028-07-04", "2028-09-04", "2028-11-23", "2028-12-25",
  ]);
  const earlyCloseDates = new Set([
    "2026-11-27", "2026-12-24",
    "2027-11-26",
    "2028-07-03", "2028-11-24",
  ]);
  const weekday = utcWeekday(localDate);
  if (weekday === 0 || weekday === 6 || closedDates.has(localDate)) return { closed: true };
  if (earlyCloseDates.has(localDate)) {
    const adjustedTime = closeRelativeEarlyTime(requestedTime);
    return adjustedTime === requestedTime ? { closed: false } : { closed: false, adjustedTime };
  }
  return { closed: false };
}

export const XKRX_CALENDAR_PROVIDER_V26: TrustedCalendarProviderRegistration = defineImmutableBuiltIn({
  id: "xkrx_official_sessions",
  version: "2026.1",
  implementationDigest: "sha256:8f68d7b5b9fdf1bbfd5be8f2b78a7037b3cc0fead0028dc6527706579ab71dea",
  label: "KRX equities (XKRX, reviewed 2026)",
  description: "KRX weekday, official public-holiday, Labor Day, and year-end closure rules for the reviewed 2026 table.",
  aliases: ["portfolio/calendar/xkrx/2026"],
  supportedTimezones: ["Asia/Seoul"],
  coverage: {
    startDate: "2026-01-01",
    endDate: "2026-12-31",
    reviewedAt: "2026-07-30",
    sourceUrls: [KRX_RULES, KOREA_2026_ALMANAC],
  },
  adjustOccurrence: adjustXkrxOccurrence,
  dependencySources: { utcWeekday },
}, "portfolio-tracker@2.6.0 XKRX calendar");

export const XNYS_CALENDAR_PROVIDER_V26: TrustedCalendarProviderRegistration = defineImmutableBuiltIn({
  id: "xnys_official_sessions",
  version: "2026-2028.1",
  implementationDigest: "sha256:4b65f866e8b7800b3d6bd5f483405b6d2c66ee1ff921047b6ca112efdf35857a",
  label: "NYSE equities (XNYS, reviewed 2026–2028)",
  description: "NYSE official closures and 1 p.m. ET early closes for the reviewed 2026–2028 calendar.",
  aliases: ["portfolio/calendar/xnys/2026-2028"],
  supportedTimezones: ["America/New_York"],
  coverage: {
    startDate: "2026-01-01",
    endDate: "2028-12-31",
    reviewedAt: "2026-07-30",
    sourceUrls: [NYSE_CALENDAR],
  },
  adjustOccurrence: adjustXnysOccurrence,
  dependencySources: { utcWeekday, timeMinutes, minuteTime, closeRelativeEarlyTime },
}, "portfolio-tracker@2.6.0 XNYS calendar");

export const portfolioCalendarProvidersV26 = defineImmutableBuiltIn([
  XKRX_CALENDAR_PROVIDER_V26,
  XNYS_CALENDAR_PROVIDER_V26,
], "portfolio-tracker@2.6.0 calendars");

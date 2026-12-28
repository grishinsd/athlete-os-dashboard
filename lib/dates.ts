/** Date helpers. Calendar days are local `YYYY-MM-DD` strings. */

const MS_PER_DAY = 86_400_000;

/** The athlete's local calendar day. */
export function localIsoDate(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Whole days since 1970-01-01 for a `YYYY-MM-DD` date. */
export function dayNumber(isoDate: string): number {
  return Math.round(Date.parse(`${isoDate}T00:00:00Z`) / MS_PER_DAY);
}

export function isoDateOfDay(day: number): string {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, 10);
}

export function addDays(isoDate: string, days: number): string {
  return isoDateOfDay(dayNumber(isoDate) + days);
}

/** Minutes east of UTC, so sessions land on the athlete's own calendar day. */
export function utcOffsetMinutes(now: Date = new Date()): number {
  return -now.getTimezoneOffset();
}

const SHORT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const LONG = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const WEEKDAY_SHORT = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const TIME = new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
const STAMP = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function utcDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00Z`);
}

/** `2026-12-28` as `Dec 28`. */
export function shortDate(isoDate: string): string {
  return SHORT.format(utcDate(isoDate));
}

/** `2026-12-28` as `Monday, December 28, 2026`. */
export function longDate(isoDate: string): string {
  return LONG.format(utcDate(isoDate));
}

/** `2026-12-28` as `Mon, Dec 28`. */
export function weekdayDate(isoDate: string): string {
  return WEEKDAY_SHORT.format(utcDate(isoDate));
}

/** An instant as local `18:42`. */
export function clockTime(instant: string | number | Date): string {
  return TIME.format(new Date(instant));
}

/** An instant as local `Dec 28, 18:42`. */
export function dateTimeStamp(instant: string | number | Date): string {
  return STAMP.format(new Date(instant));
}

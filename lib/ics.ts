import { localIsoDate } from "@/lib/dates";

/**
 * A small iCalendar (.ics, RFC 5545) reader for the calendar stress page.
 * It runs entirely in the browser: the file never leaves the device.
 *
 * Supported: line unfolding, quoted parameters, VEVENT with DTSTART, DTEND or
 * DURATION, TZID (IANA names, Windows zone names, "UTC+03:00" style names and
 * the VTIMEZONE standard offset as a last resort), RRULE with FREQ DAILY,
 * WEEKLY, MONTHLY and YEARLY plus INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY,
 * BYMONTH, BYSETPOS and WKST, EXDATE, and RECURRENCE-ID overrides.
 * Not supported: RDATE, hourly and shorter frequencies, BYWEEKNO, BYYEARDAY.
 */

export class IcsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "IcsError";
  }
}

export type IcsAttendee = {
  /** Display name, or the part of the email before the @ when no name is given. */
  name: string;
  /** Lower-case email. Null when the entry has none. */
  email: string | null;
  declined: boolean;
};

export type CalendarEvent = {
  uid: string;
  title: string;
  startMs: number;
  endMs: number;
  allDay: boolean;
  /** Calendar day of the start in this device's time zone. */
  date: string;
  minutes: number;
  attendees: IcsAttendee[];
  organizer: IcsAttendee | null;
  /** True when the event comes from a repeating series. */
  recurring: boolean;
};

export type IcsResult = {
  calendarName: string | null;
  /** Events that start between the window's first and last day, oldest first. */
  events: CalendarEvent[];
  /** VEVENT blocks in the file, before repeats are expanded. */
  blocks: number;
  cancelled: number;
  /** Time zone names that could not be resolved; their events use this device's zone. */
  unknownZones: string[];
};

type Prop = { name: string; params: Record<string, string>; value: string };

type Wall = { y: number; mo: number; d: number; h: number; mi: number; s: number; isDate: boolean; utc: boolean };

type Zone =
  | { kind: "utc" }
  | { kind: "local" }
  | { kind: "iana"; id: string }
  | { kind: "fixed"; minutes: number };

const MS_PER_DAY = 86_400_000;
const MAX_STEPS = 60_000;

/** Windows time zone names, as written by Outlook and Exchange, to IANA names. */
const WINDOWS_ZONES: Record<string, string> = {
  "Dateline Standard Time": "Etc/GMT+12",
  "Hawaiian Standard Time": "Pacific/Honolulu",
  "Alaskan Standard Time": "America/Anchorage",
  "Pacific Standard Time": "America/Los_Angeles",
  "Mountain Standard Time": "America/Denver",
  "US Mountain Standard Time": "America/Phoenix",
  "Central Standard Time": "America/Chicago",
  "Canada Central Standard Time": "America/Regina",
  "Central Standard Time (Mexico)": "America/Mexico_City",
  "Eastern Standard Time": "America/New_York",
  "US Eastern Standard Time": "America/Indiana/Indianapolis",
  "SA Pacific Standard Time": "America/Bogota",
  "Atlantic Standard Time": "America/Halifax",
  "Venezuela Standard Time": "America/Caracas",
  "Pacific SA Standard Time": "America/Santiago",
  "Newfoundland Standard Time": "America/St_Johns",
  "E. South America Standard Time": "America/Sao_Paulo",
  "Argentina Standard Time": "America/Argentina/Buenos_Aires",
  "SA Eastern Standard Time": "America/Cayenne",
  "Azores Standard Time": "Atlantic/Azores",
  "UTC": "Etc/UTC",
  "Coordinated Universal Time": "Etc/UTC",
  "GMT Standard Time": "Europe/London",
  "Greenwich Standard Time": "Atlantic/Reykjavik",
  "W. Europe Standard Time": "Europe/Berlin",
  "Central Europe Standard Time": "Europe/Budapest",
  "Central European Standard Time": "Europe/Warsaw",
  "Romance Standard Time": "Europe/Paris",
  "W. Central Africa Standard Time": "Africa/Lagos",
  "GTB Standard Time": "Europe/Bucharest",
  "FLE Standard Time": "Europe/Kyiv",
  "E. Europe Standard Time": "Europe/Chisinau",
  "Egypt Standard Time": "Africa/Cairo",
  "South Africa Standard Time": "Africa/Johannesburg",
  "Israel Standard Time": "Asia/Jerusalem",
  "Jordan Standard Time": "Asia/Amman",
  "Middle East Standard Time": "Asia/Beirut",
  "Turkey Standard Time": "Europe/Istanbul",
  "Kaliningrad Standard Time": "Europe/Kaliningrad",
  "Belarus Standard Time": "Europe/Minsk",
  "Russian Standard Time": "Europe/Moscow",
  "Arab Standard Time": "Asia/Riyadh",
  "Arabic Standard Time": "Asia/Baghdad",
  "E. Africa Standard Time": "Africa/Nairobi",
  "Iran Standard Time": "Asia/Tehran",
  "Arabian Standard Time": "Asia/Dubai",
  "Azerbaijan Standard Time": "Asia/Baku",
  "Russia Time Zone 3": "Europe/Samara",
  "Georgian Standard Time": "Asia/Tbilisi",
  "Caucasus Standard Time": "Asia/Yerevan",
  "Afghanistan Standard Time": "Asia/Kabul",
  "West Asia Standard Time": "Asia/Tashkent",
  "Ekaterinburg Standard Time": "Asia/Yekaterinburg",
  "Pakistan Standard Time": "Asia/Karachi",
  "India Standard Time": "Asia/Kolkata",
  "Sri Lanka Standard Time": "Asia/Colombo",
  "Nepal Standard Time": "Asia/Kathmandu",
  "Central Asia Standard Time": "Asia/Almaty",
  "Bangladesh Standard Time": "Asia/Dhaka",
  "Omsk Standard Time": "Asia/Omsk",
  "N. Central Asia Standard Time": "Asia/Novosibirsk",
  "SE Asia Standard Time": "Asia/Bangkok",
  "North Asia Standard Time": "Asia/Krasnoyarsk",
  "China Standard Time": "Asia/Shanghai",
  "North Asia East Standard Time": "Asia/Irkutsk",
  "Singapore Standard Time": "Asia/Singapore",
  "W. Australia Standard Time": "Australia/Perth",
  "Taipei Standard Time": "Asia/Taipei",
  "Tokyo Standard Time": "Asia/Tokyo",
  "Korea Standard Time": "Asia/Seoul",
  "Yakutsk Standard Time": "Asia/Yakutsk",
  "Cen. Australia Standard Time": "Australia/Adelaide",
  "AUS Central Standard Time": "Australia/Darwin",
  "E. Australia Standard Time": "Australia/Brisbane",
  "AUS Eastern Standard Time": "Australia/Sydney",
  "Tasmania Standard Time": "Australia/Hobart",
  "Vladivostok Standard Time": "Asia/Vladivostok",
  "West Pacific Standard Time": "Pacific/Port_Moresby",
  "Magadan Standard Time": "Asia/Magadan",
  "Russia Time Zone 10": "Asia/Srednekolymsk",
  "Russia Time Zone 11": "Asia/Kamchatka",
  "Central Pacific Standard Time": "Pacific/Guadalcanal",
  "New Zealand Standard Time": "Pacific/Auckland",
  "Fiji Standard Time": "Pacific/Fiji",
  "Tonga Standard Time": "Pacific/Tongatapu",
};

const WEEKDAYS: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

/* ---------- content lines ---------- */

function unfold(text: string): string[] {
  return text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n[ \t]/g, "")
    .split("\n");
}

/** Splits on `separator` outside double quotes. */
function splitOutsideQuotes(text: string, separator: string): string[] {
  const parts: string[] = [];
  let quoted = false;
  let current = "";
  for (const char of text) {
    if (char === '"') {
      quoted = !quoted;
      current += char;
    } else if (char === separator && !quoted) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts;
}

function parseLine(line: string): Prop | null {
  let quoted = false;
  let colon = -1;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      quoted = !quoted;
    } else if (char === ":" && !quoted) {
      colon = index;
      break;
    }
  }
  if (colon <= 0) {
    return null;
  }
  const [rawName, ...rawParams] = splitOutsideQuotes(line.slice(0, colon), ";");
  const params: Record<string, string> = {};
  for (const raw of rawParams) {
    const equals = raw.indexOf("=");
    if (equals > 0) {
      params[raw.slice(0, equals).trim().toUpperCase()] = raw
        .slice(equals + 1)
        .trim()
        .replace(/^"(.*)"$/, "$1");
    }
  }
  // Apple calendars prefix some properties with a group, e.g. "item1.X-ABLABEL".
  const name = rawName.trim().toUpperCase();
  return { name: name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : name, params, value: line.slice(colon + 1) };
}

function unescapeText(value: string): string {
  return value
    .replace(/\\[nN]/g, " ")
    .replace(/\\([,;\\])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/* ---------- dates and time zones ---------- */

function parseWall(value: string): Wall | null {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/i.exec(value.trim());
  if (!match) {
    return null;
  }
  const wall: Wall = {
    y: Number(match[1]),
    mo: Number(match[2]),
    d: Number(match[3]),
    h: match[4] === undefined ? 0 : Number(match[4]),
    mi: match[5] === undefined ? 0 : Number(match[5]),
    s: match[6] === undefined ? 0 : Number(match[6]),
    isDate: match[4] === undefined,
    utc: match[7] !== undefined,
  };
  if (wall.mo < 1 || wall.mo > 12 || wall.d < 1 || wall.d > 31 || wall.h > 23 || wall.mi > 59 || wall.s > 60) {
    return null;
  }
  return wall;
}

const formatters = new Map<string, Intl.DateTimeFormat | null>();

function formatterFor(id: string): Intl.DateTimeFormat | null {
  if (formatters.has(id)) {
    return formatters.get(id) ?? null;
  }
  let formatter: Intl.DateTimeFormat | null = null;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: id,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    formatter = null;
  }
  formatters.set(id, formatter);
  return formatter;
}

/** Minutes east of UTC in the zone at the instant. */
function offsetMinutes(ms: number, id: string): number {
  const formatter = formatterFor(id);
  if (!formatter) {
    return 0;
  }
  const fields: Record<string, number> = {};
  for (const part of formatter.formatToParts(new Date(ms))) {
    if (part.type !== "literal") {
      fields[part.type] = Number(part.value);
    }
  }
  const asUtc = Date.UTC(fields.year, fields.month - 1, fields.day, fields.hour % 24, fields.minute, fields.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60_000);
}

function fixedOffset(text: string): number | null {
  const match = /(?:UTC|GMT)\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?/i.exec(text);
  if (!match) {
    return null;
  }
  const minutes = Number(match[2]) * 60 + (match[3] === undefined ? 0 : Number(match[3]));
  return match[1] === "-" ? -minutes : minutes;
}

function resolveZone(tzid: string | undefined, declared: Map<string, number>, unknown: Set<string>): Zone {
  if (!tzid) {
    return { kind: "local" };
  }
  const id = tzid.trim();
  if (/^(utc|gmt|z|etc\/utc|etc\/gmt)$/i.test(id)) {
    return { kind: "utc" };
  }
  if (formatterFor(id)) {
    return { kind: "iana", id };
  }
  const windows = WINDOWS_ZONES[id];
  if (windows && formatterFor(windows)) {
    return { kind: "iana", id: windows };
  }
  // Some producers prefix the IANA name, e.g. "/mozilla.org/20050126_1/Europe/Moscow".
  const tail = /([A-Za-z_]+\/[A-Za-z_+-]+(?:\/[A-Za-z_+-]+)?)$/.exec(id);
  if (tail && formatterFor(tail[1])) {
    return { kind: "iana", id: tail[1] };
  }
  const offset = fixedOffset(id);
  if (offset !== null) {
    return { kind: "fixed", minutes: offset };
  }
  const fromBlock = declared.get(id);
  if (fromBlock !== undefined) {
    return { kind: "fixed", minutes: fromBlock };
  }
  unknown.add(id);
  return { kind: "local" };
}

function wallToMs(wall: Wall, zone: Zone): number {
  const asUtc = Date.UTC(wall.y, wall.mo - 1, wall.d, wall.h, wall.mi, wall.s);
  if (wall.utc || zone.kind === "utc") {
    return asUtc;
  }
  if (zone.kind === "fixed") {
    return asUtc - zone.minutes * 60_000;
  }
  if (zone.kind === "local" || wall.isDate) {
    return new Date(wall.y, wall.mo - 1, wall.d, wall.h, wall.mi, wall.s).getTime();
  }
  // Two passes settle the offset on either side of a daylight-saving change.
  const first = asUtc - offsetMinutes(asUtc, zone.id) * 60_000;
  return asUtc - offsetMinutes(first, zone.id) * 60_000;
}

function parseDuration(value: string): number | null {
  const match = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(value.trim());
  if (!match) {
    return null;
  }
  const [, sign, weeks, days, hours, minutes, seconds] = match;
  const ms =
    Number(weeks ?? 0) * 7 * MS_PER_DAY +
    Number(days ?? 0) * MS_PER_DAY +
    Number(hours ?? 0) * 3_600_000 +
    Number(minutes ?? 0) * 60_000 +
    Number(seconds ?? 0) * 1000;
  return sign === "-" ? -ms : ms;
}

/* ---------- calendar arithmetic on day numbers ---------- */

function dayNumberOf(y: number, mo: number, d: number): number {
  return Math.round(Date.UTC(y, mo - 1, d) / MS_PER_DAY);
}

/** 0 is Sunday. 1970-01-01 was a Thursday. */
function weekdayOf(day: number): number {
  return (((day + 4) % 7) + 7) % 7;
}

function daysInMonth(y: number, mo: number): number {
  return new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

/* ---------- recurrence ---------- */

type ByDay = { ordinal: number; weekday: number };

type Rule = {
  freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  interval: number;
  count: number | null;
  until: string | null;
  byDay: ByDay[];
  byMonthDay: number[];
  byMonth: number[];
  bySetPos: number[];
  weekStart: number;
};

function parseRule(value: string): Rule | null {
  const fields: Record<string, string> = {};
  for (const part of value.split(";")) {
    const equals = part.indexOf("=");
    if (equals > 0) {
      fields[part.slice(0, equals).trim().toUpperCase()] = part.slice(equals + 1).trim().toUpperCase();
    }
  }
  const freq = fields.FREQ;
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY" && freq !== "YEARLY") {
    return null;
  }
  const numbers = (text: string | undefined) =>
    (text ?? "")
      .split(",")
      .map((item) => Number(item))
      .filter((item) => Number.isInteger(item) && item !== 0);
  const byDay: ByDay[] = [];
  for (const item of (fields.BYDAY ?? "").split(",")) {
    const match = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(item.trim());
    if (match) {
      byDay.push({ ordinal: match[1] === undefined ? 0 : Number(match[1]), weekday: WEEKDAYS[match[2]] });
    }
  }
  const interval = Number(fields.INTERVAL ?? "1");
  const count = fields.COUNT === undefined ? null : Number(fields.COUNT);
  return {
    freq,
    interval: Number.isInteger(interval) && interval > 0 ? interval : 1,
    count: count !== null && Number.isInteger(count) && count > 0 ? count : null,
    until: fields.UNTIL ?? null,
    byDay,
    byMonthDay: numbers(fields.BYMONTHDAY),
    byMonth: numbers(fields.BYMONTH).filter((month) => month >= 1 && month <= 12),
    bySetPos: numbers(fields.BYSETPOS),
    weekStart: WEEKDAYS[fields.WKST ?? "MO"] ?? 1,
  };
}

/** Day numbers in one month that match BYMONTHDAY and BYDAY, or the start's own day of month. */
function monthCandidates(rule: Rule, y: number, mo: number, startDayOfMonth: number): number[] {
  const length = daysInMonth(y, mo);
  const first = dayNumberOf(y, mo, 1);
  let days: number[] = [];
  if (rule.byMonthDay.length > 0) {
    for (const item of rule.byMonthDay) {
      const day = item > 0 ? item : length + item + 1;
      if (day >= 1 && day <= length) {
        days.push(first + day - 1);
      }
    }
    if (rule.byDay.length > 0) {
      const allowed = new Set(rule.byDay.map((item) => item.weekday));
      days = days.filter((day) => allowed.has(weekdayOf(day)));
    }
  } else if (rule.byDay.length > 0) {
    for (const item of rule.byDay) {
      const matches: number[] = [];
      for (let day = first; day < first + length; day += 1) {
        if (weekdayOf(day) === item.weekday) {
          matches.push(day);
        }
      }
      if (item.ordinal === 0) {
        days.push(...matches);
      } else {
        const picked = item.ordinal > 0 ? matches[item.ordinal - 1] : matches[matches.length + item.ordinal];
        if (picked !== undefined) {
          days.push(picked);
        }
      }
    }
  } else if (startDayOfMonth <= length) {
    days.push(first + startDayOfMonth - 1);
  }
  days = [...new Set(days)].sort((left, right) => left - right);
  if (rule.bySetPos.length > 0) {
    const picked: number[] = [];
    for (const position of rule.bySetPos) {
      const day = position > 0 ? days[position - 1] : days[days.length + position];
      if (day !== undefined) {
        picked.push(day);
      }
    }
    days = [...new Set(picked)].sort((left, right) => left - right);
  }
  return days;
}

/**
 * Walks the days a repeating event falls on, from its first day onwards.
 * `visit` is called with each day in order and returns false to stop.
 */
function walkRule(rule: Rule, start: Wall, visit: (day: number) => boolean): void {
  const startDay = dayNumberOf(start.y, start.mo, start.d);
  let steps = 0;
  const offer = (day: number): boolean => {
    steps += 1;
    if (steps > MAX_STEPS) {
      return false;
    }
    return day < startDay ? true : visit(day);
  };

  if (rule.freq === "DAILY") {
    const allowed = rule.byDay.length > 0 ? new Set(rule.byDay.map((item) => item.weekday)) : null;
    const months = rule.byMonth.length > 0 ? new Set(rule.byMonth) : null;
    for (let day = startDay; ; day += rule.interval) {
      steps += 1;
      if (steps > MAX_STEPS) {
        return;
      }
      if (allowed && !allowed.has(weekdayOf(day))) {
        continue;
      }
      if (months && !months.has(new Date(day * MS_PER_DAY).getUTCMonth() + 1)) {
        continue;
      }
      if (!visit(day)) {
        return;
      }
    }
  }

  if (rule.freq === "WEEKLY") {
    const weekdays = rule.byDay.length > 0 ? rule.byDay.map((item) => item.weekday) : [weekdayOf(startDay)];
    const offsets = [...new Set(weekdays.map((weekday) => (weekday - rule.weekStart + 7) % 7))].sort(
      (left, right) => left - right,
    );
    const firstWeek = startDay - ((weekdayOf(startDay) - rule.weekStart + 7) % 7);
    for (let week = firstWeek; ; week += 7 * rule.interval) {
      for (const offset of offsets) {
        if (!offer(week + offset)) {
          return;
        }
      }
    }
  }

  if (rule.freq === "MONTHLY") {
    for (let index = 0; ; index += rule.interval) {
      const month = start.mo - 1 + index;
      const y = start.y + Math.floor(month / 12);
      const mo = (month % 12) + 1;
      if (rule.byMonth.length > 0 && !rule.byMonth.includes(mo)) {
        steps += 1;
        if (steps > MAX_STEPS) {
          return;
        }
        continue;
      }
      const days = monthCandidates(rule, y, mo, start.d);
      if (days.length === 0) {
        // A month without a match, e.g. the 31st in a 30-day month. Count it so the walk always ends.
        steps += 1;
        if (steps > MAX_STEPS) {
          return;
        }
        continue;
      }
      for (const day of days) {
        if (!offer(day)) {
          return;
        }
      }
    }
  }

  // YEARLY
  const months = rule.byMonth.length > 0 ? [...rule.byMonth].sort((left, right) => left - right) : [start.mo];
  for (let y = start.y; ; y += rule.interval) {
    let offered = false;
    for (const mo of months) {
      for (const day of monthCandidates(rule, y, mo, start.d)) {
        offered = true;
        if (!offer(day)) {
          return;
        }
      }
    }
    if (!offered) {
      // A year without a match, e.g. 29 February outside leap years.
      steps += 1;
      if (steps > MAX_STEPS) {
        return;
      }
    }
  }
}

/* ---------- events ---------- */

type RawEvent = {
  uid: string;
  summary: string;
  start: Prop | null;
  end: Prop | null;
  duration: string | null;
  rule: string | null;
  exDates: Prop[];
  recurrenceId: Prop | null;
  cancelled: boolean;
  attendees: IcsAttendee[];
  organizer: IcsAttendee | null;
};

function personOf(prop: Prop): IcsAttendee | null {
  const kind = (prop.params.CUTYPE ?? "").toUpperCase();
  if (kind === "ROOM" || kind === "RESOURCE") {
    return null;
  }
  const address = prop.value.trim().replace(/^mailto:/i, "");
  const email = /^[^\s@]+@[^\s@]+$/.test(address) ? address.toLowerCase() : null;
  const given = unescapeText(prop.params.CN ?? "");
  // Some producers repeat the address as the name.
  const name = given !== "" && !given.includes("@") ? given : email ? email.slice(0, email.indexOf("@")) : given;
  if (name === "") {
    return null;
  }
  return { name, email, declined: (prop.params.PARTSTAT ?? "").toUpperCase() === "DECLINED" };
}

export type IcsWindow = {
  /** First local day to keep, `YYYY-MM-DD`. */
  from: string;
  /** Last local day to keep, `YYYY-MM-DD`. */
  to: string;
};

function localDayStart(isoDate: string): number {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day).getTime();
}

/** Reads an .ics file and returns the events that start inside the window, repeats expanded. */
export function parseIcs(text: string, window: IcsWindow): IcsResult {
  if (!/BEGIN:VCALENDAR/i.test(text)) {
    throw new IcsError("This does not look like a calendar file. Export your calendar as .ics and try again.");
  }
  const windowStart = localDayStart(window.from);
  const windowEnd = localDayStart(window.to) + MS_PER_DAY - 1;
  const windowStartDay = Math.floor(windowStart / MS_PER_DAY) - 2;
  const windowEndDay = Math.floor(windowEnd / MS_PER_DAY) + 2;

  let calendarName: string | null = null;
  const declaredZones = new Map<string, number>();
  const unknownZones = new Set<string>();
  const raws: RawEvent[] = [];

  let current: RawEvent | null = null;
  let nested = 0;
  let zoneName: string | null = null;
  let inZone = false;
  let inStandard = false;

  for (const line of unfold(text)) {
    if (line === "") {
      continue;
    }
    const prop = parseLine(line);
    if (!prop) {
      continue;
    }
    const value = prop.value.trim().toUpperCase();
    if (prop.name === "BEGIN") {
      if (value === "VEVENT" && !current) {
        current = {
          uid: "",
          summary: "",
          start: null,
          end: null,
          duration: null,
          rule: null,
          exDates: [],
          recurrenceId: null,
          cancelled: false,
          attendees: [],
          organizer: null,
        };
        nested = 0;
      } else if (current) {
        nested += 1;
      } else if (value === "VTIMEZONE") {
        inZone = true;
        zoneName = null;
      } else if (inZone && value === "STANDARD") {
        inStandard = true;
      }
      continue;
    }
    if (prop.name === "END") {
      if (current && nested > 0) {
        nested -= 1;
      } else if (current && value === "VEVENT") {
        raws.push(current);
        current = null;
      } else if (value === "VTIMEZONE") {
        inZone = false;
      } else if (value === "STANDARD") {
        inStandard = false;
      }
      continue;
    }
    if (inZone) {
      if (prop.name === "TZID") {
        zoneName = prop.value.trim();
      } else if (prop.name === "TZOFFSETTO" && inStandard && zoneName) {
        const match = /^([+-])(\d{2})(\d{2})/.exec(prop.value.trim());
        if (match) {
          const minutes = Number(match[2]) * 60 + Number(match[3]);
          declaredZones.set(zoneName, match[1] === "-" ? -minutes : minutes);
        }
      }
      continue;
    }
    if (!current) {
      if (prop.name === "X-WR-CALNAME") {
        calendarName = unescapeText(prop.value) || null;
      }
      continue;
    }
    if (nested > 0) {
      // Alarms and other nested blocks.
      continue;
    }
    switch (prop.name) {
      case "UID":
        current.uid = prop.value.trim();
        break;
      case "SUMMARY":
        current.summary = unescapeText(prop.value);
        break;
      case "DTSTART":
        current.start = prop;
        break;
      case "DTEND":
        current.end = prop;
        break;
      case "DURATION":
        current.duration = prop.value;
        break;
      case "RRULE":
        current.rule = prop.value;
        break;
      case "EXDATE":
        current.exDates.push(prop);
        break;
      case "RECURRENCE-ID":
        current.recurrenceId = prop;
        break;
      case "STATUS":
        current.cancelled = value === "CANCELLED";
        break;
      case "ATTENDEE": {
        const person = personOf(prop);
        if (person) {
          current.attendees.push(person);
        }
        break;
      }
      case "ORGANIZER":
        current.organizer = personOf(prop);
        break;
      default:
        break;
    }
  }

  const zoneOf = (prop: Prop) => resolveZone(prop.params.TZID, declaredZones, unknownZones);

  // Instances replaced by an override must not also come out of the series.
  const overridden = new Map<string, Set<number>>();
  for (const raw of raws) {
    if (raw.recurrenceId && raw.uid !== "") {
      const wall = parseWall(raw.recurrenceId.value);
      if (wall) {
        const set = overridden.get(raw.uid) ?? new Set<number>();
        set.add(wallToMs(wall, zoneOf(raw.recurrenceId)));
        overridden.set(raw.uid, set);
      }
    }
  }

  const events: CalendarEvent[] = [];
  let cancelled = 0;

  for (const raw of raws) {
    if (raw.cancelled) {
      cancelled += 1;
      continue;
    }
    if (!raw.start) {
      continue;
    }
    const startWall = parseWall(raw.start.value);
    if (!startWall) {
      continue;
    }
    const zone = zoneOf(raw.start);
    const startMs = wallToMs(startWall, zone);
    let length = 0;
    const endWall = raw.end ? parseWall(raw.end.value) : null;
    if (raw.end && endWall) {
      length = wallToMs(endWall, zoneOf(raw.end)) - startMs;
    } else if (raw.duration) {
      length = parseDuration(raw.duration) ?? 0;
    } else if (startWall.isDate) {
      length = MS_PER_DAY;
    }
    length = Math.max(0, length);

    const push = (instanceStart: number, recurring: boolean) => {
      if (instanceStart < windowStart || instanceStart > windowEnd) {
        return;
      }
      events.push({
        uid: raw.uid,
        title: raw.summary === "" ? "(No title)" : raw.summary,
        startMs: instanceStart,
        endMs: instanceStart + length,
        allDay: startWall.isDate,
        date: localIsoDate(new Date(instanceStart)),
        minutes: Math.round(length / 60_000),
        attendees: raw.attendees,
        organizer: raw.organizer,
        recurring,
      });
    };

    const rule = raw.rule && !raw.recurrenceId ? parseRule(raw.rule) : null;
    if (!rule) {
      push(startMs, raw.recurrenceId !== null);
      continue;
    }

    const excluded = new Set<number>(overridden.get(raw.uid) ?? []);
    const excludedDays = new Set<number>();
    for (const prop of raw.exDates) {
      const exZone = zoneOf(prop);
      for (const item of prop.value.split(",")) {
        const wall = parseWall(item);
        if (!wall) {
          continue;
        }
        if (wall.isDate) {
          excludedDays.add(dayNumberOf(wall.y, wall.mo, wall.d));
        } else {
          excluded.add(wallToMs(wall, exZone));
        }
      }
    }

    let untilMs = Number.POSITIVE_INFINITY;
    if (rule.until) {
      const wall = parseWall(rule.until);
      if (wall) {
        // A date-only UNTIL includes that whole day.
        untilMs = wall.isDate
          ? wallToMs({ ...wall, h: 23, mi: 59, s: 59, isDate: false }, zone)
          : wallToMs(wall, wall.utc ? { kind: "utc" } : zone);
      }
    }
    const untilDay = Number.isFinite(untilMs) ? Math.floor(untilMs / MS_PER_DAY) : Number.POSITIVE_INFINITY;

    let produced = 0;
    walkRule(rule, startWall, (day) => {
      if (day > windowEndDay || day > untilDay + 1) {
        return false;
      }
      if (rule.count !== null && produced >= rule.count) {
        return false;
      }
      produced += 1;
      if (day < windowStartDay) {
        return true;
      }
      const date = new Date(day * MS_PER_DAY);
      const instance = wallToMs(
        { ...startWall, y: date.getUTCFullYear(), mo: date.getUTCMonth() + 1, d: date.getUTCDate() },
        zone,
      );
      if (instance > untilMs) {
        return false;
      }
      if (!excluded.has(instance) && !excludedDays.has(day)) {
        push(instance, true);
      }
      return true;
    });
  }

  events.sort((left, right) => left.startMs - right.startMs);
  return { calendarName, events, blocks: raws.length, cancelled, unknownZones: [...unknownZones] };
}

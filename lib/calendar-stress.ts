import { addDays } from "@/lib/dates";
import type { CalendarEvent } from "@/lib/ics";
import { linearFit, mean, standardDeviation } from "@/lib/stats";
import type { RecoveryDay } from "@/lib/types";

/**
 * Links calendar events to the next morning's recovery.
 *
 * For an event day D the outcomes are read from the recovery log of D + 1:
 * HRV as a percentage away from its trailing 30-day mean, sleep performance in
 * points away from its mean, and resting heart rate in beats away from its mean.
 * Each outcome is then regressed on WHOOP day strain of D across all days, and
 * the residual is kept, so a hard interval session is not blamed on a meeting
 * held the same day. A group's effect is the mean residual on its days minus
 * the mean residual on the other meeting days.
 *
 * This is correlation in one person's data. It cannot show cause.
 */

export type Grouping = "title" | "category" | "person";

export type OutcomeKey = "hrv" | "sleep" | "rhr";

const OUTCOMES: readonly OutcomeKey[] = ["hrv", "sleep", "rhr"];
/** Share of each outcome in the ranking score. Resting heart rate counts inverted: lower is better. */
const OUTCOME_WEIGHT: Record<OutcomeKey, number> = { hrv: 0.5, sleep: 0.25, rhr: 0.25 };
const OUTCOME_SIGN: Record<OutcomeKey, 1 | -1> = { hrv: 1, sleep: 1, rhr: -1 };

const BASELINE_DAYS = 30;
const BASELINE_MIN = 7;
/** Fewest days needed to fit the strain adjustment. */
const ADJUST_MIN_DAYS = 10;
/** A group needs this many separate days to be ranked. */
export const MIN_GROUP_DAYS = 3;
/** Fewest days with a next-morning reading for the analysis to say anything. */
export const MIN_ANALYSED_DAYS = 14;
/** Fewest other meeting days for a like-for-like comparison; below it all other days are used. */
const MIN_COMPARISON_DAYS = 5;

export type Confidence = "low" | "medium" | "high";

export type GroupEffect = {
  key: string;
  label: string;
  /** Separate days with a next-morning reading. */
  days: number;
  events: number;
  hours: number;
  /** Next-morning HRV in percentage points against the comparison days. Null when unknown. */
  hrv: number | null;
  /** Sleep performance in points against the comparison days. */
  sleep: number | null;
  /** Resting heart rate in beats per minute against the comparison days. */
  rhr: number | null;
  /** Ranking score in standard deviations, shrunk for small samples. Positive is restoring. */
  score: number;
  confidence: Confidence;
};

export type HoursBucket = {
  label: string;
  days: number;
  /** Mean strain-adjusted next-morning HRV, in percentage points against a typical day. Null without days. */
  hrv: number | null;
};

export type StressAnalysis = {
  /** Days in the window with at least one next-morning outcome. */
  analysedDays: number;
  meetingDays: number;
  /** Events counted, after all-day, declined and very short or very long ones are dropped. */
  eventsUsed: number;
  meanMeetingHours: number | null;
  /** True for each outcome whose strain adjustment could be fitted. */
  adjusted: Record<OutcomeKey, boolean>;
  /** Change in next-morning HRV, in percentage points, for each extra point of day strain. */
  strainSlope: number | null;
  /** Pearson r between meeting hours and strain-adjusted next-morning HRV. Null under 10 days. */
  hoursCorrelation: number | null;
  /** Percentage points of next-morning HRV for each extra meeting hour. */
  hoursSlope: number | null;
  groups: Record<Grouping, GroupEffect[]>;
  buckets: HoursBucket[];
  enough: boolean;
};

export const CATEGORY_LABEL: Record<string, string> = {
  incident: "Incidents & escalations",
  one_on_one: "One-to-ones",
  standup: "Stand-ups & syncs",
  planning: "Planning & retros",
  review: "Reviews, demos & committees",
  interview: "Interviews & hiring",
  external: "Clients & partners",
  learning: "Workshops & training",
  all_hands: "All-hands & strategy",
  focus: "Focus blocks",
  social: "Meals & social",
  health: "Sport & health",
  travel: "Travel",
  other: "Other meetings",
};

/**
 * Keywords per category, checked in this order; the first match wins.
 * A keyword matches at the start of a word, so stems cover word endings
 * ("планировани" matches "планирование" and "планирования"). A trailing
 * space makes it a whole-word match.
 */
const CATEGORY_KEYWORDS: readonly (readonly [string, readonly string[]])[] = [
  ["incident", ["incident", "outage", "postmortem", "post mortem", "escalation", "urgent", "инцидент", "авари", "эскалаци", "срочн", "разбор"]],
  ["one_on_one", ["1:1", "1 1 ", "1on1", "1 on 1", "one on one", "one to one", "1 на 1", "один на один", "тет а тет", "o3 "]],
  ["interview", ["interview", "hiring", "candidate", "собеседовани", "интервью", "кандидат", "найм"]],
  ["standup", ["standup", "stand up", "daily", "sync", "check in", "catch up", "weekly", "дейли", "дэйли", "стендап", "синк", "планерк", "летучк", "еженедельн", "оперативк"]],
  ["planning", ["planning", "sprint", "grooming", "refinement", "backlog", "roadmap", "retro", "kickoff", "kick off", "планировани", "спринт", "груминг", "бэклог", "беклог", "ретро", "роадмап", "дорожн"]],
  ["review", ["review", "demo", "committee", "steering", "status", "report", "board", "approval", "ревью", "демо", "комитет", "защит", "статус", "отчет", "согласовани", "совет"]],
  ["external", ["client", "customer", "vendor", "partner", "supplier", "клиент", "заказчик", "подрядчик", "партнер", "вендор", "поставщик"]],
  ["learning", ["workshop", "training", "webinar", "lecture", "course", "conference", "meetup", "обучени", "тренинг", "воркшоп", "вебинар", "лекци", "курс", "конференци", "митап"]],
  ["all_hands", ["all hands", "town hall", "townhall", "offsite", "off site", "strategy", "quarterly", "общее собрани", "общая встреча", "стратсесси", "стратеги", "квартальн"]],
  ["focus", ["focus", "deep work", "no meeting", "block", "фокус", "блок", "без встреч"]],
  ["social", ["lunch", "dinner", "breakfast", "coffee", "drinks", "birthday", "party", "team building", "teambuilding", "обед", "ужин", "завтрак", "кофе", "день рождени", "праздник", "тимбилдинг", "корпоратив"]],
  ["health", ["workout", "gym", "run ", "yoga", "massage", "doctor", "dentist", "physio", "swim", "тренировк", "зал ", "бег ", "пробежк", "йог", "массаж", "врач", "стоматолог", "бассейн"]],
  ["travel", ["flight", "train", "trip", "airport", "transfer", "рейс", "перелет", "поезд", "командировк", "аэропорт", "трансфер"]],
];

/** Lower case, "ё" as "е", punctuation as spaces, one leading and one trailing space. */
function normalise(text: string): string {
  return ` ${text
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}:]+/gu, " ")
    .trim()} `;
}

export function categoryOf(title: string): string {
  const text = normalise(title);
  for (const [category, keywords] of CATEGORY_KEYWORDS) {
    for (const keyword of keywords) {
      if (text.includes(` ${keyword}`)) {
        return category;
      }
    }
  }
  return "other";
}

/** A key that treats "Re: Weekly sync (2)" and "weekly sync" as the same meeting. */
export function titleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/^\s*((re|fw|fwd|отв|пер)\s*:\s*)+/i, "")
    .replace(/\s+[#№]?\s*\d+\s*$/g, "")
    .replace(/\(\s*\d*\s*\)\s*$/g, "")
    .replace(/[^\p{L}\p{N}:]+/gu, " ")
    .trim();
}

type DayOutcomes = Record<OutcomeKey, number | null>;

function confidenceOf(days: number): Confidence {
  return days >= 12 ? "high" : days >= 6 ? "medium" : "low";
}

/** Total minutes covered by the intervals, with overlaps counted once. */
function coveredMinutes(intervals: readonly (readonly [number, number])[]): number {
  const sorted = [...intervals].sort((left, right) => left[0] - right[0]);
  let total = 0;
  let end = Number.NEGATIVE_INFINITY;
  for (const [start, stop] of sorted) {
    if (stop <= end) {
      continue;
    }
    total += stop - Math.max(start, end);
    end = stop;
  }
  return total / 60_000;
}

/** Events worth analysing: timed, between 5 minutes and 12 hours, and not declined by the athlete. */
export function usableEvents(events: readonly CalendarEvent[], ownEmail: string | null): CalendarEvent[] {
  const own = ownEmail?.toLowerCase() ?? null;
  return events.filter((event) => {
    if (event.allDay || event.minutes < 5 || event.minutes > 720) {
      return false;
    }
    if (own !== null && event.attendees.some((person) => person.email === own && person.declined)) {
      return false;
    }
    return true;
  });
}

type Membership = { key: string; label: string };

function peopleOf(event: CalendarEvent, own: string | null): Membership[] {
  const people = new Map<string, string>();
  const add = (name: string, email: string | null) => {
    if (own !== null && email === own) {
      return;
    }
    const key = email ?? name.toLowerCase();
    if (!people.has(key)) {
      people.set(key, name);
    }
  };
  for (const person of event.attendees) {
    if (!person.declined) {
      add(person.name, person.email);
    }
  }
  if (event.organizer) {
    add(event.organizer.name, event.organizer.email);
  }
  return [...people.entries()].map(([key, label]) => ({ key, label }));
}

export function analyseCalendarStress(
  events: readonly CalendarEvent[],
  recovery: readonly RecoveryDay[],
  options: { from: string; to: string; ownEmail: string | null },
): StressAnalysis {
  const own = options.ownEmail?.toLowerCase() ?? null;
  const byDate = new Map(recovery.map((day) => [day.date, day]));

  const trailing = (date: string, pick: (day: RecoveryDay) => number | null): number | null => {
    const values: number[] = [];
    for (let back = 0; back < BASELINE_DAYS; back += 1) {
      const day = byDate.get(addDays(date, -back));
      const value = day ? pick(day) : null;
      if (value !== null) {
        values.push(value);
      }
    }
    return values.length >= BASELINE_MIN ? mean(values) : null;
  };

  // Raw next-morning outcomes for every day in the window.
  const dates: string[] = [];
  const raw = new Map<string, DayOutcomes>();
  const strain = new Map<string, number>();
  for (let date = options.from; date <= options.to; date = addDays(date, 1)) {
    const next = byDate.get(addDays(date, 1));
    if (!next) {
      continue;
    }
    const hrvBase = trailing(date, (day) => day.hrvRmssd);
    const sleepBase = trailing(date, (day) => day.sleepPerformance);
    const rhrBase = trailing(date, (day) => day.restingHr);
    const outcomes: DayOutcomes = {
      hrv: next.hrvRmssd !== null && hrvBase !== null && hrvBase > 0 ? ((next.hrvRmssd - hrvBase) / hrvBase) * 100 : null,
      sleep: next.sleepPerformance !== null && sleepBase !== null ? next.sleepPerformance - sleepBase : null,
      rhr: next.restingHr !== null && rhrBase !== null ? next.restingHr - rhrBase : null,
    };
    if (outcomes.hrv === null && outcomes.sleep === null && outcomes.rhr === null) {
      continue;
    }
    dates.push(date);
    raw.set(date, outcomes);
    const dayStrain = byDate.get(date)?.strain ?? null;
    if (dayStrain !== null) {
      strain.set(date, dayStrain);
    }
  }

  // Take day strain out of each outcome.
  const residual = new Map<string, DayOutcomes>(dates.map((date) => [date, { hrv: null, sleep: null, rhr: null }]));
  const adjusted: Record<OutcomeKey, boolean> = { hrv: false, sleep: false, rhr: false };
  const spread: Record<OutcomeKey, number | null> = { hrv: null, sleep: null, rhr: null };
  let strainSlope: number | null = null;
  for (const outcome of OUTCOMES) {
    const points: { date: string; x: number; y: number }[] = [];
    const all: { date: string; y: number }[] = [];
    for (const date of dates) {
      const y = raw.get(date)?.[outcome] ?? null;
      if (y === null) {
        continue;
      }
      all.push({ date, y });
      const x = strain.get(date);
      if (x !== undefined) {
        points.push({ date, x, y });
      }
    }
    const fit = linearFit(points, ADJUST_MIN_DAYS);
    const values: number[] = [];
    if (fit) {
      adjusted[outcome] = true;
      if (outcome === "hrv") {
        strainSlope = fit.slope;
      }
      for (const point of points) {
        const value = point.y - (fit.intercept + fit.slope * point.x);
        residual.get(point.date)![outcome] = value;
        values.push(value);
      }
    } else {
      const centre = mean(all.map((point) => point.y)) ?? 0;
      for (const point of all) {
        const value = point.y - centre;
        residual.get(point.date)![outcome] = value;
        values.push(value);
      }
    }
    spread[outcome] = standardDeviation(values);
  }

  // Meetings per day.
  const usable = usableEvents(events, own).filter((event) => residual.has(event.date));
  const eventsByDate = new Map<string, CalendarEvent[]>();
  for (const event of usable) {
    const list = eventsByDate.get(event.date);
    if (list) {
      list.push(event);
    } else {
      eventsByDate.set(event.date, [event]);
    }
  }
  const meetingDates = [...eventsByDate.keys()];
  const meetingSet = new Set(meetingDates);
  const hoursByDate = new Map<string, number>();
  for (const [date, list] of eventsByDate) {
    hoursByDate.set(date, coveredMinutes(list.map((event) => [event.startMs, event.endMs] as const)) / 60);
  }

  // People who are in nearly every event are the athlete under another address, or a shared mailbox.
  const withPeople = usable.filter((event) => event.attendees.length > 0);
  const appearances = new Map<string, number>();
  for (const event of withPeople) {
    for (const person of peopleOf(event, own)) {
      appearances.set(person.key, (appearances.get(person.key) ?? 0) + 1);
    }
  }
  const everywhere = new Set<string>();
  if (withPeople.length >= 10) {
    for (const [key, count] of appearances) {
      if (count / withPeople.length >= 0.9) {
        everywhere.add(key);
      }
    }
  }

  const memberships: Record<Grouping, (event: CalendarEvent) => Membership[]> = {
    title: (event) => {
      const key = titleKey(event.title);
      return key === "" ? [] : [{ key, label: event.title }];
    },
    category: (event) => {
      const key = categoryOf(event.title);
      return [{ key, label: CATEGORY_LABEL[key] ?? key }];
    },
    person: (event) => peopleOf(event, own).filter((person) => !everywhere.has(person.key)),
  };

  const meanOf = (group: readonly string[], outcome: OutcomeKey): number | null => {
    const values: number[] = [];
    for (const date of group) {
      const value = residual.get(date)?.[outcome] ?? null;
      if (value !== null) {
        values.push(value);
      }
    }
    return mean(values);
  };

  const rank = (grouping: Grouping): GroupEffect[] => {
    type Bucket = { labels: Map<string, number>; dates: Set<string>; events: number; minutes: number };
    const buckets = new Map<string, Bucket>();
    for (const event of usable) {
      for (const member of memberships[grouping](event)) {
        let bucket = buckets.get(member.key);
        if (!bucket) {
          bucket = { labels: new Map(), dates: new Set(), events: 0, minutes: 0 };
          buckets.set(member.key, bucket);
        }
        bucket.labels.set(member.label, (bucket.labels.get(member.label) ?? 0) + 1);
        bucket.dates.add(event.date);
        bucket.events += 1;
        bucket.minutes += event.minutes;
      }
    }
    const effects: GroupEffect[] = [];
    for (const [key, bucket] of buckets) {
      if (bucket.dates.size < MIN_GROUP_DAYS) {
        continue;
      }
      const inGroup = [...bucket.dates];
      const otherMeetings = meetingDates.filter((date) => !bucket.dates.has(date));
      const comparison =
        otherMeetings.length >= MIN_COMPARISON_DAYS ? otherMeetings : dates.filter((date) => !bucket.dates.has(date));
      if (comparison.length < MIN_GROUP_DAYS) {
        continue;
      }
      const effect: Record<OutcomeKey, number | null> = { hrv: null, sleep: null, rhr: null };
      let weighted = 0;
      let weight = 0;
      for (const outcome of OUTCOMES) {
        const inside = meanOf(inGroup, outcome);
        const outside = meanOf(comparison, outcome);
        if (inside === null || outside === null) {
          continue;
        }
        effect[outcome] = inside - outside;
        const sd = spread[outcome];
        if (sd !== null && sd > 1e-9) {
          weighted += ((inside - outside) / sd) * OUTCOME_SIGN[outcome] * OUTCOME_WEIGHT[outcome];
          weight += OUTCOME_WEIGHT[outcome];
        }
      }
      if (weight === 0) {
        continue;
      }
      const days = inGroup.length;
      // The most used spelling of the title is the label.
      const label = [...bucket.labels.entries()].sort((left, right) => right[1] - left[1])[0][0];
      effects.push({
        key,
        label,
        days,
        events: bucket.events,
        hours: bucket.minutes / 60,
        hrv: effect.hrv,
        sleep: effect.sleep,
        rhr: effect.rhr,
        // Pull small samples towards zero so three lucky days do not top the table.
        score: (weighted / weight) * (days / (days + 4)),
        confidence: confidenceOf(days),
      });
    }
    return effects.sort((left, right) => right.score - left.score);
  };

  // Next-morning HRV by how many hours of meetings the day had.
  const limits: readonly (readonly [string, number, number])[] = [
    ["No meetings", -1, 0],
    ["Under 2 h", 0, 2],
    ["2–4 h", 2, 4],
    ["4–6 h", 4, 6],
    ["6 h or more", 6, Number.POSITIVE_INFINITY],
  ];
  const buckets: HoursBucket[] = limits.map(([label, low, high]) => {
    const group = dates.filter((date) => {
      const hours = hoursByDate.get(date) ?? 0;
      return low < 0 ? !meetingSet.has(date) : meetingSet.has(date) && hours >= low && hours < high;
    });
    const withHrv = group.filter((date) => residual.get(date)?.hrv !== null);
    return { label, days: withHrv.length, hrv: meanOf(withHrv, "hrv") };
  });
  const hoursPoints = dates
    .map((date) => ({ x: hoursByDate.get(date) ?? 0, y: residual.get(date)?.hrv ?? null }))
    .filter((point): point is { x: number; y: number } => point.y !== null);
  const hoursFit = linearFit(hoursPoints, 10);

  return {
    analysedDays: dates.length,
    meetingDays: meetingDates.length,
    eventsUsed: usable.length,
    meanMeetingHours: mean(meetingDates.map((date) => hoursByDate.get(date) ?? 0)),
    adjusted,
    strainSlope,
    hoursCorrelation: hoursFit ? hoursFit.r : null,
    hoursSlope: hoursFit ? hoursFit.slope : null,
    groups: { title: rank("title"), category: rank("category"), person: rank("person") },
    buckets,
    enough: dates.length >= MIN_ANALYSED_DAYS && meetingDates.length >= MIN_GROUP_DAYS,
  };
}

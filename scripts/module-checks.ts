/**
 * Checks for the calculations behind the orb, Healthspan, Calendar stress and
 * Performance pages, followed by the Planner and Benchmarks checks. They need no network and no account; `npm run test:data`
 * runs them before the Supabase checks.
 */
import { ORB_COLOR, orbColorFor } from "../components/ReadinessOrb";
import { hrvBaselineFor } from "../lib/analytics";
import { analyseCalendarStress, categoryOf, titleKey, usableEvents } from "../lib/calendar-stress";
import type { TrainingSession } from "../lib/data/training";
import { addDays } from "../lib/dates";
import { computeHealthspan, expectedVo2max, recommendationFor, zone3Ceiling, zoneMinutesPerWeek, type HealthspanInputs } from "../lib/healthspan";
import { IcsError, parseIcs, type CalendarEvent } from "../lib/ics";
import { costTrend, efficiencySeries, weekStartOf, weeklyVolume, workoutCost, zone2Ceiling } from "../lib/performance";
import { compositeReadiness } from "../lib/readiness";
import { interpolate, linearFit } from "../lib/stats";
import type { RecoveryDay } from "../lib/types";
import { benchmarkChecks, plannerChecks } from "./planner-checks";

type Check = (name: string, condition: boolean, detail?: string) => void;

const near = (value: number | null | undefined, expected: number, tolerance = 0.01): boolean =>
  typeof value === "number" && Math.abs(value - expected) <= tolerance;

function recoveryDay(date: string, values: Partial<RecoveryDay> = {}): RecoveryDay {
  return {
    date,
    recoveryScore: 60,
    hrvRmssd: 60,
    sleepPerformance: 80,
    strain: 10,
    bodyBattery: 70,
    restingHr: 50,
    sleepScore: 80,
    syncedAt: null,
    isSample: false,
    ...values,
  };
}

function session(date: string, values: Partial<TrainingSession> = {}): TrainingSession {
  return {
    id: `${date}-${values.kind ?? "run"}`,
    date,
    completedAt: `${date}T08:00:00Z`,
    kind: "run",
    durationMinutes: 50,
    rpe: 5,
    isSample: false,
    isImported: true,
    distanceKm: 0,
    runs: [],
    strengthMinutes: 0,
    lifts: [],
    ...values,
  };
}

const run = (distanceKm: number, paceSecPerKm: number, avgHr: number, elevationGainM: number | null = null) => ({
  distanceKm,
  paceSecPerKm,
  avgHr,
  minutes: (distanceKm * paceSecPerKm) / 60,
  elevationGainM,
});

function statsAndReadiness(check: Check): void {
  const fit = linearFit([0, 1, 2, 3].map((x) => ({ x, y: 2 * x + 1 })));
  check("linearFit", fit !== null && near(fit.slope, 2) && near(fit.intercept, 1) && near(fit.r, 1) && linearFit([{ x: 1, y: 1 }, { x: 1, y: 2 }, { x: 1, y: 3 }]) === null);
  const anchors = [[0, 10], [10, 0]] as const;
  check("interpolate", interpolate(anchors, 5) === 5 && interpolate(anchors, -3) === 10 && interpolate(anchors, 30) === 0);

  check(
    "orbColorFor follows the recovery thresholds",
    orbColorFor(67) === ORB_COLOR.green && orbColorFor(66.9) === ORB_COLOR.yellow && orbColorFor(34) === ORB_COLOR.yellow && orbColorFor(33.9) === ORB_COLOR.red && orbColorFor(null) === ORB_COLOR.unknown,
  );

  const today = "2026-12-28";
  // Alternating 55 and 65 gives a mean of 60 and a known spread.
  const history = Array.from({ length: 10 }, (_, index) => recoveryDay(addDays(today, -(index + 1)), { hrvRmssd: index % 2 === 0 ? 55 : 65 }));
  const baseline = hrvBaselineFor(history, today);
  const reading = recoveryDay(today, { recoveryScore: 80, hrvRmssd: 60, sleepPerformance: 90, bodyBattery: 60 });
  const full = compositeReadiness(reading, baseline);
  check("compositeReadiness weights four parts", full.used === 4 && near(full.score, 73), `score ${full.score}`);
  const partial = compositeReadiness({ ...reading, bodyBattery: null }, baseline);
  check("compositeReadiness shares the weight of a missing part", partial.used === 3 && near(partial.score, 64 / 0.85), `score ${partial.score}`);
  const empty = compositeReadiness(null, baseline);
  check("compositeReadiness without a reading", empty.score === null && empty.used === 0);
}

function healthspan(check: Check): void {
  const none: HealthspanInputs = {
    age: null,
    sex: null,
    sleepHours: null,
    sleepConsistency: null,
    zone13Minutes: null,
    zone45Minutes: null,
    strengthMinutes: null,
    steps: null,
    vo2max: null,
    restingHr: null,
    bodyFatPercent: null,
  };
  const blank = computeHealthspan(none);
  check("healthspan with no inputs", blank.biologicalAge === null && blank.delta === null && blank.used === 0 && blank.top.length === 0);

  check("expectedVo2max", expectedVo2max(25, "male") === 48 && near(expectedVo2max(40, "male"), 40.1) && expectedVo2max(90, "female") === 18.3);
  const reference: HealthspanInputs = {
    age: 40,
    sex: "male",
    sleepHours: 7,
    sleepConsistency: 70,
    zone13Minutes: 150,
    zone45Minutes: 20,
    strengthMinutes: 30,
    steps: 8000,
    vo2max: expectedVo2max(40, "male"),
    restingHr: 60,
    bodyFatPercent: 20,
  };
  const neutral = computeHealthspan(reference);
  check("healthspan at the reference levels equals calendar age", neutral.used === 9 && near(neutral.delta, 0) && near(neutral.biologicalAge, 40), `delta ${neutral.delta}`);

  const fit = computeHealthspan({ ...reference, sleepHours: 8, sleepConsistency: 90, zone13Minutes: 300, steps: 10900, vo2max: 50, restingHr: 48 });
  check("healthspan is younger with better inputs", fit.delta !== null && fit.delta < -5 && fit.biologicalAge !== null && fit.biologicalAge < 35, `delta ${fit.delta}`);

  const poor = computeHealthspan({ ...reference, sleepHours: 5.5, steps: 3500, restingHr: 75 });
  const gains = poor.top.map((lever) => lever.gain);
  check(
    "top 3 levers are ranked by years gained",
    poor.top.length === 3 && poor.top[0].key === "steps" && gains[0] >= gains[1] && gains[1] >= gains[2] && gains[2] > 0 && poor.delta !== null && poor.delta > 4,
    poor.top.map((lever) => `${lever.key} ${lever.gain.toFixed(2)}`).join(", "),
  );
  check("every top lever has a recommendation", poor.top.every((lever) => recommendationFor(lever).length > 40));

  const noAge = computeHealthspan({ ...reference, age: null });
  const vo2 = noAge.levers.find((lever) => lever.key === "vo2max");
  check("VO2 max is not counted without age and sex", noAge.used === 8 && noAge.biologicalAge === null && vo2?.years === null && vo2.missing !== null);

  const zones = zoneMinutesPerWeek(
    [
      { minutes: 60, avgHr: 140 },
      { minutes: 20, avgHr: 170 },
      { minutes: null, avgHr: 150 },
    ],
    160,
    2,
  );
  check("zoneMinutesPerWeek", zones?.zone13 === 30 && zones.zone45 === 10 && zoneMinutesPerWeek([], 160, 4) === null);
  check(
    "zone3Ceiling",
    zone3Ceiling({ hrZones: [120, 140, 155, 170, 185], thresholdHr: 170, maxHr: 190 }) === 155 &&
      zone3Ceiling({ hrZones: null, thresholdHr: 170, maxHr: 190 }) === 160 &&
      zone3Ceiling({ hrZones: null, thresholdHr: null, maxHr: 190 }) === 165 &&
      zone3Ceiling({ hrZones: null, thresholdHr: null, maxHr: null }) === null,
  );
}

function performance(check: Check): void {
  check(
    "weekStartOf returns the Monday",
    weekStartOf("2026-12-28") === "2026-12-28" && weekStartOf("2027-01-03") === "2026-12-28" && weekStartOf("2026-12-27") === "2026-12-21",
  );

  const start = "2026-11-02";
  const recovery = Array.from({ length: 12 }, (_, index) => recoveryDay(addDays(start, index), { hrvRmssd: 50, strain: 9 }));
  recovery[7] = recoveryDay(addDays(start, 7), { hrvRmssd: 50, strain: 16 });
  recovery[8] = recoveryDay(addDays(start, 8), { hrvRmssd: 40, strain: 9 });
  recovery[11] = recoveryDay(addDays(start, 11), { hrvRmssd: null, strain: 12 });
  const cost = workoutCost(recovery, [session(addDays(start, 7)), session(addDays(start, 7), { kind: "strength" })]);
  const hard = cost.find((point) => point.date === addDays(start, 7));
  check("workoutCost: next-morning HRV drop against the 7-day mean", near(hard?.dropPercent, 20) && hard?.strain === 16 && hard.kind === "hybrid", JSON.stringify(hard));
  check(
    "workoutCost skips days without a next-morning reading or a baseline",
    !cost.some((point) => point.date === addDays(start, 10) || point.date === addDays(start, 11) || point.date === start) && cost.some((point) => point.date === addDays(start, 2)),
    `${cost.length} points`,
  );
  check("costTrend needs 5 points", costTrend(cost.slice(0, 4)) === null && costTrend(cost) !== null);

  check(
    "zone2Ceiling",
    zone2Ceiling({ hrZones: [120, 140, 155, 170, 185], thresholdHr: 170, maxHr: 190 }).bpm === 140 &&
      zone2Ceiling({ hrZones: null, thresholdHr: 170, maxHr: 190 }).bpm === 151 &&
      zone2Ceiling({ hrZones: null, thresholdHr: null, maxHr: 190 }).source === "max" &&
      zone2Ceiling({ hrZones: null, thresholdHr: null, maxHr: null }).bpm === null,
  );

  const sessions = [
    session("2026-11-03", { runs: [run(10, 300, 150, 120)] }),
    session("2026-11-05", { runs: [run(8, 330, 170, 80)] }),
    session("2026-11-06", { runs: [run(1, 300, 140)] }),
    session("2026-11-17", { runs: [run(5, 300, 150), run(5, 300, 150)] }),
    session("2026-11-18", { kind: "strength", strengthMinutes: 45 }),
  ];
  const easy = efficiencySeries(sessions, 155);
  check(
    "efficiencySeries keeps Zone 2 runs and divides speed by heart rate",
    easy.length === 2 && near(easy[0].ef, 200 / 150, 0.0001) && easy[1].distanceKm === 10 && easy[0].trend === null,
    easy.map((point) => `${point.date} ${point.ef.toFixed(3)}`).join(", "),
  );
  check("efficiencySeries without a ceiling keeps every steady run", efficiencySeries(sessions, null).length === 3);

  const weeks = weeklyVolume(sessions, "2026-11-02", "2026-11-18");
  check(
    "weeklyVolume: Monday weeks, empty weeks kept, running total of vert",
    weeks.length === 3 &&
      weeks[0].weekStart === "2026-11-02" &&
      weeks[0].distanceKm === 19 &&
      weeks[0].runs === 3 &&
      weeks[0].vertM === 200 &&
      weeks[1].distanceKm === 0 &&
      weeks[1].vertM === null &&
      weeks[1].cumulativeVertM === 200 &&
      weeks[2].distanceKm === 10 &&
      weeks[2].runs === 1 &&
      weeks[2].partial &&
      !weeks[0].partial,
    JSON.stringify(weeks.map((week) => [week.weekStart, week.distanceKm, week.vertM])),
  );
}

const SAMPLE_ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "X-WR-CALNAME:Work",
  "BEGIN:VEVENT",
  "UID:weekly",
  "SUMMARY:Weekly sync\\, platform",
  "  team",
  "DTSTART;TZID=Europe/Moscow:20261102T100000",
  "DTEND;TZID=Europe/Moscow:20261102T110000",
  "RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=6",
  "EXDATE;TZID=Europe/Moscow:20261109T100000",
  'ATTENDEE;CN="Petrov, Ivan";PARTSTAT=ACCEPTED:mailto:Ivan@Example.com',
  "ATTENDEE;CUTYPE=ROOM;CN=Room 5:mailto:room5@example.com",
  "ATTENDEE;CN=Olga;PARTSTAT=DECLINED:mailto:olga@example.com",
  "ORGANIZER;CN=Me:mailto:me@example.com",
  "BEGIN:VALARM",
  "TRIGGER:-PT10M",
  "END:VALARM",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:weekly",
  "RECURRENCE-ID;TZID=Europe/Moscow:20261104T100000",
  "SUMMARY:Weekly sync moved",
  "DTSTART;TZID=Europe/Moscow:20261104T150000",
  "DTEND;TZID=Europe/Moscow:20261104T153000",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:floating",
  "SUMMARY:Dentist",
  "DTSTART:20261110T090000",
  "DTEND:20261110T093000",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:utc",
  "SUMMARY:Call",
  "DTSTART:20261112T060000Z",
  "DURATION:PT45M",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:windows",
  "SUMMARY:Outlook meeting",
  "DTSTART;TZID=Russian Standard Time:20261113T100000",
  "DTEND;TZID=Russian Standard Time:20261113T103000",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:monthly",
  "SUMMARY:Steering committee",
  "DTSTART:20260908T140000",
  "DTEND:20260908T150000",
  "RRULE:FREQ=MONTHLY;BYDAY=2TU;UNTIL=20261231T235959Z",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:cancelled",
  "SUMMARY:Cancelled review",
  "STATUS:CANCELLED",
  "DTSTART:20261116T100000",
  "DTEND:20261116T110000",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:allday",
  "SUMMARY:Offsite",
  "DTSTART;VALUE=DATE:20261120",
  "DTEND;VALUE=DATE:20261121",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:daily",
  "SUMMARY:Stand-up",
  "DTSTART:20261123T080000",
  "DTEND:20261123T081500",
  "RRULE:FREQ=DAILY;INTERVAL=2;COUNT=3",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:outside",
  "SUMMARY:Next year",
  "DTSTART:20270115T100000",
  "DTEND:20270115T110000",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

function calendarFile(check: Check): void {
  const parsed = parseIcs(SAMPLE_ICS, { from: "2026-11-01", to: "2026-11-30" });
  const by = (uid: string) => parsed.events.filter((event) => event.uid === uid);
  check("parseIcs reads the calendar name and counts blocks", parsed.calendarName === "Work" && parsed.blocks === 10 && parsed.cancelled === 1 && parsed.unknownZones.length === 0, `blocks ${parsed.blocks}, cancelled ${parsed.cancelled}, zones ${parsed.unknownZones.join()}`);

  const weekly = by("weekly");
  const starts = weekly.map((event) => new Date(event.startMs).toISOString().slice(0, 16));
  check(
    "weekly RRULE with BYDAY, COUNT and EXDATE, in a named time zone",
    JSON.stringify(starts) === JSON.stringify(["2026-11-02T07:00", "2026-11-04T12:00", "2026-11-11T07:00", "2026-11-16T07:00", "2026-11-18T07:00"]),
    starts.join(" "),
  );
  const moved = weekly[1];
  check("RECURRENCE-ID replaces one occurrence", moved?.title === "Weekly sync moved" && moved.minutes === 30 && weekly.filter((event) => event.title === "Weekly sync moved").length === 1);
  const first = weekly[0];
  check("folded and escaped title", first?.title === "Weekly sync, platform team", first?.title);
  check(
    "attendees: rooms dropped, declined marked, email lower-cased",
    first?.attendees.length === 2 &&
      first.attendees[0].name === "Petrov, Ivan" &&
      first.attendees[0].email === "ivan@example.com" &&
      !first.attendees[0].declined &&
      first.attendees[1].declined &&
      first.organizer?.email === "me@example.com" &&
      first.recurring,
    JSON.stringify(first?.attendees),
  );

  const floating = by("floating")[0];
  check("floating time is read in the device's zone", floating?.date === "2026-11-10" && floating.minutes === 30 && new Date(floating.startMs).getHours() === 9 && !floating.recurring);
  const utc = by("utc")[0];
  check("UTC start with DURATION", utc?.startMs === Date.UTC(2026, 10, 12, 6) && utc.minutes === 45);
  const windows = by("windows")[0];
  check("Windows time zone name", windows?.startMs === Date.UTC(2026, 10, 13, 7), windows ? new Date(windows.startMs).toISOString() : "missing");
  const monthly = by("monthly");
  check("monthly RRULE on the second Tuesday, until a date", monthly.length === 1 && monthly[0].date === "2026-11-10", monthly.map((event) => event.date).join());
  const allDay = by("allday")[0];
  check("all-day event", allDay?.allDay === true && allDay.date === "2026-11-20");
  check("daily RRULE with INTERVAL and COUNT", by("daily").map((event) => event.date).join() === "2026-11-23,2026-11-25,2026-11-27");
  check("cancelled events and events outside the window are left out", by("cancelled").length === 0 && by("outside").length === 0 && parsed.events.length === 13, `${parsed.events.length} events`);
  const ordered = parsed.events.every((event, index, list) => index === 0 || list[index - 1].startMs <= event.startMs);
  check("events are sorted by start", ordered);

  let refused = false;
  try {
    parseIcs("hello", { from: "2026-11-01", to: "2026-11-30" });
  } catch (error) {
    refused = error instanceof IcsError;
  }
  check("parseIcs refuses a file that is not a calendar", refused);
}

function event(date: string, title: string, hour: number, minutes: number, people: readonly (readonly [string, string])[] = [], declined = false): CalendarEvent {
  const [year, month, day] = date.split("-").map(Number);
  const startMs = new Date(year, month - 1, day, hour).getTime();
  return {
    uid: `${date}-${title}`,
    title,
    startMs,
    endMs: startMs + minutes * 60_000,
    allDay: false,
    date,
    minutes,
    attendees: [
      { name: "Me", email: "me@example.com", declined },
      ...people.map(([name, email]) => ({ name, email, declined: false })),
    ],
    organizer: null,
    recurring: false,
  };
}

function calendarStress(check: Check): void {
  check(
    "titleKey joins spellings of one meeting",
    titleKey("Re: Weekly sync (2)") === "weekly sync" && titleKey("Sprint 14") === "sprint" && titleKey("FW: RE: Weekly Sync") === "weekly sync" && titleKey("Q4 review") === "q4 review",
    [titleKey("Re: Weekly sync (2)"), titleKey("Sprint 14"), titleKey("Q4 review")].join(" | "),
  );
  check(
    "categoryOf, English and Russian",
    categoryOf("Incident review") === "incident" &&
      categoryOf("1:1 Ivan") === "one_on_one" &&
      categoryOf("Планирование спринта") === "planning" &&
      categoryOf("Coffee with Anna") === "social" &&
      categoryOf("Ещё что-то") === "other",
  );

  // 120 days. Next-morning HRV falls 0.8 ms for each point of day strain, falls a
  // further 8 ms after an incident review and rises 6 ms after coffee with Anna.
  // "Hard-day debrief" is held only on the highest-strain days and has no effect
  // of its own: without the strain adjustment it would look like the worst meeting.
  const from = "2026-08-01";
  const days = 120;
  const strainOf = (index: number) => 6 + ((index * 7) % 13);
  const recovery: RecoveryDay[] = [];
  const events: CalendarEvent[] = [];
  let carry = 0;
  for (let index = -40; index <= days; index += 1) {
    const date = addDays(from, index);
    const strain = strainOf(index + 40);
    recovery.push(recoveryDay(date, { strain, hrvRmssd: 60 + carry, sleepPerformance: 80 + carry / 2, restingHr: 50 - carry / 4 }));
    carry = -0.8 * (strain - 12);
    if (index < 0 || index >= days) {
      continue;
    }
    if (index % 7 === 1) {
      events.push(event(date, index % 14 === 1 ? "Incident review" : "RE: Incident review", 15, 60, [["Boris", "boris@example.com"]]));
      carry -= 8;
    }
    if (index % 7 === 3) {
      events.push(event(date, "Coffee with Anna", 12, 30, [["Anna", "anna@example.com"]]));
      carry += 6;
    }
    if (index % 7 === 5) {
      events.push(event(date, "Weekly sync", 10, 30, [["Ivan", "ivan@example.com"]]));
    }
    if (strain >= 17) {
      events.push(event(date, "Hard-day debrief", 18, 30, [["Coach", "coach@example.com"]]));
    }
    if (index % 10 === 0) {
      events.push(event(date, "Declined town hall", 9, 60, [["Ivan", "ivan@example.com"]], true));
    }
  }
  events.push({ ...event(addDays(from, 20), "Holiday", 0, 1440), allDay: true });

  const usable = usableEvents(events, "me@example.com");
  check("usableEvents drops all-day and declined events", !usable.some((item) => item.allDay || item.title === "Declined town hall") && usable.length === events.length - 13, `${usable.length} of ${events.length}`);

  const result = analyseCalendarStress(events, recovery, { from, to: addDays(from, days - 1), ownEmail: "ME@example.com" });
  const titles = result.groups.title;
  const find = (label: string) => titles.find((group) => group.key === titleKey(label));
  const incident = find("Incident review");
  const coffee = find("Coffee with Anna");
  const debrief = find("Hard-day debrief");
  const summary = titles.map((group) => `${group.key} hrv ${group.hrv?.toFixed(1)} score ${group.score.toFixed(2)} days ${group.days}`).join("; ");

  check("calendar stress: enough data, strain adjustment fitted", result.enough && result.analysedDays === days && result.adjusted.hrv && result.adjusted.sleep && result.adjusted.rhr, `${result.analysedDays} days`);
  check("calendar stress: day strain lowers next-morning HRV", result.strainSlope !== null && result.strainSlope < -0.8, `slope ${result.strainSlope}`);
  check(
    "calendar stress: ranked from most restoring to most draining",
    titles.length === 4 && titles[0].key === "coffee with anna" && titles[titles.length - 1].key === "incident review" && (coffee?.hrv ?? 0) > 5 && (incident?.hrv ?? 0) < -8,
    summary,
  );
  check("calendar stress: both spellings of a title are one group", incident?.days === 17 && incident.events === 17 && incident.confidence === "high", `${incident?.days} days`);
  check(
    "calendar stress: a hard training day is not blamed on its meeting",
    debrief !== undefined && Math.abs(debrief.hrv ?? 99) < 3 && Math.abs(debrief.score) < Math.abs(incident?.score ?? 0) / 3,
    `debrief hrv ${debrief?.hrv?.toFixed(2)}, score ${debrief?.score.toFixed(2)}`,
  );
  const people = result.groups.person;
  check(
    "calendar stress: people ranked, the athlete left out",
    people[0]?.label === "Anna" && people[people.length - 1]?.label === "Boris" && !people.some((person) => person.key === "me@example.com"),
    people.map((person) => `${person.label} ${person.score.toFixed(2)}`).join(", "),
  );
  const categories = result.groups.category.map((group) => group.key);
  check("calendar stress: event types ranked", categories[0] === "social" && categories[categories.length - 1] === "incident", categories.join());
  check(
    "calendar stress: meeting-load buckets cover every analysed day",
    result.buckets.reduce((total, bucket) => total + bucket.days, 0) === result.analysedDays && result.buckets[0].days > 0,
    result.buckets.map((bucket) => `${bucket.label} ${bucket.days}`).join(", "),
  );

  const thin = analyseCalendarStress(events.slice(0, 2), recovery.slice(0, 20), { from, to: addDays(from, 5), ownEmail: null });
  check("calendar stress: too little data is reported, not ranked", !thin.enough && thin.groups.title.length === 0);
}

export function moduleChecks(check: Check): void {
  console.log("\nReadiness orb and statistics");
  statsAndReadiness(check);
  console.log("\nHealthspan");
  healthspan(check);
  console.log("\nPerformance");
  performance(check);
  console.log("\nCalendar file (.ics)");
  calendarFile(check);
  console.log("\nCalendar stress");
  calendarStress(check);
  console.log("\nPlanner");
  plannerChecks(check);
  console.log("\nBenchmarks");
  benchmarkChecks(check);
}

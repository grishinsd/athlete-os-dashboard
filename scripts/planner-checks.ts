/**
 * Checks for the calculations behind the Planner and Benchmarks pages. They
 * need no network and no account; `scripts/module-checks.ts` runs them.
 */
import { blockWindows, compareLifts, delta, estimateOneRepMax, summariseBlock } from "../lib/benchmarks";
import type { LiftSet, TrainingSession } from "../lib/data/training";
import { addDays } from "../lib/dates";
import { weekStartOf } from "../lib/performance";
import {
  autoPlan,
  blockOutlooks,
  eventOutlooks,
  mainEvent,
  planHorizon,
  projectFitness,
  sanitizePlan,
  scheduleBlocks,
  type PlanBlock,
  type PlanEvent,
} from "../lib/planner";
import type { RecoveryDay } from "../lib/types";

type Check = (name: string, condition: boolean, detail?: string) => void;

const near = (value: number | null | undefined, expected: number, tolerance = 0.01): boolean =>
  typeof value === "number" && Math.abs(value - expected) <= tolerance;

function recoveryDay(date: string, strain: number | null): RecoveryDay {
  return {
    date,
    recoveryScore: 60,
    hrvRmssd: 60,
    sleepPerformance: 80,
    strain,
    bodyBattery: 70,
    restingHr: 50,
    sleepScore: 80,
    syncedAt: null,
    isSample: false,
  };
}

function session(date: string, values: Partial<TrainingSession> = {}): TrainingSession {
  return {
    id: `${date}-${values.kind ?? "run"}`,
    date,
    completedAt: `${date}T08:00:00Z`,
    kind: "run",
    durationMinutes: 50,
    rpe: null,
    isSample: false,
    isImported: true,
    distanceKm: 0,
    runs: [],
    strengthMinutes: 0,
    lifts: [],
    ...values,
  };
}

const run = (distanceKm: number, paceSecPerKm: number, avgHr: number) => ({
  distanceKm,
  paceSecPerKm,
  avgHr,
  minutes: (distanceKm * paceSecPerKm) / 60,
  elevationGainM: null,
});

const LIFT_TITLE: Record<string, string> = { sq: "Back squat", bp: "Bench press", dl: "Deadlift" };

const lift = (exerciseId: string, weightKg: number, reps: number, rpe: number | null = null): LiftSet => ({
  exerciseId,
  title: LIFT_TITLE[exerciseId] ?? exerciseId,
  weightKg,
  reps,
  rpe,
});

const block = (id: string, type: PlanBlock["type"], weeks: number, rampPerWeek: number): PlanBlock => ({
  id,
  type,
  weeks,
  rampPerWeek,
});

const planEvent = (id: string, date: string, priority: PlanEvent["priority"], targetCtl: number | null): PlanEvent => ({
  id,
  name: id,
  kind: "road",
  date,
  targetCtl,
  priority,
});

const shape = (blocks: readonly PlanBlock[]) => blocks.map((item) => `${item.type}${item.weeks}`).join(" ");

export function plannerChecks(check: Check): void {
  const blocks = scheduleBlocks("2027-01-04", [
    block("base", "base", 4, 2),
    block("build", "build", 3, 3.5),
    block("deload", "deload", 1, 0),
    block("taper", "taper", 2, -2.5),
  ]);
  check(
    "scheduleBlocks lays blocks end to end",
    blocks[0].start === "2027-01-04" &&
      blocks[0].end === "2027-01-31" &&
      blocks[1].start === "2027-02-01" &&
      blocks[1].end === "2027-02-21" &&
      blocks[3].end === "2027-03-14" &&
      blocks[3].index === 3,
    blocks.map((item) => `${item.start}..${item.end}`).join(", "),
  );

  const projection = projectFitness(blocks, { date: "2027-01-03", ctl: 40, atl: 40, form: 0 }, "2027-04-04");
  const on = (date: string) => projection.find((day) => day.date === date);
  check(
    "projectFitness follows each block's weekly ramp",
    projection.length === 92 &&
      near(on("2027-01-31")?.ctl, 48) &&
      near(on("2027-02-21")?.ctl, 58.5) &&
      near(on("2027-02-28")?.ctl, 58.5) &&
      near(on("2027-03-14")?.ctl, 53.5) &&
      near(on("2027-04-04")?.ctl, 53.5),
    `${on("2027-01-31")?.ctl.toFixed(2)}, ${on("2027-02-21")?.ctl.toFixed(2)}, ${on("2027-03-14")?.ctl.toFixed(2)}`,
  );
  check(
    "projectFitness works out the daily load and the block of each day",
    near(on("2027-01-04")?.load, 52) &&
      on("2027-01-04")?.blockType === "base" &&
      on("2027-02-22")?.blockType === "deload" &&
      near(on("2027-02-22")?.load, 58.5) &&
      on("2027-03-15")?.blockId === null &&
      projection[0].load === 0,
    `first day load ${on("2027-01-04")?.load}`,
  );
  const formOn = (date: string) => on(date)?.form ?? 0;
  check(
    "projected form falls in a build and rises in a taper",
    near(on("2027-01-04")?.form, 0) &&
      formOn("2027-02-21") < -15 &&
      formOn("2027-03-14") > formOn("2027-02-28") + 8 &&
      formOn("2027-03-14") > 5,
    `build ${formOn("2027-02-21").toFixed(1)}, deload ${formOn("2027-02-28").toFixed(1)}, taper ${formOn("2027-03-14").toFixed(1)}`,
  );
  const crash = projectFitness(
    scheduleBlocks("2027-01-04", [block("x", "taper", 2, -10)]),
    { date: "2027-01-03", ctl: 10, atl: 10, form: 0 },
    "2027-01-17",
  );
  check(
    "fitness cannot fall faster than complete rest allows",
    crash.slice(1).every((day) => day.load === 0) &&
      near(crash[1].ctl, 10 * (41 / 42), 0.0001) &&
      crash[crash.length - 1].ctl > 7,
    `after 14 days ${crash[crash.length - 1].ctl.toFixed(2)}`,
  );
  check(
    "the projection stops two years out",
    projectFitness([], { date: "2027-01-03", ctl: 40, atl: 40, form: 0 }, "2035-01-01").length === 731,
  );

  const outlooks = blockOutlooks(blocks, projection);
  check(
    "blockOutlooks: fitness in and out, mean daily load",
    outlooks[0].phase === "upcoming" &&
      near(outlooks[0].startCtl, 40) &&
      near(outlooks[0].endCtl, 48) &&
      near(outlooks[0].dailyLoad, 40 + 12 + (2 / 7) * 13.5, 0.01) &&
      near(outlooks[3].endCtl, 53.5),
    `load ${outlooks[0].dailyLoad?.toFixed(2)}`,
  );
  const midway = blockOutlooks(
    blocks,
    projectFitness(blocks, { date: "2027-02-10", ctl: 50, atl: 55, form: -5 }, "2027-04-04"),
  );
  check(
    "blockOutlooks: past and current blocks",
    midway[0].phase === "past" &&
      midway[0].endCtl === null &&
      midway[1].phase === "current" &&
      near(midway[1].startCtl, 50) &&
      near(midway[1].endCtl, 55.5),
    `current ${midway[1].startCtl?.toFixed(2)} -> ${midway[1].endCtl?.toFixed(2)}`,
  );

  const events = [
    planEvent("race", "2027-03-14", "A", 60),
    planEvent("tune-up", "2027-02-07", "B", null),
    planEvent("old", "2026-12-01", "A", 50),
  ];
  const eventInfo = eventOutlooks(events, projection);
  const race = eventInfo.find((item) => item.event.id === "race");
  check(
    "eventOutlooks: date order, gap to target, steady ramp needed",
    eventInfo.map((item) => item.event.id).join() === "old,tune-up,race" &&
      race?.daysAway === 70 &&
      near(race.projected?.ctl, 53.5) &&
      near(race.gap, -6.5) &&
      near(race.requiredRamp, 2) &&
      race.projected?.blockType === "taper",
    `gap ${race?.gap?.toFixed(2)}, ramp ${race?.requiredRamp?.toFixed(2)}`,
  );
  check(
    "eventOutlooks: a past event has no projection",
    eventInfo[0].daysAway < 0 &&
      eventInfo[0].projected === null &&
      eventInfo[0].gap === null &&
      eventInfo[0].requiredRamp === null &&
      eventInfo[1].gap === null,
  );
  check(
    "mainEvent is the next A event, else the next event",
    mainEvent(events, "2027-01-03")?.id === "race" &&
      mainEvent(events.slice(1), "2027-01-03")?.id === "tune-up" &&
      mainEvent(events, "2027-03-14")?.id === "race" &&
      mainEvent(events, "2027-03-15") === null,
  );

  const auto = autoPlan("2027-01-04", "2027-04-25");
  const laid = scheduleBlocks("2027-01-04", auto);
  check(
    "autoPlan: base, build with deload weeks, peak, then a taper that ends in race week",
    shape(auto) === "base3 deload1 base1 build3 deload1 build3 peak2 taper2" &&
      laid[laid.length - 1].end === "2027-04-25" &&
      new Set(auto.map((item) => item.id)).size === auto.length,
    shape(auto),
  );
  const short = autoPlan("2027-01-04", "2027-01-20");
  check(
    "autoPlan: short run-ups, dates that have passed, and the two-year cap",
    shape(short) === "build2 taper1" &&
      shape(autoPlan("2027-01-04", "2027-01-05")) === "taper1" &&
      autoPlan("2027-01-04", "2026-12-25").length === 0 &&
      autoPlan("2027-01-04", "2031-01-01").reduce((total, item) => total + item.weeks, 0) === 104,
    `${shape(short)}; ${shape(autoPlan("2027-01-04", "2027-01-05"))}`,
  );
  check(
    "planHorizon: twelve weeks ahead at least, a week past the last event, never past two years",
    planHorizon([], [], "2027-01-03") === "2027-03-28" &&
      planHorizon(blocks, [planEvent("late", "2027-06-01", "A", null)], "2027-01-03") === "2027-06-08" &&
      planHorizon([], [planEvent("far", "2031-01-01", "A", null)], "2027-01-03") === addDays("2027-01-03", 730),
  );

  const cleaned = sanitizePlan({
    startsOn: "2027-01-04",
    startCtl: 900,
    updatedAt: "not a date",
    blocks: [
      { id: "a", type: "build", weeks: 99, rampPerWeek: 50 },
      { id: "b", type: "sprint", weeks: 2, rampPerWeek: 1 },
      { type: "taper", weeks: 1.4, rampPerWeek: -40 },
      null,
    ],
    events: [
      { id: "e", name: "x".repeat(200), kind: "swim", date: "2027-05-01", targetCtl: -5, priority: "Z" },
      { id: "bad", date: "soon" },
      { id: "nan", date: "2027-13-45" },
    ],
  });
  check(
    "sanitizePlan keeps valid blocks and clamps the numbers",
    cleaned !== null &&
      cleaned.blocks.length === 2 &&
      cleaned.blocks[0].weeks === 26 &&
      cleaned.blocks[0].rampPerWeek === 10 &&
      cleaned.blocks[1].weeks === 1 &&
      cleaned.blocks[1].rampPerWeek === -10 &&
      cleaned.blocks[1].id !== "" &&
      cleaned.startCtl === 250 &&
      cleaned.updatedAt === new Date(0).toISOString(),
    JSON.stringify(cleaned?.blocks),
  );
  check(
    "sanitizePlan: events, and things that are not plans",
    cleaned !== null &&
      cleaned.events.length === 1 &&
      cleaned.events[0].name.length === 80 &&
      cleaned.events[0].kind === "other" &&
      cleaned.events[0].priority === "B" &&
      cleaned.events[0].targetCtl === 0 &&
      sanitizePlan(null) === null &&
      sanitizePlan("plan") === null &&
      sanitizePlan({ startsOn: "2027-01-04", blocks: [] }) === null &&
      sanitizePlan({ startsOn: "tomorrow", blocks: [], events: [] }) === null,
    JSON.stringify(cleaned?.events.map((item) => item.id)),
  );
}

export function benchmarkChecks(check: Check): void {
  const today = "2026-12-30";
  const windows = blockWindows(today, addDays(today, -391), today);
  const latest = windows[windows.length - 1];
  check(
    "blockWindows: Monday-to-Sunday 4-week blocks up to the current one",
    windows.length === 14 &&
      latest.start === "2026-12-28" &&
      latest.end === "2027-01-24" &&
      latest.inProgress &&
      latest.daysElapsed === 3 &&
      !windows[12].inProgress &&
      windows[12].start === "2026-11-30" &&
      windows[12].end === "2026-12-27" &&
      windows[12].daysElapsed === 28 &&
      windows[0].start >= addDays(today, -391) &&
      windows.every(
        (window, index) =>
          window.index === index &&
          weekStartOf(window.start) === window.start &&
          (index === 0 || window.start === addDays(windows[index - 1].end, 1)),
      ),
    `${windows.length} blocks, first ${windows[0]?.start}`,
  );
  const anchored = blockWindows("2026-11-12", "2026-09-01", today);
  check(
    "blockWindows line up with the week of the anchor",
    anchored.map((window) => window.start).join() === "2026-09-14,2026-10-12,2026-11-09,2026-12-07",
    anchored.map((window) => window.start).join(),
  );
  check(
    "estimateOneRepMax: Epley, up to 12 reps",
    estimateOneRepMax(100, 1) === 100 &&
      near(estimateOneRepMax(100, 5), 116.667, 0.001) &&
      near(estimateOneRepMax(60, 12), 84) &&
      estimateOneRepMax(100, 13) === null &&
      estimateOneRepMax(0, 5) === null &&
      estimateOneRepMax(100, 0) === null,
  );

  const sessions = [
    // Block A: 2 to 29 November.
    session("2026-11-03", { kind: "strength", rpe: 8, lifts: [lift("sq", 100, 5, 8), lift("sq", 100, 5, 9), lift("bp", 70, 8)] }),
    session("2026-11-05", { runs: [run(10, 360, 140)], distanceKm: 10 }),
    session("2026-11-12", { runs: [run(5, 300, 165)], distanceKm: 5 }),
    session("2026-11-24", { kind: "strength", rpe: 6, lifts: [lift("bp", 72.5, 8), lift("dl", 140, 3, 9)] }),
    // Block B: 30 November to 27 December.
    session("2026-12-01", {
      kind: "strength",
      rpe: 7,
      lifts: [lift("sq", 105, 5, 7.5), lift("sq", 110, 3, 8), lift("bp", 70, 8), lift("bp", 60, 15)],
    }),
    session("2026-12-03", { runs: [run(12, 345, 140), run(4, 345, 140)], distanceKm: 16 }),
    session("2026-12-22", { kind: "strength", rpe: 9, lifts: [lift("bp", 70, 8)] }),
    session("2026-12-27", { runs: [run(8, 350, 142)], distanceKm: 8 }),
    // The current block: belongs to neither.
    session("2026-12-29", { kind: "strength", lifts: [lift("sq", 200, 1)] }),
  ];
  const recovery = [
    recoveryDay("2026-11-02", 10),
    recoveryDay("2026-11-10", 14),
    recoveryDay("2026-11-29", null),
    recoveryDay("2026-11-30", 12),
    recoveryDay("2026-12-27", 16),
    recoveryDay("2026-12-28", 21),
  ];
  const a = summariseBlock(windows[11], sessions, recovery, 150);
  const b = summariseBlock(windows[12], sessions, recovery, 150);
  check(
    "summariseBlock: tonnage, distance and strain of the block's own days",
    a.window.start === "2026-11-02" &&
      a.sessions === 4 &&
      a.strengthSets === 5 &&
      a.runs === 2 &&
      a.tonnageKg === 2560 &&
      a.distanceKm === 15 &&
      near(a.avgStrain, 12) &&
      a.strainDays === 2 &&
      near(a.avgSessionRpe, 7) &&
      b.sessions === 4 &&
      b.tonnageKg === 2875 &&
      b.distanceKm === 24 &&
      near(b.avgStrain, 14),
    `A ${a.tonnageKg} kg, ${a.distanceKm} km, strain ${a.avgStrain}, RPE ${a.avgSessionRpe}; B ${b.tonnageKg} kg, ${b.distanceKm} km`,
  );
  check(
    "summariseBlock: one entry for each of the four weeks",
    a.weeks.length === 4 &&
      a.weeks[0].tonnageKg === 1560 &&
      a.weeks[0].distanceKm === 10 &&
      a.weeks[1].distanceKm === 5 &&
      near(a.weeks[1].avgStrain, 14) &&
      a.weeks[2].avgStrain === null &&
      a.weeks[3].tonnageKg === 1000 &&
      b.weeks[3].distanceKm === 8 &&
      near(b.weeks[3].avgStrain, 16),
    a.weeks.map((week) => `${week.tonnageKg}/${week.distanceKm}`).join(", "),
  );
  check(
    "summariseBlock: Zone 2 pace leaves out runs above the ceiling",
    a.zone2 !== null &&
      a.zone2.runs === 1 &&
      near(a.zone2.paceSecPerKm, 360) &&
      near(a.zone2.avgHr, 140) &&
      b.zone2 !== null &&
      b.zone2.runs === 2 &&
      b.zone2.distanceKm === 24 &&
      near(b.zone2.paceSecPerKm, (16 * 345 + 8 * 350) / 24, 0.001) &&
      near(b.zone2.ef, 60_000 / b.zone2.paceSecPerKm / b.zone2.avgHr, 0.0001) &&
      summariseBlock(windows[10], sessions, recovery, 150).zone2 === null,
    `A ${a.zone2?.paceSecPerKm.toFixed(1)}, B ${b.zone2?.paceSecPerKm.toFixed(1)}`,
  );
  const squatA = a.lifts.find((item) => item.exerciseId === "sq");
  const benchB = b.lifts.find((item) => item.exerciseId === "bp");
  check(
    "lift stats: best estimated 1RM, set RPE first, session RPE as the fallback",
    near(squatA?.bestE1rm, 116.667, 0.001) &&
      squatA?.bestSet?.reps === 5 &&
      near(squatA?.avgRpe, 8.5) &&
      squatA?.rpeSource === "set" &&
      near(benchB?.bestE1rm, 70 * (1 + 8 / 30), 0.001) &&
      benchB?.sets === 3 &&
      near(benchB?.avgRpe, 8) &&
      benchB?.rpeSource === "session" &&
      near(benchB?.tonnageKg, 2020),
    `squat A ${squatA?.bestE1rm?.toFixed(1)} RPE ${squatA?.avgRpe}; bench B RPE ${benchB?.avgRpe}`,
  );
  const compared = compareLifts(a, b);
  const squat = compared.lifts.find((item) => item.exerciseId === "sq");
  const bench = compared.lifts.find((item) => item.exerciseId === "bp");
  check(
    "compareLifts: 1RM change against RPE change, shared lifts only",
    compared.lifts.length === 2 &&
      compared.onlyInOne === 1 &&
      compared.lifts[0].exerciseId === "bp" &&
      near(squat?.e1rmChangeKg, 122.5 - 116.667, 0.001) &&
      near(squat?.e1rmChangePercent, 5, 0.01) &&
      near(squat?.rpeChange, -0.75) &&
      squat?.verdict === "stronger_easier" &&
      near(bench?.e1rmChangePercent, -3.448, 0.001) &&
      near(bench?.rpeChange, 1) &&
      bench?.verdict === "weaker_harder",
    `squat ${squat?.e1rmChangePercent?.toFixed(2)}% ${squat?.verdict}; bench ${bench?.e1rmChangePercent?.toFixed(2)}% ${bench?.verdict}`,
  );
  const empty = summariseBlock(windows[5], sessions, recovery, 150);
  check(
    "an empty block, and a block compared with itself",
    empty.sessions === 0 &&
      empty.avgStrain === null &&
      empty.lifts.length === 0 &&
      compareLifts(empty, b).lifts.length === 0 &&
      compareLifts(a, a).lifts.every((item) => item.verdict === "same" && item.e1rmChangeKg === 0),
  );
  check(
    "delta: change and percent of block A",
    delta(2560, 2875)?.change === 315 &&
      near(delta(2560, 2875)?.percent, 12.305, 0.001) &&
      delta(0, 5)?.percent === null &&
      delta(null, 5) === null &&
      delta(5, null) === null,
  );
}

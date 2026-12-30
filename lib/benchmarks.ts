/** Block benchmarks: two 4-week training blocks compared. No React, no network. */
import type { LiftSet, TrainingSession } from "@/lib/data/training";
import { dayNumber, isoDateOfDay } from "@/lib/dates";
import { efficiencySeries, weekStartOf } from "@/lib/performance";
import { mean } from "@/lib/stats";
import type { RecoveryDay } from "@/lib/types";

export const BLOCK_WEEKS = 4;
export const BLOCK_DAYS = BLOCK_WEEKS * 7;
/** Sets above this many reps are too far from a single to estimate a one-rep max. */
export const MAX_E1RM_REPS = 12;
/** A change in estimated one-rep max within this many percent counts as no change. */
const E1RM_FLAT_PERCENT = 1;
/** A change in average RPE within this much counts as the same effort. */
const RPE_FLAT = 0.5;

export type BlockWindow = {
  /** Position in the list, oldest first, starting at 0. */
  index: number;
  start: string;
  /** Last day, inclusive: the Sunday four weeks after `start`. */
  end: string;
  /** True when the block has not finished yet. */
  inProgress: boolean;
  /** Days of the block that have happened, 1 to 28. */
  daysElapsed: number;
};

/**
 * Consecutive Monday-to-Sunday 4-week windows that line up with `anchor` (any
 * day of a week a block starts in), from the first one that begins on or after
 * `earliest` to the one that contains `today`.
 */
export function blockWindows(anchor: string, earliest: string, today: string): BlockWindow[] {
  const origin = dayNumber(weekStartOf(anchor));
  const first = Math.ceil((dayNumber(earliest) - origin) / BLOCK_DAYS);
  const last = Math.floor((dayNumber(today) - origin) / BLOCK_DAYS);
  const windows: BlockWindow[] = [];
  for (let step = first; step <= last; step += 1) {
    const startDay = origin + step * BLOCK_DAYS;
    const endDay = startDay + BLOCK_DAYS - 1;
    const elapsed = Math.min(BLOCK_DAYS, dayNumber(today) - startDay + 1);
    windows.push({
      index: windows.length,
      start: isoDateOfDay(startDay),
      end: isoDateOfDay(endDay),
      inProgress: endDay >= dayNumber(today),
      daysElapsed: elapsed,
    });
  }
  return windows;
}

/** Epley estimate of a one-rep max. Null above 12 reps or without a weight. */
export function estimateOneRepMax(weightKg: number, reps: number): number | null {
  if (!(weightKg > 0) || !(reps >= 1) || reps > MAX_E1RM_REPS) {
    return null;
  }
  return reps === 1 ? weightKg : weightKg * (1 + reps / 30);
}

export type LiftStat = {
  exerciseId: string;
  title: string;
  sets: number;
  tonnageKg: number;
  /** Highest estimated one-rep max of the block. Null when every set was above 12 reps. */
  bestE1rm: number | null;
  /** The set behind `bestE1rm`. */
  bestSet: { weightKg: number; reps: number } | null;
  /** Mean set RPE; when no set has one, the mean RPE of the sessions the lift was in. */
  avgRpe: number | null;
  rpeSource: "set" | "session" | null;
};

export type Zone2Summary = {
  /** Days with a counted run. */
  runs: number;
  distanceKm: number;
  /** Total time divided by total distance. */
  paceSecPerKm: number;
  /** Time-weighted. */
  avgHr: number;
  /** Metres per minute for each heartbeat per minute. */
  ef: number;
};

export type BlockWeek = {
  /** 1 to 4. */
  week: number;
  tonnageKg: number;
  distanceKm: number;
  /** Mean WHOOP day strain. Null when no day of the week has one. */
  avgStrain: number | null;
};

export type BlockSummary = {
  window: BlockWindow;
  sessions: number;
  strengthSets: number;
  runs: number;
  tonnageKg: number;
  distanceKm: number;
  /** Mean WHOOP day strain over the days that have a reading. */
  avgStrain: number | null;
  strainDays: number;
  /** Mean session RPE over the sessions that have one. */
  avgSessionRpe: number | null;
  lifts: LiftStat[];
  zone2: Zone2Summary | null;
  weeks: BlockWeek[];
};

type LiftBucket = {
  title: string;
  sets: LiftSet[];
  sessionRpe: number[];
};

function liftStats(sessions: readonly TrainingSession[]): LiftStat[] {
  const buckets = new Map<string, LiftBucket>();
  for (const session of sessions) {
    const seen = new Set<string>();
    for (const set of session.lifts) {
      let bucket = buckets.get(set.exerciseId);
      if (!bucket) {
        bucket = { title: set.title, sets: [], sessionRpe: [] };
        buckets.set(set.exerciseId, bucket);
      }
      bucket.sets.push(set);
      if (!seen.has(set.exerciseId)) {
        seen.add(set.exerciseId);
        if (session.rpe !== null) {
          bucket.sessionRpe.push(session.rpe);
        }
      }
    }
  }
  return [...buckets.entries()].map(([exerciseId, bucket]) => {
    let bestE1rm: number | null = null;
    let bestSet: LiftStat["bestSet"] = null;
    let tonnageKg = 0;
    for (const set of bucket.sets) {
      tonnageKg += set.weightKg * set.reps;
      const estimate = estimateOneRepMax(set.weightKg, set.reps);
      if (estimate !== null && (bestE1rm === null || estimate > bestE1rm)) {
        bestE1rm = estimate;
        bestSet = { weightKg: set.weightKg, reps: set.reps };
      }
    }
    const setRpe = mean(bucket.sets.map((set) => set.rpe).filter((value): value is number => value !== null));
    const sessionRpe = mean(bucket.sessionRpe);
    return {
      exerciseId,
      title: bucket.title,
      sets: bucket.sets.length,
      tonnageKg,
      bestE1rm,
      bestSet,
      avgRpe: setRpe ?? sessionRpe,
      rpeSource: setRpe !== null ? "set" : sessionRpe !== null ? "session" : null,
    };
  });
}

function zone2Summary(sessions: readonly TrainingSession[], ceiling: number | null): Zone2Summary | null {
  const points = efficiencySeries(sessions, ceiling);
  if (points.length === 0) {
    return null;
  }
  let distance = 0;
  let seconds = 0;
  let beats = 0;
  for (const point of points) {
    const time = point.distanceKm * point.paceSecPerKm;
    distance += point.distanceKm;
    seconds += time;
    beats += point.avgHr * time;
  }
  const pace = seconds / distance;
  const avgHr = beats / seconds;
  return { runs: points.length, distanceKm: distance, paceSecPerKm: pace, avgHr, ef: 60_000 / pace / avgHr };
}

/**
 * Everything the comparison needs for one block. `sessions` and `recovery` may
 * cover more than the block; only days inside the window are used. Runs count
 * towards Zone 2 by the same rule as the Performance page.
 */
export function summariseBlock(
  window: BlockWindow,
  sessions: readonly TrainingSession[],
  recovery: readonly RecoveryDay[],
  zone2CeilingBpm: number | null,
): BlockSummary {
  const inBlock = sessions.filter((session) => session.date >= window.start && session.date <= window.end);
  const startDay = dayNumber(window.start);
  const weeks = Array.from({ length: BLOCK_WEEKS }, (_, index) => ({
    week: index + 1,
    tonnageKg: 0,
    distanceKm: 0,
    strain: [] as number[],
  }));
  const weekOf = (date: string) => weeks[Math.min(BLOCK_WEEKS - 1, Math.floor((dayNumber(date) - startDay) / 7))];

  let tonnageKg = 0;
  let distanceKm = 0;
  let strengthSets = 0;
  let runs = 0;
  for (const session of inBlock) {
    const week = weekOf(session.date);
    for (const set of session.lifts) {
      tonnageKg += set.weightKg * set.reps;
      week.tonnageKg += set.weightKg * set.reps;
      strengthSets += 1;
    }
    distanceKm += session.distanceKm;
    week.distanceKm += session.distanceKm;
    if (session.runs.length > 0) {
      runs += 1;
    }
  }

  const strain: number[] = [];
  for (const day of recovery) {
    if (day.date >= window.start && day.date <= window.end && day.strain !== null) {
      strain.push(day.strain);
      weekOf(day.date).strain.push(day.strain);
    }
  }

  return {
    window,
    sessions: inBlock.length,
    strengthSets,
    runs,
    tonnageKg,
    distanceKm,
    avgStrain: mean(strain),
    strainDays: strain.length,
    avgSessionRpe: mean(inBlock.map((session) => session.rpe).filter((value): value is number => value !== null)),
    lifts: liftStats(inBlock),
    zone2: zone2Summary(inBlock, zone2CeilingBpm),
    weeks: weeks.map((week) => ({
      week: week.week,
      tonnageKg: week.tonnageKg,
      distanceKm: week.distanceKm,
      avgStrain: mean(week.strain),
    })),
  };
}

export type LiftVerdict =
  | "stronger_easier"
  | "stronger_harder"
  | "stronger"
  | "same_easier"
  | "same_harder"
  | "same"
  | "weaker_harder"
  | "weaker";

export const LIFT_VERDICT: Record<LiftVerdict, { label: string; tone: "primary" | "caution" | "danger" | "neutral" }> = {
  stronger_easier: { label: "Stronger at the same or lower effort", tone: "primary" },
  stronger_harder: { label: "Stronger, at higher effort", tone: "caution" },
  stronger: { label: "Stronger", tone: "primary" },
  same_easier: { label: "Same strength at lower effort", tone: "primary" },
  same_harder: { label: "Same strength at higher effort", tone: "caution" },
  same: { label: "No real change", tone: "neutral" },
  weaker_harder: { label: "Weaker at higher effort", tone: "danger" },
  weaker: { label: "Lower estimate", tone: "caution" },
};

export type LiftComparison = {
  exerciseId: string;
  title: string;
  a: LiftStat;
  b: LiftStat;
  /** Block B minus block A, kg. Null when either block has no estimate. */
  e1rmChangeKg: number | null;
  e1rmChangePercent: number | null;
  /** Block B minus block A. Null when either block has no RPE. */
  rpeChange: number | null;
  verdict: LiftVerdict | null;
};

function verdictOf(percent: number | null, rpeChange: number | null): LiftVerdict | null {
  if (percent === null) {
    return null;
  }
  const effort = rpeChange === null ? "unknown" : rpeChange >= RPE_FLAT ? "harder" : rpeChange <= -RPE_FLAT ? "easier" : "same";
  if (percent >= E1RM_FLAT_PERCENT) {
    return effort === "harder" ? "stronger_harder" : effort === "unknown" ? "stronger" : "stronger_easier";
  }
  if (percent <= -E1RM_FLAT_PERCENT) {
    return effort === "harder" ? "weaker_harder" : "weaker";
  }
  return effort === "harder" ? "same_harder" : effort === "easier" ? "same_easier" : "same";
}

/**
 * Lifts logged in both blocks, most sets first. `onlyInOne` counts the lifts
 * that appear in just one of the two blocks and so cannot be compared.
 */
export function compareLifts(a: BlockSummary, b: BlockSummary): { lifts: LiftComparison[]; onlyInOne: number } {
  const inA = new Map(a.lifts.map((lift) => [lift.exerciseId, lift]));
  const lifts: LiftComparison[] = [];
  let shared = 0;
  for (const liftB of b.lifts) {
    const liftA = inA.get(liftB.exerciseId);
    if (!liftA) {
      continue;
    }
    shared += 1;
    const change = liftA.bestE1rm !== null && liftB.bestE1rm !== null ? liftB.bestE1rm - liftA.bestE1rm : null;
    const percent = change !== null && liftA.bestE1rm ? (change / liftA.bestE1rm) * 100 : null;
    const rpeChange = liftA.avgRpe !== null && liftB.avgRpe !== null ? liftB.avgRpe - liftA.avgRpe : null;
    lifts.push({
      exerciseId: liftB.exerciseId,
      title: liftB.title,
      a: liftA,
      b: liftB,
      e1rmChangeKg: change,
      e1rmChangePercent: percent,
      rpeChange,
      verdict: verdictOf(percent, rpeChange),
    });
  }
  lifts.sort((left, right) => right.a.sets + right.b.sets - (left.a.sets + left.b.sets) || left.title.localeCompare(right.title));
  return { lifts, onlyInOne: a.lifts.length + b.lifts.length - 2 * shared };
}

export type Delta = {
  /** Block B minus block A. */
  change: number;
  /** The change as a percentage of block A. Null when block A is zero. */
  percent: number | null;
};

export function delta(a: number | null, b: number | null): Delta | null {
  if (a === null || b === null) {
    return null;
  }
  return { change: b - a, percent: a !== 0 ? ((b - a) / Math.abs(a)) * 100 : null };
}

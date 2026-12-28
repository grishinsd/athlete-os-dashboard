import type { AthleteProfile, TrainingSession } from "@/lib/data/training";
import { addDays, dayNumber, isoDateOfDay } from "@/lib/dates";
import { linearFit, mean, type LinearFit } from "@/lib/stats";
import type { RecoveryDay, WorkoutType } from "@/lib/types";

/** Day strain above this counts as a hard day on the workout cost chart. */
export const HARD_STRAIN = 14;

export type DayKind = WorkoutType | "none";

export type CostPoint = {
  /** The training day. */
  date: string;
  strain: number;
  /** Mean HRV of the 7 days ending on the training day. */
  baselineHrv: number;
  /** HRV the morning after. */
  nextHrv: number;
  /** Positive when next-morning HRV fell below the 7-day mean, in percent. */
  dropPercent: number;
  /** What was logged that day. "none" means no session was logged. */
  kind: DayKind;
};

/** The kind of the day's training: hybrid when both a run and strength were logged. */
function kindOfDay(sessions: readonly TrainingSession[]): DayKind {
  if (sessions.length === 0) {
    return "none";
  }
  const kinds = new Set(sessions.map((session) => session.kind));
  if (kinds.has("hybrid") || (kinds.has("run") && kinds.has("strength"))) {
    return "hybrid";
  }
  return kinds.has("run") ? "run" : "strength";
}

/**
 * One point per day that has WHOOP strain, a 7-day HRV mean (3 or more
 * readings) and an HRV reading the next morning.
 */
export function workoutCost(recovery: readonly RecoveryDay[], sessions: readonly TrainingSession[]): CostPoint[] {
  const hrv = new Map<string, number>();
  for (const day of recovery) {
    if (day.hrvRmssd !== null) {
      hrv.set(day.date, day.hrvRmssd);
    }
  }
  const byDate = new Map<string, TrainingSession[]>();
  for (const session of sessions) {
    const list = byDate.get(session.date);
    if (list) {
      list.push(session);
    } else {
      byDate.set(session.date, [session]);
    }
  }
  const points: CostPoint[] = [];
  for (const day of recovery) {
    if (day.strain === null) {
      continue;
    }
    const next = hrv.get(addDays(day.date, 1));
    if (next === undefined) {
      continue;
    }
    const week: number[] = [];
    for (let back = 0; back < 7; back += 1) {
      const value = hrv.get(addDays(day.date, -back));
      if (value !== undefined) {
        week.push(value);
      }
    }
    const baseline = mean(week);
    if (baseline === null || week.length < 3 || baseline <= 0) {
      continue;
    }
    points.push({
      date: day.date,
      strain: day.strain,
      baselineHrv: baseline,
      nextHrv: next,
      dropPercent: ((baseline - next) / baseline) * 100,
      kind: kindOfDay(byDate.get(day.date) ?? []),
    });
  }
  return points;
}

export function costTrend(points: readonly CostPoint[]): LinearFit | null {
  return linearFit(
    points.map((point) => ({ x: point.strain, y: point.dropPercent })),
    5,
  );
}

export type Zone2Ceiling = {
  /** Highest average heart rate that still counts as Zone 2. Null when nothing is set. */
  bpm: number | null;
  source: "zones" | "threshold" | "max" | "none";
};

/** Top of Zone 2 from the athlete's zones, else 89% of threshold HR, else 78% of maximum HR. */
export function zone2Ceiling(profile: AthleteProfile): Zone2Ceiling {
  if (profile.hrZones && profile.hrZones.length >= 2) {
    return { bpm: profile.hrZones[1], source: "zones" };
  }
  if (profile.thresholdHr) {
    return { bpm: Math.round(profile.thresholdHr * 0.89), source: "threshold" };
  }
  if (profile.maxHr) {
    return { bpm: Math.round(profile.maxHr * 0.78), source: "max" };
  }
  return { bpm: null, source: "none" };
}

export type EfPoint = {
  date: string;
  /** Whole days since 1970-01-01, for a time axis. */
  day: number;
  /** Metres per minute for each heartbeat per minute. */
  ef: number;
  paceSecPerKm: number;
  avgHr: number;
  distanceKm: number;
  /** Mean EF of the runs in the 28 days ending on this run. Null with fewer than 3 runs. */
  trend: number | null;
};

/** Runs shorter than this are warm-ups or strides, not steady aerobic runs. */
const MIN_EF_DISTANCE_KM = 2;
const EF_TREND_DAYS = 28;

/**
 * Aerobic efficiency of steady easy runs: speed divided by average heart rate.
 * A run counts when its average heart rate is at or under the Zone 2 ceiling;
 * without a ceiling every run counts. Several runs on one day are combined,
 * weighted by distance.
 */
export function efficiencySeries(sessions: readonly TrainingSession[], ceiling: number | null): EfPoint[] {
  const byDate = new Map<string, { distance: number; seconds: number; beats: number }>();
  for (const session of sessions) {
    for (const run of session.runs) {
      if (
        run.paceSecPerKm === null ||
        run.avgHr === null ||
        run.avgHr < 60 ||
        run.distanceKm < MIN_EF_DISTANCE_KM ||
        run.paceSecPerKm < 150 ||
        run.paceSecPerKm > 900
      ) {
        continue;
      }
      if (ceiling !== null && run.avgHr > ceiling) {
        continue;
      }
      const seconds = run.distanceKm * run.paceSecPerKm;
      const day = byDate.get(session.date) ?? { distance: 0, seconds: 0, beats: 0 };
      day.distance += run.distanceKm;
      day.seconds += seconds;
      // Time-weighted heart rate.
      day.beats += run.avgHr * seconds;
      byDate.set(session.date, day);
    }
  }
  const points = [...byDate.entries()]
    .sort(([left], [right]) => (left < right ? -1 : 1))
    .map(([date, day]) => {
      const pace = day.seconds / day.distance;
      const avgHr = day.beats / day.seconds;
      return {
        date,
        day: dayNumber(date),
        ef: 60_000 / pace / avgHr,
        paceSecPerKm: pace,
        avgHr,
        distanceKm: day.distance,
        trend: null as number | null,
      };
    });
  for (const point of points) {
    const window = points.filter((other) => other.day <= point.day && other.day > point.day - EF_TREND_DAYS);
    point.trend = window.length >= 3 ? mean(window.map((other) => other.ef)) : null;
  }
  return points;
}

export type WeekVolume = {
  /** Monday of the week. */
  weekStart: string;
  distanceKm: number;
  runs: number;
  /** Metres climbed in the week. Null when no run of the week has elevation. */
  vertM: number | null;
  /** Metres climbed from the first shown week up to and including this one. */
  cumulativeVertM: number;
  /** True for the current, unfinished week. */
  partial: boolean;
};

/** Monday of the week that contains `isoDate`. */
export function weekStartOf(isoDate: string): string {
  const day = dayNumber(isoDate);
  // 1970-01-01 was a Thursday.
  const weekday = (((day + 3) % 7) + 7) % 7;
  return isoDateOfDay(day - weekday);
}

/** Running distance and climb per Monday week from `from` to `to`, empty weeks included. */
export function weeklyVolume(sessions: readonly TrainingSession[], from: string, to: string): WeekVolume[] {
  const weeks = new Map<string, WeekVolume>();
  const last = weekStartOf(to);
  for (let start = weekStartOf(from); start <= last; start = addDays(start, 7)) {
    weeks.set(start, { weekStart: start, distanceKm: 0, runs: 0, vertM: null, cumulativeVertM: 0, partial: false });
  }
  for (const session of sessions) {
    const week = weeks.get(weekStartOf(session.date));
    if (!week || session.runs.length === 0) {
      continue;
    }
    week.runs += 1;
    for (const run of session.runs) {
      week.distanceKm += run.distanceKm;
      if (run.elevationGainM !== null) {
        week.vertM = (week.vertM ?? 0) + run.elevationGainM;
      }
    }
  }
  const ordered = [...weeks.values()];
  let total = 0;
  for (const week of ordered) {
    total += week.vertM ?? 0;
    week.cumulativeVertM = total;
    week.partial = week.weekStart === last && addDays(week.weekStart, 6) > to;
  }
  return ordered;
}

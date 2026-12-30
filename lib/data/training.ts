import type { SupabaseClient } from "@supabase/supabase-js";

import { addDays, localIsoDate } from "@/lib/dates";
import { isMissingSchema, toDataError } from "@/lib/errors";
import type { Db } from "@/lib/supabase";
import type { ExerciseCategory, WorkoutType } from "@/lib/types";

const TRAINING_FAILED = "Could not load your training sessions. Try again.";
const PROFILE_FAILED = "Could not load your profile. Try again.";

const PAGE_SIZE = 500;
/** Safety stop for the paging loop: 20 pages is 10,000 sessions. */
const MAX_PAGES = 20;

const LOG_COLUMNS =
  "id, completed_at, duration_minutes, perceived_exertion_rpe, external_id, is_sample, planned_workouts(workout_type), exercise_logs(id, exercise_id, weight_kg, reps_completed, rpe, distance_km, avg_pace, avg_hr, exercises(title, category))";

type Embedded<T> = T | T[] | null;

type SetRow = {
  id: string;
  exercise_id: string;
  weight_kg: number | null;
  reps_completed: number | null;
  rpe: number | null;
  distance_km: number | null;
  avg_pace: number | null;
  avg_hr: number | null;
  exercises: Embedded<{ title: string; category: ExerciseCategory }>;
};

type LogRow = {
  id: string;
  completed_at: string;
  duration_minutes: number | null;
  perceived_exertion_rpe: number | null;
  external_id: string | null;
  is_sample: boolean;
  planned_workouts: Embedded<{ workout_type: WorkoutType }>;
  exercise_logs: SetRow[] | null;
};

export type RunSegment = {
  distanceKm: number;
  /** Seconds per kilometre. */
  paceSecPerKm: number | null;
  avgHr: number | null;
  /** Moving time worked out from distance and pace. */
  minutes: number | null;
  /** Metres climbed. Null unless the optional elevation column exists and is filled. */
  elevationGainM: number | null;
};

/** One logged strength set that has both a weight and a rep count. */
export type LiftSet = {
  exerciseId: string;
  title: string;
  weightKg: number;
  reps: number;
  /** Set RPE, 1-10, when the athlete logged one. */
  rpe: number | null;
};

export type TrainingSession = {
  id: string;
  /** The athlete's local calendar day of `completedAt`. */
  date: string;
  completedAt: string;
  kind: WorkoutType;
  durationMinutes: number | null;
  rpe: number | null;
  isSample: boolean;
  isImported: boolean;
  distanceKm: number;
  runs: RunSegment[];
  /** Minutes of strength work: the whole session, less the run time of a hybrid session. */
  strengthMinutes: number;
  /** Weighted strength sets. Bodyweight sets have no weight and are left out. */
  lifts: LiftSet[];
};

export type AthleteProfile = {
  maxHr: number | null;
  thresholdHr: number | null;
  /** Upper bound of each running heart-rate zone in bpm, lowest zone first. */
  hrZones: number[] | null;
};

export type TrainingData = {
  sessions: TrainingSession[];
  profile: AthleteProfile;
  /** False when the database has no elevation column, so vert cannot be shown. */
  hasElevationColumn: boolean;
  /** True when only sample sessions exist, so they are shown instead of real ones. */
  sampleOnly: boolean;
  from: string;
  to: string;
};

function one<T>(value: Embedded<T> | undefined): T | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value ?? null;
}

/** The instant a local calendar day starts, as an ISO timestamp. */
function startOfLocalDay(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year, month - 1, day).toISOString();
}

function toSession(row: LogRow, elevation: Map<string, number>): TrainingSession {
  const sets = row.exercise_logs ?? [];
  const runs: RunSegment[] = [];
  const lifts: LiftSet[] = [];
  let hasStrength = false;
  let hasRunning = false;
  let distanceKm = 0;
  let runMinutes = 0;
  for (const set of sets) {
    const category = one(set.exercises)?.category ?? (set.distance_km !== null ? "running" : "strength");
    if (category === "running") {
      hasRunning = true;
    } else {
      hasStrength = true;
      const weight = set.weight_kg === null || set.weight_kg === undefined ? 0 : Number(set.weight_kg);
      const reps = set.reps_completed === null || set.reps_completed === undefined ? 0 : Number(set.reps_completed);
      if (weight > 0 && reps > 0) {
        lifts.push({
          exerciseId: set.exercise_id ?? one(set.exercises)?.title ?? "exercise",
          title: one(set.exercises)?.title ?? "Exercise",
          weightKg: weight,
          reps,
          rpe: set.rpe === null || set.rpe === undefined ? null : Number(set.rpe),
        });
      }
    }
    const distance = set.distance_km === null ? 0 : Number(set.distance_km);
    if (distance > 0) {
      const pace = set.avg_pace === null ? null : Number(set.avg_pace);
      const minutes = pace !== null && pace > 0 ? (distance * pace) / 60 : null;
      distanceKm += distance;
      runMinutes += minutes ?? 0;
      runs.push({
        distanceKm: distance,
        paceSecPerKm: pace !== null && pace > 0 ? pace : null,
        avgHr: set.avg_hr === null ? null : Number(set.avg_hr),
        minutes,
        elevationGainM: elevation.get(set.id) ?? null,
      });
    }
  }
  const planned = one(row.planned_workouts);
  const inferred: WorkoutType =
    hasStrength && hasRunning ? "hybrid" : hasRunning ? "run" : hasStrength ? "strength" : row.external_id !== null ? "run" : "strength";
  const kind = planned?.workout_type ?? inferred;
  const duration = row.duration_minutes === null ? null : Number(row.duration_minutes);
  // A lone run without a stored pace still has its session duration.
  if (kind === "run" && runs.length === 1 && runs[0].minutes === null && duration !== null) {
    runs[0].minutes = duration;
  }
  const strengthMinutes =
    duration === null ? 0 : kind === "strength" ? duration : kind === "hybrid" ? Math.max(0, duration - runMinutes) : 0;
  return {
    id: row.id,
    date: localIsoDate(new Date(row.completed_at)),
    completedAt: row.completed_at,
    kind,
    durationMinutes: duration,
    rpe: row.perceived_exertion_rpe,
    isSample: row.is_sample,
    isImported: row.external_id !== null,
    distanceKm,
    runs,
    strengthMinutes,
    lifts,
  };
}

const ELEVATION_FLAG = "athlete-os:elevation-column";

function elevationKnownMissing(): boolean {
  try {
    return typeof window !== "undefined" && window.sessionStorage.getItem(ELEVATION_FLAG) === "missing";
  } catch {
    return false;
  }
}

function rememberElevationMissing(): void {
  try {
    window.sessionStorage.setItem(ELEVATION_FLAG, "missing");
  } catch {
    // Private mode: the check simply runs again next time.
  }
}

/**
 * Metres climbed per exercise log, from the optional `exercise_logs.elevation_gain_m`
 * column. The mobile app does not create or fill that column today, so its absence
 * is expected: it is remembered for the browser session and vert is reported as
 * unavailable rather than as an error.
 */
async function getElevation(db: Db, since: string): Promise<{ available: boolean; byLog: Map<string, number> }> {
  const byLog = new Map<string, number>();
  if (elevationKnownMissing()) {
    return { available: false, byLog };
  }
  // The column is not part of the typed schema, so this one query goes through the untyped client.
  const untyped = db as unknown as SupabaseClient;
  const { data, error } = await untyped
    .from("exercise_logs")
    .select("id, elevation_gain_m, workout_logs!inner(completed_at)")
    .not("elevation_gain_m", "is", null)
    .gte("workout_logs.completed_at", since)
    .limit(5000);
  if (error) {
    if (isMissingSchema(error)) {
      rememberElevationMissing();
      return { available: false, byLog };
    }
    throw toDataError(error, TRAINING_FAILED);
  }
  for (const row of (data ?? []) as unknown as { id: string; elevation_gain_m: number | null }[]) {
    if (row.elevation_gain_m !== null) {
      byLog.set(row.id, Number(row.elevation_gain_m));
    }
  }
  return { available: true, byLog };
}

async function getProfile(db: Db, athleteId: string): Promise<AthleteProfile> {
  const { data, error } = await db
    .from("profiles")
    .select("max_hr, threshold_hr, hr_zones")
    .eq("id", athleteId)
    .maybeSingle();
  if (error) {
    throw toDataError(error, PROFILE_FAILED);
  }
  const zones = Array.isArray(data?.hr_zones)
    ? data.hr_zones.map(Number).filter((value) => Number.isFinite(value) && value > 0)
    : [];
  return {
    maxHr: data?.max_hr ?? null,
    thresholdHr: data?.threshold_hr ?? null,
    hrZones: zones.length > 0 ? zones : null,
  };
}

async function getLogs(db: Db, since: string): Promise<LogRow[]> {
  const rows: LogRow[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await db
      .from("workout_logs")
      .select(LOG_COLUMNS)
      .gte("completed_at", since)
      .order("completed_at", { ascending: true })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (error) {
      throw toDataError(error, TRAINING_FAILED);
    }
    const batch = (data ?? []) as unknown as LogRow[];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) {
      break;
    }
  }
  return rows;
}

/**
 * Logged sessions of the last `days` calendar days with their runs, plus the
 * athlete's heart-rate settings. Row level security limits every query to the
 * signed-in athlete. Sample sessions are left out unless they are all there is.
 */
export async function getTraining(
  db: Db,
  athleteId: string,
  days: number,
  today: string = localIsoDate(),
): Promise<TrainingData> {
  const from = addDays(today, -(days - 1));
  const since = startOfLocalDay(from);
  const [rows, profile, elevation] = await Promise.all([
    getLogs(db, since),
    getProfile(db, athleteId),
    getElevation(db, since),
  ]);
  const all = rows.map((row) => toSession(row, elevation.byLog)).filter((session) => session.date <= today);
  const real = all.filter((session) => !session.isSample);
  return {
    sessions: real.length > 0 ? real : all,
    profile,
    hasElevationColumn: elevation.available,
    sampleOnly: real.length === 0 && all.length > 0,
    from,
    to: today,
  };
}

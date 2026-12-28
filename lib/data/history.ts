import { isMissingSchema, toDataError } from "@/lib/errors";
import type { Db } from "@/lib/supabase";
import type {
  ExerciseCategory,
  HistoryPage,
  LoggedExercise,
  LoggedMetcon,
  LoggedSession,
  WorkoutType,
} from "@/lib/types";

const HISTORY_FAILED = "Could not load your workout history. Try again.";

export const HISTORY_PAGE_SIZE = 20;

const LOG_COLUMNS =
  "id, completed_at, duration_minutes, perceived_exertion_rpe, notes, external_id, is_sample, planned_workouts(title, workout_type, day_number), exercise_logs(id, exercise_id, set_number, weight_kg, reps_completed, distance_km, avg_pace, avg_hr, rpe, exercises(title, category))";

type Embedded<T> = T | T[] | null;

type SetRow = {
  id: string;
  exercise_id: string;
  set_number: number;
  weight_kg: number | null;
  reps_completed: number | null;
  distance_km: number | null;
  avg_pace: number | null;
  avg_hr: number | null;
  rpe: number | null;
  exercises: Embedded<{ title: string; category: ExerciseCategory }>;
};

type LogRow = {
  id: string;
  completed_at: string;
  duration_minutes: number | null;
  perceived_exertion_rpe: number | null;
  notes: string | null;
  external_id: string | null;
  is_sample: boolean;
  planned_workouts: Embedded<{ title: string; workout_type: WorkoutType; day_number: number }>;
  exercise_logs: SetRow[] | null;
};

export type SessionExtras = {
  /** Movement notes keyed by `${workoutLogId}:${exerciseId}`. */
  notes: Map<string, string>;
  /** Metcon results keyed by workout log id. */
  metcons: Map<string, LoggedMetcon[]>;
};

export type HistoryQuery = {
  /** Zero-based index of the first session, newest first. */
  offset?: number;
  limit?: number;
  /** False leaves sample sessions out. */
  includeSample?: boolean;
};

function one<T>(value: Embedded<T> | undefined): T | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value ?? null;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function toSession(row: LogRow, extras: SessionExtras): LoggedSession {
  const planned = one(row.planned_workouts);
  const sets = (row.exercise_logs ?? []).slice().sort((left, right) => left.set_number - right.set_number);

  const exercises: LoggedExercise[] = [];
  const byExercise = new Map<string, LoggedExercise>();
  let volumeKg = 0;
  let distanceKm = 0;
  let rpeSum = 0;
  let rpeCount = 0;
  for (const set of sets) {
    const meta = one(set.exercises);
    let exercise = byExercise.get(set.exercise_id);
    if (!exercise) {
      exercise = {
        exerciseId: set.exercise_id,
        title: meta?.title ?? "Exercise",
        category: meta?.category ?? (set.distance_km !== null ? "running" : "strength"),
        sets: [],
        note: extras.notes.get(`${row.id}:${set.exercise_id}`) ?? null,
      };
      byExercise.set(set.exercise_id, exercise);
      exercises.push(exercise);
    }
    exercise.sets.push({
      id: set.id,
      setNumber: set.set_number,
      weightKg: set.weight_kg,
      reps: set.reps_completed,
      distanceKm: set.distance_km,
      avgPace: set.avg_pace,
      avgHr: set.avg_hr,
      rpe: set.rpe,
    });
    if (set.weight_kg !== null && set.reps_completed !== null) {
      volumeKg += Number(set.weight_kg) * set.reps_completed;
    }
    if (set.distance_km !== null) {
      distanceKm += Number(set.distance_km);
    }
    if (set.rpe !== null) {
      rpeSum += Number(set.rpe);
      rpeCount += 1;
    }
  }

  const hasStrength = exercises.some((exercise) => exercise.category === "strength");
  const hasRunning = exercises.some((exercise) => exercise.category === "running");
  // Imports are runs; a log with no sets and no plan says nothing else about its kind.
  const inferred: WorkoutType =
    hasStrength && hasRunning ? "hybrid" : hasRunning ? "run" : hasStrength ? "strength" : row.external_id !== null ? "run" : "strength";
  const isImported = row.external_id !== null;

  return {
    id: row.id,
    completedAt: row.completed_at,
    title: planned?.title ?? (isImported ? "Imported activity" : "Unplanned session"),
    kind: planned?.workout_type ?? inferred,
    durationMinutes: row.duration_minutes,
    rpe: row.perceived_exertion_rpe,
    avgSetRpe: rpeCount > 0 ? round(rpeSum / rpeCount, 1) : null,
    notes: row.notes,
    isSample: row.is_sample,
    isImported,
    volumeKg: Math.round(volumeKg),
    distanceKm: round(distanceKm, 2),
    setCount: sets.length,
    exercises,
    metcons: extras.metcons.get(row.id) ?? [],
  };
}

/** Flags set once a part of the newer schema turns out to be missing, so it is not asked for again. */
const unavailable = { setNotes: false, metcons: false };

/**
 * Movement notes and metcon results for the given logs. Both arrive with the
 * mobile app's workout-logger migration; until it is applied to the project the
 * columns do not exist and this returns empty maps.
 */
export async function getSessionExtras(db: Db, logIds: readonly string[]): Promise<SessionExtras> {
  const extras: SessionExtras = { notes: new Map(), metcons: new Map() };
  if (logIds.length === 0) {
    return extras;
  }

  if (!unavailable.setNotes) {
    const { data, error } = await db
      .from("exercise_logs")
      .select("workout_log_id, exercise_id, set_number, notes")
      .in("workout_log_id", logIds as string[])
      .not("notes", "is", null)
      .order("set_number", { ascending: true });
    if (error) {
      if (isMissingSchema(error)) {
        unavailable.setNotes = true;
      }
    } else {
      for (const row of data ?? []) {
        const key = `${row.workout_log_id}:${row.exercise_id}`;
        if (row.notes && !extras.notes.has(key)) {
          extras.notes.set(key, row.notes);
        }
      }
    }
  }

  if (!unavailable.metcons) {
    const { data, error } = await db
      .from("metcon_logs")
      .select(
        "id, workout_log_id, position, title, format, scaling, rounds_completed, rounds_total, extra_reps, time_seconds, time_cap_exceeded",
      )
      .in("workout_log_id", logIds as string[])
      .order("position", { ascending: true });
    if (error) {
      if (isMissingSchema(error)) {
        unavailable.metcons = true;
      }
    } else {
      for (const row of data ?? []) {
        const list = extras.metcons.get(row.workout_log_id) ?? [];
        list.push({
          id: row.id,
          title: row.title,
          format: row.format,
          scaling: row.scaling,
          roundsCompleted: row.rounds_completed,
          roundsTotal: row.rounds_total,
          extraReps: row.extra_reps,
          timeSeconds: row.time_seconds,
          timeCapExceeded: row.time_cap_exceeded,
        });
        extras.metcons.set(row.workout_log_id, list);
      }
    }
  }

  return extras;
}

/**
 * One page of logged sessions, newest first, each with its sets grouped by
 * movement. Row level security limits them to the signed-in athlete.
 */
export async function getWorkoutHistory(db: Db, query: HistoryQuery = {}): Promise<HistoryPage> {
  const offset = Math.max(0, query.offset ?? 0);
  const limit = Math.max(1, query.limit ?? HISTORY_PAGE_SIZE);

  let request = db.from("workout_logs").select(LOG_COLUMNS);
  if (query.includeSample === false) {
    request = request.eq("is_sample", false);
  }
  // One extra row tells whether another page exists.
  const { data, error } = await request
    .order("completed_at", { ascending: false })
    .order("id", { ascending: true })
    .range(offset, offset + limit);
  if (error) {
    throw toDataError(error, HISTORY_FAILED);
  }
  const rows = (data ?? []) as unknown as LogRow[];
  const page = rows.slice(0, limit);
  const extras = await getSessionExtras(
    db,
    page.map((row) => row.id),
  );
  return { sessions: page.map((row) => toSession(row, extras)), hasMore: rows.length > limit };
}

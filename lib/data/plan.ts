import { dayNumber as epochDay, localIsoDate } from "@/lib/dates";
import { toDataError } from "@/lib/errors";
import type { Db } from "@/lib/supabase";
import type { ActivePlan, ExerciseCategory, PlannedMovement, TodaySession, WorkoutType } from "@/lib/types";

const PLAN_FAILED = "Could not load your training plan. Try again.";
const SESSION_FAILED = "Could not load today's session. Try again.";

const SESSION_COLUMNS =
  "id, day_number, title, workout_type, notes, planned_exercises(position, sets, target_reps, target_reps_max, target_rpe, target_rpe_max, target_distance_km, target_hr_zone, target_duration_minutes, target_duration_minutes_max, target_weight_kg, notes, exercises(title, category))";

type PrescriptionRow = {
  position: number;
  sets: number | null;
  target_reps: number | null;
  target_reps_max: number | null;
  target_rpe: number | null;
  target_rpe_max: number | null;
  target_distance_km: number | null;
  target_hr_zone: number | null;
  target_duration_minutes: number | null;
  target_duration_minutes_max: number | null;
  target_weight_kg: number | null;
  notes: string | null;
  exercises: { title: string; category: ExerciseCategory } | { title: string; category: ExerciseCategory }[] | null;
};

type SessionRow = {
  id: string;
  day_number: number;
  title: string;
  workout_type: WorkoutType;
  notes: string | null;
  planned_exercises: PrescriptionRow[] | null;
};

export type PlannedSession = {
  id: string;
  dayNumber: number;
  title: string;
  workoutType: WorkoutType;
  notes: string | null;
  movements: PlannedMovement[];
};

function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value ?? null;
}

/** The signed-in athlete's active plan, or null when they have none. */
export async function getActivePlan(db: Db): Promise<ActivePlan | null> {
  const { data, error } = await db
    .from("workout_plans")
    .select("id, title, weeks_count, starts_on")
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) {
    throw toDataError(error, PLAN_FAILED);
  }
  const row = data?.[0];
  return row ? { id: row.id, title: row.title, weeksCount: row.weeks_count, startsOn: row.starts_on } : null;
}

/**
 * The plan day (1-based) for a date, or null once the plan is finished. Before
 * the start date the plan's first week is shown by weekday, as in the mobile app.
 */
export function planDayForDate(startsOn: string, date: string, weeksCount: number): number | null {
  const diffDays = epochDay(date) - epochDay(startsOn);
  if (diffDays < 0) {
    return (((diffDays % 7) + 7) % 7) + 1;
  }
  return diffDays < weeksCount * 7 ? diffDays + 1 : null;
}

/** The planned workouts on one day of a plan, each with its movements in order. */
export async function getPlannedSessions(db: Db, planId: string, planDay: number): Promise<PlannedSession[]> {
  const { data, error } = await db
    .from("planned_workouts")
    .select(SESSION_COLUMNS)
    .eq("plan_id", planId)
    .eq("day_number", planDay);
  if (error) {
    throw toDataError(error, SESSION_FAILED);
  }
  const rows = (data ?? []) as unknown as SessionRow[];
  return rows.map((row) => ({
    id: row.id,
    dayNumber: row.day_number,
    title: row.title,
    workoutType: row.workout_type,
    notes: row.notes,
    movements: (row.planned_exercises ?? [])
      .slice()
      .sort((left, right) => left.position - right.position)
      .map((entry) => {
        const exercise = one(entry.exercises);
        return {
          position: entry.position,
          title: exercise?.title ?? "Exercise",
          category: exercise?.category ?? "strength",
          sets: entry.sets,
          targetReps: entry.target_reps,
          targetRepsMax: entry.target_reps_max,
          targetRpe: entry.target_rpe,
          targetRpeMax: entry.target_rpe_max,
          targetDistanceKm: entry.target_distance_km,
          targetHrZone: entry.target_hr_zone,
          targetDurationMinutes: entry.target_duration_minutes,
          targetDurationMinutesMax: entry.target_duration_minutes_max,
          targetWeightKg: entry.target_weight_kg,
          notes: entry.notes,
        };
      }),
  }));
}

/** When a log for the planned workout was saved on the local day `today`, its completion time. */
export async function getCompletionOn(db: Db, plannedWorkoutId: string, today: string): Promise<string | null> {
  const from = new Date(`${today}T00:00:00`);
  const to = new Date(from.getTime());
  to.setDate(to.getDate() + 1);
  const { data, error } = await db
    .from("workout_logs")
    .select("completed_at")
    .eq("planned_workout_id", plannedWorkoutId)
    .gte("completed_at", from.toISOString())
    .lt("completed_at", to.toISOString())
    .order("completed_at", { ascending: false })
    .limit(1);
  if (error) {
    throw toDataError(error, SESSION_FAILED);
  }
  return data?.[0]?.completed_at ?? null;
}

/** Today's session from the active plan. A day without movements is a rest day. */
export async function getTodaySession(db: Db, today: string = localIsoDate()): Promise<TodaySession> {
  const plan = await getActivePlan(db);
  if (!plan) {
    return { kind: "no_plan" };
  }
  const planDay = planDayForDate(plan.startsOn, today, plan.weeksCount);
  if (planDay === null) {
    return { kind: "complete", plan };
  }
  const week = Math.floor((planDay - 1) / 7) + 1;
  const sessions = await getPlannedSessions(db, plan.id, planDay);
  const training = sessions.find((session) => session.movements.length > 0);
  if (!training) {
    return { kind: "rest", plan, week, dayNumber: planDay, title: sessions[0]?.title ?? "Rest day" };
  }
  const completedAt = await getCompletionOn(db, training.id, today);
  return {
    kind: "session",
    plan,
    week,
    dayNumber: planDay,
    plannedWorkoutId: training.id,
    title: training.title,
    workoutType: training.workoutType,
    notes: training.notes,
    movements: training.movements,
    completedAt,
  };
}

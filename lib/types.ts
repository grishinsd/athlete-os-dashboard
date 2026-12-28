/**
 * Database types for the public tables the dashboard reads, in the layout
 * `createClient<Database>()` expects. Mirrors `src/types/database.ts` in the
 * Athlete OS mobile app; keep both in step with the Supabase migrations.
 *
 * Wire formats: `uuid`, `date` (YYYY-MM-DD) and `timestamptz` (ISO 8601) arrive
 * as strings; `smallint`, `integer` and `numeric` arrive as numbers.
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type ExerciseCategory = "strength" | "running";
export type WorkoutType = "strength" | "run" | "hybrid";

type Table<Row, Relationships = []> = {
  Row: Row;
  Insert: Partial<Row>;
  Update: Partial<Row>;
  Relationships: Relationships;
};

type ProfileRow = {
  id: string;
  full_name: string | null;
  max_hr: number | null;
  threshold_hr: number | null;
  hr_zones: number[] | null;
  created_at: string;
};

type ExerciseRow = {
  id: string;
  title: string;
  category: ExerciseCategory;
  muscle_group: string | null;
  equipment: string | null;
  description: string | null;
};

type WorkoutPlanRow = {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  weeks_count: number;
  is_active: boolean;
  /** Monday on which week 1 begins, `YYYY-MM-DD`. */
  starts_on: string;
  created_at: string;
};

type PlannedWorkoutRow = {
  id: string;
  plan_id: string;
  /** Day within the plan, starting at 1. */
  day_number: number;
  title: string;
  workout_type: WorkoutType;
  target_strain: number | null;
  notes: string | null;
};

type PlannedExerciseRow = {
  id: string;
  planned_workout_id: string;
  exercise_id: string;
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
};

type WorkoutLogRow = {
  id: string;
  user_id: string;
  planned_workout_id: string | null;
  completed_at: string;
  duration_minutes: number | null;
  /** 1-10. */
  perceived_exertion_rpe: number | null;
  notes: string | null;
  /** Id of the imported activity, e.g. `intervals:<id>`. Null when logged by hand. */
  external_id: string | null;
  is_sample: boolean;
};

type ExerciseLogRow = {
  id: string;
  workout_log_id: string;
  exercise_id: string;
  set_number: number;
  weight_kg: number | null;
  reps_completed: number | null;
  distance_km: number | null;
  /** Average pace in seconds per kilometre. */
  avg_pace: number | null;
  avg_hr: number | null;
  /** 1-10. Optional set RPE. */
  rpe: number | null;
  /** Added by the workout-logger redesign migration; absent until it is applied. */
  notes: string | null;
};

/** Added by the workout-logger redesign migration; absent until it is applied. */
type MetconLogRow = {
  id: string;
  workout_log_id: string;
  position: number;
  title: string;
  format: "amrap" | "for_time" | "emom";
  scaling: "rx" | "scaled";
  rounds_completed: number | null;
  rounds_total: number | null;
  extra_reps: number | null;
  time_seconds: number | null;
  time_cap_exceeded: boolean;
  weights: Json;
  created_at: string;
};

type RecoveryLogRow = {
  id: string;
  user_id: string;
  /** Calendar day, `YYYY-MM-DD`. Unique per user. */
  date: string;
  whoop_recovery_score: number | null;
  whoop_hrv_rmssd: number | null;
  whoop_sleep_performance: number | null;
  whoop_strain: number | null;
  garmin_body_battery: number | null;
  garmin_resting_hr: number | null;
  garmin_sleep_score: number | null;
  synced_at: string;
  is_sample: boolean;
};

/** One calculated day of fitness, fatigue and form. Loads are in points: 100 is one hour at threshold heart rate. */
type FitnessFatigueLogRow = {
  user_id: string;
  date: string;
  strength_load: number;
  cardio_load: number;
  training_load: number;
  /** Fitness: 42-day exponential average of training load. */
  ctl: number;
  /** Fatigue: 7-day exponential average of training load. */
  atl: number;
  /** Form: the previous day's fitness minus its fatigue. */
  tsb: number;
  includes_sample: boolean;
  calculated_at: string;
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<ProfileRow>;
      exercises: Table<ExerciseRow>;
      workout_plans: Table<WorkoutPlanRow>;
      planned_workouts: Table<
        PlannedWorkoutRow,
        [
          {
            foreignKeyName: "planned_workouts_plan_id_fkey";
            columns: ["plan_id"];
            isOneToOne: false;
            referencedRelation: "workout_plans";
            referencedColumns: ["id"];
          },
        ]
      >;
      planned_exercises: Table<
        PlannedExerciseRow,
        [
          {
            foreignKeyName: "planned_exercises_exercise_id_fkey";
            columns: ["exercise_id"];
            isOneToOne: false;
            referencedRelation: "exercises";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "planned_exercises_planned_workout_id_fkey";
            columns: ["planned_workout_id"];
            isOneToOne: false;
            referencedRelation: "planned_workouts";
            referencedColumns: ["id"];
          },
        ]
      >;
      workout_logs: Table<
        WorkoutLogRow,
        [
          {
            foreignKeyName: "workout_logs_planned_workout_id_fkey";
            columns: ["planned_workout_id"];
            isOneToOne: false;
            referencedRelation: "planned_workouts";
            referencedColumns: ["id"];
          },
        ]
      >;
      exercise_logs: Table<
        ExerciseLogRow,
        [
          {
            foreignKeyName: "exercise_logs_exercise_id_fkey";
            columns: ["exercise_id"];
            isOneToOne: false;
            referencedRelation: "exercises";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "exercise_logs_workout_log_id_fkey";
            columns: ["workout_log_id"];
            isOneToOne: false;
            referencedRelation: "workout_logs";
            referencedColumns: ["id"];
          },
        ]
      >;
      metcon_logs: Table<
        MetconLogRow,
        [
          {
            foreignKeyName: "metcon_logs_workout_log_id_fkey";
            columns: ["workout_log_id"];
            isOneToOne: false;
            referencedRelation: "workout_logs";
            referencedColumns: ["id"];
          },
        ]
      >;
      recovery_logs: Table<RecoveryLogRow>;
      fitness_fatigue_logs: Table<FitnessFatigueLogRow>;
    };
    Views: { [_ in never]: never };
    Functions: {
      /** Recalculates, stores and returns the signed-in athlete's last `p_days_back` local days. */
      calculate_pmc_metrics: {
        Args: {
          p_user_id: string;
          /** 1-365. */
          p_days_back: number;
          /** The athlete's offset from UTC in minutes, -840 to 840. */
          p_utc_offset_minutes?: number;
        };
        Returns: FitnessFatigueLogRow[];
      };
    };
    Enums: {
      exercise_category: ExerciseCategory;
      workout_type: WorkoutType;
    };
    CompositeTypes: { [_ in never]: never };
  };
};

// ---------------------------------------------------------------------------
// Domain types
// ---------------------------------------------------------------------------

/** The day colour from the WHOOP recovery score; `unknown` when no score is stored. */
export type DayColour = "green" | "yellow" | "red" | "unknown";

export type RecoveryDay = {
  /** Local `YYYY-MM-DD`. */
  date: string;
  recoveryScore: number | null;
  hrvRmssd: number | null;
  sleepPerformance: number | null;
  strain: number | null;
  bodyBattery: number | null;
  restingHr: number | null;
  sleepScore: number | null;
  syncedAt: string | null;
  isSample: boolean;
};

export type HrvBaseline = {
  /** Mean of the stored values, or null with fewer than 7. */
  mean: number | null;
  /** Standard deviation of the stored values, or null with fewer than 7. */
  sd: number | null;
  min: number | null;
  max: number | null;
  /** How many days in the window had a value. */
  days: number;
  /** True when sample days had to be used because too few real days exist. */
  includesSample: boolean;
};

export type Readiness = {
  today: string;
  /** Today's log, or the most recent one when today has none. */
  reading: RecoveryDay | null;
  /** True when `reading` is for today's date. */
  isToday: boolean;
  colour: DayColour;
  hrvBaseline: HrvBaseline;
};

export type PlannedMovement = {
  position: number;
  title: string;
  category: ExerciseCategory;
  sets: number | null;
  targetReps: number | null;
  targetRepsMax: number | null;
  targetRpe: number | null;
  targetRpeMax: number | null;
  targetDistanceKm: number | null;
  targetHrZone: number | null;
  targetDurationMinutes: number | null;
  targetDurationMinutesMax: number | null;
  targetWeightKg: number | null;
  notes: string | null;
};

export type ActivePlan = {
  id: string;
  title: string;
  weeksCount: number;
  startsOn: string;
};

export type TodaySession =
  | { kind: "no_plan" }
  | { kind: "complete"; plan: ActivePlan }
  | { kind: "rest"; plan: ActivePlan; week: number; dayNumber: number; title: string }
  | {
      kind: "session";
      plan: ActivePlan;
      week: number;
      dayNumber: number;
      plannedWorkoutId: string;
      title: string;
      workoutType: WorkoutType;
      notes: string | null;
      movements: PlannedMovement[];
      /** When a log for this planned workout was saved today, its completion time. */
      completedAt: string | null;
    };

export type SessionAction = "as_planned" | "reduce" | "replace" | "rest";

export type CoachAdjustment = { movement: string; prescription: string; change: string };

export type CoachAdvice = {
  headline: string;
  summary: string;
  sessionAction: SessionAction;
  adjustments: CoachAdjustment[];
  notes: string[];
};

export type CoachState = { status: "ready"; advice: CoachAdvice } | { status: "unavailable"; reason: string };

/** Today's brief from the `ai-coach-daily-brief` function. */
export type DailyBrief = {
  localDate: string;
  colour: DayColour;
  /** The plain traffic-light rule for the colour. */
  rule: string;
  /** Sample days left out of the coach's 30-day averages. */
  sampleDaysIgnored: number;
  coach: CoachState;
  /** When this brief was generated, ISO 8601. */
  fetchedAt: string;
};

/** One calculated day of the fitness-fatigue model. */
export type PmcDay = {
  date: string;
  load: number;
  strengthLoad: number;
  cardioLoad: number;
  /** CTL: 42-day exponential average of load. */
  fitness: number;
  /** ATL: 7-day exponential average of load. */
  fatigue: number;
  /** TSB: the previous day's fitness minus its fatigue. */
  form: number;
  includesSample: boolean;
};

export type PmcHistory = {
  days: PmcDay[];
  /** `recalculated` came from `calculate_pmc_metrics`; `cached` was read from `fitness_fatigue_logs`. */
  source: "recalculated" | "cached";
  calculatedAt: string | null;
};

export type FormStatusKey = "fresh" | "optimal" | "fatigued" | "overreaching";
export type FormStatus = { key: FormStatusKey; label: string };

export type LoggedSet = {
  id: string;
  setNumber: number;
  weightKg: number | null;
  reps: number | null;
  distanceKm: number | null;
  /** Seconds per kilometre. */
  avgPace: number | null;
  avgHr: number | null;
  rpe: number | null;
};

export type LoggedExercise = {
  exerciseId: string;
  title: string;
  category: ExerciseCategory;
  sets: LoggedSet[];
  /** The athlete's note for this movement in this session, when set notes exist. */
  note: string | null;
};

export type LoggedMetcon = {
  id: string;
  title: string;
  format: "amrap" | "for_time" | "emom";
  scaling: "rx" | "scaled";
  roundsCompleted: number | null;
  roundsTotal: number | null;
  extraReps: number | null;
  timeSeconds: number | null;
  timeCapExceeded: boolean;
};

export type LoggedSession = {
  id: string;
  completedAt: string;
  title: string;
  kind: WorkoutType;
  durationMinutes: number | null;
  /** Session RPE, 1-10. */
  rpe: number | null;
  /** Mean of the set RPEs, when any set has one. */
  avgSetRpe: number | null;
  notes: string | null;
  isSample: boolean;
  isImported: boolean;
  /** Sum of weight x reps over sets that have both, kg. */
  volumeKg: number;
  distanceKm: number;
  setCount: number;
  exercises: LoggedExercise[];
  metcons: LoggedMetcon[];
};

export type HistoryPage = {
  sessions: LoggedSession[];
  /** True when more sessions exist after this page. */
  hasMore: boolean;
};

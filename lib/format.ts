import { trimmed } from "@/lib/analytics";
import type { PlannedMovement, SessionAction, WorkoutType } from "@/lib/types";

export const WORKOUT_TYPE_LABEL: Record<WorkoutType, string> = {
  strength: "Strength",
  run: "Run",
  hybrid: "Hybrid",
};

export const SESSION_ACTION_LABEL: Record<SessionAction, string> = {
  as_planned: "Train as planned",
  reduce: "Reduce the session",
  replace: "Replace the session",
  rest: "Rest today",
};

function range(low: number | null, high: number | null): string | null {
  if (low === null && high === null) {
    return null;
  }
  if (low !== null && high !== null && high !== low) {
    return `${trimmed(low)}–${trimmed(high)}`;
  }
  return trimmed((low ?? high) as number);
}

/**
 * A planned movement's targets on one line, e.g. `4 × 4–6 @ 80 kg · RPE 7–8`
 * or `8 km · 45–50 min · Zone 2`. Empty when the plan sets no target.
 */
export function prescriptionOf(movement: PlannedMovement): string {
  const parts: string[] = [];

  const reps = range(movement.targetReps, movement.targetRepsMax);
  let work = "";
  if (movement.sets !== null && reps !== null) {
    work = `${movement.sets} × ${reps}`;
  } else if (movement.sets !== null) {
    work = `${movement.sets} ${movement.sets === 1 ? "set" : "sets"}`;
  } else if (reps !== null) {
    work = `${reps} reps`;
  }
  if (movement.targetWeightKg !== null) {
    work = work ? `${work} @ ${trimmed(movement.targetWeightKg)} kg` : `${trimmed(movement.targetWeightKg)} kg`;
  }
  if (work) {
    parts.push(work);
  }

  if (movement.targetDistanceKm !== null) {
    parts.push(`${trimmed(movement.targetDistanceKm, 2)} km`);
  }
  const minutes = range(movement.targetDurationMinutes, movement.targetDurationMinutesMax);
  if (minutes !== null) {
    parts.push(`${minutes} min`);
  }
  if (movement.targetHrZone !== null) {
    parts.push(`Zone ${movement.targetHrZone}`);
  }
  const rpe = range(movement.targetRpe, movement.targetRpeMax);
  if (rpe !== null) {
    parts.push(`RPE ${rpe}`);
  }
  return parts.join(" · ");
}

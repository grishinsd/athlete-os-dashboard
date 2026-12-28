"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";

import { WORKOUT_TONE } from "@/components/overview/today-session";
import { Chip } from "@/components/ui";
import { durationLabel, integer, paceLabel, trimmed } from "@/lib/analytics";
import { cn } from "@/lib/cn";
import { clockTime, localIsoDate, weekdayDate } from "@/lib/dates";
import { WORKOUT_TYPE_LABEL } from "@/lib/format";
import type { LoggedExercise, LoggedMetcon, LoggedSession, LoggedSet } from "@/lib/types";

function setLine(set: LoggedSet): string {
  const parts: string[] = [];
  if (set.weightKg !== null && set.reps !== null) {
    parts.push(`${trimmed(set.weightKg, 2)} kg × ${set.reps}`);
  } else if (set.reps !== null) {
    parts.push(`${set.reps} reps`);
  } else if (set.weightKg !== null) {
    parts.push(`${trimmed(set.weightKg, 2)} kg`);
  }
  if (set.distanceKm !== null) {
    parts.push(`${trimmed(set.distanceKm, 2)} km`);
  }
  if (set.avgPace !== null) {
    parts.push(`${paceLabel(set.avgPace)} /km`);
  }
  if (set.avgHr !== null) {
    parts.push(`${set.avgHr} bpm`);
  }
  if (set.rpe !== null) {
    parts.push(`RPE ${trimmed(set.rpe)}`);
  }
  return parts.length > 0 ? parts.join(" · ") : "No values logged";
}

function metconResult(metcon: LoggedMetcon): string {
  if (metcon.format === "for_time") {
    if (metcon.timeCapExceeded) {
      return "Time cap reached";
    }
    return metcon.timeSeconds === null ? "No time logged" : durationLabel(metcon.timeSeconds);
  }
  if (metcon.format === "emom") {
    if (metcon.roundsCompleted === null) {
      return "No rounds logged";
    }
    return metcon.roundsTotal === null
      ? `${metcon.roundsCompleted} rounds`
      : `${metcon.roundsCompleted} of ${metcon.roundsTotal} rounds`;
  }
  if (metcon.roundsCompleted === null) {
    return "No rounds logged";
  }
  const extra = metcon.extraReps ? ` + ${metcon.extraReps} reps` : "";
  return `${metcon.roundsCompleted} rounds${extra}`;
}

const METCON_FORMAT: Record<LoggedMetcon["format"], string> = {
  amrap: "AMRAP",
  for_time: "For time",
  emom: "EMOM",
};

function ExerciseBlock({ exercise }: { exercise: LoggedExercise }) {
  return (
    <div className="border-t border-line py-3 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h4 className="text-sm font-medium text-ink">{exercise.title}</h4>
        <span className="text-xs text-muted">
          <span className="num">{exercise.sets.length}</span> {exercise.sets.length === 1 ? "set" : "sets"}
        </span>
      </div>
      <ol className="mt-2 space-y-1">
        {exercise.sets.map((set, index) => (
          <li key={set.id} className="flex gap-3 text-sm">
            {/* Numbered within the movement; stored set numbers can run on across the session. */}
            <span className="num w-5 shrink-0 text-muted">{index + 1}</span>
            <span className="num text-ink/90">{setLine(set)}</span>
          </li>
        ))}
      </ol>
      {exercise.note ? <p className="mt-2 text-sm text-muted">{exercise.note}</p> : null}
    </div>
  );
}

function Figure({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-0.5 whitespace-nowrap">
        <span className="num text-sm font-medium text-ink">{value}</span>
        {unit ? <span className="ml-1 text-xs text-muted">{unit}</span> : null}
      </p>
    </div>
  );
}

/** One logged session: a summary row that expands to the sets, metcons and notes. */
export function SessionCard({ session }: { session: LoggedSession }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const localDay = localIsoDate(new Date(session.completedAt));
  const rpe = session.rpe ?? session.avgSetRpe;

  return (
    <li className="rounded-2xl border border-line bg-surface">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-3 rounded-2xl px-4 py-4 text-left hover:bg-raised/40 sm:px-5 md:grid-cols-[minmax(0,1fr)_auto_auto]"
      >
        <div className="min-w-0">
          <p className="text-xs text-muted">
            {weekdayDate(localDay)} · <span className="num">{clockTime(session.completedAt)}</span>
          </p>
          <p className="mt-1 text-base font-medium text-ink">{session.title}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Chip tone={WORKOUT_TONE[session.kind]}>{WORKOUT_TYPE_LABEL[session.kind]}</Chip>
            {session.isImported ? <Chip>Imported</Chip> : null}
            {session.isSample ? <Chip>Sample</Chip> : null}
          </div>
        </div>

        {/* The same four figures on every card, so the columns line up down the list. */}
        <div className="order-3 col-span-2 grid grid-cols-4 gap-x-4 md:order-none md:col-span-1 md:w-[23rem] md:gap-x-6">
          <Figure
            label="Duration"
            value={session.durationMinutes === null ? "—" : String(session.durationMinutes)}
            unit={session.durationMinutes === null ? undefined : "min"}
          />
          <Figure
            label="Volume"
            value={session.volumeKg > 0 ? integer(session.volumeKg) : "—"}
            unit={session.volumeKg > 0 ? "kg" : undefined}
          />
          <Figure
            label="Distance"
            value={session.distanceKm > 0 ? trimmed(session.distanceKm, 2) : "—"}
            unit={session.distanceKm > 0 ? "km" : undefined}
          />
          <Figure label={session.rpe === null && rpe !== null ? "Set RPE" : "RPE"} value={rpe === null ? "—" : trimmed(rpe)} />
        </div>

        <ChevronDown
          aria-hidden
          className={cn("size-5 shrink-0 text-muted transition-transform motion-reduce:transition-none", open && "rotate-180")}
        />
      </button>

      {open ? (
        <div id={panelId} className="border-t border-line px-4 py-4 sm:px-5">
          {session.exercises.length === 0 && session.metcons.length === 0 ? (
            <p className="text-sm text-muted">
              {session.isImported
                ? "Imported activity without set details."
                : "No sets were logged for this session."}
            </p>
          ) : (
            <div className="grid gap-x-10 lg:grid-cols-2">
              <div>
                {session.exercises.map((exercise) => (
                  <ExerciseBlock key={exercise.exerciseId} exercise={exercise} />
                ))}
              </div>
              {session.metcons.length > 0 ? (
                <div className="mt-4 lg:mt-0">
                  <h4 className="text-xs font-medium text-muted">Metcons</h4>
                  <ul className="mt-2 space-y-2">
                    {session.metcons.map((metcon) => (
                      <li key={metcon.id} className="rounded-xl border border-line px-3 py-2.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                          <span className="text-sm font-medium text-ink">{metcon.title}</span>
                          <span className="num text-sm text-ink">{metconResult(metcon)}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-muted">
                          {METCON_FORMAT[metcon.format]} · {metcon.scaling === "rx" ? "Rx" : "Scaled"}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          )}

          {session.notes ? (
            <div className="mt-4 border-t border-line pt-4">
              <h4 className="text-xs font-medium text-muted">Notes</h4>
              <p className="mt-1 max-w-prose whitespace-pre-line text-sm text-ink/90">{session.notes}</p>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

"use client";

import { CheckCircle2 } from "lucide-react";

import { Card, CardTitle, Chip, EmptyState, ErrorState, Skeleton } from "@/components/ui";
import type { Loadable } from "@/hooks/use-loadable";
import { clockTime } from "@/lib/dates";
import { prescriptionOf, WORKOUT_TYPE_LABEL } from "@/lib/format";
import type { TodaySession, WorkoutType } from "@/lib/types";

export const WORKOUT_TONE: Record<WorkoutType, "strength" | "run" | "form"> = {
  strength: "strength",
  run: "run",
  hybrid: "form",
};

export function TodaySessionCard({
  state,
  onRetry,
  className,
}: {
  state: Loadable<TodaySession>;
  onRetry: () => void;
  className?: string;
}) {
  const session = state.status === "ready" ? state.data : null;

  return (
    <Card className={className} aria-labelledby="session-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle>
          <span id="session-title">Today&apos;s Scheduled Session</span>
        </CardTitle>
        {session && session.kind !== "no_plan" ? (
          <p className="text-xs text-muted">
            {session.plan.title}
            {session.kind === "complete" ? null : (
              <>
                {" · "}Week <span className="num">{session.week}</span> of{" "}
                <span className="num">{session.plan.weeksCount}</span>
                {" · "}Day <span className="num">{session.dayNumber}</span>
              </>
            )}
          </p>
        ) : null}
      </div>

      {state.status === "loading" ? (
        <div className="mt-5 space-y-3" aria-busy="true">
          <span className="sr-only">Loading today&apos;s session</span>
          <Skeleton className="h-7 w-1/2" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : null}

      {state.status === "error" ? <ErrorState className="mt-5" message={state.message} onRetry={onRetry} /> : null}

      {session?.kind === "no_plan" ? (
        <EmptyState className="mt-5" title="No active training plan">
          Start the Hybrid Athlete plan in the Athlete OS mobile app. Today&apos;s session appears here once a plan is
          active.
        </EmptyState>
      ) : null}

      {session?.kind === "complete" ? (
        <EmptyState className="mt-5" title="Plan complete">
          All {session.plan.weeksCount} weeks of {session.plan.title} are done. Start a new block in the mobile app to
          see sessions here.
        </EmptyState>
      ) : null}

      {session?.kind === "rest" ? (
        <EmptyState className="mt-5" title={session.title}>
          No training is scheduled today. Recovery is part of the plan.
        </EmptyState>
      ) : null}

      {session?.kind === "session" ? (
        <div className="mt-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h3 className="text-xl font-semibold tracking-tight text-ink">{session.title}</h3>
            <Chip tone={WORKOUT_TONE[session.workoutType]}>{WORKOUT_TYPE_LABEL[session.workoutType]}</Chip>
            {session.completedAt ? (
              <Chip tone="primary">
                <CheckCircle2 aria-hidden className="size-3.5" />
                Completed at <span className="num">{clockTime(session.completedAt)}</span>
              </Chip>
            ) : null}
          </div>
          {session.notes ? <p className="mt-2 max-w-prose text-sm text-muted">{session.notes}</p> : null}

          <ol className="mt-5 grid gap-x-8 lg:grid-cols-2">
            {session.movements.map((movement, index) => {
              const prescription = prescriptionOf(movement);
              return (
                <li key={`${movement.position}-${index}`} className="flex gap-3 border-t border-line py-3">
                  <span className="num w-5 shrink-0 pt-0.5 text-sm text-muted">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                      <span className="text-sm font-medium text-ink">{movement.title}</span>
                      {prescription ? <span className="num text-sm text-ink">{prescription}</span> : null}
                    </div>
                    {movement.notes ? <p className="mt-1 text-sm text-muted">{movement.notes}</p> : null}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ) : null}
    </Card>
  );
}

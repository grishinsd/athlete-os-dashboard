"use client";

import { Sparkles } from "lucide-react";
import { useRef } from "react";

import { Card, CardTitle, Chip, ErrorState, Notice, RefreshButton, Skeleton } from "@/components/ui";
import { useLoadable } from "@/hooks/use-loadable";
import { COLOUR_LABEL } from "@/lib/analytics";
import { useAthlete } from "@/lib/auth-context";
import { getDailyBrief, readStoredBrief, storeBrief } from "@/lib/data/coach";
import { clockTime } from "@/lib/dates";
import { SESSION_ACTION_LABEL } from "@/lib/format";
import type { Db } from "@/lib/supabase";
import type { DailyBrief, DayColour } from "@/lib/types";

export const COLOUR_TONE: Record<DayColour, "primary" | "caution" | "danger" | "neutral"> = {
  green: "primary",
  yellow: "caution",
  red: "danger",
  unknown: "neutral",
};

// One request per athlete and day at a time, so a double mount never asks the model twice.
const inFlight = new Map<string, Promise<DailyBrief>>();

function requestBrief(db: Db, athleteId: string, localDate: string): Promise<DailyBrief> {
  const key = `${athleteId}:${localDate}`;
  const running = inFlight.get(key);
  if (running) {
    return running;
  }
  const request = getDailyBrief(db, localDate)
    .then((brief) => {
      // An unavailable coach is not kept, so the next visit asks again.
      if (brief.coach.status === "ready") {
        storeBrief(athleteId, brief);
      }
      return brief;
    })
    .finally(() => {
      inFlight.delete(key);
    });
  inFlight.set(key, request);
  return request;
}

export function CoachBriefing({ today, className }: { today: string; className?: string }) {
  const { db, athlete } = useAthlete();
  const forceRef = useRef(false);

  const { state, reload } = useLoadable(async () => {
    const force = forceRef.current;
    forceRef.current = false;
    if (!force) {
      const stored = readStoredBrief(athlete.id, today);
      if (stored) {
        return stored;
      }
    }
    return requestBrief(db, athlete.id, today);
  }, `${athlete.id}:${today}`);

  const regenerate = () => {
    forceRef.current = true;
    reload();
  };

  return (
    <Card className={className} aria-labelledby="coach-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Sparkles aria-hidden className="size-4 text-primary" />
          <CardTitle>
            <span id="coach-title">Today&apos;s AI Coach Briefing</span>
          </CardTitle>
        </div>
        {state.status === "ready" ? (
          <Chip tone={COLOUR_TONE[state.data.colour]}>{COLOUR_LABEL[state.data.colour]}</Chip>
        ) : null}
      </div>

      {state.status === "loading" ? (
        <div className="mt-5 space-y-3" aria-busy="true">
          <span className="sr-only">Loading the coach briefing</span>
          <Skeleton className="h-8 w-4/5" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-11/12" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      ) : null}

      {state.status === "error" ? <ErrorState className="mt-5" message={state.message} onRetry={reload} /> : null}

      {state.status === "ready" ? (
        <div className="mt-5">
          {state.data.coach.status === "ready" ? (
            <>
              <p className="text-xs font-medium uppercase tracking-wide text-primary">
                {SESSION_ACTION_LABEL[state.data.coach.advice.sessionAction]}
              </p>
              <p className="mt-2 text-2xl font-semibold leading-tight tracking-tight text-ink text-balance">
                {state.data.coach.advice.headline}
              </p>
              <p className="mt-3 max-w-prose text-base leading-relaxed text-ink/90">
                {state.data.coach.advice.summary}
              </p>

              {state.data.coach.advice.adjustments.length > 0 ? (
                <div className="mt-5">
                  <h3 className="text-xs font-medium text-muted">Adjustments for today</h3>
                  <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
                    {state.data.coach.advice.adjustments.map((adjustment, index) => (
                      <li key={`${adjustment.movement}-${index}`} className="px-4 py-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                          <span className="text-sm font-medium text-ink">{adjustment.movement}</span>
                          <span className="num text-sm text-ink">{adjustment.prescription}</span>
                        </div>
                        {adjustment.change ? <p className="mt-1 text-sm text-muted">{adjustment.change}</p> : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {state.data.coach.advice.notes.length > 0 ? (
                <ul className="mt-5 list-disc space-y-1.5 pl-5 text-sm text-ink/90 marker:text-muted">
                  {state.data.coach.advice.notes.map((note, index) => (
                    <li key={index}>{note}</li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : (
            <>
              <p className="text-xl font-semibold leading-snug text-ink">The coach is unavailable right now</p>
              <p className="mt-2 max-w-prose text-sm text-muted">{state.data.coach.reason}</p>
            </>
          )}

          <p className="mt-5 border-t border-line pt-4 text-sm text-muted">
            <span className="font-medium text-ink">Rule for today: </span>
            {state.data.rule}
          </p>

          {state.data.sampleDaysIgnored > 0 ? (
            <Notice className="mt-3">
              {state.data.sampleDaysIgnored} sample {state.data.sampleDaysIgnored === 1 ? "day was" : "days were"}{" "}
              left out of the coach&apos;s 30-day averages.
            </Notice>
          ) : null}

          {state.refreshError ? (
            <p role="alert" className="mt-3 text-sm text-danger">
              {state.refreshError}
            </p>
          ) : null}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted">
              Generated at <span className="num">{clockTime(state.data.fetchedAt)}</span>. Kept for today in this
              browser.
            </p>
            <RefreshButton onClick={regenerate} busy={state.refreshing} label="Ask again" />
          </div>
        </div>
      ) : null}
    </Card>
  );
}

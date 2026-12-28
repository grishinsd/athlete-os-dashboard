"use client";

import { useState } from "react";

import { SessionCard } from "@/components/history/session-card";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  RefreshButton,
  Segmented,
  Skeleton,
  Stat,
} from "@/components/ui";
import { useLoadable } from "@/hooks/use-loadable";
import { integer, trimmed } from "@/lib/analytics";
import { useAthlete } from "@/lib/auth-context";
import { getWorkoutHistory } from "@/lib/data/history";
import { messageOf } from "@/lib/errors";
import type { LoggedSession } from "@/lib/types";

const FILTERS = [
  { value: "all", label: "All" },
  { value: "strength", label: "Strength" },
  { value: "run", label: "Run" },
] as const;

type Filter = (typeof FILTERS)[number]["value"];

/** Pages loaded after the first one, tied to the first page they continue. */
type MorePages = { after: number; sessions: LoggedSession[]; hasMore: boolean };

function matches(session: LoggedSession, filter: Filter): boolean {
  return filter === "all" || session.kind === filter || session.kind === "hybrid";
}

export default function HistoryPage() {
  const { db, athlete } = useAthlete();
  const [filter, setFilter] = useState<Filter>("all");
  const [includeSample, setIncludeSample] = useState(true);
  const [more, setMore] = useState<MorePages | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);

  const first = useLoadable(() => getWorkoutHistory(db, { includeSample }), `${athlete.id}:${includeSample}`);

  // Later pages belong to the first page they were loaded after; a reload or a changed toggle drops them.
  const firstLoadedAt = first.state.status === "ready" ? first.state.loadedAt : null;
  const extra = more && more.after === firstLoadedAt ? more : null;
  const firstSessions = first.state.status === "ready" ? first.state.data.sessions : [];
  const sessions = extra ? [...firstSessions, ...extra.sessions] : firstSessions;
  const hasMore = extra ? extra.hasMore : first.state.status === "ready" && first.state.data.hasMore;

  const loadMore = async () => {
    if (loadingMore || firstLoadedAt === null) {
      return;
    }
    setLoadingMore(true);
    setMoreError(null);
    try {
      const page = await getWorkoutHistory(db, { offset: sessions.length, includeSample });
      const known = new Set(sessions.map((session) => session.id));
      setMore({
        after: firstLoadedAt,
        sessions: [...(extra?.sessions ?? []), ...page.sessions.filter((session) => !known.has(session.id))],
        hasMore: page.hasMore,
      });
    } catch (error) {
      setMoreError(messageOf(error));
    } finally {
      setLoadingMore(false);
    }
  };

  const shown = sessions.filter((session) => matches(session, filter));
  const volume = shown.reduce((total, session) => total + session.volumeKg, 0);
  const distance = shown.reduce((total, session) => total + session.distanceKm, 0);
  const rated = shown.filter((session) => session.rpe !== null);
  const meanRpe =
    rated.length > 0 ? rated.reduce((total, session) => total + (session.rpe as number), 0) / rated.length : null;

  const busy = first.state.status === "loading" || (first.state.status === "ready" && first.state.refreshing);

  return (
    <>
      <PageHeader
        title="History"
        subtitle="Logged sessions, newest first"
        actions={
          <>
            <Segmented label="Session type" options={FILTERS} value={filter} onChange={setFilter} />
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-line bg-raised px-3 text-sm font-medium text-ink">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={!includeSample}
                onChange={(event) => setIncludeSample(!event.target.checked)}
              />
              Hide sample sessions
            </label>
            <RefreshButton onClick={first.reload} busy={busy} />
          </>
        }
      />

      {first.state.status === "ready" && first.state.refreshError ? (
        <p role="alert" className="mb-4 text-sm text-danger">
          {first.state.refreshError} Showing the last loaded sessions.
        </p>
      ) : null}

      {first.state.status === "loading" ? (
        <div className="space-y-3" aria-busy="true">
          <span className="sr-only">Loading workout history</span>
          <Skeleton className="h-[92px] rounded-2xl" />
          {[0, 1, 2, 3, 4].map((index) => (
            <Skeleton key={index} className="h-[108px] rounded-2xl" />
          ))}
        </div>
      ) : null}

      {first.state.status === "error" ? (
        <Card>
          <ErrorState message={first.state.message} onRetry={first.reload} />
        </Card>
      ) : null}

      {first.state.status === "ready" && sessions.length === 0 ? (
        <Card>
          <EmptyState title="No sessions logged yet">
            {includeSample
              ? "Log a workout in the Athlete OS mobile app. It appears here with its sets, RPE and notes."
              : "Only sample sessions exist so far. Clear “Hide sample sessions” to see them."}
          </EmptyState>
        </Card>
      ) : null}

      {first.state.status === "ready" && sessions.length > 0 ? (
        <>
          <Card className="mb-4 p-4 sm:p-5">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Stat
                label={hasMore ? "Sessions loaded" : "Sessions"}
                value={String(shown.length)}
                hint={filter === "all" ? undefined : `${sessions.length} of all types`}
              />
              <Stat label="Strength volume" value={integer(volume)} unit="kg" />
              <Stat label="Run distance" value={trimmed(distance, 1)} unit="km" />
              <Stat
                label="Mean session RPE"
                value={meanRpe === null ? "—" : trimmed(meanRpe)}
                hint={meanRpe === null ? "No session has an RPE" : undefined}
              />
            </div>
          </Card>

          {shown.length === 0 ? (
            <Card>
              <EmptyState title={`No ${filter} sessions among the loaded ones`}>
                {hasMore ? "Load more sessions or choose another type." : "Choose another type to see your sessions."}
              </EmptyState>
            </Card>
          ) : (
            <ul className="space-y-3">
              {shown.map((session) => (
                <SessionCard key={session.id} session={session} />
              ))}
            </ul>
          )}

          {moreError ? (
            <p role="alert" className="mt-4 text-sm text-danger">
              {moreError}
            </p>
          ) : null}

          {hasMore ? (
            <div className="mt-5 flex justify-center">
              <Button onClick={() => void loadMore()} disabled={loadingMore} aria-busy={loadingMore}>
                {loadingMore ? "Loading…" : "Load more sessions"}
              </Button>
            </div>
          ) : (
            <p className="mt-5 text-center text-xs text-muted">
              All <span className="num">{sessions.length}</span> sessions are shown.
            </p>
          )}
        </>
      ) : null}
    </>
  );
}

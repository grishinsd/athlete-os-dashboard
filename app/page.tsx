"use client";

import { useState } from "react";

import { CoachBriefing } from "@/components/overview/coach-briefing";
import { RecoveryOrb } from "@/components/overview/recovery-orb";
import { TodaySessionCard } from "@/components/overview/today-session";
import { PageHeader, RefreshButton } from "@/components/ui";
import { useLoadable } from "@/hooks/use-loadable";
import { useAthlete } from "@/lib/auth-context";
import { getTodaySession } from "@/lib/data/plan";
import { getReadiness } from "@/lib/data/recovery";
import { clockTime, localIsoDate, longDate } from "@/lib/dates";

export default function OverviewPage() {
  const { db, athlete } = useAthlete();
  // The athlete's local day when the page opened. Refresh moves it on after midnight.
  const [today, setToday] = useState(() => localIsoDate());

  const readiness = useLoadable(() => getReadiness(db, today), `${athlete.id}:${today}`);
  const session = useLoadable(() => getTodaySession(db, today), `${athlete.id}:${today}`);

  const refresh = () => {
    const now = localIsoDate();
    if (now !== today) {
      // Changing the day reloads every card through its key.
      setToday(now);
      return;
    }
    readiness.reload();
    session.reload();
  };

  const busy =
    readiness.state.status === "loading" ||
    session.state.status === "loading" ||
    (readiness.state.status === "ready" && readiness.state.refreshing) ||
    (session.state.status === "ready" && session.state.refreshing);
  const loadedAt = readiness.state.status === "ready" ? readiness.state.loadedAt : null;
  const refreshError =
    (readiness.state.status === "ready" && readiness.state.refreshError) ||
    (session.state.status === "ready" && session.state.refreshError) ||
    null;

  return (
    <>
      <PageHeader
        title="Overview"
        subtitle={
          <>
            {longDate(today)}
            {loadedAt ? (
              <>
                {" · "}Updated <span className="num">{clockTime(loadedAt)}</span>
              </>
            ) : null}
          </>
        }
        actions={<RefreshButton onClick={refresh} busy={busy} />}
      />

      {refreshError ? (
        <p role="alert" className="mb-4 text-sm text-danger">
          {refreshError} Showing the last loaded data.
        </p>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-12 xl:items-start">
        <CoachBriefing today={today} className="xl:col-span-7" />
        <RecoveryOrb state={readiness.state} onRetry={readiness.reload} className="xl:col-span-5" />
        <TodaySessionCard state={session.state} onRetry={session.reload} className="xl:col-span-12" />
      </div>
    </>
  );
}

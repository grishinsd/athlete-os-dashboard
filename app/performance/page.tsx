"use client";

import { useMemo, useState } from "react";

import { Kpi } from "@/components/kpi";
import { EfficiencyCard, VertCard, VolumeCard, WorkoutCostCard } from "@/components/performance/charts";
import { Card, CardTitle, ErrorState, Notice, PageHeader, RefreshButton, Segmented, Skeleton } from "@/components/ui";
import { useLoadable } from "@/hooks/use-loadable";
import { signed, trimmed } from "@/lib/analytics";
import { useAthlete } from "@/lib/auth-context";
import { getRecoveryHistory } from "@/lib/data/recovery";
import { getTraining } from "@/lib/data/training";
import { addDays, clockTime, dayNumber, localIsoDate } from "@/lib/dates";
import { efficiencySeries, HARD_STRAIN, weeklyVolume, workoutCost, zone2Ceiling } from "@/lib/performance";
import { mean } from "@/lib/stats";

const RANGES = [
  { value: 90, label: "90 days" },
  { value: 180, label: "180 days" },
] as const;

type Range = (typeof RANGES)[number]["value"];

const LONGEST_RANGE = 180;
/** Extra recovery days before the range, so the first shown day already has its 7-day HRV mean. */
const RECOVERY_DAYS = LONGEST_RANGE + 7;

export default function PerformancePage() {
  const { db, athlete } = useAthlete();
  const [today] = useState(() => localIsoDate());
  const [range, setRange] = useState<Range>(90);

  const loaded = useLoadable(
    async () => {
      const [recovery, training] = await Promise.all([
        getRecoveryHistory(db, RECOVERY_DAYS, today),
        getTraining(db, athlete.id, LONGEST_RANGE, today),
      ]);
      return { recovery, training };
    },
    `${athlete.id}:${today}`,
  );

  const data = loaded.state.status === "ready" ? loaded.state.data : null;
  const from = addDays(today, -(range - 1));

  const view = useMemo(() => {
    if (!data) {
      return null;
    }
    const sessions = data.training.sessions.filter((session) => session.date >= from);
    const cost = workoutCost(data.recovery, sessions).filter((point) => point.date >= from);
    const ceiling = zone2Ceiling(data.training.profile);
    const efficiency = efficiencySeries(sessions, ceiling.bpm);
    const weeks = weeklyVolume(sessions, from, today);
    return { sessions, cost, ceiling, efficiency, weeks };
  }, [data, from, today]);

  const busy = loaded.state.status === "loading" || (loaded.state.status === "ready" && loaded.state.refreshing);

  const hard = view ? view.cost.filter((point) => point.strain > HARD_STRAIN) : [];
  const hardDrop = mean(hard.map((point) => point.dropPercent));
  const trends = view ? view.efficiency.map((point) => point.trend).filter((value): value is number => value !== null) : [];
  const efChange = trends.length >= 2 && trends[0] > 0 ? ((trends[trends.length - 1] - trends[0]) / trends[0]) * 100 : null;
  const latestEf = view && view.efficiency.length > 0 ? view.efficiency[view.efficiency.length - 1] : null;
  const fullWeeks = view ? view.weeks.filter((week) => !week.partial) : [];
  const lastFour = mean(fullWeeks.slice(-4).map((week) => week.distanceKm));
  const totalKm = view ? view.weeks.reduce((sum, week) => sum + week.distanceKm, 0) : 0;

  return (
    <>
      <PageHeader
        title="Performance"
        subtitle={
          <>
            What hard days cost, how efficient your easy running is, and how much you run
            {loaded.state.status === "ready" ? (
              <>
                {" · "}Updated <span className="num">{clockTime(loaded.state.loadedAt)}</span>
              </>
            ) : null}
          </>
        }
        actions={
          <>
            <Segmented label="Period" options={RANGES} value={range} onChange={setRange} />
            <RefreshButton onClick={loaded.reload} busy={busy} />
          </>
        }
      />

      {loaded.state.status === "ready" && loaded.state.refreshError ? (
        <p role="alert" className="mb-4 text-sm text-danger">
          {loaded.state.refreshError} Showing the last loaded data.
        </p>
      ) : null}

      {loaded.state.status === "loading" ? (
        <div aria-busy="true" className="space-y-4">
          <span className="sr-only">Loading performance data</span>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            {[0, 1, 2, 3].map((index) => (
              <Skeleton key={index} className="h-[124px] rounded-2xl" />
            ))}
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            {[0, 1, 2, 3].map((index) => (
              <Skeleton key={index} className="h-[420px] rounded-2xl" />
            ))}
          </div>
        </div>
      ) : null}

      {loaded.state.status === "error" ? (
        <Card>
          <CardTitle>Performance</CardTitle>
          <ErrorState className="mt-4" message={loaded.state.message} onRetry={loaded.reload} />
        </Card>
      ) : null}

      {data && view ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Kpi label={`Hard days, strain above ${HARD_STRAIN}`} value={String(hard.length)}>
              With an HRV reading the next morning
            </Kpi>
            <Kpi
              label="HRV after a hard day"
              value={hardDrop === null ? "—" : `${signed(-hardDrop)}%`}
            >
              {hardDrop === null ? "No hard days to measure" : "Next morning against the 7-day mean"}
            </Kpi>
            <Kpi label="Efficiency factor" value={latestEf ? latestEf.ef.toFixed(2) : "—"}>
              {efChange === null ? (
                latestEf ? "Latest Zone 2 run" : "No Zone 2 runs"
              ) : (
                <>
                  28-day mean <span className="num text-ink">{signed(efChange)}%</span> over the period
                </>
              )}
            </Kpi>
            <Kpi label="Weekly distance" value={lastFour === null ? "—" : trimmed(lastFour)} unit={lastFour === null ? undefined : "km"}>
              {lastFour === null ? (
                "No full week yet"
              ) : (
                <>
                  Last 4 full weeks · <span className="num text-ink">{trimmed(totalKm, 0)} km</span> in the period
                </>
              )}
            </Kpi>
          </div>

          {data.training.sampleOnly ? (
            <Notice>These sessions are sample data, not your own training.</Notice>
          ) : null}

          <div className="grid gap-4 xl:grid-cols-2">
            <WorkoutCostCard points={view.cost} />
            <EfficiencyCard
              points={view.efficiency}
              ceiling={view.ceiling}
              from={dayNumber(from)}
              to={dayNumber(today)}
            />
            <VolumeCard weeks={view.weeks} />
            <VertCard weeks={view.weeks} hasColumn={data.training.hasElevationColumn} />
          </div>

          <p className="text-xs text-muted">
            WHOOP reports strain for the whole day, not per session, so the cost chart uses day strain and colours each
            point by what was logged that day.
          </p>
        </div>
      ) : null}
    </>
  );
}

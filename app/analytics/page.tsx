"use client";

import { useState } from "react";

import { PmcChart } from "@/components/analytics/pmc-chart";
import { HrvTrend, SleepBatteryTrend } from "@/components/analytics/recovery-trends";
import {
  Card,
  CardTitle,
  Chip,
  EmptyState,
  ErrorState,
  Notice,
  PageHeader,
  RefreshButton,
  Segmented,
  Skeleton,
} from "@/components/ui";
import { useLoadable } from "@/hooks/use-loadable";
import { formStatusOf, historyDays, MIN_HISTORY_DAYS, signed, trimmed } from "@/lib/analytics";
import { useAthlete } from "@/lib/auth-context";
import { getPmcHistory } from "@/lib/data/pmc";
import { getRecoveryHistory } from "@/lib/data/recovery";
import { clockTime, localIsoDate } from "@/lib/dates";
import type { FormStatusKey, PmcDay } from "@/lib/types";

const RANGES = [
  { value: 30, label: "30 days" },
  { value: 60, label: "60 days" },
  { value: 90, label: "90 days" },
] as const;

type Range = (typeof RANGES)[number]["value"];

const LONGEST_RANGE = 90;
/** Extra recovery days before the longest range, so the 30-day HRV mean is filled from the first shown day. */
const RECOVERY_DAYS = LONGEST_RANGE + 30;

const STATUS_TONE: Record<FormStatusKey, "run" | "primary" | "caution" | "danger"> = {
  fresh: "run",
  optimal: "primary",
  fatigued: "caution",
  overreaching: "danger",
};

function sumLoad(days: readonly PmcDay[]): number {
  return days.reduce((total, day) => total + day.load, 0);
}

function Kpi({
  label,
  value,
  colour,
  children,
}: {
  label: string;
  value: string;
  colour?: string;
  children?: React.ReactNode;
}) {
  return (
    <Card className="p-4 sm:p-5">
      <p className="flex items-center gap-2 text-xs text-muted">
        {colour ? <span aria-hidden className={`size-2 rounded-full ${colour}`} /> : null}
        {label}
      </p>
      <p className="num mt-2 text-3xl font-medium tracking-tight text-ink">{value}</p>
      <div className="mt-2 min-h-6 text-xs text-muted">{children}</div>
    </Card>
  );
}

export default function AnalyticsPage() {
  const { db, athlete } = useAthlete();
  const [today] = useState(() => localIsoDate());
  const [range, setRange] = useState<Range>(90);

  const pmc = useLoadable(() => getPmcHistory(db, athlete.id, LONGEST_RANGE), athlete.id);
  const recovery = useLoadable(() => getRecoveryHistory(db, RECOVERY_DAYS, today), `${athlete.id}:${today}`);

  const refresh = () => {
    pmc.reload();
    recovery.reload();
  };
  const busy =
    pmc.state.status === "loading" ||
    recovery.state.status === "loading" ||
    (pmc.state.status === "ready" && pmc.state.refreshing) ||
    (recovery.state.status === "ready" && recovery.state.refreshing);

  const allDays = pmc.state.status === "ready" ? pmc.state.data.days : [];
  const days = allDays.slice(-range);
  const latest = allDays[allDays.length - 1] ?? null;
  const history = historyDays(allDays);
  const established = history >= MIN_HISTORY_DAYS;
  const status = latest ? formStatusOf(latest.form) : null;
  const weekLoad = sumLoad(allDays.slice(-7));
  const previousWeekLoad = sumLoad(allDays.slice(-14, -7));
  const weekChange = previousWeekLoad > 0 ? ((weekLoad - previousWeekLoad) / previousWeekLoad) * 100 : null;

  return (
    <>
      <PageHeader
        title="Analytics"
        subtitle={
          <>
            Fitness, fatigue and form, with recovery trends
            {pmc.state.status === "ready" ? (
              <>
                {" · "}Updated <span className="num">{clockTime(pmc.state.loadedAt)}</span>
              </>
            ) : null}
          </>
        }
        actions={
          <>
            <Segmented label="Period" options={RANGES} value={range} onChange={setRange} />
            <RefreshButton onClick={refresh} busy={busy} />
          </>
        }
      />

      {pmc.state.status === "ready" && pmc.state.refreshError ? (
        <p role="alert" className="mb-4 text-sm text-danger">
          {pmc.state.refreshError} Showing the last loaded data.
        </p>
      ) : null}

      <div className="space-y-4">
        {pmc.state.status === "loading" ? (
          <div aria-busy="true" className="space-y-4">
            <span className="sr-only">Calculating fitness and form</span>
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              {[0, 1, 2, 3].map((index) => (
                <Skeleton key={index} className="h-[124px] rounded-2xl" />
              ))}
            </div>
            <Skeleton className="h-[640px] rounded-2xl" />
          </div>
        ) : null}

        {pmc.state.status === "error" ? (
          <Card>
            <CardTitle>Performance Management Chart</CardTitle>
            <ErrorState className="mt-4" message={pmc.state.message} onRetry={pmc.reload} />
          </Card>
        ) : null}

        {pmc.state.status === "ready" && history === 0 ? (
          <Card>
            <CardTitle>Performance Management Chart</CardTitle>
            <EmptyState className="mt-4" title="No training load in the last 90 days">
              Log a workout in the Athlete OS mobile app, or import your activities there. Fitness, fatigue and form are
              calculated from your logged sessions.
            </EmptyState>
          </Card>
        ) : null}

        {pmc.state.status === "ready" && history > 0 && latest ? (
          <>
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              <Kpi label="Fitness (CTL)" value={trimmed(latest.fitness)} colour="bg-run">
                42-day load average
              </Kpi>
              <Kpi label="Fatigue (ATL)" value={trimmed(latest.fatigue)} colour="bg-strength">
                7-day load average
              </Kpi>
              <Kpi label="Form (TSB)" value={signed(latest.form)} colour="bg-form">
                {established && status ? (
                  <Chip tone={STATUS_TONE[status.key]}>{status.label}</Chip>
                ) : (
                  <Chip>
                    Baseline building: <span className="num">{history}</span> of{" "}
                    <span className="num">{MIN_HISTORY_DAYS}</span> days
                  </Chip>
                )}
              </Kpi>
              <Kpi label="Load, last 7 days" value={trimmed(weekLoad, 0)}>
                {weekChange === null ? (
                  "No load in the 7 days before"
                ) : (
                  <>
                    <span className="num text-ink">{signed(weekChange, 0)}%</span> vs the 7 days before
                  </>
                )}
              </Kpi>
            </div>

            <PmcChart days={days} showStatus={established} />

            {days.some((day) => day.includesSample) ? (
              <Notice>Part of this period is calculated from sample workouts, not your own sessions.</Notice>
            ) : null}
            {pmc.state.data.source === "cached" ? (
              <Notice>
                The recalculation failed, so these are the values stored by the last successful calculation.
              </Notice>
            ) : null}
          </>
        ) : null}

        {recovery.state.status === "loading" ? (
          <div className="grid gap-4 xl:grid-cols-2" aria-busy="true">
            <span className="sr-only">Loading recovery trends</span>
            <Skeleton className="h-[380px] rounded-2xl" />
            <Skeleton className="h-[380px] rounded-2xl" />
          </div>
        ) : null}

        {recovery.state.status === "error" ? (
          <Card>
            <CardTitle>HRV &amp; Sleep trends</CardTitle>
            <ErrorState className="mt-4" message={recovery.state.message} onRetry={recovery.reload} />
          </Card>
        ) : null}

        {recovery.state.status === "ready" ? (
          <div className="grid gap-4 xl:grid-cols-2">
            <HrvTrend days={recovery.state.data} range={range} today={today} />
            <SleepBatteryTrend days={recovery.state.data} range={range} today={today} />
          </div>
        ) : null}
      </div>
    </>
  );
}

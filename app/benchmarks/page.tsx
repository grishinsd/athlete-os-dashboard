"use client";

import { useMemo, useState } from "react";

import { AerobicCard, blockLabel, ProgressNote, StrengthCard, VolumeCard } from "@/components/benchmarks/sections";
import { Kpi } from "@/components/kpi";
import { Card, CardTitle, EmptyState, ErrorState, Notice, PageHeader, RefreshButton, Skeleton } from "@/components/ui";
import { useLoadable } from "@/hooks/use-loadable";
import { integer, paceLabel, signed, trimmed } from "@/lib/analytics";
import { useAthlete } from "@/lib/auth-context";
import { BLOCK_DAYS, blockWindows, delta, summariseBlock, type BlockSummary } from "@/lib/benchmarks";
import { getActivePlan } from "@/lib/data/plan";
import { getRecoveryHistory } from "@/lib/data/recovery";
import { getTraining } from "@/lib/data/training";
import { addDays, clockTime, localIsoDate, shortDate } from "@/lib/dates";
import { zone2Ceiling } from "@/lib/performance";

/** Thirteen 4-week blocks, plus up to one more so whole blocks fit whatever day the grid starts on. */
const HISTORY_DAYS = 14 * BLOCK_DAYS;

const SELECT =
  "mt-1.5 block h-11 w-full rounded-lg border border-line bg-bg px-3 text-sm text-ink hover:border-line-strong";

function percentNote(percent: number | null | undefined): string {
  return percent === null || percent === undefined ? "" : ` (${signed(percent)}%)`;
}

export default function BenchmarksPage() {
  const { db, athlete } = useAthlete();
  const [today] = useState(() => localIsoDate());
  const [pickedA, setPickedA] = useState<string | null>(null);
  const [pickedB, setPickedB] = useState<string | null>(null);

  const loaded = useLoadable(
    async () => {
      const [recovery, training, plan] = await Promise.all([
        getRecoveryHistory(db, HISTORY_DAYS, today),
        getTraining(db, athlete.id, HISTORY_DAYS, today),
        // The plan only decides where blocks start; without it they line up with the current week.
        getActivePlan(db).catch(() => null),
      ]);
      return { recovery, training, plan };
    },
    `${athlete.id}:${today}`,
  );
  const data = loaded.state.status === "ready" ? loaded.state.data : null;

  const blocks = useMemo(() => {
    if (!data) {
      return [];
    }
    const earliest = addDays(today, -(HISTORY_DAYS - 1));
    const anchor = data.plan && data.plan.startsOn <= today ? data.plan.startsOn : today;
    const ceiling = zone2Ceiling(data.training.profile);
    const real = data.recovery.filter((day) => !day.isSample);
    const recovery = real.length > 0 ? real : data.recovery;
    return blockWindows(anchor, earliest, today).map((window) =>
      summariseBlock(window, data.training.sessions, recovery, ceiling.bpm),
    );
  }, [data, today]);

  const withData = blocks.filter((block) => block.sessions > 0 || block.strainDays > 0);
  const finished = withData.filter((block) => !block.window.inProgress);
  // Latest finished block against the one before it; an unfinished block is only a fallback.
  const pool = finished.length >= 2 ? finished : withData;
  const defaultB = pool[pool.length - 1] ?? null;
  const defaultA = pool[pool.length - 2] ?? null;
  const find = (start: string | null): BlockSummary | null =>
    blocks.find((block) => block.window.start === start) ?? null;
  const a = find(pickedA) ?? defaultA;
  const b = find(pickedB) ?? defaultB;

  const busy = loaded.state.status === "loading" || (loaded.state.status === "ready" && loaded.state.refreshing);
  const ceiling = data ? zone2Ceiling(data.training.profile) : null;
  const options = [...blocks].reverse();
  const optionLabel = (block: BlockSummary) =>
    `${blockLabel(block.window)} · ${block.sessions} ${block.sessions === 1 ? "session" : "sessions"}${
      block.window.inProgress ? " · in progress" : ""
    }`;

  const tonnage = a && b ? delta(a.tonnageKg, b.tonnageKg) : null;
  const distance = a && b ? delta(a.distanceKm, b.distanceKm) : null;
  const strain = a && b ? delta(a.avgStrain, b.avgStrain) : null;
  const pace = a && b ? delta(a.zone2?.paceSecPerKm ?? null, b.zone2?.paceSecPerKm ?? null) : null;

  return (
    <>
      <PageHeader
        title="Benchmarks"
        subtitle={
          <>
            Two 4-week training blocks side by side: strength, easy-run efficiency, volume and load
            {loaded.state.status === "ready" ? (
              <>
                {" · "}Updated <span className="num">{clockTime(loaded.state.loadedAt)}</span>
              </>
            ) : null}
          </>
        }
        actions={<RefreshButton onClick={loaded.reload} busy={busy} />}
      />

      {loaded.state.status === "ready" && loaded.state.refreshError ? (
        <p role="alert" className="mb-4 text-sm text-danger">
          {loaded.state.refreshError} Showing the last loaded data.
        </p>
      ) : null}

      {loaded.state.status === "loading" ? (
        <div aria-busy="true" className="space-y-4">
          <span className="sr-only">Loading training blocks</span>
          <Skeleton className="h-[132px] rounded-2xl" />
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            {[0, 1, 2, 3].map((index) => (
              <Skeleton key={index} className="h-[124px] rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-[360px] rounded-2xl" />
        </div>
      ) : null}

      {loaded.state.status === "error" ? (
        <Card>
          <CardTitle>Benchmarks</CardTitle>
          <ErrorState className="mt-4" message={loaded.state.message} onRetry={loaded.reload} />
        </Card>
      ) : null}

      {data && (!a || !b) ? (
        <Card>
          <CardTitle>Benchmarks</CardTitle>
          <EmptyState className="mt-4" title="Two blocks with training are needed">
            A block is four weeks, Monday to Sunday. Once sessions are logged in two different blocks of the last year,
            they can be compared here.
          </EmptyState>
        </Card>
      ) : null}

      {data && a && b && ceiling ? (
        <div className="space-y-4">
          <Card aria-labelledby="blocks-title">
            <CardTitle>
              <span id="blocks-title">Blocks to compare</span>
            </CardTitle>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium text-ink">
                Block A, the baseline
                <select
                  value={a.window.start}
                  onChange={(event) => setPickedA(event.target.value)}
                  className={SELECT}
                >
                  {options.map((block) => (
                    <option key={block.window.start} value={block.window.start}>
                      {optionLabel(block)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium text-ink">
                Block B, compared against it
                <select
                  value={b.window.start}
                  onChange={(event) => setPickedB(event.target.value)}
                  className={SELECT}
                >
                  {options.map((block) => (
                    <option key={block.window.start} value={block.window.start}>
                      {optionLabel(block)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="mt-3 text-xs text-muted">
              Blocks run Monday to Sunday for four weeks.{" "}
              {data.plan && data.plan.startsOn <= today
                ? `They are counted from ${shortDate(data.plan.startsOn)}, the start of your active plan "${data.plan.title}".`
                : "They are counted back from the current week, so the latest finished block ended last Sunday."}
            </p>
          </Card>

          {a.window.start === b.window.start ? (
            <Notice>Block A and block B are the same block, so every change is zero. Pick two different blocks.</Notice>
          ) : null}
          <ProgressNote a={a} b={b} />
          {data.training.sampleOnly ? (
            <Notice>These sessions are sample data, not your own training.</Notice>
          ) : null}

          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Kpi label="Lifting tonnage, block B" value={integer(b.tonnageKg)} unit="kg">
              {tonnage ? (
                <>
                  <span className="num text-ink">
                    {tonnage.change > 0 ? "+" : ""}
                    {integer(tonnage.change)} kg{percentNote(tonnage.percent)}
                  </span>{" "}
                  against block A
                </>
              ) : null}
            </Kpi>
            <Kpi label="Running distance, block B" value={trimmed(b.distanceKm)} unit="km">
              {distance ? (
                <>
                  <span className="num text-ink">
                    {signed(distance.change)} km{percentNote(distance.percent)}
                  </span>{" "}
                  against block A
                </>
              ) : null}
            </Kpi>
            <Kpi label="Average day strain, block B" value={b.avgStrain === null ? "—" : trimmed(b.avgStrain)}>
              {strain ? (
                <>
                  <span className="num text-ink">
                    {signed(strain.change)}
                    {percentNote(strain.percent)}
                  </span>{" "}
                  against block A
                </>
              ) : (
                "No WHOOP strain in one of the blocks"
              )}
            </Kpi>
            <Kpi
              label="Zone 2 pace, block B"
              value={b.zone2 ? paceLabel(b.zone2.paceSecPerKm) : "—"}
              unit={b.zone2 ? "/km" : undefined}
            >
              {pace ? (
                Math.round(pace.change) === 0 ? (
                  "Same as block A"
                ) : (
                  <>
                    <span className="num text-ink">{Math.abs(Math.round(pace.change))} s/km</span>{" "}
                    {pace.change < 0 ? "faster" : "slower"} than block A
                  </>
                )
              ) : (
                "No Zone 2 runs in one of the blocks"
              )}
            </Kpi>
          </div>

          <StrengthCard a={a} b={b} />
          <div className="grid items-start gap-4 xl:grid-cols-2">
            <AerobicCard a={a} b={b} ceiling={ceiling} />
            <VolumeCard a={a} b={b} />
          </div>
        </div>
      ) : null}
    </>
  );
}

"use client";

import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";

import { AXIS_TICK, CHART, LegendItem } from "@/components/analytics/chart-kit";
import { ChartFrame, DatumTooltip } from "@/components/performance/charts";
import { Card, CardTitle, Chip, EmptyState, Segmented } from "@/components/ui";
import { integer, paceLabel, signed, trimmed } from "@/lib/analytics";
import {
  BLOCK_DAYS,
  compareLifts,
  delta,
  LIFT_VERDICT,
  MAX_E1RM_REPS,
  type BlockSummary,
  type BlockWindow,
  type LiftStat,
} from "@/lib/benchmarks";
import { cn } from "@/lib/cn";
import { shortDate } from "@/lib/dates";
import type { Zone2Ceiling } from "@/lib/performance";

const COLOUR_A = CHART.fitness;
const COLOUR_B = CHART.primary;
const DASH = "—";

/** `Nov 30 – Dec 27, 2026`. */
export function blockLabel(window: BlockWindow): string {
  return `${shortDate(window.start)} – ${shortDate(window.end)}, ${window.end.slice(0, 4)}`;
}

type Tone = "good" | "bad" | "neutral";

const TONE_CLASS: Record<Tone, string> = { good: "text-primary", bad: "text-caution", neutral: "text-ink" };

type Row = {
  label: string;
  hint?: string;
  a: string;
  b: string;
  change: string;
  tone?: Tone;
};

const ROW_GRID = "grid grid-cols-3 gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1.6fr)_1fr_1fr_1.2fr]";

/** Block A, block B and the change, one metric per row. On phones the metric name sits above its three values. */
function CompareRows({ rows }: { rows: readonly Row[] }) {
  return (
    <div className="mt-4">
      <div aria-hidden className={cn(ROW_GRID, "hidden border-b border-line pb-2 text-xs text-muted sm:grid")}>
        <span>Metric</span>
        <span className="text-right">Block A</span>
        <span className="text-right">Block B</span>
        <span className="text-right">Change</span>
      </div>
      <dl className="divide-y divide-line">
        {rows.map((row) => (
          <div key={row.label} className={cn(ROW_GRID, "py-3 sm:items-baseline")}>
            <dt className="col-span-3 text-sm text-ink sm:col-span-1">
              {row.label}
              {row.hint ? <span className="block text-xs text-muted">{row.hint}</span> : null}
            </dt>
            <dd className="num text-sm text-ink sm:text-right">
              <span className="mr-1.5 text-xs text-muted sm:sr-only">A</span>
              {row.a}
            </dd>
            <dd className="num text-sm text-ink sm:text-right">
              <span className="mr-1.5 text-xs text-muted sm:sr-only">B</span>
              {row.b}
            </dd>
            <dd className={cn("num text-right text-sm", TONE_CLASS[row.tone ?? "neutral"])}>
              <span className="sr-only">Change </span>
              {row.change}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function percentText(percent: number | null): string {
  return percent === null ? "" : ` (${signed(percent)}%)`;
}

/** Notes shown when either block is still running, so totals are not read as final. */
export function ProgressNote({ a, b }: { a: BlockSummary; b: BlockSummary }) {
  const running = [
    { name: "Block A", window: a.window },
    { name: "Block B", window: b.window },
  ].filter((entry) => entry.window.inProgress);
  if (running.length === 0) {
    return null;
  }
  return (
    <p className="rounded-lg border border-caution/30 bg-caution/10 px-3 py-2 text-xs text-caution">
      {running
        .map((entry) => `${entry.name} is still in progress (day ${entry.window.daysElapsed} of ${BLOCK_DAYS})`)
        .join("; ")}
      . Its totals cover the days so far, so they read low against a finished block.
    </p>
  );
}

function e1rmText(lift: LiftStat): string {
  return lift.bestE1rm === null ? DASH : trimmed(lift.bestE1rm);
}

function setText(lift: LiftStat): string {
  return lift.bestSet ? `${trimmed(lift.bestSet.weightKg)} × ${lift.bestSet.reps}` : `over ${MAX_E1RM_REPS} reps`;
}

function rpeText(lift: LiftStat): string {
  return lift.avgRpe === null ? DASH : `${trimmed(lift.avgRpe)}${lift.rpeSource === "session" ? "*" : ""}`;
}

const LIFT_GRID =
  "lg:grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1.3fr)_minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1.7fr)] lg:items-center lg:gap-x-4";

const SHOWN_LIFTS = 12;

/** Estimated one-rep max against average RPE for the lifts logged in both blocks. */
export function StrengthCard({ a, b }: { a: BlockSummary; b: BlockSummary }) {
  const { lifts, onlyInOne } = compareLifts(a, b);
  const shown = lifts.slice(0, SHOWN_LIFTS);
  const usesSessionRpe = shown.some((lift) => lift.a.rpeSource === "session" || lift.b.rpeSource === "session");
  const stronger = lifts.filter((lift) => lift.e1rmChangePercent !== null && lift.e1rmChangePercent >= 1).length;

  return (
    <Card aria-labelledby="strength-title">
      <CardTitle>
        <span id="strength-title">Strength progress</span>
      </CardTitle>
      <p className="mt-1 max-w-3xl text-xs text-muted">
        Best estimated one-rep max of each block (Epley: weight × (1 + reps / 30), sets of up to {MAX_E1RM_REPS} reps)
        beside the average RPE logged for that lift. A higher estimate at the same or lower RPE is real progress; a
        higher estimate at higher RPE may only be a harder effort.
      </p>

      {lifts.length === 0 ? (
        <EmptyState className="mt-4" title="No lift was logged in both blocks">
          A lift is compared when both blocks have at least one set of it with a weight and a rep count.
          {onlyInOne > 0 ? ` ${onlyInOne} ${onlyInOne === 1 ? "lift appears" : "lifts appear"} in only one of the two blocks.` : ""}
        </EmptyState>
      ) : (
        <>
          <div aria-hidden className={cn(LIFT_GRID, "mt-4 hidden border-b border-line pb-2 text-xs text-muted")}>
            <span>Lift</span>
            <span>Estimated 1RM, A → B</span>
            <span>Change</span>
            <span>Average RPE, A → B</span>
            <span>Reading</span>
          </div>
          <ul className="mt-4 divide-y divide-line lg:mt-0">
            {shown.map((lift) => {
              const verdict = lift.verdict ? LIFT_VERDICT[lift.verdict] : null;
              const up = lift.e1rmChangeKg !== null && lift.e1rmChangeKg > 0;
              const down = lift.e1rmChangeKg !== null && lift.e1rmChangeKg < 0;
              return (
                <li key={lift.exerciseId} className={cn(LIFT_GRID, "space-y-1.5 py-3 lg:space-y-0")}>
                  <p className="min-w-0 text-sm font-medium text-ink">
                    <span className="block truncate" title={lift.title}>
                      {lift.title}
                    </span>
                    <span className="block text-xs font-normal text-muted">
                      {lift.a.sets} and {lift.b.sets} sets
                    </span>
                  </p>
                  <p className="text-sm text-ink">
                    <span className="mr-1.5 text-xs text-muted lg:hidden">Estimated 1RM</span>
                    <span className="num">
                      {e1rmText(lift.a)} → {e1rmText(lift.b)} kg
                    </span>
                    <span className="num block text-xs text-muted">
                      {setText(lift.a)} → {setText(lift.b)}
                    </span>
                  </p>
                  <p className={cn("num text-sm", up ? "text-primary" : down ? "text-caution" : "text-ink")}>
                    <span className="mr-1.5 text-xs text-muted lg:hidden">Change</span>
                    {lift.e1rmChangeKg === null
                      ? DASH
                      : `${signed(lift.e1rmChangeKg)} kg${percentText(lift.e1rmChangePercent)}`}
                  </p>
                  <p className="text-sm text-ink">
                    <span className="mr-1.5 text-xs text-muted lg:hidden">Average RPE</span>
                    <span className="num">
                      {rpeText(lift.a)} → {rpeText(lift.b)}
                    </span>
                    {lift.rpeChange === null ? null : (
                      <span className="num ml-1.5 text-xs text-muted">({signed(lift.rpeChange)})</span>
                    )}
                  </p>
                  <p>
                    {verdict ? (
                      <Chip tone={verdict.tone} className="whitespace-normal text-left">
                        {verdict.label}
                      </Chip>
                    ) : (
                      <span className="text-xs text-muted">No estimate: sets above {MAX_E1RM_REPS} reps</span>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
          <p className="mt-4 text-sm text-muted">
            <span className="num text-ink">{stronger}</span> of <span className="num text-ink">{lifts.length}</span>{" "}
            {lifts.length === 1 ? "lift has" : "lifts have"} a higher estimate in block B.
            {lifts.length > shown.length ? ` The ${shown.length} lifts with the most sets are shown.` : ""}
            {onlyInOne > 0
              ? ` ${onlyInOne} more ${onlyInOne === 1 ? "lift was" : "lifts were"} logged in only one block.`
              : ""}
            {usesSessionRpe ? " * No set RPE was logged, so the session RPE is used." : ""}
          </p>
        </>
      )}
    </Card>
  );
}

const CEILING_TEXT: Record<Zone2Ceiling["source"], (bpm: number | null) => string> = {
  zones: (bpm) => `up to ${bpm} bpm, the top of your Zone 2`,
  threshold: (bpm) => `up to ${bpm} bpm, 89% of your threshold heart rate`,
  max: (bpm) => `up to ${bpm} bpm, 78% of your maximum heart rate`,
  none: () => "of any value, because no heart-rate zones are set in your profile",
};

/** Average pace of easy runs at Zone 2 heart rate in each block. */
export function AerobicCard({ a, b, ceiling }: { a: BlockSummary; b: BlockSummary; ceiling: Zone2Ceiling }) {
  const za = a.zone2;
  const zb = b.zone2;
  const pace = delta(za?.paceSecPerKm ?? null, zb?.paceSecPerKm ?? null);
  const hr = delta(za?.avgHr ?? null, zb?.avgHr ?? null);
  const ef = delta(za?.ef ?? null, zb?.ef ?? null);

  const rows: Row[] = [
    {
      label: "Average pace",
      hint: "min/km, total time over total distance",
      a: za ? paceLabel(za.paceSecPerKm) : DASH,
      b: zb ? paceLabel(zb.paceSecPerKm) : DASH,
      change: pace
        ? Math.round(pace.change) === 0
          ? "Same"
          : `${Math.abs(Math.round(pace.change))} s/km ${pace.change < 0 ? "faster" : "slower"}`
        : DASH,
      tone: pace && Math.round(pace.change) !== 0 ? (pace.change < 0 ? "good" : "bad") : "neutral",
    },
    {
      label: "Average heart rate",
      hint: "bpm, weighted by time",
      a: za ? trimmed(za.avgHr, 0) : DASH,
      b: zb ? trimmed(zb.avgHr, 0) : DASH,
      change: hr ? `${signed(hr.change, 0)} bpm` : DASH,
    },
    {
      label: "Efficiency factor",
      hint: "metres per minute per heartbeat",
      a: za ? za.ef.toFixed(2) : DASH,
      b: zb ? zb.ef.toFixed(2) : DASH,
      change: ef ? `${signed(ef.change, 2)}${percentText(ef.percent)}` : DASH,
      tone: ef && Math.abs(ef.change) >= 0.005 ? (ef.change > 0 ? "good" : "bad") : "neutral",
    },
    {
      label: "Zone 2 distance",
      hint: `km over ${za?.runs ?? 0} and ${zb?.runs ?? 0} run days`,
      a: za ? trimmed(za.distanceKm) : DASH,
      b: zb ? trimmed(zb.distanceKm) : DASH,
      change: za && zb ? `${signed(zb.distanceKm - za.distanceKm)} km` : DASH,
    },
  ];

  let reading: string;
  if (!za || !zb || !pace || !hr || !ef) {
    reading = "Both blocks need at least one Zone 2 run with pace and heart rate before the two can be compared.";
  } else if (ef.change >= 0.005) {
    reading =
      pace.change < 0 && hr.change <= 1
        ? "Easy pace got faster without a higher heart rate: aerobic efficiency improved."
        : "More speed for each heartbeat in block B: aerobic efficiency improved.";
  } else if (ef.change <= -0.005) {
    reading = "Less speed for each heartbeat in block B. Heat, hills, fatigue or a short block can cause this.";
  } else {
    reading = "Speed for each heartbeat is the same in both blocks.";
  }

  return (
    <Card aria-labelledby="aerobic-title">
      <CardTitle>
        <span id="aerobic-title">Aerobic efficiency</span>
      </CardTitle>
      <p className="mt-1 text-xs text-muted">
        Runs of at least 2 km with an average heart rate {CEILING_TEXT[ceiling.source](ceiling.bpm)}. The same rule as
        the Performance page.
      </p>
      {!za && !zb ? (
        <EmptyState className="mt-4" title="No Zone 2 runs in either block">
          A run counts when it has both an average pace and an average heart rate. Import your runs in the Athlete OS
          mobile app.
        </EmptyState>
      ) : (
        <>
          <CompareRows rows={rows} />
          <p className="mt-4 text-sm text-muted">{reading}</p>
        </>
      )}
    </Card>
  );
}

const WEEK_METRICS = [
  { value: "tonnage", label: "Tonnage" },
  { value: "distance", label: "Distance" },
  { value: "strain", label: "Strain" },
] as const;

type WeekMetric = (typeof WEEK_METRICS)[number]["value"];

const WEEK_UNIT: Record<WeekMetric, { name: string; suffix: string; digits: number }> = {
  tonnage: { name: "Lifting tonnage", suffix: " kg", digits: 0 },
  distance: { name: "Running distance", suffix: " km", digits: 1 },
  strain: { name: "Average day strain", suffix: "", digits: 1 },
};

type WeekDatum = { label: string; a: number | null; b: number | null };

/** Net change in lifting tonnage, running distance and day strain, with a week-by-week view. */
export function VolumeCard({ a, b }: { a: BlockSummary; b: BlockSummary }) {
  const [metric, setMetric] = useState<WeekMetric>("tonnage");
  const tonnage = delta(a.tonnageKg, b.tonnageKg);
  const distance = delta(a.distanceKm, b.distanceKm);
  const strain = delta(a.avgStrain, b.avgStrain);
  const rpe = delta(a.avgSessionRpe, b.avgSessionRpe);

  const rows: Row[] = [
    {
      label: "Lifting tonnage",
      hint: "kg, weight × reps over every weighted set",
      a: integer(a.tonnageKg),
      b: integer(b.tonnageKg),
      change: tonnage ? `${tonnage.change > 0 ? "+" : ""}${integer(tonnage.change)} kg${percentText(tonnage.percent)}` : DASH,
    },
    {
      label: "Running distance",
      hint: `km over ${a.runs} and ${b.runs} sessions with a run`,
      a: trimmed(a.distanceKm),
      b: trimmed(b.distanceKm),
      change: distance ? `${signed(distance.change)} km${percentText(distance.percent)}` : DASH,
    },
    {
      label: "Average day strain",
      hint: `WHOOP, 0 to 21, over ${a.strainDays} and ${b.strainDays} days`,
      a: a.avgStrain === null ? DASH : trimmed(a.avgStrain),
      b: b.avgStrain === null ? DASH : trimmed(b.avgStrain),
      change: strain ? `${signed(strain.change)}${percentText(strain.percent)}` : DASH,
    },
    {
      label: "Sessions logged",
      a: String(a.sessions),
      b: String(b.sessions),
      change: signed(b.sessions - a.sessions, 0),
    },
    {
      label: "Weighted strength sets",
      a: String(a.strengthSets),
      b: String(b.strengthSets),
      change: signed(b.strengthSets - a.strengthSets, 0),
    },
    {
      label: "Average session RPE",
      a: a.avgSessionRpe === null ? DASH : trimmed(a.avgSessionRpe),
      b: b.avgSessionRpe === null ? DASH : trimmed(b.avgSessionRpe),
      change: rpe ? signed(rpe.change) : DASH,
    },
  ];

  const valueOf = (summary: BlockSummary, index: number): number | null => {
    const week = summary.weeks[index];
    return metric === "tonnage" ? week.tonnageKg : metric === "distance" ? week.distanceKm : week.avgStrain;
  };
  const weeks: WeekDatum[] = a.weeks.map((week, index) => ({
    label: `Week ${week.week}`,
    a: valueOf(a, index),
    b: valueOf(b, index),
  }));
  const unit = WEEK_UNIT[metric];
  const format = (value: number | null) =>
    value === null ? "No reading" : `${unit.digits === 0 ? integer(value) : trimmed(value, unit.digits)}${unit.suffix}`;
  const describe = (datum: WeekDatum) => ({
    title: `${datum.label} · ${unit.name}`,
    rows: [
      { label: "Block A", value: format(datum.a), colour: COLOUR_A },
      { label: "Block B", value: format(datum.b), colour: COLOUR_B },
    ],
  });
  const hasBars = weeks.some((week) => (week.a ?? 0) > 0 || (week.b ?? 0) > 0);

  return (
    <Card aria-labelledby="volume-load-title">
      <CardTitle>
        <span id="volume-load-title">Volume and load</span>
      </CardTitle>
      <p className="mt-1 text-xs text-muted">Net change from block A to block B. Bodyweight sets carry no tonnage.</p>
      <CompareRows rows={rows} />

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-4">
          <LegendItem label="Block A" colour={COLOUR_A} shape="bar" />
          <LegendItem label="Block B" colour={COLOUR_B} shape="bar" />
        </div>
        <Segmented label="Weekly metric" options={WEEK_METRICS} value={metric} onChange={setMetric} />
      </div>
      {hasBars ? (
        <ChartFrame label={`Bar chart of ${unit.name.toLowerCase()} per week of each block`}>
          <BarChart data={weeks} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={4}>
            <CartesianGrid stroke={CHART.line} vertical={false} />
            <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: CHART.line }} />
            <YAxis
              tick={AXIS_TICK}
              tickLine={false}
              axisLine={false}
              width={metric === "tonnage" ? 52 : 40}
              tickFormatter={(value: number) => (metric === "tonnage" ? integer(value) : String(value))}
            />
            <Tooltip
              content={<DatumTooltip<WeekDatum> describe={describe} />}
              cursor={{ fill: CHART.line, fillOpacity: 0.5 }}
              isAnimationActive={false}
            />
            <Bar dataKey="a" name="Block A" fill={COLOUR_A} radius={[3, 3, 0, 0]} maxBarSize={36} isAnimationActive={false} />
            <Bar dataKey="b" name="Block B" fill={COLOUR_B} radius={[3, 3, 0, 0]} maxBarSize={36} isAnimationActive={false} />
          </BarChart>
        </ChartFrame>
      ) : (
        <EmptyState className="mt-4" title={`No ${unit.name.toLowerCase()} in either block`} />
      )}
    </Card>
  );
}

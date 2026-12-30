"use client";

import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { AXIS_TICK, CHART, LegendItem, type TooltipRow } from "@/components/analytics/chart-kit";
import { Card, CardTitle, EmptyState, Segmented } from "@/components/ui";
import { describeCorrelation, paceLabel, signed, trimmed } from "@/lib/analytics";
import { isoDateOfDay, shortDate, weekdayDate } from "@/lib/dates";
import {
  costTrend,
  HARD_STRAIN,
  type CostPoint,
  type DayKind,
  type EfPoint,
  type WeekVolume,
  type Zone2Ceiling,
} from "@/lib/performance";
import { mean } from "@/lib/stats";

const KIND_COLOUR: Record<DayKind, string> = {
  run: CHART.fitness,
  strength: CHART.fatigue,
  hybrid: CHART.form,
  none: CHART.muted,
};

const KIND_LABEL: Record<DayKind, string> = {
  run: "Run",
  strength: "Strength",
  hybrid: "Hybrid",
  none: "No session logged",
};

const KINDS: readonly DayKind[] = ["run", "strength", "hybrid", "none"];

/**
 * Tooltip for charts whose points are objects. Recharts clones this element
 * and passes `active` and `payload`; `describe` turns the hovered point into a
 * title and rows.
 */
export function DatumTooltip<T>({
  active,
  payload,
  describe,
}: {
  active?: boolean;
  payload?: readonly { payload?: T }[];
  describe: (datum: T) => { title: string; rows: TooltipRow[] };
}) {
  const datum = payload?.[0]?.payload;
  if (!active || datum === undefined) {
    return null;
  }
  const { title, rows } = describe(datum);
  return (
    <div className="min-w-44 rounded-lg border border-line-strong bg-raised px-3 py-2.5 shadow-lg shadow-black/40">
      <p className="text-xs font-medium text-ink">{title}</p>
      <ul className="mt-1.5 space-y-1">
        {rows.map((row) => (
          <li key={row.label} className="flex items-baseline justify-between gap-4 text-xs">
            <span className="flex items-center gap-1.5 text-muted">
              {row.colour ? (
                <span aria-hidden className="size-2 rounded-full" style={{ background: row.colour }} />
              ) : null}
              {row.label}
            </span>
            <span className="num text-ink">{row.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ChartFrame({ children, label }: { children: React.ReactElement; label: string }) {
  return (
    <div className="relative mt-4 h-[280px]" role="img" aria-label={label}>
      <div className="absolute inset-0">
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

const COST_MODES = [
  { value: "hard", label: `Strain above ${HARD_STRAIN}` },
  { value: "all", label: "All days" },
] as const;

type CostMode = (typeof COST_MODES)[number]["value"];

/** Day strain against the fall in HRV the next morning. */
export function WorkoutCostCard({ points }: { points: readonly CostPoint[] }) {
  const [mode, setMode] = useState<CostMode>("hard");
  const shown = useMemo(
    () => (mode === "hard" ? points.filter((point) => point.strain > HARD_STRAIN) : [...points]),
    [mode, points],
  );
  const trend = useMemo(() => costTrend(shown), [shown]);
  const averageDrop = mean(shown.map((point) => point.dropPercent));
  const kinds = KINDS.filter((kind) => shown.some((point) => point.kind === kind));

  const low = mode === "hard" ? HARD_STRAIN : Math.max(0, Math.floor(Math.min(...shown.map((point) => point.strain), 21)));
  const high = 21;
  const drops = shown.map((point) => point.dropPercent);
  const yLow = Math.floor(Math.min(-10, ...drops) / 10) * 10;
  const yHigh = Math.ceil(Math.max(10, ...drops) / 10) * 10;

  const describe = (point: CostPoint) => ({
    title: weekdayDate(point.date),
    rows: [
      { label: "Day strain", value: trimmed(point.strain), colour: KIND_COLOUR[point.kind] },
      { label: "HRV next morning", value: `${trimmed(point.nextHrv, 0)} ms` },
      { label: "7-day HRV mean", value: `${trimmed(point.baselineHrv, 0)} ms` },
      { label: point.dropPercent >= 0 ? "HRV drop" : "HRV rise", value: `${trimmed(Math.abs(point.dropPercent))}%` },
      { label: "Logged", value: KIND_LABEL[point.kind] },
    ],
  });

  return (
    <Card aria-labelledby="cost-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>
            <span id="cost-title">Workout cost</span>
          </CardTitle>
          <p className="mt-1 max-w-xl text-xs text-muted">
            WHOOP day strain against how far HRV fell the next morning, compared with the mean of the 7 days up to the
            training day. Above zero is a drop.
          </p>
        </div>
        <Segmented label="Days shown" options={COST_MODES} value={mode} onChange={setMode} />
      </div>

      {shown.length === 0 ? (
        <EmptyState
          className="mt-4"
          title={mode === "hard" ? `No days with strain above ${HARD_STRAIN} in this period` : "No days to plot in this period"}
        >
          A day is plotted when it has WHOOP strain, an HRV reading the next morning and at least 3 HRV readings in the
          week before. {mode === "hard" && points.length > 0 ? "Switch to All days to see lighter days." : ""}
        </EmptyState>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
            {kinds.map((kind) => (
              <LegendItem key={kind} label={KIND_LABEL[kind]} colour={KIND_COLOUR[kind]} shape="bar" />
            ))}
            {trend ? <LegendItem label="Trend" colour={CHART.ink} shape="dashed" /> : null}
          </div>
          <ChartFrame label="Scatter plot of day strain against next-morning HRV drop">
            <ScatterChart margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
              <CartesianGrid stroke={CHART.line} />
              <XAxis
                type="number"
                dataKey="strain"
                name="Day strain"
                domain={[low, high]}
                allowDecimals={false}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={{ stroke: CHART.line }}
              />
              <YAxis
                type="number"
                dataKey="dropPercent"
                name="HRV drop"
                domain={[yLow, yHigh]}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={false}
                width={44}
                tickFormatter={(value: number) => `${value}%`}
              />
              <ReferenceLine y={0} stroke={CHART.lineStrong} />
              {trend ? (
                <ReferenceLine
                  segment={[
                    { x: low, y: trend.intercept + trend.slope * low },
                    { x: high, y: trend.intercept + trend.slope * high },
                  ]}
                  stroke={CHART.ink}
                  strokeDasharray="5 5"
                  ifOverflow="hidden"
                />
              ) : null}
              <Tooltip
                content={<DatumTooltip<CostPoint> describe={describe} />}
                cursor={{ stroke: CHART.lineStrong, strokeDasharray: "3 3" }}
                isAnimationActive={false}
              />
              {kinds.map((kind) => (
                <Scatter
                  key={kind}
                  name={KIND_LABEL[kind]}
                  data={shown.filter((point) => point.kind === kind)}
                  fill={KIND_COLOUR[kind]}
                  fillOpacity={0.85}
                  isAnimationActive={false}
                />
              ))}
            </ScatterChart>
          </ChartFrame>
          <p className="mt-1 text-center text-xs text-muted">Day strain (0 to 21)</p>
          <p className="mt-4 text-sm text-muted">
            <span className="num text-ink">{shown.length}</span> {shown.length === 1 ? "day" : "days"}
            {averageDrop === null ? null : (
              <>
                , next-morning HRV{" "}
                <span className="num text-ink">
                  {averageDrop >= 0 ? "down" : "up"} {trimmed(Math.abs(averageDrop))}%
                </span>{" "}
                on average
              </>
            )}
            .{" "}
            {trend ? (
              <>
                Each extra point of strain goes with an HRV drop{" "}
                <span className="num text-ink">{trimmed(Math.abs(trend.slope))}</span> points{" "}
                {trend.slope >= 0 ? "larger" : "smaller"} (
                <span className="num text-ink">r = {trend.r.toFixed(2)}</span>, {describeCorrelation(trend.r)} link).
              </>
            ) : (
              "A trend line needs 5 days."
            )}
          </p>
        </>
      )}
    </Card>
  );
}

const CEILING_NOTE: Record<Zone2Ceiling["source"], (bpm: number | null) => string> = {
  zones: (bpm) => `Runs with an average heart rate up to ${bpm} bpm, the top of your Zone 2.`,
  threshold: (bpm) => `Runs with an average heart rate up to ${bpm} bpm, 89% of your threshold heart rate.`,
  max: (bpm) => `Runs with an average heart rate up to ${bpm} bpm, 78% of your maximum heart rate.`,
  none: () => "No heart-rate zones are set in your profile, so every run with pace and heart rate is included.",
};

/** Aerobic efficiency of easy runs over time. */
export function EfficiencyCard({
  points,
  ceiling,
  from,
  to,
}: {
  points: readonly EfPoint[];
  ceiling: Zone2Ceiling;
  /** Day numbers of the first and last day on the axis. */
  from: number;
  to: number;
}) {
  const first = points[0] ?? null;
  const last = points[points.length - 1] ?? null;
  const firstTrend = points.find((point) => point.trend !== null)?.trend ?? null;
  const lastTrend = [...points].reverse().find((point) => point.trend !== null)?.trend ?? null;
  const change = firstTrend !== null && lastTrend !== null && firstTrend > 0 ? ((lastTrend - firstTrend) / firstTrend) * 100 : null;
  const values = points.map((point) => point.ef);
  const yLow = values.length > 0 ? Math.floor((Math.min(...values) - 0.05) * 10) / 10 : 0;
  const yHigh = values.length > 0 ? Math.ceil((Math.max(...values) + 0.05) * 10) / 10 : 2;

  const describe = (point: EfPoint) => ({
    title: weekdayDate(point.date),
    rows: [
      { label: "Efficiency factor", value: point.ef.toFixed(2), colour: CHART.primary },
      ...(point.trend === null ? [] : [{ label: "28-day mean", value: point.trend.toFixed(2), colour: CHART.ink }]),
      { label: "Pace", value: `${paceLabel(point.paceSecPerKm)} /km` },
      { label: "Average HR", value: `${trimmed(point.avgHr, 0)} bpm` },
      { label: "Distance", value: `${trimmed(point.distanceKm)} km` },
    ],
  });

  return (
    <Card aria-labelledby="ef-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>
            <span id="ef-title">Aerobic efficiency factor</span>
          </CardTitle>
          <p className="mt-1 max-w-xl text-xs text-muted">
            Speed in metres per minute divided by average heart rate. A rising line means more speed for the same
            heartbeat. {CEILING_NOTE[ceiling.source](ceiling.bpm)}
          </p>
        </div>
        {points.length > 0 && (
          <div className="flex flex-wrap gap-4">
            <LegendItem label="Run" colour={CHART.primary} />
            <LegendItem label="28-day mean" colour={CHART.ink} shape="dashed" />
          </div>
        )}
      </div>

      {points.length === 0 ? (
        <EmptyState className="mt-4" title="No Zone 2 runs with pace and heart rate in this period">
          A run counts when it is at least 2 km and has both an average pace and an average heart rate
          {ceiling.bpm === null ? "." : ` at or under ${ceiling.bpm} bpm.`} Import your runs in the Athlete OS mobile
          app.
        </EmptyState>
      ) : (
        <>
          <ChartFrame label="Line chart of aerobic efficiency factor per run">
            <LineChart data={[...points]} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={CHART.line} vertical={false} />
              <XAxis
                type="number"
                dataKey="day"
                domain={[from, to]}
                tickFormatter={(value: number) => shortDate(isoDateOfDay(value))}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={{ stroke: CHART.line }}
                tickCount={6}
                minTickGap={40}
              />
              <YAxis
                type="number"
                domain={[yLow, yHigh]}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={false}
                width={40}
                tickFormatter={(value: number) => value.toFixed(1)}
              />
              <Tooltip
                content={<DatumTooltip<EfPoint> describe={describe} />}
                cursor={{ stroke: CHART.lineStrong, strokeWidth: 1 }}
                isAnimationActive={false}
              />
              <Line
                type="linear"
                dataKey="ef"
                stroke={CHART.primary}
                strokeWidth={1.5}
                strokeOpacity={0.55}
                dot={{ r: 3, fill: CHART.primary, strokeWidth: 0 }}
                activeDot={{ r: 5, strokeWidth: 0 }}
                isAnimationActive={false}
              />
              <Line
                type="linear"
                dataKey="trend"
                stroke={CHART.ink}
                strokeWidth={2}
                strokeDasharray="5 5"
                dot={false}
                activeDot={false}
                connectNulls
                isAnimationActive={false}
              />
            </LineChart>
          </ChartFrame>
          <p className="mt-4 text-sm text-muted">
            <span className="num text-ink">{points.length}</span> {points.length === 1 ? "run" : "runs"}
            {first && last && points.length > 1 ? (
              <>
                , from <span className="num text-ink">{first.ef.toFixed(2)}</span> on {shortDate(first.date)} to{" "}
                <span className="num text-ink">{last.ef.toFixed(2)}</span> on {shortDate(last.date)}
              </>
            ) : null}
            .{" "}
            {change === null ? (
              "The 28-day mean needs 3 runs inside 28 days."
            ) : (
              <>
                The 28-day mean moved <span className="num text-ink">{signed(change)}%</span> over the period.
              </>
            )}{" "}
            Pace-based only: running power is not stored.
          </p>
        </>
      )}
    </Card>
  );
}

/** Running distance per Monday week. */
export function VolumeCard({ weeks }: { weeks: readonly WeekVolume[] }) {
  const total = weeks.reduce((sum, week) => sum + week.distanceKm, 0);
  const full = weeks.filter((week) => !week.partial);
  const average = mean(full.map((week) => week.distanceKm));
  const peak = weeks.reduce<WeekVolume | null>(
    (best, week) => (best === null || week.distanceKm > best.distanceKm ? week : best),
    null,
  );

  const describe = (week: WeekVolume) => ({
    title: `Week of ${shortDate(week.weekStart)}${week.partial ? " (so far)" : ""}`,
    rows: [
      { label: "Distance", value: `${trimmed(week.distanceKm)} km`, colour: CHART.fitness },
      { label: "Runs", value: String(week.runs) },
    ],
  });

  return (
    <Card aria-labelledby="volume-title">
      <CardTitle>
        <span id="volume-title">Weekly running distance</span>
      </CardTitle>
      <p className="mt-1 text-xs text-muted">Kilometres per week, Monday to Sunday.</p>

      {total === 0 ? (
        <EmptyState className="mt-4" title="No runs in this period">
          Log or import a run in the Athlete OS mobile app. Weekly distance appears here.
        </EmptyState>
      ) : (
        <>
          <ChartFrame label="Bar chart of running distance per week">
            <BarChart data={[...weeks]} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={CHART.line} vertical={false} />
              <XAxis
                dataKey="weekStart"
                tickFormatter={shortDate}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={{ stroke: CHART.line }}
                minTickGap={24}
              />
              <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={40} />
              <Tooltip
                content={<DatumTooltip<WeekVolume> describe={describe} />}
                cursor={{ fill: CHART.line, fillOpacity: 0.5 }}
                isAnimationActive={false}
              />
              <Bar dataKey="distanceKm" radius={[3, 3, 0, 0]} maxBarSize={36} isAnimationActive={false}>
                {weeks.map((week) => (
                  <Cell key={week.weekStart} fill={CHART.fitness} fillOpacity={week.partial ? 0.45 : 1} />
                ))}
              </Bar>
            </BarChart>
          </ChartFrame>
          <p className="mt-4 text-sm text-muted">
            <span className="num text-ink">{trimmed(total)} km</span> in total
            {average === null ? null : (
              <>
                , <span className="num text-ink">{trimmed(average)} km</span> a week on average
              </>
            )}
            {peak && peak.distanceKm > 0 ? (
              <>
                , peak <span className="num text-ink">{trimmed(peak.distanceKm)} km</span> in the week of{" "}
                {shortDate(peak.weekStart)}
              </>
            ) : null}
            . The lighter bar is the current, unfinished week.
          </p>
        </>
      )}
    </Card>
  );
}

/** Metres climbed per week and in total. Needs the optional elevation column. */
export function VertCard({ weeks, hasColumn }: { weeks: readonly WeekVolume[]; hasColumn: boolean }) {
  const total = weeks.length > 0 ? weeks[weeks.length - 1].cumulativeVertM : 0;
  const hasData = weeks.some((week) => week.vertM !== null);

  const describe = (week: WeekVolume) => ({
    title: `Week of ${shortDate(week.weekStart)}${week.partial ? " (so far)" : ""}`,
    rows: [
      { label: "Climbed this week", value: `${trimmed(week.vertM ?? 0, 0)} m`, colour: CHART.fatigue },
      { label: "Total so far", value: `${trimmed(week.cumulativeVertM, 0)} m`, colour: CHART.form },
    ],
  });

  return (
    <Card aria-labelledby="vert-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>
            <span id="vert-title">Elevation gain (vert)</span>
          </CardTitle>
          <p className="mt-1 text-xs text-muted">Metres climbed per week and the running total.</p>
        </div>
        {hasData ? (
          <div className="flex flex-wrap gap-4">
            <LegendItem label="Per week" colour={CHART.fatigue} shape="bar" />
            <LegendItem label="Running total" colour={CHART.form} />
          </div>
        ) : null}
      </div>

      {!hasColumn ? (
        <EmptyState className="mt-4" title="Elevation gain is not stored yet">
          The run import in the Athlete OS mobile app saves distance, pace and heart rate, but not metres climbed. Once
          the app saves climb per run in a column named <span className="num text-ink">exercise_logs.elevation_gain_m</span>,
          this chart fills in without any change here.
        </EmptyState>
      ) : !hasData ? (
        <EmptyState className="mt-4" title="No elevation gain recorded in this period">
          The elevation column exists, but no run in this period has a value.
        </EmptyState>
      ) : (
        <>
          <ChartFrame label="Chart of metres climbed per week with the running total">
            <ComposedChart data={[...weeks]} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={CHART.line} vertical={false} />
              <XAxis
                dataKey="weekStart"
                tickFormatter={shortDate}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={{ stroke: CHART.line }}
                minTickGap={24}
              />
              <YAxis yAxisId="week" tick={AXIS_TICK} tickLine={false} axisLine={false} width={44} />
              <YAxis yAxisId="total" orientation="right" tick={AXIS_TICK} tickLine={false} axisLine={false} width={48} />
              <Tooltip
                content={<DatumTooltip<WeekVolume> describe={describe} />}
                cursor={{ fill: CHART.line, fillOpacity: 0.5 }}
                isAnimationActive={false}
              />
              <Bar
                yAxisId="week"
                dataKey={(week: WeekVolume) => week.vertM ?? 0}
                fill={CHART.fatigue}
                radius={[3, 3, 0, 0]}
                maxBarSize={36}
                isAnimationActive={false}
              />
              <Line
                yAxisId="total"
                type="linear"
                dataKey="cumulativeVertM"
                stroke={CHART.form}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 0 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ChartFrame>
          <p className="mt-4 text-sm text-muted">
            <span className="num text-ink">{trimmed(total, 0)} m</span> climbed in this period. Left axis: metres per
            week. Right axis: running total.
          </p>
        </>
      )}
    </Card>
  );
}

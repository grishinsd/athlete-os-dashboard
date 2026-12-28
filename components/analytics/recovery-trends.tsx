"use client";

import { useMemo } from "react";
import { CartesianGrid, ComposedChart, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { AXIS_TICK, CHART, ChartTooltip, LegendItem, type TooltipRow } from "@/components/analytics/chart-kit";
import { Card, CardTitle, EmptyState, Notice } from "@/components/ui";
import { dailySeries, describeCorrelation, pearson, trailingMean, trimmed } from "@/lib/analytics";
import { addDays, shortDate } from "@/lib/dates";
import type { RecoveryDay } from "@/lib/types";

const X_AXIS = {
  dataKey: "date",
  tickFormatter: shortDate,
  tick: AXIS_TICK,
  tickLine: false,
  axisLine: { stroke: CHART.line },
  minTickGap: 40,
} as const;

/**
 * HRV rMSSD per day with its 7-day and 30-day trailing means. `days` should
 * reach at least 30 days before the shown range so the long mean starts filled.
 */
export function HrvTrend({
  days,
  range,
  today,
}: {
  days: readonly RecoveryDay[];
  range: number;
  today: string;
}) {
  const { data, hasValues, hasSample } = useMemo(() => {
    const from = days.length > 0 && days[0].date < addDays(today, -(range - 1)) ? days[0].date : addDays(today, -(range - 1));
    const series = dailySeries(
      days.map((day) => ({ date: day.date, value: day.hrvRmssd })),
      from,
      today,
    );
    const week = trailingMean(series, 7, 3);
    const month = trailingMean(series, 30, 10);
    const rows = series
      .map((entry, index) => ({
        date: entry.date,
        hrv: entry.value,
        week: week[index].mean,
        month: month[index].mean,
      }))
      .slice(-range);
    const first = rows[0]?.date ?? today;
    return {
      data: rows,
      hasValues: rows.some((row) => row.hrv !== null),
      hasSample: days.some((day) => day.isSample && day.date >= first && day.hrvRmssd !== null),
    };
  }, [days, range, today]);

  const byDate = useMemo(() => new Map(data.map((row) => [row.date, row])), [data]);

  const rowsFor = (date: string): TooltipRow[] => {
    const row = byDate.get(date);
    if (!row) {
      return [];
    }
    const rows: TooltipRow[] = [];
    if (row.hrv !== null) {
      rows.push({ label: "HRV", value: `${trimmed(row.hrv)} ms`, colour: CHART.muted });
    }
    if (row.week !== null) {
      rows.push({ label: "7-day mean", value: `${trimmed(row.week)} ms`, colour: CHART.primary });
    }
    if (row.month !== null) {
      rows.push({ label: "30-day mean", value: `${trimmed(row.month)} ms`, colour: CHART.fitness });
    }
    return rows;
  };

  return (
    <Card aria-labelledby="hrv-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>
            <span id="hrv-title">HRV trend (rMSSD)</span>
          </CardTitle>
          <p className="mt-1 text-xs text-muted">
            A 7-day mean above the 30-day mean points to good adaptation; below it, to accumulated stress.
          </p>
        </div>
        <div className="flex flex-wrap gap-4">
          <LegendItem label="Daily" colour={CHART.muted} />
          <LegendItem label="7-day mean" colour={CHART.primary} />
          <LegendItem label="30-day mean" colour={CHART.fitness} shape="dashed" />
        </div>
      </div>

      {hasValues ? (
        <div className="relative mt-4 h-[280px]">
          <div className="absolute inset-0">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke={CHART.line} vertical={false} />
                <XAxis {...X_AXIS} />
                <YAxis
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={false}
                  width={40}
                  domain={["auto", "auto"]}
                  unit=""
                />
                <Tooltip
                  content={<ChartTooltip rowsFor={rowsFor} />}
                  cursor={{ stroke: CHART.lineStrong, strokeWidth: 1 }}
                  isAnimationActive={false}
                />
                <Line
                  type="linear"
                  dataKey="hrv"
                  name="Daily"
                  stroke={CHART.muted}
                  strokeOpacity={0.45}
                  strokeWidth={1}
                  dot={{ r: 2, fill: CHART.muted, strokeWidth: 0 }}
                  activeDot={{ r: 4, strokeWidth: 0 }}
                  isAnimationActive={false}
                />
                <Line
                  type="linear"
                  dataKey="month"
                  name="30-day mean"
                  stroke={CHART.fitness}
                  strokeWidth={2}
                  strokeDasharray="6 4"
                  dot={false}
                  activeDot={false}
                  connectNulls
                  isAnimationActive={false}
                />
                <Line
                  type="linear"
                  dataKey="week"
                  name="7-day mean"
                  stroke={CHART.primary}
                  strokeWidth={2.5}
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 0 }}
                  connectNulls
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : (
        <EmptyState className="mt-4" title="No HRV readings in this period">
          Sync WHOOP in the Athlete OS mobile app. HRV appears here after the sync.
        </EmptyState>
      )}

      {hasValues && hasSample ? <Notice className="mt-4">This period includes sample HRV days.</Notice> : null}
    </Card>
  );
}

/** WHOOP sleep performance and Garmin Body Battery per day, both on a 0 to 100 scale. */
export function SleepBatteryTrend({
  days,
  range,
  today,
}: {
  days: readonly RecoveryDay[];
  range: number;
  today: string;
}) {
  const { data, correlation, pairs, hasValues, hasSample } = useMemo(() => {
    const from = addDays(today, -(range - 1));
    const inRange = days.filter((day) => day.date >= from && day.date <= today);
    const sleep = dailySeries(
      inRange.map((day) => ({ date: day.date, value: day.sleepPerformance })),
      from,
      today,
    );
    const battery = new Map(inRange.map((day) => [day.date, day.bodyBattery]));
    const rows = sleep.map((entry) => ({
      date: entry.date,
      sleep: entry.value,
      battery: battery.get(entry.date) ?? null,
    }));
    const points = rows
      .filter((row): row is { date: string; sleep: number; battery: number } => row.sleep !== null && row.battery !== null)
      .map((row) => ({ x: row.sleep, y: row.battery }));
    return {
      data: rows,
      correlation: pearson(points),
      pairs: points.length,
      hasValues: rows.some((row) => row.sleep !== null || row.battery !== null),
      hasSample: inRange.some((day) => day.isSample),
    };
  }, [days, range, today]);

  const byDate = useMemo(() => new Map(data.map((row) => [row.date, row])), [data]);

  const rowsFor = (date: string): TooltipRow[] => {
    const row = byDate.get(date);
    if (!row) {
      return [];
    }
    const rows: TooltipRow[] = [];
    if (row.sleep !== null) {
      rows.push({ label: "Sleep performance", value: `${trimmed(row.sleep, 0)}%`, colour: CHART.form });
    }
    if (row.battery !== null) {
      rows.push({ label: "Body Battery", value: trimmed(row.battery, 0), colour: CHART.primary });
    }
    return rows;
  };

  return (
    <Card aria-labelledby="sleep-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>
            <span id="sleep-title">Sleep vs Body Battery</span>
          </CardTitle>
          <p className="mt-1 text-xs text-muted">
            WHOOP sleep performance and Garmin Body Battery, both from 0 to 100.
          </p>
        </div>
        <div className="flex flex-wrap gap-4">
          <LegendItem label="Sleep performance" colour={CHART.form} />
          <LegendItem label="Body Battery" colour={CHART.primary} />
        </div>
      </div>

      {hasValues ? (
        <>
          <div className="relative mt-4 h-[280px]">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke={CHART.line} vertical={false} />
                  <XAxis {...X_AXIS} />
                  <YAxis
                    tick={AXIS_TICK}
                    tickLine={false}
                    axisLine={false}
                    width={40}
                    domain={[0, 100]}
                    ticks={[0, 25, 50, 75, 100]}
                  />
                  <Tooltip
                    content={<ChartTooltip rowsFor={rowsFor} />}
                    cursor={{ stroke: CHART.lineStrong, strokeWidth: 1 }}
                    isAnimationActive={false}
                  />
                  <Line
                    type="linear"
                    dataKey="sleep"
                    name="Sleep performance"
                    stroke={CHART.form}
                    strokeWidth={2}
                    dot={{ r: 2, fill: CHART.form, strokeWidth: 0 }}
                    activeDot={{ r: 4, strokeWidth: 0 }}
                    isAnimationActive={false}
                  />
                  <Line
                    type="linear"
                    dataKey="battery"
                    name="Body Battery"
                    stroke={CHART.primary}
                    strokeWidth={2}
                    dot={{ r: 2, fill: CHART.primary, strokeWidth: 0 }}
                    activeDot={{ r: 4, strokeWidth: 0 }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
          <p className="mt-4 text-sm text-muted">
            {correlation === null ? (
              <>
                A correlation needs 10 days with both values. <span className="num text-ink">{pairs}</span> in this
                period.
              </>
            ) : (
              <>
                Correlation <span className="num text-ink">r = {correlation.toFixed(2)}</span>:{" "}
                {describeCorrelation(correlation)} link between sleep and Body Battery over{" "}
                <span className="num text-ink">{pairs}</span> days with both values.
              </>
            )}
          </p>
        </>
      ) : (
        <EmptyState className="mt-4" title="No sleep or Body Battery readings in this period">
          Sync WHOOP and Garmin in the Athlete OS mobile app. Readings appear here after the sync.
        </EmptyState>
      )}

      {hasValues && hasSample ? <Notice className="mt-4">This period includes sample days.</Notice> : null}
    </Card>
  );
}

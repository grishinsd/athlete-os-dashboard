"use client";

import { Maximize2, Minimize2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { AXIS_TICK, CHART, ChartTooltip, LegendItem, type TooltipRow } from "@/components/analytics/chart-kit";
import { Button, Card, CardTitle } from "@/components/ui";
import { formStatusOf, signed, trimmed } from "@/lib/analytics";
import { cn } from "@/lib/cn";
import { shortDate } from "@/lib/dates";
import type { PmcDay } from "@/lib/types";

type SeriesKey = "fitness" | "fatigue" | "form";

const OVERREACHING = -30;

/**
 * The Performance Management Chart: fitness (CTL) and fatigue (ATL) as lines
 * and form (TSB) as bars on one shared axis, with the daily load underneath.
 * `showStatus` is false while the baseline is still building.
 */
export function PmcChart({ days, showStatus }: { days: readonly PmcDay[]; showStatus: boolean }) {
  const [visible, setVisible] = useState<Record<SeriesKey, boolean>>({ fitness: true, fatigue: true, form: true });
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    if (!fullscreen) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setFullscreen(false);
      }
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [fullscreen]);

  const byDate = useMemo(() => new Map(days.map((day) => [day.date, day])), [days]);
  const data = useMemo(() => days.map((day) => ({ ...day })), [days]);

  const toggle = (key: SeriesKey) => setVisible((previous) => ({ ...previous, [key]: !previous[key] }));

  const pmcRows = (date: string): TooltipRow[] => {
    const day = byDate.get(date);
    if (!day) {
      return [];
    }
    // Only the series that are switched on, then the day's load.
    const rows: TooltipRow[] = [];
    if (visible.fitness) {
      rows.push({ label: "Fitness (CTL)", value: trimmed(day.fitness), colour: CHART.fitness });
    }
    if (visible.fatigue) {
      rows.push({ label: "Fatigue (ATL)", value: trimmed(day.fatigue), colour: CHART.fatigue });
    }
    if (visible.form) {
      rows.push({
        label: "Form (TSB)",
        value: signed(day.form),
        colour: day.form < OVERREACHING ? CHART.danger : CHART.form,
        detail: showStatus ? formStatusOf(day.form).label : undefined,
      });
    }
    rows.push({ label: "Load", value: trimmed(day.load, 0) });
    return rows;
  };

  const loadRows = (date: string): TooltipRow[] => {
    const day = byDate.get(date);
    if (!day) {
      return [];
    }
    return [
      { label: "Strength load", value: trimmed(day.strengthLoad, 0), colour: CHART.fatigue },
      { label: "Cardio load", value: trimmed(day.cardioLoad, 0), colour: CHART.fitness },
      { label: "Total", value: trimmed(day.load, 0) },
    ];
  };

  return (
    <Card
      aria-labelledby="pmc-title"
      className={cn(
        "flex flex-col",
        fullscreen && "fixed inset-0 z-50 m-0 overflow-y-auto rounded-none border-0 bg-bg p-4 sm:p-6",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>
            <span id="pmc-title">Performance Management Chart</span>
          </CardTitle>
          <p className="mt-1 text-xs text-muted">
            Banister model. Form is yesterday&apos;s fitness minus fatigue; the shaded band from −10 to +10 is the
            optimal training zone.
          </p>
        </div>
        <Button onClick={() => setFullscreen((value) => !value)} aria-pressed={fullscreen}>
          {fullscreen ? <Minimize2 aria-hidden className="size-4" /> : <Maximize2 aria-hidden className="size-4" />}
          {fullscreen ? "Exit full screen" : "Full screen"}
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Series shown">
        <LegendItem
          label="Fitness (CTL)"
          colour={CHART.fitness}
          active={visible.fitness}
          onToggle={() => toggle("fitness")}
        />
        <LegendItem
          label="Fatigue (ATL)"
          colour={CHART.fatigue}
          active={visible.fatigue}
          onToggle={() => toggle("fatigue")}
        />
        <LegendItem
          label="Form (TSB)"
          colour={CHART.form}
          shape="bar"
          active={visible.form}
          onToggle={() => toggle("form")}
        />
      </div>

      <div className={cn("relative mt-3", fullscreen ? "min-h-[320px] flex-1" : "h-[380px] sm:h-[440px]")}>
        <div className="absolute inset-0">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} syncId="pmc" margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={CHART.line} vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={shortDate}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={{ stroke: CHART.line }}
                minTickGap={40}
              />
              <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={40} />
              <ReferenceArea
                y1={-10}
                y2={10}
                fill={CHART.primary}
                fillOpacity={0.07}
                stroke="none"
                ifOverflow="hidden"
              />
              <ReferenceLine y={0} stroke={CHART.lineStrong} />
              <ReferenceLine
                y={OVERREACHING}
                stroke={CHART.danger}
                strokeDasharray="4 4"
                label={{ value: "Overreaching risk", position: "insideBottomRight", fill: CHART.danger, fontSize: 11 }}
              />
              <Tooltip
                content={<ChartTooltip rowsFor={pmcRows} />}
                cursor={{ stroke: CHART.lineStrong, strokeWidth: 1 }}
                isAnimationActive={false}
              />
              <Bar dataKey="form" name="Form (TSB)" hide={!visible.form} maxBarSize={14} isAnimationActive={false}>
                {data.map((day) => (
                  <Cell
                    key={day.date}
                    fill={day.form < OVERREACHING ? CHART.danger : CHART.form}
                    fillOpacity={0.75}
                  />
                ))}
              </Bar>
              <Line
                type="linear"
                dataKey="fatigue"
                name="Fatigue (ATL)"
                hide={!visible.fatigue}
                stroke={CHART.fatigue}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 0 }}
                isAnimationActive={false}
              />
              <Line
                type="linear"
                dataKey="fitness"
                name="Fitness (CTL)"
                hide={!visible.fitness}
                stroke={CHART.fitness}
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 0 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-xs font-medium text-muted">Daily training load</h3>
        <div className="flex flex-wrap gap-4">
          <LegendItem label="Strength" colour={CHART.fatigue} shape="bar" />
          <LegendItem label="Cardio" colour={CHART.fitness} shape="bar" />
        </div>
      </div>
      <div className="relative mt-2 h-[150px]">
        <div className="absolute inset-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} syncId="pmc" margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={CHART.line} vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={shortDate}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={{ stroke: CHART.line }}
                minTickGap={40}
              />
              <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={40} tickCount={4} />
              <Tooltip
                content={<ChartTooltip rowsFor={loadRows} />}
                cursor={{ fill: CHART.ink, fillOpacity: 0.05 }}
                isAnimationActive={false}
              />
              <Bar
                dataKey="strengthLoad"
                name="Strength"
                stackId="load"
                fill={CHART.fatigue}
                fillOpacity={0.85}
                maxBarSize={14}
                isAnimationActive={false}
              />
              <Bar
                dataKey="cardioLoad"
                name="Cardio"
                stackId="load"
                fill={CHART.fitness}
                fillOpacity={0.85}
                maxBarSize={14}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </Card>
  );
}

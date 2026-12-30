"use client";

import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceDot,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { AXIS_TICK, CHART, LegendItem, type TooltipRow } from "@/components/analytics/chart-kit";
import { ChartFrame, DatumTooltip } from "@/components/performance/charts";
import { signed, trimmed } from "@/lib/analytics";
import { cn } from "@/lib/cn";
import { dayNumber, isoDateOfDay, shortDate, weekdayDate } from "@/lib/dates";
import {
  BLOCK_SPEC,
  BLOCK_TYPES,
  type BlockType,
  type EventOutlook,
  type ProjectedDay,
  type ScheduledBlock,
} from "@/lib/planner";
import type { PmcDay } from "@/lib/types";

export const BLOCK_COLOUR: Record<BlockType, string> = {
  base: CHART.fitness,
  build: CHART.fatigue,
  peak: CHART.form,
  deload: CHART.muted,
  taper: CHART.primary,
};

const EVENT_COLOUR = "#f5c84b";
const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });

export function BlockLegend() {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      {BLOCK_TYPES.map((type) => (
        <LegendItem key={type} label={BLOCK_SPEC[type].label} colour={BLOCK_COLOUR[type]} shape="bar" />
      ))}
    </div>
  );
}

type MonthTick = { day: number; label: string; index: number };

function monthTicks(fromDay: number, toDay: number): MonthTick[] {
  const ticks: MonthTick[] = [];
  const first = new Date(`${isoDateOfDay(fromDay)}T00:00:00Z`);
  let year = first.getUTCFullYear();
  let month = first.getUTCMonth();
  if (first.getUTCDate() !== 1) {
    month += 1;
  }
  for (let guard = 0; guard < 40; guard += 1) {
    const date = new Date(Date.UTC(year, month, 1));
    const day = Math.round(date.getTime() / 86_400_000);
    if (day > toDay) {
      break;
    }
    const name = MONTH.format(date);
    ticks.push({
      day,
      label: date.getUTCMonth() === 0 ? `${name} ${date.getUTCFullYear()}` : name,
      index: ticks.length,
    });
    year = date.getUTCFullYear();
    month = date.getUTCMonth() + 1;
  }
  return ticks;
}

/**
 * The plan as one bar: blocks in order, coloured by type and sized by length,
 * with numbered pins for the events and a marker for today. A block is a
 * button that selects it in the editor.
 */
export function Timeline({
  blocks,
  events,
  from,
  to,
  today,
  selectedId,
  onSelect,
}: {
  blocks: readonly ScheduledBlock[];
  /** Sorted by date; the pin number is the position in this list. */
  events: readonly EventOutlook[];
  from: string;
  to: string;
  today: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const fromDay = dayNumber(from);
  const toDay = dayNumber(to);
  const span = Math.max(1, toDay - fromDay + 1);
  const position = (day: number) => ((day - fromDay) / span) * 100;
  const months = monthTicks(fromDay, toDay);
  // At most about twelve labels on a wide screen and six on a phone.
  const step = Math.max(1, Math.ceil(months.length / 12));
  const todayDay = dayNumber(today);

  return (
    <div className="mt-4" role="group" aria-label="Macrocycle timeline">
      <div className="relative h-7">
        {events.map((outlook, index) => {
          const day = dayNumber(outlook.event.date);
          if (day < fromDay || day > toDay) {
            return null;
          }
          return (
            <span
              key={outlook.event.id}
              title={`${outlook.event.name || "Event"}, ${weekdayDate(outlook.event.date)}`}
              className="num absolute top-0 flex size-6 -translate-x-1/2 items-center justify-center rounded-full border border-caution/50 bg-caution/15 text-[11px] font-semibold text-caution"
              style={{ left: `${Math.min(98, Math.max(2, position(day + 0.5)))}%` }}
            >
              <span className="sr-only">Event </span>
              {index + 1}
            </span>
          );
        })}
      </div>

      <div className="relative h-11 overflow-hidden rounded-lg border border-line bg-raised">
        {blocks.map((block) => {
          const left = position(Math.max(block.startDay, fromDay));
          const right = position(Math.min(block.endDay, toDay) + 1);
          if (right <= left) {
            return null;
          }
          const spec = BLOCK_SPEC[block.type];
          const selected = block.id === selectedId;
          return (
            <button
              key={block.id}
              type="button"
              aria-pressed={selected}
              aria-label={`${spec.label}, ${block.weeks} ${block.weeks === 1 ? "week" : "weeks"}, ${shortDate(block.start)} to ${shortDate(block.end)}, ${signed(block.rampPerWeek)} fitness a week`}
              title={`${spec.label} · ${block.weeks} wk · ${shortDate(block.start)} – ${shortDate(block.end)} · ${signed(block.rampPerWeek)} / wk`}
              onClick={() => onSelect(block.id)}
              className={cn(
                "absolute inset-y-0 border-r border-bg transition-shadow",
                selected
                  ? "shadow-[inset_0_0_0_2px_var(--color-ink)]"
                  : "hover:shadow-[inset_0_0_0_1px_var(--color-ink)]",
              )}
              style={{ left: `${left}%`, width: `${right - left}%`, background: BLOCK_COLOUR[block.type] }}
            />
          );
        })}
        {events.map((outlook) => {
          const day = dayNumber(outlook.event.date);
          return day < fromDay || day > toDay ? null : (
            <span
              key={outlook.event.id}
              aria-hidden
              className="pointer-events-none absolute inset-y-0 w-0 border-l-2 border-dashed border-caution"
              style={{ left: `${position(day + 0.5)}%` }}
            />
          );
        })}
        {todayDay >= fromDay && todayDay <= toDay ? (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 w-0.5 bg-ink"
            style={{ left: `${position(todayDay + 0.5)}%` }}
          />
        ) : null}
        {/* Block names are drawn last, on their own patch of the block colour,
            so an event or today line never runs through the letters. A block
            too narrow for its name shows the colour alone; the legend and the
            button's own label still name it. */}
        {blocks.map((block) => {
          const left = position(Math.max(block.startDay, fromDay));
          const right = position(Math.min(block.endDay, toDay) + 1);
          return right <= left ? null : (
            <span
              key={block.id}
              aria-hidden
              className="@container pointer-events-none absolute inset-y-0 flex items-center justify-center overflow-hidden text-xs font-semibold text-bg"
              style={{ left: `${left}%`, width: `${right - left}%` }}
            >
              <span
                className="hidden rounded-sm px-1 @min-[3.25rem]:block"
                style={{ background: BLOCK_COLOUR[block.type] }}
              >
                {BLOCK_SPEC[block.type].label}
              </span>
            </span>
          );
        })}
      </div>

      <div aria-hidden className="relative mt-1.5 h-4 text-[11px] text-muted">
        {months.map((tick) =>
          tick.index % step !== 0 ? null : (
            <span
              key={tick.day}
              className={cn(
                "absolute top-0 whitespace-nowrap border-l border-line pl-1",
                tick.index % (step * 2) !== 0 && "hidden sm:block",
              )}
              style={{ left: `${position(tick.day)}%` }}
            >
              {tick.label}
            </span>
          ),
        )}
      </div>
      <p className="mt-2 text-xs text-muted">
        The white line is today. Numbered pins are your events, in date order. Select a block to edit it below.
      </p>
    </div>
  );
}

type ChartDay = {
  day: number;
  date: string;
  actual: number | null;
  projected: number | null;
  form: number | null;
  load: number | null;
  blockType: BlockType | null;
};

/** Measured fitness up to today and the projected line from today on, with blocks shaded and events marked. */
export function ProjectionChart({
  history,
  projection,
  blocks,
  events,
}: {
  /** Measured days, oldest first, ending on the projection's first day or earlier. */
  history: readonly PmcDay[];
  projection: readonly ProjectedDay[];
  blocks: readonly ScheduledBlock[];
  events: readonly EventOutlook[];
}) {
  const start = projection[0];
  if (!start) {
    return null;
  }
  const data: ChartDay[] = [
    ...history
      .filter((day) => day.date < start.date)
      .map((day) => ({
        day: dayNumber(day.date),
        date: day.date,
        actual: day.fitness,
        projected: null,
        form: day.form,
        load: day.load,
        blockType: null,
      })),
    ...projection.map((day, index) => ({
      day: day.day,
      date: day.date,
      // Today belongs to both lines so they join.
      actual: index === 0 ? day.ctl : null,
      projected: day.ctl,
      form: day.form,
      load: index === 0 ? null : day.load,
      blockType: day.blockType,
    })),
  ];
  const first = data[0].day;
  const last = data[data.length - 1].day;
  const targets = events
    .filter((outlook) => outlook.event.targetCtl !== null)
    .map((outlook) => outlook.event.targetCtl as number);
  const values = [...data.map((day) => day.actual ?? day.projected ?? 0), ...targets];
  const yLow = Math.max(0, Math.floor((Math.min(...values) - 4) / 5) * 5);
  const yHigh = Math.ceil((Math.max(...values) + 4) / 5) * 5;

  const describe = (day: ChartDay) => {
    const rows: TooltipRow[] = [];
    if (day.projected !== null && day.day > start.day) {
      rows.push({ label: "Projected fitness", value: trimmed(day.projected), colour: CHART.fitness });
      if (day.form !== null) {
        rows.push({ label: "Projected form", value: signed(day.form) });
      }
      if (day.load !== null) {
        rows.push({ label: "Load needed that day", value: trimmed(day.load, 0) });
      }
      rows.push({ label: "Block", value: day.blockType ? BLOCK_SPEC[day.blockType].label : "None planned" });
    } else {
      rows.push({ label: "Fitness", value: trimmed(day.actual ?? day.projected ?? 0), colour: CHART.fitness });
      if (day.form !== null) {
        rows.push({ label: "Form", value: signed(day.form) });
      }
    }
    return { title: weekdayDate(day.date), rows };
  };

  return (
    <div className="mt-6">
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        <LegendItem label="Measured fitness (CTL)" colour={CHART.fitness} />
        <LegendItem label="Projected fitness" colour={CHART.fitness} shape="dashed" />
        <LegendItem label="Event and target" colour={EVENT_COLOUR} shape="dashed" />
      </div>
      <ChartFrame label="Line chart of measured and projected fitness with training blocks and events">
        <ComposedChart data={data} margin={{ top: 18, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={CHART.line} vertical={false} />
          <XAxis
            type="number"
            dataKey="day"
            domain={[first, last]}
            tickFormatter={(value: number) => shortDate(isoDateOfDay(value))}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={{ stroke: CHART.line }}
            tickCount={7}
            minTickGap={40}
          />
          <YAxis
            type="number"
            domain={[yLow, yHigh]}
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width={36}
            allowDecimals={false}
          />
          {blocks
            .filter((block) => block.endDay >= first && block.startDay <= last)
            .map((block) => (
              <ReferenceArea
                key={block.id}
                x1={Math.max(block.startDay, first)}
                x2={Math.min(block.endDay + 1, last)}
                fill={BLOCK_COLOUR[block.type]}
                fillOpacity={0.1}
                stroke="none"
                ifOverflow="hidden"
              />
            ))}
          <ReferenceLine x={start.day} stroke={CHART.ink} strokeOpacity={0.7} />
          {events.map((outlook, index) => {
            const day = dayNumber(outlook.event.date);
            return day < first || day > last ? null : (
              <ReferenceLine
                key={outlook.event.id}
                x={day}
                stroke={EVENT_COLOUR}
                strokeDasharray="4 4"
                label={{ value: String(index + 1), position: "top", fill: EVENT_COLOUR, fontSize: 12, fontWeight: 600 }}
              />
            );
          })}
          <Tooltip
            content={<DatumTooltip<ChartDay> describe={describe} />}
            cursor={{ stroke: CHART.lineStrong, strokeWidth: 1 }}
            isAnimationActive={false}
          />
          <Line
            type="linear"
            dataKey="actual"
            stroke={CHART.fitness}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, strokeWidth: 0 }}
            isAnimationActive={false}
          />
          <Line
            type="linear"
            dataKey="projected"
            stroke={CHART.fitness}
            strokeWidth={2}
            strokeDasharray="6 5"
            dot={false}
            activeDot={{ r: 4, strokeWidth: 0 }}
            isAnimationActive={false}
          />
          {events.map((outlook) => {
            const day = dayNumber(outlook.event.date);
            return outlook.event.targetCtl === null || day < first || day > last ? null : (
              <ReferenceDot
                key={outlook.event.id}
                x={day}
                y={outlook.event.targetCtl}
                r={5}
                fill={EVENT_COLOUR}
                stroke={CHART.ink}
                strokeWidth={1}
                ifOverflow="extendDomain"
              />
            );
          })}
        </ComposedChart>
      </ChartFrame>
      <p className="mt-2 text-xs text-muted">
        Shaded bands are the blocks. A dot on an event line is that event&apos;s target fitness.
      </p>
    </div>
  );
}

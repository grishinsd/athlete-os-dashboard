"use client";

import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { AXIS_TICK, CHART } from "@/components/analytics/chart-kit";
import { Card, CardTitle, Chip, EmptyState } from "@/components/ui";
import { describeCorrelation, signed } from "@/lib/analytics";
import type { Confidence, GroupEffect, HoursBucket, StressAnalysis } from "@/lib/calendar-stress";
import { cn } from "@/lib/cn";

const CONFIDENCE_LABEL: Record<Confidence, string> = { low: "Low", medium: "Medium", high: "High" };
const CONFIDENCE_TONE: Record<Confidence, "neutral" | "caution" | "primary"> = {
  low: "neutral",
  medium: "caution",
  high: "primary",
};

/** A signed change, coloured green when it is good for recovery and red when it is bad. */
function Change({ value, unit, digits = 1, lowerIsBetter = false }: { value: number | null; unit: string; digits?: number; lowerIsBetter?: boolean }) {
  if (value === null) {
    return <span className="text-muted">—</span>;
  }
  const good = lowerIsBetter ? value < 0 : value > 0;
  const flat = Math.abs(value) < 0.05;
  return (
    <span className={cn("num", flat ? "text-muted" : good ? "text-primary" : "text-danger")}>
      {signed(value, digits)}
      {unit}
    </span>
  );
}

const SHOWN = 8;

export function RankTable({
  title,
  description,
  rows,
  nameHeading,
  emptyText,
}: {
  title: string;
  description: string;
  rows: readonly GroupEffect[];
  nameHeading: string;
  emptyText: string;
}) {
  const shown = rows.slice(0, SHOWN);
  return (
    <Card className="min-w-0">
      <CardTitle>{title}</CardTitle>
      <p className="mt-1 text-xs text-muted">{description}</p>
      {shown.length === 0 ? (
        <p className="mt-4 rounded-xl border border-line bg-raised/40 p-4 text-sm text-muted">{emptyText}</p>
      ) : (
        <>
        <ul className="mt-4 divide-y divide-line/60 sm:hidden" data-rank-list>
          {shown.map((row, index) => (
            <li key={row.key} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-start justify-between gap-3">
                <p className="flex min-w-0 items-baseline gap-2 text-sm">
                  <span className="num w-4 shrink-0 text-xs text-muted">{index + 1}</span>
                  <span className="min-w-0 break-words text-ink">{row.label}</span>
                </p>
                <Chip tone={CONFIDENCE_TONE[row.confidence]}>{CONFIDENCE_LABEL[row.confidence]}</Chip>
              </div>
              <dl className="mt-2 grid grid-cols-4 gap-2 text-sm">
                <div>
                  <dt className="text-xs text-muted">Days</dt>
                  <dd className="num mt-0.5 text-ink">{row.days}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">HRV</dt>
                  <dd className="mt-0.5 whitespace-nowrap">
                    <Change value={row.hrv} unit="%" />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Sleep</dt>
                  <dd className="mt-0.5 whitespace-nowrap">
                    <Change value={row.sleep} unit=" pts" />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Rest HR</dt>
                  <dd className="mt-0.5 whitespace-nowrap">
                    <Change value={row.rhr} unit=" bpm" lowerIsBetter />
                  </dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
        <div className="-mx-6 mt-4 hidden overflow-x-auto px-6 sm:block">
          <table className="w-full min-w-[460px] table-fixed border-collapse text-sm">
            <colgroup>
              <col />
              <col className="w-[46px]" />
              <col className="w-[66px]" />
              <col className="w-[72px]" />
              <col className="w-[92px]" />
              <col className="w-[76px]" />
            </colgroup>
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th scope="col" className="py-2 pr-3 font-medium">
                  {nameHeading}
                </th>
                <th scope="col" className="whitespace-nowrap px-2 py-2 text-right font-medium">
                  Days
                </th>
                <th scope="col" className="whitespace-nowrap px-2 py-2 text-right font-medium">
                  HRV
                </th>
                <th scope="col" className="whitespace-nowrap px-2 py-2 text-right font-medium">
                  Sleep, pts
                </th>
                <th scope="col" className="whitespace-nowrap px-2 py-2 text-right font-medium">
                  Rest HR, bpm
                </th>
                <th scope="col" className="whitespace-nowrap py-2 pl-2 text-right font-medium">
                  Confidence
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row, index) => (
                <tr key={row.key} className="border-b border-line/60 last:border-b-0">
                  <th scope="row" className="py-2.5 pr-2 text-left font-normal">
                    <span className="flex items-baseline gap-2">
                      <span className="num w-4 shrink-0 text-xs text-muted">{index + 1}</span>
                      <span className="line-clamp-2 min-w-0 break-words text-ink" title={row.label}>
                        {row.label}
                      </span>
                    </span>
                  </th>
                  <td className="num px-2 py-2.5 text-right text-ink">{row.days}</td>
                  <td className="whitespace-nowrap px-2 py-2.5 text-right">
                    <Change value={row.hrv} unit="%" />
                  </td>
                  <td className="whitespace-nowrap px-2 py-2.5 text-right">
                    <Change value={row.sleep} unit="" />
                  </td>
                  <td className="whitespace-nowrap px-2 py-2.5 text-right">
                    <Change value={row.rhr} unit="" lowerIsBetter />
                  </td>
                  <td className="whitespace-nowrap py-2.5 pl-2 text-right">
                    <Chip tone={CONFIDENCE_TONE[row.confidence]}>{CONFIDENCE_LABEL[row.confidence]}</Chip>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </Card>
  );
}

function BucketTooltip({ active, payload }: { active?: boolean; payload?: readonly { payload?: HoursBucket }[] }) {
  const bucket = payload?.[0]?.payload;
  if (!active || !bucket || bucket.hrv === null) {
    return null;
  }
  return (
    <div className="min-w-44 rounded-lg border border-line-strong bg-raised px-3 py-2.5 shadow-lg shadow-black/40">
      <p className="text-xs font-medium text-ink">{bucket.label}</p>
      <ul className="mt-1.5 space-y-1 text-xs">
        <li className="flex items-baseline justify-between gap-4">
          <span className="text-muted">Next-morning HRV</span>
          <span className="num text-ink">{signed(bucket.hrv)}%</span>
        </li>
        <li className="flex items-baseline justify-between gap-4">
          <span className="text-muted">Days</span>
          <span className="num text-ink">{bucket.days}</span>
        </li>
      </ul>
    </div>
  );
}

/** Next-morning HRV by how many hours of meetings the day held. */
export function MeetingLoadCard({ analysis }: { analysis: StressAnalysis }) {
  const buckets = analysis.buckets.filter((bucket) => bucket.days > 0 && bucket.hrv !== null);
  const values = buckets.map((bucket) => bucket.hrv ?? 0);
  const reach = Math.max(2, Math.ceil(Math.max(...values.map(Math.abs), 0)));
  return (
    <Card aria-labelledby="load-title">
      <CardTitle>
        <span id="load-title">Meeting load and next-morning HRV</span>
      </CardTitle>
      <p className="mt-1 max-w-2xl text-xs text-muted">
        Average next-morning HRV by hours of meetings in the day, in percentage points against a typical day, after
        day strain is taken out. Overlapping meetings are counted once.
      </p>
      {buckets.length < 2 ? (
        <EmptyState className="mt-4" title="Not enough different days to compare">
          This chart needs days in at least two meeting-load groups.
        </EmptyState>
      ) : (
        <>
          <div className="relative mt-4 h-[260px]" role="img" aria-label="Bar chart of next-morning HRV by meeting hours">
            <div className="absolute inset-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={buckets} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke={CHART.line} vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={AXIS_TICK}
                    tickLine={false}
                    axisLine={{ stroke: CHART.line }}
                    interval={0}
                  />
                  <YAxis
                    tick={AXIS_TICK}
                    tickLine={false}
                    axisLine={false}
                    width={44}
                    domain={[-reach, reach]}
                    tickFormatter={(value: number) => `${value}%`}
                  />
                  <ReferenceLine y={0} stroke={CHART.lineStrong} />
                  <Tooltip
                    content={<BucketTooltip />}
                    cursor={{ fill: CHART.line, fillOpacity: 0.5 }}
                    isAnimationActive={false}
                  />
                  <Bar dataKey="hrv" radius={[3, 3, 3, 3]} maxBarSize={56} isAnimationActive={false}>
                    {buckets.map((bucket) => (
                      <Cell key={bucket.label} fill={(bucket.hrv ?? 0) >= 0 ? CHART.primary : CHART.danger} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
            {buckets.map((bucket) => (
              <li key={bucket.label}>
                {bucket.label}: <span className="num text-ink">{bucket.days}</span> {bucket.days === 1 ? "day" : "days"}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-muted">
            {analysis.hoursCorrelation === null || analysis.hoursSlope === null ? (
              "A trend across meeting hours needs 10 days with an HRV reading the next morning."
            ) : (
              <>
                Each extra meeting hour goes with{" "}
                <span className="num text-ink">{signed(analysis.hoursSlope, 2)}</span> percentage points of
                next-morning HRV (<span className="num text-ink">r = {analysis.hoursCorrelation.toFixed(2)}</span>,{" "}
                {describeCorrelation(analysis.hoursCorrelation)} link).
              </>
            )}
          </p>
        </>
      )}
    </Card>
  );
}

export function StrainControlNote({ analysis }: { analysis: StressAnalysis }) {
  const on = analysis.adjusted.hrv;
  return (
    <p className="text-xs leading-relaxed text-muted">
      <span className="font-medium text-ink">Training is controlled for: {on ? "yes" : "not yet"}.</span>{" "}
      {on && analysis.strainSlope !== null ? (
        <>
          In your data each point of WHOOP day strain moves next-morning HRV by{" "}
          <span className="num text-ink">{signed(analysis.strainSlope, 2)}</span> percentage points. That part is
          removed before meetings are compared, so a hard interval day is not blamed on the meetings held that day.
        </>
      ) : (
        "The adjustment needs 10 days that have both day strain and a reading the next morning. Until then meetings are compared without it."
      )}{" "}
      Figures compare a meeting&apos;s days with your other meeting days. They are correlations in one person&apos;s
      data, not proof of cause. Rows marked low confidence rest on 3 to 5 days, too few to trust.
    </p>
  );
}

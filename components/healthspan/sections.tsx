"use client";

import { ArrowRight } from "lucide-react";

import { Card, CardTitle, Chip } from "@/components/ui";
import { signed } from "@/lib/analytics";
import { cn } from "@/lib/cn";
import {
  HEALTHSPAN_SOURCES,
  LEVER_COUNT,
  recommendationFor,
  type HealthspanResult,
  type LeverKey,
  type LeverResult,
} from "@/lib/healthspan";

const DIGITS: Record<LeverKey, number> = {
  sleepHours: 1,
  sleepConsistency: 0,
  zone13Minutes: 0,
  zone45Minutes: 0,
  strengthMinutes: 0,
  steps: 0,
  vo2max: 1,
  restingHr: 0,
  leanMass: 1,
};

export function leverValue(key: LeverKey, value: number): string {
  return value.toLocaleString("en-US", { minimumFractionDigits: DIGITS[key], maximumFractionDigits: DIGITS[key] });
}

function yearsWord(value: number): string {
  return Math.abs(value) === 1 ? "year" : "years";
}

function deltaChip(delta: number) {
  const size = Math.abs(delta);
  if (size < 0.05) {
    return <Chip>Same as calendar age</Chip>;
  }
  const text = `${size.toFixed(1)} ${yearsWord(Number(size.toFixed(1)))} ${delta < 0 ? "younger" : "older"}`;
  return <Chip tone={delta < 0 ? "primary" : delta < 2 ? "caution" : "danger"}>{text}</Chip>;
}

/** Years per lever as a bar left (younger) or right (older) of a centre line. */
function LeverBar({ lever, scale }: { lever: LeverResult; scale: number }) {
  const years = lever.years;
  const width = years === null ? 0 : Math.min(50, (Math.abs(years) / scale) * 50);
  const younger = years !== null && years < 0;
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1.5">
      <span className="min-w-0 text-sm text-ink">
        {lever.label}
        <span className="num ml-2 text-xs text-muted">
          {lever.value === null ? "" : `${leverValue(lever.key, lever.value)} ${lever.unit}`}
        </span>
      </span>
      <span className={cn("num text-sm font-medium", years === null ? "text-muted" : "text-ink")}>
        {years === null ? "—" : `${signed(years)} y`}
      </span>
      <span className="relative col-span-2 h-1.5 rounded-full bg-raised" aria-hidden>
        <span className="absolute inset-y-[-3px] left-1/2 w-px bg-line-strong" />
        {years === null ? null : (
          <span
            className={cn("absolute inset-y-0 rounded-full", younger ? "bg-primary" : "bg-danger")}
            style={younger ? { right: "50%", width: `${width}%` } : { left: "50%", width: `${width}%` }}
          />
        )}
      </span>
      {lever.missing ? <span className="col-span-2 text-xs text-muted">{lever.missing}</span> : null}
    </li>
  );
}

export function AgeSummary({ result }: { result: HealthspanResult }) {
  const scale = Math.max(2, ...result.levers.map((lever) => Math.abs(lever.years ?? 0)));
  return (
    <Card aria-labelledby="bio-age-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle>
          <span id="bio-age-title">Biological age</span>
        </CardTitle>
        {result.delta === null ? null : deltaChip(result.delta)}
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-2">
        <p className="flex items-baseline gap-2">
          <span className="num text-6xl font-medium leading-none tracking-tight text-ink">
            {result.biologicalAge === null ? "—" : result.biologicalAge.toFixed(1)}
          </span>
          <span className="text-sm text-muted">years</span>
        </p>
        <p className="pb-1 text-sm text-muted">
          {result.age === null ? (
            "Enter your age to see it."
          ) : (
            <>
              Calendar age <span className="num text-ink">{result.age}</span>
            </>
          )}
          {result.delta !== null && result.age === null ? (
            <>
              {" "}
              Your inputs add up to <span className="num text-ink">{signed(result.delta)}</span> years.
            </>
          ) : null}
        </p>
      </div>
      <p className="mt-3 text-xs text-muted">
        Based on <span className="num text-ink">{result.used}</span> of <span className="num">{LEVER_COUNT}</span>{" "}
        inputs. Inputs that are not entered count as zero.
      </p>

      <div className="mt-5 border-t border-line pt-5">
        <div className="flex items-center justify-between text-xs text-muted">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-full bg-primary" />
            Younger
          </span>
          <span>Years added or taken off by each input</span>
          <span className="flex items-center gap-1.5">
            Older
            <span aria-hidden className="size-2 rounded-full bg-danger" />
          </span>
        </div>
        <ul className="mt-4 space-y-3.5">
          {result.levers.map((lever) => (
            <LeverBar key={lever.key} lever={lever} scale={scale} />
          ))}
        </ul>
      </div>
    </Card>
  );
}

export function TopLevers({ result }: { result: HealthspanResult }) {
  const total = result.top.reduce((sum, lever) => sum + lever.gain, 0);
  return (
    <Card aria-labelledby="levers-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle>
          <span id="levers-title">Top 3 longevity levers</span>
        </CardTitle>
        {result.top.length > 0 ? (
          <Chip tone="primary">
            Up to {total.toFixed(1)} {yearsWord(Number(total.toFixed(1)))} younger
          </Chip>
        ) : null}
      </div>
      <p className="mt-1 text-xs text-muted">
        The changes worth the most years, ranked by the gap between where you are and a realistic next target.
      </p>

      {result.top.length === 0 ? (
        <p className="mt-5 rounded-xl border border-line bg-raised/40 p-4 text-sm text-muted">
          {result.used === 0
            ? "Enter your numbers below. The three changes with the largest gain appear here."
            : "Every input you entered is already at or past its target. Enter the remaining inputs to look for more."}
        </p>
      ) : (
        <ol className="mt-4 space-y-3">
          {result.top.map((lever, index) => (
            <li key={lever.key} className="rounded-xl border border-line bg-raised/40 p-4">
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="num flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary">
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="text-base font-medium text-ink">{lever.label}</p>
                    {lever.value !== null && lever.target !== null ? (
                      <p className="num mt-0.5 flex flex-wrap items-center gap-1.5 text-sm text-muted">
                        {leverValue(lever.key, lever.value)}
                        <ArrowRight aria-hidden className="size-3.5" />
                        <span className="text-ink">{leverValue(lever.key, lever.target)}</span> {lever.unit}
                      </p>
                    ) : null}
                  </div>
                </div>
                <p className="num whitespace-nowrap text-lg font-medium text-primary">
                  +{lever.gain.toFixed(1)} <span className="text-sm font-normal text-muted">{yearsWord(Number(lever.gain.toFixed(1)))}</span>
                </p>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-muted">{recommendationFor(lever)}</p>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

export function Method() {
  return (
    <Card aria-labelledby="method-title">
      <CardTitle>
        <span id="method-title">How this is calculated</span>
      </CardTitle>
      <div className="mt-3 max-w-3xl space-y-3 text-sm leading-relaxed text-muted">
        <p>
          This is an estimate built here from published population studies. It uses the same nine inputs as WHOOP Age,
          but it is not WHOOP&apos;s own calculation and will not match the number in the WHOOP app. It is not medical
          advice.
        </p>
        <p>
          Each input scores zero at the commonly recommended level, takes years off when better and adds years when
          worse. A study&apos;s mortality risk is turned into years with the rule of thumb that 10% higher risk is about
          one year of ageing. The years are added to your calendar age. VO2 max is compared with the median for your
          age and sex. The gain of a lever is the difference between your value and a realistic next target, not the
          theoretical best.
        </p>
        <p>
          Values marked &quot;from your data&quot; cover the last 4 weeks; WHOOP uses up to 6 months. Zone minutes come
          from runs only, placed by each run&apos;s average heart rate, so they miss other cardio and time spent in
          several zones within one run.
        </p>
      </div>
      <details className="mt-4 rounded-xl border border-line bg-raised/40">
        <summary className="flex min-h-11 cursor-pointer items-center px-4 text-sm font-medium text-ink">
          Sources ({HEALTHSPAN_SOURCES.length})
        </summary>
        <ul className="space-y-2 border-t border-line px-4 py-3 text-sm">
          {HEALTHSPAN_SOURCES.map((source) => (
            <li key={source.href}>
              <a
                href={source.href}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-primary"
              >
                {source.label}
              </a>
              <span className="text-muted"> · {source.note}</span>
            </li>
          ))}
        </ul>
      </details>
    </Card>
  );
}

"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useId } from "react";

import { COLOUR_TONE } from "@/components/overview/coach-briefing";
import { Card, CardTitle, Chip, ErrorState, Notice, Skeleton, Stat } from "@/components/ui";
import { COLOUR_GUIDANCE, COLOUR_LABEL, colourFor, compareToBaseline, signed, trimmed } from "@/lib/analytics";
import { weekdayDate } from "@/lib/dates";
import type { Loadable } from "@/hooks/use-loadable";
import type { DayColour, HrvBaseline, Readiness } from "@/lib/types";

const ZONE_COLOUR: Record<DayColour, string> = {
  green: "var(--color-primary)",
  yellow: "var(--color-caution)",
  red: "var(--color-danger)",
  unknown: "var(--color-line-strong)",
};

const SIZE = 240;
const CENTRE = SIZE / 2;
const RADIUS = 100;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function Orb({ score, colour, caption }: { score: number | null; colour: DayColour; caption: string }) {
  const reduceMotion = useReducedMotion();
  const gradientId = useId();
  const stroke = ZONE_COLOUR[colour];
  const fraction = score === null ? 0 : Math.max(0, Math.min(100, score)) / 100;
  const label =
    score === null ? "No recovery score" : `Recovery ${Math.round(score)} percent. ${COLOUR_LABEL[colour]}.`;

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[240px]">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={label} className="size-full">
        <defs>
          <radialGradient id={gradientId} cx="50%" cy="42%" r="60%">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.34" />
            <stop offset="70%" stopColor={stroke} stopOpacity="0.08" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0.02" />
          </radialGradient>
        </defs>
        <motion.circle
          cx={CENTRE}
          cy={CENTRE}
          r={82}
          fill={`url(#${gradientId})`}
          initial={false}
          animate={reduceMotion ? { scale: 1 } : { scale: [1, 1.045, 1] }}
          transition={reduceMotion ? { duration: 0 } : { duration: 6, repeat: Infinity, ease: "easeInOut" }}
        />
        <circle cx={CENTRE} cy={CENTRE} r={RADIUS} fill="none" stroke="var(--color-raised)" strokeWidth={12} />
        <motion.circle
          cx={CENTRE}
          cy={CENTRE}
          r={RADIUS}
          fill="none"
          stroke={stroke}
          strokeWidth={12}
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          transform={`rotate(-90 ${CENTRE} ${CENTRE})`}
          initial={{ strokeDashoffset: reduceMotion ? CIRCUMFERENCE * (1 - fraction) : CIRCUMFERENCE }}
          animate={{ strokeDashoffset: CIRCUMFERENCE * (1 - fraction) }}
          transition={{ duration: reduceMotion ? 0 : 1.1, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center" aria-hidden>
        <p className="flex items-baseline">
          <span className="num text-6xl font-medium tracking-tight text-ink">
            {score === null ? "—" : Math.round(score)}
          </span>
          {score === null ? null : <span className="num ml-0.5 text-xl text-muted">%</span>}
        </p>
        <p className="mt-1 text-xs text-muted">{caption}</p>
      </div>
    </div>
  );
}

/** Today's HRV as a dot on a track; the shaded band is the baseline mean plus and minus one standard deviation. */
function HrvAgainstBaseline({ value, baseline }: { value: number | null; baseline: HrvBaseline }) {
  const comparison = compareToBaseline(value, baseline);

  if (baseline.mean === null || baseline.sd === null) {
    return (
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-xs text-muted">HRV (rMSSD)</p>
          <p className="flex items-baseline gap-1">
            <span className="num text-xl font-medium text-ink">{value === null ? "—" : trimmed(value)}</span>
            <span className="text-xs text-muted">ms</span>
          </p>
        </div>
        <p className="mt-2 text-xs text-muted">
          The 30-day baseline needs 7 days of HRV. <span className="num">{baseline.days}</span> so far.
        </p>
      </div>
    );
  }

  const spread = Math.max(baseline.sd, 1);
  const low = Math.min(baseline.mean - 3 * spread, value ?? baseline.mean);
  const high = Math.max(baseline.mean + 3 * spread, value ?? baseline.mean);
  const position = (point: number) => ((point - low) / (high - low)) * 100;
  const bandLeft = position(baseline.mean - spread);
  const bandRight = position(baseline.mean + spread);
  const dotColour =
    comparison?.position === "above"
      ? "bg-primary"
      : comparison?.position === "below"
        ? "bg-caution"
        : "bg-ink";

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-xs text-muted">HRV (rMSSD) vs 30-day baseline</p>
        <p className="flex items-baseline gap-1">
          <span className="num text-xl font-medium text-ink">{value === null ? "—" : trimmed(value)}</span>
          <span className="text-xs text-muted">ms</span>
        </p>
      </div>

      <div className="relative mt-3 h-5" aria-hidden>
        <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-raised" />
        <div
          className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-line-strong"
          style={{ left: `${bandLeft}%`, width: `${bandRight - bandLeft}%` }}
        />
        <div
          className="absolute top-1/2 h-4 w-px -translate-y-1/2 bg-muted"
          style={{ left: `${position(baseline.mean)}%` }}
        />
        {value === null ? null : (
          <div
            className={`absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface ${dotColour}`}
            style={{ left: `${position(value)}%` }}
          />
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-xs text-muted">
        <p>
          Baseline <span className="num text-ink">{trimmed(baseline.mean)}</span> ms, normal range{" "}
          <span className="num text-ink">
            {trimmed(baseline.mean - baseline.sd, 0)}–{trimmed(baseline.mean + baseline.sd, 0)}
          </span>
        </p>
        {comparison ? (
          <p>
            <span className="num text-ink">{signed(comparison.deltaPercent)}%</span> · {comparison.label}
          </p>
        ) : (
          <p>No HRV reading to compare</p>
        )}
      </div>
      {baseline.includesSample ? (
        <p className="mt-2 text-xs text-muted">
          Baseline includes sample days because fewer than 7 real days are stored.
        </p>
      ) : null}
    </div>
  );
}

function valueOrDash(value: number | null, digits = 0): string {
  return value === null ? "—" : trimmed(value, digits);
}

export function RecoveryOrb({
  state,
  onRetry,
  className,
}: {
  state: Loadable<Readiness>;
  onRetry: () => void;
  className?: string;
}) {
  return (
    <Card className={className} aria-labelledby="recovery-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle>
          <span id="recovery-title">Recovery &amp; Readiness</span>
        </CardTitle>
        {state.status === "ready" && state.data.reading ? (
          <Chip tone={COLOUR_TONE[colourFor(state.data.reading.recoveryScore)]}>
            {COLOUR_LABEL[colourFor(state.data.reading.recoveryScore)]}
          </Chip>
        ) : null}
      </div>

      {state.status === "loading" ? (
        <div className="mt-5 space-y-5" aria-busy="true">
          <span className="sr-only">Loading recovery data</span>
          <Skeleton className="mx-auto aspect-square w-full max-w-[240px] rounded-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : null}

      {state.status === "error" ? <ErrorState className="mt-5" message={state.message} onRetry={onRetry} /> : null}

      {state.status === "ready" && !state.data.reading ? (
        <div className="mt-5">
          <Orb score={null} colour="unknown" caption="WHOOP recovery" />
          <p className="mt-5 text-base font-medium text-ink">No recovery data in the last 30 days</p>
          <p className="mt-1 text-sm text-muted">
            Open the Athlete OS mobile app and sync WHOOP and Garmin. Readings appear here after the sync.
          </p>
        </div>
      ) : null}

      {state.status === "ready" && state.data.reading ? (
        <div className="mt-5">
          <Orb
            score={state.data.reading.recoveryScore}
            colour={colourFor(state.data.reading.recoveryScore)}
            caption={state.data.isToday ? "WHOOP recovery" : `Recovery on ${weekdayDate(state.data.reading.date)}`}
          />

          {state.data.isToday ? (
            <p className="mt-4 text-center text-sm text-muted text-balance">
              {COLOUR_GUIDANCE[colourFor(state.data.reading.recoveryScore)]}
            </p>
          ) : (
            <Notice className="mt-4">
              No reading for today yet. Showing {weekdayDate(state.data.reading.date)}. Sync your wearables in the
              mobile app to update.
            </Notice>
          )}

          <div className="mt-5 border-t border-line pt-5">
            <HrvAgainstBaseline value={state.data.reading.hrvRmssd} baseline={state.data.hrvBaseline} />
          </div>

          <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-line pt-5 sm:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4">
            <Stat label="Sleep performance" value={valueOrDash(state.data.reading.sleepPerformance)} unit="%" />
            <Stat label="Resting HR" value={valueOrDash(state.data.reading.restingHr)} unit="bpm" />
            <Stat label="Day strain" value={valueOrDash(state.data.reading.strain, 1)} />
            <Stat label="Body Battery" value={valueOrDash(state.data.reading.bodyBattery)} />
          </div>

          {state.data.reading.isSample ? (
            <Notice className="mt-4">This reading is sample data, not from your devices.</Notice>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

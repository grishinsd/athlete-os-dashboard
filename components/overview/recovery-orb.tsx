"use client";

import { COLOUR_TONE } from "@/components/overview/coach-briefing";
import { ReadinessOrb } from "@/components/ReadinessOrb";
import { Card, CardTitle, Chip, ErrorState, Notice, Skeleton, Stat } from "@/components/ui";
import { COLOUR_GUIDANCE, COLOUR_LABEL, colourFor, compareToBaseline, signed, trimmed } from "@/lib/analytics";
import { compositeReadiness, type CompositeReadiness } from "@/lib/readiness";
import { shortDate, weekdayDate } from "@/lib/dates";
import type { Loadable } from "@/hooks/use-loadable";
import type { HrvBaseline, Readiness } from "@/lib/types";

/** The four parts of the composite readiness score, each with its share and its own 0 to 100 value. */
function ReadinessParts({ readiness }: { readiness: CompositeReadiness }) {
  const available = readiness.parts.reduce((total, part) => total + (part.score === null ? 0 : part.weight), 0);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-xs text-muted">Readiness is built from</p>
        <p className="text-xs text-muted">
          <span className="num text-ink">{readiness.used}</span> of <span className="num">4</span> signals
        </p>
      </div>
      <ul className="mt-3 space-y-2.5">
        {readiness.parts.map((part) => (
          <li key={part.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
            <span className="truncate text-sm text-ink">
              {part.label}
              <span className="num ml-1.5 text-xs text-muted">
                {part.score === null || available === 0 ? "no reading" : `${Math.round((part.weight / available) * 100)}%`}
              </span>
            </span>
            <span className="num text-sm font-medium text-ink">{part.score === null ? "\u2014" : Math.round(part.score)}</span>
            <span className="col-span-2 h-1 overflow-hidden rounded-full bg-raised" aria-hidden>
              <span
                className="block h-full rounded-full bg-line-strong"
                style={{ width: `${part.score === null ? 0 : part.score}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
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
          <Skeleton className="mx-auto aspect-square w-full max-w-[280px] rounded-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : null}

      {state.status === "error" ? <ErrorState className="mt-5" message={state.message} onRetry={onRetry} /> : null}

      {state.status === "ready" && !state.data.reading ? (
        <div className="mt-5">
          <ReadinessOrb recovery={null} readiness={null} />
          <p className="mt-5 text-base font-medium text-ink">No recovery data in the last 30 days</p>
          <p className="mt-1 text-sm text-muted">
            Open the Athlete OS mobile app and sync WHOOP and Garmin. Readings appear here after the sync.
          </p>
        </div>
      ) : null}

      {state.status === "ready" && state.data.reading ? (
        <div className="mt-5">
          <ReadinessOrb
            recovery={state.data.reading.recoveryScore}
            readiness={compositeReadiness(state.data.reading, state.data.hrvBaseline).score}
            caption={state.data.isToday ? "Readiness" : `Readiness on ${shortDate(state.data.reading.date)}`}
            detail={
              state.data.reading.recoveryScore === null ? (
                "No WHOOP recovery"
              ) : (
                <>
                  WHOOP recovery <span className="num">{Math.round(state.data.reading.recoveryScore)}%</span>
                </>
              )
            }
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
            <ReadinessParts readiness={compositeReadiness(state.data.reading, state.data.hrvBaseline)} />
          </div>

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

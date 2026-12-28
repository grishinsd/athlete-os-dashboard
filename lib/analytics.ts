/** Pure maths behind the dashboard. No React, no network. */
import { dayNumber, isoDateOfDay } from "@/lib/dates";
import type { DayColour, FormStatus, HrvBaseline, PmcDay, RecoveryDay } from "@/lib/types";

/** Values needed before a 30-day baseline is shown. Same rule as the coach. */
export const BASELINE_MIN_VALUES = 7;
export const BASELINE_DAYS = 30;
/** Days of load history needed before a form status is shown. */
export const MIN_HISTORY_DAYS = 14;
const MIN_CORRELATION_POINTS = 10;

export type DatedValue = { date: string; value: number | null };
export type TrendPoint = { date: string; mean: number | null };
export type XyPoint = { x: number; y: number };

/** Green at 67 and above, yellow from 34 to 66, red below 34, unknown without a score. */
export function colourFor(recoveryScore: number | null): DayColour {
  if (recoveryScore === null) {
    return "unknown";
  }
  if (recoveryScore >= 67) {
    return "green";
  }
  return recoveryScore >= 34 ? "yellow" : "red";
}

export const COLOUR_LABEL: Record<DayColour, string> = {
  green: "Green day",
  yellow: "Yellow day",
  red: "Red day",
  unknown: "No score yet",
};

export const COLOUR_GUIDANCE: Record<DayColour, string> = {
  green: "Train as planned: full target weights, upper end of the run volume.",
  yellow: "Reduce: lower bar weights by 5-10% or take the shorter run.",
  red: "Replace the session with 20-30 minutes of easy Zone 2, or rest.",
  unknown: "Sync your wearables in the mobile app to get a day colour.",
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * HRV statistics over the 30 calendar days before `today`; that date itself is
 * never included. Real days are used when at least 7 exist, otherwise sample
 * days are added and the result says so.
 */
export function hrvBaselineFor(days: readonly RecoveryDay[], today: string): HrvBaseline {
  const oldest = isoDateOfDay(dayNumber(today) - BASELINE_DAYS);
  const window = days.filter((day) => day.date >= oldest && day.date < today && day.hrvRmssd !== null);
  const real = window.filter((day) => !day.isSample);
  const useSample = real.length < BASELINE_MIN_VALUES && window.length > real.length;
  const used = useSample ? window : real;
  const values = used.map((day) => day.hrvRmssd as number);
  if (values.length < BASELINE_MIN_VALUES) {
    return { mean: null, sd: null, min: null, max: null, days: values.length, includesSample: useSample };
  }
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return {
    mean: round1(mean),
    sd: round1(Math.sqrt(variance)),
    min: Math.min(...values),
    max: Math.max(...values),
    days: values.length,
    includesSample: useSample,
  };
}

export type BaselineComparison = {
  /** Percent difference from the baseline mean. */
  deltaPercent: number;
  position: "above" | "within" | "below";
  label: string;
};

/** Today's HRV against the baseline: outside one standard deviation counts as above or below. */
export function compareToBaseline(value: number | null, baseline: HrvBaseline): BaselineComparison | null {
  if (value === null || baseline.mean === null || baseline.sd === null || baseline.mean === 0) {
    return null;
  }
  const deltaPercent = round1(((value - baseline.mean) / baseline.mean) * 100);
  if (value > baseline.mean + baseline.sd) {
    return { deltaPercent, position: "above", label: "Above normal range" };
  }
  if (value < baseline.mean - baseline.sd) {
    return { deltaPercent, position: "below", label: "Below normal range" };
  }
  return { deltaPercent, position: "within", label: "Within normal range" };
}

/** One entry per calendar day from `from` to `to`, null where no value is stored. */
export function dailySeries(values: readonly DatedValue[], from: string, to: string): DatedValue[] {
  const byDate = new Map<string, number | null>();
  for (const entry of values) {
    byDate.set(entry.date, entry.value);
  }
  const series: DatedValue[] = [];
  for (let day = dayNumber(from); day <= dayNumber(to); day += 1) {
    const date = isoDateOfDay(day);
    series.push({ date, value: byDate.get(date) ?? null });
  }
  return series;
}

/**
 * For each entry, the mean of the stored values on the `window` calendar days
 * ending that day. A day with fewer than `minCount` values has no mean.
 */
export function trailingMean(series: readonly DatedValue[], window: number, minCount: number): TrendPoint[] {
  const stored = series
    .filter((entry): entry is { date: string; value: number } => entry.value !== null)
    .map((entry) => ({ day: dayNumber(entry.date), value: entry.value }));
  return series.map((entry) => {
    const last = dayNumber(entry.date);
    const inWindow = stored.filter((item) => item.day > last - window && item.day <= last);
    if (inWindow.length < minCount || inWindow.length === 0) {
      return { date: entry.date, mean: null };
    }
    const sum = inWindow.reduce((total, item) => total + item.value, 0);
    return { date: entry.date, mean: round1(sum / inWindow.length) };
  });
}

/** Pearson correlation, or null with fewer than 10 points or when either side never varies. */
export function pearson(points: readonly XyPoint[]): number | null {
  const count = points.length;
  if (count < MIN_CORRELATION_POINTS) {
    return null;
  }
  const meanX = points.reduce((total, point) => total + point.x, 0) / count;
  const meanY = points.reduce((total, point) => total + point.y, 0) / count;
  let covariance = 0;
  let varianceX = 0;
  let varianceY = 0;
  for (const point of points) {
    covariance += (point.x - meanX) * (point.y - meanY);
    varianceX += (point.x - meanX) ** 2;
    varianceY += (point.y - meanY) ** 2;
  }
  if (varianceX === 0 || varianceY === 0) {
    return null;
  }
  return Math.max(-1, Math.min(1, covariance / Math.sqrt(varianceX * varianceY)));
}

/** A correlation in plain words, e.g. "moderate positive". */
export function describeCorrelation(value: number): string {
  const size = Math.abs(value);
  if (size < 0.2) {
    return "no clear";
  }
  const strength = size >= 0.7 ? "strong" : size >= 0.4 ? "moderate" : "weak";
  return `${strength} ${value > 0 ? "positive" : "negative"}`;
}

/** The status for a form (TSB) value: above +10, -10 to +10, -30 to below -10, below -30. */
export function formStatusOf(form: number): FormStatus {
  if (form > 10) {
    return { key: "fresh", label: "Peak / Fresh" };
  }
  if (form >= -10) {
    return { key: "optimal", label: "Optimal Training Zone" };
  }
  if (form >= -30) {
    return { key: "fatigued", label: "High Fatigue" };
  }
  return { key: "overreaching", label: "Overreaching Risk" };
}

/** Days from the first day with load to the last day, inclusive; 0 when no day has load. */
export function historyDays(days: readonly PmcDay[]): number {
  const first = days.findIndex((day) => day.load > 0);
  return first === -1 ? 0 : days.length - first;
}

/** `12.3` as `+12.3`, `-4` as `-4.0`, and zero without a sign. */
export function signed(value: number, digits = 1): string {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return `${rounded > 0 ? "+" : ""}${rounded.toFixed(digits)}`;
}

/** Seconds per kilometre as `5:32`. */
export function paceLabel(secondsPerKm: number): string {
  const total = Math.round(secondsPerKm);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Seconds as `12:05` or `1:02:05`. */
export function durationLabel(seconds: number): string {
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

const INTEGER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** `12480` as `12,480`. */
export function integer(value: number): string {
  return INTEGER.format(value);
}

/** Drops a trailing `.0`: `80` stays `80`, `82.5` stays `82.5`. */
export function trimmed(value: number, digits = 1): string {
  return String(Number(value.toFixed(digits)));
}

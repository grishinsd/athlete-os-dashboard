import { clamp } from "@/lib/stats";
import type { HrvBaseline, RecoveryDay } from "@/lib/types";

export type ReadinessPartKey = "recovery" | "hrv" | "sleep" | "battery";

export type ReadinessPart = {
  key: ReadinessPartKey;
  label: string;
  /** 0 to 100. Null when the reading is missing. */
  score: number | null;
  /** Share of the composite when every part is present, 0 to 1. */
  weight: number;
};

export type CompositeReadiness = {
  /** 0 to 100. Null when no part has a value. */
  score: number | null;
  parts: ReadinessPart[];
  /** How many of the four parts had a value. */
  used: number;
};

export const READINESS_WEIGHTS: Record<ReadinessPartKey, number> = {
  recovery: 0.45,
  hrv: 0.2,
  sleep: 0.2,
  battery: 0.15,
};

/** HRV against the 30-day baseline on a 0 to 100 scale: the mean is 50, each standard deviation is 25 points. */
export function hrvScore(value: number | null, baseline: HrvBaseline): number | null {
  if (value === null || baseline.mean === null || baseline.sd === null) {
    return null;
  }
  const z = (value - baseline.mean) / Math.max(baseline.sd, 1);
  return clamp(50 + 25 * z, 0, 100);
}

function bounded(value: number | null): number | null {
  return value === null ? null : clamp(value, 0, 100);
}

/**
 * Composite readiness from WHOOP recovery, HRV against baseline, WHOOP sleep
 * performance and Garmin Body Battery. Weights of missing parts are shared
 * among the parts that have a value.
 */
export function compositeReadiness(reading: RecoveryDay | null, baseline: HrvBaseline): CompositeReadiness {
  const parts: ReadinessPart[] = [
    { key: "recovery", label: "WHOOP recovery", score: bounded(reading?.recoveryScore ?? null), weight: READINESS_WEIGHTS.recovery },
    { key: "hrv", label: "HRV vs baseline", score: hrvScore(reading?.hrvRmssd ?? null, baseline), weight: READINESS_WEIGHTS.hrv },
    { key: "sleep", label: "Sleep performance", score: bounded(reading?.sleepPerformance ?? null), weight: READINESS_WEIGHTS.sleep },
    { key: "battery", label: "Body Battery", score: bounded(reading?.bodyBattery ?? null), weight: READINESS_WEIGHTS.battery },
  ];
  let weighted = 0;
  let weight = 0;
  let used = 0;
  for (const part of parts) {
    if (part.score !== null) {
      weighted += part.score * part.weight;
      weight += part.weight;
      used += 1;
    }
  }
  return { score: weight > 0 ? weighted / weight : null, parts, used };
}

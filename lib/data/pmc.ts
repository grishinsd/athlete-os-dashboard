import { addDays, localIsoDate, utcOffsetMinutes } from "@/lib/dates";
import { toDataError } from "@/lib/errors";
import type { Db } from "@/lib/supabase";
import type { PmcDay, PmcHistory } from "@/lib/types";

const PMC_FAILED = "Could not calculate your fitness and form. Try again.";

type PmcRow = {
  date: string;
  strength_load: number;
  cardio_load: number;
  training_load: number;
  ctl: number;
  atl: number;
  tsb: number;
  includes_sample: boolean;
  calculated_at: string;
};

const PMC_COLUMNS = "date, strength_load, cardio_load, training_load, ctl, atl, tsb, includes_sample, calculated_at";

function toDays(rows: readonly PmcRow[]): PmcDay[] {
  return rows
    .map((row) => ({
      date: row.date,
      load: Number(row.training_load),
      strengthLoad: Number(row.strength_load),
      cardioLoad: Number(row.cardio_load),
      fitness: Number(row.ctl),
      fatigue: Number(row.atl),
      form: Number(row.tsb),
      includesSample: row.includes_sample,
    }))
    .sort((left, right) => (left.date < right.date ? -1 : left.date > right.date ? 1 : 0));
}

function latestCalculation(rows: readonly PmcRow[]): string | null {
  let latest: string | null = null;
  for (const row of rows) {
    if (row.calculated_at && (latest === null || row.calculated_at > latest)) {
      latest = row.calculated_at;
    }
  }
  return latest;
}

/**
 * Recalculates fitness (CTL), fatigue (ATL) and form (TSB) for the last `days`
 * local days with `calculate_pmc_metrics` and returns them oldest first. The
 * database does the maths and rejects any athlete id other than the signed-in one.
 */
export async function recalculatePmc(db: Db, athleteId: string, days: number): Promise<PmcHistory> {
  const { data, error } = await db.rpc("calculate_pmc_metrics", {
    p_user_id: athleteId,
    p_days_back: days,
    p_utc_offset_minutes: utcOffsetMinutes(),
  });
  if (error) {
    throw toDataError(error, PMC_FAILED);
  }
  const rows = (data ?? []) as PmcRow[];
  return { days: toDays(rows), source: "recalculated", calculatedAt: latestCalculation(rows) };
}

/** The days already stored in `fitness_fatigue_logs` by an earlier calculation, oldest first. */
export async function getCachedPmc(db: Db, days: number, today: string = localIsoDate()): Promise<PmcHistory> {
  const { data, error } = await db
    .from("fitness_fatigue_logs")
    .select(PMC_COLUMNS)
    .gte("date", addDays(today, -(days - 1)))
    .lte("date", today)
    .order("date", { ascending: true });
  if (error) {
    throw toDataError(error, PMC_FAILED);
  }
  const rows = (data ?? []) as PmcRow[];
  return { days: toDays(rows), source: "cached", calculatedAt: latestCalculation(rows) };
}

/**
 * Fresh fitness-fatigue history. When the recalculation fails but stored days
 * exist, those are returned instead and marked as cached.
 */
export async function getPmcHistory(db: Db, athleteId: string, days: number): Promise<PmcHistory> {
  try {
    return await recalculatePmc(db, athleteId, days);
  } catch (error) {
    try {
      const cached = await getCachedPmc(db, days);
      if (cached.days.length > 0) {
        return cached;
      }
    } catch {
      // Report the original failure below.
    }
    throw error;
  }
}

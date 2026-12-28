import { BASELINE_DAYS, colourFor, hrvBaselineFor } from "@/lib/analytics";
import { addDays, localIsoDate } from "@/lib/dates";
import { toDataError } from "@/lib/errors";
import type { Db } from "@/lib/supabase";
import type { Readiness, RecoveryDay } from "@/lib/types";

const RECOVERY_COLUMNS =
  "date, whoop_recovery_score, whoop_hrv_rmssd, whoop_sleep_performance, whoop_strain, garmin_body_battery, garmin_resting_hr, garmin_sleep_score, synced_at, is_sample";

const RECOVERY_FAILED = "Could not load your recovery data. Try again.";

/**
 * Recovery logs for the last `days` calendar days up to `today`, oldest first.
 * Row level security limits them to the signed-in athlete.
 */
export async function getRecoveryHistory(
  db: Db,
  days: number,
  today: string = localIsoDate(),
): Promise<RecoveryDay[]> {
  const { data, error } = await db
    .from("recovery_logs")
    .select(RECOVERY_COLUMNS)
    .gte("date", addDays(today, -(days - 1)))
    .lte("date", today)
    .order("date", { ascending: true });
  if (error) {
    throw toDataError(error, RECOVERY_FAILED);
  }
  return (data ?? []).map((row) => ({
    date: row.date,
    recoveryScore: row.whoop_recovery_score,
    hrvRmssd: row.whoop_hrv_rmssd,
    sleepPerformance: row.whoop_sleep_performance,
    strain: row.whoop_strain,
    bodyBattery: row.garmin_body_battery,
    restingHr: row.garmin_resting_hr,
    sleepScore: row.garmin_sleep_score,
    syncedAt: row.synced_at,
    isSample: row.is_sample,
  }));
}

/** Today's recovery (or the most recent day when today has none) with the 30-day HRV baseline. */
export async function getReadiness(db: Db, today: string = localIsoDate()): Promise<Readiness> {
  const days = await getRecoveryHistory(db, BASELINE_DAYS + 1, today);
  const todayLog = days.find((day) => day.date === today) ?? null;
  const reading = todayLog ?? days[days.length - 1] ?? null;
  return {
    today,
    reading,
    isToday: todayLog !== null,
    // A day without a log of its own has no colour, even when an older reading is shown.
    colour: colourFor(todayLog?.recoveryScore ?? null),
    hrvBaseline: hrvBaselineFor(days, today),
  };
}

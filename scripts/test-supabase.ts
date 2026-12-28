/**
 * Checks every data function the dashboard uses against the live Supabase project.
 *
 *   npm run test:data
 *
 * Without credentials it runs as an anonymous visitor. Every table is protected
 * by row level security, so a correct query is refused with Postgres code 42501
 * ("permission denied"). A wrong table, column or relationship fails earlier with
 * a different code, which is what this script looks for.
 *
 * With ATHLETE_OS_EMAIL and ATHLETE_OS_PASSWORD set in the environment it also
 * signs in and reads real data, printing row counts only. Add ATHLETE_OS_BRIEF=1
 * to include the coach briefing, which makes one language-model call.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { colourFor, compareToBaseline, formStatusOf, hrvBaselineFor, pearson, trailingMean } from "../lib/analytics";
import { getDailyBrief, parseDailyBrief } from "../lib/data/coach";
import { getSessionExtras, getWorkoutHistory } from "../lib/data/history";
import {
  getActivePlan,
  getCompletionOn,
  getPlannedSessions,
  getTodaySession,
  planDayForDate,
} from "../lib/data/plan";
import { getCachedPmc, getPmcHistory, recalculatePmc } from "../lib/data/pmc";
import { getReadiness, getRecoveryHistory } from "../lib/data/recovery";
import { getTraining } from "../lib/data/training";
import { addDays, localIsoDate } from "../lib/dates";
import { DataError } from "../lib/errors";
import { prescriptionOf } from "../lib/format";
import type { Db } from "../lib/supabase";
import type { Database, RecoveryDay } from "../lib/types";
import { moduleChecks } from "./module-checks";

const NOBODY = "00000000-0000-0000-0000-000000000000";

let passed = 0;
let failed = 0;

function pass(name: string, detail: string): void {
  passed += 1;
  console.log(`  ok    ${name}  ${detail}`);
}

function fail(name: string, detail: string): void {
  failed += 1;
  console.log(`  FAIL  ${name}  ${detail}`);
}

function check(name: string, condition: boolean, detail = ""): void {
  if (condition) {
    pass(name, detail);
  } else {
    fail(name, detail || "assertion failed");
  }
}

function loadEnvFile(): void {
  let text: string;
  try {
    text = readFileSync(resolve(process.cwd(), ".env.local"), "utf8");
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
    }
  }
}

function codeOf(error: unknown): string {
  return error instanceof DataError ? (error.code ?? "none") : "not-a-DataError";
}

/** Runs a fetcher as an anonymous visitor and expects it to be refused with one of `expected`. */
async function expectRefused(name: string, run: () => Promise<unknown>, expected: readonly string[]): Promise<void> {
  try {
    await run();
    fail(name, "returned data to an anonymous visitor; row level security should refuse it");
  } catch (error) {
    const code = codeOf(error);
    if (expected.includes(code)) {
      pass(name, `query accepted, access refused (${code})`);
    } else {
      const cause = error instanceof Error && error.cause instanceof Object ? JSON.stringify(error.cause) : "";
      fail(name, `unexpected code ${code} ${cause}`);
    }
  }
}

function pureChecks(): void {
  console.log("\nCalculations");
  check("colourFor thresholds", colourFor(67) === "green" && colourFor(66) === "yellow" && colourFor(34) === "yellow" && colourFor(33) === "red" && colourFor(null) === "unknown");
  check(
    "formStatusOf zones",
    formStatusOf(10.1).key === "fresh" &&
      formStatusOf(10).key === "optimal" &&
      formStatusOf(-10).key === "optimal" &&
      formStatusOf(-10.1).key === "fatigued" &&
      formStatusOf(-30).key === "fatigued" &&
      formStatusOf(-30.1).key === "overreaching",
  );
  check(
    "planDayForDate",
    planDayForDate("2026-12-07", "2026-12-07", 4) === 1 &&
      planDayForDate("2026-12-07", "2026-12-28", 4) === 22 &&
      planDayForDate("2026-12-07", "2027-01-03", 4) === 28 &&
      planDayForDate("2026-12-07", "2027-01-04", 4) === null &&
      planDayForDate("2026-12-07", "2026-12-06", 4) === 7 &&
      planDayForDate("2026-12-07", "2026-11-30", 4) === 1,
  );

  const today = "2026-12-28";
  const day = (offset: number, hrv: number | null, isSample = false): RecoveryDay => ({
    date: addDays(today, -offset),
    recoveryScore: 60,
    hrvRmssd: hrv,
    sleepPerformance: 80,
    strain: 10,
    bodyBattery: 70,
    restingHr: 50,
    sleepScore: 80,
    syncedAt: null,
    isSample,
  });
  const real = [1, 2, 3, 4, 5, 6, 7, 8].map((offset) => day(offset, 50 + offset));
  const baseline = hrvBaselineFor([...real, day(0, 200), day(31, 500)], today);
  check("hrvBaselineFor excludes today and days before the window", baseline.mean === 54.5 && baseline.days === 8 && !baseline.includesSample, `mean ${baseline.mean}`);
  const thin = hrvBaselineFor([day(1, 50), day(2, 52)], today);
  check("hrvBaselineFor needs 7 values", thin.mean === null && thin.days === 2);
  const sampled = hrvBaselineFor([1, 2, 3, 4, 5, 6, 7].map((offset) => day(offset, 60, true)), today);
  check("hrvBaselineFor falls back to sample days and says so", sampled.mean === 60 && sampled.includesSample);
  const comparison = compareToBaseline(70, baseline);
  check("compareToBaseline", comparison?.position === "above" && comparison.deltaPercent === 28.4, JSON.stringify(comparison));

  const series = [1, 2, 3, 4].map((value, index) => ({ date: addDays("2026-12-01", index), value }));
  const means = trailingMean(series, 3, 2).map((point) => point.mean);
  check("trailingMean", JSON.stringify(means) === "[null,1.5,2,3]", JSON.stringify(means));
  const line = Array.from({ length: 10 }, (_, index) => ({ x: index, y: index * 2 + 1 }));
  check("pearson", pearson(line) === 1 && pearson(line.slice(0, 9)) === null);

  check(
    "prescriptionOf",
    prescriptionOf({
      position: 1,
      title: "Back squat",
      category: "strength",
      sets: 4,
      targetReps: 4,
      targetRepsMax: 6,
      targetRpe: 7,
      targetRpeMax: 8,
      targetDistanceKm: null,
      targetHrZone: null,
      targetDurationMinutes: null,
      targetDurationMinutesMax: null,
      targetWeightKg: 80,
      notes: null,
    }) === "4 × 4–6 @ 80 kg · RPE 7–8",
  );

  const brief = parseDailyBrief({
    localDate: today,
    colour: "yellow",
    rule: "Reduce.",
    sampleDaysIgnored: 3,
    coach: {
      status: "ready",
      advice: {
        headline: "Ease off",
        summary: "HRV is low.",
        sessionAction: "reduce",
        adjustments: [{ movement: "Squat", prescription: "4 x 5 @ 72 kg", change: "-10%" }, { bad: true }],
        notes: ["Sleep early", 5],
      },
    },
  });
  check(
    "parseDailyBrief keeps valid parts",
    brief !== null &&
      brief.coach.status === "ready" &&
      brief.coach.advice.adjustments.length === 1 &&
      brief.coach.advice.notes.length === 1,
  );
  check("parseDailyBrief rejects a broken response", parseDailyBrief({ localDate: today, colour: "blue" }) === null);
}

async function corsCheck(url: string, key: string): Promise<void> {
  console.log("\nBrowser access (CORS preflight from http://localhost:3000)");
  const targets = [
    ["REST", `${url}/rest/v1/recovery_logs?select=date`, "GET"],
    ["RPC", `${url}/rest/v1/rpc/calculate_pmc_metrics`, "POST"],
    ["coach function", `${url}/functions/v1/ai-coach-daily-brief`, "POST"],
  ] as const;
  for (const [name, target, method] of targets) {
    try {
      const response = await fetch(target, {
        method: "OPTIONS",
        headers: {
          Origin: "http://localhost:3000",
          "Access-Control-Request-Method": method,
          "Access-Control-Request-Headers": "authorization,apikey,content-type,x-client-info",
          apikey: key,
        },
      });
      const allowed = response.headers.get("access-control-allow-origin");
      check(`${name} preflight`, response.ok && (allowed === "*" || allowed === "http://localhost:3000"), `status ${response.status}, allow-origin ${allowed ?? "missing"}`);
    } catch (error) {
      fail(`${name} preflight`, error instanceof Error ? error.message : String(error));
    }
  }
}

async function anonymousChecks(db: Db, today: string): Promise<void> {
  console.log("\nQueries as an anonymous visitor (each must be valid and refused)");
  const refused = ["42501"];
  await expectRefused("recovery_logs  getRecoveryHistory", () => getRecoveryHistory(db, 120, today), refused);
  await expectRefused("recovery_logs  getReadiness", () => getReadiness(db, today), refused);
  await expectRefused("workout_plans  getActivePlan", () => getActivePlan(db), refused);
  await expectRefused("planned_workouts + planned_exercises + exercises  getPlannedSessions", () => getPlannedSessions(db, NOBODY, 1), refused);
  await expectRefused("workout_logs  getCompletionOn", () => getCompletionOn(db, NOBODY, today), refused);
  await expectRefused("getTodaySession", () => getTodaySession(db, today), refused);
  await expectRefused("rpc calculate_pmc_metrics  recalculatePmc", () => recalculatePmc(db, NOBODY, 90), refused);
  await expectRefused("fitness_fatigue_logs  getCachedPmc", () => getCachedPmc(db, 90, today), refused);
  await expectRefused("getPmcHistory (rpc, then stored days)", () => getPmcHistory(db, NOBODY, 90), refused);
  await expectRefused("workout_logs + exercise_logs + exercises + planned_workouts  getWorkoutHistory", () => getWorkoutHistory(db), refused);
  await expectRefused("getWorkoutHistory without sample sessions, second page", () => getWorkoutHistory(db, { includeSample: false, offset: 20 }), refused);
  await expectRefused("function ai-coach-daily-brief  getDailyBrief", () => getDailyBrief(db, today), ["401", "403"]);

  await expectRefused("workout_logs + exercise_logs + profiles  getTraining", () => getTraining(db, NOBODY, 180, today), refused);

  // Optional parts of the newer schema: reported, never a failure.
  const vert = await (db as unknown as SupabaseClient).from("exercise_logs").select("id, elevation_gain_m").limit(1);
  console.log(
    `  info  exercise_logs.elevation_gain_m (vert chart): ${vert.error?.code === "42501" ? "present" : `not in the live schema yet (${vert.error?.code ?? "?"})`}`,
  );
  const notes = await db.from("exercise_logs").select("workout_log_id, exercise_id, set_number, notes").limit(1);
  const metcons = await db.from("metcon_logs").select("id, workout_log_id, position, title, format").limit(1);
  console.log(
    `  info  exercise_logs.notes: ${notes.error?.code === "42501" ? "present" : `not in the live schema yet (${notes.error?.code ?? "?"})`}`,
  );
  console.log(
    `  info  metcon_logs: ${metcons.error?.code === "42501" ? "present" : `not in the live schema yet (${metcons.error?.code ?? "?"})`}`,
  );
  try {
    const extras = await getSessionExtras(db, [NOBODY]);
    check("getSessionExtras tolerates the missing parts", extras.notes.size === 0 && extras.metcons.size === 0);
  } catch (error) {
    fail("getSessionExtras tolerates the missing parts", String(error));
  }
}

async function signedInChecks(db: Db, email: string, password: string, today: string): Promise<void> {
  console.log("\nQueries as the signed-in athlete (row counts only)");
  const { data, error } = await db.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    fail("sign in", error?.message ?? "no user returned");
    return;
  }
  pass("sign in", "");
  const athleteId = data.user.id;

  const attempt = async <T>(name: string, run: () => Promise<T>, describe: (value: T) => string): Promise<void> => {
    try {
      pass(name, describe(await run()));
    } catch (problem) {
      const cause = problem instanceof Error && problem.cause instanceof Object ? JSON.stringify(problem.cause) : "";
      fail(name, `${codeOf(problem)} ${problem instanceof Error ? problem.message : ""} ${cause}`);
    }
  };

  await attempt("getRecoveryHistory", () => getRecoveryHistory(db, 120, today), (days) => `${days.length} days, ${days.filter((day) => day.isSample).length} sample`);
  await attempt(
    "getReadiness",
    () => getReadiness(db, today),
    (value) => `reading ${value.reading ? value.reading.date : "none"}, today ${value.isToday}, colour ${value.colour}, baseline days ${value.hrvBaseline.days}`,
  );
  await attempt(
    "getTodaySession",
    () => getTodaySession(db, today),
    (value) => (value.kind === "session" ? `session with ${value.movements.length} movements, week ${value.week}, day ${value.dayNumber}` : value.kind),
  );
  await attempt(
    "getPmcHistory",
    () => getPmcHistory(db, athleteId, 90),
    (value) => `${value.days.length} days, ${value.source}, ${value.days.filter((day) => day.load > 0).length} with load`,
  );
  await attempt("getCachedPmc", () => getCachedPmc(db, 90, today), (value) => `${value.days.length} stored days`);
  await attempt(
    "getWorkoutHistory",
    () => getWorkoutHistory(db),
    (value) => `${value.sessions.length} sessions, ${value.sessions.reduce((total, session) => total + session.setCount, 0)} sets, more: ${value.hasMore}`,
  );
  await attempt(
    "getTraining",
    () => getTraining(db, athleteId, 180, today),
    (value) =>
      `${value.sessions.length} sessions, ${value.sessions.filter((session) => session.runs.length > 0).length} with runs, zones ${value.profile.hrZones ? "set" : "not set"}, elevation column ${value.hasElevationColumn ? "present" : "absent"}`,
  );
  await attempt("getWorkoutHistory without sample sessions", () => getWorkoutHistory(db, { includeSample: false }), (value) => `${value.sessions.length} sessions`);
  if (process.env.ATHLETE_OS_BRIEF === "1") {
    await attempt("getDailyBrief", () => getDailyBrief(db, today), (value) => `colour ${value.colour}, coach ${value.coach.status}`);
  } else {
    console.log("  skip  getDailyBrief  set ATHLETE_OS_BRIEF=1 to include it (one language-model call)");
  }
  await db.auth.signOut({ scope: "local" });
}

async function main(): Promise<void> {
  loadEnvFile();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/$/, "");
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !key || key === "your_anon_key") {
    console.error("Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local first.");
    process.exit(2);
  }
  const today = localIsoDate();
  console.log(`Athlete OS dashboard data check, ${today}`);

  pureChecks();
  moduleChecks(check);

  const anonymous: Db = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  await anonymousChecks(anonymous, today);
  await corsCheck(url, key);

  const email = process.env.ATHLETE_OS_EMAIL;
  const password = process.env.ATHLETE_OS_PASSWORD;
  if (email && password) {
    const athlete: Db = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    await signedInChecks(athlete, email, password, today);
  } else {
    console.log("\nSigned-in checks skipped: set ATHLETE_OS_EMAIL and ATHLETE_OS_PASSWORD to run them.");
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

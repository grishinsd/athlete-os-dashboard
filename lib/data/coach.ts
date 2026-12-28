import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from "@supabase/supabase-js";

import { DataError } from "@/lib/errors";
import type { Db } from "@/lib/supabase";
import type { CoachAdjustment, CoachAdvice, CoachState, DailyBrief, DayColour, SessionAction } from "@/lib/types";

const BRIEF_FAILED = "Could not load your coach briefing. Try again.";
const CACHE_PREFIX = "athlete-os:coach-brief:";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function colourOf(value: unknown): DayColour | null {
  return value === "green" || value === "yellow" || value === "red" || value === "unknown" ? value : null;
}

function actionOf(value: unknown): SessionAction | null {
  return value === "as_planned" || value === "reduce" || value === "replace" || value === "rest" ? value : null;
}

function adviceOf(value: unknown): CoachAdvice | null {
  if (!isRecord(value)) {
    return null;
  }
  const headline = textOrNull(value.headline);
  const summary = textOrNull(value.summary);
  const sessionAction = actionOf(value.sessionAction);
  if (!headline || !summary || !sessionAction) {
    return null;
  }
  const adjustments: CoachAdjustment[] = [];
  for (const entry of Array.isArray(value.adjustments) ? value.adjustments : []) {
    const movement = isRecord(entry) ? textOrNull(entry.movement) : null;
    const prescription = isRecord(entry) ? textOrNull(entry.prescription) : null;
    if (isRecord(entry) && movement && prescription) {
      adjustments.push({ movement, prescription, change: textOrNull(entry.change) ?? "" });
    }
  }
  const notes: string[] = [];
  for (const entry of Array.isArray(value.notes) ? value.notes : []) {
    const note = textOrNull(entry);
    if (note) {
      notes.push(note);
    }
  }
  return { headline, summary, sessionAction, adjustments, notes };
}

function coachOf(value: unknown): CoachState | null {
  if (!isRecord(value)) {
    return null;
  }
  if (value.status === "unavailable") {
    const reason = textOrNull(value.reason);
    return reason ? { status: "unavailable", reason } : null;
  }
  const advice = value.status === "ready" ? adviceOf(value.advice) : null;
  return advice ? { status: "ready", advice } : null;
}

/** Narrows the coach function's response field by field. Null when a required part is missing. */
export function parseDailyBrief(value: unknown, fetchedAt: string = new Date().toISOString()): DailyBrief | null {
  if (!isRecord(value)) {
    return null;
  }
  const localDate = textOrNull(value.localDate);
  const colour = colourOf(value.colour);
  const rule = textOrNull(value.rule);
  const coach = coachOf(value.coach);
  if (!localDate || !colour || !rule || !coach) {
    return null;
  }
  const ignored = typeof value.sampleDaysIgnored === "number" ? value.sampleDaysIgnored : 0;
  return {
    localDate,
    colour,
    rule,
    sampleDaysIgnored: Math.max(0, Math.round(ignored)),
    coach,
    fetchedAt: textOrNull(value.fetchedAt) ?? fetchedAt,
  };
}

function isSafeMessage(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 180 &&
    !/token|secret|bearer|api[_ ]?key|credential/i.test(value)
  );
}

async function briefError(error: unknown): Promise<DataError> {
  if (error instanceof FunctionsFetchError || error instanceof FunctionsRelayError) {
    return new DataError("Could not reach the coach. Check your connection and try again.", "network", {
      cause: error,
    });
  }
  if (error instanceof FunctionsHttpError && error.context instanceof Response) {
    const status = String(error.context.status);
    try {
      const body: unknown = await error.context.json();
      if (isRecord(body) && isSafeMessage(body.message)) {
        return new DataError(body.message, status, { cause: error });
      }
    } catch {
      // The body was not JSON; fall through to the generic message.
    }
    return new DataError(status === "401" ? "Sign in to load your coach briefing." : BRIEF_FAILED, status, {
      cause: error,
    });
  }
  return new DataError(BRIEF_FAILED, null, { cause: error });
}

/**
 * Asks the `ai-coach-daily-brief` function for today's briefing. Each call makes
 * the function consult the language model, so callers should prefer the stored
 * brief (see `readStoredBrief`) and call this only when none exists or on refresh.
 */
export async function getDailyBrief(db: Db, localDate: string): Promise<DailyBrief> {
  let result: { data: unknown; error: unknown };
  try {
    result = await db.functions.invoke("ai-coach-daily-brief", { body: { localDate } });
  } catch (error) {
    throw await briefError(error);
  }
  if (result.error) {
    throw await briefError(result.error);
  }
  const brief = parseDailyBrief(result.data);
  if (!brief) {
    throw new DataError(BRIEF_FAILED, "shape");
  }
  return brief;
}

function storageKey(athleteId: string, localDate: string): string {
  return `${CACHE_PREFIX}${athleteId}:${localDate}`;
}

/** The brief already generated in this browser for this athlete and date, or null. */
export function readStoredBrief(athleteId: string, localDate: string): DailyBrief | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(storageKey(athleteId, localDate));
    const brief = raw ? parseDailyBrief(JSON.parse(raw)) : null;
    return brief && brief.localDate === localDate ? brief : null;
  } catch {
    return null;
  }
}

/** Keeps the brief for the day and drops briefs stored for earlier days. */
export function storeBrief(athleteId: string, brief: DailyBrief): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const keep = storageKey(athleteId, brief.localDate);
    for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
      const key = window.localStorage.key(index);
      if (key && key.startsWith(CACHE_PREFIX) && key !== keep) {
        window.localStorage.removeItem(key);
      }
    }
    window.localStorage.setItem(keep, JSON.stringify(brief));
  } catch {
    // Storage can be full or blocked; the brief is still shown for this visit.
  }
}

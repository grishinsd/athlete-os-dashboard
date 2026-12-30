import type { SupabaseClient } from "@supabase/supabase-js";

import { isMissingSchema, toDataError } from "@/lib/errors";
import { sanitizePlan, type MacroPlan } from "@/lib/planner";
import type { Db } from "@/lib/supabase";

/** Where the plan is kept: the athlete's account, or only this browser. */
export type PlanStore = "account" | "browser";

export type LoadedPlan = {
  plan: MacroPlan | null;
  store: PlanStore;
  /** Set when the account could not be read for a reason other than the table not existing. */
  problem: string | null;
};

const TABLE = "macrocycle_plans";
const TABLE_FLAG = "athlete-os:macrocycle-table";
const LOAD_FAILED = "Could not read the plan from your account. Showing the copy saved in this browser.";
const SAVE_FAILED = "Could not save the plan to your account. It is saved in this browser.";

function storageKey(athleteId: string): string {
  return `athlete-os:macrocycle:v1:${athleteId}`;
}

function readLocal(athleteId: string): MacroPlan | null {
  try {
    const text = window.localStorage.getItem(storageKey(athleteId));
    return text ? sanitizePlan(JSON.parse(text)) : null;
  } catch {
    return null;
  }
}

function writeLocal(athleteId: string, plan: MacroPlan): void {
  try {
    window.localStorage.setItem(storageKey(athleteId), JSON.stringify(plan));
  } catch {
    // Storage can be unavailable in private mode; the plan then lasts for the visit.
  }
}

function tableKnownMissing(): boolean {
  try {
    return window.sessionStorage.getItem(TABLE_FLAG) === "missing";
  } catch {
    return false;
  }
}

function rememberTableMissing(): void {
  try {
    window.sessionStorage.setItem(TABLE_FLAG, "missing");
  } catch {
    // Private mode: the check simply runs again next time.
  }
}

/**
 * The saved plan. It lives in the optional `macrocycle_plans` table (one row
 * per athlete, see `supabase/macrocycle_plans.sql`) and is mirrored in browser
 * storage. Until that table exists the browser copy is the only one; its
 * absence is expected and remembered for the browser session. When both copies
 * exist the one edited last wins.
 */
export async function loadPlan(db: Db, athleteId: string): Promise<LoadedPlan> {
  const local = readLocal(athleteId);
  if (tableKnownMissing()) {
    return { plan: local, store: "browser", problem: null };
  }
  // The table is not part of the typed schema, so it goes through the untyped client.
  const untyped = db as unknown as SupabaseClient;
  const { data, error } = await untyped.from(TABLE).select("plan").eq("user_id", athleteId).maybeSingle();
  if (error) {
    if (isMissingSchema(error)) {
      rememberTableMissing();
      return { plan: local, store: "browser", problem: null };
    }
    return { plan: local, store: "browser", problem: toDataError(error, LOAD_FAILED).message };
  }
  const remote = sanitizePlan((data as { plan?: unknown } | null)?.plan ?? null);
  if (remote && (!local || remote.updatedAt >= local.updatedAt)) {
    writeLocal(athleteId, remote);
    return { plan: remote, store: "account", problem: null };
  }
  if (local) {
    // The browser copy is newer, or the account has none yet: bring the account up to date.
    try {
      return { plan: local, store: await savePlan(db, athleteId, local), problem: null };
    } catch (failure) {
      return { plan: local, store: "browser", problem: failure instanceof Error ? failure.message : SAVE_FAILED };
    }
  }
  return { plan: null, store: "account", problem: null };
}

/** Saves the plan in the browser and, when the table exists, in the account. Returns where it ended up. */
export async function savePlan(db: Db, athleteId: string, plan: MacroPlan): Promise<PlanStore> {
  writeLocal(athleteId, plan);
  if (tableKnownMissing()) {
    return "browser";
  }
  const untyped = db as unknown as SupabaseClient;
  const { error } = await untyped
    .from(TABLE)
    .upsert({ user_id: athleteId, plan, updated_at: plan.updatedAt }, { onConflict: "user_id" });
  if (error) {
    if (isMissingSchema(error)) {
      rememberTableMissing();
      return "browser";
    }
    throw toDataError(error, SAVE_FAILED);
  }
  return "account";
}

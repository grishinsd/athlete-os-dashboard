import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/types";

export type Db = SupabaseClient<Database>;

// Next.js inlines `process.env.NEXT_PUBLIC_*` only when each variable is referenced statically.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? "";

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

/** Empty when the dashboard is configured correctly. */
export function envProblems(): string[] {
  const problems: string[] = [];
  if (!supabaseUrl) {
    problems.push("NEXT_PUBLIC_SUPABASE_URL is not set.");
  } else if (!isHttpUrl(supabaseUrl)) {
    problems.push("NEXT_PUBLIC_SUPABASE_URL is not a valid http(s) URL.");
  }
  if (!supabaseAnonKey || supabaseAnonKey === "your_anon_key") {
    problems.push("NEXT_PUBLIC_SUPABASE_ANON_KEY is not set.");
  }
  return problems;
}

let client: Db | null = null;

/**
 * The dashboard's single Supabase client, created on first use in the browser.
 * Only the public anon key is used; every table is protected by row level
 * security, so data is readable only after the athlete signs in.
 */
export function getSupabase(): Db {
  if (client) {
    return client;
  }
  const problems = envProblems();
  if (problems.length > 0) {
    throw new Error(`Supabase is not configured. ${problems.join(" ")}`);
  }
  client = createClient<Database>(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
  return client;
}

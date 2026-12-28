"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { envProblems, getSupabase, type Db } from "@/lib/supabase";

export type Athlete = { id: string; email: string | null };

export type AuthState =
  | { status: "loading" }
  | { status: "config_error"; problems: string[] }
  | { status: "signed_out" }
  | { status: "signed_in"; athlete: Athlete };

type AuthContextValue = {
  state: AuthState;
  /** Resolves to null on success, or a message to show the athlete. */
  signIn: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function signInMessage(error: { message?: string; status?: number; code?: string }): string {
  if (error.code === "invalid_credentials" || error.status === 400) {
    return "That email and password do not match an Athlete OS account.";
  }
  if (error.code === "email_not_confirmed") {
    return "Confirm your email address first, then sign in.";
  }
  if (error.status === 429) {
    return "Too many attempts. Wait a minute and try again.";
  }
  if (/fetch|network/i.test(error.message ?? "")) {
    return "Could not reach the server. Check your connection and try again.";
  }
  return "Could not sign in. Try again.";
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading" });

  useEffect(() => {
    const problems = envProblems();
    if (problems.length > 0) {
      setState({ status: "config_error", problems });
      return;
    }
    const db = getSupabase();
    let active = true;

    const apply = (user: { id: string; email?: string | null } | null | undefined) => {
      if (!active) {
        return;
      }
      setState((previous) => {
        if (!user) {
          return previous.status === "signed_out" ? previous : { status: "signed_out" };
        }
        // Token refreshes fire the listener again; keep the same object so pages do not reload.
        if (previous.status === "signed_in" && previous.athlete.id === user.id) {
          return previous;
        }
        return { status: "signed_in", athlete: { id: user.id, email: user.email ?? null } };
      });
    };

    db.auth
      .getSession()
      .then(({ data }) => apply(data.session?.user))
      .catch(() => apply(null));

    // The callback must stay synchronous and must not call Supabase itself.
    const { data: subscription } = db.auth.onAuthStateChange((_event, session) => apply(session?.user));

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    try {
      const { error } = await getSupabase().auth.signInWithPassword({ email: email.trim(), password });
      return error ? signInMessage(error) : null;
    } catch {
      return "Could not reach the server. Check your connection and try again.";
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      // Local scope: the mobile app stays signed in.
      await getSupabase().auth.signOut({ scope: "local" });
    } catch {
      setState({ status: "signed_out" });
    }
  }, []);

  const value = useMemo(() => ({ state, signIn, signOut }), [state, signIn, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }
  return value;
}

/** The signed-in athlete and the Supabase client. Pages render only after sign-in, so this never returns null. */
export function useAthlete(): { db: Db; athlete: Athlete } {
  const { state } = useAuth();
  if (state.status !== "signed_in") {
    throw new Error("useAthlete must be used on a signed-in page.");
  }
  return { db: getSupabase(), athlete: state.athlete };
}

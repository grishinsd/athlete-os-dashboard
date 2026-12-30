"use client";

import {
  Activity,
  CalendarClock,
  Flag,
  GitCompareArrows,
  HeartPulse,
  History,
  LayoutDashboard,
  LogOut,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { Button, Skeleton } from "@/components/ui";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/cn";

const NAV = [
  { href: "/", label: "Overview", short: "Home", icon: LayoutDashboard },
  { href: "/analytics", label: "Analytics", short: "Stats", icon: Activity },
  { href: "/performance", label: "Performance", short: "Perform", icon: TrendingUp },
  { href: "/benchmarks", label: "Benchmarks", short: "Compare", icon: GitCompareArrows },
  { href: "/planner", label: "Planner", short: "Plan", icon: Flag },
  { href: "/healthspan", label: "Healthspan", short: "Health", icon: HeartPulse },
  { href: "/stress-calendar", label: "Calendar stress", short: "Stress", icon: CalendarClock },
  { href: "/history", label: "History", short: "History", icon: History },
] as const;

function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("text-base font-semibold tracking-tight text-ink", className)}>
      Athlete <span className="text-primary">OS</span>
    </span>
  );
}

function isCurrent(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function SignInScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    const message = await signIn(email, password);
    // On success the shell swaps this screen for the dashboard.
    if (message) {
      setError(message);
      setBusy(false);
    }
  };

  const field =
    "mt-1.5 block h-11 w-full rounded-lg border border-line bg-bg px-3 text-base text-ink placeholder:text-muted/70 hover:border-line-strong";

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <Wordmark className="text-xl" />
        <h1 className="mt-6 text-2xl font-semibold tracking-tight text-ink">Sign in</h1>
        <p className="mt-2 text-sm text-muted">
          Use the same email and password as the Athlete OS mobile app. Your data is private to your account.
        </p>
        <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
          <label className="block text-sm font-medium text-ink">
            Email
            <input
              type="email"
              name="email"
              autoComplete="email"
              inputMode="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={field}
            />
          </label>
          <label className="block text-sm font-medium text-ink">
            Password
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={field}
            />
          </label>
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <Button
            type="submit"
            variant="primary"
            className="h-11 w-full"
            disabled={busy || email.trim() === "" || password === ""}
          >
            {busy ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </div>
    </main>
  );
}

function ConfigErrorScreen({ problems }: { problems: string[] }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <Wordmark className="text-xl" />
        <h1 className="mt-6 text-2xl font-semibold tracking-tight text-ink">Supabase is not configured</h1>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-muted">
          Copy <code className="num text-ink">.env.example</code> to <code className="num text-ink">.env.local</code>,
          fill in both values and restart the server.
        </p>
      </div>
    </main>
  );
}

function LoadingScreen() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4" aria-busy="true">
      <div className="w-full max-w-sm space-y-3">
        <span className="sr-only">Loading Athlete OS</span>
        <Skeleton className="h-6 w-28" />
        <Skeleton className="h-24 w-full" />
      </div>
    </main>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { state, signOut } = useAuth();
  const pathname = usePathname();

  if (state.status === "loading") {
    return <LoadingScreen />;
  }
  if (state.status === "config_error") {
    return <ConfigErrorScreen problems={state.problems} />;
  }
  if (state.status === "signed_out") {
    return <SignInScreen />;
  }

  const email = state.athlete.email ?? "Signed in";

  return (
    <div className="min-h-dvh lg:pl-60">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-raised focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to content
      </a>

      {/* Sidebar, large screens */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-line bg-surface px-3 py-5 lg:flex">
        <Link href="/" className="rounded-md px-3 py-1">
          <Wordmark />
        </Link>
        <nav aria-label="Main" className="mt-8 flex flex-col gap-1">
          {NAV.map(({ href, label, icon: Icon }) => {
            const current = isCurrent(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
                  current ? "bg-raised text-ink" : "text-muted hover:bg-raised/60 hover:text-ink",
                )}
              >
                <Icon aria-hidden className={cn("size-4", current && "text-primary")} />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto border-t border-line px-3 pt-4">
          <p className="truncate text-xs text-muted" title={email}>
            {email}
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="mt-2 inline-flex min-h-9 items-center gap-2 rounded-md text-sm font-medium text-muted hover:text-ink"
          >
            <LogOut aria-hidden className="size-4" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Top bar, small screens */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-bg/90 px-4 backdrop-blur lg:hidden">
        <Link href="/" className="rounded-md py-1">
          <Wordmark />
        </Link>
        <button
          type="button"
          onClick={() => void signOut()}
          className="inline-flex min-h-10 items-center gap-2 rounded-md px-2 text-sm font-medium text-muted hover:text-ink"
        >
          <LogOut aria-hidden className="size-4" />
          Sign out
        </button>
      </header>

      <main id="main" className="mx-auto w-full max-w-[1400px] px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8">
        {children}
      </main>

      {/* Tab bar, small screens */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-8 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {NAV.map(({ href, label, short, icon: Icon }) => {
          const current = isCurrent(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-label={label}
              aria-current={current ? "page" : undefined}
              className={cn(
                "flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 text-[10px] font-medium max-[359px]:tracking-tighter min-[420px]:text-[11px]",
                current ? "text-primary" : "text-muted",
              )}
            >
              <Icon aria-hidden className="size-5" />
              {short}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

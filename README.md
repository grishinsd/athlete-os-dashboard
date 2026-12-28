# Athlete OS Dashboard

Web dashboard for Athlete OS: today's coach briefing and readiness, the fitness-fatigue chart, recovery trends and workout history. It reads the same Supabase project as the mobile app and is dark-mode only.

Built with Next.js 15 (App Router), TypeScript, Tailwind CSS 4, Recharts, Framer Motion and `@supabase/supabase-js`.

## Run it

```
npm install
copy .env.example .env.local   # then fill in both values
npm run dev
```

Open http://localhost:3000 and sign in with the same email and password as the Athlete OS mobile app. Every table is protected by row level security, so nothing is readable before sign-in and each athlete sees only their own rows.

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` / `npm run typecheck` | ESLint and TypeScript |
| `npm run test:data` | Checks every data function against the live project |

## Pages

| Route | Content | Source |
| --- | --- | --- |
| `/` | Today's AI coach briefing | Edge function `ai-coach-daily-brief` |
| `/` | Recovery ring, HRV against the 30-day baseline, sleep, resting HR, strain, Body Battery | `recovery_logs` |
| `/` | Today's scheduled session with targets per movement | `workout_plans`, `planned_workouts`, `planned_exercises` |
| `/analytics` | Performance Management Chart (CTL, ATL, TSB) over 30, 60 or 90 days, daily load | RPC `calculate_pmc_metrics`, falling back to `fitness_fatigue_logs` |
| `/analytics` | HRV trend with 7-day and 30-day means; sleep performance against Body Battery | `recovery_logs` |
| `/history` | Logged sessions with volume, distance, RPE, sets, metcons and notes | `workout_logs`, `exercise_logs`, `metcon_logs` |

## Things to know

- The coach briefing comes from the `ai-coach-daily-brief` edge function, not from a table. Each call asks the language model, so the briefing is kept in the browser for the day and "Ask again" forces a new one.
- Today's session is read from the active plan stored in the database (the Hybrid Athlete plan seeded by the mobile app), not from the Markdown file.
- Day colour, the HRV baseline (30 days before today, at least 7 values, sample days left out when enough real days exist), plan-day arithmetic and the form zones follow the mobile app's rules. The form zones are: above +10 Peak / Fresh, −10 to +10 Optimal Training Zone, −30 to −10 High Fatigue, below −30 Overreaching Risk. A status appears after 14 days of load history.
- Sample data is labelled wherever it is shown, and History can hide it.

## Data check

`npm run test:data` runs without credentials. As an anonymous visitor a correct query is refused with Postgres code `42501`; a wrong table, column or relationship fails with a different code, and the script reports that as a failure. It also checks the calculations and that the browser is allowed to call the project from `http://localhost:3000`.

To read real data as well, set `ATHLETE_OS_EMAIL` and `ATHLETE_OS_PASSWORD` in the environment for that one run. Only row counts are printed. Add `ATHLETE_OS_BRIEF=1` to include the coach briefing (one language-model call).

## Layout

```
app/            routes: / , /analytics , /history
components/     app shell, UI primitives, and one folder per page
hooks/          useLoadable (loading, error, ready, reload)
lib/            Supabase client, auth, types, dates, calculations
lib/data/       one file per data area; every function takes the client first
scripts/        test-supabase.ts
```

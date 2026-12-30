# Athlete OS Dashboard

Web dashboard for Athlete OS: today's coach briefing and readiness orb, the fitness-fatigue chart, recovery trends, workout cost and aerobic efficiency, a 4-week block comparison, a macrocycle planner with a fitness projection, a biological-age estimate with longevity levers, a calendar stress analyser and workout history. It reads the same Supabase project as the mobile app and is dark-mode only.

Built with Next.js 15 (App Router), TypeScript, Tailwind CSS 4, Recharts, HTML canvas and `@supabase/supabase-js`.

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
| `/` | Readiness orb (composite readiness, coloured by WHOOP recovery), HRV against the 30-day baseline, sleep, resting HR, strain, Body Battery | `recovery_logs` |
| `/` | Today's scheduled session with targets per movement | `workout_plans`, `planned_workouts`, `planned_exercises` |
| `/analytics` | Performance Management Chart (CTL, ATL, TSB) over 30, 60 or 90 days, daily load | RPC `calculate_pmc_metrics`, falling back to `fitness_fatigue_logs` |
| `/analytics` | HRV trend with 7-day and 30-day means; sleep performance against Body Battery | `recovery_logs` |
| `/performance` | Workout cost (day strain against next-morning HRV drop), aerobic efficiency of Zone 2 runs, weekly distance, weekly and cumulative vert | `recovery_logs`, `workout_logs`, `exercise_logs`, `profiles` |
| `/benchmarks` | Two 4-week blocks side by side: estimated 1RM against average RPE per lift, Zone 2 pace and efficiency, tonnage, distance and strain | `workout_logs`, `exercise_logs`, `exercises`, `recovery_logs`, `profiles`, `workout_plans` |
| `/planner` | Target events, training blocks on a timeline and projected fitness (CTL) and form on race day | RPC `calculate_pmc_metrics`, optional table `macrocycle_plans`, browser storage |
| `/healthspan` | Biological age from nine inputs and the top 3 longevity levers | `recovery_logs`, `workout_logs`, `profiles`, plus values typed on the page |
| `/stress-calendar` | Calendar events ranked by next-morning HRV, sleep and resting HR, with day strain taken out | An `.ics` file read in the browser, `recovery_logs` |
| `/history` | Logged sessions with volume, distance, RPE, sets, metcons and notes | `workout_logs`, `exercise_logs`, `metcon_logs` |

## Things to know

- The coach briefing comes from the `ai-coach-daily-brief` edge function, not from a table. Each call asks the language model, so the briefing is kept in the browser for the day and "Ask again" forces a new one.
- Today's session is read from the active plan stored in the database (the Hybrid Athlete plan seeded by the mobile app), not from the Markdown file.
- Day colour, the HRV baseline (30 days before today, at least 7 values, sample days left out when enough real days exist), plan-day arithmetic and the form zones follow the mobile app's rules. The form zones are: above +10 Peak / Fresh, −10 to +10 Optimal Training Zone, −30 to −10 High Fatigue, below −30 Overreaching Risk. A status appears after 14 days of load history.
- Sample data is labelled wherever it is shown, and History can hide it.

## Advanced modules

### Readiness orb

`components/ReadinessOrb.tsx` draws 1,500 particles on a rotating sphere on one canvas, sorted by depth and faded with distance, with a breathing pulse of `1 + Math.sin(t * 0.9) * 0.026`. `ORB_COLOR` follows today's WHOOP recovery: green from 67%, yellow from 34%, red below. The number in the centre is the composite readiness: WHOOP recovery 45%, HRV against the 30-day baseline 20%, sleep performance 20%, Body Battery 15%; the weight of a missing part is shared among the rest. The animation stops when the orb is off screen or the tab is hidden, and shows a still frame when the system asks for reduced motion.

### Healthspan

The biological age is this dashboard's own estimate, not WHOOP Age. It uses the same nine inputs WHOOP lists (sleep duration, sleep consistency, time in HR zones 1-3, time in zones 4-5, strength time, steps, VO2 max, resting HR, lean body mass). Each input is turned into years from published cohort studies with the rule of thumb that 10% higher mortality risk is about one year; the years are added to calendar age. The page links every source. A lever's potential is the years gained by moving from the current value to a realistic next target, and the three largest are shown with a recommendation.

Resting HR (30-day mean), strength minutes and zone minutes (last 4 weeks of logged sessions) are filled in from Supabase and can be overwritten. Age, sex, sleep duration, sleep consistency, steps, VO2 max and body fat are not stored in Supabase and are typed in; they are kept in this browser's local storage only. Zone minutes from Supabase count logged runs by their average heart rate, so they are a low estimate next to WHOOP's all-day figure.

### Calendar stress

Export a calendar as `.ics` (Google Calendar: Settings, Import & export; Outlook: Save calendar; Apple Calendar: File, Export) and drop it on the page. The file is parsed in the browser and is never uploaded or stored; it is forgotten when the tab closes. The parser (`lib/ics.ts`) handles time zones, repeating events (daily, weekly, monthly, yearly), exceptions and moved occurrences; all-day, cancelled and declined events are left out.

For each event day the next morning's HRV (against its trailing 30-day mean), sleep performance and resting HR are read. Each is regressed on that day's WHOOP strain and only the remainder is kept, so a hard interval day is not blamed on a meeting held the same day. A meeting, event type or person is then compared with the other meeting days and ranked; groups need 3 separate days and carry a confidence label. This is correlation in one person's data, not proof of cause.

### Performance

- Workout cost uses WHOOP day strain, because the database has no strain per session. Days above 14 are highlighted.
- Aerobic efficiency is speed (metres per minute) divided by average heart rate, for runs of 2 km or more at or under the top of Zone 2 from the profile's zones (else 89% of threshold HR, else 78% of maximum HR). Power is not stored, so it is pace based.
- Vert needs an optional numeric column `exercise_logs.elevation_gain_m` (metres). The mobile app does not write it yet; until it exists the card says so. The page looks for the column once per browser session, which shows as one refused request in the browser console.

### Benchmarks

- A block is four weeks, Monday to Sunday. Blocks line up with the start of the active workout plan, or with the current week when there is none, and go back 56 weeks. The page opens on the latest finished block against the one before it; any two can be chosen.
- Strength: the best estimated one-rep max of each block per lift, Epley (`weight × (1 + reps / 30)`), from sets of 1 to 12 reps with a weight. It is shown beside the average RPE logged for that lift; a set without RPE uses the session RPE and is marked. A change within 1% counts as no change, and an RPE change under 0.5 as the same effort. Only lifts logged in both blocks are compared.
- Aerobic efficiency: runs of 2 km or more at or under the top of Zone 2, the same rule as the Performance page. Average pace is total time over total distance; the efficiency factor is metres per minute per heartbeat.
- Volume and load: lifting tonnage (weight × reps; bodyweight sets carry none), running distance, and average WHOOP day strain, each with the net change and a week-by-week chart.

### Planner

- Events have a name, type, date, optional target fitness and a priority. The main event is the next A event, or the next event of any priority when there is no A.
- Blocks are Base, Build, Peak, Deload and Taper, each with a length in weeks and a fitness change per week (defaults +2, +3.5, +1, 0 and -2.5). They run back to back from the plan's start date. "Auto-plan" lays out blocks from this week's Monday to the main event, ending with a taper in race week, and asks before replacing existing blocks.
- Projection (`lib/planner.ts`): it starts from today's measured CTL, or a value typed in. Inside a block CTL moves by the weekly figure spread evenly over seven days; outside any block it stays flat. With the 42-day constant the daily load that produces a weekly change `r` is `CTL + 6 × r`, never below zero, so fitness cannot fall faster than complete rest allows. Fatigue (ATL, 7 days) and form (TSB) follow from that load. Real weeks have hard and easy days, so form on a single day is a guide.
- Saving: the plan is kept in this browser's local storage. To keep it in the account as well, run `supabase/macrocycle_plans.sql` once in the Supabase SQL editor; it adds one table with row level security and changes nothing else. With the table in place the page saves to both and the newer copy wins. Until then the page looks for the table once per browser session, which shows as one refused request in the browser console.

## Data check

`npm run test:data` runs without credentials. As an anonymous visitor a correct query is refused with Postgres code `42501`; a wrong table, column or relationship fails with a different code, and the script reports that as a failure. It also checks the calculations (including the calendar parser, the calendar stress ranking, the healthspan model and the performance maths, in `scripts/module-checks.ts`, and the planner projection and block comparison, in `scripts/planner-checks.ts`) and that the browser is allowed to call the project from `http://localhost:3000`.

To read real data as well, set `ATHLETE_OS_EMAIL` and `ATHLETE_OS_PASSWORD` in the environment for that one run. Only row counts are printed. Add `ATHLETE_OS_BRIEF=1` to include the coach briefing (one language-model call).

## Layout

```
app/            routes: / , /analytics , /performance , /benchmarks , /planner , /healthspan , /stress-calendar , /history
components/     app shell, UI primitives, and one folder per page
hooks/          useLoadable (loading, error, ready, reload)
lib/            Supabase client, auth, types, dates, calculations
lib/data/       one file per data area; every function takes the client first
scripts/        test-supabase.ts, module-checks.ts, planner-checks.ts
supabase/       macrocycle_plans.sql (optional table for the planner)
```

"use client";

import { useEffect, useMemo, useState } from "react";

import { AgeSummary, Method, TopLevers } from "@/components/healthspan/sections";
import { Button, Card, CardTitle, Notice, PageHeader, RefreshButton, Segmented } from "@/components/ui";
import { useLoadable } from "@/hooks/use-loadable";
import { useAthlete } from "@/lib/auth-context";
import { cn } from "@/lib/cn";
import { getRecoveryHistory } from "@/lib/data/recovery";
import { getTraining } from "@/lib/data/training";
import { localIsoDate } from "@/lib/dates";
import { computeHealthspan, zone3Ceiling, zoneMinutesPerWeek, type HealthspanInputs, type Sex } from "@/lib/healthspan";
import { mean } from "@/lib/stats";

type FieldKey =
  | "age"
  | "sleepHours"
  | "sleepConsistency"
  | "steps"
  | "vo2max"
  | "bodyFatPercent"
  | "restingHr"
  | "strengthMinutes"
  | "zone13Minutes"
  | "zone45Minutes";

type FieldSpec = {
  key: FieldKey;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  /** Where to find the number, shown when nothing is prefilled. */
  help: string;
};

const FIELDS: readonly FieldSpec[] = [
  { key: "age", label: "Age", unit: "years", min: 18, max: 100, step: 1, help: "Your calendar age." },
  { key: "sleepHours", label: "Sleep duration", unit: "h / night", min: 3, max: 12, step: 0.1, help: "Average hours asleep, from WHOOP or Garmin." },
  { key: "sleepConsistency", label: "Sleep consistency", unit: "%", min: 0, max: 100, step: 1, help: "WHOOP sleep consistency, the average of recent weeks." },
  { key: "steps", label: "Daily steps", unit: "steps", min: 0, max: 40000, step: 100, help: "Average steps per day, from Garmin or your phone." },
  { key: "vo2max", label: "VO2 max", unit: "ml/kg/min", min: 15, max: 90, step: 0.1, help: "From Garmin, WHOOP or a lab test." },
  { key: "bodyFatPercent", label: "Body fat", unit: "%", min: 3, max: 60, step: 0.1, help: "From a smart scale or a body scan. Lean body mass is the rest." },
  { key: "restingHr", label: "Resting heart rate", unit: "bpm", min: 30, max: 120, step: 1, help: "Average resting heart rate." },
  { key: "strengthMinutes", label: "Strength training", unit: "min / week", min: 0, max: 1500, step: 5, help: "Minutes of strength work in a typical week." },
  { key: "zone13Minutes", label: "Time in HR zones 1–3", unit: "min / week", min: 0, max: 3000, step: 5, help: "Easy to moderate cardio in a typical week." },
  { key: "zone45Minutes", label: "Time in HR zones 4–5", unit: "min / week", min: 0, max: 600, step: 1, help: "Hard cardio in a typical week." },
];

type Stored = { values: Partial<Record<FieldKey, string>>; sex: Sex | "" };

const EMPTY: Stored = { values: {}, sex: "" };

const SEX_OPTIONS = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
] as const;

function storageKey(athleteId: string): string {
  return `athlete-os:healthspan:v1:${athleteId}`;
}

function readStored(athleteId: string): Stored {
  if (typeof window === "undefined") {
    return EMPTY;
  }
  try {
    const text = window.localStorage.getItem(storageKey(athleteId));
    if (!text) {
      return EMPTY;
    }
    const parsed = JSON.parse(text) as Partial<Stored> | null;
    const values: Partial<Record<FieldKey, string>> = {};
    for (const field of FIELDS) {
      const value = parsed?.values?.[field.key];
      if (typeof value === "string") {
        values[field.key] = value;
      }
    }
    return { values, sex: parsed?.sex === "male" || parsed?.sex === "female" ? parsed.sex : "" };
  } catch {
    return EMPTY;
  }
}

type Auto = { value: number; note: string };

type Resolved = { value: number | null; error: string | null; source: "manual" | "auto" | "none" };

function resolve(field: FieldSpec, text: string | undefined, auto: Auto | undefined): Resolved {
  const typed = (text ?? "").trim().replace(",", ".");
  if (typed === "") {
    return auto ? { value: auto.value, error: null, source: "auto" } : { value: null, error: null, source: "none" };
  }
  const value = Number(typed);
  if (!Number.isFinite(value) || value < field.min || value > field.max) {
    return { value: null, error: `Enter a number from ${field.min} to ${field.max.toLocaleString("en-US")}.`, source: "manual" };
  }
  return { value, error: null, source: "manual" };
}

function rounded(value: number, step: number): number {
  const digits = step < 1 ? 1 : 0;
  return Number(value.toFixed(digits));
}

export default function HealthspanPage() {
  const { db, athlete } = useAthlete();
  const [today] = useState(() => localIsoDate());
  const [stored, setStored] = useState<Stored>(() => readStored(athlete.id));

  // Manual inputs stay in this browser only.
  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey(athlete.id), JSON.stringify(stored));
    } catch {
      // Storage can be unavailable in private mode; the page still works for the visit.
    }
  }, [athlete.id, stored]);

  const loaded = useLoadable(
    async () => {
      const [recovery, training] = await Promise.all([
        getRecoveryHistory(db, 30, today),
        getTraining(db, athlete.id, 28, today),
      ]);
      return { recovery, training };
    },
    `${athlete.id}:${today}`,
  );
  const data = loaded.state.status === "ready" ? loaded.state.data : null;

  const auto = useMemo(() => {
    const values: Partial<Record<FieldKey, Auto>> = {};
    if (!data) {
      return values;
    }
    const resting = data.recovery.map((day) => day.restingHr).filter((value): value is number => value !== null);
    const restingMean = mean(resting);
    if (restingMean !== null && resting.length >= 3) {
      values.restingHr = { value: Math.round(restingMean), note: `Garmin, mean of ${resting.length} days` };
    }
    const sessions = data.training.sessions;
    if (sessions.length > 0) {
      const strength = sessions.reduce((total, session) => total + session.strengthMinutes, 0) / 4;
      values.strengthMinutes = { value: Math.round(strength), note: "Logged strength sessions, last 4 weeks" };
      const zones = zoneMinutesPerWeek(
        sessions.flatMap((session) => session.runs),
        zone3Ceiling(data.training.profile),
        4,
      );
      if (zones) {
        values.zone13Minutes = { value: Math.round(zones.zone13), note: "Runs by average heart rate, last 4 weeks" };
        values.zone45Minutes = { value: Math.round(zones.zone45), note: "Runs by average heart rate, last 4 weeks" };
      }
    }
    return values;
  }, [data]);

  const resolved = useMemo(() => {
    const map = {} as Record<FieldKey, Resolved>;
    for (const field of FIELDS) {
      map[field.key] = resolve(field, stored.values[field.key], auto[field.key]);
    }
    return map;
  }, [stored.values, auto]);

  const result = useMemo(() => {
    const inputs: HealthspanInputs = {
      age: resolved.age.value,
      sex: stored.sex === "" ? null : stored.sex,
      sleepHours: resolved.sleepHours.value,
      sleepConsistency: resolved.sleepConsistency.value,
      zone13Minutes: resolved.zone13Minutes.value,
      zone45Minutes: resolved.zone45Minutes.value,
      strengthMinutes: resolved.strengthMinutes.value,
      steps: resolved.steps.value,
      vo2max: resolved.vo2max.value,
      restingHr: resolved.restingHr.value,
      bodyFatPercent: resolved.bodyFatPercent.value,
    };
    return computeHealthspan(inputs);
  }, [resolved, stored.sex]);

  const setValue = (key: FieldKey, value: string) =>
    setStored((previous) => ({ ...previous, values: { ...previous.values, [key]: value } }));
  const hasManual = stored.sex !== "" || FIELDS.some((field) => (stored.values[field.key] ?? "").trim() !== "");
  const busy = loaded.state.status === "loading" || (loaded.state.status === "ready" && loaded.state.refreshing);

  return (
    <>
      <PageHeader
        title="Healthspan"
        subtitle="A biological age estimate from nine inputs, and the three changes worth the most years"
        actions={<RefreshButton onClick={loaded.reload} busy={busy} />}
      />

      <div className="space-y-4">
        {loaded.state.status === "error" ? (
          <Notice>
            {loaded.state.message} Values from your data are not prefilled; you can still type every input yourself.
          </Notice>
        ) : null}

        <div className="grid items-start gap-4 xl:grid-cols-2">
          <AgeSummary result={result} />
          <TopLevers result={result} />
        </div>

        <Card aria-labelledby="inputs-title">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle>
                <span id="inputs-title">Your inputs</span>
              </CardTitle>
              <p className="mt-1 max-w-2xl text-xs text-muted">
                Sleep duration, sleep consistency, steps, VO2 max and body fat are not stored by Athlete OS, so type
                them from WHOOP or Garmin. What you type is saved in this browser only. Clear a prefilled field to go
                back to the value from your data.
              </p>
            </div>
            <Button variant="secondary" onClick={() => setStored(EMPTY)} disabled={!hasManual}>
              Clear my entries
            </Button>
          </div>

          <div className="mt-5 grid gap-x-5 gap-y-5 sm:grid-cols-2 xl:grid-cols-3">
            <div>
              <p id="sex-label" className="text-sm font-medium text-ink">
                Sex
              </p>
              <div className="mt-1.5">
                <Segmented
                  label="Sex"
                  options={SEX_OPTIONS}
                  value={stored.sex as Sex}
                  onChange={(sex) => setStored((previous) => ({ ...previous, sex }))}
                />
              </div>
              <p className="mt-1.5 text-xs text-muted">Used for the VO2 max and lean mass reference values.</p>
            </div>

            {FIELDS.map((field) => {
              const state = resolved[field.key];
              const prefill = auto[field.key];
              const id = `healthspan-${field.key}`;
              return (
                <div key={field.key}>
                  <label htmlFor={id} className="flex items-baseline justify-between gap-2 text-sm font-medium text-ink">
                    {field.label}
                    <span className="text-xs font-normal text-muted">{field.unit}</span>
                  </label>
                  <input
                    id={id}
                    type="number"
                    inputMode="decimal"
                    min={field.min}
                    max={field.max}
                    step={field.step}
                    value={stored.values[field.key] ?? ""}
                    placeholder={prefill ? String(rounded(prefill.value, field.step)) : "Not entered"}
                    aria-invalid={state.error !== null}
                    aria-describedby={`${id}-hint`}
                    onChange={(event) => setValue(field.key, event.target.value)}
                    className={cn(
                      "num mt-1.5 block h-11 w-full rounded-lg border bg-bg px-3 text-base text-ink placeholder:text-muted hover:border-line-strong",
                      state.error ? "border-danger" : "border-line",
                    )}
                  />
                  <p id={`${id}-hint`} className={cn("mt-1.5 text-xs", state.error ? "text-danger" : "text-muted")}>
                    {state.error ??
                      (prefill
                        ? state.source === "auto"
                          ? `From your data: ${prefill.note}.`
                          : `Your entry. From your data: ${rounded(prefill.value, field.step)} (${prefill.note}).`
                        : field.help)}
                  </p>
                </div>
              );
            })}
          </div>
        </Card>

        <Method />
      </div>
    </>
  );
}

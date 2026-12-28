import { clamp, interpolate } from "@/lib/stats";

/**
 * A biological-age estimate in the spirit of WHOOP Age, built from published
 * population studies. It is this dashboard's own model, not WHOOP's.
 *
 * Each input gets a number of years: zero at the commonly recommended level,
 * negative (younger) when better, positive (older) when worse. A hazard ratio
 * from a cohort study is turned into years with the rule of thumb that 10%
 * higher mortality risk is about one year of ageing: years = ln(HR) / ln(1.1).
 * The years are summed and added to calendar age. Sources are listed in
 * `HEALTHSPAN_SOURCES`.
 */

export type Sex = "male" | "female";

export type LeverKey =
  | "sleepHours"
  | "sleepConsistency"
  | "zone13Minutes"
  | "zone45Minutes"
  | "strengthMinutes"
  | "steps"
  | "vo2max"
  | "restingHr"
  | "leanMass";

export type HealthspanInputs = {
  age: number | null;
  sex: Sex | null;
  /** Hours of sleep per night. */
  sleepHours: number | null;
  /** Sleep consistency, 0 to 100%. */
  sleepConsistency: number | null;
  /** Minutes per week in heart-rate zones 1 to 3. */
  zone13Minutes: number | null;
  /** Minutes per week in heart-rate zones 4 and 5. */
  zone45Minutes: number | null;
  /** Minutes of strength training per week. */
  strengthMinutes: number | null;
  /** Steps per day. */
  steps: number | null;
  /** ml/kg/min. */
  vo2max: number | null;
  /** Beats per minute. */
  restingHr: number | null;
  /** Body fat, percent of body weight. Lean body mass is the rest. */
  bodyFatPercent: number | null;
};

type Anchors = readonly (readonly [number, number])[];

const SLEEP_HOURS: Anchors = [
  [4, 2.5],
  [5, 1.7],
  [6, 0.8],
  [7, 0],
  [7.5, -0.4],
  [8, -0.5],
  [8.5, -0.5],
  [9.5, 0],
  [10.5, 1],
];

const SLEEP_CONSISTENCY: Anchors = [
  [40, 3],
  [55, 1.5],
  [70, 0],
  [80, -0.8],
  [90, -1.5],
  [100, -1.8],
];

const ZONE13_MINUTES: Anchors = [
  [0, 2.5],
  [75, 1.1],
  [150, 0],
  [300, -0.8],
  [450, -1.1],
  [600, -1.3],
];

const ZONE45_MINUTES: Anchors = [
  [0, 0.8],
  [10, 0.4],
  [20, 0],
  [40, -0.4],
  [60, -0.6],
];

const STRENGTH_MINUTES: Anchors = [
  [0, 1.5],
  [15, 0.7],
  [30, 0],
  [60, -0.4],
];

const STEPS: Anchors = [
  [2500, 4],
  [3500, 3.2],
  [5800, 0.9],
  [8000, 0],
  [10900, -1.6],
  [12500, -1.8],
];

/** FRIEND registry treadmill VO2 max, 50th percentile, at the middle of each decade from the 20s to the 70s. */
const VO2_MEDIAN: Record<Sex, Anchors> = {
  male: [
    [25, 48.0],
    [35, 42.4],
    [45, 37.8],
    [55, 32.6],
    [65, 28.2],
    [75, 24.4],
  ],
  female: [
    [25, 37.6],
    [35, 30.2],
    [45, 26.7],
    [55, 23.4],
    [65, 20.0],
    [75, 18.3],
  ],
};

/** 13% lower mortality per MET (3.5 ml/kg/min) is about 1.46 years, or 0.42 years per ml/kg/min. */
const VO2_YEARS_PER_UNIT = 0.42;
const VO2_CAP = 4;
/** Relative risk 1.09 per 10 bpm is about 0.9 years, or 0.09 years per beat, counted from 60 bpm. */
const RHR_YEARS_PER_BEAT = 0.09;
const RHR_REFERENCE = 60;
/** Lean body mass share that scores zero. A deliberately small weight: the evidence is weaker here. */
const LEAN_REFERENCE: Record<Sex, number> = { male: 80, female: 72 };
const LEAN_YEARS_PER_POINT = 0.15;
const LEAN_CAP = 2;

export function expectedVo2max(age: number, sex: Sex): number {
  return interpolate(VO2_MEDIAN[sex], age);
}

type Context = { age: number | null; sex: Sex | null };

type LeverSpec = {
  key: LeverKey;
  label: string;
  unit: string;
  /** Years for a value. Null when the lever needs age or sex that was not given. */
  years: (value: number, context: Context) => number | null;
  /** A realistic next target, or null when the value is already at or past it. */
  target: (value: number, context: Context) => number | null;
};

function leanReference(sex: Sex | null): number {
  return sex ? LEAN_REFERENCE[sex] : (LEAN_REFERENCE.male + LEAN_REFERENCE.female) / 2;
}

const LEVERS: readonly LeverSpec[] = [
  {
    key: "sleepHours",
    label: "Sleep duration",
    unit: "h",
    years: (value) => interpolate(SLEEP_HOURS, value),
    target: (value) => (value < 7.75 ? 8 : value > 9 ? 8.5 : null),
  },
  {
    key: "sleepConsistency",
    label: "Sleep consistency",
    unit: "%",
    years: (value) => interpolate(SLEEP_CONSISTENCY, value),
    target: (value) => (value < 85 ? 85 : null),
  },
  {
    key: "zone13Minutes",
    label: "Time in HR zones 1–3",
    unit: "min/wk",
    years: (value) => interpolate(ZONE13_MINUTES, value),
    target: (value) => (value < 300 ? 300 : null),
  },
  {
    key: "zone45Minutes",
    label: "Time in HR zones 4–5",
    unit: "min/wk",
    years: (value) => interpolate(ZONE45_MINUTES, value),
    target: (value) => (value < 40 ? 40 : null),
  },
  {
    key: "strengthMinutes",
    label: "Strength training",
    unit: "min/wk",
    years: (value) => interpolate(STRENGTH_MINUTES, value),
    target: (value) => (value < 60 ? 60 : null),
  },
  {
    key: "steps",
    label: "Daily steps",
    unit: "steps",
    years: (value) => interpolate(STEPS, value),
    target: (value) => (value < 10_000 ? 10_000 : null),
  },
  {
    key: "vo2max",
    label: "VO2 max",
    unit: "ml/kg/min",
    years: (value, { age, sex }) =>
      age === null || sex === null
        ? null
        : clamp(-VO2_YEARS_PER_UNIT * (value - expectedVo2max(age, sex)), -VO2_CAP, VO2_CAP),
    target: (value, { age, sex }) => {
      if (age === null || sex === null) {
        return null;
      }
      // One MET more is a realistic gain from a few months of structured training.
      const best = expectedVo2max(age, sex) + VO2_CAP / VO2_YEARS_PER_UNIT;
      return value >= best ? null : Math.round((value + 3.5) * 10) / 10;
    },
  },
  {
    key: "restingHr",
    label: "Resting heart rate",
    unit: "bpm",
    years: (value) => RHR_YEARS_PER_BEAT * (clamp(value, 40, 100) - RHR_REFERENCE),
    target: (value) => (value > 50 ? Math.max(50, Math.round(value - 5)) : null),
  },
  {
    key: "leanMass",
    label: "Lean body mass",
    unit: "%",
    years: (value, { sex }) => clamp(-LEAN_YEARS_PER_POINT * (value - leanReference(sex)), -LEAN_CAP, LEAN_CAP),
    target: (value, { sex }) => {
      const ceiling = leanReference(sex) + 10;
      return value >= ceiling - 0.5 ? null : Math.min(ceiling, Math.round((value + 3) * 10) / 10);
    },
  },
];

export const LEVER_COUNT = LEVERS.length;

export type LeverResult = {
  key: LeverKey;
  label: string;
  unit: string;
  /** The value used. Null when the input is missing. */
  value: number | null;
  /** Years this input adds (positive) or takes off (negative). Null when not counted. */
  years: number | null;
  target: number | null;
  /** Years gained by moving from the value to the target. Zero when already there. */
  gain: number;
  /** Why the lever is not counted, when it is not. */
  missing: string | null;
};

export type HealthspanResult = {
  age: number | null;
  /** Calendar age plus the sum of the lever years. Null without an age. */
  biologicalAge: number | null;
  /** Sum of the lever years. Negative means younger than calendar age. Null when no lever is counted. */
  delta: number | null;
  /** How many of the nine inputs are counted. */
  used: number;
  levers: LeverResult[];
  /** Up to three counted levers with the largest gain, largest first. */
  top: LeverResult[];
};

function valueOf(inputs: HealthspanInputs, key: LeverKey): number | null {
  if (key === "leanMass") {
    return inputs.bodyFatPercent === null ? null : 100 - inputs.bodyFatPercent;
  }
  return inputs[key];
}

export function computeHealthspan(inputs: HealthspanInputs): HealthspanResult {
  const context: Context = { age: inputs.age, sex: inputs.sex };
  const levers: LeverResult[] = LEVERS.map((spec) => {
    const value = valueOf(inputs, spec.key);
    const base = { key: spec.key, label: spec.label, unit: spec.unit };
    if (value === null || !Number.isFinite(value)) {
      return { ...base, value: null, years: null, target: null, gain: 0, missing: "Not entered" };
    }
    const years = spec.years(value, context);
    if (years === null) {
      return { ...base, value, years: null, target: null, gain: 0, missing: "Needs your age and sex" };
    }
    const target = spec.target(value, context);
    const targetYears = target === null ? null : spec.years(target, context);
    const gain = targetYears === null ? 0 : Math.max(0, years - targetYears);
    return { ...base, value, years, target: gain > 0.005 ? target : null, gain: gain > 0.005 ? gain : 0, missing: null };
  });
  const counted = levers.filter((lever) => lever.years !== null);
  const delta = counted.length === 0 ? null : counted.reduce((total, lever) => total + (lever.years ?? 0), 0);
  const top = counted
    .filter((lever) => lever.gain > 0)
    .sort((left, right) => right.gain - left.gain)
    .slice(0, 3);
  return {
    age: inputs.age,
    biologicalAge: inputs.age === null || delta === null ? null : inputs.age + delta,
    delta,
    used: counted.length,
    levers,
    top,
  };
}

function hoursAndMinutes(hours: number): string {
  const minutes = Math.round(hours * 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
}

function whole(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

/** A recommendation worded with the athlete's own numbers. Only for levers that have a target. */
export function recommendationFor(lever: LeverResult): string {
  const { value, target } = lever;
  if (value === null || target === null) {
    return "";
  }
  switch (lever.key) {
    case "sleepHours":
      return value > target
        ? `You average ${hoursAndMinutes(value)} a night, which is on the long side. Very long sleep often signals poor sleep quality or under-recovery. Keep a fixed wake time and aim for about ${hoursAndMinutes(target)}.`
        : `You average ${hoursAndMinutes(value)} a night. Add ${hoursAndMinutes(target - value)} to reach ${hoursAndMinutes(target)}: move bedtime 15 minutes earlier each week and keep the wake time fixed.`;
    case "sleepConsistency":
      return `Your sleep consistency is ${whole(value)}%. Aim for ${whole(target)}%: keep bedtime and wake time within the same 30 to 45 minutes every day, weekends included. Regularity predicts longevity more strongly than duration.`;
    case "zone13Minutes": {
      const sessions = Math.max(1, Math.round((target - value) / 45));
      return `You log ${whole(value)} minutes a week in zones 1 to 3. Add ${whole(target - value)} minutes to reach ${whole(target)}, for example ${sessions === 1 ? "one extra easy session" : `${sessions} extra easy sessions`} of about 45 minutes: easy runs, brisk walks or cycling.`;
    }
    case "zone45Minutes":
      return `You log ${whole(value)} minutes a week in zones 4 and 5. Build to ${whole(target)} with one interval session a week, such as 4 to 6 repeats of 4 minutes hard with 3 minutes easy. Keep it away from red recovery days.`;
    case "strengthMinutes":
      return `You do ${whole(value)} minutes of strength work a week. Reach ${whole(target)} minutes with two sessions of about 30 minutes built on squat, hinge, push, pull and carry. Benefits level off beyond an hour a week.`;
    case "steps":
      return `You average ${whole(value)} steps a day. Add ${whole(target - value)} to reach ${whole(target)}: about ${whole((target - value) / 100)} minutes of walking, split across a morning walk and walking calls.`;
    case "vo2max":
      return `Your VO2 max is ${value.toFixed(1)}. Raising it to ${target.toFixed(1)} is one metabolic equivalent, linked to about 13% lower mortality. Combine a larger easy volume with one weekly VO2 session of 4 by 4 minutes at 90 to 95% of maximum heart rate.`;
    case "restingHr":
      return `Your resting heart rate is ${whole(value)} bpm. Bringing it to ${whole(target)} bpm usually follows more easy aerobic volume, steadier sleep and less alcohol and late caffeine. Expect the change over 8 to 12 weeks.`;
    case "leanMass":
      return `Your lean body mass is ${value.toFixed(1)}% (body fat ${(100 - value).toFixed(1)}%). Move to ${target.toFixed(1)}% by holding strength training at two or more sessions a week, eating 1.6 to 2.0 g of protein per kg and keeping any calorie deficit small.`;
  }
}

export type SourceLink = { label: string; href: string; note: string };

export const HEALTHSPAN_SOURCES: readonly SourceLink[] = [
  {
    label: "WHOOP: Healthspan, WHOOP Age and Pace of Aging",
    href: "https://support.whoop.com/s/article/Healthspan-WHOOP-Age-Pace-of-Aging-Guide?language=en_US",
    note: "The nine inputs WHOOP uses.",
  },
  {
    label: "WHOOP Healthspan white paper (2025)",
    href: "https://assets.ctfassets.net/rbzqg6pelgqa/3ONehqJslbqxI7CQlwGjfT/36429d6f66940e1fd866a772ed5bfc93/WHOOP_2025_White_Paper_Healthspan__6_.pdf",
    note: "Each contributor adds or takes off years; consistency under 70% adds years.",
  },
  {
    label: "Gadgets & Wearables: the science behind WHOOP Healthspan",
    href: "https://gadgetsandwearables.com/2025/08/07/science-behind-whoop-health-span/",
    note: "Turning hazard ratios into years: about one year per 10% risk.",
  },
  {
    label: "Kodama et al. 2009, JAMA",
    href: "https://jamanetwork.com/journals/jama/fullarticle/1108396",
    note: "VO2 max: 13% lower mortality per metabolic equivalent.",
  },
  {
    label: "FRIEND registry reference values, 2015",
    href: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4919021/",
    note: "Median VO2 max by age and sex.",
  },
  {
    label: "Paluch et al. 2022, Lancet Public Health",
    href: "https://pmc.ncbi.nlm.nih.gov/articles/PMC9289978/",
    note: "Steps per day and mortality in 15 cohorts.",
  },
  {
    label: "Windred et al. 2024, Sleep",
    href: "https://pmc.ncbi.nlm.nih.gov/articles/PMC10782501/",
    note: "Sleep regularity predicts mortality more strongly than duration.",
  },
  {
    label: "Sleep duration and mortality, Korean cohort",
    href: "https://pmc.ncbi.nlm.nih.gov/articles/PMC12357935/",
    note: "Higher risk with sleep longer than 8 hours.",
  },
  {
    label: "Momma et al. 2022, British Journal of Sports Medicine",
    href: "https://bjsm.bmj.com/content/56/13/755",
    note: "Strength training: largest benefit at 30 to 60 minutes a week.",
  },
  {
    label: "Zhang et al. 2016, CMAJ",
    href: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4754196/",
    note: "Resting heart rate: 9% higher mortality per 10 bpm.",
  },
  {
    label: "Lee et al. 2022, Circulation",
    href: "https://pubmed.ncbi.nlm.nih.gov/35876019/",
    note: "Moderate and vigorous activity minutes and mortality.",
  },
];

/** Minutes per week in zones 1 to 3 and in zones 4 and 5, from runs with an average heart rate. */
export function zoneMinutesPerWeek(
  runs: readonly { minutes: number | null; avgHr: number | null }[],
  boundary: number | null,
  weeks: number,
): { zone13: number; zone45: number } | null {
  if (boundary === null || weeks <= 0) {
    return null;
  }
  let low = 0;
  let high = 0;
  let counted = 0;
  for (const run of runs) {
    if (run.minutes === null || run.avgHr === null) {
      continue;
    }
    counted += 1;
    if (run.avgHr <= boundary) {
      low += run.minutes;
    } else {
      high += run.minutes;
    }
  }
  return counted === 0 ? null : { zone13: low / weeks, zone45: high / weeks };
}

/**
 * Highest heart rate that still counts as zone 3: the third zone bound when
 * zones are set, else 94% of threshold HR, else 87% of maximum HR.
 */
export function zone3Ceiling(profile: {
  hrZones: number[] | null;
  thresholdHr: number | null;
  maxHr: number | null;
}): number | null {
  if (profile.hrZones && profile.hrZones.length >= 3) {
    return profile.hrZones[2];
  }
  if (profile.thresholdHr) {
    return Math.round(profile.thresholdHr * 0.94);
  }
  if (profile.maxHr) {
    return Math.round(profile.maxHr * 0.87);
  }
  return null;
}

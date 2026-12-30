/** Macrocycle planner: training blocks, target events and the fitness projection. No React, no network. */
import { addDays, dayNumber, isoDateOfDay } from "@/lib/dates";

export type BlockType = "base" | "build" | "peak" | "deload" | "taper";

export const BLOCK_TYPES: readonly BlockType[] = ["base", "build", "peak", "deload", "taper"];

export const BLOCK_SPEC: Record<BlockType, { label: string; rampPerWeek: number; weeks: number; note: string }> = {
  base: { label: "Base", rampPerWeek: 2, weeks: 4, note: "Steady aerobic volume" },
  build: { label: "Build", rampPerWeek: 3.5, weeks: 3, note: "Harder, more specific work" },
  peak: { label: "Peak", rampPerWeek: 1, weeks: 2, note: "Sharpest sessions, little extra load" },
  deload: { label: "Deload", rampPerWeek: 0, weeks: 1, note: "Fitness held flat" },
  taper: { label: "Taper", rampPerWeek: -2.5, weeks: 2, note: "Load falls so form rises" },
};

export type EventKind = "road" | "trail" | "lifting" | "other";

export const EVENT_KIND_LABEL: Record<EventKind, string> = {
  road: "Road race",
  trail: "Trail run",
  lifting: "Powerlifting peak",
  other: "Other",
};

export const EVENT_KINDS: readonly EventKind[] = ["road", "trail", "lifting", "other"];

export type EventPriority = "A" | "B" | "C";

export const EVENT_PRIORITIES: readonly EventPriority[] = ["A", "B", "C"];

export type PlanBlock = {
  id: string;
  type: BlockType;
  weeks: number;
  /** Planned change in fitness (CTL) per week. Negative during a taper. */
  rampPerWeek: number;
};

export type PlanEvent = {
  id: string;
  name: string;
  kind: EventKind;
  /** `YYYY-MM-DD`. */
  date: string;
  /** Fitness (CTL) wanted on the day. Null when no target is set. */
  targetCtl: number | null;
  priority: EventPriority;
};

export type MacroPlan = {
  version: 1;
  /** First day of the first block. */
  startsOn: string;
  /** Fitness to project from instead of the measured value. Null uses the measured value. */
  startCtl: number | null;
  blocks: PlanBlock[];
  events: PlanEvent[];
  /** ISO 8601 instant of the last edit. */
  updatedAt: string;
};

export const MAX_BLOCK_WEEKS = 26;
export const MAX_RAMP = 10;
/** Room for a two-year auto-plan, which is about fifty blocks. */
export const MAX_BLOCKS = 60;
export const MAX_EVENTS = 20;
export const MAX_CTL = 250;
/** The projection never runs further than two years ahead. */
export const MAX_HORIZON_DAYS = 730;
/** A weekly ramp above this is flagged as steep. */
export const STEEP_RAMP = 5;

const CTL_DAYS = 42;
const ATL_DAYS = 7;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function newId(): string {
  const source = globalThis.crypto;
  if (source && typeof source.randomUUID === "function") {
    return source.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && ISO_DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export function emptyPlan(startsOn: string): MacroPlan {
  return { version: 1, startsOn, startCtl: null, blocks: [], events: [], updatedAt: new Date(0).toISOString() };
}

export function newBlock(type: BlockType): PlanBlock {
  return { id: newId(), type, weeks: BLOCK_SPEC[type].weeks, rampPerWeek: BLOCK_SPEC[type].rampPerWeek };
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function within(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** A stored plan checked field by field. Null when it is not a plan at all. */
export function sanitizePlan(value: unknown): MacroPlan | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  if (!isIsoDate(raw.startsOn) || !Array.isArray(raw.blocks) || !Array.isArray(raw.events)) {
    return null;
  }
  const blocks: PlanBlock[] = [];
  for (const item of raw.blocks.slice(0, MAX_BLOCKS)) {
    const block = item as Record<string, unknown> | null;
    const type = block?.type as BlockType;
    const weeks = finite(block?.weeks);
    const ramp = finite(block?.rampPerWeek);
    if (!block || !BLOCK_TYPES.includes(type) || weeks === null || ramp === null) {
      continue;
    }
    blocks.push({
      id: typeof block.id === "string" && block.id !== "" ? block.id : newId(),
      type,
      weeks: within(Math.round(weeks), 1, MAX_BLOCK_WEEKS),
      rampPerWeek: within(ramp, -MAX_RAMP, MAX_RAMP),
    });
  }
  const events: PlanEvent[] = [];
  for (const item of raw.events.slice(0, MAX_EVENTS)) {
    const event = item as Record<string, unknown> | null;
    if (!event || !isIsoDate(event.date)) {
      continue;
    }
    const target = finite(event.targetCtl);
    events.push({
      id: typeof event.id === "string" && event.id !== "" ? event.id : newId(),
      name: typeof event.name === "string" ? event.name.slice(0, 80) : "",
      kind: EVENT_KINDS.includes(event.kind as EventKind) ? (event.kind as EventKind) : "other",
      date: event.date,
      targetCtl: target === null ? null : within(target, 0, MAX_CTL),
      priority: EVENT_PRIORITIES.includes(event.priority as EventPriority) ? (event.priority as EventPriority) : "B",
    });
  }
  const startCtl = finite(raw.startCtl);
  return {
    version: 1,
    startsOn: raw.startsOn,
    startCtl: startCtl === null ? null : within(startCtl, 0, MAX_CTL),
    blocks,
    events,
    updatedAt:
      typeof raw.updatedAt === "string" && !Number.isNaN(Date.parse(raw.updatedAt))
        ? raw.updatedAt
        : new Date(0).toISOString(),
  };
}

export type ScheduledBlock = PlanBlock & {
  /** Position in the plan, starting at 0. */
  index: number;
  start: string;
  /** Last day of the block, inclusive. */
  end: string;
  startDay: number;
  endDay: number;
};

/** Blocks laid end to end from the plan's first day. */
export function scheduleBlocks(startsOn: string, blocks: readonly PlanBlock[]): ScheduledBlock[] {
  let day = dayNumber(startsOn);
  return blocks.map((block, index) => {
    const startDay = day;
    const endDay = startDay + block.weeks * 7 - 1;
    day = endDay + 1;
    return { ...block, index, start: isoDateOfDay(startDay), end: isoDateOfDay(endDay), startDay, endDay };
  });
}

export type ProjectionStart = {
  /** The day the measured values belong to, normally today. */
  date: string;
  /** Fitness (CTL). */
  ctl: number;
  /** Fatigue (ATL). */
  atl: number;
  /** Form (TSB) on that day. */
  form: number;
};

export type ProjectedDay = {
  date: string;
  /** Whole days since 1970-01-01, for a time axis. */
  day: number;
  ctl: number;
  atl: number;
  /** The previous day's fitness minus its fatigue, as in the measured model. */
  form: number;
  /** Training load needed that day to follow the planned ramp. */
  load: number;
  blockId: string | null;
  blockType: BlockType | null;
};

/**
 * Fitness day by day from `start.date` to `until`. Inside a block fitness moves
 * by the block's weekly ramp spread evenly over seven days; outside any block it
 * stays flat. The daily load that produces that ramp is worked out from the
 * 42-day fitness average and fed into the 7-day fatigue average, which gives a
 * projected form. Fitness cannot fall faster than complete rest allows.
 */
export function projectFitness(
  blocks: readonly ScheduledBlock[],
  start: ProjectionStart,
  until: string,
): ProjectedDay[] {
  const first = dayNumber(start.date);
  const last = Math.min(dayNumber(until), first + MAX_HORIZON_DAYS);
  let ctl = Math.max(0, start.ctl);
  let atl = Math.max(0, start.atl);
  const today = blocks.find((block) => block.startDay <= first && first <= block.endDay) ?? null;
  const days: ProjectedDay[] = [
    {
      date: start.date,
      day: first,
      ctl,
      atl,
      form: start.form,
      load: 0,
      blockId: today?.id ?? null,
      blockType: today?.type ?? null,
    },
  ];
  let cursor = 0;
  for (let day = first + 1; day <= last; day += 1) {
    while (cursor < blocks.length && blocks[cursor].endDay < day) {
      cursor += 1;
    }
    const block = cursor < blocks.length && blocks[cursor].startDay <= day ? blocks[cursor] : null;
    const ramp = block ? block.rampPerWeek : 0;
    // fitness' = fitness + (load - fitness) / 42, so a daily step of ramp / 7 needs this load.
    const load = Math.max(0, ctl + (CTL_DAYS * ramp) / 7);
    const form = ctl - atl;
    ctl += (load - ctl) / CTL_DAYS;
    atl += (load - atl) / ATL_DAYS;
    days.push({
      date: isoDateOfDay(day),
      day,
      ctl,
      atl,
      form,
      load,
      blockId: block?.id ?? null,
      blockType: block?.type ?? null,
    });
  }
  return days;
}

export type BlockOutlook = {
  block: ScheduledBlock;
  /** `past` ended before the projection starts; `current` contains its first day. */
  phase: "past" | "current" | "upcoming";
  /** Projected fitness on the day before the block (or today for the current block). Null for past blocks. */
  startCtl: number | null;
  /** Projected fitness on the block's last day. */
  endCtl: number | null;
  /** Mean daily load over the projected days of the block. */
  dailyLoad: number | null;
};

export function blockOutlooks(blocks: readonly ScheduledBlock[], projection: readonly ProjectedDay[]): BlockOutlook[] {
  const first = projection[0]?.day ?? 0;
  const at = (day: number): ProjectedDay | null => projection[day - first] ?? null;
  return blocks.map((block) => {
    if (projection.length === 0 || block.endDay <= first) {
      return { block, phase: block.endDay < first ? "past" : "current", startCtl: null, endCtl: null, dailyLoad: null };
    }
    const from = Math.max(block.startDay, first + 1);
    let total = 0;
    let count = 0;
    for (let day = from; day <= block.endDay; day += 1) {
      const entry = at(day);
      if (entry) {
        total += entry.load;
        count += 1;
      }
    }
    return {
      block,
      phase: block.startDay <= first ? "current" : "upcoming",
      startCtl: at(from - 1)?.ctl ?? null,
      endCtl: at(block.endDay)?.ctl ?? null,
      dailyLoad: count > 0 ? total / count : null,
    };
  });
}

export type EventOutlook = {
  event: PlanEvent;
  /** Days from the projection's first day; negative when the date has passed. */
  daysAway: number;
  /** The projected day of the event. Null when the date has passed or lies past the horizon. */
  projected: ProjectedDay | null;
  /** Projected fitness minus the target. Null without a target or a projection. */
  gap: number | null;
  /** Steady weekly ramp from today that would reach the target. Null without a target or for today and earlier. */
  requiredRamp: number | null;
};

export function eventOutlooks(events: readonly PlanEvent[], projection: readonly ProjectedDay[]): EventOutlook[] {
  const start = projection[0];
  return [...events]
    .sort((left, right) => (left.date < right.date ? -1 : left.date > right.date ? 1 : 0))
    .map((event) => {
      const daysAway = start ? dayNumber(event.date) - start.day : 0;
      const projected = start && daysAway >= 0 ? (projection[daysAway] ?? null) : null;
      return {
        event,
        daysAway,
        projected,
        gap: projected && event.targetCtl !== null ? projected.ctl - event.targetCtl : null,
        requiredRamp:
          start && event.targetCtl !== null && daysAway > 0 ? ((event.targetCtl - start.ctl) / daysAway) * 7 : null,
      };
    });
}

/** The event the plan builds towards: the next A-priority event, else the next event of any priority. */
export function mainEvent(events: readonly PlanEvent[], today: string): PlanEvent | null {
  const upcoming = events
    .filter((event) => event.date >= today)
    .sort((left, right) => (left.date < right.date ? -1 : left.date > right.date ? 1 : 0));
  return upcoming.find((event) => event.priority === "A") ?? upcoming[0] ?? null;
}

function cycles(type: BlockType, weeks: number, endOnDeload: boolean): PlanBlock[] {
  const blocks: PlanBlock[] = [];
  let left = weeks;
  while (endOnDeload ? left >= 4 : left > 4) {
    blocks.push({ ...newBlock(type), weeks: 3 }, { ...newBlock("deload"), weeks: 1 });
    left -= 4;
  }
  if (left > 0) {
    blocks.push({ ...newBlock(type), weeks: left });
  }
  return blocks;
}

/**
 * A block structure from `startsOn` that ends in the week of `eventDate`:
 * base, then build, each as three weeks on and one deload week, then a peak
 * and a taper. Short run-ups drop the peak first and shorten the taper.
 */
export function autoPlan(startsOn: string, eventDate: string): PlanBlock[] {
  const span = dayNumber(eventDate) - dayNumber(startsOn) + 1;
  const weeks = Math.min(Math.ceil(span / 7), 104);
  if (weeks < 1) {
    return [];
  }
  const taper = weeks >= 8 ? 2 : 1;
  const peak = weeks >= 12 ? 2 : weeks >= 6 ? 1 : 0;
  const rest = weeks - taper - peak;
  const build = rest <= 4 ? rest : Math.round(rest * 0.6);
  const base = rest - build;
  const blocks = [...cycles("base", base, true), ...cycles("build", build, false)];
  if (peak > 0) {
    blocks.push({ ...newBlock("peak"), weeks: peak });
  }
  blocks.push({ ...newBlock("taper"), weeks: taper });
  return blocks;
}

/** The last day worth drawing: the end of the blocks, a week past the last event, and at least 12 weeks ahead. */
export function planHorizon(
  blocks: readonly ScheduledBlock[],
  events: readonly PlanEvent[],
  today: string,
): string {
  let last = dayNumber(today) + 84;
  for (const block of blocks) {
    last = Math.max(last, block.endDay);
  }
  for (const event of events) {
    last = Math.max(last, dayNumber(event.date) + 7);
  }
  return addDays(today, Math.min(last - dayNumber(today), MAX_HORIZON_DAYS));
}

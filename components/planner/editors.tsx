"use client";

import { ArrowDown, ArrowUp, Plus, Trash2, WandSparkles } from "lucide-react";
import { useState } from "react";

import { BLOCK_COLOUR } from "@/components/planner/timeline";
import { Button, Card, CardTitle, Chip, EmptyState } from "@/components/ui";
import { formStatusOf, signed, trimmed } from "@/lib/analytics";
import { cn } from "@/lib/cn";
import { shortDate, weekdayDate } from "@/lib/dates";
import {
  BLOCK_SPEC,
  BLOCK_TYPES,
  EVENT_KIND_LABEL,
  EVENT_KINDS,
  EVENT_PRIORITIES,
  MAX_BLOCK_WEEKS,
  MAX_BLOCKS,
  MAX_CTL,
  MAX_EVENTS,
  MAX_RAMP,
  STEEP_RAMP,
  isIsoDate,
  type BlockOutlook,
  type BlockType,
  type EventKind,
  type EventOutlook,
  type EventPriority,
  type PlanBlock,
  type PlanEvent,
  type ScheduledBlock,
} from "@/lib/planner";

const INPUT =
  "block h-11 w-full min-w-0 rounded-lg border border-line bg-bg px-3 text-base text-ink placeholder:text-muted/70 hover:border-line-strong aria-[invalid=true]:border-danger";

export const MIN_DATE = "2000-01-01";
export const MAX_DATE = "2100-12-31";

export function Field({
  label,
  hint,
  className,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={cn("block min-w-0 text-xs text-muted", className)}>
      {label}
      <span className="mt-1 block">{children}</span>
      {hint ? <span className="mt-1 block">{hint}</span> : null}
    </label>
  );
}

/**
 * A number input that keeps what is being typed to itself and passes on only
 * values inside the limits. Leaving the field shows the last accepted value.
 */
export function NumberField({
  value,
  onCommit,
  min,
  max,
  step = 1,
  whole = false,
  allowEmpty = false,
  placeholder,
}: {
  value: number | null;
  onCommit: (value: number | null) => void;
  min: number;
  max: number;
  step?: number;
  whole?: boolean;
  allowEmpty?: boolean;
  placeholder?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const parse = (raw: string): number | null | undefined => {
    if (raw.trim() === "") {
      return allowEmpty ? null : undefined;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max || (whole && !Number.isInteger(parsed))) {
      return undefined;
    }
    return parsed;
  };
  return (
    <input
      type="number"
      inputMode={min >= 0 ? (whole ? "numeric" : "decimal") : undefined}
      min={min}
      max={max}
      step={step}
      placeholder={placeholder}
      value={text ?? (value === null ? "" : String(value))}
      aria-invalid={text !== null && parse(text) === undefined}
      onChange={(event) => {
        const raw = event.target.value;
        setText(raw);
        const parsed = parse(raw);
        if (parsed !== undefined && parsed !== value) {
          onCommit(parsed);
        }
      }}
      onBlur={() => setText(null)}
      className={cn(INPUT, "num")}
    />
  );
}

/** A date input that passes on only complete dates in a sensible range. */
export function DateField({ value, onCommit }: { value: string; onCommit: (value: string) => void }) {
  const [text, setText] = useState<string | null>(null);
  const valid = (raw: string) => isIsoDate(raw) && raw >= MIN_DATE && raw <= MAX_DATE;
  return (
    <input
      type="date"
      min={MIN_DATE}
      max={MAX_DATE}
      value={text ?? value}
      aria-invalid={text !== null && !valid(text)}
      onChange={(event) => {
        const raw = event.target.value;
        setText(raw);
        if (valid(raw) && raw !== value) {
          onCommit(raw);
        }
      }}
      onBlur={() => setText(null)}
      className={cn(INPUT, "num max-sm:px-2")}
    />
  );
}

function IconButton({
  label,
  className,
  children,
  ...rest
}: Omit<React.ComponentProps<"button">, "aria-label"> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-line bg-raised text-muted transition-colors hover:border-line-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-40",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

function weeksAway(days: number): string {
  if (days === 0) {
    return "Today";
  }
  if (days < 14) {
    return `In ${days} ${days === 1 ? "day" : "days"}`;
  }
  return `In ${trimmed(days / 7)} weeks`;
}

function EventOutlookLine({
  outlook,
  blocks,
}: {
  outlook: EventOutlook;
  blocks: readonly ScheduledBlock[];
}) {
  const { event, daysAway, projected, gap, requiredRamp } = outlook;
  if (daysAway < 0) {
    return (
      <>
        {weekdayDate(event.date)} has passed, {-daysAway} {daysAway === -1 ? "day" : "days"} ago.
      </>
    );
  }
  if (!projected) {
    return <>{weekdayDate(event.date)} is more than two years away, past the end of the projection.</>;
  }
  const lastBlock = blocks[blocks.length - 1];
  const place = projected.blockType
    ? `It falls in a ${BLOCK_SPEC[projected.blockType].label.toLowerCase()} block.`
    : blocks.length === 0
      ? "No blocks are planned yet, so fitness is held flat."
      : lastBlock && projected.day > lastBlock.endDay
        ? "It comes after the last planned block, so fitness is held flat from there."
        : "It comes before the first planned block.";
  return (
    <>
      {weeksAway(daysAway)}, {weekdayDate(event.date)}. Projected fitness{" "}
      <span className="num text-ink">{trimmed(projected.ctl)}</span>
      {event.targetCtl !== null && gap !== null ? (
        <>
          {" "}
          against a target of <span className="num text-ink">{trimmed(event.targetCtl)}</span>:{" "}
          <span className={cn("num", gap >= -0.05 ? "text-primary" : "text-caution")}>
            {Math.abs(gap) < 0.05 ? "on target" : `${trimmed(Math.abs(gap))} ${gap > 0 ? "above" : "short"}`}
          </span>
        </>
      ) : null}
      , form <span className="num text-ink">{signed(projected.form)}</span> ({formStatusOf(projected.form).label}).{" "}
      {place}
      {requiredRamp !== null ? (
        <>
          {" "}
          A steady <span className="num text-ink">{signed(requiredRamp)}</span> a week from today would reach the
          target
          {requiredRamp > STEEP_RAMP ? (
            <span className="text-caution">, which is a steep ramp</span>
          ) : null}
          .
        </>
      ) : null}
    </>
  );
}

export function EventsCard({
  events,
  outlooks,
  blocks,
  mainId,
  onAdd,
  onChange,
  onRemove,
}: {
  /** In the order they were added, so a row does not jump while its date is typed. */
  events: readonly PlanEvent[];
  /** Sorted by date; the position is the pin number on the timeline. */
  outlooks: readonly EventOutlook[];
  blocks: readonly ScheduledBlock[];
  mainId: string | null;
  onAdd: () => void;
  onChange: (id: string, patch: Partial<PlanEvent>) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <Card aria-labelledby="events-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle>
          <span id="events-title">Target events</span>
        </CardTitle>
        <Button onClick={onAdd} disabled={events.length >= MAX_EVENTS}>
          <Plus aria-hidden className="size-4" />
          Add event
        </Button>
      </div>
      {events.length === 0 ? (
        <EmptyState className="mt-4" title="No events yet">
          Add the race or lifting peak you are training for. A target fitness is optional; with one, the planner shows
          how far the projection is from it.
        </EmptyState>
      ) : (
        <ul className="mt-4 space-y-3">
          {events.map((event) => {
            const pin = outlooks.findIndex((outlook) => outlook.event.id === event.id);
            const outlook = outlooks[pin];
            const title = event.name.trim() || `event ${pin + 1}`;
            return (
              <li key={event.id} data-event-row className="rounded-xl border border-line bg-bg/40 p-3 sm:p-4">
                <div className="grid grid-cols-2 gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_11rem_8rem_5.5rem_auto] xl:items-end">
                  <Field label="Event name" className="col-span-2 xl:col-span-1">
                    <input
                      type="text"
                      value={event.name}
                      maxLength={80}
                      placeholder="e.g. Sydney Marathon"
                      onChange={(change) => onChange(event.id, { name: change.target.value })}
                      className={INPUT}
                    />
                  </Field>
                  <Field label="Type">
                    <select
                      value={event.kind}
                      onChange={(change) => onChange(event.id, { kind: change.target.value as EventKind })}
                      className={INPUT}
                    >
                      {EVENT_KINDS.map((kind) => (
                        <option key={kind} value={kind}>
                          {EVENT_KIND_LABEL[kind]}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Date">
                    <DateField value={event.date} onCommit={(date) => onChange(event.id, { date })} />
                  </Field>
                  <Field label="Target fitness (CTL)">
                    <NumberField
                      value={event.targetCtl}
                      onCommit={(targetCtl) => onChange(event.id, { targetCtl })}
                      min={0}
                      max={MAX_CTL}
                      allowEmpty
                      placeholder="Optional"
                    />
                  </Field>
                  <Field label="Priority">
                    <select
                      value={event.priority}
                      onChange={(change) => onChange(event.id, { priority: change.target.value as EventPriority })}
                      className={INPUT}
                    >
                      {EVENT_PRIORITIES.map((priority) => (
                        <option key={priority} value={priority}>
                          {priority}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <div className="col-span-2 flex items-end justify-end xl:col-span-1">
                    <IconButton label={`Remove ${title}`} onClick={() => onRemove(event.id)}>
                      <Trash2 aria-hidden className="size-4" />
                    </IconButton>
                  </div>
                </div>
                <div className="mt-3 flex items-start gap-2.5 text-xs text-muted">
                  <span className="num mt-px flex size-5 shrink-0 items-center justify-center rounded-full border border-caution/50 bg-caution/15 text-[11px] font-semibold text-caution">
                    <span className="sr-only">Pin </span>
                    {pin + 1}
                  </span>
                  <p className="min-w-0">
                    {event.id === mainId ? <span className="font-medium text-ink">Main event. </span> : null}
                    {outlook ? <EventOutlookLine outlook={outlook} blocks={blocks} /> : null}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-4 text-xs text-muted">
        Priority A is the event the plan builds towards; B and C are races on the way. The main event is the next A
        event, or the next event of any priority when there is no A.
      </p>
    </Card>
  );
}

function BlockInfo({ outlook }: { outlook: BlockOutlook }) {
  const { block, phase, startCtl, endCtl, dailyLoad } = outlook;
  return (
    <p className="text-xs text-muted">
      <span className="num text-ink">
        {shortDate(block.start)} – {shortDate(block.end)}
      </span>
      {phase === "past" ? " · finished" : phase === "current" ? " · in progress" : null}
      {startCtl !== null && endCtl !== null ? (
        <>
          {" · "}fitness{" "}
          <span className="num text-ink">
            {trimmed(startCtl)} → {trimmed(endCtl)}
          </span>
        </>
      ) : null}
      {dailyLoad !== null ? (
        <>
          {" · "}about <span className="num text-ink">{trimmed(dailyLoad, 0)}</span> load a day
        </>
      ) : null}
      {block.rampPerWeek > STEEP_RAMP ? (
        <span className="text-caution">
          {" · "}more than +{STEEP_RAMP} a week is a steep ramp
        </span>
      ) : null}
    </p>
  );
}

export function BlocksCard({
  startsOn,
  startCtl,
  measuredCtl,
  outlooks,
  selectedId,
  mainEvent,
  onStartsOn,
  onStartCtl,
  onAdd,
  onChange,
  onMove,
  onRemove,
  onSelect,
  onAutoPlan,
}: {
  startsOn: string;
  startCtl: number | null;
  measuredCtl: number | null;
  outlooks: readonly BlockOutlook[];
  selectedId: string | null;
  mainEvent: PlanEvent | null;
  onStartsOn: (date: string) => void;
  onStartCtl: (value: number | null) => void;
  onAdd: (type: BlockType) => void;
  onChange: (id: string, patch: Partial<PlanBlock>) => void;
  onMove: (id: string, by: -1 | 1) => void;
  onRemove: (id: string) => void;
  onSelect: (id: string) => void;
  onAutoPlan: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const full = outlooks.length >= MAX_BLOCKS;
  const eventName = mainEvent ? mainEvent.name.trim() || "the main event" : null;

  return (
    <Card aria-labelledby="blocks-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CardTitle>
          <span id="blocks-title">Training blocks</span>
        </CardTitle>
        {confirming ? (
          <div role="group" aria-label="Confirm auto-plan" className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-ink">
              Replace the {outlooks.length} current {outlooks.length === 1 ? "block" : "blocks"}?
            </span>
            <Button
              variant="primary"
              onClick={() => {
                setConfirming(false);
                onAutoPlan();
              }}
            >
              Replace blocks
            </Button>
            <Button onClick={() => setConfirming(false)}>Keep them</Button>
          </div>
        ) : (
          <Button
            disabled={!mainEvent}
            title={mainEvent ? undefined : "Add an upcoming event first"}
            onClick={() => (outlooks.length > 0 ? setConfirming(true) : onAutoPlan())}
          >
            <WandSparkles aria-hidden className="size-4" />
            {eventName ? `Auto-plan to ${eventName}` : "Auto-plan to main event"}
          </Button>
        )}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:max-w-2xl">
        <Field label="Plan starts on" hint="The first block begins on this day.">
          <DateField value={startsOn} onCommit={onStartsOn} />
        </Field>
        <Field
          label="Starting fitness (CTL)"
          hint={
            measuredCtl === null
              ? "No measured fitness is available, so enter today's value by hand."
              : "Leave empty to use today's measured value."
          }
        >
          <NumberField
            value={startCtl}
            onCommit={onStartCtl}
            min={0}
            max={MAX_CTL}
            allowEmpty
            placeholder={measuredCtl === null ? "0" : `${trimmed(measuredCtl)} measured`}
          />
        </Field>
      </div>

      {outlooks.length === 0 ? (
        <EmptyState className="mt-5" title="No blocks yet">
          Add blocks one at a time below, or add an event and use auto-plan to lay out base, build, peak and taper up
          to its date.
        </EmptyState>
      ) : (
        <ol className="mt-5 space-y-3">
          {outlooks.map((outlook, index) => {
            const { block } = outlook;
            const spec = BLOCK_SPEC[block.type];
            const selected = block.id === selectedId;
            return (
              <li
                key={block.id}
                id={`block-${block.id}`}
                data-block-row
                data-selected={selected}
                onFocus={() => onSelect(block.id)}
                className={cn(
                  "scroll-mt-20 rounded-xl border border-l-4 border-line bg-bg/40 p-3 sm:p-4",
                  selected && "border-line-strong bg-raised/60",
                )}
                style={{ borderLeftColor: BLOCK_COLOUR[block.type] }}
              >
                <div className="grid grid-cols-2 gap-3 xl:grid-cols-[minmax(0,1.1fr)_6.5rem_9rem_minmax(0,2.4fr)_auto] xl:items-end">
                  <Field label={`Block ${index + 1}`} className="col-span-2 xl:col-span-1">
                    <select
                      value={block.type}
                      onChange={(change) => {
                        const type = change.target.value as BlockType;
                        onChange(block.id, { type, rampPerWeek: BLOCK_SPEC[type].rampPerWeek });
                      }}
                      className={INPUT}
                    >
                      {BLOCK_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {BLOCK_SPEC[type].label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Weeks">
                    <NumberField
                      value={block.weeks}
                      onCommit={(weeks) => (weeks === null ? undefined : onChange(block.id, { weeks }))}
                      min={1}
                      max={MAX_BLOCK_WEEKS}
                      whole
                    />
                  </Field>
                  <Field label="Fitness per week">
                    <NumberField
                      value={block.rampPerWeek}
                      onCommit={(rampPerWeek) =>
                        rampPerWeek === null ? undefined : onChange(block.id, { rampPerWeek })
                      }
                      min={-MAX_RAMP}
                      max={MAX_RAMP}
                      step={0.5}
                    />
                  </Field>
                  <div className="col-span-2 min-w-0 xl:col-span-1 xl:pb-1">
                    <p className="text-xs text-muted">{spec.note}</p>
                    <BlockInfo outlook={outlook} />
                  </div>
                  <div className="col-span-2 flex items-end justify-end gap-2 xl:col-span-1">
                    <IconButton
                      label={`Move block ${index + 1} earlier`}
                      disabled={index === 0}
                      onClick={() => onMove(block.id, -1)}
                    >
                      <ArrowUp aria-hidden className="size-4" />
                    </IconButton>
                    <IconButton
                      label={`Move block ${index + 1} later`}
                      disabled={index === outlooks.length - 1}
                      onClick={() => onMove(block.id, 1)}
                    >
                      <ArrowDown aria-hidden className="size-4" />
                    </IconButton>
                    <IconButton label={`Remove block ${index + 1}`} onClick={() => onRemove(block.id)}>
                      <Trash2 aria-hidden className="size-4" />
                    </IconButton>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted">Add a block:</span>
        {BLOCK_TYPES.map((type) => (
          <Button key={type} onClick={() => onAdd(type)} disabled={full} className="min-h-9 px-3">
            <span aria-hidden className="size-2.5 rounded-sm" style={{ background: BLOCK_COLOUR[type] }} />
            {BLOCK_SPEC[type].label}
            <Chip className="num border-transparent bg-transparent px-0 py-0 font-normal">
              {signed(BLOCK_SPEC[type].rampPerWeek)} / wk
            </Chip>
          </Button>
        ))}
      </div>
    </Card>
  );
}

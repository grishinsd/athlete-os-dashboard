"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Kpi } from "@/components/kpi";
import { BlocksCard, EventsCard } from "@/components/planner/editors";
import { BlockLegend, ProjectionChart, Timeline } from "@/components/planner/timeline";
import { Card, CardTitle, Chip, EmptyState, ErrorState, Notice, PageHeader, RefreshButton, Skeleton } from "@/components/ui";
import { useLoadable } from "@/hooks/use-loadable";
import { formStatusOf, signed, trimmed } from "@/lib/analytics";
import { useAthlete } from "@/lib/auth-context";
import { loadPlan, savePlan, type PlanStore } from "@/lib/data/macro-plan";
import { getPmcHistory } from "@/lib/data/pmc";
import { addDays, localIsoDate, shortDate, weekdayDate } from "@/lib/dates";
import { messageOf } from "@/lib/errors";
import { weekStartOf } from "@/lib/performance";
import {
  EVENT_KIND_LABEL,
  MAX_BLOCKS,
  MAX_EVENTS,
  autoPlan,
  blockOutlooks,
  emptyPlan,
  eventOutlooks,
  mainEvent,
  newBlock,
  newId,
  planHorizon,
  projectFitness,
  scheduleBlocks,
  type BlockType,
  type MacroPlan,
  type PlanBlock,
  type PlanEvent,
} from "@/lib/planner";

/** Enough history for the chart's lead-in and for today's fitness and fatigue. */
const PMC_DAYS = 90;
const CHART_HISTORY_DAYS = 60;
const SAVE_DELAY_MS = 700;

type SaveState =
  | { status: "idle" }
  | { status: "saving" }
  | { status: "saved"; store: PlanStore }
  | { status: "failed"; message: string };

function Planner() {
  const { db, athlete } = useAthlete();
  const [today] = useState(() => localIsoDate());
  const [blank] = useState(() => emptyPlan(weekStartOf(today)));
  const [draft, setDraft] = useState<MacroPlan | null>(null);
  const [save, setSave] = useState<SaveState>({ status: "idle" });
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const loaded = useLoadable(async () => {
    const [pmc, saved] = await Promise.all([
      // The planner still works without measured fitness: the starting value can be typed in.
      getPmcHistory(db, athlete.id, PMC_DAYS).then(
        (history) => ({ history, problem: null as string | null }),
        (error: unknown) => ({ history: null, problem: messageOf(error) }),
      ),
      loadPlan(db, athlete.id),
    ]);
    return { pmc, saved };
  }, `${athlete.id}:${today}`);
  const data = loaded.state.status === "ready" ? loaded.state.data : null;

  // The plan on screen: this visit's edits, unless a reload brought back a newer copy.
  const stored = data?.saved.plan ?? null;
  const plan = draft && (!stored || draft.updatedAt >= stored.updatedAt) ? draft : (stored ?? blank);

  const pending = useRef<MacroPlan | null>(null);
  const timer = useRef<number | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef(0);

  const flush = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    const next = pending.current;
    if (!next) {
      return;
    }
    pending.current = null;
    const request = (latest.current += 1);
    // One write at a time, so an older copy can never land after a newer one.
    queue.current = queue.current
      .then(() => savePlan(db, athlete.id, next))
      .then(
        (store) => {
          if (request === latest.current) {
            setSave({ status: "saved", store });
          }
        },
        (error: unknown) => {
          if (request === latest.current) {
            setSave({ status: "failed", message: messageOf(error) });
          }
        },
      );
  }, [db, athlete.id]);

  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      // Leaving the page: write whatever is still waiting.
      flush();
    };
  }, [flush]);

  const commit = (next: MacroPlan) => {
    const now = new Date().toISOString();
    // Always later than the copy it replaces, even if this device's clock runs behind.
    const updatedAt = now > plan.updatedAt ? now : new Date(Date.parse(plan.updatedAt) + 1).toISOString();
    const updated = { ...next, updatedAt };
    setDraft(updated);
    setSave({ status: "saving" });
    pending.current = updated;
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
    }
    timer.current = window.setTimeout(flush, SAVE_DELAY_MS);
  };

  const measured = data?.pmc.history?.days.at(-1) ?? null;
  const history = data?.pmc.history?.days ?? null;

  const model = useMemo(() => {
    const blocks = scheduleBlocks(plan.startsOn, plan.blocks);
    const ctl = plan.startCtl ?? measured?.fitness ?? 0;
    const projection = projectFitness(
      blocks,
      { date: today, ctl, atl: measured?.fatigue ?? ctl, form: measured?.form ?? 0 },
      planHorizon(blocks, plan.events, today),
    );
    const events = eventOutlooks(plan.events, projection);
    const main = mainEvent(plan.events, today);
    return {
      blocks,
      projection,
      events,
      main,
      mainOutlook: main ? (events.find((outlook) => outlook.event.id === main.id) ?? null) : null,
      blockInfo: blockOutlooks(blocks, projection),
      from: blocks.length > 0 && plan.startsOn < today ? plan.startsOn : today,
      to: projection[projection.length - 1].date,
    };
  }, [plan, measured, today]);

  const addEvent = () => {
    if (plan.events.length >= MAX_EVENTS) {
      return;
    }
    const event: PlanEvent = {
      id: newId(),
      name: "",
      kind: "road",
      date: addDays(today, 84),
      targetCtl: null,
      priority: plan.events.some((existing) => existing.priority === "A" && existing.date >= today) ? "B" : "A",
    };
    commit({ ...plan, events: [...plan.events, event] });
  };
  const changeEvent = (id: string, patch: Partial<PlanEvent>) =>
    commit({ ...plan, events: plan.events.map((event) => (event.id === id ? { ...event, ...patch } : event)) });
  const removeEvent = (id: string) => commit({ ...plan, events: plan.events.filter((event) => event.id !== id) });

  const addBlock = (type: BlockType) => {
    if (plan.blocks.length >= MAX_BLOCKS) {
      return;
    }
    const block = newBlock(type);
    commit({ ...plan, blocks: [...plan.blocks, block] });
    setSelectedId(block.id);
  };
  const changeBlock = (id: string, patch: Partial<PlanBlock>) =>
    commit({ ...plan, blocks: plan.blocks.map((block) => (block.id === id ? { ...block, ...patch } : block)) });
  const moveBlock = (id: string, by: -1 | 1) => {
    const from = plan.blocks.findIndex((block) => block.id === id);
    const to = from + by;
    if (from === -1 || to < 0 || to >= plan.blocks.length) {
      return;
    }
    const blocks = [...plan.blocks];
    [blocks[from], blocks[to]] = [blocks[to], blocks[from]];
    commit({ ...plan, blocks });
  };
  const removeBlock = (id: string) => commit({ ...plan, blocks: plan.blocks.filter((block) => block.id !== id) });
  const fillToMainEvent = () => {
    if (!model.main) {
      return;
    }
    // Whole weeks from this Monday, so the last block ends on the Sunday of race week.
    const startsOn = weekStartOf(today);
    commit({ ...plan, startsOn, blocks: autoPlan(startsOn, model.main.date) });
    setSelectedId(null);
  };
  const selectFromTimeline = (id: string) => {
    setSelectedId(id);
    document.getElementById(`block-${id}`)?.scrollIntoView({ block: "nearest" });
  };

  const busy = loaded.state.status === "loading" || (loaded.state.status === "ready" && loaded.state.refreshing);
  const store: PlanStore | null = save.status === "saved" ? save.store : (data?.saved.store ?? null);
  const nothingPlanned = plan.blocks.length === 0 && plan.events.length === 0;
  const start = model.projection[0];
  const raceDay = model.mainOutlook?.projected ?? null;
  const target = model.main?.targetCtl ?? null;

  return (
    <>
      <PageHeader
        title="Planner"
        subtitle="Target events, the training blocks that lead to them, and the fitness the plan should produce"
        actions={
          <>
            <span aria-live="polite">
              {data ? (
                save.status === "saving" ? (
                  <Chip>Saving…</Chip>
                ) : save.status === "failed" ? (
                  <Chip tone="caution">Saved in this browser only</Chip>
                ) : store === "account" ? (
                  <Chip tone="primary">{nothingPlanned ? "Saves to your account" : "Saved to your account"}</Chip>
                ) : (
                  <Chip>{nothingPlanned ? "Saves in this browser" : "Saved in this browser"}</Chip>
                )
              ) : null}
            </span>
            <RefreshButton
              busy={busy}
              onClick={() => {
                flush();
                // Reload once the last edit is written, so the reload cannot bring back an older copy.
                void queue.current.then(loaded.reload);
              }}
            />
          </>
        }
      />

      {save.status === "failed" ? (
        <p role="alert" className="mb-4 text-sm text-danger">
          {save.message}
        </p>
      ) : null}
      {loaded.state.status === "ready" && loaded.state.refreshError ? (
        <p role="alert" className="mb-4 text-sm text-danger">
          {loaded.state.refreshError} Showing the last loaded data.
        </p>
      ) : null}
      {data?.saved.problem ? (
        <p role="alert" className="mb-4 text-sm text-danger">
          {data.saved.problem}
        </p>
      ) : null}

      {loaded.state.status === "loading" ? (
        <div aria-busy="true" className="space-y-4">
          <span className="sr-only">Loading the planner</span>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            {[0, 1, 2, 3].map((index) => (
              <Skeleton key={index} className="h-[124px] rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-[420px] rounded-2xl" />
          <Skeleton className="h-[220px] rounded-2xl" />
        </div>
      ) : null}

      {loaded.state.status === "error" ? (
        <Card>
          <CardTitle>Planner</CardTitle>
          <ErrorState className="mt-4" message={loaded.state.message} onRetry={loaded.reload} />
        </Card>
      ) : null}

      {data ? (
        <div className="space-y-4">
          {data.pmc.problem ? (
            <Notice>
              {data.pmc.problem} The projection starts from{" "}
              {plan.startCtl === null ? "zero until you enter a starting fitness below" : "the starting fitness you entered"}
              .
            </Notice>
          ) : measured?.includesSample ? (
            <Notice>Today&apos;s measured fitness includes sample data, not only your own training.</Notice>
          ) : null}

          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Kpi label="Fitness today (CTL)" value={trimmed(start.ctl)}>
              {plan.startCtl !== null ? (
                "Entered by hand as the starting fitness"
              ) : measured ? (
                <>
                  Form <span className="num text-ink">{signed(measured.form)}</span> ·{" "}
                  {formStatusOf(measured.form).label}
                  {measured.date === today ? null : ` · measured ${shortDate(measured.date)}`}
                </>
              ) : (
                "No measured fitness yet"
              )}
            </Kpi>
            <Kpi
              label="Main event"
              value={model.mainOutlook ? String(model.mainOutlook.daysAway) : "—"}
              unit={model.mainOutlook ? (model.mainOutlook.daysAway === 1 ? "day" : "days") : undefined}
            >
              {model.main ? (
                <>
                  <span className="text-ink">{model.main.name.trim() || EVENT_KIND_LABEL[model.main.kind]}</span> ·{" "}
                  {weekdayDate(model.main.date)}
                </>
              ) : (
                "Add an upcoming event to plan towards"
              )}
            </Kpi>
            <Kpi label="Projected fitness on the day" value={raceDay ? trimmed(raceDay.ctl) : "—"}>
              {raceDay ? (
                target !== null ? (
                  <>
                    Target <span className="num text-ink">{trimmed(target)}</span> ·{" "}
                    <span className={raceDay.ctl - target >= -0.05 ? "num text-primary" : "num text-caution"}>
                      {Math.abs(raceDay.ctl - target) < 0.05
                        ? "on target"
                        : `${trimmed(Math.abs(raceDay.ctl - target))} ${raceDay.ctl > target ? "above" : "short"}`}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="num text-ink">{signed(raceDay.ctl - start.ctl)}</span> from today · no target set
                  </>
                )
              ) : model.main ? (
                "The event is past the two-year projection"
              ) : (
                "Shown once there is an upcoming event"
              )}
            </Kpi>
            <Kpi label="Projected form on the day (TSB)" value={raceDay ? signed(raceDay.form) : "—"}>
              {raceDay ? formStatusOf(raceDay.form).label : "Shown once there is an upcoming event"}
            </Kpi>
          </div>

          <Card aria-labelledby="timeline-title">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <CardTitle>
                <span id="timeline-title">Macrocycle timeline</span>
              </CardTitle>
              <BlockLegend />
            </div>
            {nothingPlanned ? (
              <EmptyState className="mt-4" title="Nothing planned yet">
                Add a target event below, then build the blocks that lead to it or let auto-plan lay them out. The
                timeline and the fitness projection appear here.
              </EmptyState>
            ) : (
              <>
                <Timeline
                  blocks={model.blocks}
                  events={model.events}
                  from={model.from}
                  to={model.to}
                  today={today}
                  selectedId={selectedId}
                  onSelect={selectFromTimeline}
                />
                <ProjectionChart
                  history={(history ?? []).slice(-CHART_HISTORY_DAYS)}
                  projection={model.projection}
                  blocks={model.blocks}
                  events={model.events}
                />
              </>
            )}
            <Notice className="mt-4">
              How the projection works: inside a block, fitness (CTL) moves by the block&apos;s weekly figure, spread
              evenly over the seven days; outside any block it stays flat. The planner works out the daily training
              load that produces that change and from it the fatigue (ATL) and form (TSB) to expect. Real weeks have
              hard and easy days, so treat form on a single day as a guide. Fitness cannot fall faster than complete
              rest allows.
            </Notice>
          </Card>

          <EventsCard
            events={plan.events}
            outlooks={model.events}
            blocks={model.blocks}
            mainId={model.main?.id ?? null}
            onAdd={addEvent}
            onChange={changeEvent}
            onRemove={removeEvent}
          />

          <BlocksCard
            startsOn={plan.startsOn}
            startCtl={plan.startCtl}
            measuredCtl={measured?.fitness ?? null}
            outlooks={model.blockInfo}
            selectedId={selectedId}
            mainEvent={model.main}
            onStartsOn={(startsOn) => commit({ ...plan, startsOn })}
            onStartCtl={(startCtl) => commit({ ...plan, startCtl })}
            onAdd={addBlock}
            onChange={changeBlock}
            onMove={moveBlock}
            onRemove={removeBlock}
            onSelect={setSelectedId}
            onAutoPlan={fillToMainEvent}
          />

          {store === "browser" ? (
            <Notice>
              This plan is kept in this browser only, so it does not appear on your other devices. Keeping it in your
              account needs the optional table in <code className="num text-ink">supabase/macrocycle_plans.sql</code>.
            </Notice>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export default function PlannerPage() {
  const { athlete } = useAthlete();
  // A different athlete gets a fresh planner, so one person's unsaved edits never reach another's plan.
  return <Planner key={athlete.id} />;
}

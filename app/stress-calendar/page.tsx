"use client";

import { FileUp, Trash2 } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";

import { Kpi } from "@/components/kpi";
import { MeetingLoadCard, RankTable, StrainControlNote } from "@/components/stress-calendar/results";
import {
  Button,
  Card,
  CardTitle,
  EmptyState,
  ErrorState,
  Notice,
  PageHeader,
  RefreshButton,
  Segmented,
  Skeleton,
} from "@/components/ui";
import { useLoadable } from "@/hooks/use-loadable";
import { trimmed } from "@/lib/analytics";
import { useAthlete } from "@/lib/auth-context";
import { analyseCalendarStress, MIN_ANALYSED_DAYS, MIN_GROUP_DAYS, type Grouping } from "@/lib/calendar-stress";
import { cn } from "@/lib/cn";
import { getRecoveryHistory } from "@/lib/data/recovery";
import { addDays, localIsoDate, shortDate } from "@/lib/dates";
import { IcsError, parseIcs, type IcsResult } from "@/lib/ics";

/** Days of calendar looked at, ending yesterday: today's meetings have no next morning yet. */
const WINDOW_DAYS = 180;
/** Recovery days loaded: the window, the 30 days before it for the baselines, and today for yesterday's next morning. */
const RECOVERY_DAYS = WINDOW_DAYS + 31;
const MAX_FILE_BYTES = 25 * 1024 * 1024;

const GROUPINGS = [
  { value: "title", label: "Meetings" },
  { value: "category", label: "Types" },
  { value: "person", label: "People" },
] as const;

const NAME_HEADING: Record<Grouping, string> = { title: "Meeting", category: "Type", person: "Person" };

type Upload = { fileName: string; result: IcsResult };

/** The parsed calendar is kept in memory for the visit, so moving between pages does not lose it. */
const uploads = new Map<string, Upload>();

export default function StressCalendarPage() {
  const { db, athlete } = useAthlete();
  const [today] = useState(() => localIsoDate());
  const [upload, setUpload] = useState<Upload | null>(() => uploads.get(athlete.id) ?? null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [grouping, setGrouping] = useState<Grouping>("title");
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();

  const from = addDays(today, -WINDOW_DAYS);
  const to = addDays(today, -1);

  const recovery = useLoadable(() => getRecoveryHistory(db, RECOVERY_DAYS, today), `${athlete.id}:${today}`);
  const busy = recovery.state.status === "loading" || (recovery.state.status === "ready" && recovery.state.refreshing);

  const readFile = async (file: File) => {
    setFileError(null);
    if (file.size > MAX_FILE_BYTES) {
      setFileError("This file is larger than 25 MB. Export a shorter date range and try again.");
      return;
    }
    setReading(true);
    try {
      const result = parseIcs(await file.text(), { from, to });
      const next = { fileName: file.name, result };
      uploads.set(athlete.id, next);
      setUpload(next);
    } catch (error) {
      setFileError(
        error instanceof IcsError ? error.message : "This file could not be read. Export the calendar again as .ics.",
      );
    } finally {
      setReading(false);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  };

  const remove = () => {
    uploads.delete(athlete.id);
    setUpload(null);
    setFileError(null);
  };

  const recoveryDays = recovery.state.status === "ready" ? recovery.state.data : null;
  const analysis = useMemo(
    () =>
      upload && recoveryDays
        ? analyseCalendarStress(upload.result.events, recoveryDays, { from, to, ownEmail: athlete.email ?? null })
        : null,
    [upload, recoveryDays, from, to, athlete.email],
  );

  const ranked = analysis ? analysis.groups[grouping] : [];
  const restoring = ranked.filter((row) => row.score > 0);
  const draining = ranked.filter((row) => row.score < 0).reverse();

  return (
    <>
      <PageHeader
        title="Calendar stress"
        subtitle="Which meetings and people go with a better or worse next morning"
        actions={<RefreshButton onClick={recovery.reload} busy={busy} />}
      />

      <div className="space-y-4">
        <Card aria-labelledby="upload-title">
          <CardTitle>
            <span id="upload-title">Calendar file</span>
          </CardTitle>
          <p className="mt-1 max-w-2xl text-xs text-muted">
            Export your calendar as an .ics file from Google Calendar, Outlook or Apple Calendar. The file is read in
            this browser only. It is not uploaded, not saved, and is forgotten when you close or reload the page.
          </p>

          {upload ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-raised/40 p-4">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-ink" title={upload.fileName}>
                  {upload.result.calendarName ?? upload.fileName}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  <span className="num text-ink">{upload.result.events.length.toLocaleString("en-US")}</span> events
                  between {shortDate(from)} and {shortDate(to)}, repeats included ·{" "}
                  <span className="num">{upload.result.blocks.toLocaleString("en-US")}</span> entries in the file
                  {upload.result.cancelled > 0 ? (
                    <>
                      {" "}
                      · <span className="num">{upload.result.cancelled}</span> cancelled, left out
                    </>
                  ) : null}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => inputRef.current?.click()}>
                  <FileUp aria-hidden className="size-4" />
                  Replace
                </Button>
                <Button variant="ghost" onClick={remove}>
                  <Trash2 aria-hidden className="size-4" />
                  Remove
                </Button>
              </div>
            </div>
          ) : (
            <label
              htmlFor={inputId}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                const file = event.dataTransfer.files[0];
                if (file) {
                  void readFile(file);
                }
              }}
              className={cn(
                "mt-4 flex min-h-36 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center transition-colors",
                dragging ? "border-primary bg-primary/5" : "border-line-strong hover:border-primary/60 hover:bg-raised/40",
              )}
            >
              <FileUp aria-hidden className="size-6 text-muted" />
              <span className="text-sm font-medium text-ink">
                {reading ? "Reading the file…" : "Choose an .ics file, or drop it here"}
              </span>
              <span className="text-xs text-muted">Up to 25 MB. The last {WINDOW_DAYS} days are analysed.</span>
            </label>
          )}
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept=".ics,.ical,.ifb,text/calendar"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                void readFile(file);
              }
            }}
          />
          {fileError ? (
            <p role="alert" className="mt-3 text-sm text-danger">
              {fileError}
            </p>
          ) : null}
          {upload && upload.result.unknownZones.length > 0 ? (
            <Notice className="mt-3">
              Some time zone names in the file were not recognised ({upload.result.unknownZones.slice(0, 3).join(", ")}
              ). Those events use this device&apos;s time zone.
            </Notice>
          ) : null}
        </Card>

        {recovery.state.status === "error" ? (
          <Card>
            <CardTitle>Recovery data</CardTitle>
            <ErrorState className="mt-4" message={recovery.state.message} onRetry={recovery.reload} />
          </Card>
        ) : null}

        {upload && recovery.state.status === "loading" ? (
          <div aria-busy="true" className="space-y-4">
            <span className="sr-only">Loading recovery data</span>
            <Skeleton className="h-[124px] rounded-2xl" />
            <Skeleton className="h-[360px] rounded-2xl" />
          </div>
        ) : null}

        {!upload && recovery.state.status !== "error" ? (
          <Card>
            <CardTitle>How it works</CardTitle>
            <ol className="mt-3 max-w-3xl list-decimal space-y-2 pl-5 text-sm leading-relaxed text-muted">
              <li>
                Each meeting is matched with the next morning: HRV, sleep performance and resting heart rate, each
                compared with your own 30-day average.
              </li>
              <li>
                WHOOP day strain is taken out first, so a hard interval session is not blamed on the meetings of the
                same day.
              </li>
              <li>
                Meetings, meeting types and people are then ranked from most restoring to most draining. A row needs at
                least {MIN_GROUP_DAYS} separate days.
              </li>
            </ol>
          </Card>
        ) : null}

        {analysis && !analysis.enough ? (
          <Card>
            <CardTitle>Results</CardTitle>
            <EmptyState className="mt-4" title="Not enough overlap between the calendar and your recovery data">
              The analysis needs {MIN_ANALYSED_DAYS} days with a recovery reading the next morning and meetings on at
              least {MIN_GROUP_DAYS} of them. Found <span className="num text-ink">{analysis.analysedDays}</span> days
              and <span className="num text-ink">{analysis.meetingDays}</span> meeting days between {shortDate(from)}{" "}
              and {shortDate(to)}. Check that the export covers this period, and sync WHOOP in the mobile app.
            </EmptyState>
          </Card>
        ) : null}

        {analysis && analysis.enough ? (
          <>
            <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              <Kpi label="Days analysed" value={String(analysis.analysedDays)}>
                With a reading the next morning
              </Kpi>
              <Kpi label="Meeting days" value={String(analysis.meetingDays)}>
                <span className="num text-ink">{analysis.eventsUsed.toLocaleString("en-US")}</span> meetings counted
              </Kpi>
              <Kpi
                label="Meetings per meeting day"
                value={analysis.meanMeetingHours === null ? "—" : trimmed(analysis.meanMeetingHours)}
                unit={analysis.meanMeetingHours === null ? undefined : "h"}
              >
                Overlaps counted once
              </Kpi>
              <Kpi label="Training controlled for" value={analysis.adjusted.hrv ? "Yes" : "Not yet"}>
                {analysis.adjusted.hrv ? "WHOOP day strain taken out" : "Needs 10 days with strain"}
              </Kpi>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted">
                Next morning after the day of the meeting, against your other meeting days.
              </p>
              <Segmented label="Rank by" options={GROUPINGS} value={grouping} onChange={setGrouping} />
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
              <RankTable
                title="Most restoring"
                description="Followed by higher HRV, better sleep and a lower resting heart rate."
                rows={restoring}
                nameHeading={NAME_HEADING[grouping]}
                emptyText={
                  ranked.length === 0
                    ? `Nothing appears on ${MIN_GROUP_DAYS} or more separate days yet.`
                    : "Nothing ranks as restoring in this view."
                }
              />
              <RankTable
                title="Most draining"
                description="Followed by lower HRV, worse sleep and a higher resting heart rate."
                rows={draining}
                nameHeading={NAME_HEADING[grouping]}
                emptyText={
                  ranked.length === 0
                    ? `Nothing appears on ${MIN_GROUP_DAYS} or more separate days yet.`
                    : "Nothing ranks as draining in this view."
                }
              />
            </div>

            {grouping === "person" && ranked.length === 0 ? (
              <Notice>
                No people to rank. Some calendar exports leave attendees out; exports from Outlook and Google Calendar
                usually include them.
              </Notice>
            ) : null}

            <MeetingLoadCard analysis={analysis} />
            <StrainControlNote analysis={analysis} />
          </>
        ) : null}
      </div>
    </>
  );
}

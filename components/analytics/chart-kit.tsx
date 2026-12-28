"use client";

import { weekdayDate } from "@/lib/dates";

/** Chart colours as hex, matching the theme tokens in `app/globals.css`. */
export const CHART = {
  fitness: "#5ab0ff",
  fatigue: "#ffb454",
  form: "#b69cff",
  danger: "#ff7a7a",
  primary: "#3ddc97",
  ink: "#f2f4f7",
  muted: "#98a2b3",
  line: "#2a313a",
  lineStrong: "#4a5360",
} as const;

export const AXIS_TICK = { fill: CHART.muted, fontSize: 12 } as const;

export type TooltipRow = {
  label: string;
  value: string;
  colour?: string;
  /** Extra words after the value, e.g. the form status. */
  detail?: string;
};

/**
 * Tooltip body shared by the charts. Recharts clones this element and passes
 * `active` and `label` (the hovered date); `rowsFor` turns the date into rows.
 */
export function ChartTooltip({
  active,
  label,
  rowsFor,
}: {
  active?: boolean;
  label?: string | number;
  rowsFor: (date: string) => TooltipRow[];
}) {
  if (!active || typeof label !== "string") {
    return null;
  }
  const rows = rowsFor(label);
  return (
    <div className="min-w-44 rounded-lg border border-line-strong bg-raised px-3 py-2.5 shadow-lg shadow-black/40">
      <p className="text-xs font-medium text-ink">{weekdayDate(label)}</p>
      {rows.length === 0 ? (
        <p className="mt-1.5 text-xs text-muted">No data</p>
      ) : (
        <ul className="mt-1.5 space-y-1">
          {rows.map((row) => (
            <li key={row.label} className="flex items-baseline justify-between gap-4 text-xs">
              <span className="flex items-center gap-1.5 text-muted">
                {row.colour ? (
                  <span aria-hidden className="size-2 rounded-full" style={{ background: row.colour }} />
                ) : null}
                {row.label}
              </span>
              <span className="text-ink">
                <span className="num">{row.value}</span>
                {row.detail ? <span className="ml-1.5 text-muted">{row.detail}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A legend entry. When `onToggle` is given it is a button that shows or hides the series. */
export function LegendItem({
  label,
  colour,
  shape = "line",
  active = true,
  onToggle,
}: {
  label: string;
  colour: string;
  shape?: "line" | "dashed" | "bar";
  active?: boolean;
  onToggle?: () => void;
}) {
  const swatch =
    shape === "bar" ? (
      <span aria-hidden className="size-2.5 rounded-sm" style={{ background: colour }} />
    ) : (
      <span
        aria-hidden
        className="h-0 w-4 border-t-2"
        style={{ borderColor: colour, borderStyle: shape === "dashed" ? "dashed" : "solid" }}
      />
    );
  if (!onToggle) {
    return (
      <span className="inline-flex items-center gap-2 text-xs text-muted">
        {swatch}
        {label}
      </span>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onToggle}
      className={`inline-flex min-h-8 items-center gap-2 rounded-md border px-2.5 text-xs font-medium transition-colors ${
        active ? "border-line bg-raised text-ink" : "border-transparent text-muted line-through hover:text-ink"
      }`}
    >
      <span className={active ? "inline-flex items-center" : "inline-flex items-center opacity-40"}>{swatch}</span>
      {label}
    </button>
  );
}

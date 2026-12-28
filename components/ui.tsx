import { AlertTriangle, RefreshCw } from "lucide-react";

import { cn } from "@/lib/cn";

export function Card({
  className,
  children,
  ...rest
}: React.ComponentProps<"section">) {
  return (
    <section className={cn("rounded-2xl border border-line bg-surface p-5 sm:p-6", className)} {...rest}>
      {children}
    </section>
  );
}

export function CardTitle({ children, className }: { children: React.ReactNode; className?: string }) {
  return <h2 className={cn("text-sm font-medium text-muted", className)}>{children}</h2>;
}

type ChipTone = "neutral" | "primary" | "caution" | "danger" | "run" | "strength" | "form";

const CHIP_TONE: Record<ChipTone, string> = {
  neutral: "border-line bg-raised text-muted",
  primary: "border-primary/30 bg-primary/10 text-primary",
  caution: "border-caution/30 bg-caution/10 text-caution",
  danger: "border-danger/30 bg-danger/10 text-danger",
  run: "border-run/30 bg-run/10 text-run",
  strength: "border-strength/30 bg-strength/10 text-strength",
  form: "border-form/30 bg-form/10 text-form",
};

export function Chip({
  tone = "neutral",
  children,
  className,
}: {
  tone?: ChipTone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium",
        CHIP_TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Button({
  variant = "secondary",
  className,
  children,
  ...rest
}: React.ComponentProps<"button"> & { variant?: "primary" | "secondary" | "ghost" }) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        variant === "primary" && "bg-primary text-on-primary hover:bg-primary/90",
        variant === "secondary" && "border border-line bg-raised text-ink hover:border-line-strong",
        variant === "ghost" && "text-muted hover:bg-raised hover:text-ink",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function RefreshButton({
  onClick,
  busy,
  label = "Refresh",
}: {
  onClick: () => void;
  busy: boolean;
  label?: string;
}) {
  return (
    <Button onClick={onClick} disabled={busy} aria-busy={busy}>
      <RefreshCw aria-hidden className={cn("size-4", busy && "animate-spin motion-reduce:animate-none")} />
      {label}
    </Button>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton", className)} />;
}

/** Shown in place of a card's content when its request failed. */
export function ErrorState({
  message,
  onRetry,
  className,
}: {
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div role="alert" className={cn("flex flex-col items-start gap-3 py-2", className)}>
      <div className="flex items-start gap-2.5 text-sm text-ink">
        <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-danger" />
        <p>{message}</p>
      </div>
      {onRetry ? <Button onClick={onRetry}>Retry</Button> : null}
    </div>
  );
}

export function EmptyState({
  title,
  children,
  className,
}: {
  title: string;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5 py-2", className)}>
      <p className="text-base font-medium text-ink">{title}</p>
      {children ? <p className="max-w-prose text-sm text-muted">{children}</p> : null}
    </div>
  );
}

/** A small inline notice, e.g. that a chart includes sample data. */
export function Notice({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={cn("rounded-lg border border-line bg-raised px-3 py-2 text-xs text-muted", className)}>
      {children}
    </p>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/** A group of mutually exclusive options, e.g. the 30 / 60 / 90 day range. */
export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg border border-line bg-raised p-1">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(option.value)}
            className={cn(
              "min-h-8 rounded-md px-3 text-sm font-medium transition-colors",
              selected ? "bg-surface text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong)]" : "text-muted hover:text-ink",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function Stat({
  label,
  value,
  unit,
  hint,
  className,
}: {
  label: string;
  value: string;
  unit?: string;
  hint?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 flex items-baseline gap-1">
        <span className="num text-xl font-medium text-ink">{value}</span>
        {unit ? <span className="text-xs text-muted">{unit}</span> : null}
      </p>
      {hint ? <p className="mt-0.5 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

import { Card } from "@/components/ui";

/** A headline number with a label above and a short explanation below. */
export function Kpi({
  label,
  value,
  unit,
  children,
}: {
  label: string;
  value: string;
  unit?: string;
  children?: React.ReactNode;
}) {
  return (
    <Card className="p-4 sm:p-5">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-2 flex items-baseline gap-1.5">
        <span className="num text-3xl font-medium tracking-tight text-ink">{value}</span>
        {unit ? <span className="text-sm text-muted">{unit}</span> : null}
      </p>
      <div className="mt-2 min-h-5 text-xs text-muted">{children}</div>
    </Card>
  );
}

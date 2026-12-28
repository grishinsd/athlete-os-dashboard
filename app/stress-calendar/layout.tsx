import type { Metadata } from "next";

export const metadata: Metadata = { title: "Calendar stress" };

export default function StressCalendarLayout({ children }: { children: React.ReactNode }) {
  return children;
}

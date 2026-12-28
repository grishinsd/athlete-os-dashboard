import type { Metadata } from "next";

export const metadata: Metadata = { title: "Healthspan" };

export default function HealthspanLayout({ children }: { children: React.ReactNode }) {
  return children;
}

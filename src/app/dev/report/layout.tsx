import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Providers } from "@/components/app/Providers";

export const metadata: Metadata = {
  title: "Sun report harness",
  robots: { index: false, follow: false },
};

/** The report's city-record sections (Trees, Property) fetch through TanStack Query. */
export default function DevReportLayout({ children }: { children: ReactNode }) {
  return <Providers>{children}</Providers>;
}

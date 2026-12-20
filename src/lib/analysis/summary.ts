import { at } from "@/lib/arrays";
import type { AnnualSummary, MonthSummary, PlaceSummary, YearAnalysis } from "@/lib/types";

/** The parts of a year analysis a summary is made from. */
export interface SummarizedYear {
  year: YearAnalysis["year"];
  months: readonly Pick<MonthSummary, "avgSunHours" | "avgDaylightHours">[];
  annual: Pick<AnnualSummary, "avgSunHoursPerDay" | "sunFraction" | "totalSunHours">;
}

const round1 = (hours: number): number => Math.round(hours * 10) / 10;

/**
 * Boil a year analysis down to the handful of numbers shown wherever a place
 * appears outside its full report: saved-place rows, the compare view, share
 * text and link previews. Small enough to store and to put in a URL.
 */
export function summarizeYear(year: SummarizedYear): PlaceSummary {
  const monthlySunHours = year.months.map((m) => round1(m.avgSunHours));
  const monthlyDaylightHours = year.months.map((m) => round1(m.avgDaylightHours));
  let bestMonth = 0;
  let worstMonth = 0;
  for (let m = 1; m < 12; m++) {
    const { avgSunHours } = at(year.months, m);
    if (avgSunHours > at(year.months, bestMonth).avgSunHours) bestMonth = m;
    if (avgSunHours < at(year.months, worstMonth).avgSunHours) worstMonth = m;
  }
  return {
    year: year.year,
    avgSunHoursPerDay: round1(year.annual.avgSunHoursPerDay),
    sunFraction: Math.round(year.annual.sunFraction * 100) / 100,
    totalSunHours: Math.round(year.annual.totalSunHours),
    monthlySunHours,
    monthlyDaylightHours,
    bestMonth,
    worstMonth,
  };
}

/**
 * The place report: everything the app's report shows about a spot, as ONE
 * JSON-safe object — numbers with their units in their names, the sentences
 * the cards print (from the same functions), a status per part. The JSON
 * API returns it as it is; the markdown and the server-rendered reading copy
 * are layouts of it (`document.ts`).
 *
 * Times are 24-hour wall-clock times at the place ("HH:MM"), with the zone
 * and its UTC offset on the report's date stated once, in `place`.
 */
import { formatClock, formatDate, MONTHS_LONG } from "@/components/report/format";
import { monthDetails, stateRuns, summarizeSeasons } from "@/components/report/summary";
import { buildVerdict } from "@/components/report/verdict";
import { describeInstant } from "@/components/report/states";
import { findClockShifts } from "@/components/report/heatmap";
import { sectorSummary } from "@/components/report/skyline";
import {
  BUILDINGS_FAILED_LEAD,
  BUILDINGS_FAILED_REST,
  buildingStatsText,
  dayLegendRows,
  includedText,
  monthDetailText,
  skylineSummary,
  skylineTakeaway,
  tallestInSunPath,
  terrainText,
  typicalRangeText,
} from "@/components/report/words";
import { summarizeYear } from "@/lib/analysis";
import { buildingStats } from "@/lib/buildings/stats";
import { SunState, type BuildingCollection, type PlaceSummary } from "@/lib/types";

import type { SunInputs } from "./inputs";
import type { ReportPart, ReportRequest } from "./request";
import type { SpotAnalysis } from "./sun";

export const REPORT_SCHEMA = "when-is-sun-home.report/1";

/** A part of the report: here, not asked for, not applicable to this spot, or not available now. */
export type Part<T> =
  | ({ status: "ok" } & T)
  | { status: "not_requested" }
  | { status: "not_applicable"; reason: string }
  | { status: "unavailable"; reason: string };

export const notRequested = { status: "not_requested" } as const;

export interface ReportLinks {
  /** The app, opened at this spot. */
  app: string;
  markdown: string;
  json: string;
}

export interface SunPart {
  year: number;
  avgSunHoursPerDay: number;
  /** Share of the daylight that is direct sun, percent. */
  sunSharePercent: number;
  totalSunHoursPerYear: number;
  /** False when building data could not be loaded: the numbers then describe an open sky. */
  includesBuildings: boolean;
  includesHills: boolean;
  verdict: string[];
  bestMonth: { month: string; avgSunHours: number } | null;
  leastMonth: { month: string; avgSunHours: number } | null;
  /** What the estimate includes and leaves out, in one sentence. */
  included: string;
  /** The same headline numbers a share link carries. */
  summary: PlaceSummary;
}

export interface TodayPart {
  date: string;
  /** "Fri, Dec 18" */
  title: string;
  sunMinutes: number;
  daylightMinutes: number;
  sunrise: string | null;
  sunset: string | null;
  solarNoon: string | null;
  sunWindows: { start: string; end: string; minutes: number }[];
  /** One row per state the day goes through, with its clock ranges. */
  timetable: { state: string; ranges: string; minutes: number }[];
  /** Only when the link names a time (`t`). */
  atTime: { time: string; state: string } | null;
}

export interface SunHoursPart {
  months: {
    month: string;
    avgSunHours: number;
    avgDaylightHours: number;
    sunSharePercent: number;
    typicalFirstSun: string | null;
    typicalLastSun: string | null;
    /** The card's line for the month. */
    text: string;
  }[];
  seasons: { season: string; month: string; avgSunHours: number; typicalSun: string }[];
}

export interface YearPart {
  year: number;
  /** Clock hours (local) that ever see daylight. */
  hours: number[];
  /** Per month: of the time in each of those hours, the share in direct sun, percent. */
  hourlySunPercent: { month: string; byHour: number[] }[];
  bestDay: { date: string; sunHours: number };
  leastDay: { date: string; sunHours: number };
  clockChanges: { date: string; change: string }[];
  /** Direct sun per day, minutes, 1 January first: only with `days=1`. */
  dailySunMinutes?: number[];
}

export interface SkylinePart {
  summary: string;
  takeaway: string;
  /** The highest obstruction toward each of the eight compass points. */
  directions: {
    direction: string;
    maxElevationDeg: number;
    distanceM: number;
    kind: "building" | "terrain" | null;
  }[];
}

export interface AboutPart {
  buildings: string;
  hills: string;
  method: string[];
  notIncluded: string[];
  sources: { name: string; url: string }[];
}

export interface DataStatus {
  buildings: {
    status: "ready" | "error";
    source: "tiles" | "overpass" | null;
    count: number | null;
    /** The building data's fetch-area cell around the pin. */
    area: string;
  };
  terrain: { status: "ready" | "error" | "none" };
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const clock = (minute: number | null) => (minute === null ? null : formatClock(minute, false));

/** "-08:00" on that date in that zone. */
export function utcOffsetOn(date: string, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "longOffset",
    }).formatToParts(new Date(`${date}T12:00:00Z`));
    const name = parts.find((part) => part.type === "timeZoneName")?.value ?? "GMT";
    const offset = name.replace("GMT", "");
    return offset === "" ? "+00:00" : offset;
  } catch {
    return "+00:00";
  }
}

function statsOf(buildings: BuildingCollection | null) {
  return buildings ? buildingStats(buildings) : null;
}

export function dataStatus(inputs: SunInputs): DataStatus {
  return {
    buildings: {
      status: inputs.buildingsStatus,
      source: inputs.buildingSource,
      count: inputs.buildings ? inputs.buildings.features.length : null,
      area: inputs.area,
    },
    terrain: { status: inputs.terrainStatus },
  };
}

export function sunPart(
  request: ReportRequest,
  analysis: SpotAnalysis,
  inputs: SunInputs,
): Part<SunPart> {
  const { year } = analysis;
  const details = monthDetails(year);
  const summary = summarizeYear(year);
  const verdict = buildVerdict(
    year,
    {
      lat: request.place.lat,
      mode: request.observer.mode,
      hour12: false,
      hasTerrain: analysis.hasTerrain,
    },
    details,
  );
  const anySun = year.annual.totalSunHours > 0;
  const stats = statsOf(inputs.buildings);
  return {
    status: "ok",
    year: year.year,
    avgSunHoursPerDay: round1(year.annual.avgSunHoursPerDay),
    sunSharePercent: Math.round(year.annual.sunFraction * 100),
    totalSunHoursPerYear: Math.round(year.annual.totalSunHours),
    includesBuildings: inputs.buildings !== null,
    includesHills: inputs.terrainStatus === "ready" || analysis.hasTerrain,
    verdict: verdict.sentences,
    bestMonth: anySun
      ? {
          month: MONTHS_LONG[summary.bestMonth],
          avgSunHours: summary.monthlySunHours[summary.bestMonth],
        }
      : null,
    leastMonth: anySun
      ? {
          month: MONTHS_LONG[summary.worstMonth],
          avgSunHours: summary.monthlySunHours[summary.worstMonth],
        }
      : null,
    included:
      inputs.buildings === null
        ? `${BUILDINGS_FAILED_LEAD} ${BUILDINGS_FAILED_REST}`
        : includedText(
            {
              status: inputs.buildingsStatus,
              stats,
            } as Parameters<typeof includedText>[0],
            inputs.terrainStatus === "none" ? "idle" : inputs.terrainStatus,
            analysis.hasTerrain,
          ),
    summary,
  };
}


export function todayPart(request: ReportRequest, analysis: SpotAnalysis): Part<TodayPart> {
  const { day } = analysis;
  const runs = stateRuns(
    day.samples.map((sample) => sample.state),
    day.stepMinutes,
    day.samples.map((sample) => sample.minute),
  );
  return {
    status: "ok",
    date: day.date,
    title: formatDate(day.date, { weekday: true, year: true }),
    sunMinutes: Math.round(day.sunMinutes),
    daylightMinutes: Math.round(day.daylightMinutes),
    sunrise: clock(day.sunriseMinute),
    sunset: clock(day.sunsetMinute),
    solarNoon: clock(day.solarNoonMinute),
    sunWindows: day.windows.map((window) => ({
      start: formatClock(window.startMinute, false),
      end: formatClock(window.endMinute, false),
      minutes: Math.round(window.endMinute - window.startMinute),
    })),
    timetable: dayLegendRows(runs, request.observer, false, analysis.hasTerrain).map((row) => ({
      state: row.label,
      ranges: row.ranges,
      minutes: Math.round(row.minutes),
    })),
    atTime:
      request.minuteOfDay === null
        ? null
        : {
            time: formatClock(request.minuteOfDay, false),
            state: describeInstant(analysis.instant, request.observer),
          },
  };
}

export function sunHoursPart(request: ReportRequest, analysis: SpotAnalysis): Part<SunHoursPart> {
  const details = monthDetails(analysis.year);
  const seasons = summarizeSeasons(analysis.year, request.place.lat, details);
  return {
    status: "ok",
    months: details.map((month) => ({
      month: month.longLabel,
      avgSunHours: round1(month.avgSunHours),
      avgDaylightHours: round1(month.avgDaylightHours),
      sunSharePercent: Math.round(month.sunFraction * 100),
      typicalFirstSun: clock(month.firstMinute),
      typicalLastSun: clock(month.lastMinute),
      text: monthDetailText(month, false),
    })),
    seasons: seasons.map((season) => ({
      season: season.season,
      month: season.longLabel,
      avgSunHours: round1(season.avgSunHours),
      typicalSun: typicalRangeText(season, false),
    })),
  };
}

export function yearPart(request: ReportRequest, analysis: SpotAnalysis): Part<YearPart> {
  const { year } = analysis;
  const { state, dayCount, slotsPerDay, stepMinutes } = year;
  const sun = Array.from({ length: 12 }, () => new Array<number>(24).fill(0));
  const lit = Array.from({ length: 12 }, () => new Array<number>(24).fill(0));
  for (let d = 0; d < dayCount; d++) {
    const month = Number(year.days[d].date.slice(5, 7)) - 1;
    for (let slot = 0; slot < slotsPerDay; slot++) {
      const code = state[d * slotsPerDay + slot];
      if (code === SunState.Night) continue;
      const hour = Math.floor((slot * stepMinutes) / 60);
      lit[month][hour]++;
      if (code === SunState.Sun) sun[month][hour]++;
    }
  }
  const hours = [...Array(24).keys()].filter((hour) => lit.some((row) => row[hour] > 0));
  let best = year.days[0];
  let least = year.days[0];
  for (const day of year.days) {
    if (day.sunMinutes > best.sunMinutes) best = day;
    if (day.sunMinutes < least.sunMinutes) least = day;
  }
  return {
    status: "ok",
    year: year.year,
    hours,
    hourlySunPercent: MONTHS_LONG.map((month, m) => ({
      month,
      byHour: hours.map((hour) =>
        lit[m][hour] ? Math.round((sun[m][hour] / lit[m][hour]) * 100) : 0,
      ),
    })),
    bestDay: { date: best.date, sunHours: round1(best.sunMinutes / 60) },
    leastDay: { date: least.date, sunHours: round1(least.sunMinutes / 60) },
    clockChanges: findClockShifts(year.year, year.timeZone, dayCount).map((shift) => ({
      date: shift.date,
      change: shift.deltaMinutes > 0 ? "clocks go forward 1 h" : "clocks go back 1 h",
    })),
    ...(request.days
      ? { dailySunMinutes: year.days.map((day) => Math.round(day.sunMinutes)) }
      : {}),
  };
}

export function skylinePart(request: ReportRequest, analysis: SpotAnalysis): Part<SkylinePart> {
  const { horizon, grid } = analysis;
  const tallest = horizon ? tallestInSunPath(grid, horizon, request.observer) : null;
  return {
    status: "ok",
    summary: skylineSummary(horizon, true).replace(" A table of all directions follows.", ""),
    takeaway: skylineTakeaway(horizon, tallest, tallest === null),
    directions: horizon
      ? sectorSummary(horizon).map((sector) => ({
          direction: sector.label,
          maxElevationDeg: round1(sector.maxElevationDeg),
          distanceM: Math.round(sector.distanceM),
          kind: sector.kind === null ? null : sector.kind === "terrain" ? "terrain" : "building",
        }))
      : [],
  };
}

export const SOURCES = [
  {
    name: "Buildings: OpenStreetMap contributors, via OpenFreeMap vector tiles",
    url: "https://openfreemap.org",
  },
  {
    name: "Ground heights: Terrarium elevation tiles (Mapzen / AWS Open Data)",
    url: "https://registry.opendata.aws/terrain-tiles/",
  },
  {
    name: "Property and street trees: City of Portland and Multnomah County, via PortlandMaps",
    url: "https://www.portlandmaps.com",
  },
];

export const METHOD = [
  "The sun's position is computed for every 5 minutes of the year (every minute for the selected day), in the place's own time zone.",
  "Buildings within about 800 m are drawn as blocks of their mapped height (estimated from neighbours where none is mapped); hills come from elevation tiles out to tens of kilometres.",
  "A moment counts as direct sun when the sun is above the horizon, inside the view (for a window: within its field of view), and above every building and hill in its direction.",
];

export const NOT_INCLUDED = [
  "Trees (shown separately, never part of the sun hours)",
  "Fences, awnings and other small structures",
  "Weather and clouds: these are clear-sky hours",
];

export function aboutPart(inputs: SunInputs, analysis: SpotAnalysis | null): AboutPart {
  const stats = statsOf(inputs.buildings);
  return {
    buildings: stats
      ? buildingStatsText(stats)
      : "Building data could not be loaded: the numbers assume an open sky.",
    hills: terrainText(
      inputs.terrainStatus === "none" ? "idle" : inputs.terrainStatus,
      analysis?.hasTerrain ?? false,
    ),
    method: METHOD,
    notIncluded: NOT_INCLUDED,
    sources: SOURCES,
  };
}

export function wants(request: ReportRequest, part: ReportPart): boolean {
  return request.parts.has(part);
}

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
  ABOUT_INTRO,
  DATA_ATTRIBUTION,
  aboutPoints,
  BUILDINGS_FAILED_LEAD,
  BUILDINGS_FAILED_REST,
  dayLegendRows,
  includedText,
  monthDetailText,
  skylineSummary,
  skylineTakeaway,
  tallestInSunPath,
  typicalRangeText,
} from "@/components/report/words";
import { summarizeYear } from "@/lib/analysis";
import { buildingStats } from "@/lib/buildings/stats";
import { SunState, type BuildingCollection, type PlaceSummary } from "@/lib/types";

import type { SunInputs } from "./inputs";
import type { ReportPart, ReportRequest } from "./request";
import { YEAR_GRID_STEP_MINUTES, type SpotAnalysis } from "./sun";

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
  /** null: no daylight at that hour in that month. */
  hourlySunPercent: { month: string; byHour: (number | null)[] }[];
  bestDay: { date: string; sunHours: number };
  leastDay: { date: string; sunHours: number };
  /** Days the clocks change at the place: +60 forward, -60 back (minutes). */
  clockChanges: { date: string; changeMinutes: number }[];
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
  intro: string;
  points: string[];
  attribution: readonly (string | { text: string; href: string })[];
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

/** The element at `index`, which the caller knows is in bounds: throws if it is not. */
function itemAt<T>(items: ArrayLike<T>, index: number): T {
  const item = items[index];
  if (item === undefined) {
    throw new RangeError(`No element at ${String(index)} of ${String(items.length)}`);
  }
  return item;
}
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
          month: itemAt(MONTHS_LONG, summary.bestMonth),
          avgSunHours: itemAt(summary.monthlySunHours, summary.bestMonth),
        }
      : null,
    leastMonth: anySun
      ? {
          month: itemAt(MONTHS_LONG, summary.worstMonth),
          avgSunHours: itemAt(summary.monthlySunHours, summary.worstMonth),
        }
      : null,
    included:
      inputs.buildings === null
        ? `${BUILDINGS_FAILED_LEAD} ${BUILDINGS_FAILED_REST}`
        : includedText(
            { stats },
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
    const month = Number(itemAt(year.days, d).date.slice(5, 7)) - 1;
    const sunRow = itemAt(sun, month);
    const litRow = itemAt(lit, month);
    for (let slot = 0; slot < slotsPerDay; slot++) {
      const code = state[d * slotsPerDay + slot];
      if (code === SunState.Night) continue;
      const hour = Math.floor((slot * stepMinutes) / 60);
      litRow[hour] = itemAt(litRow, hour) + 1;
      if (code === SunState.Sun) sunRow[hour] = itemAt(sunRow, hour) + 1;
    }
  }
  const hours = [...Array(24).keys()].filter((hour) => lit.some((row) => itemAt(row, hour) > 0));
  let best = itemAt(year.days, 0);
  let least = best;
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
      byHour: hours.map((hour) => {
        const litSlots = itemAt(itemAt(lit, m), hour);
        return litSlots > 0 ? Math.round((itemAt(itemAt(sun, m), hour) / litSlots) * 100) : null;
      }),
    })),
    bestDay: { date: best.date, sunHours: round1(best.sunMinutes / 60) },
    leastDay: { date: least.date, sunHours: round1(least.sunMinutes / 60) },
    clockChanges: findClockShifts(year.year, year.timeZone, dayCount).map((shift) => ({
      date: shift.date,
      changeMinutes: shift.deltaMinutes,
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

/** The About card's own account, for this spot and viewpoint. */
export function aboutPart(
  request: ReportRequest,
  inputs: SunInputs,
  analysis: SpotAnalysis,
): AboutPart {
  const stats = statsOf(inputs.buildings);
  return {
    intro: ABOUT_INTRO,
    points: aboutPoints({
      buildings: { status: inputs.buildingsStatus, stats },
      terrain: inputs.terrainStatus === "none" ? "idle" : inputs.terrainStatus,
      hasTerrain: analysis.hasTerrain,
      observer: request.observer,
      pinOnBuilding: analysis.pinOnBuilding,
      stepMinutes: YEAR_GRID_STEP_MINUTES,
      timeZone: request.timeZone,
    }).map(({ lead, text }) => (lead !== "" ? `${lead} ${text}` : text)),
    attribution: DATA_ATTRIBUTION,
    sources: SOURCES,
  };
}

export function wants(request: ReportRequest, part: ReportPart): boolean {
  return request.parts.has(part);
}

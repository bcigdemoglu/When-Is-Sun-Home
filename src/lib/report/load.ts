/**
 * Load and build a whole place report on the server: the sun inputs, the
 * engine (`analyzeSpot`, the browser's own composition), and the city's
 * records (`PROPERTY_PLAN` / `TREES_PLAN`, the browser's own plans), each
 * with its own time budget, so that a slow city server never holds the sun
 * numbers back and a failure is a part's status, never the whole answer's.
 */
import { createCityFetcher } from "@/components/report/cityFetch";
import { formatClock } from "@/components/report/format";
import { buildTreeReport } from "@/components/report/treesModel";
import { viewpointLabel } from "@/components/shared/viewpoint";
import { nowInZone } from "@/lib/analysis";
import { PORTLAND_TIME_ZONE } from "@/lib/property/portland";
import { shareText } from "@/state/urlCodec";

import {
  REPORT_SCHEMA,
  aboutPart,
  dataStatus,
  notRequested,
  skylinePart,
  sunHoursPart,
  sunPart,
  todayPart,
  utcOffsetOn,
  wants,
  yearPart,
  type AboutPart,
  type DataStatus,
  type Part,
  type ReportLinks,
  type SkylinePart,
  type SunHoursPart,
  type SunPart,
  type TodayPart,
  type YearPart,
} from "./build";
import { loadSunInputs } from "./inputs";
import { loadPropertyData } from "./propertyPlan";
import { propertyPart, treesPart, type PropertyPart, type TreesPart } from "./records";
import type { ReportRequest } from "./request";
import { analyzeSpot } from "./sun";
import { loadTreeInputs } from "./treesPlan";

export const SITE_ORIGIN = "https://when-is-sun-home.vercel.app";
/** Each of the city's sections gets this long. */
export const CITY_BUDGET_MS = 10_000;

export interface PlaceReport {
  schema: typeof REPORT_SCHEMA;
  generatedAt: string;
  place: {
    lat: number;
    lng: number;
    /** The link's (or the lookup's) own name for the spot: as given, not verified. */
    label: string | null;
    timeZone: string;
    /** UTC offset at the place on `request.date`, e.g. "-08:00". */
    utcOffset: string;
  };
  request: {
    date: string;
    /** True when the link named no date: `date` is today at the place. */
    dateWasImplied: boolean;
    /** "HH:MM" when the link names a time, else null. */
    time: string | null;
    viewpoint: string;
    observer: { mode: "yard" | "window"; heightM: number; facingDeg: number; fovDeg: number };
    parts: string[];
  };
  /** One paragraph: the headline numbers, the verdict, what is and is not included. */
  answer: string;
  links: ReportLinks;
  data: DataStatus;
  sun: Part<SunPart>;
  today: Part<TodayPart>;
  sunHours: Part<SunHoursPart>;
  year: Part<YearPart>;
  skyline: Part<SkylinePart>;
  property: Part<PropertyPart>;
  trees: Part<TreesPart>;
  about: AboutPart;
  /** True when something could not be loaded: worth asking again later. */
  degraded: boolean;
}

export interface ReportDeps {
  fetchImpl: typeof fetch;
  now: Date;
  origin?: string;
  signal?: AbortSignal;
}

function within(ms: number, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export function reportLinks(settings: URLSearchParams, origin = SITE_ORIGIN): ReportLinks {
  const query = settings.toString();
  return {
    app: `${origin}/?${query}`,
    markdown: `${origin}/api/report.md?${query}`,
    json: `${origin}/api/report?${query}`,
  };
}

export async function loadPlaceReport(
  request: ReportRequest,
  deps: ReportDeps,
): Promise<PlaceReport> {
  const { fetchImpl, now, signal } = deps;
  const { place } = request;

  const sunWork = loadSunInputs(place, { fetchImpl, signal });
  const propertyWork = wants(request, "property")
    ? loadPropertyData(place, createCityFetcher(fetchImpl), within(CITY_BUDGET_MS, signal))
    : null;
  const treesWork = wants(request, "trees")
    ? loadTreeInputs(place, createCityFetcher(fetchImpl), within(CITY_BUDGET_MS, signal))
    : null;

  const inputs = await sunWork;
  const analysis = analyzeSpot({
    spot: place,
    timeZone: request.timeZone,
    date: request.date,
    minuteOfDay: request.minuteOfDay ?? 720,
    observer: request.observer,
    buildings: inputs.buildings,
    terrain: inputs.terrain,
  });

  const sun = sunPart(request, analysis, inputs);
  const portlandToday = nowInZone(PORTLAND_TIME_ZONE, now).date;
  const [propertyData, treeInputs] = await Promise.all([propertyWork, treesWork]);

  const property: Part<PropertyPart> = propertyData
    ? propertyPart(place, propertyData, portlandToday, request.caseText)
    : notRequested;
  const trees: Part<TreesPart> = treeInputs ? treesPart(buildTreeReport(treeInputs)) : notRequested;

  const label = place.name ?? null;
  const day = analysis.day;
  const share = shareText(label ?? "This spot", sun.status === "ok" ? sun.summary : null, {
    date: day.date,
    daySunMinutes: day.sunMinutes,
  }).text.replace(/\s*See the full year:$/, "");
  const answer = [
    share,
    ...(sun.status === "ok" ? sun.verdict : []),
    sun.status === "ok" ? sun.included : "",
  ]
    .filter(Boolean)
    .join(" ");

  const degraded =
    inputs.buildingsStatus === "error" ||
    inputs.terrainStatus === "error" ||
    property.status === "unavailable" ||
    trees.status === "unavailable" ||
    (property.status === "ok" && property.notes.some((note) => note.startsWith("Some of")));

  return {
    schema: REPORT_SCHEMA,
    generatedAt: now.toISOString(),
    place: {
      lat: place.lat,
      lng: place.lng,
      label,
      timeZone: request.timeZone,
      utcOffset: utcOffsetOn(request.date, request.timeZone),
    },
    request: {
      date: request.date,
      dateWasImplied: request.dateImplied,
      time: request.minuteOfDay === null ? null : formatClock(request.minuteOfDay, false),
      viewpoint: viewpointLabel(request.observer),
      observer: { ...request.observer },
      parts: [...request.parts],
    },
    answer,
    links: reportLinks(request.settings, deps.origin),
    data: dataStatus(inputs),
    sun: wants(request, "sun") ? sun : notRequested,
    today: wants(request, "today") ? todayPart(request, analysis) : notRequested,
    sunHours: wants(request, "sun-hours") ? sunHoursPart(request, analysis) : notRequested,
    year: wants(request, "year") ? yearPart(request, analysis) : notRequested,
    skyline: wants(request, "skyline") ? skylinePart(request, analysis) : notRequested,
    property,
    trees,
    about: aboutPart(inputs, analysis),
    degraded,
  };
}

export type { AboutPart, Part };

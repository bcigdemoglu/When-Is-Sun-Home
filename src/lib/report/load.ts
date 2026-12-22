/**
 * Load and build a whole place report on the server: the sun inputs, the
 * engine (`analyzeSpot`, the browser's own composition), and the city's
 * records (`PROPERTY_PLAN` / `TREES_PLAN`, the browser's own plans), each
 * with its own time budget, so that a slow city server never holds the sun
 * numbers back and a failure is a part's status, never the whole answer's.
 */
import { createCityFetcher } from "@/components/report/cityFetch";
import { formatClock } from "@/components/report/format";
import { recordAddress } from "@/components/report/propertyText";
import { buildTreeReport } from "@/components/report/treesModel";
import { viewpointLabel } from "@/components/shared/viewpoint";
import { nowInZone } from "@/lib/analysis";
import { googleMapsUrl } from "@/lib/googleMaps";
import { PORTLAND_TIME_ZONE } from "@/lib/property/portland";
import type { LatLng } from "@/lib/types";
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
  type LocalDate,
  type LocalTime,
  type DataStatus,
  type Part,
  type ReportLinks,
  type SkylinePart,
  type SunHoursPart,
  type SunPart,
  type TodayPart,
  type YearPart,
} from "./build";
import { SCHEMA_PATH } from "./agentAccess";
import { loadSunInputs } from "./inputs";
import { loadPropertyData } from "./propertyPlan";
import { propertyPart, safeText, treesPart, type PropertyPart, type TreesPart } from "./records";
import type { ReportRequest } from "./request";
import { analyzeSpot } from "./sun";
import { loadTreeInputs } from "./treesPlan";

/** Longest label passed on from a link or a lookup. */
export const LABEL_MAX = 80;

export const SITE_ORIGIN = "https://when-is-sun-home.vercel.app";
export { SCHEMA_PATH };
/** Each of the city's sections gets this long. */
export const CITY_BUDGET_MS = 10_000;

export interface PlaceReport {
  /** The version of this shape. */
  schema: typeof REPORT_SCHEMA;
  /** Where its JSON Schema is. */
  schemaUrl: string;
  /** A report: every other answer has another status (see `ReportResponse`). */
  status: "ok";
  /** How to ask: the guide. */
  help: string;
  /** When this answer was made: ISO 8601, UTC. */
  generatedAt: string;
  place: {
    lat: number;
    lng: number;
    /**
     * What the report calls the spot: the county's address of the lot under
     * it, else the address the lookup found, else its coordinates. Never the
     * link's own label.
     */
    name: string;
    /** The label the link (`n`) or the lookup gave, cleaned and clipped; see `labelSource`. */
    label: string | null;
    /** "link": written into the link by whoever made it, not verified. */
    labelSource: "link" | "lookup" | null;
    timeZone: string;
    /** UTC offset at the place on `request.date`, e.g. "-08:00". */
    utcOffset: string;
  };
  request: {
    date: LocalDate;
    /** True when the link named no date: `date` is today at the place. */
    dateWasImplied: boolean;
    /** When the link names a time, else null. */
    time: LocalTime | null;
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

export function reportLinks(
  settings: URLSearchParams,
  spot: LatLng,
  origin = SITE_ORIGIN,
): ReportLinks {
  const query = settings.toString();
  return {
    app: `${origin}/?${query}`,
    markdown: `${origin}/api/report.md?${query}`,
    json: `${origin}/api/report?${query}`,
    googleMaps: googleMapsUrl(spot),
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

  const label =
    place.name !== undefined && place.name !== "" ? safeText(place.name, LABEL_MAX) : null;
  const lot = propertyData?.lot.state === "ready" ? propertyData.lot.value : null;
  const name =
    (lot ? recordAddress(lot.record) : null) ??
    (request.labelSource === "lookup" ? label : null) ??
    `${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}`;
  const day = analysis.day;
  const share = shareText(name, sun.status === "ok" ? sun.summary : null, {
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
    schemaUrl: `${deps.origin ?? SITE_ORIGIN}${SCHEMA_PATH}`,
    status: "ok",
    help: `${deps.origin ?? SITE_ORIGIN}/llms.txt`,
    generatedAt: now.toISOString(),
    place: {
      lat: place.lat,
      lng: place.lng,
      name,
      label,
      labelSource: label !== null && label !== "" ? request.labelSource : null,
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
    links: reportLinks(request.settings, place, deps.origin),
    data: dataStatus(inputs),
    sun: wants(request, "sun") ? sun : notRequested,
    today: wants(request, "today") ? todayPart(request, analysis) : notRequested,
    sunHours: wants(request, "sun-hours") ? sunHoursPart(request, analysis) : notRequested,
    year: wants(request, "year") ? yearPart(request, analysis) : notRequested,
    skyline: wants(request, "skyline") ? skylinePart(request, analysis) : notRequested,
    property,
    trees,
    about: aboutPart(request, inputs, analysis),
    degraded,
  };
}

export type { AboutPart, Part };

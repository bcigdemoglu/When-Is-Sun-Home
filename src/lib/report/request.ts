/**
 * A report request, read from a link's query string with the app's own codec
 * (`state/urlCodec.ts`), so that the server answers for exactly the spot,
 * date, time and viewpoint the same link opens in the app.
 *
 * What the link leaves out is resolved here, once, and echoed back: no `d`
 * means today at the place (not the server's today); no `t` means no
 * particular minute (the report then has no "right now" part, which would
 * be stale a minute later).
 */
import { nowInZone, timeZoneAt } from "@/lib/analysis";
import type { Observer, Place } from "@/lib/types";
import { DEFAULT_SETTINGS, mergeSettings, type Settings } from "@/state/schema";
import {
  parseDecimal,
  searchParamsToSettings,
  settingsToSearchParams,
  URL_KEYS,
} from "@/state/urlCodec";

import { SECTION_KEYS } from "./response";

/**
 * Every setting a link to the app carries, and whether it changes the
 * report ("report") or only how the app shows the map ("view"). The compiler
 * fails this table when a new setting is added to the link format, so a new
 * setting cannot be forgotten here; a test then checks that every "report"
 * setting reaches the report's own links.
 */
export const URL_KEY_ROLE: Record<keyof typeof URL_KEYS, "report" | "view"> = {
  lat: "report",
  lng: "report",
  name: "report",
  date: "report",
  time: "report",
  mode: "report",
  heightM: "report",
  facingDeg: "report",
  fovDeg: "report",
  buildings3d: "view",
  shadows: "view",
  trees: "view",
};

/**
 * The query that asks for the report on these settings: the app's own link
 * format, less what only changes how the map is drawn. The server's report
 * and the app's "for AI agents" links both come from here.
 */
export function reportQuery(settings: Settings): URLSearchParams {
  return settingsToSearchParams({ ...settings, layers: DEFAULT_SETTINGS.layers });
}

/** The parts of the report, in reading order. */
export const REPORT_PARTS = [
  "sun",
  "today",
  "sun-hours",
  "year",
  "skyline",
  "property",
  "trees",
  "about",
] as const;
export type ReportPart = (typeof REPORT_PARTS)[number];

export interface ReportRequest {
  /** `name` is the link's own label: shown as given, never checked. */
  place: Place;
  timeZone: string;
  /** "YYYY-MM-DD" at the place. */
  date: string;
  /** True when the link named no date (today at the place). */
  dateImplied: boolean;
  /** The minute the link names, or null when it names none. */
  minuteOfDay: number | null;
  observer: Observer;
  parts: ReadonlySet<ReportPart>;
  /** The city's own words on code cases: given, unless `caseText=0` leaves them out (a shorter answer). */
  caseText: boolean;
  /**
   * Where `place.name` came from: the link's own `n` (anyone can write
   * anything there: shown only as such, never as the report's title) or the
   * address lookup of `q`.
   */
  labelSource: "link" | "lookup" | null;
  /** The daily minutes (365 rows) in JSON: only when asked for. */
  days: boolean;
  /** The settings part of the link, canonical: `lat`, `lng`, `n`, `d`, `t`, viewpoint. */
  settings: URLSearchParams;
}

/**
 * What is wrong with a request, as a stable code. Nothing a link says is
 * silently corrected for the report: a link the app would quietly repair
 * (a latitude past the pole, a day that does not exist) is answered with
 * the problem instead of a report for some other place or day.
 */
export type RequestProblem =
  | { problem: "no_place" }
  | { problem: "bad_place" }
  | { problem: "bad_date"; given: string }
  | { problem: "bad_time"; given: string }
  | { problem: "bad_sections"; unknown: string[] };

/** A coordinate as a link writes it (the codec's own number grammar), within `limit` degrees. */
function inRange(value: string | null, limit: number): boolean {
  const degrees = parseDecimal(value);
  return degrees !== null && Math.abs(degrees) <= limit;
}

/** Read `sections=sun,property` (any of `REPORT_PARTS`); everything when absent. */
export function readParts(value: string | null): Set<ReportPart> | { unknown: string[] } {
  if (value === null || value.trim() === "" || value.trim() === "all") return new Set(REPORT_PARTS);
  const wanted = value
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
    // A section may also be named by its key in the JSON ("sunHours").
    .map((part) => SECTION_BY_KEY.get(part) ?? part);
  const known = wanted.filter(isReportPart);
  const unknown = wanted.filter((part) => !isReportPart(part));
  if (unknown.length > 0) return { unknown };
  return new Set(known);
}

const SECTION_BY_KEY = new Map<string, ReportPart>(
  REPORT_PARTS.map((part) => [SECTION_KEYS[part].toLowerCase(), part]),
);

function isReportPart(part: string): part is ReportPart {
  return REPORT_PARTS.some((known) => known === part);
}

/** A value echoed back in a problem: never longer than this. */
const GIVEN_MAX = 40;
const clip = (value: string) =>
  value.length > GIVEN_MAX ? `${value.slice(0, GIVEN_MAX)}\u2026` : value;

/**
 * What is wrong with a link apart from its place — a date that is not one, a
 * time that is not one, an unknown section — or null. Checked before an
 * address is looked up, so a bad date is never hidden behind a lookup.
 */
export function settingsProblem(
  params: URLSearchParams,
  now: Date = new Date(),
): RequestProblem | null {
  const settings = mergeSettings(DEFAULT_SETTINGS, searchParamsToSettings(params, { now }));
  const date = params.get(URL_KEYS.date);
  if (date !== null && date.trim() !== "" && settings.date === null) {
    return { problem: "bad_date", given: clip(date) };
  }
  const time = params.get(URL_KEYS.time);
  if (time !== null && time.trim() !== "" && settings.minuteOfDay === null) {
    return { problem: "bad_time", given: clip(time) };
  }
  const parts = readParts(params.get("sections"));
  if (!(parts instanceof Set)) return { problem: "bad_sections", unknown: parts.unknown.map(clip) };
  return null;
}

const flag = (value: string | null) => value === "1" || value === "true" || value === "yes";

export function reportRequestFromParams(
  params: URLSearchParams,
  now: Date = new Date(),
): ReportRequest | RequestProblem {
  const lat = params.get(URL_KEYS.lat);
  const lng = params.get(URL_KEYS.lng);
  if (lat === null && lng === null) return { problem: "no_place" };
  if (!inRange(lat, 90) || !inRange(lng, 180)) return { problem: "bad_place" };
  const settings = mergeSettings(DEFAULT_SETTINGS, searchParamsToSettings(params, { now }));
  const linked = settings.place;
  if (!linked) return { problem: "bad_place" };
  const problem = settingsProblem(params, now);
  if (problem) return problem;
  const place: Place = {
    lat: linked.lat,
    lng: linked.lng,
    ...(linked.name !== undefined ? { name: linked.name } : {}),
  };
  const parts = readParts(params.get("sections"));
  if (!(parts instanceof Set)) return { problem: "bad_sections", unknown: parts.unknown };

  const timeZone = timeZoneAt(place.lat, place.lng);
  const today = nowInZone(timeZone, now).date;
  const day = settings.date ?? today;
  const canonical = reportQuery(settings);
  return {
    place,
    timeZone,
    date: day,
    dateImplied: settings.date === null,
    minuteOfDay: settings.minuteOfDay,
    observer: settings.observer,
    parts,
    caseText: !["0", "false", "no"].includes(params.get("caseText")?.toLowerCase() ?? ""),
    labelSource: place.name !== undefined && place.name !== "" ? "link" : null,
    days: flag(params.get("days")),
    settings: canonical,
  };
}

export function isProblem(value: ReportRequest | RequestProblem): value is RequestProblem {
  return "problem" in value;
}

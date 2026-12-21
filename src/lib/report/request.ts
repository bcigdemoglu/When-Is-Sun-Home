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
import { searchParamsToSettings, settingsToSearchParams, type URL_KEYS } from "@/state/urlCodec";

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
  /** The city's own words on code cases (they can name people): only when asked for. */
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

export type RequestProblem = { problem: "no-place" } | { problem: "bad-parts"; unknown: string[] };

/** Read `sections=sun,property` (any of `REPORT_PARTS`); everything when absent. */
export function readParts(value: string | null): Set<ReportPart> | { unknown: string[] } {
  if (value === null || value.trim() === "" || value.trim() === "all") return new Set(REPORT_PARTS);
  const wanted = value
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  const known = wanted.filter(isReportPart);
  const unknown = wanted.filter((part) => !isReportPart(part));
  if (unknown.length > 0) return { unknown };
  return new Set(known);
}

function isReportPart(part: string): part is ReportPart {
  return REPORT_PARTS.some((known) => known === part);
}

const flag = (value: string | null) => value === "1" || value === "true" || value === "yes";

export function reportRequestFromParams(
  params: URLSearchParams,
  now: Date = new Date(),
): ReportRequest | RequestProblem {
  const settings = mergeSettings(DEFAULT_SETTINGS, searchParamsToSettings(params, { now }));
  const linked = settings.place;
  if (!linked) return { problem: "no-place" };
  const place: Place = {
    lat: linked.lat,
    lng: linked.lng,
    ...(linked.name !== undefined ? { name: linked.name } : {}),
  };
  const parts = readParts(params.get("sections"));
  if (!(parts instanceof Set)) return { problem: "bad-parts", unknown: parts.unknown };

  const timeZone = timeZoneAt(place.lat, place.lng);
  const today = nowInZone(timeZone, now).date;
  const date = settings.date ?? today;
  const canonical = reportQuery(settings);
  return {
    place,
    timeZone,
    date,
    dateImplied: settings.date === null,
    minuteOfDay: settings.minuteOfDay,
    observer: settings.observer,
    parts,
    caseText: flag(params.get("caseText")),
    labelSource: place.name !== undefined && place.name !== "" ? "link" : null,
    days: flag(params.get("days")),
    settings: canonical,
  };
}

export function isProblem(value: ReportRequest | RequestProblem): value is RequestProblem {
  return "problem" in value;
}

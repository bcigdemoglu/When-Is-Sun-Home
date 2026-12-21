/**
 * `GET /api/report` (JSON) and `GET /api/report.md` (markdown): one handler,
 * two renderings of the same `PlaceReport`.
 *
 * Agents first: an answer is always 200 with words an agent can read (many
 * agent fetchers drop the body of an error), except a rate limit (429).
 * Nothing here is for search engines (`X-Robots-Tag`): the owner's name is
 * in these answers.
 */
import { nowInZone } from "@/lib/analysis";
import { SETTINGS_LIMITS } from "@/state/schema";

import { switchedTo } from "./agentAccess";
import { REPORT_SCHEMA } from "./build";
import { lookupNote, reportDocument, toMarkdown, type Block, type Lookup } from "./document";
import { guideBlocks, guideHowTo } from "./guide";
import { loadPlaceReport, SCHEMA_PATH, SITE_ORIGIN, type PlaceReport } from "./load";
import { GEOCODER_ATTRIBUTION, resolvePlaceQuery, type Resolution } from "./resolve";
import {
  isProblem,
  reportRequestFromParams,
  REPORT_PARTS,
  type ReportRequest,
  settingsProblem,
  type RequestProblem,
} from "./request";
import {
  RATE_LIMIT_PER_MINUTE,
  SECTION_KEYS,
  type AmbiguousAnswer,
  type HelpAnswer,
  type LookupFailure,
  type ReportAnswer,
  type RequestError,
  type ReportResponse,
} from "./response";
import { serverFetch, upstreamOrigin } from "./serverFetch";

export type ReportFormat = "json" | "markdown";

/** Whole time an answer may take, ms (the route's `maxDuration` is 30 s). */
export const REPORT_DEADLINE_MS = 25_000;

/**
 * The limit in force: `RATE_LIMIT_PER_MINUTE`, or — for the local browser
 * tests, whose every request comes from one address — `REPORT_RATE_LIMIT`.
 * Never raised on Vercel.
 */
export function rateLimitPerMinute(env: Record<string, string | undefined> = process.env): number {
  const raised = Number(env["REPORT_RATE_LIMIT"]);
  return env["VERCEL"] === undefined && Number.isInteger(raised) && raised > 0
    ? raised
    : RATE_LIMIT_PER_MINUTE;
}

/** A day at the CDN, and no more than a day stale: the report names an owner of record. */
const CACHE_LONG = "public, max-age=300, s-maxage=86400, stale-while-revalidate=86400";
const CACHE_SHORT = "public, max-age=0, s-maxage=60";
const NO_STORE = "private, no-store";

const buckets = new Map<string, { start: number; count: number }>();

/** A fixed one-minute window per client: true when this request is over the limit. */
export function overLimit(client: string, now: number, limit = rateLimitPerMinute()): boolean {
  if (buckets.size > 10_000) buckets.clear();
  const bucket = buckets.get(client);
  if (!bucket || now - bucket.start >= 60_000) {
    buckets.set(client, { start: now, count: 1 });
    return false;
  }
  bucket.count++;
  return bucket.count > limit;
}

/** Who is asking: Vercel's client address (or the first proxy hop's). */
export function clientOf(source: Request | Headers): string {
  const headers = source instanceof Headers ? source : source.headers;
  return (
    headers.get("x-real-ip") ?? headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown"
  );
}

/** Seconds until midnight at the place: a report for "today" is not reused tomorrow. */
export function secondsToLocalMidnight(timeZone: string, now: Date): number {
  const { minuteOfDay } = nowInZone(timeZone, now);
  return Math.max(60, (1440 - minuteOfDay) * 60 - now.getUTCSeconds());
}

export function cacheControl(
  report: Pick<PlaceReport, "degraded">,
  request: Pick<ReportRequest, "dateImplied" | "timeZone">,
  negotiated: boolean,
  now: Date,
): string {
  if (negotiated) return NO_STORE;
  if (report.degraded) return CACHE_SHORT;
  if (request.dateImplied) {
    return `public, max-age=0, s-maxage=${secondsToLocalMidnight(request.timeZone, now)}`;
  }
  return CACHE_LONG;
}

/**
 * The answer to a CORS preflight: any site may read the report (it is
 * public data, and no credentials are involved), with the headers an agent
 * in a browser may send.
 */
export function preflight(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, HEAD, OPTIONS",
      "access-control-allow-headers": "Accept, Content-Type, Cache-Control",
      "access-control-max-age": "86400",
      allow: "GET, HEAD, OPTIONS",
    },
  });
}

/** What every JSON answer starts with. */
const ENVELOPE = {
  schema: REPORT_SCHEMA,
  schemaUrl: `${SITE_ORIGIN}${SCHEMA_PATH}`,
  help: `${SITE_ORIGIN}/llms.txt`,
} as const;

/** The JSON Schema, for clients that follow links (RFC 8288 `describedby`). */
const DESCRIBED_BY = `<${SITE_ORIGIN}${SCHEMA_PATH}>; rel="describedby"; type="application/schema+json"`;

function respond(
  format: ReportFormat,
  body: { json: ReportResponse; blocks: Block[] },
  headers: Record<string, string>,
  status = 200,
): Response {
  const isJson = format === "json";
  return new Response(isJson ? JSON.stringify(body.json, null, 1) : toMarkdown(body.blocks), {
    status,
    headers: {
      "content-type": isJson ? "application/json; charset=utf-8" : "text/markdown; charset=utf-8",
      "x-robots-tag": "noindex, noarchive",
      "access-control-allow-origin": "*",
      vary: "Accept",
      link: DESCRIBED_BY,
      // Tests check that they are talking to fixtures, not the internet.
      ...(upstreamOrigin() !== null ? { "x-upstream": "fixtures" } : {}),
      ...headers,
    },
  });
}

/** An answer that is not a report: its title and words, the guide under them. */
function explain(
  format: ReportFormat,
  json: LookupFailure | RequestError,
  cache: string,
  status = 200,
): Response {
  const blocks: Block[] = [
    { kind: "heading", level: 1, text: json.title },
    { kind: "paragraph", parts: [json.message] },
    ...guideHowTo(),
  ];
  return respond(
    format,
    { json, blocks },
    { "cache-control": cache, ...(status === 429 ? { "retry-after": "60" } : {}) },
    status,
  );
}

/** The words for each problem with a request. */
export function requestError(problem: RequestProblem): RequestError {
  const base = { ...ENVELOPE, status: "error" as const, problem: problem.problem };
  switch (problem.problem) {
    case "no_place":
      return {
        ...base,
        title: "No place in this link",
        message:
          "Give lat and lng (decimal degrees), or q (an address, coordinates or a listing link).",
      };
    case "bad_place":
      return {
        ...base,
        title: "Not a place",
        message:
          "lat must be a decimal number from -90 to 90 and lng one from -180 to 180 (degrees), both given.",
      };
    case "bad_date":
      return {
        ...base,
        title: "Not a date",
        message: `d must be a day of the calendar from ${SETTINGS_LIMITS.year.min} to ${SETTINGS_LIMITS.year.max}, as YYYY-MM-DD; “${problem.given}” is not one. Leave d out for today at the place.`,
        given: problem.given,
      };
    case "bad_time":
      return {
        ...base,
        title: "Not a time",
        message: `t must be a time of day as HHMM, 0000 to 2359; “${problem.given}” is not one. Leave t out for no particular time.`,
        given: problem.given,
      };
    case "bad_sections":
      return {
        ...base,
        title: "Unknown sections",
        message: `Not a section: ${problem.unknown.join(", ")}. The sections are: ${REPORT_PARTS.join(", ")} (or their keys in the JSON, such as sunHours).`,
        unknown: problem.unknown,
        validSections: REPORT_PARTS,
      };
  }
}

const pathOf = (format: ReportFormat) => (format === "json" ? "/api/report" : "/api/report.md");

function candidateLinks(
  resolution: Extract<Resolution, { kind: "candidates" }>,
  format: ReportFormat,
) {
  const path = pathOf(format);
  return resolution.candidates.map((candidate) => {
    const name = candidate.name ?? candidate.label;
    const params = new URLSearchParams({
      lat: candidate.lat.toFixed(5),
      lng: candidate.lng.toFixed(5),
      n: name,
    });
    return { label: name, url: `${SITE_ORIGIN}${path}?${params}` };
  });
}

/**
 * Was this answer chosen by the request's Accept header (the Accept rewrite
 * of an app link: the URL is then the app's own, or carries the rewrite's
 * marker)? Such an answer is never kept by shared caches, which would hand
 * it to a browser asking for the page. One the URL's own `format=` switch
 * chose is the URL's alone, and is cached like the routes' own.
 */
export function isNegotiated(url: URL, format: ReportFormat): boolean {
  if (url.searchParams.get("via") === "accept") return true;
  return !url.pathname.startsWith("/api/") && !switchedTo(url.searchParams, format);
}

export async function handleReportRequest(
  request: Request,
  format: ReportFormat,
): Promise<Response> {
  const url = new URL(request.url);
  const params = new URLSearchParams(url.search);
  const original = new URLSearchParams(url.search);
  const negotiated = isNegotiated(url, format);
  params.delete("via");
  const now = new Date();
  const signal = AbortSignal.timeout(REPORT_DEADLINE_MS);

  // No place at all: how to ask.
  const q = params.get("q");
  if (!params.has("lat") && !params.has("lng") && (q === null || q.trim() === "")) {
    return respond(
      format,
      {
        json: {
          ...ENVELOPE,
          status: "help",
          message:
            "Give lat and lng, or q (an address, coordinates or a listing link), for a report. The guide has the rest.",
          sections: REPORT_PARTS,
          sectionKeys: SECTION_KEYS,
        } satisfies HelpAnswer,
        blocks: guideBlocks(),
      },
      { "cache-control": CACHE_LONG },
    );
  }

  if (overLimit(clientOf(request), now.getTime())) {
    return explain(
      format,
      {
        ...ENVELOPE,
        status: "error",
        problem: "rate_limited",
        title: "Too many reports at once",
        message:
          "Too many reports were asked for from here in the last minute. Wait a minute and ask again.",
        retryAfterS: 60,
      },
      NO_STORE,
      429,
    );
  }

  let lookup: Lookup | undefined;
  if (!params.has("lat") && q !== null) {
    // What the link gets wrong besides its place is said before any lookup.
    const early = settingsProblem(params, now);
    if (early) return explain(format, requestError(early), CACHE_LONG);
    const resolution = await resolvePlaceQuery(q, serverFetch, signal);
    if (resolution.kind === "candidates") {
      const links = candidateLinks(resolution, format);
      return respond(
        format,
        {
          json: {
            ...ENVELOPE,
            status: "ambiguous",
            message: resolution.reason,
            query: q,
            candidates: links,
            attribution: GEOCODER_ATTRIBUTION,
          } satisfies AmbiguousAnswer,
          blocks: [
            { kind: "heading", level: 1, text: `Which place is “${q}”?` },
            { kind: "paragraph", parts: [resolution.reason] },
            { kind: "list", items: links.map((link) => [{ text: link.label, href: link.url }]) },
            { kind: "paragraph", parts: [GEOCODER_ATTRIBUTION] },
          ],
        },
        { "cache-control": CACHE_SHORT },
      );
    }
    if (resolution.kind !== "place") {
      return explain(
        format,
        {
          ...ENVELOPE,
          status: resolution.kind === "unavailable" ? "unavailable" : "not_found",
          title:
            resolution.kind === "unavailable"
              ? "The address lookup is not answering"
              : "No such place found",
          message: resolution.reason,
          query: q,
        },
        CACHE_SHORT,
      );
    }
    params.set("lat", resolution.place.lat.toFixed(5));
    params.set("lng", resolution.place.lng.toFixed(5));
    const { name } = resolution.place;
    if (name !== undefined && name !== "" && !params.has("n")) params.set("n", name);
    lookup = {
      query: q,
      how: resolution.how,
      note: null,
      attribution: resolution.how === "coordinates" ? "" : GEOCODER_ATTRIBUTION,
      others: resolution.others.map((other) => {
        const otherParams = new URLSearchParams(params);
        otherParams.set("lat", other.lat.toFixed(5));
        otherParams.set("lng", other.lng.toFixed(5));
        const otherName = other.name ?? other.label;
        otherParams.set("n", otherName);
        otherParams.delete("q");
        return { label: otherName, url: `${SITE_ORIGIN}${pathOf(format)}?${otherParams}` };
      }),
    };
  }

  const read = reportRequestFromParams(params, now);
  // A name the lookup found is the lookup's, not the link's.
  const parsed =
    !isProblem(read) && lookup && lookup.how !== "coordinates" && !original.has("n")
      ? { ...read, labelSource: "lookup" as const }
      : read;
  if (isProblem(parsed)) return explain(format, requestError(parsed), CACHE_LONG);

  const report = await loadPlaceReport(parsed, { fetchImpl: serverFetch, now, signal });
  const found = lookup ? { ...lookup, note: lookupNote(lookup, report.place.name) } : undefined;
  const json: ReportAnswer = found ? { ...report, lookup: found } : report;
  return respond(
    format,
    { json, blocks: reportDocument(report, { audience: "agent" }, found) },
    {
      "cache-control": cacheControl(report, parsed, negotiated, now),
      link: `<${report.links.json}>; rel="alternate"; type="application/json", <${report.links.markdown}>; rel="alternate"; type="text/markdown", <${report.links.app}>; rel="alternate"; type="text/html", ${DESCRIBED_BY}`,
    },
  );
}

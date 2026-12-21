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

import { switchedTo } from "./agentAccess";
import { reportDocument, toMarkdown, type Block, type Lookup } from "./document";
import { guideBlocks } from "./guide";
import { loadPlaceReport, SITE_ORIGIN, type PlaceReport } from "./load";
import { GEOCODER_ATTRIBUTION, resolvePlaceQuery, type Resolution } from "./resolve";
import { isProblem, reportRequestFromParams, REPORT_PARTS, type ReportRequest } from "./request";
import { serverFetch, upstreamOrigin } from "./serverFetch";

export type ReportFormat = "json" | "markdown";

/** Whole time an answer may take, ms (the route's `maxDuration` is 30 s). */
export const REPORT_DEADLINE_MS = 25_000;
/** Reports computed per client per minute, per server instance (cached answers do not count). */
export const RATE_LIMIT_PER_MINUTE = 20;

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

function respond(
  format: ReportFormat,
  body: { json: unknown; blocks: Block[] },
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
      // Tests check that they are talking to fixtures, not the internet.
      ...(upstreamOrigin() !== null ? { "x-upstream": "fixtures" } : {}),
      ...headers,
    },
  });
}

function explain(
  format: ReportFormat,
  title: string,
  lines: (string | { text: string; href: string })[][],
  extra: object,
  cache: string,
  status = 200,
): Response {
  const blocks: Block[] = [
    { kind: "heading", level: 1, text: title },
    ...lines.map((parts) => ({ kind: "paragraph" as const, parts })),
    ...guideBlocks().slice(2),
  ];
  return respond(
    format,
    { json: { status: "error", title, ...extra, help: `${SITE_ORIGIN}/llms.txt` }, blocks },
    { "cache-control": cache, ...(status === 429 ? { "retry-after": "60" } : {}) },
    status,
  );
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
        json: { status: "help", guide: `${SITE_ORIGIN}/llms.txt`, parts: REPORT_PARTS },
        blocks: guideBlocks(),
      },
      { "cache-control": CACHE_LONG },
    );
  }

  if (overLimit(clientOf(request), now.getTime())) {
    return explain(
      format,
      "Too many reports at once",
      [
        [
          "Too many reports were asked for from here in the last minute. Wait a minute and ask again.",
        ],
      ],
      { retryAfterS: 60 },
      NO_STORE,
      429,
    );
  }

  let lookup: Lookup | undefined;
  if (!params.has("lat") && q !== null) {
    const resolution = await resolvePlaceQuery(q, serverFetch, signal);
    if (resolution.kind === "candidates") {
      const links = candidateLinks(resolution, format);
      return respond(
        format,
        {
          json: {
            status: "ambiguous",
            query: q,
            reason: resolution.reason,
            candidates: links,
            attribution: GEOCODER_ATTRIBUTION,
          },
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
        resolution.kind === "unavailable"
          ? "The address lookup is not answering"
          : "No such place found",
        [[resolution.reason]],
        { status: resolution.kind, query: q },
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
  if (isProblem(parsed)) {
    return parsed.problem === "no-place"
      ? explain(
          format,
          "No usable place in this link",
          [["lat and lng must be numbers in range (degrees), or q an address."]],
          { problem: parsed.problem },
          CACHE_LONG,
        )
      : explain(
          format,
          "Unknown sections",
          [
            [
              `Not a section: ${parsed.unknown.join(", ")}. The sections are: ${REPORT_PARTS.join(", ")}.`,
            ],
          ],
          { problem: parsed.problem },
          CACHE_LONG,
        );
  }

  const report = await loadPlaceReport(parsed, { fetchImpl: serverFetch, now, signal });
  const json = lookup ? { ...report, lookup } : report;
  return respond(
    format,
    { json, blocks: reportDocument(report, { audience: "agent" }, lookup) },
    {
      "cache-control": cacheControl(report, parsed, negotiated, now),
      link: `<${report.links.json}>; rel="alternate"; type="application/json", <${report.links.markdown}>; rel="alternate"; type="text/markdown", <${report.links.app}>; rel="alternate"; type="text/html"`,
    },
  );
}

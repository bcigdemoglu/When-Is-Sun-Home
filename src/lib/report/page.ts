/**
 * What the page at `/` renders on the server for a client that is not a
 * browser opening it (an agent, a script, a link reader): the report as
 * plain HTML, the same blocks as the markdown — or, without a place in the
 * link, the guide. A browser's navigation gets the app alone, with no work
 * done here (its first paint is not held back by a report).
 */
import { reportDocument, type Block, type Lookup } from "./document";
import { guideBlocks } from "./guide";
import { loadPlaceReport } from "./load";
import { GEOCODER_ATTRIBUTION, resolvePlaceQuery } from "./resolve";
import { isProblem, reportRequestFromParams } from "./request";
import { serverFetch } from "./serverFetch";

/** Does this request come from a browser loading the page (which will run the app)? */
export function isBrowserNavigation(headers: Headers): boolean {
  if (headers.has("rsc") || headers.has("next-router-state-tree")) return true;
  const mode = headers.get("sec-fetch-mode");
  const dest = headers.get("sec-fetch-dest");
  return mode === "navigate" || dest === "document" || dest === "iframe";
}

export const PAGE_DEADLINE_MS = 20_000;

export async function readingCopyFor(
  params: URLSearchParams,
  headers: Headers,
  now = new Date(),
): Promise<Block[] | null> {
  if (isBrowserNavigation(headers)) return null;
  const q = params.get("q");
  const signal = AbortSignal.timeout(PAGE_DEADLINE_MS);
  let lookup: Lookup | undefined;
  if (!params.has("lat") && q) {
    const resolution = await resolvePlaceQuery(q, serverFetch, signal);
    if (resolution.kind !== "place") {
      return [
        { kind: "heading", level: 1, text: `“${q}”` },
        {
          kind: "paragraph",
          parts: [
            resolution.kind === "candidates"
              ? `${resolution.reason} ${resolution.candidates.map((c) => c.name ?? c.label).join("; ")}.`
              : resolution.reason,
          ],
        },
        ...guideBlocks().slice(2),
      ];
    }
    params.set("lat", resolution.place.lat.toFixed(5));
    params.set("lng", resolution.place.lng.toFixed(5));
    if (resolution.place.name && !params.has("n")) params.set("n", resolution.place.name);
    lookup = { query: q, how: resolution.how, attribution: GEOCODER_ATTRIBUTION, others: [] };
  }
  const request = reportRequestFromParams(params, now);
  if (isProblem(request)) return guideBlocks();
  const report = await loadPlaceReport(request, { fetchImpl: serverFetch, now, signal });
  return reportDocument(report, { audience: "page" }, lookup);
}

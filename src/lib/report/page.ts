/**
 * What the page at `/` renders on the server for a client that is not a
 * browser opening it (an agent, a script, a link reader): the report as
 * plain HTML, the same blocks as the markdown — or, without a place in the
 * link, the guide. A browser's navigation gets the app alone, with no work
 * done here (its first paint is not held back by a report).
 */
import { agentLink, FORMAT_PARAM } from "./agentAccess";
import { reportDocument, type Block, type Lookup } from "./document";
import { guideBlocks } from "./guide";
import { loadPlaceReport, SITE_ORIGIN } from "./load";
import { GEOCODER_ATTRIBUTION, resolvePlaceQuery } from "./resolve";
import { isProblem, reportRequestFromParams } from "./request";
import { clientOf, overLimit } from "./http";
import { serverFetch } from "./serverFetch";

/** Does this request come from a browser loading the page (which will run the app)? */
export function isBrowserNavigation(headers: Headers): boolean {
  if (headers.has("rsc") || headers.has("next-router-state-tree")) return true;
  const mode = headers.get("sec-fetch-mode");
  const dest = headers.get("sec-fetch-dest");
  return mode === "navigate" || dest === "document" || dest === "iframe";
}

export const PAGE_DEADLINE_MS = 20_000;

/**
 * Link-preview fetchers (chat apps unfurling a shared link) read the page's
 * metadata only: they get no report (it would hold the preview back and cost
 * the city's server a few dozen requests per unfurl).
 */
const LINK_PREVIEW_AGENTS =
  /Slackbot|Twitterbot|facebookexternalhit|Facebot|Discordbot|LinkedInBot|WhatsApp|TelegramBot|SkypeUriPreview|Iframely|Embedly|redditbot|Applebot|Pinterestbot|vkShare|Mastodon|Bluesky|Signal|Snapchat|Googlebot|bingbot/i;

export function isLinkPreview(headers: Headers): boolean {
  return LINK_PREVIEW_AGENTS.test(headers.get("user-agent") ?? "");
}

export async function readingCopyFor(
  params: URLSearchParams,
  headers: Headers,
  now = new Date(),
): Promise<Block[] | null> {
  if (isBrowserNavigation(headers)) return null;
  const original = new URLSearchParams(params);
  const place = params.has("lat") || params.has("q");
  // No place: the guide, for everyone (cheap, and what a crawler should find).
  if (!place) return guideBlocks();
  if (isLinkPreview(headers)) return null;
  // The page is a way to the report too: the same per-client limit as the API.
  if (overLimit(clientOf(headers), now.getTime())) {
    return [
      { kind: "heading", level: 1, text: "Too many reports at once" },
      {
        kind: "paragraph",
        parts: [
          "Too many reports were asked for from here in the last minute. Wait a minute and ask again.",
        ],
      },
    ];
  }
  const q = params.get("q");
  const signal = AbortSignal.timeout(PAGE_DEADLINE_MS);
  let lookup: Lookup | undefined;
  if (!params.has("lat") && q !== null && q !== "") {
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
    const { name } = resolution.place;
    if (name !== undefined && name !== "" && !params.has("n")) params.set("n", name);
    lookup = { query: q, how: resolution.how, attribution: GEOCODER_ATTRIBUTION, others: [] };
  }
  const read = reportRequestFromParams(params, now);
  if (isProblem(read)) return guideBlocks();
  const request =
    lookup && lookup.how !== "coordinates" && !original.has("n")
      ? { ...read, labelSource: "lookup" as const }
      : read;
  const report = await loadPlaceReport(request, { fetchImpl: serverFetch, now, signal });
  return reportDocument(report, { audience: "page" }, lookup);
}

/**
 * One line every page carries, for everyone (browsers included, so it is no
 * cloaking): where an agent that got the app instead of the report finds the
 * report — this very link with the switch, and the guide. Pure and cheap: it
 * reads the query string, nothing else.
 */
export function agentNote(params: URLSearchParams, origin = SITE_ORIGIN): Block {
  const query = new URLSearchParams(params);
  query.delete(FORMAT_PARAM);
  const place = query.has("lat") || query.has("q");
  const link = (text: string, href: string) => ({ text, href });
  return {
    kind: "paragraph",
    parts: [
      "For AI agents: ",
      ...(place
        ? [
            "this report without the app, as ",
            link("JSON", agentLink(query, "json", origin)),
            " or ",
            link("markdown", agentLink(query, "markdown", origin)),
            "; ",
          ]
        : []),
      "how to fetch any report: ",
      link(`${origin}/llms.txt`, `${origin}/llms.txt`),
      ".",
    ],
  };
}

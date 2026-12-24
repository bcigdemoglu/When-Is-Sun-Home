/**
 * How an agent uses this site, written once: served as `/llms.txt`, as the
 * markdown answer to a request without a place, and as the home page's
 * server-rendered copy for clients that do not run JavaScript.
 */
import { AGENT_FORMATS, FORMAT_PARAM, agentLink } from "./agentAccess";
import { SUNRISE_CONVENTION } from "@/components/report/words";

import { SACRED_NOTE } from "@/lib/sacredPlaces/words";

import type { Block } from "./document";
import { SCHEMA_PATH, SITE_ORIGIN } from "./load";
import { REPORT_PARTS } from "./request";
import { RATE_LIMIT_PER_MINUTE, SECTION_KEYS } from "./response";

export const EXAMPLE_ADDRESS = "2124 NE 36th Ave, Portland, OR";

/**
 * The guide from "For AI agents and scripts" on: what follows an answer that
 * is not a report (an error, a failed lookup), under its own explanation.
 */
export function guideHowTo(origin = SITE_ORIGIN): Block[] {
  const blocks = guideBlocks(origin);
  const start = blocks.findIndex((block) => block.kind === "heading" && block.level === 2);
  return start < 0 ? blocks : blocks.slice(start);
}

export function guideBlocks(origin = SITE_ORIGIN): Block[] {
  const q = encodeURIComponent(EXAMPLE_ADDRESS).replace(/%20/g, "+");
  const md = `${origin}/api/report.md?q=${q}`;
  const json = `${origin}/api/report?q=${q}`;
  const byPoint = `${origin}/api/report.md?lat=45.53822&lng=-122.62575&d=2026-06-21`;
  const appLink = new URLSearchParams("lat=45.53822&lng=-122.62575&n=2124+NE+36th+Ave");
  const switchValues = (format: keyof typeof AGENT_FORMATS) =>
    AGENT_FORMATS[format].values.map((value) => `${FORMAT_PARAM}=${value}`).join(" or ");
  const link = (text: string, url: string) => ({ text, href: url });
  const keys = Object.entries(SECTION_KEYS)
    .filter(([section, key]) => section !== key)
    .map(([section, key]) => `${section} is ${key}`)
    .join(", ");
  return [
    { kind: "heading", level: 1, text: "When Is Sun Home?" },
    {
      kind: "quote",
      text: "How many hours of direct sun a backyard, terrace or window gets on every day of the year, with the shade of nearby buildings and hills, and, in the City of Portland, the public records of the house. Every report is one GET request, as markdown or JSON.",
    },
    {
      kind: "paragraph",
      parts: [
        "The property records (City of Portland only) are what the city and county have on file: the last sale, the county's values, the owner of record, who owned it before and since when, what the records suggest about whether the owner lived there or rented it out (and in which years), permits and code cases, hazards, zoning, schools and street trees.",
      ],
    },
    { kind: "heading", level: 2, text: "For AI agents and scripts" },
    {
      kind: "list",
      items: [
        [
          link("Report as markdown, from an address", md),
          ": q takes an address, coordinates or a listing link.",
        ],
        [link("Report as JSON, from an address", json), ": the same report, structured."],
        [link("Report for coordinates and a date", byPoint), ": lat, lng and d instead of q."],
        [
          link("Any link to this app, as JSON", agentLink(appLink, "json", origin)),
          `: add ${switchValues("json")} (JSON) or ${switchValues("markdown")} (markdown) to a link to this app. No browser and no JavaScript are needed; the switch wins over a browser's own headers. Or send the app link the header Accept: ${AGENT_FORMATS.markdown.type} or ${AGENT_FORMATS.json.type}, or use its query string on ${AGENT_FORMATS.json.path} or ${AGENT_FORMATS.markdown.path}.`,
        ],
        [
          link("JSON Schema of every answer", `${origin}${SCHEMA_PATH}`),
          ": every JSON answer names it in schema and schemaUrl, and in a Link header (rel=describedby).",
        ],
      ],
    },
    { kind: "heading", level: 2, text: "Parameters" },
    {
      kind: "list",
      items: [
        [
          "q: an address, \"lat, lng\", or a Zillow / Redfin / Realtor.com / Trulia listing link (only the address in the link's own text is read; listing sites are never contacted). A Portland, Oregon, address is matched exactly in the city's own list; for any other, the first match is used and the others are listed; lookup.how and lookup.note say how sure the match is.",
        ],
        ["lat, lng: the spot, in decimal degrees (instead of q). n: a name for it."],
        [
          "d: the date, YYYY-MM-DD (default: today at the place). t: a time, HHMM, for what the sun is doing then.",
        ],
        [
          "m: y for a yard (default) or w for a window; h: height above the ground, metres; dir: the direction a window faces, degrees; fov: its field of view, degrees.",
        ],
        [
          `sections: any of ${REPORT_PARTS.join(", ")}, comma-separated (default: all). In the JSON each is a key of the same name, except ${keys}.`,
        ],
        [
          "caseText=0: leave out the city's own descriptions of code cases, for a shorter answer. days=1: year.dailySunMinutes in the JSON, the direct sun of each day of the year (needs the year section).",
        ],
        [
          "Nothing is corrected silently: a lat or lng out of range, a d that is not a date or a t that is not a time is answered with an error, not with a report for another place or day.",
        ],
      ],
    },
    { kind: "heading", level: 2, text: "What to know" },
    {
      kind: "list",
      items: [
        [
          "Times are 24-hour local times at the place; the report names the time zone and its UTC offset.",
          ` ${SUNRISE_CONVENTION}`,
        ],
        [
          "Sun hours are clear-sky estimates from mapped buildings (OpenStreetMap) and terrain: trees, fences and weather are not counted.",
        ],
        [
          "Property records and street trees cover the City of Portland only; elsewhere the report says so.",
        ],
        [
          "Every JSON answer has a status: ok (a report), help, ambiguous (pick a candidate), not_found, unavailable (try again later) or error, with a problem code (no_place, bad_place, bad_date, bad_time, bad_sections, rate_limited) and a message. Every section of a report has its own status: ok, not_requested, not_applicable (with a reason) or unavailable. A report with degraded: true lacks something that could not be loaded just now: ask again later.",
        ],
        [
          `An answer is always HTTP 200 with readable words, except when rate-limited: 429 with Retry-After, past ${RATE_LIMIT_PER_MINUTE} reports a minute from one client.`,
        ],
        [
          "The property records are the city's and county's public records, not an inspection or an appraisal.",
          "Whether a house was lived in by its owner or rented is read from signs (where the tax bill goes, exemptions, city cases and permits), each with its date. No public record proves it: pass it on as what the records suggest.",
        ],
      ],
    },
    { kind: "heading", level: 2, text: "Optional" },
    {
      kind: "list",
      items: [
        [link("The app itself", `${origin}/`), ": the same report, with the map."],
        [
          link("Indigenous sacred places", `${origin}/sacred-places.md`),
          ` (also ${origin}/sacred-places.json): the few that a government or a tribe's own government publicly calls sacred, drawn as a layer on the app's map. ${SACRED_NOTE} It is not part of any report: draw no conclusion about an address from it.`,
        ],
      ],
    },
  ];
}

/**
 * How an agent uses this site, written once: served as `/llms.txt`, as the
 * markdown answer to a request without a place, and as the home page's
 * server-rendered copy for clients that do not run JavaScript.
 */
import { AGENT_FORMATS, FORMAT_PARAM, agentLink } from "./agentAccess";
import type { Block } from "./document";
import { SITE_ORIGIN } from "./load";

export const EXAMPLE_ADDRESS = "2124 NE 36th Ave, Portland, OR";

export function guideBlocks(origin = SITE_ORIGIN): Block[] {
  const q = encodeURIComponent(EXAMPLE_ADDRESS).replace(/%20/g, "+");
  const md = `${origin}/api/report.md?q=${q}`;
  const json = `${origin}/api/report?q=${q}`;
  const byPoint = `${origin}/api/report.md?lat=45.53822&lng=-122.62575&d=2026-06-21`;
  const appLink = new URLSearchParams("lat=45.53822&lng=-122.62575&n=2124+NE+36th+Ave");
  const switchValues = (format: keyof typeof AGENT_FORMATS) =>
    AGENT_FORMATS[format].values.map((value) => `${FORMAT_PARAM}=${value}`).join(" or ");
  const link = (url: string) => ({ text: url, href: url });
  return [
    { kind: "heading", level: 1, text: "When Is Sun Home?" },
    {
      kind: "paragraph",
      parts: [
        "How many hours of direct sun a backyard, terrace or window gets on every day of the year, with the shade of nearby buildings and hills taken into account; and, in the City of Portland, what the city and county have on file for the house: the last sale, the county's values, the owner of record, permits and code cases, hazards, zoning, schools and street trees.",
      ],
    },
    { kind: "heading", level: 2, text: "For AI agents and scripts" },
    {
      kind: "paragraph",
      parts: [
        "Every report is one GET request, as markdown or JSON, from an address, a listing link, coordinates, or a link to this app:",
      ],
    },
    {
      kind: "list",
      items: [
        ["Markdown, from an address: ", link(md)],
        ["JSON, from an address: ", link(json)],
        ["From coordinates, for a given date: ", link(byPoint)],
        [
          `From ANY link to this app, add ${switchValues("json")} (JSON) or ${switchValues("markdown")} (markdown): `,
          link(agentLink(appLink, "json", origin)),
          ". No browser and no JavaScript are needed; the switch wins over a browser's own headers.",
        ],
        [
          `Or ask for the app link itself with the header Accept: ${AGENT_FORMATS.markdown.type} or ${AGENT_FORMATS.json.type}; or use the same query string on ${AGENT_FORMATS.json.path} or ${AGENT_FORMATS.markdown.path}.`,
        ],
      ],
    },
    { kind: "heading", level: 2, text: "Parameters" },
    {
      kind: "list",
      items: [
        [
          'q: an address, "lat, lng", or a Zillow / Redfin / Realtor.com / Trulia listing link (only the address in the link\'s own text is read; listing sites are never contacted). The first match is used, and the others are listed.',
        ],
        ["lat, lng: the spot, in degrees (instead of q). n: a name for it."],
        [
          "d: the date, YYYY-MM-DD (default: today at the place). t: a time, HHMM, for what the sun is doing then.",
        ],
        [
          "m: y for a yard (default) or w for a window; h: height above the ground, metres; dir: the direction a window faces, degrees; fov: its field of view, degrees.",
        ],
        [
          "sections: any of sun, today, sun-hours, year, skyline, property, trees, about, comma-separated (default: all).",
        ],
        [
          "caseText=1: include the city's own descriptions of code cases (left out by default: they can name people). days=1: daily sun minutes in the JSON.",
        ],
      ],
    },
    { kind: "heading", level: 2, text: "What to know" },
    {
      kind: "list",
      items: [
        [
          "Times are 24-hour local times at the place; the report names the time zone and its UTC offset.",
        ],
        [
          "Sun hours are clear-sky estimates from mapped buildings (OpenStreetMap) and terrain: trees, fences and weather are not counted.",
        ],
        [
          "Property records and street trees cover the City of Portland only; elsewhere the report says so.",
        ],
        [
          "Every part of the report has a status: ok, not_requested, not_applicable or unavailable (try again later). A request always answers 200 with a readable explanation, except when rate-limited (429).",
        ],
        [
          "The property records are the city's and county's public records, not an inspection or an appraisal.",
        ],
      ],
    },
    {
      kind: "paragraph",
      parts: ["The app itself: ", link(`${origin}/`)],
    },
  ];
}

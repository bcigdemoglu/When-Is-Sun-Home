/**
 * How an agent asks any link to the app for the report itself instead of the
 * app — written ONCE, and read by the routing (`next.config.ts`), the agent
 * guide (`/llms.txt`), the report's visible "for AI agents" links and the
 * tests. Every switch is a rewrite onto the same two routes (`/api/report`,
 * `/api/report.md`), which render the one `PlaceReport`: nothing here can
 * drift from the app, because nothing here computes anything.
 *
 * No imports: `next.config.ts` loads this file before the app's path aliases
 * exist.
 */

/** The query parameter, on any link to the app: `/?lat=…&lng=…&format=json`. */
export const FORMAT_PARAM = "format";

/** The JSON Schema of every answer, made from `ReportResponse` at build time (`scripts/report-schema.ts`). */
export const SCHEMA_PATH = "/schema/report.json";

/** Its headers: readable from any site (agents in a browser follow `schemaUrl`), typed as a schema. */
export function schemaHeaders(): { source: string; headers: { key: string; value: string }[] } {
  return {
    source: SCHEMA_PATH,
    headers: [
      { key: "Access-Control-Allow-Origin", value: "*" },
      { key: "Content-Type", value: "application/schema+json" },
      { key: "Cache-Control", value: "public, max-age=3600" },
    ],
  };
}

export const AGENT_FORMATS = {
  json: { values: ["json"], path: "/api/report", type: "application/json" },
  markdown: { values: ["md", "markdown"], path: "/api/report.md", type: "text/markdown" },
} as const;

export type AgentFormat = keyof typeof AGENT_FORMATS;

/** The value a link writes for a format (the first one each accepts). */
export function formatValue(format: AgentFormat): string {
  return AGENT_FORMATS[format].values[0];
}

/**
 * Did the explicit switch send this query to `format`'s route? The same exact
 * match as the rewrite's (one `format`, one of the accepted values, case and
 * all): anything else reached the route by its Accept header, if at all.
 */
export function switchedTo(params: URLSearchParams, format: AgentFormat): boolean {
  const given = params.getAll(FORMAT_PARAM);
  return given.length === 1 && AGENT_FORMATS[format].values.some((value) => value === given[0]);
}

/** A link to the app, asking for the report in `format`: the app's own query, plus the switch. */
export function agentLink(appQuery: URLSearchParams, format: AgentFormat, origin = ""): string {
  const params = new URLSearchParams(appQuery);
  params.delete(FORMAT_PARAM);
  params.set(FORMAT_PARAM, formatValue(format));
  return `${origin}/?${params.toString()}`;
}

interface Matcher {
  type: "header" | "query";
  key: string;
  value?: string;
}

export interface AgentRewrite {
  source: string;
  has: Matcher[];
  missing?: Matcher[];
  destination: string;
}

/**
 * The routing, in order (the first match wins): the explicit switch first —
 * it beats any header, a browser's included — then what the request accepts.
 * `via=accept` marks a header-negotiated answer, which shared caches must
 * not keep under the app's own URL (see `lib/report/http.ts`).
 */
export function agentRewrites(): AgentRewrite[] {
  const { json, markdown } = AGENT_FORMATS;
  return [
    {
      source: "/",
      has: [{ type: "query", key: FORMAT_PARAM, value: `(?:${json.values.join("|")})` }],
      destination: json.path,
    },
    {
      source: "/",
      has: [{ type: "query", key: FORMAT_PARAM, value: `(?:${markdown.values.join("|")})` }],
      destination: markdown.path,
    },
    {
      // Claude's fetcher, Cursor and others ask for markdown.
      source: "/",
      has: [{ type: "header", key: "accept", value: "(?<accept>.*text/markdown.*)" }],
      destination: `${markdown.path}?via=accept`,
    },
    {
      // A client that asks for JSON, and not for a page (a browser always does).
      source: "/",
      has: [{ type: "header", key: "accept", value: "(?<accept>.*application/json.*)" }],
      missing: [
        { type: "header", key: "rsc" },
        { type: "header", key: "accept", value: ".*text/html.*" },
      ],
      destination: `${json.path}?via=accept`,
    },
  ];
}

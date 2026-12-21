/**
 * Every answer `/api/report` (and any link to the app asked for JSON) can
 * give, as one envelope: each carries `schema`, `schemaUrl` and a `status`
 * from one vocabulary. The JSON Schema published at `SCHEMA_PATH` is made
 * from `ReportResponse` itself at build time (`scripts/report-schema.ts`),
 * so it cannot drift from what is sent.
 */
import type { REPORT_SCHEMA } from "./build";
import type { Lookup } from "./document";
import type { PlaceReport } from "./load";
import type { ReportPart, RequestProblem } from "./request";

/** Where the JSON keys of the report's sections are: `sections=sun-hours` is `sunHours`. */
export const SECTION_KEYS = {
  sun: "sun",
  today: "today",
  "sun-hours": "sunHours",
  year: "year",
  skyline: "skyline",
  property: "property",
  trees: "trees",
  about: "about",
} as const satisfies Record<ReportPart, keyof PlaceReport>;

/** Reports computed per client per minute, per server instance (cached answers do not count). */
export const RATE_LIMIT_PER_MINUTE = 20;

interface Envelope {
  schema: typeof REPORT_SCHEMA;
  schemaUrl: string;
  /** How to ask: the guide. */
  help: string;
}

/** A report for one place. With `q`, also how the place was found. */
export type ReportAnswer = PlaceReport & { lookup?: Lookup };

/** The link named no place: how to ask. */
export interface HelpAnswer extends Envelope {
  status: "help";
  message: string;
  /** The values `sections` takes. */
  sections: readonly ReportPart[];
  /** Each section's key in a report. */
  sectionKeys: Record<ReportPart, string>;
}

/** The address matched several places, none clearly: pick one. */
export interface AmbiguousAnswer extends Envelope {
  status: "ambiguous";
  message: string;
  query: string;
  /** Links to the report for each candidate. */
  candidates: { label: string; url: string }[];
  attribution: string;
}

/** The address matched nothing, or the address lookup is not answering. */
export interface LookupFailure extends Envelope {
  status: "not_found" | "unavailable";
  title: string;
  message: string;
  query: string;
}

/** The request cannot be answered as it is. */
export interface RequestError extends Envelope {
  status: "error";
  problem: RequestProblem["problem"] | "rate_limited";
  title: string;
  message: string;
  /** bad_sections: the values not understood. */
  unknown?: string[];
  /** bad_sections: the values `sections` takes. */
  validSections?: readonly ReportPart[];
  /** bad_date / bad_time: the value given. */
  given?: string;
  /** rate_limited: seconds to wait (also the Retry-After header). */
  retryAfterS?: number;
}

export type ReportResponse =
  ReportAnswer | HelpAnswer | AmbiguousAnswer | LookupFailure | RequestError;

/**
 * The JSON Schema of every answer of the agent report, made from the
 * TypeScript type `ReportResponse` (`src/lib/report/response.ts`) and its
 * doc comments: the code is the only description to keep up to date.
 */
import path from "node:path";
import { createGenerator } from "ts-json-schema-generator";

import { isRecord } from "../src/lib/guards";
import { REPORT_SCHEMA } from "../src/lib/report/build";
import { SCHEMA_PATH, SITE_ORIGIN } from "../src/lib/report/load";

const ROOT = path.resolve(__dirname, "..");

/**
 * `closed`: no object may have a property its type does not declare — how
 * the tests check what is sent. Published open, so that a field added later
 * (not a breaking change: `schema` is bumped only for one) does not fail a
 * client that validates.
 */
export function reportSchema({ closed = false } = {}): Record<string, unknown> {
  const generated = createGenerator({
    path: path.join(ROOT, "src/lib/report/response.ts"),
    tsconfig: path.join(ROOT, "tsconfig.json"),
    type: "ReportResponse",
    // `pnpm typecheck` checks the types; this only reads them.
    skipTypeCheck: true,
    expose: "export",
    jsDoc: "extended",
    additionalProperties: !closed,
  }).createSchema("ReportResponse");
  // Generic names ("Part<SunPart>") read as "SunSection" in the definitions and their references.
  const named: unknown = JSON.parse(
    JSON.stringify(generated)
      // Only whole names and references: never words in a description.
      .replace(/"Part<(\w+?)(?:Part)?>"/g, '"$1Section"')
      .replace(/\/Part%3C(\w+?)(?:Part)?%3E"/g, '/$1Section"'),
  );
  if (!isRecord(named)) throw new Error("The generated schema is not an object");
  return {
    ...named,
    $id: `${SITE_ORIGIN}${SCHEMA_PATH}`,
    title: `When Is Sun Home? report (${REPORT_SCHEMA})`,
    description:
      "Every answer of /api/report and of any link to the app asked for JSON. `status` says which kind: ok (a report), help, ambiguous, not_found, unavailable or error.",
  };
}

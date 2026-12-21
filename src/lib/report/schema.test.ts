/**
 * The published JSON Schema (`/schema/report.json`, made from
 * `ReportResponse` at build time) describes what is actually sent: real
 * answers — a whole Portland report, one outside Portland, one with nothing
 * reachable, and every kind of error — validate against it.
 */
import Ajv from "ajv";
import { describe, expect, it } from "vitest";

import { createFakeUpstream } from "../../../tests/upstream/fakeUpstream";
import { reportSchema } from "../../../scripts/reportSchema";
import { isRecord } from "@/lib/guards";

import { handleReportRequest, requestError } from "./http";
import { loadPlaceReport } from "./load";
import { isProblem, reportRequestFromParams, type RequestProblem } from "./request";

const NOW = new Date("2026-12-18T20:00:00Z");
// Closed: an answer with a field its type does not declare fails.
const validate = new Ajv({ allErrors: true, strict: false }).compile(
  reportSchema({ closed: true }),
);

function expectValid(answer: unknown) {
  validate(answer);
  expect(validate.errors ?? []).toEqual([]);
}

async function reportFor(query: string, fetchImpl = createFakeUpstream().fetch) {
  const request = reportRequestFromParams(new URLSearchParams(query), NOW);
  if (isProblem(request)) throw new Error(request.problem);
  // Through JSON, as it is sent.
  const report: unknown = JSON.parse(
    JSON.stringify(await loadPlaceReport(request, { fetchImpl, now: NOW })),
  );
  return report;
}

describe("the published schema", () => {
  it("describes a whole Portland report", async () => {
    expectValid(await reportFor("lat=45.53822&lng=-122.62575&n=2124+NE+36th+Ave&t=0930&days=1"));
  }, 60_000);

  it("describes a report outside Portland, and one with nothing reachable", async () => {
    expectValid(await reportFor("lat=47.62&lng=-122.35&sections=sun,property"));
    const down: typeof fetch = () => Promise.reject(new Error("offline"));
    expectValid(await reportFor("lat=45.53822&lng=-122.62575", down));
  }, 60_000);

  it("describes the guide and every request problem", async () => {
    const help: unknown = await (
      await handleReportRequest(new Request("https://x.test/api/report"), "json")
    ).json();
    expectValid(help);
    const problems: RequestProblem[] = [
      { problem: "no_place" },
      { problem: "bad_place" },
      { problem: "bad_date", given: "2026-13-45" },
      { problem: "bad_time", given: "2599" },
      { problem: "bad_sections", unknown: ["moon"] },
    ];
    for (const problem of problems) expectValid(JSON.parse(JSON.stringify(requestError(problem))));
  });

  it("leaves nothing open: no part of the schema accepts anything, and its names read", () => {
    const schema = reportSchema({ closed: true });
    const open: string[] = [];
    const walk = (node: unknown, at: string): void => {
      if (Array.isArray(node)) {
        node.forEach((item, index) => {
          walk(item, `${at}/${String(index)}`);
        });
      } else if (isRecord(node)) {
        if (Object.keys(node).length === 0) open.push(at);
        for (const [key, value] of Object.entries(node)) walk(value, `${at}/${key}`);
      }
    };
    walk(schema, "#");
    expect(open).toEqual([]);
    const definitions = isRecord(schema["definitions"]) ? Object.keys(schema["definitions"]) : [];
    expect(definitions).toContain("DayStateCode");
    expect(definitions.filter((name) => !/^\w+$/.test(name))).toEqual([]);
  });

  it("is published open to new fields, and checked closed", async () => {
    const published = new Ajv({ allErrors: true, strict: false }).compile(reportSchema());
    const report = await reportFor("lat=45.53822&lng=-122.62575&sections=sun");
    if (!isRecord(report)) throw new Error("Expected a JSON object");
    expect(validate(report)).toBe(true);
    expect(validate({ ...report, surprise: 1 })).toBe(false);
    expect(published({ ...report, surprise: 1 })).toBe(true);
  }, 60_000);
});

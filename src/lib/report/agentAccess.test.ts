/**
 * Drift guards for the agents' way in: the switches route onto routes that
 * exist, the guide documents every one of them, every part of the app's
 * report has its part in the agent report, and every setting a link carries
 * reaches the report's own links. Each fails the day the app changes and the
 * agent side was not told.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { REPORT_SECTIONS } from "@/components/report/sections";
import { DEFAULT_SETTINGS, mergeSettings, type Settings } from "@/state/schema";
import { searchParamsToSettings, settingsToSearchParams, URL_KEYS } from "@/state/urlCodec";

import { createFakeUpstream } from "../../../tests/upstream/fakeUpstream";
import { AGENT_FORMATS, agentLink, agentRewrites, FORMAT_PARAM } from "./agentAccess";
import { toMarkdown } from "./document";
import { guideBlocks } from "./guide";
import { agentNote } from "./agentNote";
import { loadPlaceReport, reportLinks, SITE_ORIGIN } from "./load";
import { requestOrigin } from "./page";
import {
  isProblem,
  REPORT_PARTS,
  reportQuery,
  reportRequestFromParams,
  URL_KEY_ROLE,
} from "./request";

const APP = path.resolve(__dirname, "../../app");
const NOW = new Date("2026-12-18T20:00:00Z");

describe("the routing", () => {
  it("sends every switch to a route that exists", () => {
    for (const rewrite of agentRewrites()) {
      const route = rewrite.destination.split("?")[0] ?? "";
      expect(fs.existsSync(path.join(APP, route, "route.ts")), route).toBe(true);
    }
  });

  it("tries the explicit switch before any header", () => {
    const kinds = agentRewrites().map((rewrite) => rewrite.has[0]?.type);
    expect(kinds.indexOf("header")).toBeGreaterThan(kinds.lastIndexOf("query"));
  });

  it("never answers a browser's own page request with JSON", () => {
    const json = agentRewrites().find((rewrite) =>
      rewrite.has.some(
        (m) => m.type === "header" && m.value?.includes("application/json") === true,
      ),
    );
    expect(json?.missing).toEqual(
      expect.arrayContaining([expect.objectContaining({ key: "accept", value: ".*text/html.*" })]),
    );
  });

  it("puts the switch on the app's own link, replacing any it had", () => {
    const query = new URLSearchParams("lat=1&lng=2&format=md");
    expect(agentLink(query, "json", "https://x")).toBe(
      `https://x/?lat=1&lng=2&${FORMAT_PARAM}=json`,
    );
  });
});

describe("the guide and the page", () => {
  it("document every switch", () => {
    const guide = toMarkdown(guideBlocks());
    for (const format of Object.values(AGENT_FORMATS)) {
      for (const value of format.values) expect(guide).toContain(`${FORMAT_PARAM}=${value}`);
      expect(guide).toContain(format.type);
    }
  });

  it("give every page, place or not, a way to the report", () => {
    const place = toMarkdown([
      agentNote(new URLSearchParams("lat=1&lng=2&format=json"), SITE_ORIGIN),
    ]);
    expect(place).toContain(`lat=1&lng=2&${FORMAT_PARAM}=json`);
    expect(place).toContain(`${FORMAT_PARAM}=md`);
    expect(toMarkdown([agentNote(new URLSearchParams(), SITE_ORIGIN)])).toContain("/llms.txt");
  });

  it("point back to the deployment the page was asked for", () => {
    const at = (init: Record<string, string>) => requestOrigin(new Headers(init));
    expect(at({ "x-forwarded-host": "preview.vercel.app", "x-forwarded-proto": "https" })).toBe(
      "https://preview.vercel.app",
    );
    expect(at({ host: "localhost:3100" })).toBe("http://localhost:3100");
    expect(at({ host: "evil.example/<script>" })).toBe(SITE_ORIGIN);
    expect(at({})).toBe(SITE_ORIGIN);
  });
});

describe("the agent report keeps up with the app", () => {
  it("has a part for every section of the app's report", async () => {
    const request = reportRequestFromParams(new URLSearchParams("lat=47.62&lng=-122.35"), NOW);
    if (isProblem(request)) throw new Error(request.problem);
    const report = await loadPlaceReport(request, {
      fetchImpl: createFakeUpstream().fetch,
      now: NOW,
    });
    const keyOf = (part: string) => part.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    for (const section of REPORT_SECTIONS) {
      expect(REPORT_PARTS, section.slug).toContain(section.slug);
      expect(Object.keys(report), section.slug).toContain(keyOf(section.slug));
    }
  });

  it("carries every report setting of a link into the report's own links", () => {
    // How to read each setting back: the compiler fails this table when the link format grows.
    const read: Record<keyof typeof URL_KEYS, (settings: Settings) => unknown> = {
      lat: (s) => s.place?.lat,
      lng: (s) => s.place?.lng,
      name: (s) => s.place?.name,
      date: (s) => s.date,
      time: (s) => s.minuteOfDay,
      mode: (s) => s.observer.mode,
      heightM: (s) => s.observer.heightM,
      facingDeg: (s) => s.observer.facingDeg,
      fovDeg: (s) => s.observer.fovDeg,
      buildings3d: (s) => s.layers.buildings3d,
      shadows: (s) => s.layers.shadows,
      trees: (s) => s.layers.trees,
    };
    // Nothing at its default, so that each setting is really written into the link.
    const settings: Settings = {
      ...DEFAULT_SETTINGS,
      place: { lat: 45.53822, lng: -122.62575, name: "Elm St" },
      date: "2026-06-21",
      minuteOfDay: 570,
      observer: { mode: "window", heightM: 4.5, facingDeg: 200, fovDeg: 120 },
    };
    const isUrlKey = (key: string): key is keyof typeof URL_KEYS => key in URL_KEYS;
    const reportKeys = Object.keys(URL_KEY_ROLE)
      .filter(isUrlKey)
      .filter((key) => URL_KEY_ROLE[key] === "report");
    // A setting left at its default is not written: the fixture must set every one.
    const written = settingsToSearchParams(settings);
    for (const key of reportKeys) expect(written.has(URL_KEYS[key]), key).toBe(true);
    // The query the app's own "for AI agents" links use (`useReportQuery`).
    const appQuery = reportQuery(settings);
    for (const key of reportKeys) expect(appQuery.has(URL_KEYS[key]), key).toBe(true);

    const request = reportRequestFromParams(appQuery, NOW);
    if (isProblem(request)) throw new Error(request.problem);
    const { app, json, markdown } = reportLinks(request.settings, request.place);
    for (const link of [app, json, markdown]) {
      const decoded = mergeSettings(
        DEFAULT_SETTINGS,
        searchParamsToSettings(new URL(link).searchParams),
      );
      for (const key of reportKeys) {
        expect(read[key](decoded), `${key} in ${link}`).toEqual(read[key](settings));
      }
    }
  });
});

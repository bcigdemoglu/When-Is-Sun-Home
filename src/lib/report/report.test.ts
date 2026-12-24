/** The report's pure edges: requests, plans, markdown, the HTTP rules, the upstream seam. */
import { describe, expect, it } from "vitest";

import { createFakeUpstream } from "../../../tests/upstream/fakeUpstream";
import { escapeMarkdown, toMarkdown } from "./document";
import {
  cacheControl,
  handleReportRequest,
  isNegotiated,
  overLimit,
  rateLimitPerMinute,
  secondsToLocalMidnight,
} from "./http";
import { isBrowserNavigation } from "./page";
import { ask, FAILED, NONE, runPlan, WAIT, type Plan } from "./plan";
import { isProblem, readParts, reportRequestFromParams } from "./request";
import { resolvePlaceQuery } from "./resolve";
import { routeUpstream, serverFetch, upstreamOrigin, UpstreamRefusedError } from "./serverFetch";

describe("reportRequestFromParams", () => {
  it("resolves a missing date to today AT THE PLACE, not on the server", () => {
    // 07:30 UTC on Dec 19 is still Dec 18 in Portland.
    const request = reportRequestFromParams(
      new URLSearchParams("lat=45.5&lng=-122.6"),
      new Date("2026-12-19T07:30:00Z"),
    );
    if (isProblem(request)) throw new Error("problem");
    expect(request).toMatchObject({
      date: "2026-12-18",
      dateImplied: true,
      minuteOfDay: null,
      timeZone: "America/Los_Angeles",
    });
  });

  it("reads the app's own link format, and leaves out what is not a setting", () => {
    const request = reportRequestFromParams(
      new URLSearchParams(
        "lat=45.538224&lng=-122.62575&n=Home&d=2026-06-21&t=0930&m=w&dir=200&s=junk&q=x",
      ),
      new Date("2026-12-18T20:00:00Z"),
    );
    if (isProblem(request)) throw new Error("problem");
    expect(request.minuteOfDay).toBe(570);
    expect(request.observer.mode).toBe("window");
    expect(request.settings.toString()).toBe(
      "lat=45.53822&lng=-122.62575&n=Home&d=2026-06-21&t=0930&m=w&dir=200",
    );
  });

  it("says what is wrong with a request", () => {
    const problemOf = (query: string) => {
      const read = reportRequestFromParams(
        new URLSearchParams(query),
        new Date("2026-12-18T20:00:00Z"),
      );
      return isProblem(read) ? read : null;
    };
    expect(problemOf("sections=sun")).toEqual({ problem: "no_place" });
    // Nothing is corrected silently: no report for the pole when the link said 999.
    for (const place of [
      "lat=abc&lng=1",
      "lat=999&lng=0",
      "lat=45&lng=181",
      "lat=45",
      "lat=&lng=1",
    ]) {
      expect(problemOf(place), place).toEqual({ problem: "bad_place" });
    }
    expect(problemOf("lat=-90&lng=-180")).toBeNull();
    expect(problemOf("lat=45&lng=1&d=2026-13-45")).toEqual({
      problem: "bad_date",
      given: "2026-13-45",
    });
    expect(problemOf("lat=45&lng=1&d=2026-02-29")).toEqual({
      problem: "bad_date",
      given: "2026-02-29",
    });
    expect(problemOf("lat=45&lng=1&t=2599")).toEqual({ problem: "bad_time", given: "2599" });
    expect(problemOf("lat=45&lng=1&d=2026-06-21&t=0930")).toBeNull();
    expect(problemOf("lat=45&lng=1&sections=moon")).toEqual({
      problem: "bad_sections",
      unknown: ["moon"],
    });
    expect(readParts("sun, Property")).toEqual(new Set(["sun", "property"]));
    expect(readParts("sun,moon")).toEqual({ unknown: ["moon"] });
    // The JSON's own keys name sections too.
    expect(readParts("sunHours,sun-hours")).toEqual(new Set(["sun-hours"]));
    expect(readParts(null)).toBeInstanceOf(Set);
  });
});

describe("runPlan", () => {
  interface S {
    a: number;
    b: number;
    c: number;
    d: number;
  }
  const plan: Plan<null, S> = [
    { id: "a", decide: () => ask(["a"], "https://x/a", () => 1) },
    {
      id: "b",
      decide: (_i, before) =>
        before.a?.state === "ready" ? ask(["b"], "https://x/b", () => 2) : WAIT,
    },
    { id: "c", decide: () => NONE },
    {
      id: "d",
      decide: (_i, before) =>
        before.b === undefined
          ? WAIT
          : before.b.state === "ready"
            ? ask(["d"], "https://x/fail", () => 4)
            : FAILED,
    },
  ];

  it("runs each step once the steps it reads have settled; a failure is the step's own", async () => {
    const asked: string[] = [];
    const states = await runPlan(
      plan,
      null,
      (url) => {
        asked.push(url);
        return url.endsWith("fail") ? Promise.reject(new Error("down")) : Promise.resolve({});
      },
      new AbortController().signal,
    );
    expect(states).toEqual({
      a: { state: "ready", value: 1 },
      b: { state: "ready", value: 2 },
      c: NONE,
      d: FAILED,
    });
    expect(asked).toEqual(["https://x/a", "https://x/b", "https://x/fail"]);
  });
});

describe("markdown", () => {
  it("shows another party's text as text: no links, tags or emphasis", () => {
    expect(escapeMarkdown("[click](http://evil) <img src=x> *bold* a|b")).toBe(
      "\\[click\\](http://evil) \\<img src=x\\> \\*bold\\* a\\|b",
    );
    expect(escapeMarkdown("# Heading")).toBe("\\# Heading");
    expect(escapeMarkdown("America/Los_Angeles")).toBe("America/Los_Angeles");
  });

  it("lays out every kind of block", () => {
    const text = toMarkdown([
      { kind: "heading", level: 2, text: "Title" },
      { kind: "quote", text: "In short." },
      { kind: "paragraph", parts: ["See ", { text: "this", href: "https://a.b/?x=1" }] },
      { kind: "paragraph", parts: [{ text: "odd", href: "https://a.b/x (1)" }] },
      { kind: "facts", rows: [["Label", ["value"]]] },
      { kind: "table", head: ["A", "B"], rows: [["1", "2"]] },
    ]);
    expect(text).toBe(
      "## Title\n\n> In short.\n\nSee [this](https://a.b/?x=1)\n\n[odd](<https://a.b/x (1)>)\n\n- **Label:** value\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n",
    );
  });
});

describe("the HTTP rules", () => {
  const request = { timeZone: "America/Los_Angeles", dateImplied: false };
  const fine = { degraded: false };
  const now = new Date("2026-12-18T20:00:00Z");

  it("keeps a report long only when it is whole and for a named date", () => {
    expect(cacheControl(fine, request, false, now)).toContain("s-maxage=86400");
    expect(cacheControl({ degraded: true }, request, false, now)).toBe(
      "public, max-age=0, s-maxage=60",
    );
    expect(cacheControl(fine, request, true, now)).toBe("private, no-store");
    // "Today" lasts until midnight at the place: 12:00 PST → 12 h.
    expect(cacheControl(fine, { ...request, dateImplied: true }, false, now)).toBe(
      "public, max-age=0, s-maxage=43200",
    );
    expect(secondsToLocalMidnight("America/Los_Angeles", new Date("2026-12-19T07:59:30Z"))).toBe(
      60,
    );
  });

  it("raises the limit only for the local test server, never on Vercel", () => {
    expect(rateLimitPerMinute({})).toBe(20);
    expect(rateLimitPerMinute({ REPORT_RATE_LIMIT: "1000" })).toBe(1000);
    expect(rateLimitPerMinute({ REPORT_RATE_LIMIT: "1000", VERCEL: "1" })).toBe(20);
    expect(rateLimitPerMinute({ REPORT_RATE_LIMIT: "lots" })).toBe(20);
  });

  it("limits reports per client per minute", () => {
    const at = 1_000_000;
    for (let i = 0; i < 20; i++) expect(overLimit("test-client", at)).toBe(false);
    expect(overLimit("test-client", at + 1)).toBe(true);
    expect(overLimit("test-client", at + 60_000)).toBe(false);
  });

  it("answers a client over the limit with 429 and Retry-After", async () => {
    const askForReport = () =>
      handleReportRequest(
        new Request("https://x.test/api/report.md?lat=1&lng=2&sections=moon", {
          headers: { "x-real-ip": "203.0.113.9" },
        }),
        "markdown",
      );
    for (let i = 0; i < 20; i++) expect((await askForReport()).status).toBe(200);
    const limited = await askForReport();
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("60");
  });

  it("keeps out of shared caches every answer the URL alone does not choose", () => {
    const negotiated = (link: string, format: "json" | "markdown") =>
      isNegotiated(new URL(link, "https://x.test"), format);
    // The URL's own switch: cached like the route.
    expect(negotiated("/?lat=1&lng=2&format=json", "json")).toBe(false);
    expect(negotiated("/?lat=1&lng=2&format=md", "markdown")).toBe(false);
    expect(negotiated("/?lat=1&lng=2&format=markdown", "markdown")).toBe(false);
    expect(negotiated("/api/report?lat=1&lng=2", "json")).toBe(false);
    // Reached by the Accept header: the same URL gives a browser the app.
    expect(negotiated("/?lat=1&lng=2", "json")).toBe(true);
    expect(negotiated("/?lat=1&lng=2&format=JSON", "json")).toBe(true);
    expect(negotiated("/?lat=1&lng=2&format=foo", "markdown")).toBe(true);
    expect(negotiated("/?lat=1&lng=2&format=json", "markdown")).toBe(true);
    expect(negotiated("/?lat=1&lng=2&format=json&format=md", "json")).toBe(true);
    expect(negotiated("/api/report.md?lat=1&lng=2&via=accept", "markdown")).toBe(true);
  });

  it("answers a request without a place with the guide, and a bad one with an explanation (200)", async () => {
    const help = await handleReportRequest(new Request("https://x.test/api/report.md"), "markdown");
    expect(help.status).toBe(200);
    expect(help.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(await help.text()).toContain("For AI agents and scripts");
    const bad = await handleReportRequest(
      new Request("https://x.test/api/report?lat=1&lng=2&sections=moon"),
      "json",
    );
    expect(bad.status).toBe(200);
    expect(bad.headers.get("x-robots-tag")).toBe("noindex, noarchive");
    expect(bad.headers.get("link")).toContain('rel="describedby"');
    expect(await bad.json()).toMatchObject({
      schema: "when-is-sun-home.report/2",
      status: "error",
      problem: "bad_sections",
      unknown: ["moon"],
    });
    // The words, then straight to how to ask: not the site's introduction.
    const badMd = await (
      await handleReportRequest(
        new Request("https://x.test/api/report.md?lat=999&lng=0"),
        "markdown",
      )
    ).text();
    expect(badMd).toMatch(/^# Not a place\n\n[^\n]+\n\n## For AI agents and scripts\n/);
    // A bad date is said before any address is looked up (nothing is fetched).
    const early = await handleReportRequest(
      new Request("https://x.test/api/report?q=Somewhere+far&d=2026-02-30"),
      "json",
    );
    expect(await early.json()).toMatchObject({ problem: "bad_date", given: "2026-02-30" });
    const pole = await handleReportRequest(
      new Request("https://x.test/api/report?lat=999&lng=0"),
      "json",
    );
    expect(await pole.json()).toMatchObject({ status: "error", problem: "bad_place" });
  });
});

describe("the page", () => {
  it("gives link previews no report", async () => {
    const { isLinkPreview } = await import("./page");
    expect(
      isLinkPreview(
        new Headers({ "user-agent": "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)" }),
      ),
    ).toBe(true);
    expect(isLinkPreview(new Headers({ "user-agent": "Claude-User/1.0" }))).toBe(false);
  });

  it("tells a browser opening the page from everyone else", () => {
    expect(
      isBrowserNavigation(
        new Headers({ "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" }),
      ),
    ).toBe(true);
    expect(isBrowserNavigation(new Headers({ rsc: "1" }))).toBe(true);
    expect(
      isBrowserNavigation(new Headers({ "user-agent": "Claude-User/1.0", accept: "text/html" })),
    ).toBe(false);
    expect(isBrowserNavigation(new Headers({ "user-agent": "curl/8" }))).toBe(false);
  });
});

describe("the upstream seam", () => {
  it("refuses any host the app does not read", async () => {
    await expect(
      serverFetch("https://nominatim.openstreetmap.org/search?q=x"),
    ).rejects.toBeInstanceOf(UpstreamRefusedError);
    await expect(serverFetch("https://www.zillow.com/homes/x")).rejects.toBeInstanceOf(
      UpstreamRefusedError,
    );
    await expect(serverFetch("http://www.portlandmaps.com/x")).rejects.toBeInstanceOf(
      UpstreamRefusedError,
    );
  });

  it("goes to the local mock only outside Vercel", () => {
    expect(upstreamOrigin({ SUN_UPSTREAM_ORIGIN: "http://localhost:3999/" })).toBe(
      "http://localhost:3999",
    );
    expect(
      upstreamOrigin({ SUN_UPSTREAM_ORIGIN: "http://localhost:3999", VERCEL: "1" }),
    ).toBeNull();
    expect(routeUpstream(new URL("https://tiles.openfreemap.org/planet?x=1"), "http://m")).toBe(
      "http://m/tiles.openfreemap.org/planet?x=1",
    );
  });
});

describe("resolvePlaceQuery", () => {
  it("takes coordinates as they are, and an address from the lookup", async () => {
    const upstream = createFakeUpstream();
    expect(await resolvePlaceQuery("45.5, -122.6", upstream.fetch)).toMatchObject({
      kind: "place",
      how: "coordinates",
    });
    const found = await resolvePlaceQuery("2124 NE 36th Ave", upstream.fetch);
    expect(found).toMatchObject({ kind: "place", how: "best_guess", place: { lat: 45.5382208 } });
    expect(upstream.asked.every((href) => new URL(href).host === "photon.komoot.io")).toBe(true);
  });

  it("finds a Portland house in the city's own list, with nobody else answering", async () => {
    const upstream = createFakeUpstream();
    const cityOnly: typeof fetch = (input, init) =>
      upstream.fetch(input, init).then((response) => {
        if (upstream.asked.at(-1)?.includes("photon") === true) throw new TypeError("fetch failed");
        return response;
      });
    for (const text of [
      "2124 NE 36th Ave, Portland",
      "2124 Northeast 36th Avenue, Portland, Oregon 97212, United States",
      "2124 ne 36th ave #B portland or 97212-1234",
      "2124 NE 36th Ave, 97212",
      "2124 NE 36th Ave, Unit B, Grant Park, Portland, OR 97212",
    ]) {
      expect(await resolvePlaceQuery(text, cityOnly), text).toMatchObject({
        kind: "place",
        how: "address_match",
        place: { lat: 45.5382, lng: -122.62571, name: "2124 NE 36th Ave, Portland, OR 97212" },
      });
    }
    expect(
      await resolvePlaceQuery(
        "https://www.zillow.com/homedetails/2124-NE-36th-Ave-Portland-OR-97212/1_zpid/",
        cityOnly,
      ),
    ).toMatchObject({ kind: "place", how: "listing_match" });
    expect(upstream.asked.every((href) => href.includes("/BDS_Address/"))).toBe(true);

    // The county and the city do not always agree on a ZIP: found, and said to differ.
    expect(await resolvePlaceQuery("2124 NE 36th Ave, Portland, OR 97211", cityOnly)).toMatchObject(
      { kind: "place", how: "zip_differs", place: { lat: 45.5382 } },
    );
    expect(
      await resolvePlaceQuery(
        "https://www.zillow.com/homedetails/2124-NE-36th-Ave-Portland-OR-97211/53916233_zpid/",
        cityOnly,
      ),
    ).toMatchObject({ kind: "place", how: "zip_differs" });

    // Another town's Portland, another ZIP, a house it does not know: the usual lookup.
    for (const text of [
      "2124 NE 36th Ave, Portland, ME 04101",
      "2124 NE 36th Ave, OR 97229",
      "2124 NE 36th Ave, OR 97211",
      "2124 NE 36th Ave, Portland, OR 97222",
      "2124 NE 36th Ave, Portland, OR 97229",
      "2124 NE 36th Ave, Hillsboro, Portland, OR 97229",
      "9 NE 36th Ave, Portland, OR",
      "02124 NE 36th Ave, Portland, OR 97212",
      "2124A NE 36th Ave, Portland, OR 97212",
      "2124 NE 36th Ave, Vancouver, WA near Portland",
      "2124 NE 36th Ave, Vancouver, WA 98661 to Portland",
      "2124 NE 36th Ave, Hillsboro, Portland, OR",
      "2124 NE 36th Ave, New Portland",
    ]) {
      expect((await resolvePlaceQuery(text, cityOnly)).kind, text).toBe("unavailable");
    }
  });

  it("never asks a listing site, and says when a link has no address", async () => {
    const upstream = createFakeUpstream();
    const result = await resolvePlaceQuery(
      "https://www.zillow.com/homedetails/123456_zpid/",
      upstream.fetch,
    );
    expect(result.kind).toBe("not-found");
    expect(upstream.asked).toEqual([]);
  });

  it("says when nothing is found or the lookup is down", async () => {
    expect((await resolvePlaceQuery("zzzz nowhere", createFakeUpstream().fetch)).kind).toBe(
      "not-found",
    );
    const down: typeof fetch = () => Promise.reject(new TypeError("fetch failed"));
    expect((await resolvePlaceQuery("2124 NE 36th Ave", down)).kind).toBe("unavailable");
  });
});

/**
 * What an AI agent or a script gets: the report as markdown, JSON or plain
 * HTML from the same links people share, the guide, and robots.txt. The
 * server's upstreams answer from fixtures here (`tests/upstream`), the same
 * ones the browser tests use: 2124 NE 36th Ave, Portland.
 */
import { z } from "zod";
import { expect, test } from "./fixtures";
import { isRecord } from "../../src/lib/guards";

/** The parts of the JSON report this file reads; the rest is not checked here. */
const PARTS = ["sun", "today", "sunHours", "year", "skyline", "property", "trees"] as const;
const PART = z.object({ status: z.string() });
const REPORT_SHAPE = z.object({
  schema: z.string(),
  place: z.object({ timeZone: z.string() }),
  sun: PART,
  today: PART,
  sunHours: PART,
  year: PART,
  skyline: PART,
  trees: PART,
  property: PART.extend({ glance: z.object({ owner: z.unknown() }) }),
});

const HOUSE = "lat=45.53822&lng=-122.62575&n=2124+NE+36th+Ave&d=2026-06-21";
const OWNER = "EXAMPLE HOLDINGS LLC";

test.describe("for agents", () => {
  test.beforeEach(async ({ request }) => {
    const probe = await request.get(`/api/report.md?${HOUSE}&sections=sun`);
    test.skip(
      probe.headers()["x-upstream"] !== "fixtures",
      "the server is not using the fake upstreams",
    );
  });

  test("the guide and robots.txt", async ({ request }) => {
    const guide = await request.get("/llms.txt");
    expect(guide.status()).toBe(200);
    expect(guide.headers()["content-type"]).toContain("text/markdown");
    expect(await guide.text()).toContain("/api/report.md?q=");
    const robots = await (await request.get("/robots.txt")).text();
    expect(robots).toMatch(/User-Agent: GPTBot[\s\S]*Disallow: \/api\//);
  });

  test("markdown from an address: sun, property records and trees in one answer", async ({
    request,
  }) => {
    const response = await request.get(
      `/api/report.md?q=${encodeURIComponent("2124 NE 36th Ave, Portland")}&d=2026-06-21`,
    );
    expect(response.status()).toBe(200);
    expect(response.headers()["x-robots-tag"]).toBe("noindex, noarchive");
    const text = await response.text();
    // The county's address of the lot leads; that it was the lookup's first match is said first.
    expect(text).toMatch(/^# 2124 NE 36th Ave: when is the sun home\?/);
    expect(text).toContain("this report is for the first match");
    expect(text).toMatch(/h of direct sun on an average day/);
    expect(text).toContain("## Property records");
    expect(text).toContain(OWNER);
    expect(text).toContain("### Worth asking about");
    expect(text).toContain("## Trees (never part of the sun hours)");
    expect(text).toContain("© OpenStreetMap contributors");
  });

  test("a link to the app answers in markdown when asked for it, and is not kept by caches", async ({
    request,
  }) => {
    const response = await request.get(`/?${HOUSE}`, {
      headers: { accept: "text/markdown, text/html, */*" },
    });
    expect(response.headers()["content-type"]).toContain("text/markdown");
    expect(response.headers()["cache-control"]).toBe("private, no-store");
    expect(await response.text()).toContain("# 2124 NE 36th Ave: when is the sun home?");
  });

  test("JSON with a status for every part", async ({ request }) => {
    const report = REPORT_SHAPE.parse(await (await request.get(`/api/report?${HOUSE}`)).json());
    expect(report.schema).toBe("when-is-sun-home.report/1");
    expect(report.place.timeZone).toBe("America/Los_Angeles");
    for (const part of PARTS) {
      expect(report[part].status, part).toBe("ok");
    }
    expect(report.property.glance.owner).toBe(OWNER);
  });

  test("the page itself, fetched without a browser, holds the report as text, without the owner", async ({
    request,
  }) => {
    const html = await (
      await request.get(`/?${HOUSE}`, { headers: { "user-agent": "Claude-User/1.0" } })
    ).text();
    expect(html).toContain('id="reading-copy"');
    expect(html).toContain("2124 NE 36th Ave: when is the sun home?");
    expect(html).toContain("Property records");
    expect(html).not.toContain(OWNER);
  });

  test("a browser opening the page gets the app alone", async ({ page }) => {
    await page.goto(`/?${HOUSE}`);
    await expect(page.locator("#reading-copy")).toHaveCount(0);
  });

  test("?format=json on the app's own link is the report, whatever headers come with it", async ({
    request,
  }) => {
    const BROWSER = {
      "user-agent": "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "sec-fetch-mode": "navigate",
      "sec-fetch-dest": "document",
    };
    const viaSwitch = await request.get(`/?${HOUSE}&format=json`, { headers: BROWSER });
    expect(viaSwitch.headers()["content-type"]).toContain("application/json");
    expect(viaSwitch.headers()["cache-control"]).toBe("private, no-store");
    const viaAccept = await request.get(`/?${HOUSE}`, { headers: { accept: "application/json" } });
    expect(viaAccept.headers()["content-type"]).toContain("application/json");
    const viaApi = await request.get(`/api/report?${HOUSE}`);
    // One report, three ways in: identical but for the moment it was made.
    const body = async (response: typeof viaApi) => {
      const parsed: unknown = await response.json();
      if (!isRecord(parsed)) throw new Error("Expected a JSON object");
      const { generatedAt: _generatedAt, ...rest } = parsed;
      return rest;
    };
    const api = await body(viaApi);
    expect(await body(viaSwitch)).toEqual(api);
    expect(await body(viaAccept)).toEqual(api);

    const markdown = await request.get(`/?${HOUSE}&format=md`, { headers: BROWSER });
    expect(markdown.headers()["content-type"]).toContain("text/markdown");
    expect(await markdown.text()).toContain("# 2124 NE 36th Ave: when is the sun home?");
  });

  test("a browser's own page request never gets JSON, and every page says where the report is", async ({
    request,
  }) => {
    const html = await request.get(`/?${HOUSE}`, {
      headers: { accept: "text/html,application/json;q=0.9", "sec-fetch-mode": "navigate" },
    });
    expect(html.headers()["content-type"]).toContain("text/html");
    const text = await html.text();
    expect(text).toContain("For AI agents");
    expect(text).toContain("format=json");
    expect(text).toContain("/llms.txt");
  });

  test("the report in the app links to its machine-readable twins", async ({ app, page }) => {
    await app.openPlace(HOUSE);
    const links = page.locator("[data-agent-links] a");
    await expect(links.first()).toHaveAttribute("href", /format=json/);
    await expect(links.nth(1)).toHaveAttribute("href", /format=md/);
  });
});

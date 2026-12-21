/**
 * What an AI agent or a script gets: the report as markdown, JSON or plain
 * HTML from the same links people share, the guide, and robots.txt. The
 * server's upstreams answer from fixtures here (`tests/upstream`), the same
 * ones the browser tests use: 2124 NE 36th Ave, Portland.
 */
import { z } from "zod";
import { expect, test } from "./fixtures";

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
});

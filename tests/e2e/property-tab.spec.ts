/**
 * The report's Property tab: what the City of Portland and the county have
 * on file for a pinned house — the sale, values and owner of record, every
 * permit and code case, the major systems, zoning and hazards — with links
 * out to Zillow and PortlandMaps. Never part of the sun hours.
 *
 * The city's services are mocked (`mockPropertyRecords`, real answers taken
 * at 2124 NE 36th Ave, with a made-up owner); any request to a host the mocks
 * do not know fails the test (see `fixtures.ts`).
 */
import type { Page } from "@playwright/test";
import { FIXTURE_QUERY, expect, test } from "./fixtures";
import { CITY_PROPERTY_URLS, watchPropertySectionRequests } from "./helpers/mockMapData";

/** 2124 NE 36th Ave, Portland: the test house. */
const HOUSE = "lat=45.53822&lng=-122.62575&n=2124+NE+36th+Ave&d=2026-06-21&t=1500";

const part = (page: Page, name: string) =>
  page.locator("#report-property").getByRole("region", { name, exact: true });

test.describe("Property tab", () => {
  test.beforeEach(({ mocks }) => {
    mocks.photon.noAddresses();
  });

  test("tells a buyer what the record shows, and links to the listing and PortlandMaps", async ({
    app,
    report,
    page,
    isPhone,
  }) => {
    const asked = watchPropertySectionRequests(page);
    await app.openPlace(HOUSE);
    if (isPhone) await app.moveSheetTo("full");
    const figure = (await app.summaryFigure.textContent()) ?? "";

    // The pin view links out at once, for free: no request is made for a link.
    const pinLinks = page.getByRole("navigation", { name: "Open this place elsewhere" }).first();
    const google = pinLinks.getByRole("link", { name: "Open on Google Maps" });
    await expect(google).toBeInViewport();
    await expect(google).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=45.53822%2C-122.62575",
    );
    await expect(google).toHaveAttribute("target", "_blank");
    await expect(pinLinks.getByRole("link", { name: "Open on Zillow" })).toBeInViewport();
    // Lazy: nothing is asked of the city until the tab is opened.
    await page.waitForTimeout(800);
    expect(asked, "requests before the Property tab was opened").toEqual([]);

    await report.press(report.tab("Property"));
    await expect(
      report.property.getByRole("heading", { level: 2, name: "Property" }),
    ).toBeInViewport();
    await expect.poll(() => asked.length).toBeGreaterThan(0);

    await expect(report.property.getByRole("heading", { level: 3 })).toHaveText([
      "At a glance",
      "Lived in or rented",
      "Worth asking about",
      "Work on record",
      "Complaints and code cases",
      "Compare with the listing",
      "Major systems, last permit",
      "Street, zoning, hazards and schools",
    ]);

    // Links out, in a new tab: the listing site is only linked, never asked.
    const zillow = report.property.getByRole("link", { name: /Open on Zillow/ });
    await expect(zillow).toHaveAttribute(
      "href",
      "https://www.zillow.com/homes/2124-NE-36th-Ave-Portland-OR-97212_rb/",
      { timeout: 15_000 },
    );
    await expect(zillow).toHaveAttribute("target", "_blank");
    await expect(
      report.property.getByRole("link", { name: /Open on PortlandMaps/ }),
    ).toHaveAttribute("href", "https://www.portlandmaps.com/detail/property/R291657_did/");
    await expect(report.property).toContainText(
      "2124 NE 36th Ave · Lot 1N1E25DB 1900 · R291657 · U S Grant Add, Lot 19",
    );

    // What to ask about: the furnace's oil past, and no seismic retrofit for a 1926 house.
    const ask = part(page, "Worth asking about");
    await expect(ask).toContainText("Oil heat in the history");
    await expect(ask).toContainText("Replace oil fired furnace");
    await expect(ask).toContainText("No seismic retrofit on file");
    await expect(ask).toContainText("Built 1926");

    // The sale, the county's values and the owner of record.
    const sale = part(page, "At a glance");
    await expect(sale).toContainText("no sale on file");
    await expect(sale).toContainText("$691,520");
    await expect(sale).toContainText("county value, Jan 1, 2025");
    await expect(sale).toContainText(
      "Owner of record: EXAMPLE HOLDINGS LLC (a company or organization)",
    );
    await expect(
      sale.getByRole("link", { name: "search its name in Oregon's business registry" }),
    ).toHaveAttribute("href", "https://sos.oregon.gov/business/Pages/find.aspx");
    await expect(sale.getByRole("table")).toContainText("2023$355,000$353,220$708,220");

    // Who owned it and who lived there: the tax bill's address, the owner, what to ask.
    const lived = part(page, "Lived in or rented");
    await expect(lived).toContainText("The records suggest the owner does not live here.");
    await expect(lived).toContainText("100 Example Plaza Ste 5, Seattle, WA 98101");
    await expect(lived).toContainText("EXAMPLE HOLDINGS LLC: since May 29, 2015");
    await expect(lived).toContainText(
      "2025, 2026: owner likely living elsewhere (tax bill sent elsewhere).",
    );
    await expect(lived).toContainText(
      "The tax bills of 3 other houses in the region go to that address too.",
    );
    await expect(lived).toContainText("this owner’s deed is document 2015063384");
    await expect(lived).toContainText("To know for certain, ask the seller");
    await expect(sale).toContainText("not an appraisal or a sale estimate");
    await sale.getByLabel("Asking price, from the listing").fill("850000");
    await expect(sale).toContainText(
      "No sale price on file to compare with · $522/sq ft on the county's area",
    );

    // Side by side with the listing.
    const compare = part(page, "Compare with the listing");
    await expect(compare).toContainText("1,629 sq ft");
    await expect(compare).toContainText("4,950 sq ft (0.11 acres)");
    await expect(compare).toContainText("House, 1 story, 1 unit");
    await expect(compare).toContainText("Beds and baths");

    // Every permit, each with its own PortlandMaps page; tree permits folded away.
    const work = part(page, "Work on record");
    await expect(work).toContainText("200A service - for 100A panel replacement");
    await expect(work.getByRole("link", { name: /2003-150530-000-00-ET/ })).toHaveAttribute(
      "href",
      /^https:\/\/www\.portlandmaps\.com\/detail\/permit\/\d+_did\/$/,
    );
    await expect(work).toContainText(/Also \d+ tree permits \(see Trees\)/);
    await expect(part(page, "Complaints and code cases")).toContainText(
      "None on file for this lot.",
    );

    const systems = part(page, "Major systems, last permit");
    await expect(systems).toContainText(/2003 \(\d+ yrs ago\) · Mechanical · Final/);
    await expect(systems).toContainText("Replace oil fired furnace");
    await expect(systems).toContainText("Re-roofing a house rarely needs a permit here");

    const ground = part(page, "Street, zoning, hazards and schools");
    await expect(ground).toContainText("R5 · Residential 5,000");
    await expect(ground).toContainText("FEMA zone X: minimal flood hazard");
    await expect(ground).toContainText("Not in a mapped landslide hazard area");
    await expect(ground).toContainText("Beverly Cleary (K-8) · Grant High School");
    await expect(ground).toContainText("Grant Park");
    await expect(ground).toContainText("Asphalt, condition 43/100 (2020), maintained by the city");
    await expect(ground).toContainText("None on record");
    await expect(ground).toContainText("Not on a mapped past landslide");

    await expect(report.property).toContainText(
      "not an inspection, an appraisal or a title report",
    );

    // Only the city was asked; never a listing site, never an Esri host; the sun numbers did not move.
    expect(asked.every((url) => CITY_PROPERTY_URLS.some((pattern) => pattern.test(url)))).toBe(
      true,
    );
    expect(asked.some((url) => /zillow|redfin|arcgis\.com|arcgisonline/.test(url))).toBe(false);
    await expect(app.summaryFigure).toHaveText(figure);
  });

  test("outside Portland it says where records exist, and asks nothing", async ({
    app,
    report,
    page,
    isPhone,
  }) => {
    const asked = watchPropertySectionRequests(page);
    await app.openPlace(FIXTURE_QUERY);
    if (isPhone) await app.moveSheetTo("full");
    await report.press(report.tab("Property"));
    await expect(report.property).toContainText("cover Portland addresses only");
    await expect(report.property.getByRole("heading", { level: 3 })).toHaveCount(0);
    await page.waitForTimeout(800);
    expect(asked).toEqual([]);
  });

  test("a failing server is a quiet line with a way to try again", async ({
    app,
    report,
    mocks,
    page,
    isPhone,
  }) => {
    mocks.trees.fail();
    await app.openPlace(HOUSE);
    if (isPhone) await app.moveSheetTo("full");
    const figure = (await app.summaryFigure.textContent()) ?? "";
    await report.press(report.tab("Property"));

    await expect(report.property).toContainText("Couldn’t load the city's records.", {
      timeout: 25_000,
    });
    await expect(page.getByRole("alert").filter({ hasText: /\S/ })).toHaveCount(0);
    await expect(app.summaryFigure).toHaveText(figure);

    mocks.trees.recover();
    await report.press(report.property.getByRole("button", { name: "Try again" }));
    await expect(part(page, "At a glance")).toContainText("$691,520", { timeout: 15_000 });
    await expect(part(page, "Work on record")).toContainText("Replace oil fired furnace", {
      timeout: 15_000,
    });
  });
});

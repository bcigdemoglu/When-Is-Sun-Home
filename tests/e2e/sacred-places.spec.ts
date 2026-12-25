/**
 * The "Indigenous sacred places" layer: a short official list, marked on the
 * map when a person switches it on. What matters: it is off until asked for,
 * it always says what an empty map does not mean, and it never touches the
 * pin, the link or the sun hours.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const PORTLAND = "lat=45.5385&lng=-122.6265&d=2026-06-21&t=1500";
const NOTE =
  "Many sacred places are deliberately not made public. An empty map does not mean there are none.";
const legend = (page: Page) => page.getByRole("group", { name: "Indigenous sacred places" });

test.describe("Indigenous sacred places", () => {
  test("switch, list, place, map and back, with the pin and the answer unmoved", async ({
    app,
    viewpoint,
    page,
  }) => {
    await app.openPlace(PORTLAND);
    const hero = (await app.heroFigure.textContent()) ?? "";
    // The app completes its link with the place's name and state.
    await expect(page).toHaveURL(/[?&]n=.*&s=/);
    const link = page.url();
    const pin = page.getByRole("button", { name: /^Pin\. Drag it/ });
    const tilt = page.getByRole("button", { name: /Switch to flat 2D/ });
    await expect(tilt).toBeVisible();
    await expect(legend(page)).toHaveCount(0);

    await viewpoint.open();
    const toggle = viewpoint.panel.getByRole("switch", { name: /^Indigenous sacred places/ });
    await expect(toggle).not.toBeChecked();
    await expect(toggle).toHaveAccessibleName(`Indigenous sacred places ${NOTE}`);
    await viewpoint.press(viewpoint.panel.getByText("Indigenous sacred places"));
    await expect(toggle).toBeChecked();
    await viewpoint.close();

    // Nothing is near this pin, and the map says what that does not mean.
    await expect(legend(page)).toContainText(NOTE);
    await legend(page)
      .getByRole("button", { name: /^See all \d+ Indigenous sacred places$/ })
      .click();
    const dialog = page.getByRole("dialog", { name: "Indigenous sacred places" });
    await expect(dialog).toContainText(NOTE);
    await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
    const entry = dialog.getByRole("listitem").nth(5).getByRole("button");
    await entry.click();

    // One place: whose it is, the official words, who published them.
    const place = page.getByRole("dialog");
    await expect(place).toContainText("Sacred to: ");
    await expect(place.locator("blockquote")).not.toBeEmpty();
    await expect(place.getByRole("link").first()).toHaveAttribute("href", /^https:\/\//);
    const heading = place.getByRole("heading", { level: 2 });
    const name = (await heading.textContent()) ?? "";

    // The focus stays in the dialog as its content changes, and the list goes on from the place.
    await expect(heading).toBeFocused();
    await place.getByRole("button", { name: "All places" }).click();
    await expect(entry).toBeFocused();
    await entry.click();
    await place.getByRole("button", { name: "Show on map" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Its mark opens it again, and a press on it does not move the pin.
    const mark = page.getByRole("button", { name, exact: true });
    await expect(mark).toBeInViewport({ timeout: 15_000 });
    await expect(pin).not.toBeInViewport();
    await expect(page.getByLabel("Map marker")).toHaveCount(0);
    await mark.click();
    await expect(page.getByRole("dialog", { name })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await legend(page).getByRole("button", { name: "Back to the pin" }).click();
    await expect(legend(page).getByRole("button", { name: "Back to the pin" })).toHaveCount(0);
    await expect(legend(page).getByRole("button", { name: /^See all/ })).toBeFocused();
    await expect(pin).toBeInViewport({ timeout: 15_000 });
    await expect(tilt, "the 3D view that was left comes back").toBeVisible();
    expect(page.url(), "a link to a house says nothing about sacred places").toBe(link);
    await expect(app.heroFigure).toHaveText(hero);

    // Remembered in this browser only.
    await page.reload();
    await expect(legend(page)).toBeVisible({ timeout: 15_000 });
  });

  test("“Drive there” leads to where the public arrives, and is not offered for private land", async ({
    app,
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem("sun-home:map-sacred-places:v1", "1");
    });
    await app.openPlace(PORTLAND);
    await legend(page)
      .getByRole("button", { name: /^See all/ })
      .click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: /^Elizabeth Caruthers Park/ }).click();
    await expect(dialog).toContainText("By car you arrive at: ");
    const drive = dialog.getByRole("link", { name: /^Drive there: directions to .* Google Maps$/ });
    await expect(drive).toHaveAttribute(
      "href",
      /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=45\.\d+%2C-122\.\d+&travelmode=driving$/,
    );
    await expect(drive).toHaveAttribute("target", "_blank");

    // A long entry: the button is in reach at once, and points to what to read first.
    await dialog.getByRole("button", { name: "All places" }).click();
    await dialog.getByRole("button", { name: /^Mount Rainier/ }).click();
    await expect(drive).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByText("Read “Before you go” above first.")).toBeInViewport();
    await expect(dialog.getByText("Before you go:").first()).toBeAttached();

    await dialog.getByRole("button", { name: "All places" }).click();
    await dialog.getByRole("button", { name: /Spirit Mountain/ }).click();
    await expect(dialog).toContainText("This is private land, so we give no directions.");
    await expect(dialog.getByRole("link", { name: /^Drive there/ })).toHaveCount(0);
  });

  test("if its code does not load, the map stays", async ({ app, viewpoint, page, errorGuard }) => {
    errorGuard.allow(/Failed to load|ChunkLoadError|Loading chunk|failed to load|net::ERR_FAILED/i);
    let blocked = 0;
    await page.route(/_next\/static\/chunks\//, async (route) => {
      const answer = await route.fetch();
      if (!(await answer.text()).includes("mount-st-helens"))
        return route.fulfill({ response: answer });
      blocked += 1;
      return route.abort();
    });
    await app.openPlace(PORTLAND);
    expect(blocked, "nothing of it is asked for while it is off").toBe(0);
    await viewpoint.open();
    await viewpoint.press(viewpoint.panel.getByText("Indigenous sacred places"));
    await expect(page.getByText("The sacred places couldn’t be loaded.")).toBeVisible();
    await viewpoint.close();
    expect(blocked).toBeGreaterThan(0);
    await expect(page.getByRole("button", { name: /^Pin\. Drag it/ })).toBeVisible();
    await expect(page.getByText("The map can’t be shown")).toHaveCount(0);
  });

  test("its box stands under the trees', clear of the credits, on the smallest phone", async ({
    app,
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, "a wide screen has the room");
    await page.setViewportSize({ width: 360, height: 740 });
    await page.addInitScript(() => {
      localStorage.setItem("sun-home:map-sacred-places:v1", "1");
    });
    await app.openPlace(`${PORTLAND}&tr=1`);
    await legend(page)
      .getByRole("button", { name: /^See all/ })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Willamette Falls/ })
      .click();
    await page.getByRole("button", { name: "Show on map" }).click();
    await expect(legend(page).getByRole("button", { name: "Back to the pin" })).toBeVisible();
    await expect(page.locator(".tree-legend")).toBeVisible();
    const bottom = await legend(page).evaluate((box) => box.getBoundingClientRect().bottom);
    const credits = await page
      .locator(".maplibregl-ctrl-attrib")
      .evaluate((box) => box.getBoundingClientRect().top);
    expect(bottom).toBeLessThanOrEqual(credits);
  });

  test("agents can read the same list, as markdown and JSON", async ({ request }) => {
    const markdown = await (await request.get("/sacred-places.md")).text();
    expect(markdown).toContain(NOTE);
    const list: unknown = await (await request.get("/sacred-places.json")).json();
    expect(list).toMatchObject({ note: NOTE });
    expect(await (await request.get("/llms.txt")).text()).toContain("/sacred-places.md");
  });
});

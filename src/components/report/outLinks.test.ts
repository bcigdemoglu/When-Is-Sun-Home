import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parsePropertyRecords } from "@/lib/property/portland";
import type { Place } from "@/lib/types";
import { outLinks } from "./propertyView";

const HOUSE = { lat: 45.53822, lng: -122.62575 };
const hrefs = (place: Place) =>
  Object.fromEntries(outLinks(place, null).map(({ site, href }) => [site, href]));

describe("the links out of a pin, before any record is loaded", () => {
  it("opens any pin in Google Maps, at its exact spot, named or not, anywhere", () => {
    expect(hrefs(HOUSE)).toEqual({
      "Google Maps": "https://www.google.com/maps/search/?api=1&query=45.53822%2C-122.62575",
    });
    expect(hrefs({ lat: -33.8567844, lng: 151.213108, name: "Sydney Opera House" })).toEqual({
      "Google Maps": "https://www.google.com/maps/search/?api=1&query=-33.85678%2C151.21311",
    });
  });

  it("adds Zillow and PortlandMaps for a dropped pin's Portland address", () => {
    const links = {
      "Google Maps": "https://www.google.com/maps/search/?api=1&query=45.53822%2C-122.62575",
      Zillow: "https://www.zillow.com/homes/2124-Northeast-36th-Avenue-Portland-OR_rb/",
      PortlandMaps: "https://www.portlandmaps.com/search/?query=2124+Northeast+36th+Avenue",
    };
    // As the pin's own lookup names it, and as a search result does.
    expect(hrefs({ ...HOUSE, name: "2124 Northeast 36th Avenue, Portland" })).toEqual(links);
    expect(
      hrefs({ ...HOUSE, name: "2124 Northeast 36th Avenue, Portland, Oregon, United States" }),
    ).toEqual(links);
  });

  it("never sends another city's address to PortlandMaps", () => {
    const vancouver = { lat: 45.6387, lng: -122.6615, name: "1000 Main Street, Vancouver" };
    const maine = { lat: 43.6591, lng: -70.2568, name: "100 Congress Street, Portland" };
    // The city is not said: it could be any in the box around Portland.
    const unsaid = { ...HOUSE, name: "2124 NE 36th Ave" };
    for (const place of [vancouver, maine, unsaid]) {
      expect(Object.keys(hrefs(place)), place.name).toEqual(["Google Maps", "Zillow"]);
    }
    expect(hrefs(maine)["Zillow"]).toBe(
      "https://www.zillow.com/homes/100-Congress-Street-Portland_rb/",
    );
  });

  it("offers Zillow only for an address in the United States", () => {
    expect(
      Object.keys(hrefs({ lat: 48.8566, lng: 2.3522, name: "12 Rue de Rivoli, Paris" })),
    ).toEqual(["Google Maps"]);
    expect(Object.keys(hrefs({ ...HOUSE, name: "Laurelhurst Park, Portland" }))).toEqual([
      "Google Maps",
    ]);
  });

  it("keeps the Zillow link when the county has no address for the lot", () => {
    const file = path.join(__dirname, "../../../tests/e2e/fixtures/property/taxlot.json");
    const answer: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    const [record] = parsePropertyRecords(answer);
    if (record === undefined) throw new Error("The fixture has no record");
    const links = outLinks(
      { ...HOUSE, name: "2124 Northeast 36th Avenue, Portland" },
      { ...record, address: null, siteAddress: "" },
    );
    expect(links.map(({ site }) => site)).toEqual(["Google Maps", "Zillow", "PortlandMaps"]);
  });
});

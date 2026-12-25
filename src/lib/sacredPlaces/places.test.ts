import { describe, expect, it } from "vitest";
import { toMarkdown } from "@/lib/report/document";
import { SACRED_PLACES } from "./places";
import { byState, SACRED_NOTE, sacredPlacesDocument, sacredTitle } from "./words";

/**
 * The only hosts words and locations may come from, each a government's own
 * (a tribe's may end in .org or .com, so an ending proves nothing).
 */
const OFFICIAL_HOSTS = new Set([
  // Tribal governments
  "snoqualmietribe.us",
  "warmsprings-nsn.gov",
  "www.grandronde.org",
  "www.nisqually-nsn.gov",
  "www.yakama.com",
  // The United States
  "carto.nationalmap.gov",
  "npgallery.nps.gov",
  "parkplanning.nps.gov",
  "pubs.usgs.gov",
  "www.achp.gov",
  "www.blm.gov",
  "www.govinfo.gov",
  "www.nps.gov",
  // States
  "apps.oregonlegislature.gov",
  "dlnr.hawaii.gov",
  "files.dnr.state.mn.us",
  "gfp.sd.gov",
  "www.oregon.gov",
  "www.parks.ca.gov",
  // Counties and cities
  "data.seattle.gov",
  "dochub.clackamas.us",
  "www.clackamas.us",
  "www.corvallisoregon.gov",
  "www.portland.gov",
  "www.seattle.gov",
]);

const host = (url: string) => {
  const { protocol, hostname } = new URL(url);
  expect(protocol, url).toBe("https:");
  return hostname;
};
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (date: string) =>
  ISO_DAY.test(date) && new Date(`${date}T00:00:00Z`).toISOString().startsWith(date);

describe("the sacred places", () => {
  it.each(SACRED_PLACES.map((place) => [place.name, place] as const))(
    "%s: official, dated and complete",
    (_, place) => {
      const { quotes, location, visiting } = place;
      const urls = [...quotes.map(({ url }) => url), location.source];
      if (visiting) urls.push(visiting.url);
      for (const url of urls) expect(OFFICIAL_HOSTS, url).toContain(host(url));

      expect(quotes.length).toBeGreaterThan(0);
      for (const { text, published, checked, publisher, title } of quotes) {
        expect(isDay(checked)).toBe(true);
        if (published !== null) {
          expect(/^\d{4}$/.test(published) || isDay(published)).toBe(true);
          expect(published <= checked).toBe(true);
        }
        expect(publisher).not.toBe("");
        expect(title).not.toBe("");
        expect(text.length).toBeLessThan(400);
      }
      // The words themselves must say it: "important" or "spiritual" is not enough.
      expect(quotes.some(({ text }) => /\bsacred\b/i.test(text))).toBe(true);
      expect(place.peoples.length).toBeGreaterThan(0);
      for (const text of [place.name, place.state, ...place.peoples]) {
        expect(text.trim()).toBe(text);
        expect(text).not.toBe("");
      }
      // A mark for an area must not point at a spot in it.
      if (location.area !== null) {
        for (const degrees of [location.lat, location.lng]) {
          expect(Number(degrees.toFixed(2))).toBe(degrees);
        }
      }
      // In the United States, Alaska and Hawaii included.
      expect(location.lat).toBeGreaterThan(18);
      expect(location.lat).toBeLessThan(72);
      expect(location.lng).toBeGreaterThan(-180);
      expect(location.lng).toBeLessThan(-66);
    },
  );

  it("have ids of their own", () => {
    expect(new Set(SACRED_PLACES.map(({ id }) => id)).size).toBe(SACRED_PLACES.length);
  });

  it("are all in the document for agents, with what an empty map does not mean", () => {
    const markdown = toMarkdown(sacredPlacesDocument(SACRED_PLACES));
    expect(markdown).toContain(SACRED_NOTE);
    for (const place of SACRED_PLACES) expect(markdown).toContain(`### ${sacredTitle(place)}`);
    expect(byState(SACRED_PLACES).flatMap(({ places }) => places)).toHaveLength(
      SACRED_PLACES.length,
    );
  });
});

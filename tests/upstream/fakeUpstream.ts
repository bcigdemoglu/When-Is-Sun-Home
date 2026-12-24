/**
 * Every upstream the SERVER's report asks (`src/lib/report/serverFetch.ts`),
 * answered from the same fixtures the browser tests use
 * (`tests/e2e/helpers/mockMapData.ts`): building tiles, flat terrain, the
 * City of Portland's records at 2124 NE 36th Ave, and the address lookup.
 * Anything else is a 404, so no test can quietly reach a real service.
 *
 * Used directly as `fetchImpl` by unit tests, and behind a local HTTP server
 * (`server.ts`) by the browser tests, via `SUN_UPSTREAM_ORIGIN`.
 */
import fs from "node:fs";
import path from "node:path";

import {
  BUILDING_TILE_URL,
  HERITAGE_TREES_URL,
  NEIGHBORHOODS_URL,
  PROPERTY_LOT,
  PROPERTY_SERVICES,
  PROPERTY_TAXLOT_URL,
  STREET_TREES_URL,
  TAXLOTS_URL,
  TERRAIN_TILE_URL,
  TILEJSON_URL,
  TREES_HOUSE,
} from "../e2e/helpers/mockMapData";

const ROOT = path.join(__dirname, "..");
const file = (...parts: string[]) => path.join(ROOT, ...parts);

function serve(body: Buffer | string, type: string, status = 200): Response {
  return new Response(typeof body === "string" ? body : new Uint8Array(body), {
    status,
    headers: { "content-type": type },
  });
}
const json = (relative: string) => serve(fs.readFileSync(file(relative)), "application/json");
const noFeatures = () => serve(JSON.stringify({ features: [] }), "application/json");

function atHouse(url: URL): boolean {
  const [lng, lat] = (url.searchParams.get("geometry") ?? "").split(",").map(Number);
  if (lng === undefined || lat === undefined) return false;
  return Math.abs(lat - TREES_HOUSE.lat) < 3e-4 && Math.abs(lng - TREES_HOUSE.lng) < 4e-4;
}

/** What Photon answers for "2124 NE 36th Ave…": the fixtures' house. */
const HOUSE_LOOKUP = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: {
        osm_type: "W",
        osm_id: 1,
        type: "house",
        housenumber: "2124",
        street: "Northeast 36th Avenue",
        city: "Portland",
        state: "Oregon",
        country: "United States",
        postcode: "97212",
        countrycode: "US",
      },
      geometry: { type: "Point", coordinates: [TREES_HOUSE.lng, TREES_HOUSE.lat] },
    },
  ],
};

/** The same house in the city's address list. */
const CITY_ADDRESS = {
  features: [
    {
      attributes: {
        ADDRESS_FULL: "2124 NE 36TH AVE",
        ZIP_CODE: "97212",
        LATITUDE: 45.5382,
        LONGITUDE: -122.62571,
        JURISDICTION_NAME: "PORTLAND",
      },
    },
  ],
};

export function fakeUpstreamResponse(href: string): Response {
  const url = new URL(href);
  if (TILEJSON_URL.test(href)) return json("fixtures/openfreemap/planet.json");
  const [, tileX, tileY] = BUILDING_TILE_URL.exec(href) ?? [];
  if (tileX !== undefined && tileY !== undefined) {
    for (const candidate of [
      file("fixtures/openfreemap/14", tileX, `${tileY}.pbf`),
      file("e2e/fixtures/trees", `buildings-14-${tileX}-${tileY}.pbf`),
    ]) {
      if (fs.existsSync(candidate))
        return serve(fs.readFileSync(candidate), "application/vnd.mapbox-vector-tile");
    }
    return new Response(null, { status: 204 });
  }
  if (TERRAIN_TILE_URL.test(href))
    return serve(fs.readFileSync(file("e2e/fixtures/terrain/flat-50m.png")), "image/png");
  if (url.host === "photon.komoot.io") {
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    if (q.includes("36th")) return serve(JSON.stringify(HOUSE_LOOKUP), "application/json");
    if (q.includes("pacific")) return json("e2e/fixtures/photon/search-pacific.json");
    return json("e2e/fixtures/photon/empty.json");
  }
  if (href.includes("/BDS_Address/MapServer/0/query")) {
    const where = url.searchParams.get("where") ?? "";
    return where === "ADDRESS_FULL='2124 NE 36TH AVE'"
      ? serve(JSON.stringify(CITY_ADDRESS), "application/json")
      : noFeatures();
  }
  if (url.host === "www.portlandmaps.com" || url.host === "www3.multco.us") {
    if (PROPERTY_TAXLOT_URL.test(href))
      return atHouse(url) ? json("e2e/fixtures/property/taxlot.json") : noFeatures();
    for (const [pattern, name] of PROPERTY_SERVICES) {
      if (!pattern.test(href)) continue;
      const where = url.searchParams.get("where");
      if (where !== null && where !== "" && !PROPERTY_LOT.test(where)) return noFeatures();
      return json(`e2e/fixtures/property/${name}.json`);
    }
    if (STREET_TREES_URL.test(href)) {
      const groups = url.searchParams.get("groupByFieldsForStatistics");
      if (groups === "SPECIES") return json("e2e/fixtures/trees/area-species.json");
      if (groups !== null && groups !== "") return json("e2e/fixtures/trees/area-traits.json");
      const where = url.searchParams.get("where");
      if (where !== null && where !== "")
        return where.includes("21__ NE 36TH AVE")
          ? json("e2e/fixtures/trees/block-trees.json")
          : noFeatures();
      return atHouse(url) ? json("e2e/fixtures/trees/nearby-trees.json") : noFeatures();
    }
    if (HERITAGE_TREES_URL.test(href)) return json("e2e/fixtures/trees/heritage.json");
    if (NEIGHBORHOODS_URL.test(href)) return json("e2e/fixtures/trees/neighborhood.json");
    if (TAXLOTS_URL.test(href)) {
      const where = url.searchParams.get("where");
      if (where !== null && where !== "")
        return where.includes("21__ NE 36TH AVE")
          ? json("e2e/fixtures/trees/block-lots.json")
          : noFeatures();
      return atHouse(url) ? json("e2e/fixtures/trees/taxlot.json") : noFeatures();
    }
  }
  return new Response("not mocked", { status: 404 });
}

/** A `fetch` that answers from the fixtures (records every URL it was asked). */
export function createFakeUpstream(): { fetch: typeof fetch; asked: string[] } {
  const asked: string[] = [];
  const fake: typeof fetch = (input) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    asked.push(href);
    // Like an async function: a fixture that cannot be read rejects, it does not throw.
    return new Promise<Response>((resolve) => {
      resolve(fakeUpstreamResponse(href));
    });
  };
  return { fetch: fake, asked };
}

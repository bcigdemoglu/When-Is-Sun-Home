import { describe, expect, test, vi } from "vitest";

import { fromLocalMeters, toLocalMeters } from "@/lib/geo/local";
import type { LatLng } from "@/lib/types";

import { elevationAt, terrainElevationAt } from "./elevation";
import { loadTerrain, loadTerrainForCoverage, TerrainError, type DecodeTile } from "./loadTerrain";
import { metersToTerrarium, type DecodedTile } from "./terrarium";
import { at } from "@/lib/arrays";
import { defined, encodePng, PNG_FILTERS } from "./testing";
import { terrainCoverageFor, tileXToLng, tileYToLat } from "./tiles";

const SF: LatLng = { lat: 37.7906, lng: -122.4294 };
const coverage = defined(terrainCoverageFor(SF), "the coverage of SF");

/** The "real world" of these tests: a slope rising to the north-east. */
const world = (lat: number, lng: number) =>
  120 + 5000 * (lng - coverage.origin.lng) + 8000 * (lat - coverage.origin.lat);

/** The URL a fetch was asked for. */
function urlOf(input: RequestInfo | URL): string {
  return input instanceof Request ? input.url : input.toString();
}

/** z, x and y of a tile, from its URL or from the text "z/x/y". */
function tileOf(text: string): [z: number, x: number, y: number] {
  const [, z, x, y] = /(\d+)\/(\d+)\/(\d+)(?:\.png)?$/.exec(text) ?? [];
  if (z === undefined || x === undefined || y === undefined) throw new Error(`not a tile: ${text}`);
  return [Number(z), Number(x), Number(y)];
}

/** The error a promise rejects with (failing the test if it resolves). */
async function rejectionOf(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Error) return error;
    throw new Error(`rejected with a non-Error: ${String(error)}`);
  }
  throw new Error("expected the promise to reject");
}

/**
 * A fake tile server + PNG decoder. The "PNG" is just the tile's z/x/y as
 * text; the decoder turns it into genuine Terrarium-encoded RGBA pixels of
 * `world`, so everything downstream of the network runs for real.
 */
function fakeTiles(options: { failOn?: string; status?: number; tileSize?: number } = {}) {
  const requested: string[] = [];
  const signals: (AbortSignal | null | undefined)[] = [];
  const fetchImpl = vi.fn<typeof fetch>((input, init) => {
    const url = urlOf(input);
    requested.push(url);
    signals.push(init?.signal);
    if (init?.signal?.aborted === true) {
      return Promise.reject(new DOMException("Aborted", "AbortError"));
    }
    const id = tileOf(url).join("/");
    if (options.failOn === id) {
      return Promise.resolve(new Response("nope", { status: options.status ?? 404 }));
    }
    return Promise.resolve(new Response(id, { status: 200 }));
  });

  const decodeTile: DecodeTile = async (blob): Promise<DecodedTile> => {
    const [z, x, y] = tileOf(await blob.text());
    const size = options.tileSize ?? 256;
    const data = new Uint8ClampedArray(size * size * 4);
    for (let j = 0; j < size; j++) {
      const lat = tileYToLat(y + (j + 0.5) / size, z);
      for (let i = 0; i < size; i++) {
        const lng = tileXToLng(x + (i + 0.5) / size, z);
        const [r, g, b] = metersToTerrarium(world(lat, lng));
        data.set([r, g, b, 255], 4 * (j * size + i));
      }
    }
    return { width: size, height: size, data };
  };
  return { fetchImpl, decodeTile, requested, signals };
}

describe("loadTerrain", () => {
  test("fetches the 13 tiles of the place's coverage and builds both grids", async () => {
    const tiles = fakeTiles();
    const terrain = await loadTerrain(SF, tiles);

    expect(tiles.requested).toHaveLength(13);
    expect(new Set(tiles.requested).size).toBe(13);
    expect(tiles.requested).toContain(
      "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/14/2620/6332.png",
    );
    expect(tiles.requested.filter((url) => url.includes("/terrarium/14/"))).toHaveLength(4);
    expect(tiles.requested.filter((url) => url.includes("/terrarium/11/"))).toHaveLength(9);

    const { near, far } = terrain;
    expect(far).toBeDefined();
    const farGrid = defined(far, "the far grid");
    expect(near.origin).toEqual(coverage.origin);
    expect(farGrid.origin).toEqual(coverage.origin);
    expect(near.cellSizeM).toBeGreaterThan(7);
    expect(near.cellSizeM).toBeLessThan(8);
    expect(farGrid.cellSizeM).toBeGreaterThan(55);
    expect(farGrid.cellSizeM).toBeLessThan(65);

    // The decoded ground is the world's, through PNG encoding (1/256 m),
    // stitching and resampling — at the pin and all around it.
    const pin = toLocalMeters(coverage.origin, SF);
    expect(elevationAt(near, pin.x, pin.y)).toBeCloseTo(world(SF.lat, SF.lng), 1);
    const offsets: [number, number][] = [
      [0, 0],
      [550, -300],
      [-600, 600],
      [3000, 4000],
      [-6500, -2000],
    ];
    for (const [dx, dy] of offsets) {
      const p = fromLocalMeters(coverage.origin, pin.x + dx, pin.y + dy);
      expect(terrainElevationAt(terrain, pin.x + dx, pin.y + dy)).toBeCloseTo(
        world(p.lat, p.lng),
        1,
      );
    }
  });

  test("pins that share a coverage get identical terrain", async () => {
    const a = await loadTerrain(SF, fakeTiles());
    const b = await loadTerrain({ lat: SF.lat + 0.001, lng: SF.lng - 0.001 }, fakeTiles());
    const c = await loadTerrainForCoverage(coverage, fakeTiles());
    expect(b.near.data).toEqual(a.near.data);
    expect(b.far?.data).toEqual(defined(a.far, "the far grid").data);
    expect(c.near).toEqual(a.near);
  });

  test("a custom URL template and the abort signal are passed through", async () => {
    const tiles = fakeTiles();
    const controller = new AbortController();
    await loadTerrain(SF, {
      ...tiles,
      urlTemplate: "https://tiles.test/{z}/{x}/{y}.png",
      signal: controller.signal,
    });
    expect(tiles.requested.every((url) => url.startsWith("https://tiles.test/"))).toBe(true);
    expect(tiles.signals.every((signal) => signal === controller.signal)).toBe(true);
  });

  test("a failing tile rejects with a TerrainError naming it", async () => {
    const tiles = fakeTiles({ failOn: "11/327/791", status: 503 });
    const error = await rejectionOf(loadTerrain(SF, tiles));
    expect(error).toBeInstanceOf(TerrainError);
    expect(error.message).toMatch(/11\/327\/791.*503/);
  });

  test("network errors are wrapped; aborts are passed through untouched", async () => {
    const offline = vi.fn<typeof fetch>(() => Promise.reject(new TypeError("Failed to fetch")));
    const error = await rejectionOf(loadTerrain(SF, { ...fakeTiles(), fetchImpl: offline }));
    expect(error).toBeInstanceOf(TerrainError);
    expect(error.message).toMatch(/Failed to fetch/);
    expect(error.cause).toBeInstanceOf(TypeError);

    const controller = new AbortController();
    controller.abort();
    const aborted = await rejectionOf(
      loadTerrain(SF, { ...fakeTiles(), signal: controller.signal }),
    );
    expect(aborted.name).toBe("AbortError");
    expect(aborted).not.toBeInstanceOf(TerrainError);
  });

  test("tiles of the wrong size or with corrupted pixels are rejected", async () => {
    await expect(loadTerrain(SF, fakeTiles({ tileSize: 128 }))).rejects.toThrow(/128×128/);

    const tiles = fakeTiles();
    const transparent: DecodeTile = async (blob) => {
      const decoded = await tiles.decodeTile(blob);
      decoded.data[3] = 0;
      return decoded;
    };
    await expect(loadTerrain(SF, { ...tiles, decodeTile: transparent })).rejects.toThrow(
      TerrainError,
    );
    const garbage: DecodeTile = () =>
      Promise.resolve({
        width: 256,
        height: 256,
        data: new Uint8ClampedArray(256 * 256 * 4).fill(255),
      });
    await expect(loadTerrain(SF, { ...tiles, decodeTile: garbage })).rejects.toThrow(/implausible/);
  });

  test("places without coverage reject without touching the network", async () => {
    const tiles = fakeTiles();
    await expect(loadTerrain({ lat: 89, lng: 0 }, tiles)).rejects.toThrow(TerrainError);
    expect(tiles.requested).toHaveLength(0);
  });

  test("the default decoder reads real PNG bytes (no canvas involved)", async () => {
    // A tile server that answers with genuine PNG files of `world`, and NO
    // injected decoder: fetch → built-in PNG decoder → Terrarium → grids.
    const fetchImpl = vi.fn<typeof fetch>((input) => {
      const [z, x, y] = tileOf(urlOf(input));
      const rgba = new Uint8ClampedArray(256 * 256 * 4);
      for (let j = 0; j < 256; j++) {
        const lat = tileYToLat(y + (j + 0.5) / 256, z);
        for (let i = 0; i < 256; i++) {
          const [r, g, b] = metersToTerrarium(world(lat, tileXToLng(x + (i + 0.5) / 256, z)));
          rgba.set([r, g, b, 255], 4 * (j * 256 + i));
        }
      }
      const png = encodePng(256, 256, rgba, {
        filter: (row) => at(PNG_FILTERS, row % PNG_FILTERS.length),
      });
      return Promise.resolve(
        new Response(png, { status: 200, headers: { "Content-Type": "image/png" } }),
      );
    });

    const terrain = await loadTerrain(SF, { fetchImpl });
    const pin = toLocalMeters(coverage.origin, SF);
    expect(elevationAt(terrain.near, pin.x, pin.y)).toBeCloseTo(world(SF.lat, SF.lng), 1);
    const far = fromLocalMeters(coverage.origin, pin.x - 5000, pin.y + 3000);
    expect(terrainElevationAt(terrain, pin.x - 5000, pin.y + 3000)).toBeCloseTo(
      world(far.lat, far.lng),
      1,
    );
  });

  test("a response that is not an image is a TerrainError, not a crash", async () => {
    // e.g. an HTML error page served with status 200 by a captive portal.
    const { fetchImpl } = fakeTiles();
    const error = await rejectionOf(loadTerrain(SF, { fetchImpl }));
    expect(error).toBeInstanceOf(TerrainError);
    expect(error.message).toMatch(/Not a PNG/);
  });
});

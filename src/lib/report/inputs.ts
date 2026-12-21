/**
 * The data the sun engine measures with, loaded the way the browser loads it
 * — the same fetch-area cell around the pin (`fetchAreaFor`), the same
 * OpenFreeMap tiles first and Overpass only as a fallback, the same terrain
 * tiles — minus what only a browser has (its IndexedDB copy; the app's own
 * `/api/buildings` route, which is this server).
 *
 * Every part has a time budget, and a failure is an answer, not an
 * exception: no buildings means the numbers describe an open sky, no terrain
 * means flat ground, and the report says which.
 */
import { loadBuildings } from "@/lib/buildings/loader";
import { fetchAreaFor } from "@/lib/buildings/tiles";
import { loadTerrain } from "@/lib/terrain/loadTerrain";
import { terrainCoverageFor } from "@/lib/terrain/tiles";
import type { BuildingCollection, LatLng, Terrain } from "@/lib/types";

export type InputStatus = "ready" | "error" | "none";

export interface SunInputs {
  buildings: BuildingCollection | null;
  buildingsStatus: "ready" | "error";
  /** Where the buildings came from: "tiles" (OpenFreeMap) or "overpass". */
  buildingSource: "tiles" | "overpass" | null;
  /** The fetch-area cell the buildings were loaded for (the browser's cache key too). */
  area: string;
  terrain: Terrain | null;
  /** "none": no terrain data exists this far north or south. */
  terrainStatus: InputStatus;
  ms: { buildings: number; terrain: number };
}

export interface SunInputOptions {
  fetchImpl: typeof fetch;
  signal?: AbortSignal | undefined;
  /** Whole budget for the buildings (tiles, then Overpass), ms. */
  buildingsBudgetMs?: number;
  terrainBudgetMs?: number;
}

export const SERVER_BUILDINGS_BUDGET_MS = 12_000;
export const SERVER_TERRAIN_BUDGET_MS = 6_000;

function within(ms: number, signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(ms);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export async function loadSunInputs(place: LatLng, options: SunInputOptions): Promise<SunInputs> {
  const {
    fetchImpl,
    signal,
    buildingsBudgetMs = SERVER_BUILDINGS_BUDGET_MS,
    terrainBudgetMs = SERVER_TERRAIN_BUDGET_MS,
  } = options;
  const area = fetchAreaFor(place);
  const started = Date.now();
  const hasTerrain = terrainCoverageFor(place) !== null;

  const [buildings, terrain] = await Promise.all([
    loadBuildings(area, {
      fetchImpl,
      signal: within(buildingsBudgetMs, signal),
      budgetMs: buildingsBudgetMs,
      useCache: false,
      sources: ["tiles", "overpass"],
    }).then(
      (loaded) => ({ loaded, ms: Date.now() - started }),
      () => ({ loaded: null, ms: Date.now() - started }),
    ),
    hasTerrain
      ? loadTerrain(place, { fetchImpl, signal: within(terrainBudgetMs, signal) }).then(
          (grid) => ({ grid, ms: Date.now() - started }),
          () => ({ grid: null, ms: Date.now() - started }),
        )
      : Promise.resolve({ grid: null, ms: 0 }),
  ]);

  if (signal?.aborted === true) throw signal.reason;
  const loaded = buildings.loaded;
  return {
    buildings: loaded ? loaded.buildings : null,
    buildingsStatus: loaded ? "ready" : "error",
    buildingSource:
      loaded && (loaded.origin === "tiles" || loaded.origin === "overpass") ? loaded.origin : null,
    area: area.key,
    terrain: terrain.grid,
    terrainStatus: !hasTerrain ? "none" : terrain.grid ? "ready" : "error",
    ms: { buildings: buildings.ms, terrain: terrain.ms },
  };
}

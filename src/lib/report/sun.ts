/**
 * How the sun engine's stages are put together: the ONE composition used by
 * the browser (`useSunAnalysis`, a memo per stage) and by the server
 * (`analyzeSpot`, everything at once). Pure: no React, DOM or network.
 *
 *   grid    ← lat, lng, year, timeZone
 *   horizon ← lat, lng, buildings, terrain, observer.heightM
 *   year    ← grid, horizon, observer
 *   day     ← lat, lng, date, timeZone, horizon, observer
 *   instant ← day's inputs + minuteOfDay
 */
import {
  analyzeDay,
  analyzeYear,
  computeHorizonProfile,
  computeSunYearGrid,
  sunInstantAt,
  yearOfDate,
} from "@/lib/analysis";
import type {
  BuildingCollection,
  DayAnalysis,
  HorizonProfile,
  LatLng,
  Observer,
  SunInstant,
  SunYearGrid,
  Terrain,
  YearAnalysis,
} from "@/lib/types";

/** Sampling step of the whole-year grid, minutes. */
export const YEAR_GRID_STEP_MINUTES = 5;

export function gridStage(spot: LatLng, year: number, timeZone: string): SunYearGrid {
  return computeSunYearGrid(spot, { year, timeZone, stepMinutes: YEAR_GRID_STEP_MINUTES });
}

/** The skyline; null without buildings to measure with (the sky is then open). */
export function horizonStage(
  spot: LatLng,
  buildings: BuildingCollection | null,
  heightM: number,
  terrain: Terrain | null,
): HorizonProfile | null {
  if (buildings === null) return null;
  return computeHorizonProfile(spot, buildings, heightM, terrain ? { terrain } : undefined);
}

export function yearStage(
  grid: SunYearGrid,
  horizon: HorizonProfile | null,
  observer: Observer,
): YearAnalysis {
  return analyzeYear(grid, horizon, observer);
}

export function dayStage(
  spot: LatLng,
  date: string,
  timeZone: string,
  horizon: HorizonProfile | null,
  observer: Observer,
): DayAnalysis {
  return analyzeDay(spot, date, timeZone, horizon, observer);
}

export function instantStage(
  spot: LatLng,
  date: string,
  minuteOfDay: number,
  timeZone: string,
  horizon: HorizonProfile | null,
  observer: Observer,
): SunInstant {
  return sunInstantAt(spot, date, minuteOfDay, timeZone, horizon, observer);
}

/** Does the skyline include the ground itself (a slope, a hill) anywhere? */
export function hasTerrainIn(horizon: HorizonProfile | null): boolean {
  return horizon !== null && horizon.blockerIndex.some((index) => index < -1);
}

export interface SpotInputs {
  spot: LatLng;
  timeZone: string;
  date: string;
  minuteOfDay: number;
  observer: Observer;
  /** null: no building data (the numbers then describe an open sky). */
  buildings: BuildingCollection | null;
  terrain: Terrain | null;
}

export interface SpotAnalysis {
  grid: SunYearGrid;
  horizon: HorizonProfile | null;
  year: YearAnalysis;
  day: DayAnalysis;
  instant: SunInstant;
  hasTerrain: boolean;
  pinOnBuilding: boolean;
}

/** Every stage at once, exactly as the browser's memos chain them. */
export function analyzeSpot(inputs: SpotInputs): SpotAnalysis {
  const { spot, timeZone, date, minuteOfDay, observer, buildings, terrain } = inputs;
  const grid = gridStage(spot, yearOfDate(date), timeZone);
  const horizon = horizonStage(spot, buildings, observer.heightM, terrain);
  return {
    grid,
    horizon,
    year: yearStage(grid, horizon, observer),
    day: dayStage(spot, date, timeZone, horizon, observer),
    instant: instantStage(spot, date, minuteOfDay, timeZone, horizon, observer),
    hasTerrain: hasTerrainIn(horizon),
    pinOnBuilding: horizon !== null && horizon.containingBuildingIndex >= 0,
  };
}

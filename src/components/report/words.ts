/**
 * The report's sentences that are not tied to a picture: written once here,
 * and used both by the cards and by the agent-facing report (markdown, JSON,
 * the server-rendered reading copy — see `lib/report`). Pure: no React.
 */
import { isInViewCone } from "@/lib/analysis";
import {
  SunState,
  type HorizonProfile,
  type Observer,
  type SunStateCode,
  type SunYearGrid,
} from "@/lib/types";

import {
  formatAngle,
  formatDistance,
  formatClockRange,
  formatCount,
  formatHours,
  formatPercent,
  formatRangeList,
} from "./format";
import {
  obstructionPhrase,
  referenceDays,
  sectorSummary,
  sunDirectionMask,
  sunPathForDay,
  tallestObstruction,
  type Obstruction,
} from "./skyline";
import { blockedLabel, legendStates, stateMeta } from "./states";
import type { MonthDetail, SeasonSummary, StateRun } from "./summary";
import type { BuildingDataStatus, SunReportProps } from "./types";

type TerrainStatus = NonNullable<SunReportProps["terrain"]>;

/** When building heights could not be loaded: the lead and the rest of the sentence. */
export const BUILDINGS_FAILED_LEAD = "Couldn’t load building heights.";
export const BUILDINGS_FAILED_REST =
  "Showing sun without shading for now, so real sun hours will be lower.";

/**
 * The one-line account of what the estimate includes:
 *  - "Estimate: includes shade from 384 nearby buildings and the hills around, but not trees, fences or clouds."
 *  - "Estimate: no buildings nearby; includes shade from the hills around, but not trees, fences or clouds."
 *  - terrain still loading or not asked for: the hills are simply not mentioned;
 *  - terrain failed: "… from 384 nearby buildings, but not hills, trees, fences or clouds."
 */
export function includedText(
  buildings: Pick<BuildingDataStatus, "stats">,
  terrain: NonNullable<SunReportProps["terrain"]>,
  hasTerrain: boolean,
): string {
  const total = buildings.stats?.total ?? null;
  const hills = terrain === "ready" || hasTerrain;
  // Say outright that hills are missing when their data could not be loaded.
  const noHills = !hills && terrain === "error";
  const not = noHills
    ? "but not hills, trees, fences or clouds"
    : "but not trees, fences or clouds";
  if (total === 0) {
    if (hills)
      return `Estimate: no buildings nearby; includes shade from the hills around, ${not}.`;
    return noHills
      ? "Estimate: no buildings were found nearby; hills, trees, fences and clouds are not included."
      : "Estimate: no buildings were found nearby, so nothing blocks the sun here.";
  }
  const count =
    total === null
      ? "nearby buildings"
      : `${formatCount(total)} nearby ${total === 1 ? "building" : "buildings"}`;
  return `Estimate: includes shade from ${count}${hills ? " and the hills around" : ""}, ${not}.`;
}

export interface DayLegendRow {
  state: SunStateCode;
  label: string;
  /** Clock ranges, e.g. "9:10 AM – 12:40 PM, 3:00 PM – 4:40 PM"; "" when the state never occurs. */
  ranges: string;
  minutes: number;
}

/**
 * The legend of the day bar, which is also the day's timetable: one row per
 * state with its clock ranges and its total. Direct sun is always listed
 * (even when there is none); other states only when they occur.
 */
export function dayLegendRows(
  runs: readonly StateRun[],
  observer: Pick<Observer, "mode" | "fovDeg">,
  hour12: boolean,
  hasTerrain = false,
): DayLegendRow[] {
  const rows: DayLegendRow[] = [];
  for (const state of legendStates(observer)) {
    const own = runs.filter((run) => run.state === state);
    const minutes = own.reduce((sum, run) => sum + (run.endMinute - run.startMinute), 0);
    if (minutes === 0 && state !== SunState.Sun) continue;
    rows.push({
      state,
      label: state === SunState.Blocked ? blockedLabel(hasTerrain) : stateMeta(state).label,
      ranges: formatRangeList(own, hour12, { openEnded: state === SunState.Night }),
      minutes,
    });
  }
  return rows;
}

/** A month's line: "62% of 13.2 h daylight · 7:10 AM – 6:40 PM". */
export function monthDetailText(month: MonthDetail, hour12: boolean): string {
  const share = `${formatPercent(month.sunFraction)} of ${formatHours(month.avgDaylightHours)} h daylight`;
  if (month.firstMinute === null || month.lastMinute === null) return share;
  if (month.firstMinute <= 0 && month.lastMinute >= 1440) return `${share} · around the clock`;
  return `${share} · ${formatClockRange(month.firstMinute, month.lastMinute, hour12)}`;
}

/** The typical first-to-last sun of a season's day. */
export function typicalRangeText(season: SeasonSummary, hour12: boolean): string {
  if (season.firstMinute === null || season.lastMinute === null) return "No direct sun";
  if (season.firstMinute <= 0 && season.lastMinute >= 1440) return "Sun around the clock";
  return formatClockRange(season.firstMinute, season.lastMinute, hour12);
}

/** The one-sentence takeaway: "Tallest obstruction in the sun’s way: a building to the SSW reaching 31° up, 15 m away." */
export function skylineTakeaway(
  horizon: HorizonProfile | null,
  tallest: Obstruction | null,
  open: boolean,
): string {
  if (!horizon) return "No building data: the horizon is drawn open.";
  if (open || !tallest) return "Nothing rises above the horizon where the sun passes.";
  return `Tallest obstruction in the sun\u2019s way: ${obstructionPhrase(tallest)}.`;
}

/** The skyline in one sentence (the chart's accessible summary). */
export function skylineSummary(horizon: HorizonProfile | null, hasGrid: boolean): string {
  if (!hasGrid) return "Skyline panorama, loading";
  if (!horizon) return "Sun paths over an open horizon; building data is not available.";
  const sectors = sectorSummary(horizon).filter((sector) => sector.maxElevationDeg >= 1);
  if (sectors.length === 0) return "Skyline panorama: the horizon is open in every direction.";
  const tallest = [...sectors].sort((a, b) => b.maxElevationDeg - a.maxElevationDeg).slice(0, 3);
  return `Skyline panorama with the sun’s paths. Tallest obstructions: ${tallest
    .map((sector) => `${sector.label} up to ${formatAngle(sector.maxElevationDeg)}`)
    .join(", ")}. A table of all directions follows.`;
}

/**
 * How many buildings were used and how their heights are known, worded so it
 * holds for both building sources:
 *  - "384 buildings nearby — 329 with a mapped height, 55 estimated from their neighbours"
 *  - "384 buildings nearby — 329 with a mapped height (8 of them from floor counts), 55 estimated"
 *
 * `tagged` and `levels` both mean the map data carries a height (vector tiles
 * cannot tell the two apart and report every one as `tagged`); `default` means
 * it carries none and the height was estimated.
 */
export function buildingStatsText(stats: NonNullable<BuildingDataStatus["stats"]>): string {
  if (stats.total === 0) return "No buildings found nearby";
  const noun = stats.total === 1 ? "building" : "buildings";
  const head = `${formatCount(stats.total)} ${noun} nearby`;
  const mapped = stats.tagged + stats.levels;
  if (stats.default === 0) return `${head}, all with a mapped height`;
  if (mapped === 0) return `${head}, all with an estimated height`;
  const floors =
    stats.levels > 0 ? ` (${formatCount(stats.levels)} of them from floor counts)` : "";
  // Without floor counts the data comes from map tiles, where a missing height
  // is filled in from the buildings around it.
  const estimated =
    stats.levels > 0
      ? `${formatCount(stats.default)} estimated`
      : `${formatCount(stats.default)} estimated from their neighbours`;
  return `${head} \u2014 ${formatCount(mapped)} with a mapped height${floors}, ${estimated}`;
}

/**
 * Trees are not in the numbers, anywhere. The one thing the app does know
 * about them is a picture: the map's Trees layer (see `trees.ts`).
 */
export const TREES_ABOUT_SENTENCE =
  "Never part of these numbers; in Oregon, the Trees switch under Viewpoint draws measured tree heights on the map.";

/** What the ground-height data means for the numbers, in one sentence. */
export function terrainText(terrain: TerrainStatus, hasTerrain: boolean): string {
  if (terrain === "ready" || hasTerrain) return "Hills and slopes around the spot are included.";
  if (terrain === "loading") {
    return "Ground heights are still loading; until they arrive flat ground is assumed.";
  }
  if (terrain === "error") {
    return "Ground heights could not be loaded, so flat ground is assumed and hills are not included.";
  }
  return "Flat ground is assumed: hills are not included.";
}

/**
 * The tallest obstruction where the sun actually passes on the reference
 * days (the solstices and an equinox), inside the view: what the skyline's
 * takeaway names. Null when nothing rises there.
 */
export function tallestInSunPath(
  grid: SunYearGrid,
  horizon: HorizonProfile,
  observer: Observer,
): Obstruction | null {
  const paths = referenceDays(grid.year).map((day) =>
    sunPathForDay(grid, day.dayIndex, horizon, observer),
  );
  const mask = sunDirectionMask(paths, horizon.binCount, grid.stepMinutes);
  for (let bin = 0; bin < horizon.binCount; bin++) {
    if (mask[bin] === 1 && !isInViewCone(((bin + 0.5) * 360) / horizon.binCount, observer))
      mask[bin] = 0;
  }
  return tallestObstruction(horizon, mask);
}

/** The card's short line under "What blocks the sun" (the value beside it gives the angle and direction). */
export function tallestDetailText(tallest: Obstruction): string {
  return `The tallest obstruction in the sun\u2019s way: ${
    tallest.kind === "terrain" ? "a hill" : "a building"
  }${tallest.distanceM > 0 ? ` ${formatDistance(tallest.distanceM)} away` : ""}.`;
}

// ─── About these numbers ───────────────────────────────────────────────────

export const ABOUT_INTRO =
  "These are estimates from building and terrain height data. Trees, fences, clouds and new construction aren\u2019t included, so real sun can be lower. Best used to compare places, then confirmed on a sunny day.";

/** What the building data means for the numbers, in one sentence. */
export function aboutBuildingLine(buildings: Pick<BuildingDataStatus, "status" | "stats">): string {
  if (buildings.status === "ready") {
    return buildings.stats
      ? `${buildingStatsText(buildings.stats)}.`
      : "Footprints and heights of the surrounding buildings are included.";
  }
  return buildings.status === "error"
    ? "Building data could not be loaded, so no buildings are included."
    : "Building data is still loading; until it arrives no buildings are included.";
}

function formatHeight(meters: number): string {
  return `${Math.round(meters * 10) / 10} m`;
}

export interface AboutInputs {
  buildings: Pick<BuildingDataStatus, "status" | "stats">;
  terrain: TerrainStatus;
  hasTerrain: boolean;
  observer: Pick<Observer, "mode" | "heightM">;
  pinOnBuilding: boolean;
  stepMinutes: number | null;
  timeZone: string;
}

/** How it is worked out: each point with its lead (bold in the card), if any. */
export function aboutPoints(inputs: AboutInputs): { lead: string; text: string }[] {
  const { observer } = inputs;
  const where =
    observer.mode === "window"
      ? `, ${formatHeight(observer.heightM)} above the ground, looking out of a window`
      : observer.heightM > 0
        ? `, ${formatHeight(observer.heightM)} above the ground`
        : " at ground level";
  return [
    {
      lead: "Clear-sky geometry.",
      text: "Where the sun is, and what stands in its way. Weather is not part of it.",
    },
    {
      lead: "Buildings from OpenStreetMap.",
      text: `${aboutBuildingLine(inputs.buildings)} An estimated height can be off by a floor or two, which shifts shadow times.`,
    },
    { lead: "Ground.", text: terrainText(inputs.terrain, inputs.hasTerrain) },
    { lead: "Trees.", text: TREES_ABOUT_SENTENCE },
    {
      lead: "One point, not the whole yard.",
      text: `The analysis is for the pinned spot${where}. A few metres away the answer can differ.${
        inputs.pinOnBuilding ? " The pin sits on a building; that building itself is ignored." : ""
      }`,
    },
    {
      lead: "",
      text: `Times are local clock times at this place (${inputs.timeZone.replace(/_/g, " ")})${
        inputs.stepMinutes !== null && inputs.stepMinutes !== 0
          ? `, sampled every ${inputs.stepMinutes} minutes across the year`
          : ""
      }. ${SUNRISE_CONVENTION}`,
    },
  ];
}

/** How sunrise and sunset are counted (the engine's one convention: `lib/solar/position.ts`). */
export const SUNRISE_CONVENTION =
  "Sunrise and sunset are when the centre of the sun crosses the horizon, without the bending of light by the air, so an almanac's sunrise is a few minutes earlier and its sunset a few minutes later.";

/** The credit the data sources require, as text and links (the card and the agent report both show it). */
export const DATA_ATTRIBUTION: readonly (string | { text: string; href: string })[] = [
  "Building data \u00a9 ",
  { text: "OpenStreetMap contributors", href: "https://www.openstreetmap.org/copyright" },
  ", via ",
  { text: "OpenMapTiles", href: "https://openmaptiles.org/" },
  " / ",
  { text: "OpenFreeMap", href: "https://openfreemap.org/" },
  "; terrain from Mapzen/AWS Terrain Tiles.",
];

/** The report's own pointer to its machine-readable twins (agents read pages too). */
export const AGENT_LINKS_LEAD = "For AI agents, this report without the app:";
export const AGENT_LINKS_GUIDE = "how to fetch";

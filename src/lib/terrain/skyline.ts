/**
 * The skyline formed by the ground itself: slopes, hills and mountains.
 *
 * For every compass direction a ray is marched outward from the observer over
 * the elevation grids, and the steepest line of sight to the ground is kept.
 */
import type { ElevationGrid, Terrain } from "@/lib/types";

import { elevationAt, gridContains } from "./elevation";

const DEG_TO_RAD = Math.PI / 180;

/** Mean Earth radius, metres. */
const EARTH_RADIUS_M = 6_371_000;
/**
 * Standard terrestrial refraction coefficient: light bends along about 13% of
 * the Earth's curvature, so distant ground appears to drop by only
 * (1 − 0.13)·d²/2R below the observer's horizontal plane.
 */
const REFRACTION_COEFFICIENT = 0.13;
/** Apparent drop of the ground per metre² of distance (curvature less refraction). */
export const CURVATURE_DROP_PER_M2 = (1 - REFRACTION_COEFFICIENT) / (2 * EARTH_RADIUS_M);

/**
 * Ground closer than this is ignored (never less than one cell of the fine
 * grid): the elevation model cannot resolve the observer's immediate
 * surroundings, and a bump two metres away is not a hill.
 */
const MIN_DISTANCE_M = 5;
/** Sample spacing grows with distance: never finer than one cell, nor than 1% of the range. */
const STEP_GROWTH = 0.01;
/** The steepest point found by the march is then pinned down to this precision, metres. */
const REFINE_TO_M = 0.25;

/**
 * Bilinear ground elevation at (x, y), or NaN if the point is outside the
 * grid's nodes — containment test and interpolation in one pass, for the hot
 * loop. Same arithmetic as `elevationAt`.
 */
function groundInside(grid: ElevationGrid, x: number, y: number): number {
  const gx = (x - grid.minX) / grid.cellSizeM;
  const gy = (y - grid.minY) / grid.cellSizeM;
  const maxX = grid.width - 1;
  const maxY = grid.height - 1;
  if (!(gx >= 0 && gy >= 0 && gx <= maxX && gy <= maxY)) return NaN;
  if (maxX < 1 || maxY < 1) return elevationAt(grid, x, y); // a single row or column
  let col = gx | 0;
  let row = gy | 0;
  if (col >= maxX) col = maxX - 1;
  if (row >= maxY) row = maxY - 1;
  const fx = gx - col;
  const fy = gy - row;
  const { data, width } = grid;
  const i = row * width + col;
  // Checked inline, not through a helper: this runs for every sample of
  // every ray, and the four nodes exist whenever the grid is well formed.
  const southWest = data[i];
  const southEast = data[i + 1];
  const northWest = data[i + width];
  const northEast = data[i + width + 1];
  if (
    southWest === undefined ||
    southEast === undefined ||
    northWest === undefined ||
    northEast === undefined
  ) {
    throw new RangeError("groundInside: elevation grid is smaller than its width × height");
  }
  const south = southWest + (southEast - southWest) * fx;
  const north = northWest + (northEast - northWest) * fx;
  return south + (north - south) * fy;
}

export interface TerrainSkyline {
  /**
   * Per azimuth bin, the steepest slope (rise / distance = tan of the
   * elevation angle) of a line of sight that touches the ground, or 0 where
   * the ground never rises above the observer's horizontal.
   */
  slope: Float64Array;
  /** Horizontal distance of that ground point, metres (0 where slope is 0). */
  distanceM: Float64Array;
}

/**
 * March the bin-centre rays (bin `i` looks along azimuth `(i + 0.5)·360/binCount`)
 * over the terrain, from an observer standing at local (observerX, observerY)
 * of the terrain's frame, `observerHeightM` above the ground there.
 *
 * Rises are measured relative to the ground under the observer, lowered by the
 * Earth's curvature (with standard refraction) — negligible within a
 * kilometre, 7 m at 10 km.
 */
export function computeTerrainSkyline(
  terrain: Terrain,
  observerX: number,
  observerY: number,
  observerHeightM: number,
  binCount: number,
): TerrainSkyline {
  const { near, far } = terrain;
  const slope = new Float64Array(binCount);
  const distanceM = new Float64Array(binCount);

  const observerGround =
    gridContains(near, observerX, observerY) || far === undefined
      ? elevationAt(near, observerX, observerY)
      : elevationAt(far, observerX, observerY);
  const startM = Math.max(MIN_DISTANCE_M, near.cellSizeM);
  const binWidthRad = (360 / binCount) * DEG_TO_RAD;

  // Apparent rise of the ground above the observer's eye at distance d along
  // the current ray, or NaN beyond the data. Sets `cell` to the spacing of the
  // grid that answered.
  let ux = 0;
  let uy = 0;
  let cell = near.cellSizeM;
  const riseAt = (d: number): number => {
    const x = observerX + d * ux;
    const y = observerY + d * uy;
    let ground = groundInside(near, x, y);
    if (ground === ground) {
      cell = near.cellSizeM;
    } else {
      if (far === undefined) return NaN;
      ground = groundInside(far, x, y);
      if (ground !== ground) return NaN; // beyond all terrain data
      cell = far.cellSizeM;
    }
    return ground - observerGround - CURVATURE_DROP_PER_M2 * d * d - observerHeightM;
  };

  for (let bin = 0; bin < binCount; bin++) {
    const azimuth = (bin + 0.5) * binWidthRad;
    ux = Math.sin(azimuth);
    uy = Math.cos(azimuth);
    let best = 0;
    let bestDistance = 0;
    let bestStep = 0;

    // Coarse march: one sample per cell, or per 1% of the range if that is more.
    for (let d = startM; ;) {
      const rise = riseAt(d);
      if (Number.isNaN(rise)) break;
      const growth = d * STEP_GROWTH;
      const step = growth > cell ? growth : cell;
      if (rise > best * d) {
        best = rise / d;
        bestDistance = d;
        bestStep = step;
      }
      d += step;
    }

    // Refine: the true maximum lies within one step of the best sample; close
    // in on it by trying ever smaller moves to either side.
    if (bestDistance > 0) {
      for (let move = bestStep / 2; move > REFINE_TO_M; move /= 2) {
        for (const d of [bestDistance - move, bestDistance + move]) {
          if (d < startM) continue;
          const rise = riseAt(d);
          if (rise > best * d) {
            best = rise / d;
            bestDistance = d;
          }
        }
      }
    }

    slope[bin] = best;
    distanceM[bin] = bestDistance;
  }

  return { slope, distanceM };
}

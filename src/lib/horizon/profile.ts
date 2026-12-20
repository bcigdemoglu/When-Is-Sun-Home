/**
 * The skyline seen from the observer.
 *
 * Instead of ray-casting against every building for every sun sample, we
 * compute ONCE, for each compass direction, how high the tallest obstruction
 * reaches above the horizontal. After that "is the sun hidden?" is a single
 * array lookup: `sunAltitude < profile.elevationDeg[bin]`.
 *
 * Model: every building is a solid prism from the ground up to `heightM`; the
 * observer is a point `observerHeightM` above the ground. Each bin stores the
 * skyline along the ray through its CENTRE azimuth.
 *
 * Without terrain data everything stands on one flat plane. With it
 * (`options.terrain`), the observer and every building stand on the real
 * ground, and the ground itself — the slope behind the house, a hill across
 * the valley — is part of the skyline too.
 */
import {
  metersPerDegree,
  normalizeDeg,
  pointInFlatRing,
  toLocalMeters,
  wrapLngDelta,
} from "@/lib/geo/local";
import { float32At, float64At, int32At } from "@/lib/arrays";
import { terrainElevationAt } from "@/lib/terrain/elevation";
import { computeTerrainSkyline } from "@/lib/terrain/skyline";
import {
  HORIZON_BINS,
  TERRAIN_BLOCKER,
  type BuildingCollection,
  type HorizonProfile,
  type LatLng,
  type Terrain,
} from "@/lib/types";

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

/** Obstructions closer than this are treated as being this far away. */
const MIN_DISTANCE_M = 0.5;
/** Edges shorter than this (squared, m²) are ignored: repeated closing vertices etc. */
const MIN_EDGE_LENGTH_SQ = 1e-12;

export interface HorizonOptions {
  /** Number of azimuth bins. Default {@link HORIZON_BINS}. */
  binCount?: number;
  /** Building edges entirely farther away than this are ignored. Default 1000 m. */
  maxDistanceM?: number;
  /**
   * Ground elevations around the place. When given, the observer and the
   * buildings are placed on the real ground and hills join the skyline;
   * when omitted, the ground is a flat plane (results are exactly those of a
   * terrain of any constant elevation).
   */
  terrain?: Terrain;
}

/**
 * All building geometry projected into local metres around the observer, in
 * flat typed arrays. Hierarchy: building → parts (polygons) → rings → vertices.
 * The first ring of a part is its outer boundary, the rest are holes.
 */
interface ProjectedBuildings {
  /** `[x0, y0, x1, y1, …]`, metres east / north of the observer. */
  xy: Float64Array;
  /** Ring `r` covers vertices `ringStart[r] … ringStart[r + 1] - 1`. */
  ringStart: Int32Array;
  /** Part `p` covers rings `partRingStart[p] … partRingStart[p + 1] - 1`. */
  partRingStart: Int32Array;
  /** Building `b` covers parts `buildingPartStart[b] … buildingPartStart[b + 1] - 1`. */
  buildingPartStart: Int32Array;
}

function projectBuildings(place: LatLng, buildings: BuildingCollection): ProjectedBuildings {
  const features = buildings.features;

  let vertexCount = 0;
  let ringCount = 0;
  let partCount = 0;
  for (const { geometry } of features) {
    if (geometry.type === "Polygon") {
      partCount++;
      ringCount += geometry.coordinates.length;
      for (const ring of geometry.coordinates) vertexCount += ring.length;
    } else {
      partCount += geometry.coordinates.length;
      for (const polygon of geometry.coordinates) {
        ringCount += polygon.length;
        for (const ring of polygon) vertexCount += ring.length;
      }
    }
  }

  const xy = new Float64Array(vertexCount * 2);
  const ringStart = new Int32Array(ringCount + 1);
  const partRingStart = new Int32Array(partCount + 1);
  const buildingPartStart = new Int32Array(features.length + 1);

  const scale = metersPerDegree(place.lat);
  let vertex = 0;
  let ring = 0;
  let part = 0;

  const addPolygon = (rings: number[][][]): void => {
    partRingStart[part++] = ring;
    for (const positions of rings) {
      ringStart[ring++] = vertex;
      for (const position of positions) {
        // Read inline rather than through `at`: it runs for every vertex.
        const lng = position[0];
        const lat = position[1];
        if (lng === undefined || lat === undefined) {
          throw new RangeError("computeHorizonProfile: a vertex has no longitude or latitude");
        }
        xy[2 * vertex] = wrapLngDelta(lng - place.lng) * scale.lng;
        xy[2 * vertex + 1] = (lat - place.lat) * scale.lat;
        vertex++;
      }
    }
  };

  for (const [b, { geometry }] of features.entries()) {
    buildingPartStart[b] = part;
    if (geometry.type === "Polygon") {
      addPolygon(geometry.coordinates);
    } else {
      for (const polygon of geometry.coordinates) addPolygon(polygon);
    }
  }
  buildingPartStart[features.length] = part;
  partRingStart[part] = ring;
  ringStart[ring] = vertex;

  return { xy, ringStart, partRingStart, buildingPartStart };
}

function vertexOutOfBounds(): RangeError {
  return new RangeError("computeHorizonProfile: vertex index out of bounds");
}

/** Is the observer (the local origin) inside the building's footprint, holes excluded? */
function containsOrigin(geometry: ProjectedBuildings, building: number): boolean {
  const { xy, ringStart, partRingStart, buildingPartStart } = geometry;
  const endPart = int32At(buildingPartStart, building + 1);
  for (let p = int32At(buildingPartStart, building); p < endPart; p++) {
    const firstRing = int32At(partRingStart, p);
    const endRing = int32At(partRingStart, p + 1);
    if (firstRing === endRing) continue;
    const outerStart = int32At(ringStart, firstRing);
    if (!pointInFlatRing(0, 0, xy, outerStart, int32At(ringStart, firstRing + 1))) continue;
    let inHole = false;
    for (let r = firstRing + 1; r < endRing && !inHole; r++) {
      inHole = pointInFlatRing(0, 0, xy, int32At(ringStart, r), int32At(ringStart, r + 1));
    }
    if (!inHole) return true;
  }
  return false;
}

/**
 * Compute the skyline around `place` for an observer `observerHeightM` above
 * the ground.
 *
 * - A building whose footprint contains the observer is excluded (the observer
 *   is taken to be on its roof or facade); the first such building is reported
 *   as `containingBuildingIndex`. A point in a courtyard HOLE is not inside the
 *   building, so the surrounding walls do block.
 * - Buildings whose roof is no higher than the observer contribute nothing.
 * - With `options.terrain`: the observer stands at ground(place) +
 *   `observerHeightM`. A building's base is the MEAN ground elevation under
 *   the vertices of its outline and its roof is `heightM` above that, so a
 *   building uphill blocks more and one downhill less (or not at all). The
 *   terrain's own skyline (see `computeTerrainSkyline`) is merged in; where
 *   the ground is the highest obstruction `blockerIndex` is `TERRAIN_BLOCKER`.
 * - Each bin holds the highest elevation angle found along the ray through the
 *   bin's centre azimuth, with the index of and distance to that obstruction.
 *   Ties keep the building that comes first in the collection.
 * - A building part so narrow or distant that it slips between two neighbouring
 *   bin-centre rays (it subtends less than one bin) would otherwise vanish; it
 *   is registered on the single bin containing its nearest point instead.
 */
export function computeHorizonProfile(
  place: LatLng,
  buildings: BuildingCollection,
  observerHeightM: number,
  options: HorizonOptions = {},
): HorizonProfile {
  const binCount = options.binCount ?? HORIZON_BINS;
  if (!Number.isInteger(binCount) || binCount < 1) {
    throw new RangeError(`binCount must be a positive integer, got ${binCount}`);
  }
  const maxDistanceM = options.maxDistanceM ?? 1000;
  const maxDistanceSq = maxDistanceM * maxDistanceM;

  // Per bin we track the largest SLOPE (rise / distance = tan of the elevation
  // angle): it orders obstructions exactly like the angle does, without an
  // arctangent per edge-ray hit. Float64, so ties are broken exactly (the
  // first building wins); converted to float32 degrees once at the end.
  const bestSlope = new Float64Array(binCount);
  const bestDistance = new Float64Array(binCount);
  const blockerIndex = new Int32Array(binCount).fill(-1);

  const features = buildings.features;
  const geometry = projectBuildings(place, buildings);
  const { xy, ringStart, partRingStart, buildingPartStart } = geometry;

  // Unit vectors of the bin-centre rays (x east, y north).
  const binWidthDeg = 360 / binCount;
  const rayX = new Float64Array(binCount);
  const rayY = new Float64Array(binCount);
  for (let bin = 0; bin < binCount; bin++) {
    const azimuth = (bin + 0.5) * binWidthDeg * DEG_TO_RAD;
    rayX[bin] = Math.sin(azimuth);
    rayY[bin] = Math.cos(azimuth);
  }

  // Terrain lives in its own local frame (around its own origin); buildings
  // are in the frame around `place`. Both are east/north tangent planes, so a
  // point (x, y) of ours is at (offsetX + x·scaleX, offsetY + y·scaleY) there.
  const terrain = options.terrain;
  let offsetX = 0;
  let offsetY = 0;
  let scaleX = 1;
  let scaleY = 1;
  let observerGround = 0;
  if (terrain !== undefined) {
    const offset = toLocalMeters(terrain.near.origin, place);
    const here = metersPerDegree(place.lat);
    const there = metersPerDegree(terrain.near.origin.lat);
    offsetX = offset.x;
    offsetY = offset.y;
    scaleX = there.lng / here.lng;
    scaleY = there.lat / here.lat;
    observerGround = terrainElevationAt(terrain, offsetX, offsetY);
  }

  let containingBuildingIndex = -1;

  for (const [b, feature] of features.entries()) {
    if (containsOrigin(geometry, b)) {
      if (containingBuildingIndex === -1) containingBuildingIndex = b;
      continue;
    }

    // How far the roof rises above the observer's eye. On flat ground that is
    // just the difference of the two heights; with terrain, add how much
    // higher (or lower) the building's base is than the ground under the
    // observer. (Kept as a sum of two differences so that flat terrain of any
    // elevation reproduces the no-terrain result bit for bit.)
    const firstPart = int32At(buildingPartStart, b);
    const endPart = int32At(buildingPartStart, b + 1);
    let rise = feature.properties.heightM - observerHeightM;
    if (terrain !== undefined) {
      let sum = 0;
      let count = 0;
      for (let p = firstPart; p < endPart; p++) {
        const outer = int32At(partRingStart, p);
        if (outer === int32At(partRingStart, p + 1)) continue;
        const first = int32At(ringStart, outer);
        let end = int32At(ringStart, outer + 1);
        // Do not count a closed ring's repeated first vertex twice.
        if (
          end - first > 1 &&
          float64At(xy, 2 * first) === float64At(xy, 2 * (end - 1)) &&
          float64At(xy, 2 * first + 1) === float64At(xy, 2 * (end - 1) + 1)
        ) {
          end--;
        }
        for (let v = first; v < end; v++) {
          const x = xy[2 * v];
          const y = xy[2 * v + 1];
          if (x === undefined || y === undefined) throw vertexOutOfBounds();
          sum += terrainElevationAt(terrain, offsetX + x * scaleX, offsetY + y * scaleY);
          count++;
        }
      }
      if (count > 0) rise = sum / count - observerGround + rise;
    }
    if (!(rise > 0) || !Number.isFinite(rise)) continue;

    for (let p = firstPart; p < endPart; p++) {
      // How many bin-centre rays hit this part, and its nearest point overall
      // (used only if no ray hits it).
      let hits = 0;
      let nearestSq = Infinity;
      let nearestX = 0;
      let nearestY = 0;

      const endRing = int32At(partRingStart, p + 1);
      for (let r = int32At(partRingStart, p); r < endRing; r++) {
        const start = int32At(ringStart, r);
        const count = int32At(ringStart, r + 1) - start;
        if (count < 2) continue;

        // Walk the ring as a closed loop. For a GeoJSON ring (first vertex
        // repeated at the end) the wrap-around edge is zero-length and skipped.
        // The reads in this loop are checked inline rather than through
        // `float64At`: it is the hottest loop of the engine, and the calls
        // would exhaust the JIT's inlining budget for this function.
        let ax = xy[2 * (start + count - 1)];
        let ay = xy[2 * (start + count - 1) + 1];
        if (ax === undefined || ay === undefined) throw vertexOutOfBounds();
        for (let v = 0; v < count; v++) {
          const bx = xy[2 * (start + v)];
          const by = xy[2 * (start + v) + 1];
          if (bx === undefined || by === undefined) throw vertexOutOfBounds();
          const ex = bx - ax;
          const ey = by - ay;
          const lengthSq = ex * ex + ey * ey;
          // Twice the signed area of (observer, a, b): > 0 when b is
          // counter-clockwise from a, i.e. at a SMALLER compass bearing.
          const cross = ax * by - ay * bx;

          // Skip degenerate edges and edges seen exactly end-on (they subtend
          // no angle; the neighbouring edges cover their end points).
          if (lengthSq >= MIN_EDGE_LENGTH_SQ && cross !== 0) {
            // Nearest point of the segment to the observer.
            let t = -(ax * ex + ay * ey) / lengthSq;
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            const nx = ax + t * ex;
            const ny = ay + t * ey;
            const distanceSq = nx * nx + ny * ny;

            if (distanceSq <= maxDistanceSq) {
              if (distanceSq < nearestSq) {
                nearestSq = distanceSq;
                nearestX = nx;
                nearestY = ny;
              }

              // Azimuth interval subtended by the edge, clockwise from `from`.
              // An edge that does not pass through the observer subtends less
              // than 180°, so the short way round is always the right one, and
              // the sign of `cross` says which end comes first.
              const azimuthA = Math.atan2(ax, ay) * RAD_TO_DEG;
              const azimuthB = Math.atan2(bx, by) * RAD_TO_DEG;
              let width = Math.abs(azimuthB - azimuthA);
              if (width > 180) width = 360 - width;
              const from = normalizeDeg(cross < 0 ? azimuthA : azimuthB);

              // Bins whose centre azimuth (k + 0.5) * binWidth lies in
              // [from, from + width]; k may run past binCount (wrap through north).
              const firstBin = Math.ceil(from / binWidthDeg - 0.5);
              const lastBin = Math.floor((from + width) / binWidthDeg - 0.5);
              const aCrossE = ax * ey - ay * ex;
              for (let k = firstBin; k <= lastBin; k++) {
                const bin = k % binCount;
                // Ray s·u meets the edge's line where s = (a × e) / (u × e).
                const ux = rayX[bin];
                const uy = rayY[bin];
                const best = bestSlope[bin];
                if (ux === undefined || uy === undefined || best === undefined) {
                  throw new RangeError(`computeHorizonProfile: bin ${bin} out of range`);
                }
                const distance = aCrossE / (ux * ey - uy * ex);
                if (!(distance > 0) || distance === Infinity) continue;
                hits++;
                const clamped = distance < MIN_DISTANCE_M ? MIN_DISTANCE_M : distance;
                const slope = rise / clamped;
                if (slope > best) {
                  bestSlope[bin] = slope;
                  bestDistance[bin] = clamped;
                  blockerIndex[bin] = b;
                }
              }
            }
          }

          ax = bx;
          ay = by;
        }
      }

      // Thin / distant part that fell between bin centres: keep it visible on
      // the bin its nearest point lies in.
      if (hits === 0 && nearestSq !== Infinity) {
        const azimuth = normalizeDeg(Math.atan2(nearestX, nearestY) * RAD_TO_DEG);
        const bin = Math.min(binCount - 1, Math.floor(azimuth / binWidthDeg));
        const clamped = Math.max(Math.sqrt(nearestSq), MIN_DISTANCE_M);
        const slope = rise / clamped;
        if (slope > float64At(bestSlope, bin)) {
          bestSlope[bin] = slope;
          bestDistance[bin] = clamped;
          blockerIndex[bin] = b;
        }
      }
    }
  }

  // The ground itself. It wins a bin only where it is strictly steeper than
  // every building there.
  if (terrain !== undefined) {
    const ground = computeTerrainSkyline(terrain, offsetX, offsetY, observerHeightM, binCount);
    for (const [bin, groundSlope] of ground.slope.entries()) {
      if (groundSlope > float64At(bestSlope, bin)) {
        bestSlope[bin] = groundSlope;
        bestDistance[bin] = float64At(ground.distanceM, bin);
        blockerIndex[bin] = TERRAIN_BLOCKER;
      }
    }
  }

  const elevationDeg = Float32Array.from(bestSlope, (slope) => Math.atan(slope) * RAD_TO_DEG);

  return {
    binCount,
    elevationDeg,
    blockerIndex,
    blockerDistanceM: Float32Array.from(bestDistance),
    containingBuildingIndex,
    observerHeightM,
  };
}

/**
 * Index of the bin covering `azimuthDeg` (any real number of degrees; it is
 * normalised first). Returns -1 for a non-finite azimuth.
 */
export function horizonBinFor(profile: HorizonProfile, azimuthDeg: number): number {
  if (!Number.isFinite(azimuthDeg)) return -1;
  const bin = Math.floor((normalizeDeg(azimuthDeg) * profile.binCount) / 360);
  return bin >= profile.binCount ? profile.binCount - 1 : bin;
}

/** Skyline elevation angle, degrees, in the direction `azimuthDeg` (0 = open sky). */
export function horizonElevationAt(profile: HorizonProfile, azimuthDeg: number): number {
  const bin = horizonBinFor(profile, azimuthDeg);
  return bin < 0 ? 0 : float32At(profile.elevationDeg, bin);
}

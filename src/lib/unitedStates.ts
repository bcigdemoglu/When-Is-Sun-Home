/** Is a spot in the United States? One rule for everything that exists only there. */
import type { LatLng } from "@/lib/types";

interface Box {
  south: number;
  north: number;
  west: number;
  east: number;
}

/**
 * The United States as generous boxes: no place in it may fall outside, so
 * the boxes take in some of Canada, Mexico and the sea.
 */
const UNITED_STATES: readonly Box[] = [
  // The lower 48 states, in two pieces: east of Florida the coast only begins
  // at the Carolinas (south of there lie the Bahamas).
  { south: 24.4, north: 49.4, west: -125, east: -79.9 },
  { south: 33, north: 49.4, west: -79.9, east: -66.9 },
  // Alaska, to the end of the Aleutians this side of the date line.
  { south: 51, north: 71.5, west: -180, east: -129.9 },
  // Hawaii.
  { south: 18.8, north: 22.4, west: -160.4, east: -154.7 },
  // Puerto Rico and the U.S. Virgin Islands.
  { south: 17.6, north: 18.6, west: -67.4, east: -64.5 },
  // Guam.
  { south: 13.2, north: 13.7, west: 144.6, east: 145 },
];

/** In (or just outside) the United States. False for a spot that is not a number. */
export function inUnitedStates({ lat, lng }: LatLng): boolean {
  return UNITED_STATES.some(
    (box) => lat >= box.south && lat <= box.north && lng >= box.west && lng <= box.east,
  );
}

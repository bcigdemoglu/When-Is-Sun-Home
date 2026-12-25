/**
 * Links to Google Maps in its documented format, which needs no key and opens
 * the app on a phone that has it, else the website
 * (https://developers.google.com/maps/documentation/urls/get-started).
 * Coordinates, never an address or a name: a name can be another place's.
 * Only links: nothing is ever requested from Google.
 */
import type { LatLng } from "@/lib/types";

const at = ({ lat, lng }: LatLng): string => `${lat.toFixed(5)},${lng.toFixed(5)}`;
const link = (action: "search" | "dir", query: Record<string, string>): string =>
  `https://www.google.com/maps/${action}/?${new URLSearchParams({ api: "1", ...query }).toString()}`;

/** The spot, as a pin. */
export const googleMapsUrl = (spot: LatLng): string => link("search", { query: at(spot) });

/** Driving directions to the spot, from wherever the person is. */
export const googleDriveUrl = (spot: LatLng): string =>
  link("dir", { destination: at(spot), travelmode: "driving" });

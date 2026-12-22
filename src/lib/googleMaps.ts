import type { LatLng } from "@/lib/types";

/**
 * The spot in Google Maps, as a pin: Google's documented link format, which
 * needs no key and opens the app on a phone that has it, else the website
 * (https://developers.google.com/maps/documentation/urls/get-started).
 * The coordinates, not the address, so it is this very pin. Only a link:
 * nothing is ever requested from Google.
 */
export function googleMapsUrl({ lat, lng }: LatLng): string {
  const query = new URLSearchParams({ api: "1", query: `${lat.toFixed(5)},${lng.toFixed(5)}` });
  return `https://www.google.com/maps/search/?${query.toString()}`;
}

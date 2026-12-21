import type { LatLng, Place } from "@/lib/types";

/** One geocoder result, shaped the same whichever service found it. */
export type PlaceSuggestion = Place & {
  /**
   * Stable within one result list, e.g. "W259269865" (Photon),
   * "nominatim:W259269865" or "coord:37.79000,-122.43000".
   */
  id: string;
  /** Primary line: the place name, or "housenumber street". */
  label: string;
  /** Secondary line: street / city / state / country. May be empty. */
  detail: string;
  /**
   * The parts of the address as the geocoder gave them — what a listing
   * link's address is checked against (see `./listingMatch`). Absent on
   * suggestions that are not from a geocoder (typed coordinates).
   */
  address?: SuggestionAddress;
  /**
   * True when the position is worked out, not mapped: the geocoder knows the
   * range of house numbers along the street and placed this one between its
   * ends (Nominatim does, from US census data). The right stretch of the
   * right street, possibly a few doors off.
   */
  approximate?: boolean;
};

/** A suggestion's address in parts. Every part may be missing. */
export interface SuggestionAddress {
  houseNumber?: string | undefined;
  street?: string | undefined;
  /** The names the place goes by: city, district, neighbourhood (never the county). */
  places: string[];
  state?: string | undefined;
  postcode?: string | undefined;
  /** ISO 3166-1 alpha-2, lower case. */
  countryCode?: string | undefined;
}

/** Options are passed on from callers that may not have them: each may be `undefined`. */
export interface SearchPlacesOptions {
  signal?: AbortSignal | undefined;
  /** Maximum number of suggestions (default 6). */
  limit?: number | undefined;
  /** Prefer results near this point. */
  bias?: LatLng | undefined;
  fetchImpl?: typeof fetch | undefined;
}

export interface ReverseGeocodeOptions {
  signal?: AbortSignal | undefined;
  fetchImpl?: typeof fetch | undefined;
}

export const DEFAULT_SEARCH_LIMIT = 6;
/**
 * Decimal places of the position sent for reverse geocoding: 4 places is
 * about 11 m, enough to find the address and no more exact than that.
 */
export const REVERSE_GEOCODE_DECIMALS = 4;

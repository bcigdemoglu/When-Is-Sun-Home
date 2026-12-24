/**
 * `q=`: an address, "lat, lng", or a listing link, turned into a spot for the
 * report. A listing link is only READ for the address in its own text
 * (`parseListingLink`): nothing is ever asked of a listing site. Addresses
 * are looked up in the City of Portland's own list when they are in Portland
 * (`portlandAddress.ts`), and else with Photon (OpenStreetMap) — never
 * Nominatim, whose policy does not allow a server to geocode for others.
 */
import { parseListingLink } from "@/lib/geocode/listingLink";
import { findListingMatch } from "@/lib/geocode/listingMatch";
import { parseCoordinates, searchPlaces } from "@/lib/geocode/photon";
import { findPortlandAddress, PORTLAND_ADDRESS_ATTRIBUTION } from "@/lib/geocode/portlandAddress";
import type { PlaceSuggestion } from "@/lib/geocode/types";
import type { Place } from "@/lib/types";
import type { Lookup } from "./document";

/** Longest query passed on to the geocoder. */
export const QUERY_MAX = 200;
export const CANDIDATES_MAX = 5;
export const GEOCODER_ATTRIBUTION = "Address lookup: Photon, © OpenStreetMap contributors";

export type Resolution =
  | {
      kind: "place";
      place: Place;
      /** How sure: an exact match (a listing link's address, or the text's), typed coordinates, or the geocoder's first answer. */
      how: Lookup["how"];
      /** Whose lookup found it; "" when nobody was asked. */
      attribution: string;
      /** The other answers the geocoder gave, nearest-ranked first. */
      others: PlaceSuggestion[];
    }
  | { kind: "candidates"; candidates: PlaceSuggestion[]; reason: string }
  | { kind: "not-found"; reason: string }
  | { kind: "unavailable"; reason: string };

export function normalizeQuery(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, QUERY_MAX);
}

export async function resolvePlaceQuery(
  raw: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<Resolution> {
  const q = normalizeQuery(raw);
  if (q === "") return { kind: "not-found", reason: "The query is empty." };

  const coordinates = parseCoordinates(q);
  if (coordinates) {
    return {
      kind: "place",
      place: coordinates,
      how: "coordinates",
      attribution: "",
      others: [],
    };
  }

  const listing = parseListingLink(q);
  if (listing?.kind === "no-address") {
    return {
      kind: "not-found",
      reason: `This ${listing.site} link does not spell out an address (nothing is ever fetched from listing sites). Pass the street address as q instead.`,
    };
  }

  const wanted = listing ? listing.query : q;
  const house = await findPortlandAddress(wanted, fetchImpl, signal);
  if (house) {
    return {
      kind: "place",
      place: house.place,
      how: !house.zipAgrees ? "zip_differs" : listing ? "listing_match" : "address_match",
      attribution: PORTLAND_ADDRESS_ATTRIBUTION,
      others: [],
    };
  }

  let suggestions: PlaceSuggestion[];
  try {
    suggestions = await searchPlaces(wanted, {
      fetchImpl,
      signal,
      limit: CANDIDATES_MAX + 1,
    });
  } catch {
    return {
      kind: "unavailable",
      reason:
        "The address lookup did not answer just now. Retry shortly, or pass lat and lng instead.",
    };
  }
  const [first, ...rest] = suggestions;
  if (first === undefined) {
    return {
      kind: "not-found",
      reason: `No place found for “${q}”. Try the full address with city and state, or lat and lng.`,
    };
  }

  if (listing) {
    const match = findListingMatch(listing, suggestions);
    if (match) {
      return {
        kind: "place",
        place: { lat: match.lat, lng: match.lng, name: listing.address },
        how: "listing_match",
        attribution: GEOCODER_ATTRIBUTION,
        others: [],
      };
    }
    return {
      kind: "candidates",
      candidates: suggestions.slice(0, CANDIDATES_MAX),
      reason: `No result is clearly the listing's address (${listing.address}). Pick one:`,
    };
  }

  return {
    kind: "place",
    place: {
      lat: first.lat,
      lng: first.lng,
      ...(first.name !== undefined ? { name: first.name } : {}),
    },
    how: "best_guess",
    attribution: GEOCODER_ATTRIBUTION,
    others: rest.slice(0, CANDIDATES_MAX - 1),
  };
}

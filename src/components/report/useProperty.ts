"use client";

/**
 * Everything the report's Property section asks the City of Portland for,
 * fetched only once the section has been opened (`enabled`), each answer
 * cached per place by TanStack Query, every failure quiet (a part says it
 * could not load and offers to try again).
 *
 * Host: www.portlandmaps.com only (see `lib/property/portland.ts`, including
 * the owner-address privacy rule). Never a listing site, never Esri.
 */
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  buildingsUrl,
  chooseRecord,
  cityLimitsUrl,
  isPortland,
  floodUrl,
  landslideDepositsUrl,
  landslideUrl,
  lidsUrl,
  liquefactionUrl,
  neighborhoodNameUrl,
  parseBuildings,
  parseCityName,
  parseFlood,
  parseInside,
  parseLandslideDeposits,
  parseLids,
  parseLiquefaction,
  parseNeighborhoodName,
  parsePermits,
  parsePropertyRecords,
  parseSchools,
  parseStreetSegments,
  parseWaivers,
  parseZoning,
  pavementUrl,
  permitsUrl,
  propertyTaxlotUrl,
  schoolsUrl,
  waiversUrl,
  wildfireUrl,
  zoningUrl,
  type Building,
  type FloodZone,
  type LandslideDeposit,
  type Lid,
  type Permit,
  type PropertyRecord,
  type Schools,
  type StreetSegment,
  type Susceptibility,
  type Waiver,
  type Zoning,
} from "@/lib/property/portland";
import { inPortland, parseStreetAddress } from "@/lib/trees/portland";
import type { Place } from "@/lib/types";
import { CITY_QUERY_DEFAULTS, createCityFetcher, loadable } from "./cityFetch";
import type { Loadable } from "./treesModel";

export interface PropertyLot {
  /** The account the report is about. */
  record: PropertyRecord;
  /** Tax accounts on the lot (more than one: condominiums, or a shared lot). */
  accounts: number;
}

export interface PropertyData {
  /** Near Portland at all (nothing is asked elsewhere). */
  inCity: boolean;
  /** The city whose limits hold the pin: the records below are asked only inside Portland's. */
  city: Loadable<string | null>;
  /** Null: no lot under the pin. */
  lot: Loadable<PropertyLot | null>;
  buildings: Loadable<Building[]>;
  permits: Loadable<{ permits: Permit[]; truncated: boolean }>;
  zoning: Loadable<Zoning | null>;
  flood: Loadable<FloodZone | null>;
  landslide: Loadable<boolean>;
  liquefaction: Loadable<Susceptibility | null>;
  wildfire: Loadable<boolean>;
  schools: Loadable<Schools | null>;
  neighborhood: Loadable<string | null>;
  deposits: Loadable<LandslideDeposit[]>;
  waivers: Loadable<Waiver[]>;
  lids: Loadable<Lid[]>;
  /** Street segments near the pin (see `streetInFront`). */
  streets: Loadable<StreetSegment[]>;
  /** Ask again for whatever failed. */
  retry(): void;
}

/** This section's own queue to the city's server. */
const fetchCityJson = createCityFetcher();

export function useProperty(place: Place, enabled: boolean): PropertyData {
  const inCity = inPortland(place);
  // To the nearest metre or so: the same spot is one cache entry.
  const lat = Number(place.lat.toFixed(5));
  const lng = Number(place.lng.toFixed(5));
  const spot = useMemo(() => ({ lat, lng }), [lat, lng]);
  const wanted = place.name ?? "";

  // The box around Portland holds suburbs too (whose lots are in the county's
  // layer, but whose permits, zoning and streets are not): the city limits decide.
  const city = useQuery({
    queryKey: ["property", "city", lat, lng],
    enabled: enabled && inCity,
    queryFn: async ({ signal }) => parseCityName(await fetchCityJson(cityLimitsUrl(spot), signal)),
    ...CITY_QUERY_DEFAULTS,
  });
  const asked = enabled && inCity && city.isSuccess && isPortland(city.data);

  const at = <T>(name: string, url: (s: typeof spot) => string, parse: (a: unknown) => T) => ({
    queryKey: ["property", name, lat, lng],
    enabled: asked,
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      parse(await fetchCityJson(url(spot), signal)),
    ...CITY_QUERY_DEFAULTS,
  });

  const lot = useQuery({
    queryKey: ["property", "lot", lat, lng, wanted],
    enabled: asked,
    queryFn: async ({ signal }): Promise<PropertyLot | null> => {
      const records = parsePropertyRecords(await fetchCityJson(propertyTaxlotUrl(spot), signal));
      const record = chooseRecord(records, parseStreetAddress(wanted));
      return record ? { record, accounts: records.length } : null;
    },
    ...CITY_QUERY_DEFAULTS,
  });
  const stateId = lot.data?.record.stateId ?? null;
  const buildings = useQuery({
    queryKey: ["property", "buildings", stateId],
    enabled: asked && stateId !== null,
    queryFn: async ({ signal }) =>
      parseBuildings(await fetchCityJson(buildingsUrl(stateId as string), signal)),
    ...CITY_QUERY_DEFAULTS,
  });
  const permits = useQuery({
    queryKey: ["property", "permits", stateId],
    enabled: asked && stateId !== null,
    queryFn: async ({ signal }) =>
      parsePermits(await fetchCityJson(permitsUrl(stateId as string), signal)),
    ...CITY_QUERY_DEFAULTS,
  });
  const zoning = useQuery(at("zoning", zoningUrl, parseZoning));
  const flood = useQuery(at("flood", floodUrl, parseFlood));
  const landslide = useQuery(at("landslide", landslideUrl, parseInside));
  const liquefaction = useQuery(at("liquefaction", liquefactionUrl, parseLiquefaction));
  const wildfire = useQuery(at("wildfire", wildfireUrl, parseInside));
  const schools = useQuery(at("schools", schoolsUrl, parseSchools));
  const neighborhood = useQuery(at("neighborhood", neighborhoodNameUrl, parseNeighborhoodName));
  const deposits = useQuery(at("deposits", landslideDepositsUrl, parseLandslideDeposits));
  const waivers = useQuery(at("waivers", waiversUrl, parseWaivers));
  const lids = useQuery(at("lids", lidsUrl, parseLids));
  const streets = useQuery(at("streets", pavementUrl, parseStreetSegments));

  const lotState = loadable(lot, asked);
  // The lot's own records wait for the lot; with no lot there is nothing to ask.
  const ofLot = <T>(query: Parameters<typeof loadable<T>>[0]): Loadable<T> => {
    if (lotState.state !== "ready")
      return lotState.state === "none" ? lotState : { state: lotState.state };
    return lotState.value ? loadable(query, asked) : { state: "none" };
  };

  const queries = [
    city,
    lot,
    buildings,
    permits,
    zoning,
    flood,
    landslide,
    liquefaction,
    wildfire,
    schools,
    neighborhood,
    deposits,
    waivers,
    lids,
    streets,
  ];
  return {
    inCity,
    city: loadable(city, enabled && inCity),
    lot: lotState,
    buildings: ofLot(buildings),
    permits: ofLot(permits),
    zoning: loadable(zoning, asked),
    flood: loadable(flood, asked),
    landslide: loadable(landslide, asked),
    liquefaction: loadable(liquefaction, asked),
    wildfire: loadable(wildfire, asked),
    schools: loadable(schools, asked),
    neighborhood: loadable(neighborhood, asked),
    deposits: loadable(deposits, asked),
    waivers: loadable(waivers, asked),
    lids: loadable(lids, asked),
    streets: loadable(streets, asked),
    retry: () => {
      for (const query of queries) if (query.isError) void query.refetch();
    },
  };
}

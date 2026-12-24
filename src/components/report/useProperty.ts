"use client";

/**
 * Everything the report's Property section asks the City of Portland and the county for,
 * fetched only once the section has been opened (`enabled`), each answer
 * cached per place by TanStack Query, every failure quiet (a part says it
 * could not load and offers to try again).
 *
 * WHAT is asked, in which order, lives in `PROPERTY_PLAN`
 * (`lib/report/propertyPlan.ts`), which the server runs too: this hook only
 * runs its steps as queries.
 */
import { useMemo } from "react";
import {
  PROPERTY_PLAN,
  propertyInput,
  type PropertyData as PlanData,
  type PropertyRecords,
  type PropertyStates,
} from "@/lib/report/propertyPlan";
import type { Step } from "@/lib/report/plan";
import type { Place } from "@/lib/types";
import { createCityFetcher } from "./cityFetch";
import { retryFailed, usePlanStep, type PlanStepResult } from "./usePlanStep";

export type { PropertyLot } from "@/lib/report/propertyPlan";

export interface PropertyData extends PlanData {
  /** Ask again for whatever failed. */
  retry: () => void;
}

/** This section's own queue to the city's server. */
const fetchCityJson = createCityFetcher();

type PropertyStep<K extends keyof PropertyRecords> = Step<
  ReturnType<typeof propertyInput>,
  PropertyRecords,
  K
>;
function step<K extends keyof PropertyRecords>(id: K): PropertyStep<K> {
  const found = PROPERTY_PLAN.find(
    (candidate): candidate is PropertyStep<K> => candidate.id === id,
  );
  if (found === undefined) throw new Error(`The property plan has no step "${id}"`);
  return found;
}

const S = {
  city: step("city"),
  lot: step("lot"),
  buildings: step("buildings"),
  permits: step("permits"),
  county: step("county"),
  countyThen: step("countyThen"),
  rentals: step("rentals"),
  otherHouses: step("otherHouses"),
  zoning: step("zoning"),
  flood: step("flood"),
  landslide: step("landslide"),
  liquefaction: step("liquefaction"),
  wildfire: step("wildfire"),
  schools: step("schools"),
  neighborhood: step("neighborhood"),
  deposits: step("deposits"),
  waivers: step("waivers"),
  lids: step("lids"),
  streets: step("streets"),
};

export function useProperty(place: Place, enabled: boolean): PropertyData {
  const { lat, lng, name } = place;
  const input = useMemo(
    () => propertyInput({ lat, lng, ...(name !== undefined ? { name } : {}) }),
    [lat, lng, name],
  );
  const go = enabled;
  const f = fetchCityJson;
  // One hook per step, in the plan's order: each reads the states before it.
  const city = usePlanStep(S.city, input, {}, go, f);
  const lot = usePlanStep(S.lot, input, { city: city.state }, go, f);
  const before: Partial<PropertyStates> = { city: city.state, lot: lot.state };
  const buildings = usePlanStep(S.buildings, input, before, go, f);
  const permits = usePlanStep(S.permits, input, before, go, f);
  const county = usePlanStep(S.county, input, before, go, f);
  const countyThen = usePlanStep(S.countyThen, input, before, go, f);
  const rentals = usePlanStep(S.rentals, input, before, go, f);
  const otherHouses = usePlanStep(S.otherHouses, input, before, go, f);
  const zoning = usePlanStep(S.zoning, input, before, go, f);
  const flood = usePlanStep(S.flood, input, before, go, f);
  const landslide = usePlanStep(S.landslide, input, before, go, f);
  const liquefaction = usePlanStep(S.liquefaction, input, before, go, f);
  const wildfire = usePlanStep(S.wildfire, input, before, go, f);
  const schools = usePlanStep(S.schools, input, before, go, f);
  const neighborhood = usePlanStep(S.neighborhood, input, before, go, f);
  const deposits = usePlanStep(S.deposits, input, before, go, f);
  const waivers = usePlanStep(S.waivers, input, before, go, f);
  const lids = usePlanStep(S.lids, input, before, go, f);
  const streets = usePlanStep(S.streets, input, before, go, f);

  const steps: PlanStepResult<unknown>[] = [
    city,
    lot,
    buildings,
    permits,
    county,
    countyThen,
    rentals,
    otherHouses,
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
    inCity: input.inCity,
    city: city.state,
    lot: lot.state,
    buildings: buildings.state,
    permits: permits.state,
    county: county.state,
    countyThen: countyThen.state,
    rentals: rentals.state,
    otherHouses: otherHouses.state,
    zoning: zoning.state,
    flood: flood.state,
    landslide: landslide.state,
    liquefaction: liquefaction.state,
    wildfire: wildfire.state,
    schools: schools.state,
    neighborhood: neighborhood.state,
    deposits: deposits.state,
    waivers: waivers.state,
    lids: lids.state,
    streets: streets.state,
    retry: () => {
      retryFailed(steps);
    },
  };
}

/**
 * The Property section's questions to the City of Portland, in order: the
 * city limits first (the box around Portland holds suburbs whose lots are in
 * the county's layer but whose permits, zoning and streets are not), then
 * the lot, then the lot's own records; the point questions (zoning, hazards,
 * schools, …) only inside the city. Run by the browser (`useProperty`) and
 * the server (`loadPropertyData`) alike.
 *
 * Hosts: www.portlandmaps.com (`lib/property/portland.ts`) and, for the deed, the county's own
 * www3.multco.us (`lib/property/county.ts`). Never a listing site, never Esri.
 */
import {
  countyRollThenUrl,
  countyRollUrl,
  parseCountyRoll,
  type CountyRoll,
} from "@/lib/property/county";
import { mailGoes } from "@/lib/property/occupancy";
import {
  mailToAskAbout,
  parseOtherHouses,
  parseRentalPermits,
  rentalPermitsUrl,
  sameMailUrl,
  type RentalPermit,
} from "@/lib/property/rentals";
import {
  buildingsUrl,
  chooseRecord,
  cityLimitsUrl,
  floodUrl,
  isPortland,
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
import type { LatLng, Place } from "@/lib/types";
import {
  after,
  ask,
  NONE,
  runPlan,
  type Decision,
  type JsonFetcher,
  type Loadable,
  type Plan,
  type States,
} from "./plan";

export interface PropertyLot {
  /** The account the report is about. */
  record: PropertyRecord;
  /** Tax accounts on the lot (more than one: condominiums, or a shared lot). */
  accounts: number;
}

/** What each question answers. */
export interface PropertyRecords {
  /** The city whose limits hold the pin: the records below are asked only inside Portland's. */
  city: string | null;
  /** Null: no lot under the pin. */
  lot: PropertyLot | null;
  buildings: Building[];
  permits: { permits: Permit[]; truncated: boolean };
  /** The county's roll for the house: its latest deed and exemptions. Null: not in it. */
  county: CountyRoll | null;
  /** The same as it stood in August 2025, which names the owner before a newer deed. */
  countyThen: CountyRoll | null;
  /** Short-term-rental permits since April 2024. */
  rentals: RentalPermit[];
  /** Other houses whose tax bill goes where this owner's does, when that is not here. */
  otherHouses: number;
  zoning: Zoning | null;
  flood: FloodZone | null;
  landslide: boolean;
  liquefaction: Susceptibility | null;
  wildfire: boolean;
  schools: Schools | null;
  neighborhood: string | null;
  deposits: LandslideDeposit[];
  waivers: Waiver[];
  lids: Lid[];
  /** Street segments near the pin (see `streetInFront`). */
  streets: StreetSegment[];
}

export interface PropertyInput {
  /** To the nearest metre or so: the same spot is one cache entry. */
  spot: LatLng;
  /** The place's name: picks the account on a lot with several (`chooseRecord`). */
  wanted: string;
  /** Near Portland at all (nothing is asked elsewhere). */
  inCity: boolean;
}

export type PropertyStates = States<PropertyRecords>;

/** Everything the Property card shows, as the browser and the server both hand it over. */
export interface PropertyData extends PropertyStates {
  inCity: boolean;
}

export function propertyInput(place: Place): PropertyInput {
  return {
    spot: { lat: Number(place.lat.toFixed(5)), lng: Number(place.lng.toFixed(5)) },
    wanted: place.name ?? "",
    inCity: inPortland(place),
  };
}

type Before = Partial<PropertyStates>;

/** Inside the city limits: the city's own records may be asked for. */
function inCityLimits<T>(before: Before, then: () => Decision<T>): Decision<T> {
  return after(before.city, (city) => (isPortland(city) ? then() : NONE));
}

/** A point question about the spot, asked only inside the city limits. */
function atSpot<K extends keyof PropertyRecords>(
  id: K,
  url: (spot: LatLng) => string,
  parse: (json: unknown) => PropertyRecords[K],
) {
  return {
    id,
    decide: ({ spot }: PropertyInput, before: Before): Decision<PropertyRecords[K]> =>
      inCityLimits(before, () => ask(["property", id, spot.lat, spot.lng], url(spot), parse)),
  };
}

/** A record of the lot itself: waits for the lot, and there is none without one. */
function ofLot<K extends keyof PropertyRecords>(
  id: K,
  url: (stateId: string) => string,
  parse: (json: unknown) => PropertyRecords[K],
) {
  return {
    id,
    decide: (_input: PropertyInput, before: Before): Decision<PropertyRecords[K]> =>
      after(before.lot, (lot) => {
        const stateId = lot?.record.stateId ?? null;
        return stateId === null ? NONE : ask(["property", id, stateId], url(stateId), parse);
      }),
  };
}

/** The county's roll for the house, by its property id. */
function ofRoll(id: "county" | "countyThen", url: (propertyId: string) => string) {
  return {
    id,
    decide: (_input: PropertyInput, before: Before): Decision<CountyRoll | null> =>
      after(before.lot, (lot) => {
        const propertyId = lot?.record.propertyId ?? null;
        return propertyId === null
          ? NONE
          : ask(["property", id, propertyId], url(propertyId), parseCountyRoll);
      }),
  };
}

/** Where the lot's answer is cached. */
export const lotKey = ({ spot, wanted }: PropertyInput): (string | number)[] => [
  "property",
  "lot",
  spot.lat,
  spot.lng,
  wanted,
];

export const PROPERTY_PLAN: Plan<PropertyInput, PropertyRecords> = [
  {
    id: "city",
    decide: ({ spot, inCity }) =>
      inCity
        ? ask(["property", "city", spot.lat, spot.lng], cityLimitsUrl(spot), parseCityName)
        : NONE,
  },
  {
    id: "lot",
    decide: (input, before) =>
      inCityLimits(before, () =>
        ask(lotKey(input), propertyTaxlotUrl(input.spot), (json) => {
          const records = parsePropertyRecords(json);
          const record = chooseRecord(records, parseStreetAddress(input.wanted));
          return record ? { record, accounts: records.length } : null;
        }),
      ),
  },
  ofLot("buildings", buildingsUrl, parseBuildings),
  ofLot("permits", permitsUrl, parsePermits),
  ofRoll("county", countyRollUrl),
  ofRoll("countyThen", countyRollThenUrl),
  {
    id: "rentals",
    decide: (_input, before) =>
      after(before.lot, (lot) => {
        const address = lot?.record.siteAddress ?? "";
        return address === ""
          ? NONE
          : ask(["property", "rentals", address], rentalPermitsUrl(address), parseRentalPermits);
      }),
  },
  {
    id: "otherHouses",
    decide: (_input, before) =>
      after(before.lot, (lot) => {
        const mail = lot === null ? null : mailToAskAbout(lot.record);
        return lot === null || mail === null || mailGoes(mail, lot.record) === "here"
          ? NONE
          : ask(
              ["property", "otherHouses", mail.street, mail.zip],
              sameMailUrl(mail),
              parseOtherHouses,
            );
      }),
  },
  atSpot("zoning", zoningUrl, parseZoning),
  atSpot("flood", floodUrl, parseFlood),
  atSpot("landslide", landslideUrl, parseInside),
  atSpot("liquefaction", liquefactionUrl, parseLiquefaction),
  atSpot("wildfire", wildfireUrl, parseInside),
  atSpot("schools", schoolsUrl, parseSchools),
  atSpot("neighborhood", neighborhoodNameUrl, parseNeighborhoodName),
  atSpot("deposits", landslideDepositsUrl, parseLandslideDeposits),
  atSpot("waivers", waiversUrl, parseWaivers),
  atSpot("lids", lidsUrl, parseLids),
  atSpot("streets", pavementUrl, parseStreetSegments),
];

/** The server's run of the plan: the same questions, the same answers, all at once. */
export async function loadPropertyData(
  place: Place,
  fetchJson: JsonFetcher,
  signal: AbortSignal,
): Promise<PropertyData> {
  const input = propertyInput(place);
  return { inCity: input.inCity, ...(await runPlan(PROPERTY_PLAN, input, fetchJson, signal)) };
}

/**
 * What the "Lived in or rented" part reads beside the lot; null while any of
 * it is on its way. An answer that failed does not hold back the others: the
 * part says what is missing.
 */
export function occupancyInputs(
  data: Pick<PropertyData, "permits" | "county" | "countyThen" | "rentals" | "otherHouses">,
): {
  permits: Permit[];
  now: CountyRoll | null;
  then: CountyRoll | null;
  rentals: RentalPermit[];
  otherHouses: number | null;
  cityMissing: boolean;
} | null {
  const { permits, county, countyThen, rentals, otherHouses } = data;
  const all = [permits, county, countyThen, rentals, otherHouses];
  if (all.some(({ state }) => state === "loading")) return null;
  return {
    permits: readyOr(permits, { permits: [], truncated: false }).permits,
    now: readyOr(county, null),
    then: readyOr(countyThen, null),
    rentals: readyOr(rentals, []),
    otherHouses: readyOr(otherHouses, null),
    cityMissing: permits.state === "error" || rentals.state === "error",
  };
}

/** A value, or `fallback` until it is ready. */
export function readyOr<T>(value: Loadable<T>, fallback: T): T {
  return value.state === "ready" ? value.value : fallback;
}

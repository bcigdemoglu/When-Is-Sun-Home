/**
 * The City of Portland's public records of a property, as the report's
 * Property section reads them: where to ask, and what the answers mean.
 * Pure: places in, addresses out; JSON in, plain objects out. No React, DOM
 * or network here (the fetching is in `components/report/useProperty.ts`).
 *
 * Every service is the city's own, on www.portlandmaps.com: public, free,
 * no key, open to browsers. (The city's `/api/` needs a key, which this app
 * does not have.) Never an Esri / arcgis.com host.
 *
 *  - The county's taxlot record (Metro RLIS, via the city): the market
 *    values of the last three rolls, the most recent sale, the owner of
 *    record, the building's year, size and units, the lot.
 *    Everything in it is public record and may be asked for and shown,
 *    the owner's mailing address included (where the tax bill goes says a
 *    lot about whether the owner lives in the house).
 *  - Buildings: the city's building footprints with their facts.
 *  - Every permit and case on the lot (building and trade permits, code
 *    enforcement, tree permits, land-use reviews), back to the 1990s.
 *  - Zoning, natural hazards, school attendance areas, the neighborhood.
 *
 * A record is what the city has on file, nothing more: no permit on file is
 * not proof that no work was done.
 */
import type { LatLng } from "@/lib/types";
import {
  NEIGHBORHOODS_SERVICE,
  TAXLOTS_SERVICE,
  exceededTransferLimitOf,
  featuresOf,
  parseStreetAddress,
  sameAddress,
  titleCase,
  type StreetAddress,
} from "@/lib/trees/portland";

// ─── Where ─────────────────────────────────────────────────────────────────

const HOST = "https://www.portlandmaps.com";
const OPEN_DATA = `${HOST}/od/rest/services`;
const PUBLIC = `${HOST}/arcgis/rest/services/Public`;

export const BUILDINGS_SERVICE = `${OPEN_DATA}/COP_OpenData_Property/MapServer/184/query`;
export const PERMITS_SERVICE = `${PUBLIC}/BDS_Permit/MapServer/22/query`;
export const ZONING_SERVICE = `${OPEN_DATA}/COP_OpenData_ZoningCode/MapServer/16/query`;
export const FLOOD_SERVICE = `${OPEN_DATA}/COP_OpenData_PublicSafetyHazards/MapServer/116/query`;
export const LANDSLIDE_SERVICE = `${OPEN_DATA}/COP_OpenData_PublicSafetyHazards/MapServer/1422/query`;
export const LIQUEFACTION_SERVICE = `${PUBLIC}/Natural_Hazards/MapServer/64/query`;
export const WILDFIRE_SERVICE = `${PUBLIC}/Natural_Hazards/MapServer/23/query`;
export const SCHOOLS_SERVICE = `${OPEN_DATA}/COP_OpenData_Boundary/MapServer/12/query`;
/** City limits: the records here cover the City of Portland only (the suburbs are not in them). */
export const CITY_LIMITS_SERVICE = `${OPEN_DATA}/COP_OpenData_Boundary/MapServer/10/query`;
/** Mapped past landslides (DOGAMI's inventory), not the city's regulatory area. */
export const LANDSLIDE_DEPOSITS_SERVICE = `${PUBLIC}/Hazard/MapServer/2/query`;
/** Recorded waivers of the right to object to a future street or storm assessment. */
export const WAIVERS_SERVICE = `${PUBLIC}/PBOT_Planning/MapServer/75/query`;
/** Local Improvement Districts: owners share the cost of building a street or a sewer. */
export const LIDS_SERVICE = `${OPEN_DATA}/COP_OpenData_PlanningDevelopment/MapServer/22/query`;
/** Street pavement: condition, surface, and who maintains it. */
export const PAVEMENT_SERVICE = `${PUBLIC}/PBOT_Assets/MapServer/139/query`;
/** Street segments this close to the pin are looked at for "the street in front". */
export const STREET_RADIUS_M = 35;

/** The taxlot fields the Property section uses (any public field may be added). */
export const PROPERTY_TAXLOT_FIELDS = [
  "STATE_ID",
  "PROPERTYID",
  "SITEADDR",
  "SITECITY",
  "SITEZIP",
  "LEGAL_DESC",
  "PRPCD_DESC",
  "YEARBUILT",
  "BLDGSQFT",
  "BEDROOMS",
  "FLOORS",
  "UNITS",
  "MKTVALYR1",
  "LANDVAL1",
  "BLDGVAL1",
  "TOTALVAL1",
  "MKTVALYR2",
  "LANDVAL2",
  "BLDGVAL2",
  "TOTALVAL2",
  "MKTVALYR3",
  "LANDVAL3",
  "BLDGVAL3",
  "TOTALVAL3",
  "SALEDATE",
  "SALEPRICE",
  "OWNER1",
  "OWNER2",
  "OWNER3",
  "OWNERADDR",
  "OWNERCITY",
  "OWNERSTATE",
  "OWNERZIP",
  "A_T_SQFT",
  "FRONTAGE",
].join(",");

const BUILDING_FIELDS =
  "BLDG_ID,BLDG_TYPE,BLDG_USE,BLDG_SQFT,NUM_STORY,UNITS_RES,YEAR_BUILT,MAX_HEIGHT,ROOF_TYPE";
const PERMIT_FIELDS =
  "APPLICATION,PERMIT,TYPE,WORK_DESCRIPTION,STATUS,ISSUED,FINALED,CREATEDATE,DESCRIPTION,SUBMITTEDVALUATION,FINALVALUATION,PORTLAND_MAPS_URL";
/** Plenty for one lot (the busiest houses have a few dozen); more is said to be cut short. */
export const PERMITS_MAX = 250;

const pointParams = (spot: LatLng) => ({
  geometry: `${spot.lng.toFixed(6)},${spot.lat.toFixed(6)}`,
  geometryType: "esriGeometryPoint",
  inSR: "4326",
  spatialRel: "esriSpatialRelIntersects",
  returnGeometry: "false",
});

const query = (service: string, params: Record<string, string>) =>
  `${service}?${new URLSearchParams({ ...params, f: "json" })}`;

const atPoint = (service: string, spot: LatLng, outFields: string) =>
  query(service, { ...pointParams(spot), outFields });

/**
 * The SQL test for "this lot" on a field. A state id is letters, digits and
 * spaces ("1N1E25DB  1900", two spaces kept): anything else is cut, so
 * nothing in it can break out of the quotes.
 */
export function stateIdWhere(field: string, stateId: string): string {
  return `${field}='${stateId.replace(/[^A-Za-z0-9 ]/g, "")}'`;
}

/** The county's record(s) of the lot under the spot (a condominium's is its common property). */
export function propertyTaxlotUrl(spot: LatLng): string {
  return atPoint(TAXLOTS_SERVICE, spot, PROPERTY_TAXLOT_FIELDS);
}

/** The buildings on a lot. */
export function buildingsUrl(stateId: string): string {
  return query(BUILDINGS_SERVICE, {
    where: stateIdWhere("STATE_ID", stateId),
    outFields: BUILDING_FIELDS,
    returnGeometry: "false",
  });
}

/** Every permit and case on a lot, newest first. */
export function permitsUrl(stateId: string): string {
  return query(PERMITS_SERVICE, {
    where: stateIdWhere("STATEIDKEY", stateId),
    outFields: PERMIT_FIELDS,
    orderByFields: "CREATEDATE DESC",
    resultRecordCount: String(PERMITS_MAX),
    returnGeometry: "false",
  });
}

export const zoningUrl = (spot: LatLng): string =>
  atPoint(
    ZONING_SERVICE,
    spot,
    "ZONE,ZONE_DESC,CMP,CMP_DESC,OVRLY_DESC,PLDIST_DESC,HIST_DESC,CONSV_DESC",
  );
export const floodUrl = (spot: LatLng): string =>
  atPoint(FLOOD_SERVICE, spot, "FLD_ZONE,ZONE_SUBTY,SFHA_TF");
export const landslideUrl = (spot: LatLng): string => atPoint(LANDSLIDE_SERVICE, spot, "OBJECTID");
export const liquefactionUrl = (spot: LatLng): string =>
  atPoint(LIQUEFACTION_SERVICE, spot, "LiqSuscept");
export const wildfireUrl = (spot: LatLng): string => atPoint(WILDFIRE_SERVICE, spot, "OBJECTID");
export const schoolsUrl = (spot: LatLng): string =>
  atPoint(SCHOOLS_SERVICE, spot, "ELEM_SCH,MIDDLE_SCH,HIGH_SCH,ES_GRADE,MS_GRADE");
export const neighborhoodNameUrl = (spot: LatLng): string =>
  atPoint(NEIGHBORHOODS_SERVICE, spot, "NAME");
export const cityLimitsUrl = (spot: LatLng): string =>
  atPoint(CITY_LIMITS_SERVICE, spot, "CITYNAME");
export const landslideDepositsUrl = (spot: LatLng): string =>
  atPoint(LANDSLIDE_DEPOSITS_SERVICE, spot, "MOVE_CLASS,AGE,CONFIDENCE");
export const waiversUrl = (spot: LatLng): string =>
  atPoint(WAIVERS_SERVICE, spot, "WaiverType,WaiverStatus,DateRecorded,WaiverDocNo");
export const lidsUrl = (spot: LatLng): string => atPoint(LIDS_SERVICE, spot, "Name,LID_Status");
export function pavementUrl(spot: LatLng): string {
  return query(PAVEMENT_SERVICE, {
    ...pointParams(spot),
    distance: String(STREET_RADIUS_M),
    units: "esriSRUnit_Meter",
    outFields: "Streetname,PCI,SurfaceType,MaintResp,InspectionYear",
  });
}

// ─── Links out ─────────────────────────────────────────────────────────────

/** The property's own page on PortlandMaps, for a county property id ("R291657"). */
export function portlandMapsPropertyUrl(propertyId: string | null): string | null {
  if (propertyId === null || !/^R\d{3,9}$/.test(propertyId)) return null;
  return `${HOST}/detail/property/${propertyId}_did/`;
}

/**
 * PortlandMaps' own search for a street address in Portland: the property's
 * page when the address is one property, else the list of matches. For a pin
 * whose county record has not been asked for.
 */
export const portlandMapsSearchUrl = (address: string): string =>
  `${HOST}/search/?${new URLSearchParams({ query: address }).toString()}`;

/**
 * A Zillow search for a street address, which opens the home's page when
 * Zillow knows it ("2124 NE 36th Ave, Portland, OR 97212" →
 * `https://www.zillow.com/homes/2124-NE-36th-Ave-Portland-OR-97212_rb/`).
 * Only a link: nothing is ever requested from a listing site.
 */
export function zillowUrl(address: string): string | null {
  const words = address
    .replace(/[#,]/g, " ")
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}\p{N}.-]/gu, ""))
    .filter((word) => word !== "");
  const [first] = words;
  if (words.length < 2 || first === undefined || !/^\d/.test(first)) return null;
  return `https://www.zillow.com/homes/${words.map(encodeURIComponent).join("-")}_rb/`;
}

// ─── Answers ───────────────────────────────────────────────────────────────

const text = (value: unknown) =>
  typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
/** The text, or null where there is none. */
const textOrNull = (value: unknown): string | null => {
  const clean = text(value);
  return clean === "" ? null : clean;
};
const number = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const positive = (value: unknown) => {
  const n = number(value);
  return n !== null && n > 0 ? n : null;
};
/** The rows of an ArcGIS answer; throws on an error answer. */
export function attributesOf(answer: unknown): Record<string, unknown>[] {
  return featuresOf(answer).map((f) => f.attributes ?? {});
}

/** Portland's time zone: the report's dates for the city's records are its wall-clock dates. */
export const PORTLAND_TIME_ZONE = "America/Los_Angeles";

/**
 * An instant (epoch milliseconds) as the calendar date it was in Portland:
 * the city stamps permits with the time of day, and the report's dates are
 * the place's wall-clock dates.
 */
export function portlandDateOfEpoch(ms: unknown): string | null {
  const value = number(ms);
  if (value === null) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: PORTLAND_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** "07/19/2022" → "2022-07-19"; null for no date, or the county's "none" (before 1901). */
export function isoDateOfCountyDate(value: unknown): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text(value));
  if (!match) return null;
  const [, month, day, year] = match;
  // All three groups are required by the pattern, so a match always has them.
  if (month === undefined || day === undefined || year === undefined) return null;
  if (Number(year) <= 1900) return null;
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

/** A roll's year as the county writes it: "2024" or "9/27/2025" → 2025. */
export function rollYear(value: unknown): number | null {
  const match = /(\d{4})\s*$/.exec(text(value));
  return match ? Number(match[1]) : null;
}

export interface MarketValue {
  /** The roll's year. */
  year: number;
  landUsd: number | null;
  buildingUsd: number | null;
  totalUsd: number;
}

export interface LastSale {
  /** ISO date. */
  date: string;
  /** Null when the county recorded the transfer without a price. */
  priceUsd: number | null;
}

/** One county tax account (a house, or one unit of a condominium). */
/** An owner's mailing address, as the county writes it. */
export interface MailingAddress {
  /** "2124 NE 36TH AVE", "PO BOX 123"; "" when only a city is on file. */
  street: string;
  city: string;
  state: string;
  zip: string;
}

export interface PropertyRecord {
  /** The county map's lot id: "1N1E25DB  1900". */
  stateId: string;
  /** The county's property id: "R291657". */
  propertyId: string | null;
  address: StreetAddress | null;
  /** "2124 NE 36TH AVE", as the county writes it (units included). */
  siteAddress: string;
  city: string;
  zip: string;
  legalDescription: string;
  /** "RESIDENTIAL IMPROVED". */
  propertyClass: string;
  yearBuilt: number | null;
  buildingSqFt: number | null;
  bedrooms: number | null;
  floors: number | null;
  units: number | null;
  /** Oldest roll first. */
  values: MarketValue[];
  lastSale: LastSale | null;
  /** The owner(s) of record, as the county writes them. */
  owners: string[];
  /** Where the county sends the owner's mail (the tax bill), or null when none is on file. */
  ownerMail: MailingAddress | null;
  lotSqFt: number | null;
  frontageFt: number | null;
}

function mailingAddressOf(a: Record<string, unknown>): MailingAddress | null {
  const mail = {
    street: text(a["OWNERADDR"]),
    city: text(a["OWNERCITY"]),
    state: text(a["OWNERSTATE"]),
    zip: text(a["OWNERZIP"]),
  };
  return mail.street === "" && mail.city === "" ? null : mail;
}

export function parsePropertyRecords(answer: unknown): PropertyRecord[] {
  return attributesOf(answer)
    .map((a): PropertyRecord => {
      const values: MarketValue[] = [];
      for (const i of [1, 2, 3]) {
        const year = rollYear(a[`MKTVALYR${i}`]);
        const total = positive(a[`TOTALVAL${i}`]);
        if (year === null || total === null) continue;
        values.push({
          year,
          landUsd: positive(a[`LANDVAL${i}`]),
          buildingUsd: number(a[`BLDGVAL${i}`]),
          totalUsd: total,
        });
      }
      values.sort((x, y) => x.year - y.year);
      const saleDate = isoDateOfCountyDate(a["SALEDATE"]);
      const yearBuilt = Number(text(a["YEARBUILT"]));
      return {
        // As written: its inner spaces are part of the id ("1N1E25DB  1900").
        stateId: typeof a["STATE_ID"] === "string" ? a["STATE_ID"].trim() : "",
        propertyId: textOrNull(a["PROPERTYID"]),
        address: parseStreetAddress(text(a["SITEADDR"])),
        siteAddress: text(a["SITEADDR"]),
        city: text(a["SITECITY"]),
        zip: text(a["SITEZIP"]),
        legalDescription: text(a["LEGAL_DESC"]),
        propertyClass: text(a["PRPCD_DESC"]),
        yearBuilt: yearBuilt > 1700 && yearBuilt < 2200 ? yearBuilt : null,
        buildingSqFt: positive(a["BLDGSQFT"]),
        bedrooms: positive(a["BEDROOMS"]),
        floors: positive(a["FLOORS"]),
        units: positive(a["UNITS"]),
        values,
        lastSale: saleDate !== null ? { date: saleDate, priceUsd: positive(a["SALEPRICE"]) } : null,
        owners: [a["OWNER1"], a["OWNER2"], a["OWNER3"]].map(text).filter((name) => name !== ""),
        ownerMail: mailingAddressOf(a),
        lotSqFt: positive(a["A_T_SQFT"]),
        frontageFt: positive(a["FRONTAGE"]),
      };
    })
    .filter((record) => record.stateId !== "");
}

/**
 * The account the report is about among those on the lot: the one at the
 * address asked for, else the first with an address, else the first.
 */
export function chooseRecord(
  records: readonly PropertyRecord[],
  wanted: StreetAddress | null,
): PropertyRecord | null {
  return (
    records.find((record) => sameAddress(record.address, wanted)) ??
    records.find((record) => record.address) ??
    records[0] ??
    null
  );
}

/** Does an owner of record read as a company, bank or agency (rather than a person or a family trust)? */
export function isCompanyName(name: string): boolean {
  return /\b(L\.?L\.?C|INC|CORP(ORATION)?|COMPANY|LTD|L\.?L\.?P|L\.?P|HOMES|PROPERTIES|INVESTMENTS?|HOLDINGS|PARTNERS(HIP)?|DEVELOPMENT|CAPITAL|REALTY|VENTURES|BUILDERS|CONSTRUCTION|ENTERPRISES|ASSN|ASSOCIATION|BANK|MORTGAGE|FANNIE MAE|FREDDIE MAC|HOUSING AUTHORITY|CITY OF|STATE OF|COUNTY)\b/i.test(
    name,
  );
}

export interface Building {
  id: string;
  /** "House", "Garage". */
  type: string;
  /** "Single Family Residential". */
  use: string;
  sqFt: number | null;
  stories: number | null;
  units: number | null;
  yearBuilt: number | null;
  /** Feet above the ground. */
  heightFt: number | null;
  roof: string;
}

export function parseBuildings(answer: unknown): Building[] {
  return attributesOf(answer)
    .map((a) => ({
      id: text(a["BLDG_ID"]),
      type: text(a["BLDG_TYPE"]),
      use: text(a["BLDG_USE"]),
      sqFt: positive(a["BLDG_SQFT"]),
      stories: positive(a["NUM_STORY"]),
      units: positive(a["UNITS_RES"]),
      yearBuilt: positive(a["YEAR_BUILT"]),
      heightFt: positive(a["MAX_HEIGHT"]),
      roof: text(a["ROOF_TYPE"]),
    }))
    .sort((x, y) => (y.sqFt ?? 0) - (x.sqFt ?? 0));
}

// ─── Permits and cases ─────────────────────────────────────────────────────

/**
 * What a record on the lot is:
 *  - "work":        a building, trade or sewer permit (work done on the property);
 *  - "enforcement": a code, housing, nuisance or noise case (a complaint or a violation);
 *  - "land":        a land-use review, a land division, a pre-application;
 *  - "trees":       a tree permit;
 *  - "other":       anything else (registrations, public-works notes).
 */
export type PermitCategory = "work" | "enforcement" | "land" | "trees" | "other";

export interface Permit {
  /** "2003-150530-000-00-ET". */
  id: string;
  /** "Electrical Permit". */
  kind: string;
  /** "Residential 1 & 2 Family". */
  type: string;
  /** "Alteration". */
  work: string;
  /** "Final", "Issued", "Under Review", "Violation Not Corrected"… */
  status: string;
  category: PermitCategory;
  /** ISO dates (Portland's calendar). */
  opened: string | null;
  issued: string | null;
  finaled: string | null;
  /** The city's own words, as written ("REPLACE OIL FIRED FURNACE"). */
  description: string;
  /** Final valuation if recorded, else the submitted one, dollars. */
  valuationUsd: number | null;
  /** The record's page on PortlandMaps. */
  url: string | null;
}

const ENFORCEMENT_KINDS =
  /^(nuisance|housing|code compliance|violation|dangerous building|noise complaint|disabled vehicle|sanitation inspections)$/i;
const TREE_KINDS = /^(parks urban forestry|online pruning permit|tree code)$/i;
const LAND_KINDS =
  /^(land use review|final plat|early assistance|pre-application conference|development review|major project groups|zoning permit)$/i;
const WORK_KINDS =
  /permit$|^(mechanical minor labels|on-site sewage evaluations & services|stormwater retrofits)$/i;

export function permitCategory(kind: string, status = "", type = ""): PermitCategory {
  if (ENFORCEMENT_KINDS.test(kind) || /\b(enforcement|citation|lien assessed)\b/i.test(status))
    return "enforcement";
  // A tree-code violation is a case, not a tree permit.
  if (TREE_KINDS.test(kind) && /code compliance|violation|enforcement/i.test(type))
    return "enforcement";
  if (TREE_KINDS.test(kind)) return "trees";
  if (LAND_KINDS.test(kind)) return "land";
  if (/^(noise variance|sign permit|home occupation permit)$/i.test(kind)) return "other";
  if (WORK_KINDS.test(kind)) return "work";
  return "other";
}

export function parsePermits(answer: unknown): { permits: Permit[]; truncated: boolean } {
  const permits = attributesOf(answer).map((a): Permit => {
    const kind = text(a["PERMIT"]);
    const status = text(a["STATUS"]);
    const url = text(a["PORTLAND_MAPS_URL"]);
    return {
      id: text(a["APPLICATION"]),
      kind,
      type: text(a["TYPE"]),
      work: text(a["WORK_DESCRIPTION"]),
      status,
      category: permitCategory(kind, status, text(a["TYPE"])),
      opened: portlandDateOfEpoch(a["CREATEDATE"]),
      issued: portlandDateOfEpoch(a["ISSUED"]),
      finaled: portlandDateOfEpoch(a["FINALED"]),
      description: text(a["DESCRIPTION"]),
      valuationUsd: positive(a["FINALVALUATION"]) ?? positive(a["SUBMITTEDVALUATION"]),
      url: url.startsWith(`${HOST}/`) ? url : null,
    };
  });
  permits.sort((x, y) => (permitDate(y) ?? "").localeCompare(permitDate(x) ?? ""));
  const exceeded = exceededTransferLimitOf(answer) === true;
  return { permits, truncated: exceeded || permits.length >= PERMITS_MAX };
}

/**
 * When a record happened, for ordering and for "since the sale". A permit:
 * when it was issued (else applied for). A code case: when it was OPENED —
 * its "issued" date comes later (when the city acted), and a complaint made
 * under an earlier owner must not read as the present one's.
 */
export function permitDate(permit: Permit): string | null {
  if (permit.category === "enforcement") return permit.opened ?? permit.issued;
  return permit.issued ?? permit.opened;
}

/**
 * Is the record still open — work not signed off, a case not closed? Only
 * for work and enforcement records (an open tree permit means little).
 */
export function isOpen(permit: Permit): boolean {
  if (permit.category === "work") {
    return (
      permit.issued !== null &&
      permit.finaled === null &&
      /^(issued|under inspection|in progress|correction|hold)/i.test(permit.status)
    );
  }
  if (permit.category === "enforcement") {
    return /^(violation not corrected|warned|notified|received case|enforcement|lien assessed|citation|request|under inspection|under review|issued|hold|pending|in progress|open)/i.test(
      permit.status,
    );
  }
  return false;
}

/** Work applied for but never issued: planned, abandoned, or still in review. */
export function isApplication(permit: Permit): boolean {
  return (
    permit.category === "work" &&
    permit.issued === null &&
    !/withdrawn|cancel|void|denied|expired|final|closed/i.test(permit.status) &&
    /^(application|under review|approved|intake|plan review|fees due|pending|pre-?issuance|hold|incomplete|in progress)/i.test(
      permit.status,
    )
  );
}

/** Applied for and then dropped: withdrawn, cancelled, void or denied. */
export const isDropped = (permit: Permit): boolean =>
  /withdrawn|cancel|void|denied/i.test(permit.status);

/** A sidewalk repair the city ordered (the owner pays for it). */
export function isSidewalkNotice(permit: Permit): boolean {
  return (
    /minor improvement/i.test(permit.kind) &&
    /sidewalk/i.test(`${permit.type} ${permit.description}`)
  );
}

/**
 * The county's record of a condominium: its common property (the
 * owners' association's account), not a unit — whose own sale, value and
 * owner are not in this layer.
 */
export function isCondoCommon(record: PropertyRecord): boolean {
  return /condo/i.test(record.propertyClass) || /common elements/i.test(record.legalDescription);
}

/** Work that was permitted but never signed off, and has lapsed. */
export function isExpiredWork(permit: Permit): boolean {
  return permit.category === "work" && /^expired$/i.test(permit.status) && permit.finaled === null;
}

// ─── Zoning, hazards, schools ──────────────────────────────────────────────

export interface Zoning {
  /** "R5". */
  zone: string;
  /** "Residential 5,000". */
  zoneDescription: string;
  /** Comprehensive-plan designation: "Single - Dwelling 5,000". */
  plan: string;
  /** Overlays, plan district, historic and conservation districts, where any. */
  extras: string[];
}

export function parseZoning(answer: unknown): Zoning | null {
  const a = attributesOf(answer)[0];
  if (!a || text(a["ZONE"]) === "") return null;
  const plan = text(a["CMP_DESC"]);
  return {
    zone: text(a["ZONE"]),
    zoneDescription: text(a["ZONE_DESC"]),
    plan: text(a["CMP"]) !== "" && text(a["CMP"]) !== text(a["ZONE"]) ? plan : "",
    extras: [a["OVRLY_DESC"], a["PLDIST_DESC"], a["HIST_DESC"], a["CONSV_DESC"]]
      .map(text)
      .filter((value) => value !== ""),
  };
}

export interface FloodZone {
  /** "AE", "X". */
  zone: string;
  /** "Floodway", "0.2 pct annual chance flood hazard". */
  subtype: string;
  /** In FEMA's Special Flood Hazard Area (the "100-year floodplain"). */
  special: boolean;
}

/** The highest-risk FEMA zone at the spot, or null where FEMA mapped none. */
export function parseFlood(answer: unknown): FloodZone | null {
  const zones = attributesOf(answer)
    .map((a) => ({
      zone: text(a["FLD_ZONE"]),
      subtype: text(a["ZONE_SUBTY"]),
      special: text(a["SFHA_TF"]) === "T",
    }))
    .filter((zone) => zone.zone !== "" && !/not included/i.test(zone.zone));
  const rank = (zone: FloodZone) =>
    (zone.special ? 4 : 0) +
    (/floodway/i.test(zone.subtype) ? 2 : 0) +
    (/0\.2 pct|levee/i.test(zone.subtype) ? 1 : 0);
  return zones.sort((x, y) => rank(y) - rank(x))[0] ?? null;
}

/** Is the spot inside the layer's areas at all? */
export function parseInside(answer: unknown): boolean {
  return featuresOf(answer).length > 0;
}

export type Susceptibility = "high" | "moderate" | "low";

export function parseLiquefaction(answer: unknown): Susceptibility | null {
  const order: Susceptibility[] = ["high", "moderate", "low"];
  const levels: Partial<Record<string, Susceptibility>> = { H: "high", M: "moderate", L: "low" };
  const found = attributesOf(answer)
    .map((a) => levels[text(a["LiqSuscept"])])
    .filter((level): level is Susceptibility => level !== undefined);
  return order.find((level) => found.includes(level)) ?? null;
}

export interface Schools {
  elementary: string;
  middle: string;
  high: string;
  /** "K-8" where the elementary school runs through 8th grade. */
  elementaryGrades: string;
}

export function parseSchools(answer: unknown): Schools | null {
  const a = attributesOf(answer)[0];
  if (!a) return null;
  const name = (value: unknown) =>
    titleCase(text(value))
      .replace(/\bHs\b/, "High School")
      .replace(/\bMs\b/, "Middle School")
      .replace(/\bEs\b/, "Elementary");
  return {
    elementary: name(a["ELEM_SCH"]),
    middle: name(a["MIDDLE_SCH"]),
    high: name(a["HIGH_SCH"]),
    elementaryGrades: text(a["ES_GRADE"]),
  };
}

export interface LandslideDeposit {
  /** "Earth Flow", "Debris Flow". */
  movement: string;
  /** "Historic (<150yrs)", "Pre-Historic (>150yrs)". */
  age: string;
}

export function parseLandslideDeposits(answer: unknown): LandslideDeposit[] {
  return attributesOf(answer).map((a) => ({
    movement: text(a["MOVE_CLASS"]),
    age: text(a["AGE"]),
  }));
}

export interface Waiver {
  /** "STREET", "STORM", "SANITARY", "STREET&STORM", or "" when not recorded. */
  type: string;
  /** "VALID", "NOTVER" (not verified)… */
  status: string;
  recorded: string | null;
  document: string;
}

/** The waivers that may still bind the lot (void and invalid ones are left out). */
export function parseWaivers(answer: unknown): Waiver[] {
  return attributesOf(answer)
    .map((a) => ({
      type: text(a["WaiverType"]),
      status: text(a["WaiverStatus"]),
      recorded: portlandDateOfEpoch(a["DateRecorded"]),
      document: text(a["WaiverDocNo"]),
    }))
    .filter((waiver) => !/^(void|invalid)$/i.test(waiver.status));
}

export interface Lid {
  name: string;
  /** "Completed", "Pending Completion". */
  status: string;
}

export function parseLids(answer: unknown): Lid[] {
  return attributesOf(answer)
    .map((a) => ({ name: text(a["Name"]), status: text(a["LID_Status"]) }))
    .filter((lid) => lid.name !== "");
}

export interface StreetSegment {
  /** "NE 36TH AVE". */
  street: string;
  /** Pavement condition, 0–100 (null where not rated). */
  condition: number | null;
  /** "AC", "PCC", "GRAVEL", "BRICK"… */
  surface: string;
  /** "PDXTRANS" (the city), "PRIVATE", "ODOT"… */
  maintainedBy: string;
  inspected: number | null;
}

export function parseStreetSegments(answer: unknown): StreetSegment[] {
  return attributesOf(answer).map((a) => ({
    street: text(a["Streetname"]).toUpperCase(),
    condition: number(a["PCI"]),
    surface: text(a["SurfaceType"]).toUpperCase(),
    maintainedBy: text(a["MaintResp"]).toUpperCase(),
    inspected: positive(a["InspectionYear"]),
  }));
}

/** The segment of the house's own street, else the first one found (null for none). */
export function streetInFront(
  segments: readonly StreetSegment[],
  street: string | null,
): StreetSegment | null {
  const wanted = street?.toUpperCase().replace(/\s+/g, " ").trim() ?? "";
  return segments.find((segment) => segment.street === wanted) ?? segments[0] ?? null;
}

/** The city whose limits hold the spot ("Portland", "Milwaukie"), or null outside every city. */
export function parseCityName(answer: unknown): string | null {
  return textOrNull(attributesOf(answer)[0]?.["CITYNAME"]);
}

/** The records (permits, zoning, schools, streets) are the City of Portland's own. */
export const isPortland = (city: string | null): boolean => /^portland$/i.test(city ?? "");

export function parseNeighborhoodName(answer: unknown): string | null {
  const name = text(attributesOf(answer)[0]?.["NAME"]);
  return name !== "" ? titleCase(name) : null;
}

/**
 * The Property section as words and rows, built from the records once: what
 * the card lays out and what the agent-facing report (markdown, JSON, the
 * server's reading copy) says. Nothing here knows about React; nothing a
 * reader sees about a house is worded anywhere else.
 */
import { googleMapsUrl } from "@/lib/googleMaps";
import {
  isApplication,
  isCompanyName,
  isCondoCommon,
  isExpiredWork,
  isOpen,
  isPortland,
  permitDate,
  portlandMapsPropertyUrl,
  portlandMapsSearchUrl,
  streetInFront,
  zillowUrl,
  type Building,
  type Permit,
  type PropertyRecord,
} from "@/lib/property/portland";
import {
  change,
  pricePerSqFt,
  propertySignals,
  systemHistory,
  type Signal,
} from "@/lib/property/signals";
import type { CountyRoll } from "@/lib/property/county";
import { ownerNames } from "@/lib/property/occupancy";
import type { PropertyData } from "@/lib/report/propertyPlan";
import { OCCUPANCY_CAPTION, OCCUPANCY_TITLE } from "./occupancyText";
import { inPortland, parseStreetAddress, titleCase } from "@/lib/trees/portland";
import { inUnitedStates } from "@/lib/unitedStates";
import type { Place } from "@/lib/types";

import { at, hasText, isPositive } from "./guards";
import { formatCount } from "./format";
import {
  OUTSIDE_PORTLAND_TEXT,
  SYSTEM_LABELS,
  SYSTEM_NONE,
  assessmentsText,
  cityText,
  clip,
  depositsText,
  floodText,
  formatAge,
  formatChange,
  formatFullDate,
  formatUsd,
  liquefactionText,
  permitLabel,
  recordAddress,
  recordFullAddress,
  statusLabel,
  streetText,
} from "./propertyText";
import type { Loadable } from "./treesModel";

export const PROPERTY_ON_FILE_TEXT =
  "What the city and county have on file, not what the listing says.";
export const NO_LOT_TEXT =
  "No tax lot found at this spot. Try moving the pin onto the house itself.";
export const NO_LOT_SHORT_TEXT = "No tax lot found at this spot.";
export const NOTHING_STANDS_OUT_TEXT =
  "Nothing in the record stands out. That is not an inspection.";
export const CONDO_GLANCE_TEXT =
  "This is a condominium: the county’s record here is the building’s common property, not a unit. The unit’s own sale, value and owner are on its PortlandMaps page.";
export const CONDO_COMPARE_TEXT =
  "The county’s figures here are the whole building’s: compare the unit on its PortlandMaps page.";
export const NO_PERMITS_TEXT =
  "No permits on file for this lot. For an older house that is unusual: the PortlandMaps page may list permits filed under an earlier lot id.";
export const NO_CASES_TEXT = "None on file for this lot.";
export const SYSTEMS_NOTE =
  "No permit on file is common for older or small work: it does not mean the work was not done, or that it was done badly.";
export const SALE_LAG_NOTE =
  "The county records only the latest sale, and a recent one can take weeks to appear.";
export const PROPERTY_SOURCES_TEXT =
  "Sources: Multnomah County assessment and Metro RLIS taxlots, City of Portland building permits and cases (BDS), building footprints, zoning, natural-hazard maps (FEMA, DOGAMI) and school attendance areas, all via PortlandMaps.";
/** Oregon's business registry: who stands behind a company that owns the house. */
export const BUSINESS_REGISTRY_URL = "https://sos.oregon.gov/business/Pages/find.aspx";

export const PROPERTY_PARTS = {
  glance: {
    title: "At a glance",
    caption: "The last sale, the county's value and the owner of record",
  },
  occupancy: { title: OCCUPANCY_TITLE, caption: OCCUPANCY_CAPTION },
  ask: {
    title: "Worth asking about",
    caption: "What the record shows, and the question it raises",
  },
  work: {
    title: "Work on record",
    caption: "Permits filed under this lot's current id, newest first",
  },
  cases: {
    title: "Complaints and code cases",
    caption: "Nuisance, housing, code and noise cases on the lot",
  },
  compare: {
    title: "Compare with the listing",
    caption: "The county's figures, to set beside the listing's",
  },
  systems: {
    title: "Major systems, last permit",
    caption: "The newest issued permit on file for each",
  },
  ground: { title: "Street, zoning, hazards and schools", caption: "The city's maps at the pin" },
} as const;

/** The city whose limits hold the pin: `undefined` until known. */
export function cityNameOf(data: PropertyData): string | null | undefined {
  return data.city.state === "ready" ? data.city.value : undefined;
}

/** Inside the City of Portland: its records are shown. */
export function isCovered(data: PropertyData): boolean {
  const name = cityNameOf(data);
  return name !== undefined && isPortland(name);
}

/** The section's opening sentence. */
export function propertyIntro(data: PropertyData): string {
  if (!data.inCity) return OUTSIDE_PORTLAND_TEXT;
  const name = cityNameOf(data);
  if (name !== undefined && !isPortland(name)) {
    return `${name ?? "This spot"} is outside the City of Portland. ${OUTSIDE_PORTLAND_TEXT}`;
  }
  return PROPERTY_ON_FILE_TEXT;
}

export function recordOf(data: PropertyData): PropertyRecord | null {
  return data.lot.state === "ready" ? (data.lot.value?.record ?? null) : null;
}

/**
 * The street line of a place whose name is an address that says it is in
 * Portland ("2124 Northeast 36th Avenue, Portland"), else null: the box
 * around Portland holds other cities, whose streets repeat Portland's.
 */
function portlandStreet(place: Place): string | null {
  const [street, city] = (place.name ?? "").split(",").map((part) => part.trim());
  return street !== undefined &&
    city?.toLowerCase() === "portland" &&
    inPortland(place) &&
    parseStreetAddress(street) !== null
    ? street
    : null;
}

/** The address a listing site is asked for: the county's, else the place's own name. "" for none. */
function listingAddress(place: Place, record: PropertyRecord | null): string {
  // (Some lots have no address on record: the place's own name still does.)
  if (record && recordAddress(record) !== "") return recordFullAddress(record);
  const street = portlandStreet(place);
  if (street !== null) return `${street}, Portland, OR`;
  return inUnitedStates(place) && parseStreetAddress(place.name) ? (place.name ?? "") : "";
}

/**
 * Links out: the listing site's address search, and the property's
 * PortlandMaps page (the city's own address search until the county's record
 * is known). Made from what is already here: nothing is asked for a link.
 */
export function propertyLinks(
  place: Place,
  record: PropertyRecord | null,
): { zillow: string | null; portlandMaps: string | null } {
  const street = portlandStreet(place);
  return {
    zillow: zillowUrl(listingAddress(place, record)),
    portlandMaps:
      portlandMapsPropertyUrl(record?.propertyId ?? null) ??
      (street === null ? null : portlandMapsSearchUrl(street)),
  };
}

export interface OutLink {
  /** The site's name: "Google Maps". */
  site: string;
  href: string;
}

/** Every link out of a pin, in the order shown: the pin view and the Property section both list these. */
export function outLinks(place: Place, record: PropertyRecord | null): OutLink[] {
  const { zillow, portlandMaps } = propertyLinks(place, record);
  const links: [string, string | null][] = [
    ["Google Maps", googleMapsUrl(place)],
    ["Zillow", zillow],
    ["PortlandMaps", portlandMaps],
  ];
  return links.flatMap(([site, href]) => (href === null ? [] : [{ site, href }]));
}

/** "2124 NE 36TH AVE · Lot 1N1E25DB 1900 · R291657 · Laurelhurst, Block 7, Lot 3" */
export function recordLine(record: PropertyRecord): string {
  return [
    recordAddress(record),
    `Lot ${record.stateId.replace(/\s+/g, " ")}`,
    record.propertyId ?? "",
    record.legalDescription !== "" ? titleCase(record.legalDescription) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The first of the texts that says something, or "". */
function firstText(...texts: (string | undefined)[]): string {
  return texts.find(hasText) ?? "";
}

function readyOr<T, F>(value: Loadable<T>, fallback: F): T | F {
  return value.state === "ready" ? value.value : fallback;
}

/** What the record shows that is worth a question, as the card lists it. */
export function signalsOf(
  data: PropertyData,
  record: PropertyRecord,
  permits: readonly Permit[],
  today: string,
): Signal[] {
  return propertySignals({
    record,
    permits: [...permits],
    liquefactionHigh: data.liquefaction.state === "ready" && data.liquefaction.value === "high",
    today,
    waivers: readyOr(data.waivers, null),
    lids: readyOr(data.lids, null),
    street: streetInFront(readyOr(data.streets, []), record.address?.street ?? null),
    deposits: readyOr(data.deposits, null),
  });
}

export interface Figure {
  value: string;
  label: string;
}

/** The three figures at a glance: the last sale, per square foot, the county's value. */
export function glanceFigures(record: PropertyRecord): Figure[] {
  const sale = record.lastSale;
  const perSqFt = pricePerSqFt(sale?.priceUsd ?? null, record.buildingSqFt);
  const latest = record.values.at(-1) ?? null;
  return [
    {
      value: isPositive(sale?.priceUsd) ? formatUsd(sale.priceUsd) : "–",
      label: sale
        ? isPositive(sale.priceUsd)
          ? `last sale, ${formatFullDate(sale.date)}`
          : `changed hands ${formatFullDate(sale.date)}, no price recorded`
        : "no sale on file",
    },
    {
      value: perSqFt !== null ? `${formatUsd(Math.round(perSqFt))}/sq ft` : "–",
      label:
        perSqFt !== null && isPositive(record.buildingSqFt)
          ? `at that sale, on the county's ${formatCount(record.buildingSqFt)} sq ft`
          : "per sq ft at the sale",
    },
    {
      value: latest ? formatUsd(latest.totalUsd) : "–",
      label: latest ? `county value, Jan 1, ${latest.year}` : "no county value",
    },
  ];
}

/** The owner of record: whole from the county's roll when it is there (the city's copy cuts long names). */
export function ownerOf(
  record: PropertyRecord,
  county: CountyRoll | null,
): { text: string; company: boolean } {
  const names = ownerNames(record, county);
  return { text: names === "" ? "not on file" : names, company: isCompanyName(names) };
}

export interface ValueRow {
  year: number;
  land: string;
  building: string;
  total: string;
  /** "+8%" on the year before, or null for the first year. */
  change: string | null;
}

export function valueRows(record: PropertyRecord): ValueRow[] {
  const { values } = record;
  return values.map((value, i) => {
    const delta = i > 0 ? change(at(values, i - 1).totalUsd, value.totalUsd) : null;
    return {
      year: value.year,
      land: value.landUsd !== null ? formatUsd(value.landUsd) : "–",
      building: value.buildingUsd !== null ? formatUsd(value.buildingUsd) : "–",
      total: formatUsd(value.totalUsd),
      change: delta !== null ? formatChange(delta) : null,
    };
  });
}

export function buildingText(building: Building | null, units: number | null): string {
  const parts = [
    firstText(building?.type, building?.use),
    isPositive(building?.stories)
      ? `${building.stories} ${building.stories === 1 ? "story" : "stories"}`
      : "",
    isPositive(units) ? `${units} ${units === 1 ? "unit" : "units"}` : "",
  ].filter((part) => part !== "");
  return parts.length > 0 ? parts.join(", ") : "Not on file";
}

export interface Row {
  label: string;
  value: string;
  note: string;
}

/** The county's figures, to set beside the listing's. */
export function compareRows(record: PropertyRecord, building: Building | null): Row[] {
  return [
    {
      label: "Living area",
      value: isPositive(record.buildingSqFt)
        ? `${formatCount(record.buildingSqFt)} sq ft`
        : "Not on file",
      note: "The county may leave out a finished basement or attic: a larger listing figure is common, and the extra space should match a permit.",
    },
    {
      label: "Beds and baths",
      value: "Not in the county's data",
      note: "Bedrooms or bathrooms added since the last sale should match a permit (a basement bedroom needs an egress window).",
    },
    {
      label: "Lot",
      value: isPositive(record.lotSqFt)
        ? `${formatCount(record.lotSqFt)} sq ft (${(record.lotSqFt / 43560).toFixed(2)} acres)`
        : "Not on file",
      note: "",
    },
    {
      label: "Year built",
      value: isPositive(record.yearBuilt) ? String(record.yearBuilt) : "Not on file",
      note: "",
    },
    { label: "Building", value: buildingText(building, record.units), note: "" },
  ];
}

/** Work, code cases and tree permits, apart. */
export function splitPermits(permits: readonly Permit[]): {
  work: Permit[];
  cases: Permit[];
  trees: number;
} {
  return {
    work: permits.filter((p) => p.category !== "enforcement" && p.category !== "trees"),
    cases: permits.filter((p) => p.category === "enforcement"),
    trees: permits.filter((p) => p.category === "trees").length,
  };
}

/** "14 records since 1998 · latest 2023 · 1 not finaled · 2 never issued" */
export function workSummary(work: readonly Permit[]): string {
  const dates = work
    .map(permitDate)
    .filter((d): d is string => d !== null)
    .sort();
  const open = work.filter((p) => isOpen(p) || isExpiredWork(p)).length;
  const applied = work.filter(isApplication).length;
  const first = dates[0];
  const latest = dates.at(-1);
  return `${work.length} ${work.length === 1 ? "record" : "records"}${
    first !== undefined && latest !== undefined
      ? ` since ${first.slice(0, 4)} · latest ${latest.slice(0, 4)}`
      : ""
  }${open > 0 ? ` · ${open} not finaled` : ""}${applied > 0 ? ` · ${applied} never issued` : ""}`;
}

export function treePermitsText(trees: number): string {
  return `Also ${trees} tree ${trees === 1 ? "permit" : "permits"} (see Trees).`;
}

export const TRUNCATED_PERMITS_TEXT = "More are on file than are listed here: see PortlandMaps.";

/** The last sale, as a line in the history: what is above it happened since. */
export interface SaleMark {
  date: string;
  text: string;
}

export function saleMarkOf(record: PropertyRecord | null): SaleMark | null {
  const sold = record && !isCondoCommon(record) ? record.lastSale : null;
  if (!sold) return null;
  return {
    date: sold.date,
    text: isPositive(sold.priceUsd)
      ? `${formatFullDate(sold.date)}: sold for ${formatUsd(sold.priceUsd)}`
      : `${formatFullDate(sold.date)}: changed hands (no price recorded)`,
  };
}

/** Is a permit flagged (open, or expired work)? */
export function isFlagged(permit: Permit): boolean {
  return isOpen(permit) || isExpiredWork(permit);
}

/** "2019 Residential alteration" */
export function permitHeadline(permit: Permit): string {
  const date = permitDate(permit);
  return `${hasText(date) ? date.slice(0, 4) : "—"} ${permitLabel(permit)}`;
}

/** The dates and value under a permit: "opened May 2, 2019 · closed …" or "Mar 3, 2019 · final … · valued $12,000". */
export function permitMeta(permit: Permit): string {
  const date = permitDate(permit);
  return [
    ...(permit.category === "enforcement"
      ? [
          hasText(permit.opened) ? `opened ${formatFullDate(permit.opened)}` : "",
          hasText(permit.finaled) ? `closed ${formatFullDate(permit.finaled)}` : "",
        ]
      : [
          hasText(date) ? formatFullDate(date) : "",
          hasText(permit.finaled) ? `final ${formatFullDate(permit.finaled)}` : "",
        ]),
    isPositive(permit.valuationUsd) ? `valued ${formatUsd(permit.valuationUsd)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export interface SystemRow {
  label: string;
  /** Null: no permit on file. */
  latest: Permit | null;
  /** "2016 (9 years ago) · Re-roof · Final" */
  value: string;
  /** The permit's own words, clipped; or what "none on file" means for this system. */
  note: string;
}

export function systemRows(permits: readonly Permit[], today: string | null): SystemRow[] {
  return systemHistory([...permits]).map(({ system, latest }) => {
    if (!latest) {
      return {
        label: SYSTEM_LABELS[system],
        latest: null,
        value: "None on file",
        note: SYSTEM_NONE[system] ?? "",
      };
    }
    const date = permitDate(latest);
    const status = statusLabel(latest.status);
    return {
      label: SYSTEM_LABELS[system],
      latest,
      value:
        `${hasText(date) ? date.slice(0, 4) : "—"}${hasText(date) && hasText(today) ? ` (${formatAge(date, today)})` : ""}` +
        ` · ${permitLabel(latest)}${status !== "" ? ` · ${status}` : ""}`,
      note: latest.description !== "" ? clip(cityText(latest.description), 80) : "",
    };
  });
}

/** A row of the ground part: its words once its answer is here. */
export interface GroundRow {
  label: string;
  value: Loadable<string>;
}

function words<T>(value: Loadable<T>, word: (value: T) => string): Loadable<string> {
  return value.state === "ready" ? { state: "ready", value: word(value.value) } : value;
}

export function groundRows(data: PropertyData): GroundRow[] {
  const lotStreet = recordOf(data)?.address?.street ?? null;
  return [
    {
      label: "Street in front",
      value: words(data.streets, (segments) => {
        const street = streetInFront(segments, lotStreet);
        return street ? streetText(street) : "Not on the city's street map";
      }),
    },
    {
      label: "Assessments",
      value:
        data.waivers.state === "ready" && data.lids.state === "ready"
          ? { state: "ready", value: assessmentsText(data.waivers.value, data.lids.value) }
          : words(data.waivers.state === "ready" ? data.lids : data.waivers, () => ""),
    },
    {
      label: "Zoning",
      value: words(data.zoning, (zoning) =>
        zoning
          ? [
              `${zoning.zone} · ${zoning.zoneDescription}`,
              zoning.plan !== "" ? `Plan: ${zoning.plan}` : "",
              ...zoning.extras,
            ]
              .filter(Boolean)
              .join(" · ")
          : "Not zoned by the city",
      ),
    },
    { label: "Flood", value: words(data.flood, floodText) },
    {
      label: "Landslide",
      value: words(data.landslide, (inside) =>
        inside
          ? "In a potential landslide hazard area (Title 33)"
          : "Not in a mapped landslide hazard area",
      ),
    },
    { label: "Past landslides", value: words(data.deposits, depositsText) },
    { label: "Liquefaction", value: words(data.liquefaction, liquefactionText) },
    {
      label: "Wildfire",
      value: words(data.wildfire, (inside) =>
        inside ? "In a wildfire hazard zone" : "Not in a wildfire hazard zone",
      ),
    },
    {
      label: "Schools",
      value: words(data.schools, (schools) =>
        schools
          ? [
              `${schools.elementary}${schools.elementaryGrades !== "" ? ` (${schools.elementaryGrades})` : ""}`,
              schools.middle !== schools.elementary ? schools.middle : "",
              schools.high,
            ]
              .filter(Boolean)
              .join(" · ")
          : "Not on file",
      ),
    },
    { label: "Neighborhood", value: words(data.neighborhood, (name) => name ?? "Not on file") },
  ];
}

/** Did any of the city's maps fail to answer? */
export function groundFailed(data: PropertyData): boolean {
  return [
    data.zoning,
    data.flood,
    data.landslide,
    data.liquefaction,
    data.wildfire,
    data.schools,
    data.neighborhood,
    data.deposits,
    data.waivers,
    data.lids,
    data.streets,
  ].some((value) => value.state === "error");
}

export { isCondoCommon };

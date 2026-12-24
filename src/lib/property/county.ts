/**
 * Multnomah County's own copy of the assessment roll, read twice for one
 * house (keyless ArcGIS layers on www3.multco.us that allow browsers):
 *
 *  - NOW: the latest deed (its kind, date, document number and price), the
 *    owner, and any tax exemption. It dates the present owner on 9 houses in
 *    10; the city's copy, which only knows sales, on half.
 *  - THEN: the same roll as it stood on 1 August 2025, left in a wildfire
 *    map. It names the owner BEFORE a deed recorded since, and says where the
 *    tax bill went then. A leftover: it may be refreshed or go away any day,
 *    so its load date is read with every answer and its absence is quiet.
 *
 * Pure: URL builders and parsers, no network.
 */
import { attributesOf, portlandDateOfEpoch, type MailingAddress } from "./portland";

const SERVICES = "https://www3.multco.us/gisagspublic/rest/services";
export const COUNTY_ROLL_SERVICE = `${SERVICES}/DART/Taxlots_Orion_Public/MapServer/0/query`;
export const COUNTY_ROLL_THEN_SERVICE = `${SERVICES}/EmergencyManagement/Westside_Wildfire/MapServer/6/query`;

/** Deeds within a family often name $1 or $10. */
const TOKEN_PRICE_USD = 1_000;

const SHARED_FIELDS =
  "PROPID,NAME,NAME2,ADDR1,ADDR2,CITY,STATE,ZIP,DEED_TYPE,INST_NUM,DEED_DATE,SALE_DATE,SALE_PRICE,ETLRecordUpdateDtTm";

function rollUrl(service: string, propertyId: string, fields: string): string {
  const params = new URLSearchParams({
    where: `PROPID='${propertyId.replace(/[^A-Za-z0-9]/g, "")}'`,
    outFields: fields,
    returnGeometry: "false",
    f: "json",
  });
  return `${service}?${params.toString()}`;
}
export const countyRollUrl = (propertyId: string): string =>
  rollUrl(COUNTY_ROLL_SERVICE, propertyId, `${SHARED_FIELDS},EXEMPTION`);
export const countyRollThenUrl = (propertyId: string): string =>
  rollUrl(COUNTY_ROLL_THEN_SERVICE, propertyId, SHARED_FIELDS);

export interface Deed {
  /** The county's code: "WD". */
  code: string;
  /** The recorder's document number: "2015063384". */
  instrument: string;
  /** ISO dates. */
  recorded: string | null;
  sold: string | null;
  /** Null when the deed has no price, or a token one: a trust, a family transfer, an estate… */
  priceUsd: number | null;
}

export interface CountyRoll {
  owner: string;
  mail: MailingAddress | null;
  deed: Deed;
  /** The county's exemption codes: ["17"]. */
  exemptions: string[];
  /** ISO date the county loaded this copy. */
  asOf: string | null;
}

const text = (value: unknown) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";

/** The county's dates are midnight in UTC or in Portland: the UTC day is the day. */
function dayOf(value: unknown, notAfter: string | null): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const day = date.toISOString().slice(0, 10);
  // A few are typing errors, in 2027 or 2922.
  return /^\d{4}-/.test(day) && (notAfter === null || day <= notAfter) ? day : null;
}

/** The roll's row for the house; null when there is none. */
export function parseCountyRoll(answer: unknown): CountyRoll | null {
  const [a] = attributesOf(answer);
  if (a === undefined) return null;
  const asOf = portlandDateOfEpoch(a["ETLRecordUpdateDtTm"]);
  const instrument = text(a["INST_NUM"]);
  const recorded = dayOf(a["DEED_DATE"], asOf);
  // New document numbers begin with their year: a date that disagrees is a typing error.
  const year = /^((?:19|20)\d{2})\d{6}$/.exec(instrument)?.[1];
  const price = a["SALE_PRICE"];
  // "C/O SOMEBODY" comes first when there is one, the street after it.
  const [first, second] = [text(a["ADDR1"]), text(a["ADDR2"])];
  const street = !/^\d/.test(first) && /^\d/.test(second) ? second : first;
  const city = text(a["CITY"]);
  return {
    owner: [text(a["NAME"]), text(a["NAME2"])].filter(Boolean).join(" & "),
    mail:
      street === "" && city === ""
        ? null
        : { street, city, state: text(a["STATE"]), zip: text(a["ZIP"]) },
    deed: {
      code: text(a["DEED_TYPE"]).toUpperCase(),
      instrument,
      recorded: year !== undefined && recorded?.slice(0, 4) !== year ? null : recorded,
      sold: dayOf(a["SALE_DATE"], asOf),
      priceUsd: typeof price === "number" && price >= TOKEN_PRICE_USD ? price : null,
    },
    exemptions: [
      ...new Set(
        text(a["EXEMPTION"])
          .split(",")
          .map((code) => code.trim().toUpperCase())
          // "SA" is not an exemption: the county pads the list with it.
          .filter((code) => code !== "" && code !== "SA"),
      ),
    ],
    asOf,
  };
}

/**
 * Exemptions only an owner who lives in the house can have: 17, 18 and 18P
 * (veterans and their surviving spouses: "own and live in" the home), 37 (a
 * new home's limited exemption, city code 3.102: it may not be rented).
 */
export const LIVE_IN_EXEMPTIONS: ReadonlySet<string> = new Set(["17", "18", "18P", "37"]);

const NOT_A_NAME = new Set(
  "TRUST TRUSTEE TRUSTEES TRS LIVING FAMILY REV REVOCABLE THE AND ESTATE EST LLC INC JOINT".split(
    " ",
  ),
);
const nameWords = (name: string) =>
  name
    .toUpperCase()
    .split(/[^\p{L}]+/u)
    .filter((word) => word.length > 2 && !NOT_A_NAME.has(word));

/**
 * Do two owners share a name? Then a deed between them is a trust, a marriage
 * or a family more often than a sale (of 385 unpriced deeds of the last year
 * in four neighborhoods, 8 in 10 did; of 286 priced ones, 1 in 25).
 */
export function shareAName(a: string, b: string): boolean {
  const words = new Set(nameWords(a));
  return nameWords(b).some((word) => words.has(word));
}

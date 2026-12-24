/**
 * A Portland address, looked up in the city's own address list: one point on
 * each house, exact, with nothing to guess. The server's report asks it
 * before Photon, which does not know every house number (it answers with the
 * middle of the street) and is one public service that can be down; the
 * browser has Nominatim for that, whose policy keeps the server away.
 *
 * Only an address that says it is in Portland, Oregon, is asked for, and only
 * an answer that is that very address is used: anything else is Photon's.
 */
import { isRecord } from "@/lib/guards";
import {
  addressLabel,
  inPortland,
  parseStreetAddress,
  sameAddress,
  type StreetAddress,
} from "@/lib/trees/portland";
import type { Place } from "@/lib/types";
import { getJson } from "./net";

export const PORTLAND_ADDRESS_SERVICE =
  "https://www.portlandmaps.com/arcgis/rest/services/Public/BDS_Address/MapServer/0/query";
export const PORTLAND_ADDRESS_ATTRIBUTION = "Address lookup: City of Portland (PortlandMaps)";
/** Short: Photon is still to be asked when this does not answer. */
const TIMEOUT_MS = 4000;

const UNIT = /[\s,]*(#|\b(unit|apt|apartment|suite|ste)\b)[^,]*/i;
/** "…, Portland, OR 97212, USA": the last "Portland" is the city (there is an N Portland Blvd). */
const CITY =
  /^(.+)\bportland\b[\s,]*(?:or(?:egon)?\b)?[\s,]*(97\d{3})?(?:-\d{4})?[\s,]*(?:usa?|united states(?: of america)?)?$/i;
/** "3032 NE Hancock St, OR 97212", with no city. */
const ZIP = /^(.+?)[\s,]+(?:or(?:egon)?[\s,]+)?(972\d{2})(?:-\d{4})?$/i;
/**
 * A plain house number. Until 2020 "0615 SW" was another house than "615 SW"
 * (it is 615 S today), and "2124A" may be a building of its own.
 */
const PLAIN_NUMBER = /^[1-9]\d*\s/;

/**
 * ZIP codes the county (and so a listing) gives where the city's list says
 * another, as measured on 5,274 houses in the northeast: 47 and 4 of them. No
 * other difference is forgiven: "Portland, OR 97222" is a Milwaukie address,
 * and Milwaukie has a SE Main St of its own.
 */
const CITY_ZIP_FOR: Readonly<Record<string, string>> = { "97211": "97212", "97218": "97212" };

export interface PortlandQuery {
  address: StreetAddress;
  postcode: string | null;
  /** The text names Portland right after the street, so the ZIP is not all that places it. */
  inTown: boolean;
}

export interface PortlandHouse {
  place: Place;
  /** False when the text's ZIP is the county's for that house, not the city's (`CITY_ZIP_FOR`). */
  zipAgrees: boolean;
}

/** The Portland house a text names, or null when it names none for certain. */
export function portlandAddressIn(text: string): PortlandQuery | null {
  const named = CITY.exec(text.trim());
  const match = named ?? ZIP.exec(text.trim());
  const [, head = "", postcode = null] = match ?? [];
  const [street = "", ...between] = head
    .replace(UNIT, "")
    .split(",")
    .map((part) => part.trim());
  if (!PLAIN_NUMBER.test(street)) return null;
  // Something between street and city may be a neighborhood, or another town
  // ("…, Vancouver, WA near Portland"): then only a ZIP can settle it.
  const direct = between.every((part) => part === "");
  if (!direct && postcode === null) return null;
  const address = parseStreetAddress(street);
  return address ? { address, postcode, inTown: named !== null && direct } : null;
}

export function portlandAddressUrl({ number, street }: StreetAddress): URL {
  const url = new URL(PORTLAND_ADDRESS_SERVICE);
  // Letters, digits and spaces only: nothing can break out of the quotes.
  const full = `${String(number)} ${street.replace(/[^A-Z0-9 ]/g, "")}`;
  url.search = new URLSearchParams({
    where: `ADDRESS_FULL='${full}'`,
    outFields: "ADDRESS_FULL,ZIP_CODE,LATITUDE,LONGITUDE,JURISDICTION_NAME",
    returnGeometry: "false",
    f: "json",
  }).toString();
  return url;
}

/** The one house the city's answer gives for the query, or null. */
export function parsePortlandAddress(answer: unknown, query: PortlandQuery): PortlandHouse | null {
  const features = isRecord(answer) ? answer["features"] : undefined;
  if (!Array.isArray(features)) return null;
  const houses = features.flatMap((feature: unknown): PortlandHouse[] => {
    const row = isRecord(feature) ? feature["attributes"] : undefined;
    if (!isRecord(row) || row["JURISDICTION_NAME"] !== "PORTLAND") return [];
    const { ADDRESS_FULL: full, ZIP_CODE: zip, LATITUDE: lat, LONGITUDE: lng } = row;
    if (typeof full !== "string" || typeof lat !== "number" || typeof lng !== "number") return [];
    if (!sameAddress(parseStreetAddress(full), query.address)) return [];
    const postcode = typeof zip === "string" ? zip.trim() : "";
    const zipAgrees = query.postcode === null || postcode === query.postcode;
    const known = query.inTown && CITY_ZIP_FOR[query.postcode ?? ""] === postcode;
    if (!zipAgrees && !known) return [];
    if (!inPortland({ lat, lng })) return [];
    const name = `${addressLabel(query.address)}, Portland, OR ${postcode}`.trim();
    return [{ place: { lat, lng, name }, zipAgrees }];
  });
  return houses.length === 1 ? (houses[0] ?? null) : null;
}

/** The house, or null when the city does not know it or does not answer. */
export async function findPortlandAddress(
  text: string,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<PortlandHouse | null> {
  const query = portlandAddressIn(text);
  if (!query) return null;
  try {
    const url = portlandAddressUrl(query.address);
    return parsePortlandAddress(
      await getJson(url, { signal, fetchImpl, timeoutMs: TIMEOUT_MS }),
      query,
    );
  } catch {
    return null;
  }
}

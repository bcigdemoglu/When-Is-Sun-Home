/**
 * Two more of the City of Portland's public layers that bear on whether a
 * house is lived in by its owner (pure: URL builders and parsers):
 *
 *  - the live list of short-term-rental permits, which has every permit
 *    since April 2024 (the permit records stop there) and until when each
 *    one runs;
 *  - how many other houses in the region have their tax bill sent to the
 *    same address: an owner of several lives in one of them at most.
 */
import {
  attributesOf,
  portlandDateOfEpoch,
  type MailingAddress,
  type PropertyRecord,
} from "./portland";

const SERVICES = "https://www.portlandmaps.com/arcgis/rest/services/Public";
export const RENTAL_PERMITS_SERVICE = `${SERVICES}/BDS_Short_Term_Rental_Locations/MapServer/7/query`;
const TAXLOTS_SERVICE = `${SERVICES}/Taxlots/MapServer/0/query`;

const url = (service: string, params: Record<string, string>) =>
  `${service}?${new URLSearchParams({ ...params, returnGeometry: "false", f: "json" }).toString()}`;
const quoted = (value: string) => `'${value.replace(/'/g, "''")}'`;

/** One short-term-rental permit in the live list. */
export interface RentalPermit {
  /** "24ASTR-PER-00074". */
  id: string;
  /** "Active", "Expired", "Surrendered"… */
  status: string;
  /** ISO dates. */
  from: string;
  until: string | null;
  url: string | null;
}

/** The permits at the house's own address ("2507 NE 14TH AVE"). */
export function rentalPermitsUrl(siteAddress: string): string {
  return url(RENTAL_PERMITS_SERVICE, {
    where: `Address = ${quoted(siteAddress.trim())}`,
    outFields: "ApplicationID,PermitStatus,CreateDate,ExpirationDate,PortlandMapsLink",
  });
}

/** Permits proper ("…ASTR-PER-…"): not the applications for them, nor the older ones the permit records have. */
export function parseRentalPermits(answer: unknown): RentalPermit[] {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return attributesOf(answer)
    .flatMap((a): RentalPermit[] => {
      const id = text(a["ApplicationID"]);
      const from = portlandDateOfEpoch(a["CreateDate"]);
      if (!/ASTR-PER-/i.test(id) || from === null) return [];
      const link = text(a["PortlandMapsLink"]);
      return [
        {
          id,
          status: text(a["PermitStatus"]),
          from,
          until: portlandDateOfEpoch(a["ExpirationDate"]),
          url: link.startsWith("https://www.portlandmaps.com/") ? link : null,
        },
      ];
    })
    .sort((a, b) => b.from.localeCompare(a.from));
}

/** Houses (not land, condominiums or flats) whose tax bill goes to this address. */
export function sameMailUrl(mail: MailingAddress): string {
  return url(TAXLOTS_SERVICE, {
    where: `PRPCD_DESC='RESIDENTIAL IMPROVED' AND OWNERADDR=${quoted(mail.street)} AND OWNERZIP LIKE ${quoted(`${mail.zip.slice(0, 5)}%`)}`,
    returnCountOnly: "true",
  });
}

/** How many OTHER houses: this one is among them. */
export function parseOtherHouses(answer: unknown): number {
  const count =
    typeof answer === "object" && answer !== null && "count" in answer ? answer.count : undefined;
  if (typeof count !== "number") throw new Error("The city's answer has no count");
  return Math.max(0, count - 1);
}

/** Worth asking only when the bill goes somewhere else, to an address that is whole. */
export function mailToAskAbout(record: PropertyRecord): MailingAddress | null {
  const mail = record.ownerMail;
  return mail !== null && mail.street !== "" && /^\d{5}/.test(mail.zip) ? mail : null;
}

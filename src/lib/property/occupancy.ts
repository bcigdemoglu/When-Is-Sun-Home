/**
 * Did the owner live in the house, was it rented, and when? No public record
 * says so outright (Portland's rental registrations are confidential tax
 * filings, Oregon has no homestead flag), so this reads every record that
 * bears on it as dated EVIDENCE, and never more than the evidence says:
 *
 *  - where the county sends the owner's tax bill (now),
 *  - how the city labelled the house in a nuisance case ("Owner Occupied",
 *    "Residential Rental", "Vacant"), short-term-rental permits, and what
 *    complaints and permits say in words (then),
 *  - who owned it from when.
 *
 * Measured on 1,900 Portland houses (December 2026): the tax bill goes to
 * the house for 74% of the houses the city labelled owner occupied within
 * the year, and for 24% of those it labelled rentals. One record is a hint;
 * several that agree are worth more. Pure: no React, no network.
 */
import { parseStreetAddress, sameAddress } from "@/lib/trees/portland";
import { isCompanyName, type MailingAddress, type Permit, type PropertyRecord } from "./portland";

/** What one record says about the house at its date. */
export type Says = "owner" | "rented" | "short_term_rental" | "vacant" | "not_owner";

export interface Evidence {
  /** ISO date; null for how things stand now. */
  date: string | null;
  says: Says;
  source: "tax_mail" | "city_label" | "rental_permit" | "city_words";
  /** The city's record it comes from (none for the tax bill). */
  permit: Permit | null;
  /** Which owner it falls under, going by the last recorded sale. */
  under: "current" | "earlier" | "unknown";
}

// ─── Where the tax bill goes ───────────────────────────────────────────────

/** "here": to the house. "unclear": a PO box, nothing on file, or another unit. */
export type MailGoes = "here" | "elsewhere" | "unclear";

const PO_BOX = /\bP\s*O\s*(BOX|B)\b|\bBOX\s+\d|\bPOB\b|\bPMB\b/;
const UNIT = /\s(?:(?:UNIT|APT|STE|SUITE|SPC|RM|FL|NO)\b\s*#?\s*\S*|#\s*\S+).*$/;

const plain = (text: string) =>
  text
    .toUpperCase()
    .replace(/[.,']/g, "")
    .replace(/^(C\/O|%|ATTN:?)\s*/, "")
    .replace(/\s*#\s*/g, " # ")
    .replace(/\s+/g, " ")
    .trim();

/** One letter typed wrong, missing, added or swapped. */
export function oneSlipApart(a: string, b: string): boolean {
  if (a === b) return true;
  let i = 0;
  while (i < Math.min(a.length, b.length) && a.charAt(i) === b.charAt(i)) i++;
  const restA = a.slice(i);
  const restB = b.slice(i);
  return (
    restA.slice(1) === restB.slice(1) ||
    restA === restB.slice(1) ||
    restA.slice(1) === restB ||
    // Two letters swapped.
    `${restA.charAt(1)}${restA.charAt(0)}${restA.slice(2)}` === restB
  );
}

/** Is the owner's mail sent to the house itself? (Formatting, a missing unit and a typo are forgiven.) */
export function mailGoes(mail: MailingAddress | null, record: PropertyRecord): MailGoes {
  if (!mail || mail.street === "") return "unclear";
  const written = plain(mail.street);
  if (PO_BOX.test(written)) return "unclear";
  const site = plain(record.siteAddress);
  const to = parseStreetAddress(written.replace(UNIT, ""));
  const house = parseStreetAddress(site.replace(UNIT, ""));
  if (!to || !house) return "unclear";
  if (sameAddress(to, house)) {
    const units = [UNIT.exec(written)?.[0], UNIT.exec(site)?.[0]].map((unit) => unit?.trim());
    return units[0] !== undefined && units[1] !== undefined && units[0] !== units[1]
      ? "unclear"
      : "here";
  }
  const sameZip = mail.zip !== "" && mail.zip.slice(0, 5) === record.zip.slice(0, 5);
  if (sameZip && to.number === house.number) {
    // "2124 NE 36TH" for "2124 NE 36TH AVE"; "ALAMDEA" for "ALAMEDA". A digit
    // is never forgiven: 2124 NE 35th is another house, one block over.
    const [short, long] =
      to.street.length < house.street.length
        ? [to.street, house.street]
        : [house.street, to.street];
    const digits = (street: string) => street.replace(/\D/g, "");
    if (long.startsWith(`${short} `)) return "here";
    if (digits(to.street) === digits(house.street) && oneSlipApart(to.street, house.street)) {
      return "here";
    }
  }
  return "elsewhere";
}

// ─── What the city wrote ───────────────────────────────────────────────────

const LABELS: Record<string, Says> = {
  "owner occupied": "owner",
  "residential rental": "rented",
  vacant: "vacant",
};
const SHORT_TERM = /air\s?-?b\s?(n|and)\s?-?b\b|\bvrbo\b|short[-\s]?term\s+rent|\bASTR\b/i;
const RENTED =
  /\b(tenants?|renters?|land\s?lord|rental\s+(house|home|property|unit)|separate\s+rental|(is|being|been|was)\s+rented|rent(s|ing|ed)?\s+(it|out|to|the|rooms?))\b/i;
const OWNER =
  /\bowner[-\s]occupied\b|\bowner\s+(lives|resides)\b|\bhome\s?owner\s+(is\s+)?doing\b/i;
const EMPTY =
  /\b(vacant|unoccupied|abandoned|empty)\s+(house|home|property|residence|building|dwelling|SFR)\b|\b(house|home|property|residence|SFR)\s+(is\s+|currently\s+|appears\s+)*(vacant|unoccupied|abandoned|empty)\b|\bforeclosed\b/i;

/** What a permit or case says about who was in the house, or null when it says nothing. */
function saysOf(permit: Permit): Pick<Evidence, "says" | "source"> | null {
  const label = LABELS[permit.type.toLowerCase()];
  if (label !== undefined) return { says: label, source: "city_label" };
  if (/^short term rental$/i.test(permit.type)) {
    return { says: "short_term_rental", source: "rental_permit" };
  }
  const text = permit.description;
  if (SHORT_TERM.test(text)) return { says: "short_term_rental", source: "city_words" };
  // In a building permit "tenant" is a shop's: only complaints and cases are read for renters.
  if (permit.category === "enforcement") {
    if (RENTED.test(text)) return { says: "rented", source: "city_words" };
    if (EMPTY.test(text)) return { says: "vacant", source: "city_words" };
  }
  return OWNER.test(text) ? { says: "owner", source: "city_words" } : null;
}

/** Every dated record that bears on who lived in the house, newest first. */
export function datedEvidence(permits: readonly Permit[], soldOn: string | null): Evidence[] {
  return permits
    .flatMap((permit): Evidence[] => {
      const says = saysOf(permit);
      const date = permit.opened ?? permit.issued;
      if (says === null || date === null) return [];
      const under = soldOn === null ? "unknown" : date >= soldOn ? "current" : "earlier";
      return [{ ...says, date, permit, under }];
    })
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
}

// ─── Put together ──────────────────────────────────────────────────────────

export type OccupancyNow =
  "likely_owner_occupied" | "likely_not_owner_occupied" | "mixed" | "unknown";

export interface OccupancyRead {
  now: OccupancyNow;
  mail: MailGoes;
  company: boolean;
  /** The last recorded sale: the present owner's start, as far as the record goes. */
  ownedSince: string | null;
  /** Dated records, newest first (the tax bill is `mail`). */
  evidence: Evidence[];
}

/** A dated record speaks for "now" this long, years (and only if it is the present owner's). */
const RECENT_YEARS = 3;

export function readOccupancy(
  record: PropertyRecord,
  permits: readonly Permit[],
  today: string,
): OccupancyRead {
  const ownedSince = record.lastSale?.date ?? null;
  const evidence = datedEvidence(permits, ownedSince);
  const mail = mailGoes(record.ownerMail, record);
  const company = record.owners.some(isCompanyName);
  const since = `${String(Number(today.slice(0, 4)) - RECENT_YEARS)}${today.slice(4)}`;
  const latest = evidence.find(
    (item) => item.under !== "earlier" && item.date !== null && item.date >= since,
  );
  // A company cannot live in a house: its mail coming here says nothing.
  const byMail = mail === "elsewhere" ? "not_owner" : mail === "here" && !company ? "owner" : null;
  // A short-term-rental permit needs a resident: it does not speak against one.
  const byCity =
    latest === undefined || latest.says === "short_term_rental"
      ? null
      : latest.says === "owner"
        ? "owner"
        : "not_owner";
  const voices = new Set([byMail, byCity].filter((voice) => voice !== null));
  const now: OccupancyNow =
    voices.size === 0
      ? "unknown"
      : voices.size === 2
        ? "mixed"
        : voices.has("owner")
          ? "likely_owner_occupied"
          : "likely_not_owner_occupied";
  return { now, mail, company, ownedSince, evidence };
}

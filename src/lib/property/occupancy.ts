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
 * Measured in Portland (December 2026): the tax bill goes elsewhere for 21% of
 * all houses, for 72% of those the city labelled rentals, and for 21% of
 * those it labelled owner occupied: that label is what an inspector picks
 * for any house someone lives in, so it is shown but never counted. One
 * record is a hint; several that agree are worth more.
 * Pure: no React, no network.
 */
import { parseStreetAddress, sameAddress } from "@/lib/trees/portland";
import { LIVE_IN_EXEMPTIONS, shareAName, type CountyRoll, type Deed } from "./county";
import { isCompanyName, type MailingAddress, type Permit, type PropertyRecord } from "./portland";

/** What one record says about the house at its date. */
export type Says = "owner" | "rented" | "short_term_rental" | "vacant" | "not_owner";

export interface Evidence {
  /** ISO date. */
  date: string;
  says: Says;
  source: "tax_mail" | "tax_exemption" | "city_label" | "rental_permit" | "city_words";
  /** Where the tax bill went (`tax_mail` only). */
  mail: MailingAddress | null;
  /** The city's record it comes from (none for the county's). */
  permit: Permit | null;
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

/** Every dated city record that bears on who lived in the house, newest first. */
function cityEvidence(permits: readonly Permit[]): Evidence[] {
  return permits.flatMap((permit): Evidence[] => {
    const says = saysOf(permit);
    const date = permit.opened ?? permit.issued;
    return says === null || date === null ? [] : [{ ...says, date, permit, mail: null }];
  });
}

// ─── Who owned it, from when to when ───────────────────────────────────────

/** How an owner came by the house: bought, or by a deed without a price (a trust, a family…). */
export type Acquired = "sale" | "transfer" | "unknown";

/** What the records of a time suggest about the owner living there. */
export type OccupancyNow =
  "likely_owner_occupied" | "likely_not_owner_occupied" | "mixed" | "unknown";

export interface OwnerSpan {
  /** As the county writes them; null for owners the records do not name. */
  names: string | null;
  /** ISO dates; `to` is null for the present owner. */
  from: string | null;
  to: string | null;
  acquired: Acquired;
  deed: Deed | null;
  /**
   * "same_name": the owner before shares a name with this one (likely the
   * same family, or its trust). "maybe_same": nobody is named for this time,
   * and the deed that ended it had no price, so it may be the same owner.
   */
  tie: "same_name" | "maybe_same" | null;
  /** The dated records that fall in it, newest first. */
  evidence: Evidence[];
  lived: OccupancyNow;
}

function startOf(
  deed: Deed | null,
  record: PropertyRecord | null,
): Pick<OwnerSpan, "from" | "acquired"> {
  if (deed !== null && deed.priceUsd !== null) {
    return { from: deed.sold ?? deed.recorded, acquired: "sale" };
  }
  const from = deed?.recorded ?? deed?.sold ?? null;
  if (from !== null) return { from, acquired: "transfer" };
  const sale = record?.lastSale ?? null;
  return sale === null
    ? { from: null, acquired: "unknown" }
    : { from: sale.date, acquired: "sale" };
}

/** The records speak for the owner living there, or against it; a short-term rental does neither. */
function weigh(evidence: readonly Evidence[]): OccupancyNow {
  const voices = new Set(
    evidence
      .filter(({ says, source }) => {
        // Its permit needs a resident: who may be the owner or a tenant.
        if (says === "short_term_rental") return false;
        return !(says === "owner" && source === "city_label");
      })
      .map(({ says }) => says === "owner"),
  );
  if (voices.size === 0) return "unknown";
  if (voices.size === 2) return "mixed";
  return voices.has(true) ? "likely_owner_occupied" : "likely_not_owner_occupied";
}

/** Where the tax bill went on a day, as evidence; null when that says nothing. */
function mailEvidence(
  mail: MailingAddress | null,
  owner: string,
  record: PropertyRecord,
  date: string,
): Evidence | null {
  const goes = mailGoes(mail, record);
  // A company cannot live in a house: its mail coming here says nothing.
  if (goes === "unclear" || (goes === "here" && isCompanyName(owner))) return null;
  return {
    date,
    says: goes === "here" ? "owner" : "not_owner",
    source: "tax_mail",
    mail,
    permit: null,
  };
}

// ─── Put together ──────────────────────────────────────────────────────────

export interface OccupancySources {
  record: PropertyRecord;
  permits: readonly Permit[];
  /** The county's roll now, and as it stood in August 2025 (null: not to be had). */
  now: CountyRoll | null;
  then: CountyRoll | null;
  /** ISO date at the place. */
  today: string;
}

export interface OccupancyRead {
  now: OccupancyNow;
  mail: MailGoes;
  company: boolean;
  /** Exemption codes that require the owner to live there. */
  exemptions: string[];
  /** Newest first; the last may stand for everyone before the records begin. */
  owners: OwnerSpan[];
}

/** A dated record speaks for "now" this long, years (and only if it is the present owner's). */
const RECENT_YEARS = 3;

export function readOccupancy({
  record,
  permits,
  now,
  then,
  today,
}: OccupancySources): OccupancyRead {
  const names = record.owners.length > 0 ? record.owners.join(" & ") : (now?.owner ?? "");
  const company = isCompanyName(names);
  const mail = mailGoes(record.ownerMail, record);
  const exemptions = (now?.exemptions ?? []).filter((code) => LIVE_IN_EXEMPTIONS.has(code));

  // The older copy counts only while it IS older (it may be refreshed any day).
  const thenDay = then?.asOf ?? null;
  const past =
    then !== null && now !== null && thenDay !== null && thenDay < (now.asOf ?? today)
      ? { roll: then, day: thenDay, newDeed: then.deed.instrument !== now.deed.instrument }
      : null;
  const thenMail = past ? mailEvidence(past.roll.mail, past.roll.owner, record, past.day) : null;
  const nowEvidence = [
    mailEvidence(record.ownerMail, names, record, today),
    ...exemptions.slice(0, 1).map((): Evidence => ({
      date: today,
      says: "owner",
      source: "tax_exemption",
      mail: null,
      permit: null,
    })),
  ].filter((item) => item !== null);
  const evidence = [...nowEvidence, ...(thenMail ? [thenMail] : []), ...cityEvidence(permits)].sort(
    (a, b) => b.date.localeCompare(a.date),
  );

  // The deed has changed since the older copy: that copy names the owner before.
  const before = past?.newDeed === true && past.roll.deed.instrument !== "" ? past.roll : null;
  const owners: OwnerSpan[] = [];
  const add = (span: Pick<OwnerSpan, "names" | "from" | "to" | "acquired" | "deed" | "tie">) => {
    const within = evidence.filter(
      ({ date }) =>
        (span.from === null || date >= span.from) && (span.to === null || date < span.to),
    );
    // "Everyone before" may be several owners over decades: no one reading fits them.
    owners.push({
      ...span,
      evidence: within,
      lived: span.names === null && span.to !== null ? "unknown" : weigh(within),
    });
  };

  const current = startOf(now?.deed ?? null, record);
  add({
    names: names === "" ? null : names,
    ...current,
    to: null,
    deed: now?.deed ?? null,
    // Between a buyer and a seller, a shared (first) name is a coincidence.
    tie:
      before !== null && current.acquired !== "sale" && shareAName(names, before.owner)
        ? "same_name"
        : null,
  });
  let earliest = current;
  if (before !== null && current.from !== null) {
    const start = startOf(before.deed, null);
    // A copy that lags its own deed cannot date the owner before it.
    const from = start.from !== null && start.from < current.from ? start.from : null;
    earliest = { from, acquired: from === null ? "unknown" : start.acquired };
    add({
      names: before.owner === "" ? null : before.owner,
      ...earliest,
      to: current.from,
      deed: before.deed,
      tie: null,
    });
  }
  if (earliest.from !== null) {
    add({
      names: null,
      from: null,
      to: earliest.from,
      acquired: "unknown",
      deed: null,
      // After a deed without a price, the owner before may be the same one.
      tie: earliest.acquired === "transfer" ? "maybe_same" : null,
    });
  }

  const since = `${String(Number(today.slice(0, 4)) - RECENT_YEARS)}${today.slice(4)}`;
  return {
    now: weigh((owners[0]?.evidence ?? []).filter(({ date }) => date >= since)),
    mail,
    company,
    exemptions,
    owners,
  };
}

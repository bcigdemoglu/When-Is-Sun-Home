/**
 * "Lived in or rented" in words: what the card, the markdown and the JSON all
 * say about who lived in the house. The subject is always the record or the
 * house, never a person's life: a record shows where a bill goes, how a case
 * was filed, who owned the house from when. What it means is said as what it
 * usually means, and what would settle it is asked of the seller.
 */
import {
  readOccupancy,
  type Evidence,
  type MailGoes,
  type OccupancyNow,
  type OccupancyRead,
  type Says,
} from "@/lib/property/occupancy";
import type { MailingAddress, Permit, PropertyRecord } from "@/lib/property/portland";
import { titleCase } from "@/lib/trees/portland";
import { formatDate } from "./format";
import { cityText } from "./propertyText";

export const OCCUPANCY_TITLE = "Lived in or rented";
export const OCCUPANCY_CAPTION = "Who owned it, and what the records say about who lived there";
export const OCCUPANCY_CONDO_TEXT =
  "The county’s record here is the condominium’s common property, not a unit, so it does not show who lives in the unit.";

const HEADLINES: Record<OccupancyNow, string> = {
  likely_owner_occupied: "The records suggest the owner lives here.",
  likely_not_owner_occupied: "The records suggest the owner does not live here.",
  mixed: "The records point both ways on whether the owner lives here.",
  unknown: "The records do not show whether the owner lives here.",
};
export const occupancyHeadline = (read: OccupancyRead): string => HEADLINES[read.now];

/** "2124 NE 36th Ave, Portland, OR 97212": an address as the county writes it, made readable. */
export function mailingAddressText(mail: MailingAddress): string {
  const readable = (text: string) =>
    titleCase(text).replace(/\b(Ne|Nw|Se|Sw|Po)\b/g, (word) => word.toUpperCase());
  const place = [readable(mail.city), [mail.state, mail.zip].filter(Boolean).join(" ")];
  return [readable(mail.street), ...place].filter(Boolean).join(", ");
}

/** What the tax bill's address says. */
export function mailText(read: OccupancyRead, record: PropertyRecord): string {
  const address = record.ownerMail ? mailingAddressText(record.ownerMail) : null;
  if (address === null) return "The county has no mailing address on file for the owner.";
  if (read.mail === "here") {
    return read.company
      ? "The county sends the tax bill to the house, but the owner is a company, which says nothing about who lives here."
      : "The county sends the owner’s tax bill to this house, which usually means the owner lives here.";
  }
  if (read.mail === "elsewhere") {
    return `The county sends the owner’s tax bill to another address: ${address}. That often means the house is rented, a second home or empty, but some owners get their mail elsewhere.`;
  }
  return `The county sends the owner’s tax bill to ${address}, which does not show where the owner lives.`;
}

export interface OwnerPeriod {
  /** The owner(s) as the record has them, or null when it does not name them. */
  names: string | null;
  /** ISO dates; null where the record does not say (or, for `to`, for the present owner). */
  from: string | null;
  to: string | null;
  current: boolean;
  text: string;
}

function yearsBetween(from: string, to: string): string {
  const months =
    (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
    (Number(to.slice(5, 7)) - Number(from.slice(5, 7))) -
    (to.slice(8) < from.slice(8) ? 1 : 0);
  const years = Math.floor(months / 12);
  if (years < 1) return "under a year";
  return years === 1 ? "about a year" : `about ${years} years`;
}

/** Who owned the house, newest first, as far as the records go. */
export function ownerPeriods(record: PropertyRecord, today: string): OwnerPeriod[] {
  const names = record.owners.length > 0 ? record.owners.join(" & ") : null;
  const since = record.lastSale?.date ?? null;
  const who = names ?? "Owner not on file";
  const periods: OwnerPeriod[] = [
    {
      names,
      from: since,
      to: null,
      current: true,
      text:
        since === null
          ? `${who}: owner now. The county has no sale date on file, which is common for a house held a long time, inherited or moved into a trust.`
          : `${who}: since ${formatDate(since, { year: true })} (${yearsBetween(since, today)}).`,
    },
  ];
  if (since !== null) {
    periods.push({
      names: null,
      from: null,
      to: since,
      current: false,
      text: `Earlier owners, until ${formatDate(since, { year: true })}: not named in the records available here.`,
    });
  }
  return periods;
}

const SAYS: Record<Says, string> = {
  owner: "Owner living there",
  rented: "Rented",
  short_term_rental: "Short-term rental",
  vacant: "Vacant",
  not_owner: "Owner elsewhere",
};
export const saysLabel = (says: Says): string => SAYS[says];

/** What the record behind a piece of evidence is, and what it says. */
export function evidenceText({ source, says, permit }: Evidence): string {
  if (!permit) return "";
  const words = cityText(permit.description);
  switch (source) {
    case "city_label":
      return `The city filed a nuisance case here as “${permit.type}”.${words !== "" ? ` Its note: “${words}”` : ""}`;
    case "rental_permit":
      return `A city permit to rent out rooms for short stays, which needs someone living in the house at least 270 days a year.${words !== "" ? ` Its note: “${words}”` : ""}`;
    case "city_words":
      return permit.category === "enforcement"
        ? `A complaint or case on file says: “${words}”`
        : `A permit on file ${says === "owner" ? "has the homeowner doing the work" : "says"}: “${words}”`;
    case "tax_mail":
      return "";
  }
}

const UNDER: Record<Evidence["under"], string> = {
  current: "under the present owner",
  earlier: "under an earlier owner",
  unknown: "",
};
export const underText = (under: Evidence["under"]): string => UNDER[under];

export const NO_EVIDENCE_TEXT =
  "No dated record on file says who lived here. That is usual: most houses never have such a case or permit.";

export const OCCUPANCY_NOTE =
  "These are signs, not proof. Portland’s landlords must register rentals with the city, but those filings are confidential tax records, so no public site can confirm a rental. The seller can.";

/** What settles it for certain, to ask the seller. */
export const ASK_SELLER: readonly string[] = [
  "Was any part of the house rented while you owned it? Ask for the dates in writing: Oregon’s disclosure form asks only whether the seller lives there now.",
  "If it was: the leases, and the seller’s own copies of the city’s rental registration (Schedule R), filed every year since 2018.",
  "If someone lives there now: will the house be empty at closing? If not, the buyer becomes their landlord.",
];

export interface OccupancyEntry {
  /** ISO date of the record. */
  date: string;
  says: Says;
  /** `says` in words: "Rented". */
  label: string;
  source: Evidence["source"];
  text: string;
  under: Evidence["under"];
  /** The record's page on PortlandMaps. */
  url: string | null;
}

/** The whole part, as the card draws it and the agent report passes it on. */
export interface OccupancyView {
  now: OccupancyNow;
  headline: string;
  taxBill: { goesTo: MailGoes; address: string | null; text: string };
  /** Newest first. */
  owners: OwnerPeriod[];
  /** Dated records, newest first. */
  timeline: OccupancyEntry[];
  /** Said when `timeline` is empty. */
  noTimeline: string | null;
  note: string;
  askSeller: string[];
}

export function occupancyView(
  record: PropertyRecord,
  permits: readonly Permit[],
  today: string,
): OccupancyView {
  const read = readOccupancy(record, permits, today);
  const timeline = read.evidence.flatMap((item): OccupancyEntry[] =>
    item.date === null
      ? []
      : [
          {
            date: item.date,
            says: item.says,
            label: saysLabel(item.says),
            source: item.source,
            text: evidenceText(item),
            under: item.under,
            url: item.permit?.url ?? null,
          },
        ],
  );
  return {
    now: read.now,
    headline: occupancyHeadline(read),
    taxBill: {
      goesTo: read.mail,
      address: record.ownerMail ? mailingAddressText(record.ownerMail) : null,
      text: mailText(read, record),
    },
    owners: ownerPeriods(record, today),
    timeline,
    noTimeline: timeline.length === 0 ? NO_EVIDENCE_TEXT : null,
    note: OCCUPANCY_NOTE,
    askSeller: [...ASK_SELLER],
  };
}

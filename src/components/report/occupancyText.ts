/**
 * "Owners, and lived in or rented" in words: what the card, the markdown and
 * the JSON all say about who owned the house, and who lived in it, when. The
 * subject is always the record or the house, never a person's life: a record
 * shows where a bill went, how a case was filed, when a deed was recorded.
 * What it means is said as what it usually means, and what would settle it
 * is asked of the seller.
 */
import {
  readOccupancy,
  type Evidence,
  type MailGoes,
  type OccupancyNow,
  type OccupancyRead,
  type OccupancySources,
  type OwnerSpan,
  type Says,
} from "@/lib/property/occupancy";
import type { MailingAddress, PropertyRecord } from "@/lib/property/portland";
import { titleCase } from "@/lib/trees/portland";
import { formatDate } from "./format";
import { cityText, formatUsd } from "./propertyText";

export const OCCUPANCY_TITLE = "Lived in or rented";
export const OCCUPANCY_CAPTION =
  "Who owned it and since when, and what the records say about who lived there";
export const OCCUPANCY_CONDO_TEXT =
  "The county’s record here is the condominium’s common property, not a unit, so it does not show who owns or lives in the unit.";

const day = (date: string) => formatDate(date, { year: true });

const HEADLINES: Record<OccupancyNow, string> = {
  likely_owner_occupied: "The records suggest the owner lives here.",
  likely_not_owner_occupied: "The records suggest the owner does not live here.",
  mixed: "The records point both ways on whether the owner lives here.",
  unknown: "The records do not show whether the owner lives here.",
};

/** "2124 NE 36th Ave, Portland, OR 97212": an address as the county writes it, made readable. */
export function mailingAddressText(mail: MailingAddress): string {
  const readable = (text: string) =>
    titleCase(text).replace(/\b(Ne|Nw|Se|Sw|Po)\b/g, (word) => word.toUpperCase());
  const place = [readable(mail.city), [mail.state, mail.zip].filter(Boolean).join(" ")];
  return [readable(mail.street), ...place].filter(Boolean).join(", ");
}

/** What the tax bill's address says today. */
function taxBillText(read: OccupancyRead, record: PropertyRecord): string {
  const address = record.ownerMail ? mailingAddressText(record.ownerMail) : null;
  if (address === null) return "The county has no mailing address on file for the owner.";
  if (read.mail === "here") {
    return read.company
      ? "The county sends the tax bill to the house, but the owner is a company, so that says nothing about who lives here."
      : "The county sends the owner’s tax bill to this house, which usually means the owner lives here.";
  }
  if (read.mail === "elsewhere") {
    return `The county sends the owner’s tax bill to another address: ${address}. That often means the house is rented, a second home or empty, but some owners get their mail elsewhere.`;
  }
  return `The county sends the owner’s tax bill to ${address}, which does not show where the owner lives.`;
}

const exemptionText = (codes: readonly string[]): string | null =>
  codes.length === 0
    ? null
    : `The county gives this house a tax exemption that only an owner who lives in it can have (code ${codes.join(", ")}). That is the strongest sign in the public record.`;

// ─── Owners ────────────────────────────────────────────────────────────────

/** The county's deed codes, where their meaning is plain. */
const DEEDS: Record<string, string> = {
  WD: "warranty deed",
  SWD: "special warranty deed",
  BSD: "bargain and sale deed",
  BS: "bargain and sale deed",
  QCD: "quitclaim deed",
  QC: "quitclaim deed",
  PRD: "deed from an estate",
  TOD: "transfer-on-death deed",
  DECR: "court decree",
};

export function yearsBetween(from: string, to: string): string {
  const months =
    (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
    (Number(to.slice(5, 7)) - Number(from.slice(5, 7))) -
    (to.slice(8) < from.slice(8) ? 1 : 0);
  if (months < 1) return "under a month";
  if (months < 24) return months === 1 ? "1 month" : `${String(months)} months`;
  return `${String(Math.floor(months / 12))} years`;
}

/** How the owner came by it: the price on the deed, or what a deed without one often is. */
function acquiredText(span: OwnerSpan, before: OwnerSpan | undefined): string {
  if (span.acquired === "sale") {
    const price = span.deed?.priceUsd ?? null;
    return price === null ? "" : ` Price on the deed: ${formatUsd(price)}.`;
  }
  const kind = DEEDS[span.deed?.code ?? ""];
  const deed = ` By a deed with no price on it${kind !== undefined ? ` (${kind})` : ""}`;
  if (span.tie === "same_name") {
    return `${deed}, from an owner with a name in common: likely the same family, or its trust.`;
  }
  return before !== undefined && before.names !== null
    ? `${deed}.`
    : `${deed}: often a move into a trust or within a family, so they may have owned it earlier.`;
}

/** Who owned it, and from when to when. */
function ownerText(span: OwnerSpan, before: OwnerSpan | undefined, today: string): string {
  const { from, to } = span;
  if (to !== null && span.names === null) {
    return span.tie === "maybe_same"
      ? `Before ${day(to)}: not known. The next deed had no price, so the same owner may go back further.`
      : `Before ${day(to)}: earlier owners, not named in the records this report can read.`;
  }
  const who = span.names ?? "The owner";
  if (from === null) {
    return to === null
      ? `${who}: owner now. The county has no deed date on file, which is common for a house held a long time.`
      : `${who}: until ${day(to)}. The county has no date for when they took it over.`;
  }
  const held = yearsBetween(from, to ?? today);
  const time = to === null ? `since ${day(from)}` : `${day(from)} to ${day(to)}`;
  return `${who}: ${time} (${held}).${acquiredText(span, before)}`;
}

/** The reading of one owner's time, for the present owner and for one before. */
const LIVED: Record<OccupancyNow, [now: string, then: string]> = {
  likely_owner_occupied: ["Suggests the owner lives there", "Suggests the owner lived there"],
  likely_not_owner_occupied: [
    "Suggests the owner does not live there",
    "Suggests the owner did not live there",
  ],
  mixed: ["Points both ways", "Points both ways"],
  unknown: ["Does not settle who lives there", "Does not settle who lived there"],
};

/** One sign, short enough for a list of them. */
function signOf({ source, says, permit }: Evidence): string {
  switch (source) {
    case "tax_mail":
      return says === "owner" ? "tax bill sent to the house" : "tax bill sent elsewhere";
    case "tax_exemption":
      return "tax exemption for an owner living there";
    case "rental_permit":
      return "short-term rental permit";
    case "city_label":
      return `city case filed as “${permit?.type ?? ""}”`;
    case "city_words":
      return says === "rented"
        ? "complaint that mentions renting"
        : says === "short_term_rental"
          ? "short-term rental complaint"
          : says === "vacant"
            ? "complaint that calls it empty"
            : "homeowner named in the city’s notes";
  }
}

/** What is on file for the time of one owner: each kind of sign with its years. */
function livedText(span: OwnerSpan): string {
  if (span.evidence.length === 0) return "Nothing on file says who lived there in that time.";
  const years = new Map<string, string[]>();
  for (const item of [...span.evidence].reverse()) {
    const sign = signOf(item);
    const list = years.get(sign) ?? [];
    const year = item.date.slice(0, 4);
    if (!list.includes(year)) list.push(year);
    years.set(sign, list);
  }
  const signs = [...years].map(([sign, list]) => `${sign} (${list.join(", ")})`);
  const everyoneBefore = span.names === null && span.to !== null;
  const reading = everyoneBefore
    ? "On file from that time"
    : LIVED[span.lived][span.to === null ? 0 : 1];
  return `${reading}: ${signs.join("; ")}.`;
}

// ─── The dated records ─────────────────────────────────────────────────────

const SAYS: Record<Says, string> = {
  owner: "Owner living there",
  rented: "Rented",
  short_term_rental: "Short-term rental",
  vacant: "Empty",
  not_owner: "Owner elsewhere",
};

/** What the record behind a piece of evidence is, and what it says. */
function evidenceText({ source, says, permit, mail }: Evidence): string {
  if (source === "tax_mail") {
    return says === "owner"
      ? "The county sent the owner’s tax bill to the house."
      : `The county sent the owner’s tax bill to another address${mail ? `: ${mailingAddressText(mail)}` : ""}.`;
  }
  if (source === "tax_exemption" || permit === null) {
    return "The house has a tax exemption that only an owner who lives in it can have.";
  }
  const words = cityText(permit.description);
  const note = words !== "" ? ` Its note: “${words}”` : "";
  switch (source) {
    case "city_label":
      return `The city filed a nuisance case here as “${permit.type}”.${says === "owner" ? " Inspectors use that label loosely, so it is a weak sign." : ""}${note}`;
    case "rental_permit":
      return `A city permit to rent out rooms for short stays. It requires someone, the owner or a tenant, to live in the house at least 270 days a year.${note}`;
    case "city_words":
      return permit.category === "enforcement"
        ? `A complaint or case on file says: “${words}”`
        : `A permit on file says: “${words}”`;
  }
}

export const NO_EVIDENCE_TEXT =
  "No dated record on file says who lived here. That is usual: most houses never have such a case or permit.";
export const COUNTY_MISSING_TEXT =
  "The county’s deed record could not be loaded, so ownership dates here come from the last recorded sale alone.";

export const OCCUPANCY_NOTE =
  "These are signs, not proof. Portland’s landlords must register rentals with the city, but those filings are confidential tax records, so no public site can confirm a rental. The seller can.";

/** What settles it for certain, to ask the seller. */
export const ASK_SELLER: readonly string[] = [
  "Was any part of the house rented while you owned it? Ask for the dates in writing: Oregon’s disclosure form asks only whether the seller lives there now.",
  "If it was: the leases, and the seller’s own copies of the city’s rental registration (Schedule R), filed every year since 2018.",
  "If someone lives there now: will the house be empty at closing? If not, the buyer becomes their landlord.",
];

/** The county recorder's index of deeds: every owner since 2002, for a person to look up. */
export const RECORDER_URL = "https://multcorecords.com/";
const traceText = (instrument: string) =>
  `Every deed since 2002, with the names on it, is in the county recorder’s free search${instrument !== "" ? ` (this owner’s deed is document ${instrument})` : ""}. It is made for people, not programs, so this report cannot read it.`;

// ─── The whole part ────────────────────────────────────────────────────────

export interface OwnerPeriod {
  /** As the county writes them, or null when the records do not name them. */
  names: string | null;
  /** ISO dates; null where the record does not say (or, for `to`, for the present owner). */
  from: string | null;
  to: string | null;
  current: boolean;
  acquired: OwnerSpan["acquired"];
  priceUsd: number | null;
  deed: { code: string; kind: string | null; document: string; recorded: string | null } | null;
  tie: OwnerSpan["tie"];
  text: string;
  /** What the records of that time suggest about the owner living there, and why. */
  lived: OccupancyNow;
  livedText: string;
}

export interface OccupancyEntry {
  /** ISO date of the record. */
  date: string;
  says: Says;
  /** `says` in words: "Rented". */
  label: string;
  source: Evidence["source"];
  text: string;
  /** The record's page on PortlandMaps. */
  url: string | null;
}

/** The whole part, as the card draws it and the agent report passes it on. */
export interface OccupancyView {
  /** Whether the owner lives there today, going by the records. */
  now: OccupancyNow;
  headline: string;
  taxBill: { goesTo: MailGoes; address: string | null; text: string };
  /** Said when the house has a tax exemption that requires the owner to live there. */
  exemption: string | null;
  /** Newest first. */
  owners: OwnerPeriod[];
  /** Where to look up every earlier owner. */
  trace: { text: string; url: string };
  /** Dated records, newest first (today's tax bill is `taxBill`). */
  timeline: OccupancyEntry[];
  /** Said when `timeline` is empty. */
  noTimeline: string | null;
  notes: string[];
  askSeller: string[];
}

export function occupancyView(sources: OccupancySources): OccupancyView {
  const { record, now, today } = sources;
  const read = readOccupancy(sources);
  const timeline = read.owners
    .flatMap(({ evidence }) => evidence)
    .filter(({ date, permit }) => permit !== null || date !== today)
    .map((item): OccupancyEntry => ({
      date: item.date,
      says: item.says,
      label: SAYS[item.says],
      source: item.source,
      text: evidenceText(item),
      url: item.permit?.url ?? null,
    }));
  return {
    now: read.now,
    headline: HEADLINES[read.now],
    taxBill: {
      goesTo: read.mail,
      address: record.ownerMail ? mailingAddressText(record.ownerMail) : null,
      text: taxBillText(read, record),
    },
    exemption: exemptionText(read.exemptions),
    owners: read.owners.map((span, i) => ({
      names: span.names,
      from: span.from,
      to: span.to,
      current: span.to === null,
      acquired: span.acquired,
      priceUsd: span.deed?.priceUsd ?? null,
      deed:
        span.deed === null
          ? null
          : {
              code: span.deed.code,
              kind: DEEDS[span.deed.code] ?? null,
              document: span.deed.instrument,
              recorded: span.deed.recorded,
            },
      tie: span.tie,
      text: ownerText(span, read.owners[i + 1], today),
      lived: span.lived,
      livedText: livedText(span),
    })),
    trace: { text: traceText(now?.deed.instrument ?? ""), url: RECORDER_URL },
    timeline,
    noTimeline: timeline.length === 0 ? NO_EVIDENCE_TEXT : null,
    notes: [...(now === null ? [COUNTY_MISSING_TEXT] : []), OCCUPANCY_NOTE],
    askSeller: [...ASK_SELLER],
  };
}

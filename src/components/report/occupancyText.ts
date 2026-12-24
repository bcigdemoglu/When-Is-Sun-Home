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
import type { MailingAddress } from "@/lib/property/portland";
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
/** The same when some of the records did not come: only what was read is spoken for. */
const headlineText = (now: OccupancyNow, cityMissing: boolean): string =>
  cityMissing ? HEADLINES[now].replace("The records", "The records read so far") : HEADLINES[now];

/** "2124 NE 36th Ave, Portland, OR 97212": an address as the county writes it, made readable. */
export function mailingAddressText(mail: MailingAddress): string {
  const readable = (text: string) =>
    titleCase(text).replace(/\b(Ne|Nw|Se|Sw|Po)\b/g, (word) => word.toUpperCase());
  const place = [readable(mail.city), [mail.state, mail.zip].filter(Boolean).join(" ")];
  return [readable(mail.street), ...place].filter(Boolean).join(", ");
}

/** What the tax bill's address says today. */
function taxBillText(read: OccupancyRead, otherHouses: number | null): string {
  const address = read.mail ? mailingAddressText(read.mail) : null;
  if (address === null) return "The county has no mailing address on file for the owner.";
  const others =
    otherHouses === null || otherHouses === 0
      ? ""
      : ` The tax bill${otherHouses === 1 ? " of 1 other house in the region goes" : `s of ${String(otherHouses)} other houses in the region go`} to that address too.`;
  if (read.goes === "here") {
    return read.company
      ? "The county sends the tax bill to the house, but the owner is a company, so that says nothing about who lives here."
      : "The county sends the owner’s tax bill to this house, which usually means the owner lives here.";
  }
  if (read.goes === "elsewhere") {
    return `The county sends the owner’s tax bill to another address: ${address}. That often means the house is rented, a second home or empty, but some owners get their mail elsewhere.${others}`;
  }
  return `The county sends the owner’s tax bill to ${address}, which does not show where the owner lives.${others}`;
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

/** Below any house's value in Portland since 2000: a share of the house, or a price between relatives. */
const LOW_PRICE_USD = 100_000;

/** How the owner came by it: the price on the deed, or what a deed without one often is. */
function acquiredText(span: OwnerSpan, before: OwnerSpan | undefined): string {
  if (span.acquired === "sale") {
    const price = span.deed?.priceUsd ?? null;
    if (price === null) return "";
    const low = price < LOW_PRICE_USD && (span.from ?? "") >= "2000";
    return ` Price on the deed: ${formatUsd(price)}${low ? ", far below market value, so probably not an ordinary sale" : ""}.`;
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
      ? `Before ${day(to)}: the records do not show who owned it. The deed of that day had no price, so it may have been the same owner or family.`
      : `Before ${day(to)}: earlier owners, not named in the records this report can read.`;
  }
  const who = span.names ?? "The owner";
  if (from === null) {
    return to === null
      ? `${who}: owner now. The records do not date when they became the owner, which is common for a house held a long time.`
      : `${who}: until ${day(to)}. The county has no date for when they took it over.`;
  }
  const held = yearsBetween(from, to ?? today);
  const time = to === null ? `since ${day(from)}` : `${day(from)} to ${day(to)}`;
  return `${who}: ${time} (${held}).${acquiredText(span, before)}`;
}

/** What each kind of record says, in words: in the list of periods, and of the dated records. */
const SAYS: Record<Says, string> = {
  owner: "Owner likely living there",
  not_owner: "Owner likely living elsewhere",
  rented: "Likely rented",
  part_rented: "Part of it likely rented",
  short_term_rental: "Short-term rental",
  occupied: "Lived in, by whom is not shown",
  vacant: "Reported empty",
};

/** One sign, short enough for a list of them. */
function signOf({ source, says, permit }: Evidence): string {
  switch (source) {
    case "tax_mail":
      return says === "owner" ? "tax bill sent to the house" : "tax bill sent elsewhere";
    case "tax_exemption":
      return "tax exemption for an owner living there";
    case "rental_permit":
      return "city permit";
    case "city_label":
      return `city case filed as “${permit?.type ?? ""}”`;
    case "city_words":
      return permit?.category === "enforcement" ? "a complaint" : "a permit’s notes";
  }
}

export interface LivedPeriod {
  /** The years with a record that says so: ["2025", "2026"]. No record, no year. */
  years: string[];
  says: Says;
  /** `says` in words: "Likely rented". */
  label: string;
  /** What says so: ["tax bill sent to the house"]. */
  signs: string[];
}

/** An owner's time in the years that have a record, oldest first: a year speaks for itself alone. */
function livedPeriods(span: OwnerSpan): LivedPeriod[] {
  const periods: LivedPeriod[] = [];
  for (const item of [...span.evidence].reverse()) {
    const year = item.date.slice(0, 4);
    const sign = signOf(item);
    const last = periods.at(-1);
    if (last?.says !== item.says) {
      periods.push({ years: [year], says: item.says, label: SAYS[item.says], signs: [sign] });
      continue;
    }
    if (!last.years.includes(year)) last.years.push(year);
    if (!last.signs.includes(sign)) last.signs.push(sign);
  }
  return periods;
}

function livedText(
  span: OwnerSpan,
  periods: readonly LivedPeriod[],
  today: string,
  cityMissing: boolean,
): string {
  // Without the city's records, "nothing on file" would claim to have looked.
  if (periods.length === 0) {
    return cityMissing
      ? "Who lived there in that time is not known here just now."
      : "Nothing on file says who lived there in that time.";
  }
  const said = periods.map(
    ({ years, label, signs }) =>
      `${years.join(", ")}: ${label.toLowerCase()} (${signs.join("; ")}).`,
  );
  const covered = new Set(periods.flatMap(({ years }) => years)).size;
  const last = Number((span.to ?? today).slice(0, 4));
  const whole = span.from !== null && last - Number(span.from.slice(0, 4)) + 1 <= covered;
  return `${said.join(" ")}${whole || cityMissing ? "" : " No record covers the other years."}`;
}

// ─── The dated records ─────────────────────────────────────────────────────

const SHORT_STAYS =
  "A city permit to rent out rooms for short stays. It requires someone, the owner or a tenant, to live in the house at least 270 days a year.";

/** What a case's label does and does not show. */
function labelText(type: string): string {
  if (/^owner occupied$/i.test(type)) {
    return " Inspectors use that label for any house someone lives in, rented or not.";
  }
  if (/^occupied building$/i.test(type)) return " The label does not say who lived there.";
  return /^garbage service$/i.test(type)
    ? " City rules make a landlord provide it, so such a case suggests a rental."
    : "";
}

/** What the record behind a piece of evidence is, and what it says (`quote`: the city's own words too). */
function evidenceText(item: Evidence, quote: boolean): string {
  const { source, says, permit, mail, rental } = item;
  if (rental !== null) {
    const until = rental.until === null ? "" : `, until ${day(rental.until)}`;
    return `${SHORT_STAYS} The city lists it as “${rental.status}”${until}.`;
  }
  if (source === "tax_mail") {
    return says === "owner"
      ? "The county sent the owner’s tax bill to the house."
      : `The county sent the owner’s tax bill to another address${mail ? `: ${mailingAddressText(mail)}` : ""}.`;
  }
  if (source === "tax_exemption" || permit === null) {
    return "The house has a tax exemption that only an owner who lives in it can have.";
  }
  const words = quote ? cityText(permit.description) : "";
  const note = words !== "" ? ` Its note: “${words}”` : "";
  switch (source) {
    case "city_label":
      return `The city filed a case here as “${permit.type}”.${labelText(permit.type)}${note}`;
    case "rental_permit":
      return `${SHORT_STAYS}${note}`;
    case "city_words": {
      const said = words !== "" ? `: “${words}”` : ".";
      return permit.category === "enforcement"
        ? `Reported to the city, which is not a finding of the city’s${said}`
        : `Noted on a permit${said}`;
    }
  }
}

export const NO_EVIDENCE_TEXT =
  "No dated record on file says who lived here. That is usual: most houses never have such a case or permit.";
/** Nobody looked, so this does not say that there is none. */
const NO_TIMELINE_YET_TEXT =
  "The city’s records could not all be loaded just now, so none can be listed here.";
export const COUNTY_MISSING_TEXT =
  "No deed record from the county could be read for this house just now, so ownership dates here come from the last recorded sale alone.";

export const CITY_MISSING_TEXT =
  "The city’s cases, complaints and rental permits for this house could not all be loaded just now, so signs from them may be missing here. Try again shortly.";

export const OCCUPANCY_NOTE =
  "These are signs, not proof. Portland’s landlords must register rentals with the city, but those filings are confidential tax records, so no public site can confirm a rental. The seller can.";

const unitsText = (units: number) =>
  `The county counts ${String(units)} homes on this lot: one may be rented while the owner lives in another.`;

/** What settles it for certain, to ask the seller. */
export const ASK_SELLER: readonly string[] = [
  "Was any part of the house rented while you owned it? Ask for the dates in writing: Oregon’s disclosure form asks about today, not about past renting.",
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
  /** Who seems to have lived there in that time, for each year that has a record. */
  lived: LivedPeriod[];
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
  taxBill: {
    goesTo: MailGoes;
    address: string | null;
    /** Other houses in the region whose tax bill goes to the same address (null: not asked, or not known). */
    otherHouses: number | null;
    text: string;
  };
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

export function occupancyView(
  sources: OccupancySources & {
    otherHouses: number | null;
    /** Leave out the city's own words (a shorter answer). */
    brief?: boolean;
    /** Some of the city's records did not come. */
    cityMissing?: boolean;
  },
): OccupancyView {
  const { record, now, today, otherHouses, brief = false, cityMissing = false } = sources;
  const read = readOccupancy(sources);
  const timeline = read.owners
    .flatMap(({ evidence }) => evidence)
    .filter(
      ({ date, source }) => date !== today || (source !== "tax_mail" && source !== "tax_exemption"),
    )
    .map((item): OccupancyEntry => ({
      date: item.date,
      says: item.says,
      label: SAYS[item.says],
      source: item.source,
      text: evidenceText(item, !brief),
      url: item.permit?.url ?? item.rental?.url ?? null,
    }));
  return {
    now: read.now,
    headline: headlineText(read.now, cityMissing),
    taxBill: {
      goesTo: read.goes,
      address: read.mail ? mailingAddressText(read.mail) : null,
      otherHouses,
      text: taxBillText(read, otherHouses),
    },
    exemption: exemptionText(read.exemptions),
    owners: read.owners.map((span, i) => {
      const lived = livedPeriods(span);
      return {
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
        lived,
        livedText: livedText(span, lived, today, cityMissing),
      };
    }),
    trace: { text: traceText(now?.deed.instrument ?? ""), url: RECORDER_URL },
    timeline,
    noTimeline: timeline.length > 0 ? null : cityMissing ? NO_TIMELINE_YET_TEXT : NO_EVIDENCE_TEXT,
    notes: [
      ...(cityMissing ? [CITY_MISSING_TEXT] : []),
      ...(now === null ? [COUNTY_MISSING_TEXT] : []),
      ...((record.units ?? 1) > 1 ? [unitsText(record.units ?? 1)] : []),
      OCCUPANCY_NOTE,
    ],
    askSeller: [...ASK_SELLER],
  };
}

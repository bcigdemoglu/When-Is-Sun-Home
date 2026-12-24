/**
 * Did the owner live in the house, was it rented, and when? No public record
 * says so outright (Portland's rental registrations are confidential tax
 * filings, Oregon has no homestead flag), so this reads every record that
 * bears on it as dated EVIDENCE, and never more than the evidence says:
 *
 *  - who owned the house from when to when (the county's deeds),
 *  - where the county sends the owner's tax bill, now and in August 2025,
 *    and exemptions only a resident owner can have,
 *  - how the city labelled the house in a nuisance case ("Owner Occupied",
 *    "Residential Rental", "Vacant"), short-term-rental permits, and what
 *    complaints and permits say in words.
 *
 * Measured in Portland (December 2026): the tax bill goes elsewhere for 21% of
 * all houses, for 72% of those the city labelled rentals, for about 21% of
 * those it labelled owner occupied (what an inspector picks for any house
 * someone lives in) and about 20% of those it labelled vacant: only the
 * labels that mean a rental are counted, the others are shown. One record is a hint, and
 * it speaks for its own year only, never for the whole time of an owner.
 * Pure: no React, no network.
 */
import { parseStreetAddress, sameAddress } from "@/lib/trees/portland";
import { STATE_NAMES } from "@/lib/geocode/listingMatch";
import { LIVE_IN_EXEMPTIONS, shareAName, type CountyRoll, type Deed } from "./county";
import { isCompanyName, type MailingAddress, type Permit, type PropertyRecord } from "./portland";
import type { RentalPermit } from "./rentals";

/** What one record says about the house at its date. */
export type Says =
  | "owner"
  | "not_owner"
  | "rented"
  /** A room, the basement, a unit: the owner may well live in the rest. */
  | "part_rented"
  | "short_term_rental"
  /** Someone lived there: the record does not show who. */
  | "occupied"
  | "vacant";

export interface Evidence {
  /** ISO date. */
  date: string;
  says: Says;
  source: "tax_mail" | "tax_exemption" | "city_label" | "rental_permit" | "city_words";
  /** Where the tax bill went (`tax_mail` only). */
  mail: MailingAddress | null;
  /** The city's record it comes from, if it does. */
  permit: Permit | null;
  /** The short-term-rental permit it comes from, in the city's live list. */
  rental: RentalPermit | null;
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
  const [zip, houseZip] = [mail.zip.slice(0, 5), record.zip.slice(0, 5)];
  const differ = (a: string, b: string) => a !== "" && b !== "" && a !== b;
  // The same street address in another town is another house (a blank says nothing).
  if (differ(zip, houseZip) && differ(plain(mail.city), plain(record.city))) return "elsewhere";
  if (sameAddress(to, house)) {
    const units = [UNIT.exec(written)?.[0], UNIT.exec(site)?.[0]].map((unit) => unit?.trim());
    return units[0] !== undefined && units[1] !== undefined && units[0] !== units[1]
      ? "unclear"
      : "here";
  }
  if (zip === "" || zip !== houseZip || to.number !== house.number) return "elsewhere";
  // "2124 NE 36TH" for "2124 NE 36TH AVE"; "ALAMDEA" for "ALAMEDA". Never
  // forgiven: a digit (NE 35th is one block over) or the direction (N, NE).
  const [short, long] =
    to.street.length < house.street.length ? [to.street, house.street] : [house.street, to.street];
  if (long.startsWith(`${short} `)) return "here";
  const digits = (street: string) => street.replace(/\D/g, "");
  const direction = (street: string) => /^(N|S|E|W|NE|NW|SE|SW)\s/.exec(street)?.[1];
  return digits(to.street) === digits(house.street) &&
    direction(to.street) === direction(house.street) &&
    oneSlipApart(to.street, house.street)
    ? "here"
    : "elsewhere";
}

// ─── What the city wrote ───────────────────────────────────────────────────

const LABELS: Record<string, Says> = {
  "owner occupied": "occupied",
  "occupied building": "occupied",
  "residential rental": "rented",
  // City Code 29.30.140.C: the owner of a rental of up to four units must
  // provide it. Citywide, 34% of these houses (1,978, no sale since) get the
  // tax bill at the house, against about 80% of all houses.
  "garbage service": "rented",
  vacant: "vacant",
};
const SHORT_TERM = /air\s?-?b\s?(n|and)\s?-?b\b|\bvrbo\b|short[-\s]?term\s+rent|\bASTR\b/i;
/**
 * What the words say is read from what they DO say, never from what they fail
 * to rule out: "owner lives in this house" and "owner lives in California"
 * begin alike, and a wrong "rented" or "lives elsewhere" is the worst mistake
 * this can make. A text it does not understand says nothing.
 */
const RENTED =
  /\b(tenants?|renters?|land\s?lord|rental\s+(house|home|property|unit|bedrooms?|rooms?|with|w\/o|has|is|does)|(is|be|a|occupied|residential|separate)\s+rental|renting\s+(the\s+)?(basement|garage|attic|house|home)|(is|being|been|was)\s+rented|rent(s|ing|ed)?\s+(it|out|to|the|rooms?))\b/gi;
/**
 * Said of the rental word itself, with only small words between: "never a
 * rental", "not sure whether the house is rented". "No heat in rental house"
 * denies the heat.
 */
const DENIED =
  /(\b(no|not|never|without|denies|unknown|unsure)|n['’]t)(\s+(a|an|any|used|as|be|being|have|has|having|occupied|by|think|believe|currently|longer|the|if|whether|this|that|is|it|sure|house|home|property))*\s*$/i;
/** "Previous tenant"; or the text itself does not know: "owner/tenant". */
const FORMER =
  /\b(previous|former|formerly|prior|past|ex|used\s+to\s+be)[\s-]*((a|an|the)\s*)?$|\bowner\s*(\/|or)\s*$/i;
const GONE =
  /^\s*((have|had|has|was|were|been|got|just|recently|all)\s+)*(moved\s+out|left|vacated|evicted|gone|are\s+gone|no\s+longer|not\s+lived|(have|has)n['’]?t\s+lived)\b/i;
/** Not yet: "wants to rent out basement", "will be a rental", "remodeling house to rent it out". */
const PLANNED =
  /\b(plan(s|ned|ning)?|wants?|wanting|intend(s|ed|ing)?|converting|hop(es|ing)|going|propos\w*|like)\b(?!.*\band\b)[^.;]*$|(\b(will|would|may|might|could)(\s+(be|soon|also|only|not|then))*|(?<!\bused\s)\bto(\s+be)?)(\s+an?)?\s*$/i;
/** A rental that is not a house. */
const THING =
  /\b(dumpster|trailer|vans?|RV|moving|equipment|tools?|party|toilet|trucks?|cars?|u-?haul|scooter|motorcycle|boat|storage|container|pods?|porta|potty|bikes?|(lawn\s?)?mowers?|own|signs?)\b/i;
/** Another house than this one. */
const ELSEWHERE =
  /\b(next\s+door|neighbor|neighbour|across\s+(the\s+)?street|adjacent|another\s+(house|home|property)|(house|home|property|building|rental)\s+(is\s+)?(behind|to\s+the\s+(north|south|east|west|rear))\b|complainant\s+is)/i;
/** Only part of the house: words that say which. */
const PART =
  /\b((bed)?rooms?|basement|studio|garage|attic|apartment|apt|ADU|upstairs|downstairs|separate\s+rental)\b/i;
/** That part itself is what is let, so nothing is said of the rest. */
const PART_LET =
  /\brent(s|ing|ed)?\s+(out\s+)?(the\s+|a\s+)?((bed)?rooms?|basement|studio|garage|attic|ADU|upstairs|downstairs)\b|\b((bed)?rooms?|basement|studio|garage|attic|ADU|upstairs|downstairs)\s+(is\s+|are\s+|being\s+)*rented\b/i;
/** The house's owner: nothing, or a word for the house, before it ("tree owner" is another). */
const HOUSE_OWNER = String.raw`(?:^|[.;:,!?/()]\s*|\s[-–]\s*|\b(?:the|this|property|house|building|and|but|says|states|that)\s+)(?:home\s?)?owners?\s+`;
const OWNER = new RegExp(
  String.raw`(?<!\bnot\s)(?<!\bnon[-\s])\bowner[-\s]occupied\b|${HOUSE_OWNER}(?:lives|resides)\s+(?:here|there|on[-\s]?site|in\s+(?:(?:the|this|main)\s+)*(?:house|home|basement|residence)(?!\s+(?:in|across|behind|next|on|at|down)\b))\b|\bhome\s?owner\s+(?:is\s+)?doing\b`,
  "i",
);
/** Another state, or a town that is not Portland: "in" alone could be "in this house". */
const FAR_PLACE = [
  ...Object.values(STATE_NAMES).filter((name) => name !== "oregon"),
  "vancouver|seattle|beaverton|gresham|hillsboro|lake oswego|tigard|milwaukie|salem|eugene|bend",
].join("|");
/** "Washington Park", "Virginia St": a place in Portland named after one. */
const NOT_ITSELF = String.raw`(?!\s+(?:park|st|street|ave|avenue|blvd|rd|road|dr|drive|ct|court)\b)(?![^.;]*\b(?:half|part)\b)`;
/** The owner is somewhere else, in so many words. */
const AWAY = new RegExp(
  String.raw`${HOUSE_OWNER}(?:(?:does\s+not|do\s+not|doesn['’]?t|don['’]?t)\s+(?:(?:live|reside)\s+(?:here|there|on[-\s]?site|(?:at|on|in)\s+(?:the\s+|this\s+)?(?:property|house|home|site|residence|address|premises))(?![^.;]*\b(?:but\s+(?:in|at)|lives?\s+in|full[-\s]?time)\b)|occupy\s+(?:the\s+|this\s+)?(?:property|house|home|residence))|(?:lives?|resides?)\s+(?:elsewhere|out\s+of\s+(?:the\s+)?(?:state|town|country|area|city)|in\s+(?:another|a\s+different)\s+(?:house|home|city|state|town|country)|in\s+(?:${FAR_PLACE})\b${NOT_ITSELF}))\b`,
  "i",
);
const EMPTY =
  /(?<!\bnot\s)(?<!\bnot\sa\s)\b(vacant|unoccupied|abandoned|empty)\s+(house|home|property|residence|building|structure|dwelling|SFR)\b|\b(house|home|property|residence|SFR)\s+(is\s+|now\s+|currently\s+|appears\s+)*(vacant|unoccupied|abandoned|empty)\b|\bforeclosed\b/i;
/** "Abandoned structure behind garage" is a shed. */
const OUTBUILDING =
  /\b(vacant|unoccupied|abandoned|empty)\s+(structure|building)\b.*\b(garage|shed|yard)\b/i;
/** What a garbage-service case has to be about to count as one. */
const GARBAGE = /garbage|trash|refuse|recycl|debris|service|\bcans?\b|rent|tenant/i;

/** The words speak of tenants or a rental (`said`), and mean this house, now (`so`). */
function rentedIn(text: string): { said: boolean; so: boolean } {
  const matches = [...text.matchAll(RENTED)];
  const so = matches.some((match) => {
    const [words] = match;
    const before =
      text
        .slice(0, match.index)
        .split(/[.;!?]/)
        .at(-1) ?? "";
    const rest = text.slice(match.index + words.length);
    const after = rest.split(/[.;!?]/)[0] ?? "";
    if ([DENIED, FORMER, PLANNED].some((pattern) => pattern.test(before))) return false;
    // "Tenants moved out", "Is this a rental?"
    if (GONE.test(after) || rest.startsWith("?", after.length)) return false;
    const twoWords = [
      ...before.trim().split(/\s+/).slice(-2),
      ...after.trim().split(/\s+/).slice(0, 2),
    ].join(" ");
    // A tenant may own a truck; a truck may be rented.
    if (!/tenant|renter|land/i.test(words) && THING.test(twoWords)) return false;
    return !ELSEWHERE.test(`${before}${words}${after}`);
  });
  return { said: matches.length > 0, so };
}

type Finding = Pick<Evidence, "says" | "source">;

/** What a permit or case says about who was in the house; mostly nothing. */
function findingsIn(permit: Permit): Finding[] {
  if (/^short term rental$/i.test(permit.type)) {
    return [{ says: "short_term_rental", source: "rental_permit" }];
  }
  const text = permit.description;
  const findings: Finding[] = [];
  // One record says each thing once: its label first, then its words.
  const add = (says: Says, source: Evidence["source"]) => {
    if (!findings.some((found) => found.says === says)) findings.push({ says, source });
  };
  const type = permit.type.toLowerCase();
  const enforcement = permit.category === "enforcement";
  const rented = rentedIn(text);
  const ownerThere = OWNER.test(text) && !ELSEWHERE.test(text);
  const partLet = enforcement && rented.so && PART_LET.test(text);

  const label = LABELS[type];
  // The case's own words overrule a rental label when only a part is let, and
  // a garbage case's also when they are about something else or deny it (an
  // inspector's "Residential Rental" stands).
  const labelHolds =
    label === "rented"
      ? !partLet &&
        (type !== "garbage service" ||
          ((text.trim() === "" || GARBAGE.test(text)) &&
            !ownerThere &&
            !(rented.said && !rented.so)))
      : true;
  if (label !== undefined && labelHolds) add(label, "city_label");
  if (SHORT_TERM.test(text)) add("short_term_rental", "city_words");
  // In a building permit "tenant" is a shop's: only complaints and cases are read for renters.
  else if (enforcement) {
    if (rented.so) add(PART.test(text) ? "part_rented" : "rented", "city_words");
    else if (EMPTY.test(text) && !OUTBUILDING.test(text) && !ELSEWHERE.test(text))
      add("vacant", "city_words");
  }
  if (ownerThere) add("owner", "city_words");
  if (enforcement && AWAY.test(text) && !ELSEWHERE.test(text)) add("not_owner", "city_words");
  return findings;
}

function cityEvidence(permits: readonly Permit[]): Evidence[] {
  return permits.flatMap((permit) => {
    const date = permit.opened ?? permit.issued;
    return date === null
      ? []
      : findingsIn(permit).map((found) => ({ ...found, date, permit, mail: null, rental: null }));
  });
}

const rentalEvidence = (rentals: readonly RentalPermit[]): Evidence[] =>
  rentals.map((rental) => ({
    date: rental.from,
    says: "short_term_rental",
    source: "rental_permit",
    mail: null,
    permit: null,
    rental,
  }));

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
    rental: null,
  };
}

// ─── Who owned it, from when to when ───────────────────────────────────────

/** How an owner came by the house: bought, or by a deed without a price (a trust, a family…). */
export type Acquired = "sale" | "transfer" | "unknown";

export interface OwnerSpan {
  /** As the county writes them; null for owners the records do not name. */
  names: string | null;
  /** ISO dates; `to` is null for the present owner. */
  from: string | null;
  to: string | null;
  acquired: Acquired;
  /** The deed that made them the owner. */
  deed: Deed | null;
  /**
   * "same_name": the owner before shares a name with this one (likely the
   * same family, or its trust). "maybe_same": nobody is named for this time,
   * and the deed that ended it had no price, so it may be the same owner.
   */
  tie: "same_name" | "maybe_same" | null;
  /** The dated records of their time, newest first. */
  evidence: Evidence[];
}

type Start = Pick<OwnerSpan, "from" | "acquired" | "deed">;
const UNKNOWN_START: Start = { from: null, acquired: "unknown", deed: null };

/** A deed of this kind names who inherits the house one day: it makes nobody the owner yet. */
const namesAnHeir = (deed: Deed) => deed.code === "TOD";
const YEAR_MS = 366 * 86_400_000;

function startOf(deed: Deed, today: string): Start {
  const { sold, recorded, priceUsd } = deed;
  // A sale is dated days before its deed is recorded; years before is a typing error.
  const apart = sold !== null && recorded !== null ? Date.parse(recorded) - Date.parse(sold) : 0;
  const from = priceUsd !== null && apart < YEAR_MS ? (sold ?? recorded) : (recorded ?? sold);
  if (from === null || from > today) return { ...UNKNOWN_START, deed };
  return { from, acquired: priceUsd !== null ? "sale" : "transfer", deed };
}

const sameNames = (a: string, b: string) => plain(a) === plain(b);

/** The present owner's start, and the owner before when a copy of the roll names one. */
function ownersOnRecord(
  record: PropertyRecord,
  names: string,
  now: CountyRoll | null,
  then: CountyRoll | null,
  today: string,
): { current: Start; before: (Start & { names: string }) | null } {
  if (now === null) {
    const sale = record.lastSale;
    return {
      current: sale === null ? UNKNOWN_START : { from: sale.date, acquired: "sale", deed: null },
      before: null,
    };
  }
  const heirs = namesAnHeir(now.deed);
  const newer =
    then !== null && then.deed.instrument !== "" && then.deed.instrument !== now.deed.instrument
      ? then
      : null;
  // Re-recorded, or naming an heir: the same owner, whose real deed is the one before.
  if (newer && (sameNames(names, newer.owner) || (heirs && shareAName(names, newer.owner)))) {
    const current = namesAnHeir(newer.deed) ? UNKNOWN_START : startOf(newer.deed, today);
    return { current, before: null };
  }
  if (heirs && newer === null) return { current: UNKNOWN_START, before: null };
  const current = startOf(now.deed, today);
  if (newer === null || current.from === null) return { current, before: null };
  const start = namesAnHeir(newer.deed) ? UNKNOWN_START : startOf(newer.deed, today);
  // A copy that lags its own deed cannot date the owner before it.
  const dated = start.from !== null && start.from < current.from;
  return { current, before: { ...(dated ? start : UNKNOWN_START), names: newer.owner } };
}

// ─── Put together ──────────────────────────────────────────────────────────

/** Whether the owner lives there today, going by the records. */
export type OccupancyNow =
  "likely_owner_occupied" | "likely_not_owner_occupied" | "mixed" | "unknown";

export interface OccupancySources {
  record: PropertyRecord;
  permits: readonly Permit[];
  /** The county's roll now, and as it stood in August 2025 (null: not to be had). */
  now: CountyRoll | null;
  then: CountyRoll | null;
  /** Short-term-rental permits since April 2024. */
  rentals: readonly RentalPermit[];
  /** ISO date at the place. */
  today: string;
}

export interface OccupancyRead {
  now: OccupancyNow;
  /** Where the tax bill goes today, and whether that is the house. */
  mail: MailingAddress | null;
  goes: MailGoes;
  company: boolean;
  /** Exemption codes that require the owner to live there. */
  exemptions: string[];
  /** Newest first; the last may stand for everyone before the records begin. */
  owners: OwnerSpan[];
}

/** The owner(s) of record: whole and freshest from the county; the city's copy lags, and cuts long names. */
export function ownerNames(record: PropertyRecord, now: CountyRoll | null): string {
  return now !== null && now.owner !== "" ? now.owner : record.owners.join(" & ");
}
/** Where their tax bill goes. */
export function ownerMail(record: PropertyRecord, now: CountyRoll | null): MailingAddress | null {
  return now?.mail ?? record.ownerMail;
}

/** Which way the records that count speak on the owner living there. */
function weigh(evidence: readonly Evidence[]): OccupancyNow {
  const voices = new Set(
    evidence.flatMap(({ says }) =>
      // The rest settles nothing: a permit for short stays needs a resident, who may be
      // a tenant; rooms are rented out by owners who live there; an empty house has an owner.
      says === "owner" ? [true] : says === "not_owner" || says === "rented" ? [false] : [],
    ),
  );
  if (voices.size === 0) return "unknown";
  if (voices.size === 2) return "mixed";
  return voices.has(true) ? "likely_owner_occupied" : "likely_not_owner_occupied";
}

/** A dated record speaks for "now" this long, years (and only if it is the present owner's). */
const RECENT_YEARS = 3;

export function readOccupancy(sources: OccupancySources): OccupancyRead {
  const { record, permits, now, rentals, today } = sources;
  // The older copy counts only while it IS older (it may be refreshed any day).
  const thenDay = sources.then?.asOf ?? null;
  const nowDay = now?.asOf ?? null;
  const then = nowDay !== null && thenDay !== null && thenDay < nowDay ? sources.then : null;
  const names = ownerNames(record, now);
  const mail = ownerMail(record, now);
  const exemptions = (now?.exemptions ?? []).filter((code) => LIVE_IN_EXEMPTIONS.has(code));

  const dated = [...cityEvidence(permits), ...rentalEvidence(rentals)];
  const todays = [
    mailEvidence(mail, names, record, today),
    exemptions.length === 0
      ? null
      : ({
          date: today,
          says: "owner",
          source: "tax_exemption",
          mail: null,
          permit: null,
          rental: null,
        } satisfies Evidence),
  ].filter((item) => item !== null);
  const older =
    then !== null && thenDay !== null
      ? [mailEvidence(then.mail, then.owner, record, thenDay)].filter((item) => item !== null)
      : [];

  const owners: OwnerSpan[] = [];
  /** `own`: the evidence that names its owner itself, whatever its date. */
  const add = (span: Omit<OwnerSpan, "evidence">, own: Evidence[]) => {
    const { from, to } = span;
    const within = dated.filter(
      ({ date }) => (from === null || date >= from) && (to === null || date < to),
    );
    owners.push({
      ...span,
      evidence: [...within, ...own].sort((a, b) => b.date.localeCompare(a.date)),
    });
  };

  const { current, before } = ownersOnRecord(record, names, now, then, today);
  // The older bill is the owner's the older copy names, even when it lags a sale by weeks.
  const olderIsCurrent = then !== null && then.deed.instrument === now?.deed.instrument;
  const sameOwner =
    olderIsCurrent || (then !== null && before === null && sameNames(names, then.owner));
  add(
    {
      names: names === "" ? null : names,
      to: null,
      ...current,
      // Between a buyer and a seller, a shared (first) name is a coincidence.
      tie:
        before !== null && current.acquired !== "sale" && shareAName(names, before.names)
          ? "same_name"
          : null,
    },
    [...todays, ...(sameOwner ? older : [])],
  );
  if (before !== null) {
    const { names: beforeNames, ...start } = before;
    add(
      { names: beforeNames === "" ? null : beforeNames, to: current.from, ...start, tie: null },
      older,
    );
  }
  const earliest = before ?? current;
  if (earliest.from !== null) {
    add(
      {
        names: null,
        ...UNKNOWN_START,
        to: earliest.from,
        // After a deed without a price, the owner before may be the same one.
        tie: earliest.acquired === "transfer" ? "maybe_same" : null,
      },
      [],
    );
  }

  const since = `${String(Number(today.slice(0, 4)) - RECENT_YEARS)}${today.slice(4)}`;
  return {
    // Today's bill, and what else is recent. An older bill is history, not a second voice.
    now: weigh(
      (owners[0]?.evidence ?? []).filter(
        ({ date, source }) => date >= since && (source !== "tax_mail" || date === today),
      ),
    ),
    mail,
    goes: mailGoes(mail, record),
    company: isCompanyName(names),
    exemptions,
    owners,
  };
}

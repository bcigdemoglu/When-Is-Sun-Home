/**
 * The words and numbers of the report's Property section. Pure.
 *
 * Tone: what the record shows, with a date, and the question it raises.
 * Never a verdict: no "red flag", no "risk score", no "flip". A permit that
 * is not on file is not proof that no work was done.
 */
import { MONTHS_SHORT, formatCount } from "@/components/shared/format";
import type {
  FloodZone,
  LandslideDeposit,
  Lid,
  Permit,
  PropertyRecord,
  StreetSegment,
  Susceptibility,
  Waiver,
} from "@/lib/property/portland";
import { permitDate } from "@/lib/property/portland";
import type { Signal, SystemKey } from "@/lib/property/signals";
import { addressLabel, titleCase } from "@/lib/trees/portland";

import { at, hasText } from "./guards";

// ─── Numbers and dates ─────────────────────────────────────────────────────

/** "$800,000". */
export function formatUsd(value: number): string {
  return `$${formatCount(value)}`;
}

/** "+12%", "−3%", "0%". */
export function formatChange(fraction: number): string {
  const percent = Math.round(fraction * 100);
  if (percent === 0) return "0%";
  return `${percent > 0 ? "+" : "−"}${Math.abs(percent)}%`;
}

/** "2022-07-19" → "Jul 2022". */
export function formatMonthYear(iso: string | null): string {
  const match = hasText(iso) ? /^(\d{4})-(\d{2})/.exec(iso) : null;
  const month = match ? monthShort(at(match, 2)) : undefined;
  return match && month !== undefined ? `${month} ${at(match, 1)}` : "";
}

/** "2022-07-19" → "Jul 19, 2022". */
export function formatFullDate(iso: string | null): string {
  const match = hasText(iso) ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  const month = match ? monthShort(at(match, 2)) : undefined;
  return match && month !== undefined ? `${month} ${Number(at(match, 3))}, ${at(match, 1)}` : "";
}

/** "07" → "Jul"; undefined for a number that is not a month (01–12). */
function monthShort(twoDigits: string): string | undefined {
  return MONTHS_SHORT[Number(twoDigits) - 1];
}

/** Whole years from one ISO date to another. */
export function yearsBetween(from: string, to: string): number {
  const years = Number(to.slice(0, 4)) - Number(from.slice(0, 4));
  return to.slice(5) < from.slice(5) ? years - 1 : years;
}

/** "this year", "1 yr ago", "15 yrs ago". */
export function formatAge(from: string, today: string): string {
  const years = yearsBetween(from, today);
  if (years < 1) return "this year";
  return `${years} yr${years === 1 ? "" : "s"} ago`;
}

// ─── The city's words ──────────────────────────────────────────────────────

const KEEP_UPPER = new Set([
  "ADU",
  "SFR",
  "SFD",
  "HVAC",
  "BES",
  "ROW",
  "DHW",
  "FAU",
  "LLC",
  "PGE",
  "PDX",
  "HS",
  "LU",
  "ET",
  "PT",
  "MT",
  "RS",
  "OR",
  "N",
  "S",
  "E",
  "W",
  "NE",
  "NW",
  "SE",
  "SW",
]);

/**
 * The city's text, which is mostly written in capitals and carries clerical
 * markers, made readable: the markers ("*SINGLE PDF*", "FULL PDOX BATCH",
 * runs of asterisks) go, and text in capitals is put in sentence case
 * ("REPLACE OIL FIRED FURNACE" → "Replace oil fired furnace";
 * "200A SERVICE - FOR 100A PANEL" → "200A service - for 100A panel").
 * Text mostly in mixed case keeps its case.
 */
export function cityText(raw: string): string {
  const value = expandShorthand(redact(raw))
    .replace(/\b(single|full)\s+(pdf|pdox)(\s+batch)?\b\s*[-:,]?/gi, " ")
    .replace(/\*+/g, " ")
    // "¿" stands where the city's system lost a quote or an inch mark.
    .replace(/\u00bf/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-:,;.]+/, "")
    .trim();
  // Sentence by sentence: the city often follows capitals with a mixed-case note.
  return value
    .split(/(?<=[.!?;])\s+/)
    .map(sentenceCase)
    .join(" ");
}

function sentenceCase(sentence: string): string {
  const letters = sentence.replace(/[^A-Za-z]/g, "");
  const capitals = sentence.replace(/[^A-Z]/g, "").length;
  if (letters === "" || capitals < letters.length * 0.6) return sentenceStart(sentence);
  let first = true;
  return sentence
    .split(/(\s+)/)
    .map((word) => {
      if (/^\s+$/.test(word)) return word;
      const bare = word.replace(/[^A-Za-z0-9]/g, "");
      let out = word.toLowerCase();
      if (KEEP_UPPER.has(bare) || /^\d+[A-Z]{1,3}$|^[A-Z]{1,3}\d+[A-Z]?$/.test(bare)) out = word;
      else if (first && /[A-Za-z]/.test(word))
        out = out.replace(/[a-z]/, (letter) => letter.toUpperCase());
      if (/[A-Za-z0-9]/.test(word)) first = false;
      return out;
    })
    .join("");
}

const sentenceStart = (text: string) =>
  text.replace(/[a-z]/, (letter, offset: number) =>
    offset === text.search(/[A-Za-z]/) ? letter.toUpperCase() : letter,
  );

/** Web links, email addresses and phone numbers are cut from the city's free text. */
function redact(text: string): string {
  return text
    .replace(/\s*[-–:]?\s*(\bhttps?:\/\/\S+|\bwww\.\S+)/gi, "")
    .replace(/\b[\w.+-]+@[\w-]+(\.[\w-]+)+\b/g, "[email]")
    .replace(/(\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g, "[phone]");
}

/** The city's shorthand that hides the words that matter. */
function expandShorthand(text: string): string {
  return text
    .replace(/\bCOMPL\w*\.?\s+R(E)?C(EI)?V?D\b\.?:?/gi, "Complaint received:")
    .replace(/\bW\/?WOP\b/gi, "work without a permit")
    .replace(/\bW\/O\s+(A\s+)?PERMIT\b/gi, "without a permit")
    .replace(/\bBSMT\b/gi, "basement");
}

/** At most `max` characters, cut at a word, with an ellipsis. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut.slice(0, max)).replace(/[\s,;:.\-]+$/, "")}…`;
}

/** "Electrical", "Building: alteration", "Sewer repair"… */
export function permitLabel(permit: Permit): string {
  const kind = permit.kind;
  if (/^residential 1 & 2 family permit$/i.test(kind) || /^commercial building permit$/i.test(kind))
    return permit.work !== "" ? `Building: ${permit.work.toLowerCase()}` : "Building";
  if (/^bes - sewer repair permit$/i.test(kind)) return "Sewer repair";
  if (/^bes - sewer connection plumbing permit$/i.test(kind)) return "Sewer connection";
  if (/^mechanical minor labels$/i.test(kind)) return "Mechanical (minor)";
  if (/^home occupation permit$/i.test(kind))
    return /short term rental/i.test(permit.type) ? "Short-term rental" : "Home occupation";
  const label = kind.replace(/ permit$/i, "");
  return label !== "" ? label : "Record";
}

/** "Final", "Expired", "Under review" (the bureau suffixes dropped). */
export function statusLabel(status: string): string {
  const value = status
    .replace(/\s*-\s*(UF|TM|PW|TR|WE)$/i, "")
    .replace(/-TM$/i, "")
    .trim();
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}

// ─── The record ────────────────────────────────────────────────────────────

/** "2124 NE 36th Ave" (or the county's own spelling when it cannot be read). */
export function recordAddress(record: PropertyRecord): string {
  return record.address ? addressLabel(record.address) : titleCase(record.siteAddress);
}

/** "2124 NE 36th Ave, Portland, OR 97212": for a listing search. */
export function recordFullAddress(record: PropertyRecord): string {
  const city = record.city !== "" ? titleCase(record.city) : "Portland";
  return `${recordAddress(record)}, ${city}, OR${record.zip !== "" ? ` ${record.zip}` : ""}`;
}

export const OUTSIDE_PORTLAND_TEXT =
  "Property records here come from the City of Portland, so they cover Portland addresses only.";
export const NOT_A_REPORT =
  "What the city and county have on file, not an inspection, an appraisal or a title report.";
export const VALUE_NOTE =
  "The county's real market value on January 1 of each year, set for taxes: not an appraisal or a sale estimate, and work done after January 1 is not in it.";

// ─── Signals ───────────────────────────────────────────────────────────────

export interface SignalText {
  title: string;
  /** What the record shows. */
  fact: string;
  /** The question it raises. */
  ask: string;
}

const listPermits = (permits: readonly Permit[], max = 3) => {
  const shown = permits
    .slice(0, max)
    .map((permit) => {
      const year = (permitDate(permit) ?? "").slice(0, 4);
      const what =
        permit.description !== "" ? clip(cityText(permit.description), 90) : permitLabel(permit);
      return year !== "" ? `${year}: ${what}` : what;
    })
    .join("; ");
  return permits.length > max ? `${shown}; and ${permits.length - max} more` : shown;
};

const countOf = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function signalText(signal: Signal): SignalText {
  switch (signal.kind) {
    case "renovatedAfterSale": {
      const { sale, permits } = signal;
      const verb = sale.priceUsd !== null ? "Sold" : "Changed hands";
      const price =
        sale.priceUsd !== null ? ` for ${formatUsd(sale.priceUsd)}` : " (no price recorded)";
      const finaled = permits.filter((permit) => permit.finaled !== null).length;
      const declared = permits.reduce((sum, permit) => sum + (permit.valuationUsd ?? 0), 0);
      return {
        title: `${verb}, then worked on`,
        fact: `${verb} ${formatMonthYear(sale.date)}${price}${
          signal.companyOwner ? "; the owner of record is a company" : ""
        }. Since then: ${countOf(permits.length, "permit")} issued, ${finaled} finaled${
          declared > 0 ? `, ${formatUsd(declared)} of work declared by the applicants` : ""
        } (${listPermits(permits, 2)}).`,
        ask: "Ask for the contractor list, the final inspections and any warranties, and compare the work with the listing's claims. Each permit's PortlandMaps page names the contractor. The county's values are set each January 1, so work after that is not in them.",
      };
    }
    case "openWork":
      return {
        title: "Issued, not finaled",
        fact: `${countOf(signal.permits.length, "permit")} issued and not yet finaled (${listPermits(signal.permits)}). City status as of today.`,
        ask: "Ask the seller to finish the work and get it finaled before closing: open permits can pass to the buyer.",
      };
    case "applications":
      return {
        title: "Applied for, never issued",
        fact: `${countOf(signal.permits.length, "application")} on file that ${signal.permits.length === 1 ? "was" : "were"} never issued (${listPermits(signal.permits)}).`,
        ask: "Ask whether this work was done, and under which permit.",
      };
    case "sidewalkRepair":
      return {
        title: "A city-ordered sidewalk repair",
        fact: `The city ordered a sidewalk repair here, not yet finaled (${listPermits(signal.permits)}).`,
        ask: "The owner pays for it, and it passes to a new owner: ask the seller to finish it, and get it finaled, before closing.",
      };
    case "condo":
      return {
        title: "A condominium's common property",
        fact: "The county's record here is the condominium's common property (the owners' association's account), not a unit. Permits and cases below are the whole building's.",
        ask: "The unit's own sale, value and owner are on its PortlandMaps page: search the unit's address there. Ask the association for its reserve study and planned assessments.",
      };
    case "expiredWork":
      return {
        title: "Permits that lapsed",
        fact: `${countOf(signal.permits.length, "permit")} expired without a final inspection (${listPermits(signal.permits)}).`,
        ask: "The work may never have been inspected. Ask the seller what was done, and by whom.",
      };
    case "codeCases": {
      const open = signal.open.length;
      return {
        title: "Complaints and code cases",
        fact: `${countOf(signal.cases.length, "case")} on file (${listPermits(signal.cases)})${
          open > 0 ? `; ${open} not closed.` : "."
        }`,
        ask: "Open the cases below to read what was reported and how it was resolved.",
      };
    }
    case "oilHeat":
      return {
        title: "Oil heat in the history",
        fact: `The record mentions oil heat (${listPermits([signal.permit], 1)}).${
          signal.decommissioned
            ? ` A tank decommissioning is on file (${(signal.decommissioned.issued ?? signal.decommissioned.opened ?? "").slice(0, 4)}).`
            : ""
        }`,
        ask: "Ask whether the oil tank was removed or decommissioned, and for the certificate (Oregon DEQ keeps them).",
      };
    case "futureAssessment":
      return {
        title: "A street or sewer assessment may be ahead",
        fact: [
          signal.waivers.length > 0
            ? `${countOf(signal.waivers.length, "waiver")} on record giving up the right to object to a future ${joinWords(signal.waivers.map(waiverWhat))} improvement district (${signal.waivers
                .map((waiver) =>
                  [waiver.document, (waiver.recorded ?? "").slice(0, 4)].filter(Boolean).join(", "),
                )
                .join("; ")}).`
            : "",
          signal.lids.length > 0
            ? `In a Local Improvement District not yet completed: ${signal.lids.map((lid) => `${lid.name} (${lid.status.toLowerCase()})`).join("; ")}.`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
        ask: "Owners can be billed their share of building a street or a sewer. Ask the city (PBOT) whether a district is planned, and what the share would be.",
      };
    case "streetNotCity":
      return {
        title: "The street is not a city-paved street",
        fact: `${streetText(signal.street)}.`,
        ask: "The city does not maintain it: ask who does, and whether owners have been asked to pay for paving.",
      };
    case "mappedLandslide":
      return {
        title: "On a mapped landslide",
        fact: `Inside a landslide deposit on the state's inventory (${signal.deposits
          .map((deposit) =>
            [deposit.movement.toLowerCase(), deposit.age.toLowerCase()].filter(Boolean).join(", "),
          )
          .join("; ")}).`,
        ask: "Ask for any geotechnical report on the house, and have the foundation and drainage looked at.",
      };
    case "noSeismic":
      return {
        title: "No seismic retrofit on file",
        fact: `Built ${signal.yearBuilt}. Houses built before Oregon's 1974 statewide building code were often not bolted to their foundations; no retrofit permit is on file.${
          signal.liquefactionHigh ? " The ground here is rated high for liquefaction." : ""
        }`,
        ask: "Ask whether the house has been bolted and braced; an inspector can tell.",
      };
  }
}

// ─── Major systems ─────────────────────────────────────────────────────────

export const SYSTEM_LABELS: Record<SystemKey, string> = {
  heating: "Heating",
  waterHeater: "Water heater",
  electrical: "Electrical service",
  plumbing: "Water lines",
  sewer: "Sewer line",
  seismic: "Seismic retrofit",
  addition: "Addition or ADU",
  roof: "Roof",
};

/** What "none on file" means for a system, where it means something particular. */
export const SYSTEM_NONE: Partial<Record<SystemKey, string>> = {
  roof: "Re-roofing a house rarely needs a permit here, so the record cannot tell.",
  waterHeater: "Often replaced on a minor label that is not listed here.",
};

// ─── Ground ────────────────────────────────────────────────────────────────

export function floodText(flood: FloodZone | null): string {
  if (!flood) return "Not in a FEMA-mapped flood zone";
  if (flood.special) {
    const way = /floodway/i.test(flood.subtype) ? ", floodway" : "";
    return `FEMA zone ${flood.zone}${way}: the 1%-a-year (“100-year”) floodplain`;
  }
  if (/0\.2 pct/i.test(flood.subtype))
    return `FEMA zone ${flood.zone}: the 0.2%-a-year (“500-year”) floodplain`;
  if (/levee/i.test(flood.subtype))
    return `FEMA zone ${flood.zone}: reduced flood risk thanks to a levee`;
  return `FEMA zone ${flood.zone}: minimal flood hazard`;
}

const SURFACES: Record<string, string> = {
  AC: "Asphalt",
  "AC/AC": "Asphalt",
  "AC/PCC": "Asphalt over concrete",
  PCC: "Concrete",
  GRAVEL: "Gravel",
  BRICK: "Brick",
  COBBLE: "Cobblestone",
};
const MAINTAINERS: Record<string, string> = {
  PDXTRANS: "maintained by the city",
  PRIVATE: "privately maintained, not by the city",
  ODOT: "maintained by the state (ODOT)",
  PDXPARKS: "maintained by Portland Parks",
  CLACKCO: "maintained by Clackamas County",
};

/** "Asphalt, condition 43/100 (2020), maintained by the city". */
export function streetText(street: StreetSegment): string {
  return [
    SURFACES[street.surface] ??
      (street.surface !== "" ? titleCase(street.surface) : "Surface not recorded"),
    street.condition !== null && street.condition > 0
      ? `condition ${Math.round(street.condition)}/100${street.inspected !== null ? ` (${street.inspected})` : ""}`
      : "",
    MAINTAINERS[street.maintainedBy] ??
      (street.maintainedBy !== "" ? `maintained by ${street.maintainedBy.toLowerCase()}` : ""),
  ]
    .filter(Boolean)
    .join(", ");
}

const waiverWhat = (waiver: Waiver) =>
  waiver.type !== "" ? waiver.type.toLowerCase().replace("&", " and ") : "street";

function joinWords(items: readonly string[]): string {
  const unique = [...new Set(items)];
  return unique.length <= 1
    ? (unique[0] ?? "")
    : `${unique.slice(0, -1).join(", ")} or ${unique.at(-1)}`;
}

/** "Waiver for a street district (2001), not verified · In the … LID (completed)". */
export function assessmentsText(waivers: readonly Waiver[], lids: readonly Lid[]): string {
  const parts = [
    ...waivers.map(
      (waiver) =>
        `Waiver of objection to a ${waiverWhat(waiver)} district${hasText(waiver.recorded) ? ` (${waiver.recorded.slice(0, 4)})` : ""}${/^notver/i.test(waiver.status) ? ", not verified" : ""}`,
    ),
    ...lids.map((lid) => `${lid.name} (${lid.status.toLowerCase()})`),
  ];
  return parts.length > 0 ? parts.join(" · ") : "None on record";
}

/** "Not on a mapped landslide" / "On a mapped earth flow (historic)". */
export function depositsText(deposits: readonly LandslideDeposit[]): string {
  const [first] = deposits;
  if (first === undefined) return "Not on a mapped past landslide";
  return `On a mapped past landslide: ${[first.movement.toLowerCase(), first.age.toLowerCase()].filter(Boolean).join(", ")}`;
}

export function liquefactionText(level: Susceptibility | null): string {
  return level !== null
    ? `${level.charAt(0).toUpperCase()}${level.slice(1)} susceptibility`
    : "Not rated";
}

/**
 * What a buyer should ask about, read from the city's records of a property.
 * Pure: records in, plain facts out (the words are in
 * `components/report/propertyText.ts`).
 *
 * Every signal states what the record shows, with a date. None is a
 * verdict: a permit that is not on file is not proof that no work was done
 * (small or old work often had none), and a record on file is not proof that
 * the work was good.
 */
import {
  isCompanyName,
  isExpiredWork,
  isOpen,
  permitDate,
  type LandslideDeposit,
  type Lid,
  type Permit,
  type PropertyRecord,
  type StreetSegment,
  type Waiver,
} from "./portland";

// ─── Major systems ─────────────────────────────────────────────────────────

export type SystemKey =
  "heating" | "waterHeater" | "electrical" | "plumbing" | "sewer" | "seismic" | "addition" | "roof";

export const SYSTEM_KEYS: readonly SystemKey[] = [
  "heating",
  "waterHeater",
  "electrical",
  "plumbing",
  "sewer",
  "seismic",
  "addition",
  "roof",
];

const words = (permit: Permit) =>
  `${permit.kind} | ${permit.type} | ${permit.work} | ${permit.description}`;

/** Which major systems a work permit touched (by the city's own words). */
export function systemsOf(permit: Permit): SystemKey[] {
  if (permit.category !== "work") return [];
  const all = words(permit);
  const description = permit.description;
  const found: SystemKey[] = [];
  if (
    /furnace|heat ?pump|boiler|ductless|mini[- ]?split|\bhvac\b|forced air|heating|\bfau\b/i.test(
      description,
    )
  )
    found.push("heating");
  if (/water heater|tankless/i.test(description)) found.push("waterHeater");
  if (
    /electrical permit/i.test(permit.kind) &&
    /panel|service|\b\d{2,3} ?a(mp)?s?\b|rewire|knob/i.test(description)
  )
    found.push("electrical");
  if (
    /plumbing permit/i.test(permit.kind) &&
    /repipe|re-pipe|water (line|service)/i.test(description)
  )
    found.push("plumbing");
  if (/sewer|sewage/i.test(permit.kind) || /sewer|lateral|septic|cesspool/i.test(description))
    found.push("sewer");
  if (/seismic|retrofit|foundation bolt|anchor bolt|cripple wall|bolting/i.test(description))
    found.push("seismic");
  if (
    /^addition$|new construction/i.test(permit.work) ||
    /\badu\b|accessory dwelling|\baddition\b/i.test(description)
  )
    found.push("addition");
  if (/re-?roof|\broof\b/i.test(all) && !/roof ?top (unit|hvac)/i.test(all)) found.push("roof");
  return found;
}

export interface SystemHistory {
  system: SystemKey;
  /** The newest work permit that touched it, or null for none on file. */
  latest: Permit | null;
  /** How many permits on file touched it. */
  count: number;
}

export function systemHistory(permits: readonly Permit[]): SystemHistory[] {
  return SYSTEM_KEYS.map((system) => {
    // Newest first (see `parsePermits`): the first match is the latest.
    const matching = permits.filter((permit) => systemsOf(permit).includes(system));
    return { system, latest: matching[0] ?? null, count: matching.length };
  });
}

// ─── Signals ───────────────────────────────────────────────────────────────

/** A sale counts as "recent" this many years back. */
export const RECENT_SALE_YEARS = 3;
/** Houses built before this year predate Oregon's seismic code for houses. */
export const SEISMIC_CODE_YEAR = 1974;

export type Signal =
  | {
      kind: "renovatedAfterSale";
      sale: { date: string; priceUsd: number | null };
      /** Work permits since the sale, newest first. */
      permits: Permit[];
      /** The owner of record reads as a company. */
      companyOwner: boolean;
    }
  | { kind: "openWork"; permits: Permit[] }
  | { kind: "expiredWork"; permits: Permit[] }
  | { kind: "codeCases"; cases: Permit[]; open: Permit[] }
  | { kind: "oilHeat"; permit: Permit; decommissioned: Permit | null }
  | { kind: "noSeismic"; yearBuilt: number; liquefactionHigh: boolean }
  | { kind: "futureAssessment"; waivers: Waiver[]; lids: Lid[] }
  | { kind: "streetNotCity"; street: StreetSegment }
  | { kind: "mappedLandslide"; deposits: LandslideDeposit[] };

export interface SignalInputs {
  record: PropertyRecord | null;
  permits: readonly Permit[] | null;
  liquefactionHigh: boolean;
  /** Today in Portland, ISO. */
  today: string;
  /** The ground's records, where known (null: not here yet, or not asked). */
  waivers?: readonly Waiver[] | null;
  lids?: readonly Lid[] | null;
  street?: StreetSegment | null;
  deposits?: readonly LandslideDeposit[] | null;
}

/** A Local Improvement District whose assessment may still be ahead. */
export function isPendingLid(lid: Lid): boolean {
  return !/^(completed|retired)$/i.test(lid.status);
}

/** A street the city does not pave or maintain: its owners may be asked to pay to improve it. */
export function isStreetNotCity(street: StreetSegment): boolean {
  return street.surface === "GRAVEL" || street.maintainedBy === "PRIVATE";
}

const yearsBefore = (iso: string, years: number) =>
  `${Number(iso.slice(0, 4)) - years}${iso.slice(4)}`;

/**
 * A sale, then real work: one building permit for an alteration, addition or
 * new house, or at least two trade permits (electrical, plumbing, mechanical…).
 */
function isSubstantialWork(since: readonly Permit[]): boolean {
  const building = since.some(
    (permit) =>
      /residential 1 & 2 family|commercial building/i.test(permit.kind) &&
      /alteration|addition|new construction|demolition/i.test(`${permit.work} ${permit.type}`),
  );
  return building || since.length >= 2;
}

export function propertySignals({
  record,
  permits,
  liquefactionHigh,
  today,
  waivers,
  lids,
  street,
  deposits,
}: SignalInputs): Signal[] {
  const signals: Signal[] = [];
  const list = permits ?? [];
  const work = list.filter((permit) => permit.category === "work");

  const sale = record?.lastSale ?? null;
  if (sale && permits && sale.date >= yearsBefore(today, RECENT_SALE_YEARS)) {
    const since = work.filter((permit) => (permitDate(permit) ?? "") >= sale.date);
    if (since.length > 0 && isSubstantialWork(since)) {
      signals.push({
        kind: "renovatedAfterSale",
        sale,
        permits: since,
        companyOwner: record?.owners.some(isCompanyName) ?? false,
      });
    }
  }

  const open = work.filter(isOpen);
  if (open.length > 0) signals.push({ kind: "openWork", permits: open });
  const expired = work.filter(isExpiredWork);
  if (expired.length > 0) signals.push({ kind: "expiredWork", permits: expired });

  const cases = list.filter((permit) => permit.category === "enforcement");
  if (cases.length > 0) {
    signals.push({ kind: "codeCases", cases, open: cases.filter(isOpen) });
  }

  // Oldest mention of oil heat; a tank decommissioning, if one is on file.
  const oil = [...work].reverse().find((permit) => /\boil\b/i.test(permit.description));
  if (oil) {
    const decommissioned =
      list.find(
        (permit) =>
          /decommission/i.test(permit.description) && /tank|oil/i.test(permit.description),
      ) ?? null;
    signals.push({ kind: "oilHeat", permit: oil, decommissioned });
  }

  const yearBuilt = record?.yearBuilt ?? null;
  if (
    permits &&
    yearBuilt !== null &&
    yearBuilt < SEISMIC_CODE_YEAR &&
    !work.some((permit) => systemsOf(permit).includes("seismic"))
  ) {
    signals.push({ kind: "noSeismic", yearBuilt, liquefactionHigh });
  }

  const pendingLids = (lids ?? []).filter(isPendingLid);
  if ((waivers ?? []).length > 0 || pendingLids.length > 0) {
    signals.push({ kind: "futureAssessment", waivers: [...(waivers ?? [])], lids: pendingLids });
  }
  if (street && isStreetNotCity(street)) signals.push({ kind: "streetNotCity", street });
  if (deposits && deposits.length > 0)
    signals.push({ kind: "mappedLandslide", deposits: [...deposits] });
  return signals;
}

// ─── Sale and value ────────────────────────────────────────────────────────

/** Dollars per square foot of the county's living area, or null when either is missing. */
export function pricePerSqFt(priceUsd: number | null, sqFt: number | null): number | null {
  if (priceUsd === null || sqFt === null || priceUsd <= 0 || sqFt < 100) return null;
  return priceUsd / sqFt;
}

/** The change from one figure to another, as a fraction (0.12 = +12%), or null. */
export function change(from: number | null, to: number | null): number | null {
  if (from === null || to === null || from <= 0) return null;
  return (to - from) / from;
}

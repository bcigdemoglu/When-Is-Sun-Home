/**
 * The report's Property and Trees parts: the City of Portland's records, as
 * the cards show them, worded by the same view functions
 * (`propertyView.ts`, `treesView.ts`).
 *
 * The city's own words (permit and case descriptions) are another party's
 * free text and public record: passed on whole, only made readable
 * (`cityText`) and without invisible and control characters, which could
 * hide instructions to an agent.
 */
import { permitDate, type Permit } from "@/lib/property/portland";
import {
  OCCUPANCY_CONDO_TEXT,
  occupancyView,
  type OccupancyView,
} from "@/components/report/occupancyText";
import {
  NOT_A_REPORT,
  OUTSIDE_PORTLAND_TEXT,
  VALUE_NOTE,
  cityText,
  clip,
  signalText,
  statusLabel,
} from "@/components/report/propertyText";
import {
  BUSINESS_REGISTRY_URL,
  CONDO_COMPARE_TEXT,
  CONDO_GLANCE_TEXT,
  NO_CASES_TEXT,
  NO_LOT_TEXT,
  NO_PERMITS_TEXT,
  NOTHING_STANDS_OUT_TEXT,
  PROPERTY_SOURCES_TEXT,
  SALE_LAG_NOTE,
  SYSTEMS_NOTE,
  TRUNCATED_PERMITS_TEXT,
  compareRows,
  glanceFigures,
  groundRows,
  isCondoCommon,
  isCovered,
  isFlagged,
  ownerOf,
  permitMeta,
  propertyIntro,
  propertyLinks,
  recordLine,
  recordOf,
  saleMarkOf,
  signalsOf,
  splitPermits,
  systemRows,
  treePermitsText,
  valueRows,
  workSummary,
  type Figure,
  type Row,
  type ValueRow,
} from "@/components/report/propertyView";
import { permitLabel } from "@/components/report/propertyText";
import type { TreeReport, ListedTree } from "@/components/report/treesModel";
import { NOT_IN_SUN_HOURS, OUTSIDE_OREGON_TEXT, sentenceCase } from "@/components/report/treesText";
import {
  DIVERSITY_MIN_TREES,
  HERITAGE_TITLE,
  NO_AREA_TREES_TEXT,
  NO_BLOCK_TEXT,
  NO_HERITAGE_TEXT,
  TREES_PARTS,
  blockCaption,
  diversityLevels,
  diversityTitle,
  frontCaption,
  heritageLine,
  moreAtAddressText,
  nearestHeading,
  noFrontTreeText,
  streetTreeFacts,
  treeFacts,
  treesIntro,
  treesSourcesText,
  underWiresText,
} from "@/components/report/treesView";
import type { StreetTreeSummary } from "@/lib/trees/metrics";
import type { Place } from "@/lib/types";

import type { Loadable } from "./plan";
import type { PropertyData } from "./propertyPlan";
import { occupancyExtras } from "./propertyPlan";
import type { Part } from "./build";

/** Longest piece of the city's free text passed on: longer than any the city has on file. */
export const CITY_TEXT_MAX = 4000;

/** Bidi controls, zero-width characters, tags and other invisible or control characters. */
const INVISIBLE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB]|\uDB40[\uDC00-\uDCFF]/g;

/** Another party's text, made safe to pass on: what `cityText` keeps, without invisible characters, clipped. */
export function safeText(raw: string, max = CITY_TEXT_MAX): string {
  return clip(cityText(raw).replace(INVISIBLE, "").replace(/\s+/g, " ").trim(), max);
}

const UNAVAILABLE =
  "The City of Portland's records could not be loaded just now; try again shortly.";

function failed(...states: Loadable<unknown>[]): boolean {
  return states.some((state) => state.state === "error");
}

export interface PermitEntry {
  /** Issued (work) or opened (cases), "YYYY-MM-DD". */
  date: string | null;
  kind: string;
  status: string;
  /** Open, or expired work: worth a question. */
  flagged: boolean;
  /** "Mar 3, 2019 · final Jun 1, 2019 · valued $12,000" */
  dates: string;
  description: string | null;
  url: string | null;
}

/** The text, or null when there is none (missing or empty). */
function textOrNull(text: string | null | undefined): string | null {
  return text === undefined || text === null || text === "" ? null : text;
}

function permitEntry(permit: Permit, withText: boolean): PermitEntry {
  return {
    date: permitDate(permit),
    kind: permitLabel(permit),
    status: statusLabel(permit.status),
    flagged: isFlagged(permit),
    dates: permitMeta(permit),
    description: withText && permit.description !== "" ? safeText(permit.description) : null,
    url: textOrNull(permit.url),
  };
}

export interface PropertyPart {
  intro: string;
  links: { zillow: string | null; portlandMaps: string | null };
  /** "2124 NE 36TH AVE · Lot 1N1E25DB 1900 · R291657 · …", or null with no lot under the pin. */
  record: string | null;
  /** Null: no tax lot at the spot (`noLot` says so). */
  glance:
    | { condo: true; text: string }
    | {
        condo: false;
        /** The county's latest recorded sale (null: none on file); price null when none was recorded. */
        lastSale: { date: string; priceUsd: number | null } | null;
        /** The county's real market value by roll year, January 1. */
        valuesUsd: {
          year: number;
          landUsd: number | null;
          buildingUsd: number | null;
          totalUsd: number;
        }[];
        livingAreaSqFt: number | null;
        figures: Figure[];
        owner: string;
        ownerIsCompany: boolean;
        businessRegistry: string | null;
        values: ValueRow[];
        notes: string[];
      }
    | null;
  /** Who owned the house, and what the records say about who lived in it, and when. */
  occupancy: OccupancyView | { condo: string } | null;
  askAbout: { title: string; fact: string; ask: string }[] | { none: string } | null;
  work:
    | {
        summary: string;
        sale: { date: string; text: string } | null;
        permits: PermitEntry[];
        notes: string[];
      }
    | { none: string }
    | null;
  cases:
    { cases: PermitEntry[]; descriptions: "included" | "on_request" } | { none: string } | null;
  compare: Row[] | { condo: string } | null;
  systems: {
    rows: { system: string; value: string; note: string; url: string | null }[];
    note: string;
  } | null;
  ground: { label: string; value: string | null; status: "ok" | "unavailable" }[];
  noLot: string | null;
  notes: string[];
}

/** The city's words in it are another party's: made safe to pass on. */
const occupancyPart = (view: OccupancyView): OccupancyView => ({
  ...view,
  timeline: view.timeline.map((entry) => ({ ...entry, text: safeText(entry.text) })),
});

export function propertyPart(
  place: Place,
  data: PropertyData,
  today: string,
  caseText: boolean,
): Part<PropertyPart> {
  if (!data.inCity) return { status: "not_applicable", reason: OUTSIDE_PORTLAND_TEXT };
  if (data.city.state === "error") return { status: "unavailable", reason: UNAVAILABLE };
  if (!isCovered(data)) return { status: "not_applicable", reason: propertyIntro(data) };
  if (data.lot.state === "error") return { status: "unavailable", reason: UNAVAILABLE };

  const record = recordOf(data);
  const lot = data.lot.state === "ready" ? data.lot.value : null;
  const permits = data.permits.state === "ready" ? data.permits.value : null;
  const extras = occupancyExtras(data);
  const county = extras?.now ?? null;
  const condo = record ? isCondoCommon(record) : false;
  const split = permits ? splitPermits(permits.permits) : null;

  const ground = groundRows(data).map((row): PropertyPart["ground"][number] => ({
    label: row.label,
    value: row.value.state === "ready" ? textOrNull(row.value.value) : null,
    status: row.value.state === "error" ? "unavailable" : "ok",
  }));

  return {
    status: "ok",
    intro: propertyIntro(data),
    links: propertyLinks(place, record),
    record: record ? recordLine(record) : null,
    noLot: lot === null ? NO_LOT_TEXT : null,
    glance: !record
      ? null
      : condo
        ? { condo: true, text: CONDO_GLANCE_TEXT }
        : {
            condo: false,
            lastSale: record.lastSale
              ? { date: record.lastSale.date, priceUsd: record.lastSale.priceUsd ?? null }
              : null,
            valuesUsd: record.values.map((v) => ({
              year: v.year,
              landUsd: v.landUsd,
              buildingUsd: v.buildingUsd,
              totalUsd: v.totalUsd,
            })),
            livingAreaSqFt: record.buildingSqFt ?? null,
            figures: glanceFigures(record),
            owner: ownerOf(record, county).text,
            ownerIsCompany: ownerOf(record, county).company,
            businessRegistry: ownerOf(record, county).company ? BUSINESS_REGISTRY_URL : null,
            values: valueRows(record),
            notes: [VALUE_NOTE, SALE_LAG_NOTE],
          },
    occupancy:
      !record || !permits || !extras
        ? null
        : condo
          ? { condo: OCCUPANCY_CONDO_TEXT }
          : occupancyPart(
              occupancyView({
                record,
                permits: permits.permits,
                ...extras,
                brief: !caseText,
                today,
              }),
            ),
    askAbout:
      !record || !permits
        ? null
        : (() => {
            const signals = signalsOf(data, record, permits.permits, today);
            return signals.length === 0
              ? { none: NOTHING_STANDS_OUT_TEXT }
              : signals.map((signal) => signalText(signal));
          })(),
    work:
      !split || !permits
        ? null
        : split.work.length === 0
          ? { none: NO_PERMITS_TEXT }
          : {
              summary: workSummary(split.work),
              sale: saleMarkOf(record),
              permits: split.work.map((permit) => permitEntry(permit, true)),
              notes: [
                ...(split.trees > 0 ? [treePermitsText(split.trees)] : []),
                ...(permits.truncated ? [TRUNCATED_PERMITS_TEXT] : []),
              ],
            },
    cases: !split
      ? null
      : split.cases.length === 0
        ? { none: NO_CASES_TEXT }
        : {
            cases: split.cases.map((permit) => permitEntry(permit, caseText)),
            descriptions: caseText ? "included" : "on_request",
          },
    compare: !record
      ? null
      : condo
        ? { condo: CONDO_COMPARE_TEXT }
        : compareRows(
            record,
            data.buildings.state === "ready" ? (data.buildings.value[0] ?? null) : null,
          ),
    systems: !permits
      ? null
      : {
          rows: systemRows(permits.permits, today).map((row) => ({
            system: row.label,
            value: row.value,
            note: row.latest ? safeText(row.note, 80) : row.note,
            url: textOrNull(row.latest?.url),
          })),
          note: SYSTEMS_NOTE,
        },
    ground,
    notes: [
      NOT_A_REPORT,
      PROPERTY_SOURCES_TEXT,
      ...(failed(data.permits, data.buildings, data.county) ||
      ground.some((row) => row.status === "unavailable")
        ? ["Some of the city's and county's records could not be loaded just now."]
        : []),
    ],
  };
}

// ─── Trees ─────────────────────────────────────────────────────────────────

export interface TreeEntry {
  name: string;
  scientific: string;
  facts: Record<string, string>;
}

function treeEntry(tree: ListedTree): TreeEntry {
  return {
    name: sentenceCase(tree.common),
    scientific: tree.scientific,
    facts: Object.fromEntries(treeFacts(tree)),
  };
}

function summaryFacts(summary: StreetTreeSummary) {
  return {
    total: summary.total,
    facts: Object.fromEntries(
      streetTreeFacts(summary)
        .filter(([, value]) => (Array.isArray(value) ? value.length > 0 : value !== ""))
        .map(([label, value]) => [label, Array.isArray(value) ? value.join(", ") : value]),
    ),
    diversity:
      summary.total >= DIVERSITY_MIN_TREES
        ? {
            verdict: diversityTitle(summary),
            levels: diversityLevels(summary).map((l) => `${l.text} (${l.verdict})`),
          }
        : null,
  };
}

export interface TreesPart {
  intro: string;
  front:
    | { caption: string; trees: TreeEntry[]; more: string | null; none: null; nearest: null }
    | {
        caption: string;
        trees: [];
        more: null;
        none: string;
        nearest: { heading: string; tree: TreeEntry } | null;
      }
    | null;
  block:
    | {
        caption: string;
        streetTrees: ReturnType<typeof summaryFacts>;
        underWires: string;
        tallestFt: number | null;
      }
    | { none: string }
    | null;
  area: {
    caption: string;
    streetTrees: ReturnType<typeof summaryFacts> | { none: string } | null;
    neighborhood: string | null;
    heritage: { title: string; trees: string[] } | null;
  };
  /** The laser canopy heights are measured only in the app (in the browser). */
  canopy: string;
  notes: string[];
}

export const CANOPY_IN_APP_TEXT =
  "Canopy cover and tree heights from Oregon's laser survey are measured in the app itself (open the app link); they are not in this text version.";

export function treesPart(report: TreeReport): Part<TreesPart> {
  if (report.region === "elsewhere")
    return { status: "not_applicable", reason: OUTSIDE_OREGON_TEXT };
  if (report.region === "oregon")
    return { status: "not_applicable", reason: `${OUTSIDE_PORTLAND_TEXT} ${CANOPY_IN_APP_TEXT}` };
  const { front, block, area } = report;
  if (front.state === "error" && block.state === "error" && area.streetTrees.state === "error") {
    return { status: "unavailable", reason: UNAVAILABLE };
  }
  return {
    status: "ok",
    intro: treesIntro(report.region),
    front:
      front.state !== "ready"
        ? null
        : front.value.trees.length > 0
          ? {
              caption: frontCaption(front),
              trees: front.value.trees.map(treeEntry),
              more:
                front.value.count > front.value.trees.length
                  ? moreAtAddressText(front.value.count - front.value.trees.length)
                  : null,
              none: null,
              nearest: null,
            }
          : {
              caption: frontCaption(front),
              trees: [],
              more: null,
              none: noFrontTreeText(front.value),
              nearest: front.value.nearest
                ? {
                    heading: nearestHeading(front.value.nearest),
                    tree: treeEntry(front.value.nearest),
                  }
                : null,
            },
    block:
      block.state !== "ready"
        ? null
        : block.value === null
          ? { none: NO_BLOCK_TEXT }
          : {
              caption: blockCaption(block),
              streetTrees: summaryFacts(block.value.summary),
              underWires: underWiresText(block.value.wires),
              tallestFt: block.value.tallestFt,
            },
    area: {
      caption: TREES_PARTS.area.caption,
      streetTrees:
        area.streetTrees.state !== "ready"
          ? null
          : area.streetTrees.value.total > 0
            ? summaryFacts(area.streetTrees.value)
            : { none: NO_AREA_TREES_TEXT },
      neighborhood:
        area.neighborhood.state === "ready" && area.neighborhood.value
          ? area.neighborhood.value.name
          : null,
      heritage:
        area.heritage.state !== "ready"
          ? null
          : {
              title: HERITAGE_TITLE,
              trees:
                area.heritage.value.length === 0
                  ? [NO_HERITAGE_TEXT]
                  : area.heritage.value.map(
                      (tree) =>
                        `${sentenceCase(tree.common)}${tree.scientific !== "" ? ` (${tree.scientific})` : ""}: ${heritageLine(tree)}`,
                    ),
            },
    },
    canopy: CANOPY_IN_APP_TEXT,
    notes: [NOT_IN_SUN_HOURS, treesSourcesText(report.region, null)],
  };
}

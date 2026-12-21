/**
 * The Trees section's words, built from a `TreeReport` once: what the card
 * lays out and what the agent-facing report says. No React here.
 */
import type { CanopyCover } from "@/components/map/canopySummary";
import type { TreeSurvey } from "@/components/map/trees";
import type { StreetTreeSummary } from "@/lib/trees/metrics";
import { addressLabel, parseStreetAddress, type HeritageTree } from "@/lib/trees/portland";

import { formatCount } from "./format";
import type { BlockSection, FrontSection, ListedTree, TreeRegion } from "./treesModel";
import {
  OUTSIDE_PORTLAND_TEXT,
  blockTitle,
  diversityLine,
  formatFeet,
  formatInches,
  formatInventoried,
  formatOffset,
  formatShare,
  leafText,
  sentenceCase,
  siteText,
  wiresText,
} from "./treesText";

/** A block needs this many street trees before the 10-20-30 rule says anything. */
export const DIVERSITY_MIN_TREES = 10;

export const TREES_PARTS = {
  front: { title: "In front, on the street" },
  backyard: { title: "Backyard" },
  block: { title: "This block" },
  area: { title: "The area", caption: "About a quarter mile around the pin (1,300 ft)" },
} as const;

export function treesIntro(region: TreeRegion): string {
  return region === "portland"
    ? "Street trees from the city's inventory, tree heights and canopy from the state's laser survey."
    : `Tree heights and canopy from the state's laser survey. ${OUTSIDE_PORTLAND_TEXT}`;
}

export function whereText(distanceM: number, bearingDeg: number): string {
  const offset = formatOffset(distanceM, bearingDeg);
  return offset === "at the pin" ? offset : `${offset} of the pin`;
}

/** "1408 NE KNOTT ST" → "1408 NE Knott St". */
export function heritageAddress(text: string): string {
  const parsed = parseStreetAddress(text);
  return parsed ? addressLabel(parsed) : text;
}

export function canopyValue(cover: CanopyCover | null): string {
  return cover && cover.cover !== null ? formatShare(cover.cover) : "–";
}

/** A street tree's facts, as label and value; only those the city recorded. */
export function treeFacts(tree: ListedTree): [string, string][] {
  const facts: [string, string][] = [
    ["Trunk", tree.diameterIn !== null ? `${formatInches(tree.diameterIn)} across` : ""],
    ["Condition", tree.condition],
    ["Mature size", tree.matureSize],
    ["Leaves", leafText(tree.functionalType)],
    ["Wires above", wiresText(tree.wires)],
    ["Planted in", siteText(tree.siteType, tree.siteWidthFt)],
    ["Where", whereText(tree.distanceM, tree.bearingDeg)],
    ["Inventoried", formatInventoried(tree.inventoried)],
  ];
  return facts.filter(([, value]) => value !== "");
}

export function frontCaption(front: { state: string; value?: FrontSection }): string {
  return front.state === "ready" && front.value?.address
    ? `Street trees recorded at ${addressLabel(front.value.address)}`
    : "Street trees in the public right-of-way";
}

export function moreAtAddressText(more: number): string {
  return `And ${formatCount(more)} more at this address.`;
}

export function noFrontTreeText(section: FrontSection): string {
  return section.address
    ? "No street tree recorded in front of this address."
    : "This spot has no street address, so no tree is “in front”.";
}

export function nearestHeading(tree: ListedTree): string {
  return `Nearest street tree, ${formatOffset(tree.distanceM, tree.bearingDeg)}`;
}

export function blockCaption(block: { state: string; value?: BlockSection | null }): string {
  return block.state === "ready" && block.value
    ? `${blockTitle(block.value.block)}, both sides of the street`
    : "Both sides of the street, the same hundred-block";
}

export const NO_BLOCK_TEXT = "No block to show: no street address here and no street tree nearby.";
export const FEW_TREES_TEXT =
  "Too few trees on one block for the 10-20-30 diversity rule; see the area below.";
export const NO_AREA_TREES_TEXT = "No street trees recorded nearby.";
export const NO_HERITAGE_TEXT = "None within 1.5 miles.";
export const HERITAGE_TITLE = "Nearest Heritage Trees";
export const DIVERSITY_RULE_TEXT =
  "No species over 10% of the trees, no genus over 20%, no family over 30%.";

export function underWiresText(wires: BlockSection["wires"]): string {
  return wires.known > 0 ? `${formatCount(wires.under)} of ${formatCount(wires.known)}` : "";
}

export function blockLotsNote(lotCount: number): string {
  return `Canopy over the ${formatCount(lotCount)} ${lotCount === 1 ? "lot" : "lots"} of this block, buildings cut out. Trees per 100 ft of street are not shown: the length of the block is not in the records.`;
}

/** The most common species, with their shares: "Norway maple 18%". */
export function speciesLines(summary: StreetTreeSummary, count = 3): string[] {
  return summary.species
    .slice(0, count)
    .map((entry) => `${sentenceCase(entry.common ?? entry.name)} ${formatShare(entry.share)}`);
}

/** A summary of street trees as label and value (the species as one line per species). */
export function streetTreeFacts(summary: StreetTreeSummary): [string, string | string[]][] {
  return [
    ["Species", speciesLines(summary)],
    [
      "Trunks",
      summary.averageDiameterIn !== null && summary.largestDiameterIn !== null
        ? `average ${formatInches(summary.averageDiameterIn)}, largest ${formatInches(summary.largestDiameterIn)}`
        : "",
    ],
    [
      "Leaves",
      summary.deciduousShare !== null && summary.evergreenShare !== null
        ? `${formatShare(summary.deciduousShare)} deciduous, ${formatShare(summary.evergreenShare)} evergreen`
        : "",
    ],
    ["Large when grown", summary.largeShare !== null ? formatShare(summary.largeShare) : ""],
    [
      "Condition",
      summary.condition
        .map((entry) => `${formatCount(entry.count)} ${entry.name.toLowerCase()}`)
        .join(", "),
    ],
  ];
}

export interface DiversityLevelText {
  name: string;
  text: string;
  verdict: string;
}

export function diversityTitle(summary: StreetTreeSummary): string {
  return `10-20-30 diversity rule: ${summary.diversity.pass ? "met" : "not met"}`;
}

export function diversityLevels(summary: StreetTreeSummary): DiversityLevelText[] {
  const { diversity } = summary;
  return (
    [
      ["Species", diversity.species, "10%"],
      ["Genus", diversity.genus, "20%"],
      ["Family", diversity.family, "30%"],
    ] as const
  ).map(([name, level, limit]) => ({
    name,
    text: diversityLine(name, level),
    verdict: level.pass ? `within ${limit}` : `over ${limit}`,
  }));
}

/** "450 ft NE · 95 ft tall · trunk 60 in · 1408 NE Knott St · designated 1993" */
export function heritageLine(
  tree: HeritageTree & { distanceM: number; bearingDeg: number },
): string {
  return [
    formatOffset(tree.distanceM, tree.bearingDeg),
    tree.heightFt !== null && tree.heightFt !== 0 ? `${formatFeet(tree.heightFt)} tall` : "",
    tree.diameterIn !== null && tree.diameterIn !== 0
      ? `trunk ${formatInches(tree.diameterIn)}`
      : "",
    heritageAddress(tree.address),
    tree.yearDesignated !== null && tree.yearDesignated !== 0
      ? `designated ${tree.yearDesignated}`
      : "",
  ]
    .filter((part) => part !== "")
    .join(" · ");
}

export function treesSourcesText(region: TreeRegion, survey: TreeSurvey | null): string {
  if (region === "elsewhere") return "";
  return `${
    region === "portland"
      ? "Street trees: City of Portland, Parks & Recreation Urban Forestry inventory (2022–2024). Heritage trees and neighborhoods: City of Portland. Lot lines: City of Portland / Metro RLIS taxlots. "
      : ""
  }Tree heights: Oregon DOGAMI lidar${survey ? ` (${survey.year})` : ""}.`;
}

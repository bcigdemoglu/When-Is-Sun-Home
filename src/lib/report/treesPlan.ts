/**
 * The Trees section's questions to the City of Portland, in order: the lot
 * and the nearby street trees first, then the block they decide (the lot's
 * address, else the nearest street tree's), then the block's trees and lots;
 * the area, the heritage trees and the neighborhood alongside. Run by the
 * browser (`useTreeReport`, which adds the laser canopy heights measured in
 * its worker) and the server (`loadTreeData`) alike.
 *
 * Host: www.portlandmaps.com only (see `lib/trees/portland.ts`, including
 * the taxlot privacy rule: address, area and outline only).
 */
import { addressFor, blockFor, treeRegion, type TreeInputs } from "@/components/report/treesModel";
import {
  areaStreetTreesUrl,
  blockStreetTreesUrl,
  blockTaxlotsUrl,
  heritageTreesUrl,
  nearbyStreetTreesUrl,
  neighborhoodUrl,
  parseHeritageTrees,
  parseNeighborhood,
  parseStreetTreeGroups,
  parseStreetTrees,
  parseTaxlots,
  taxlotUrl,
  type Block,
  type HeritageTree,
  type Neighborhood,
  type Taxlot,
} from "@/lib/trees/portland";
import type { LatLng, Place, StreetTree, StreetTreeGroup } from "@/lib/types";
import {
  ask,
  NONE,
  runPlan,
  WAIT,
  type Decision,
  type JsonFetcher,
  type Plan,
  type States,
} from "./plan";

export interface TreeRecords {
  lot: Taxlot | null;
  nearby: StreetTree[];
  blockTrees: StreetTree[];
  blockLots: Taxlot[];
  area: { species: StreetTreeGroup[]; traits: StreetTreeGroup[] };
  heritage: HeritageTree[];
  neighborhood: Neighborhood | null;
}

export interface TreesInput {
  place: Place;
  /** To the nearest metre or so: the same spot is one cache entry. */
  spot: LatLng;
  /** The city's records are asked for only in Portland. */
  portland: boolean;
}

export type TreeStates = States<TreeRecords>;

export function treesInput(place: Place): TreesInput {
  return {
    place,
    spot: { lat: Number(place.lat.toFixed(5)), lng: Number(place.lng.toFixed(5)) },
    portland: treeRegion(place) === "portland",
  };
}

/** The block the report is about; undefined until the lot and nearby trees say. */
export function blockOfInput(
  input: TreesInput,
  before: Partial<TreeStates>,
): Block | null | undefined {
  const resolved = addressFor(input.place, before.lot ?? WAIT);
  return blockFor(
    resolved === undefined ? undefined : (resolved?.address ?? null),
    before.nearby ?? WAIT,
    input.spot,
  );
}

function ofBlock<T>(
  input: TreesInput,
  before: Partial<TreeStates>,
  then: (block: Block) => Decision<T>,
): Decision<T> {
  if (!input.portland) return NONE;
  const block = blockOfInput(input, before);
  if (block === undefined) return WAIT;
  return block === null ? NONE : then(block);
}

export const TREES_PLAN: Plan<TreesInput, TreeRecords> = [
  {
    id: "lot",
    decide: ({ portland, spot }: TreesInput) =>
      portland
        ? ask(["trees", "lot", spot.lat, spot.lng], taxlotUrl(spot), (json) => {
            const lots = parseTaxlots(json);
            // Stacked lots (condominiums) share an outline: the first with an address.
            return lots.find((candidate) => candidate.address) ?? lots[0] ?? null;
          })
        : NONE,
  },
  {
    id: "nearby",
    decide: ({ portland, spot }: TreesInput) =>
      portland
        ? ask(["trees", "nearby", spot.lat, spot.lng], nearbyStreetTreesUrl(spot), parseStreetTrees)
        : NONE,
  },
  {
    id: "blockTrees",
    decide: (input: TreesInput, before: Partial<TreeStates>) =>
      ofBlock(input, before, (block) =>
        ask(
          ["trees", "block-trees", block.street, block.hundred],
          blockStreetTreesUrl(block),
          parseStreetTrees,
        ),
      ),
  },
  {
    id: "blockLots",
    decide: (input: TreesInput, before: Partial<TreeStates>) =>
      ofBlock(input, before, (block) =>
        ask(
          ["trees", "block-lots", block.street, block.hundred],
          blockTaxlotsUrl(block),
          parseTaxlots,
        ),
      ),
  },
  {
    id: "area",
    decide: ({ portland, spot }: TreesInput) =>
      portland
        ? {
            key: ["trees", "area", spot.lat, spot.lng],
            run: async (fetchJson: JsonFetcher, signal: AbortSignal) => {
              const [species, traits] = await Promise.all([
                fetchJson(areaStreetTreesUrl(spot, "species"), signal),
                fetchJson(areaStreetTreesUrl(spot, "traits"), signal),
              ]);
              return {
                species: parseStreetTreeGroups(species),
                traits: parseStreetTreeGroups(traits),
              };
            },
          }
        : NONE,
  },
  {
    id: "heritage",
    decide: ({ portland, spot }: TreesInput) =>
      portland
        ? ask(["trees", "heritage", spot.lat, spot.lng], heritageTreesUrl(spot), parseHeritageTrees)
        : NONE,
  },
  {
    id: "neighborhood",
    decide: ({ portland, spot }: TreesInput) =>
      portland
        ? ask(
            ["trees", "neighborhood", spot.lat, spot.lng],
            neighborhoodUrl(spot),
            parseNeighborhood,
          )
        : NONE,
  },
] as Plan<TreesInput, TreeRecords>;

/**
 * The server's run of the plan, as the inputs of `buildTreeReport`. The
 * laser canopy heights are measured only in the browser (its worker): here
 * they are "none", and the report says so.
 */
export async function loadTreeInputs(
  place: Place,
  fetchJson: JsonFetcher,
  signal: AbortSignal,
): Promise<TreeInputs> {
  const states = await runPlan(TREES_PLAN, treesInput(place), fetchJson, signal);
  return { place, ...states, nearGrid: NONE, areaGrid: NONE, neighborhoodGrid: NONE };
}

"use client";

/**
 * Everything the report's Trees section asks for, fetched only once the
 * section has been opened (`enabled`), each answer cached per place by
 * TanStack Query, and every failure quiet: a section says it could not load
 * and offers to try again — no toast, no crash.
 *
 * Hosts: the City of Portland's www.portlandmaps.com (street trees, heritage
 * trees, neighborhoods, lot lines — see `lib/trees/portland.ts`, including
 * the taxlot privacy rule) and the state's DOGAMI canopy heights (see
 * `components/map/treeCanopy.ts`). Nothing else, and never an Esri host.
 */
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  areaWindow,
  nearWindow,
  neighborhoodWindow,
  type CanopyWindow,
} from "@/components/map/canopyWindow";
import { loadCanopyGrid } from "@/components/map/treeCanopy";
import { useTreeSurvey } from "@/components/map/useTreeSurvey";
import type { TreeSurvey } from "@/components/map/trees";
import type { Step } from "@/lib/report/plan";
import {
  TREES_PLAN,
  treesInput,
  type TreeRecords,
  type TreesInput,
  type TreeStates,
} from "@/lib/report/treesPlan";
import { AREA_RADIUS_M } from "@/lib/trees/portland";
import type { Place } from "@/lib/types";
import { CITY_QUERY_DEFAULTS, createCityFetcher } from "./cityFetch";
import { buildTreeReport, treeRegion, type TreeReport } from "./treesModel";
import { useLoadable, usePlanStep } from "./usePlanStep";

/** The canopy heights: asked again sooner than the map layer's (someone is reading, waiting). */
const CANOPY_RETRY_WAITS_MS: readonly number[] = [500, 1_500];

const windowKey = (window: CanopyWindow | null) =>
  window ? `${window.z}/${window.x0}/${window.y0}/${window.size}` : null;

export interface TreeReportState {
  report: TreeReport;
  survey: TreeSurvey | null;
  /** Ask again for whatever failed. */
  retry: () => void;
}

/** This section's own queue to the city's server. */
const fetchCityJson = createCityFetcher();

function step<K extends keyof TreeRecords>(id: K): Step<TreesInput, TreeRecords, K> {
  const found = TREES_PLAN.find(
    (candidate): candidate is Step<TreesInput, TreeRecords, K> => candidate.id === id,
  );
  if (found === undefined) throw new Error(`The trees plan has no step "${id}"`);
  return found;
}
const S = {
  lot: step("lot"),
  nearby: step("nearby"),
  blockTrees: step("blockTrees"),
  blockLots: step("blockLots"),
  area: step("area"),
  heritage: step("heritage"),
  neighborhood: step("neighborhood"),
};

export function useTreeReport(place: Place, enabled: boolean): TreeReportState {
  const { lat: placeLat, lng: placeLng, name } = place;
  // WHAT is asked of the city, in which order, lives in `TREES_PLAN`
  // (`lib/report/treesPlan.ts`), which the server runs too.
  const input = useMemo(
    () => treesInput({ lat: placeLat, lng: placeLng, ...(name !== undefined ? { name } : {}) }),
    [placeLat, placeLng, name],
  );
  const { spot } = input;
  const portland = enabled && input.portland;
  const oregon = enabled && treeRegion(input.spot) !== "elsewhere";
  const f = fetchCityJson;
  const go = enabled;

  const lot = usePlanStep(S.lot, input, {}, go, f);
  const nearby = usePlanStep(S.nearby, input, {}, go, f);
  const before: Partial<TreeStates> = { lot: lot.state, nearby: nearby.state };
  const blockTrees = usePlanStep(S.blockTrees, input, before, go, f);
  const blockLots = usePlanStep(S.blockLots, input, before, go, f);
  const area = usePlanStep(S.area, input, {}, go, f);
  const heritage = usePlanStep(S.heritage, input, {}, go, f);
  const neighborhood = usePlanStep(S.neighborhood, input, {}, go, f);

  const near = nearWindow(spot);
  const wide = areaWindow(spot);
  const hoodData = neighborhood.state.state === "ready" ? neighborhood.state.value : null;
  const hoodWindow = hoodData ? neighborhoodWindow(hoodData.rings) : null;
  const nearGrid = useQuery({
    queryKey: ["trees", "canopy", windowKey(near), "labels"],
    enabled: oregon,
    queryFn: ({ signal }) =>
      loadCanopyGrid(near, { signal, labels: true, waits: CANOPY_RETRY_WAITS_MS }),
    ...CITY_QUERY_DEFAULTS,
  });
  const areaGrid = useQuery({
    queryKey: ["trees", "canopy", windowKey(wide)],
    enabled: oregon,
    queryFn: ({ signal }) =>
      loadCanopyGrid(wide, {
        signal,
        waits: CANOPY_RETRY_WAITS_MS,
        area: { kind: "circle", center: spot, radiusM: AREA_RADIUS_M },
      }),
    ...CITY_QUERY_DEFAULTS,
  });
  const hoodGrid = useQuery({
    queryKey: ["trees", "canopy", windowKey(hoodWindow)],
    enabled: portland && hoodWindow !== null,
    queryFn: ({ signal }) => {
      // Enabled only with a neighborhood window, so this never runs without one.
      if (hoodWindow === null) throw new Error("No neighborhood to measure");
      return loadCanopyGrid(hoodWindow, {
        signal,
        waits: CANOPY_RETRY_WAITS_MS,
        area: { kind: "polygon", rings: hoodData?.rings ?? [] },
      });
    },
    ...CITY_QUERY_DEFAULTS,
  });
  const survey = useTreeSurvey(oregon ? spot : null);

  const nearLoaded = useLoadable(nearGrid, oregon);
  const areaLoaded = useLoadable(areaGrid, oregon);
  const hoodLoaded = useLoadable(hoodGrid, portland && hoodWindow !== null);
  // Rebuilt only when an answer arrives: every state below keeps its identity until then.
  const report = useMemo(
    () =>
      buildTreeReport({
        place,
        lot: lot.state,
        nearby: nearby.state,
        blockTrees: blockTrees.state,
        blockLots: blockLots.state,
        area: area.state,
        heritage: heritage.state,
        neighborhood: neighborhood.state,
        nearGrid: nearLoaded,
        areaGrid: areaLoaded,
        neighborhoodGrid: hoodLoaded,
      }),
    [
      place,
      lot.state,
      nearby.state,
      blockTrees.state,
      blockLots.state,
      area.state,
      heritage.state,
      neighborhood.state,
      nearLoaded,
      areaLoaded,
      hoodLoaded,
    ],
  );

  const queries = [
    lot.query,
    nearby.query,
    blockTrees.query,
    blockLots.query,
    area.query,
    heritage.query,
    neighborhood.query,
    nearGrid,
    areaGrid,
    hoodGrid,
  ];
  const retry = () => {
    for (const query of queries) if (query.isError) void query.refetch();
  };
  return { report, survey, retry };
}

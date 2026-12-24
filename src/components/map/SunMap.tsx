"use client";

import {
  addProtocol,
  type ExpressionSpecification,
  type FilterSpecification,
  type Marker as MapLibreMarker,
} from "maplibre-gl";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent } from "react";
import MapGL, {
  AttributionControl,
  Layer,
  Marker,
  Source,
  type MapLayerMouseEvent,
  type MapRef,
  type MarkerDragEvent,
} from "react-map-gl/maplibre";
import { useIsDesktop, usePrefersDark, usePrefersReducedMotion } from "@/hooks/useMediaQuery";
import { settleAfterTwoFrames, type Settle } from "@/hooks/pacer";
import { usePacedValue } from "@/hooks/usePacedValue";
import { computeShadowPolygons } from "@/lib/analysis";
import { BUILDING_DATA_ATTRIBUTION } from "@/lib/buildings/attribution";
import { fetchAreaFor } from "@/lib/buildings/tiles";
import { useTileTemplate } from "@/lib/buildings/useTileTemplate";
import { BUILDING_TILE_LAYER, BUILDING_TILE_ZOOM } from "@/lib/buildings/vectorTiles";
import type { BuildingCollection, LatLng, Place, SunInstant } from "@/lib/types";
import { selectLayers, selectObserver, useSettings } from "@/state";
import type { SunPathModel } from "./compassGeometry";
import { createContextLossWatch } from "./contextLoss";
import {
  IMAGERY_ATTRIBUTION,
  IMAGERY_BASE,
  IMAGERY_BASE_SOURCE_ID,
  IMAGERY_DETAIL,
  IMAGERY_DETAIL_PROTOCOL,
  IMAGERY_DETAIL_SOURCE_ID,
  IMAGERY_REGIONAL_PROTOCOL,
  REGIONAL_IMAGERY,
  cameraPitch,
  hasAerialPhotos,
  loadImageryDetail,
  loadRegionalImagery,
  needsImageryDetail,
  regionalImageryAt,
  showsImagery,
} from "./imagery";
import {
  CITY_BUILDING_FILTER,
  CITY_MIN_ZOOM,
  CITY_SOURCE_ID,
  SHADOW_RADIUS_M,
  buildingsNear,
  cityColorExpression,
  cityHeightExpression,
  highlightFeatures,
  labelAnchorId,
  untaggedHeightM,
} from "./mapData";
import { ErrorBoundary } from "@/components/app/ErrorBoundary";
import { showToast } from "@/components/ui/toast";
import { useMapUi } from "./mapUi";
import { makePresentational } from "./marker";
import {
  PLACE_PITCH,
  PLACE_ZOOM,
  cameraMoveFor,
  createClickGate,
  offsetByMeters,
  wrapLng,
  sameSpot,
} from "./pinMove";
import { SunCompass } from "./SunCompass";
import { createTileRefreshWatch, type TileRefreshWatch } from "./tileRefresh";
import { TreeLegend } from "./TreeLegend";
import {
  TREES_ATTRIBUTION,
  TREES_BOUNDS,
  TREES_PROTOCOL,
  TREES_SOURCE_ID,
  TREE_MAX_ZOOM,
  TREE_MIN_ZOOM,
  TREE_TILE_SIZE,
  hasTreeHeights,
  treeLook,
  treeTileTemplate,
} from "./trees";
import { loadTreeTile } from "./treeTiles";
import { useMapTheme } from "./useMapTheme";

// The detail photos come through our own loader, which asks again when the
// service times out (MapLibre itself never does). Registered once, for good:
// this module only ever runs in the browser.
addProtocol(IMAGERY_DETAIL_PROTOCOL, (request, abortController) =>
  loadImageryDetail(request.url, { signal: abortController.signal }),
);
// A region's own photos likewise: a few at a time, and again when turned away.
addProtocol(IMAGERY_REGIONAL_PROTOCOL, (request, abortController) =>
  loadRegionalImagery(request.url, { signal: abortController.signal }),
);
// The Trees layer's pictures are made here, from heights and buildings (see treeTiles.ts).
addProtocol(TREES_PROTOCOL, (request, abortController) =>
  loadTreeTile(request.url, { signal: abortController.signal }),
);

const LIGHT_STYLE = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
const DARK_STYLE = "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

/** The whole world, for when no place has been chosen yet. */
const WORLD_VIEW = { longitude: 10, latitude: 28, zoom: 1.3, pitch: 0, bearing: 0 };

/**
 * The sun as the WebGL layers see it (shadows, the highlighted blocker). It
 * follows the real thing at up to ~30 updates a second, but never faster than
 * the map can draw: see `settleMap` below.
 */
const GL_SUN_PACING = { minIntervalMs: 33, loadFactor: 4, allowanceMs: 45 };
/** Give up waiting for the map to finish a redraw after this long, ms. */
const MAP_SETTLE_TIMEOUT_MS = 800;
/** A WebGL context that stays lost this long — with the page visible — is treated as gone. */
const CONTEXT_LOSS_GRACE_MS = 4000;
/** Failed building tiles are asked for again this long after the page woke up (see tileRefresh.ts). */
const TILE_REFRESH_DELAY_MS = 1000;
/**
 * How many tiles that have left the view each source keeps ready. MapLibre's
 * own limit is five screens' worth (about 30 on a phone); one building tile of
 * a dense city is some 10 MB of geometry, and phones take the map's WebGL
 * context away when memory runs short. Six covers panning back and forth and
 * a zoom step or two; anything older is read again from the browser's cache.
 */
const MAX_CACHED_TILES = 6;

/**
 * Over a photo a shadow has to be told from dark roofs, trees and the shade
 * already in the picture: it is drawn at least this strong.
 */
const MIN_SHADOW_OPACITY_ON_PHOTO = 0.45;

/**
 * How high the lids sit that keep shadows off the roofs of a photo (see the
 * "sun-roofs" layer). Well clear of the 5 cm shadow slabs: the two are told
 * apart by the depth buffer, which on some devices is coarse.
 */
const ROOF_LID_HEIGHT_M = 1.5;

/** The sources a new sun position makes MapLibre re-tile (in its worker). */
const SUN_SOURCE_IDS = ["sun-shadows", "sun-highlights"] as const;

/**
 * Has the map finished re-tiling what the sun moved? Unlike `map.loaded()`,
 * this does not wait for tiles of other sources that are still loading.
 */
function sunSourcesBack(map: ReturnType<MapRef["getMap"]>): boolean {
  return SUN_SOURCE_IDS.every((id) => !map.getSource(id) || map.isSourceLoaded(id));
}

const EMPTY_SHADOWS = { type: "FeatureCollection" as const, features: [] };
const PIN_BUILDING_FILTER: FilterSpecification = ["==", ["get", "pin"], true];
const BLOCKER_FILTER: FilterSpecification = ["==", ["get", "blocker"], true];
const MAP_STYLE = { width: "100%", height: "100%" };
const COMPASS_MARKER_STYLE = { pointerEvents: "none" as const };
/** Above every other mark, whichever was added last. */
const PIN_MARKER_STYLE = { zIndex: 1 };

export interface SunMapProps {
  place: Place | null;
  /**
   * The analysed buildings around the pin (may be a neighbouring area's while
   * the real ones load): shadows and highlights are drawn from them. Every
   * other building on the map comes from the tiles directly.
   */
  buildings: BuildingCollection | null;
  /** Today's sun path for the compass. */
  sunPath: SunPathModel | null;
  instant: SunInstant | null;
  /** `properties.id` of the building hiding the sun right now, if any. */
  blockerBuildingId: string | null;
  /** `properties.id` of the building the pin sits in, if any. */
  pinBuildingId: string | null;
  /** The user picked a spot on the map (click, drag or keyboard nudge). */
  onPlacePin: (spot: LatLng) => void;
  /** The map cannot be shown at all (no WebGL, context lost for good). */
  onFatalError: (error: unknown) => void;
}

/**
 * What MapLibre's `error` event really carries: no map at all when it could
 * not start, and the source of a tile that failed to load. (The binding's
 * own `ErrorEvent` type promises a map every time.)
 */
interface MapErrorEvent {
  target?: unknown;
  sourceId?: unknown;
  error: unknown;
}

/**
 * The list and its words come only when they are wanted. The empty `loading`
 * is what gives it a Suspense boundary of its own: without one, the map
 * around it is hidden while it loads, and the map library destroys a hidden map.
 */
const SacredPlacesLayer = dynamic(
  () => import("./SacredPlacesLayer").then((module) => module.SacredPlacesLayer),
  { loading: () => null },
);

const sacredPlacesFailed = () => {
  showToast("The sacred places couldn’t be loaded. Reload the page to try again.");
};

export default function SunMap({
  place,
  buildings,
  sunPath,
  instant,
  blockerBuildingId,
  pinBuildingId,
  onPlacePin,
  onFatalError,
}: SunMapProps): JSX.Element {
  const observer = useSettings(selectObserver);
  const layers = useSettings(selectLayers);
  const isDark = usePrefersDark();
  const isDesktop = useIsDesktop();
  const reducedMotion = usePrefersReducedMotion();
  const theme = useMapTheme(isDark);

  const mapRef = useRef<MapRef>(null);
  const pinMarkerRef = useRef<MapLibreMarker>(null);
  const compassMarkerRef = useRef<MapLibreMarker>(null);
  const tileRefresh = useRef<TileRefreshWatch | null>(null);

  const lat = place ? place.lat : null;
  const lng = place ? place.lng : null;
  const hasPlace = lat !== null && lng !== null;

  // Only the view the map OPENS with comes from React; after that the camera
  // belongs to MapLibre (uncontrolled), so panning never re-renders anything.
  const [initialViewState] = useState(() => {
    const { insets, wantsTilt, satellite: wantsPhotos } = useMapUi.getState();
    const padding = { top: insets.top, bottom: insets.bottom, left: 0, right: 0 };
    return hasPlace
      ? {
          longitude: lng,
          latitude: lat,
          zoom: PLACE_ZOOM,
          pitch: cameraPitch(wantsTilt, showsImagery(wantsPhotos, { lat, lng }, null)),
          bearing: 0,
          padding,
        }
      : { ...WORLD_VIEW, padding };
  });
  const [ready, setReady] = useState(false);
  // What floats over the map (search pill, sheet, time bar): the camera keeps
  // the pin centred in what is left.
  const insets = useMapUi((state) => state.insets);
  const commandSeq = useMapUi((state) => state.commandSeq);
  /** Id of the first of the basemap's closing label layers: our layers go right below it. */
  const [labelLayerId, setLabelLayerId] = useState<string | undefined>(undefined);
  // Our layers go right below the basemap's labels; on top when it has none.
  const beneathLabels = labelLayerId === undefined ? {} : { beforeId: labelLayerId };
  /** Where the pin is while it is being dragged. */
  const [dragSpot, setDragSpot] = useState<LatLng | null>(null);

  // The Satellite view: aerial photos instead of the drawn buildings, where
  // there are any — at the pinned place, or with no pin, where the map looks.
  const satellite = useMapUi((state) => state.satellite);
  const [centerHasPhotos, setCenterHasPhotos] = useState(false);
  const imagery = satellite && (hasPlace ? hasAerialPhotos({ lat, lng }) : centerHasPhotos);
  // Which photos, goes by where the map is looking (kept up at the end of
  // every move): a region's own sharp ones where there are any, and the slow
  // national detail only where those do not cover everything in view.
  const [regionalId, setRegionalId] = useState<string | null>(() =>
    hasPlace ? (regionalImageryAt({ lat, lng })?.id ?? null) : null,
  );
  const [detailNeeded, setDetailNeeded] = useState(() =>
    hasPlace ? needsImageryDetail({ lat, lng }) : true,
  );

  // The Trees layer: measured tree heights, where there are any (Oregon) —
  // at the pinned place, or with no pin, where the map looks. Coloured for
  // what lies under them; a change of look asks for the pictures anew.
  // Not before the map itself has loaded: MapLibre counts a map as loaded
  // only once every visible layer has its tiles, and the state's server —
  // a second or two per picture when it is well — must never hold up the
  // buttons around the map, which wait for that.
  const [centerHasTrees, setCenterHasTrees] = useState(false);
  const trees = ready && layers.trees && (hasPlace ? hasTreeHeights({ lat, lng }) : centerHasTrees);
  const legendCorner = isDesktop ? "bottom-left" : "top-left";
  const sacredPlaces = useMapUi((state) => state.sacredPlaces);
  const look = treeLook(imagery, isDark);
  const treeTiles = useMemo(() => [treeTileTemplate(look)], [look]);

  /** The place the camera has already been pointed at. */
  const handledPlace = useRef<LatLng | null>(hasPlace ? { lat, lng } : null);
  /** The last spot picked on the map itself: no need to fly there. */
  const placedOnMap = useRef<LatLng | null>(null);
  // Where the camera is currently travelling to because the place changed.
  // While this is set, a change in what covers the map (the sheet or the time
  // bar appearing) must not start a second animation: MapLibre stops the
  // running one, and the map would be left short of the place.
  const flight = useRef<{ center: [number, number]; zoom: number; pitch: number } | null>(null);
  const lastDragEndAt = useRef(0);
  const [clickGate] = useState(() => createClickGate());
  useEffect(
    () => () => {
      clickGate.cancel();
    },
    [clickGate],
  );

  // ── Camera: follow the place, unless the user put it there by hand ───────
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const next = lat === null || lng === null ? null : { lat, lng };
    let inView = false;
    if (next) {
      const point = map.project([next.lng, next.lat]);
      const { clientWidth, clientHeight } = map.getContainer();
      const margin = Math.min(48, clientWidth / 6, clientHeight / 6);
      const covered = useMapUi.getState().insets;
      inView =
        point.x >= margin &&
        point.x <= clientWidth - margin &&
        point.y >= covered.top + margin &&
        point.y <= clientHeight - covered.bottom - margin;
    }
    const move = cameraMoveFor({
      next,
      handled: handledPlace.current,
      placedOnMap: placedOnMap.current,
      zoom: map.getZoom(),
      inView,
      reducedMotion,
    });
    // Another place was chosen: it is looked at now, or in view.
    if (!sameSpot(next, handledPlace.current)) useMapUi.getState().report({ away: false });
    handledPlace.current = next;
    if (!next || move.type === "none") return;

    const center: [number, number] = [next.lng, next.lat];
    const { wantsTilt, satellite: wantsPhotos } = useMapUi.getState();
    const pitch = cameraPitch(wantsTilt, showsImagery(wantsPhotos, next, null));
    // Every move carries the current padding, so it ends with the pin centred
    // in the part of the map that is actually visible.
    const covered = useMapUi.getState().insets;
    const padding = { top: covered.top, bottom: covered.bottom, left: 0, right: 0 };
    if (move.type === "ease") {
      map.easeTo({ center, padding, duration: 500, essential: true });
      // (Starting a move ends the previous one, which clears `flight`; set it after.)
      flight.current = { center, zoom: map.getZoom(), pitch: map.getPitch() };
    } else if (move.type === "jump") {
      map.jumpTo({ center, zoom: move.zoom, pitch, padding });
      flight.current = null;
    } else {
      map.flyTo({ center, zoom: move.zoom, pitch, padding, duration: 1800, essential: true });
      flight.current = { center, zoom: move.zoom, pitch };
    }
  }, [ready, lat, lng, reducedMotion]);

  // ── Camera: keep clear of what covers the map ───────────────────────────
  const insetTop = insets.top;
  const insetBottom = insets.bottom;
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const padding = { top: insetTop, bottom: insetBottom, left: 0, right: 0 };
    const current = map.getPadding();
    if (current.top === padding.top && current.bottom === padding.bottom) return;
    const target = flight.current;
    if (target) {
      // The camera is on its way to a place: keep going there, with the new padding.
      if (reducedMotion) {
        map.jumpTo({ ...target, padding });
        flight.current = null;
      } else {
        map.flyTo({ ...target, padding, duration: 1200, essential: true });
        flight.current = target;
      }
      return;
    }
    if (reducedMotion) map.jumpTo({ padding });
    else map.easeTo({ padding, duration: 250, essential: true });
  }, [ready, insetTop, insetBottom, reducedMotion]);

  // ── Commands from the buttons around the map ────────────────────────────
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const command = useMapUi.getState().take();
    if (!command) return;
    const animate = !reducedMotion;
    switch (command.type) {
      case "zoom":
        map.easeTo({ zoom: map.getZoom() + command.delta, duration: animate ? 250 : 0 });
        break;
      case "north":
        map.easeTo({ bearing: 0, duration: animate ? 400 : 0 });
        break;
      case "tilt": {
        const pitch = command.tilted ? PLACE_PITCH : 0;
        map.easeTo({ pitch, duration: animate ? 500 : 0 });
        break;
      }
      case "look": {
        const { at, zoom } = command;
        const center: [number, number] = [at.lng, at.lat];
        const options = { center, zoom, pitch: 0, bearing: 0 };
        if (animate) {
          map.flyTo({ ...options, duration: 1800, essential: true });
          flight.current = options;
        } else map.jumpTo(options);
        break;
      }
      case "recenter": {
        const spot = useSettings.getState().place;
        if (!spot) break;
        const { away, wantsTilt, satellite: wantsPhotos, report } = useMapUi.getState();
        const center: [number, number] = [spot.lng, spot.lat];
        const options = {
          center,
          zoom: Math.max(map.getZoom(), PLACE_ZOOM - 1),
          // `look` laid the camera flat: the person's own 2D / 3D choice comes back.
          ...(away && { pitch: cameraPitch(wantsTilt, showsImagery(wantsPhotos, spot, null)) }),
        };
        report({ away: false });
        if (animate) map.flyTo({ ...options, duration: 900, essential: true });
        else map.jumpTo(options);
        break;
      }
    }
    // Runs once per command: `commandSeq` changes with each one.
  }, [ready, commandSeq, reducedMotion]);

  // ── Camera: the photos are taken from straight above ────────────────────
  // Entering the Satellite view lays the camera flat; leaving it gives the
  // person's own 2D / 3D choice back.
  const shownImagery = useRef(imagery);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || shownImagery.current === imagery) return;
    shownImagery.current = imagery;
    const pitch = cameraPitch(useMapUi.getState().wantsTilt, imagery);
    // On its way to a place? Then that is where it is still going, at the new tilt.
    const target = flight.current ?? {
      center: map.getCenter().toArray(),
      zoom: map.getZoom(),
      pitch: map.getPitch(),
    };
    if (Math.abs(target.pitch - pitch) < 0.5) return;
    const next = { ...target, pitch };
    if (reducedMotion) {
      map.jumpTo(next);
      flight.current = null;
    } else if (flight.current) {
      map.flyTo({ ...next, duration: 1200, essential: true });
      flight.current = next;
    } else {
      map.easeTo({ pitch, duration: 500, essential: true });
      // Remembered like a journey, so that a change of padding meanwhile
      // (which starts a move of its own) carries the tilt on to its end.
      flight.current = next;
    }
  }, [ready, imagery, reducedMotion]);

  useEffect(
    () => () => {
      // A map made anew starts at the pin.
      useMapUi.getState().report({ ready: false, away: false });
    },
    [],
  );

  // ── Markers: accessible names ───────────────────────────────────────────
  useEffect(() => {
    if (!ready || !hasPlace) return;
    makePresentational(pinMarkerRef.current?.getElement());
    const compass = compassMarkerRef.current?.getElement();
    makePresentational(compass);
    compass?.setAttribute("aria-hidden", "true");
  }, [ready, hasPlace]);

  // ── Data for the layers ─────────────────────────────────────────────────
  // Every building in view: MapLibre loads these tiles as the map moves.
  const tileTemplate = useTileTemplate();
  const cityTiles = useMemo(
    () => (tileTemplate !== null && tileTemplate !== "" ? [tileTemplate] : null),
    [tileTemplate],
  );
  // Where buildings were analysed, untagged ones are drawn as tall as the
  // analysis took them to be; elsewhere, as the tiles have them.
  const untaggedM = useMemo(() => untaggedHeightM(buildings), [buildings]);
  const hasBuildings = buildings !== null;
  const areaCenter = lat !== null && lng !== null ? fetchAreaFor({ lat, lng }).center : null;
  const areaLat = areaCenter ? areaCenter.lat : null;
  const areaLng = areaCenter ? areaCenter.lng : null;
  const cityHeight = useMemo(
    () =>
      cityHeightExpression(
        hasBuildings && areaLat !== null && areaLng !== null
          ? { center: { lat: areaLat, lng: areaLng }, untaggedM }
          : null,
      ),
    [hasBuildings, areaLat, areaLng, untaggedM],
  );
  const cityColor = useMemo(
    () => cityColorExpression(theme.building, theme.buildingSoft),
    [theme.building, theme.buildingSoft],
  );

  const nearby = useMemo(
    () =>
      buildings && lat !== null && lng !== null
        ? buildingsNear(buildings, { lat, lng }, SHADOW_RADIUS_M)
        : null,
    [buildings, lat, lng],
  );

  // The sun moves on every tick of a drag or of the animation. The compass (plain
  // SVG) follows every tick; what needs a WebGL redraw is paced to the map.
  const sunAzimuthNow = instant ? instant.azimuthDeg : NaN;
  const sunAltitudeNow = instant ? instant.altitudeDeg : NaN;
  const glSunNow = useMemo(
    () => ({
      azimuthDeg: sunAzimuthNow,
      altitudeDeg: sunAltitudeNow,
      blockerBuildingId,
    }),
    [sunAzimuthNow, sunAltitudeNow, blockerBuildingId],
  );
  /**
   * "The map has drawn the last update": the pacer waits for this before it
   * sends the next one, so updates can never pile up — however slow the GPU
   * (software rendering, old phones) and however fast the slider moves.
   */
  const settleMap: Settle = (done) => {
    const map = mapRef.current?.getMap();
    // Nothing changed on the map, or the camera is moving and it redraws every
    // frame anyway: two frames tell how long a frame takes.
    if (!map || map.isMoving() || map.loaded() || sunSourcesBack(map)) {
      return settleAfterTwoFrames(done);
    }

    // Otherwise it is re-tiling in its worker and will then redraw: wait for
    // that, plus one frame for the result to reach the screen. "That" is the
    // map coming to rest — or, while a picture is still on its way from a
    // slow server (a tree tile, a photo: the map is not at rest until it is
    // in, which can take many seconds), the first frame drawn with the sun's
    // own sources back.
    let finished = false;
    let frame = 0;
    const finish = () => {
      if (finished) return;
      stop();
      done();
    };
    const onIdle = () => {
      map.off("idle", onIdle);
      frame = requestAnimationFrame(finish);
    };
    const onRender = () => {
      if (!sunSourcesBack(map)) return;
      map.off("render", onRender);
      frame = requestAnimationFrame(finish);
    };
    const timeout = setTimeout(finish, MAP_SETTLE_TIMEOUT_MS);
    const stop = () => {
      finished = true;
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      map.off("idle", onIdle);
      map.off("render", onRender);
    };
    map.on("idle", onIdle);
    map.on("render", onRender);
    return stop;
  };
  const glSun = usePacedValue(glSunNow, { ...GL_SUN_PACING, settle: settleMap });

  const sunAzimuth = glSun.azimuthDeg;
  const sunAltitude = glSun.altitudeDeg;
  const shownBlockerId = glSun.blockerBuildingId;
  const showShadows = layers.shadows;
  const shadowData = useMemo(() => {
    if (!showShadows || !nearby || lat === null || lng === null || !(sunAltitude > 0)) {
      return EMPTY_SHADOWS;
    }
    return computeShadowPolygons({ lat, lng }, nearby, sunAzimuth, sunAltitude, {
      maxLengthM: SHADOW_RADIUS_M,
    });
  }, [showShadows, nearby, lat, lng, sunAzimuth, sunAltitude]);

  // Over a photo, shadows are kept off the roofs (see the "sun-roofs" layer):
  // every building a shadow can reach, i.e. twice as far out as those casting one.
  const roofs = useMemo(
    () =>
      imagery && buildings && lat !== null && lng !== null
        ? buildingsNear(buildings, { lat, lng }, 2 * SHADOW_RADIUS_M)
        : EMPTY_SHADOWS,
    [imagery, buildings, lat, lng],
  );

  // Analysed buildings have just arrived: if the map's own tiles failed
  // earlier (the same host, the same outage), now is the time to ask again.
  useEffect(() => {
    if (buildings) tileRefresh.current?.woke();
  }, [buildings]);

  // The building hiding the sun and the one under the pin, drawn over the tile layer.
  const highlightData = useMemo(
    () =>
      highlightFeatures(buildings, { blockerId: shownBlockerId, pinId: pinBuildingId }, untaggedM),
    [buildings, shownBlockerId, pinBuildingId, untaggedM],
  );
  const highlightColor = useMemo(
    (): ExpressionSpecification => [
      "case",
      ["==", ["get", "blocker"], true],
      theme.blocked,
      theme.pinBuilding,
    ],
    [theme.blocked, theme.pinBuilding],
  );
  // Over the photos nothing stands up: the roofs are in the picture.
  const extruded = layers.buildings3d && !imagery;

  // ── Interaction ─────────────────────────────────────────────────────────
  const placePin = (spot: LatLng) => {
    const clean = { lat: Math.max(-90, Math.min(90, spot.lat)), lng: wrapLng(spot.lng) };
    placedOnMap.current = clean;
    onPlacePin(clean);
  };

  const onClick = (event: MapLayerMouseEvent) => {
    const original = event.originalEvent;
    const target = original.target;
    // Clicks on the pin, and the click the browser sends after dragging it.
    if (target instanceof Element && target.closest(".maplibregl-marker")) return;
    if (performance.now() - lastDragEndAt.current < 350) return;
    const spot = { lat: event.lngLat.lat, lng: event.lngLat.lng };
    clickGate.click(
      { x: event.point.x, y: event.point.y, timeMs: original.timeStamp, detail: original.detail },
      () => {
        placePin(spot);
      },
    );
  };

  const onDrag = (event: MarkerDragEvent) => {
    setDragSpot({ lat: event.lngLat.lat, lng: event.lngLat.lng });
  };
  const onDragEnd = (event: MarkerDragEvent) => {
    lastDragEndAt.current = performance.now();
    setDragSpot(null);
    placePin({ lat: event.lngLat.lat, lng: event.lngLat.lng });
  };

  const onPinKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (lat === null || lng === null) return;
    const step = event.shiftKey ? 10 : 2;
    const moves: Record<string, [number, number]> = {
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
    };
    const delta = moves[event.key];
    if (!delta) return;
    event.preventDefault();
    event.stopPropagation(); // the map would pan on arrow keys
    placePin(offsetByMeters({ lat, lng }, delta[0], delta[1]));
  };

  const onError = (event: MapErrorEvent) => {
    // No map instance: MapLibre could not start at all (typically no WebGL).
    // Anything later (a tile that failed to load, …) is not worth a crash.
    const { target, sourceId } = event;
    if (target === undefined || target === null) onFatalError(event.error);
    // Missing building tiles are not worth a word either: they get one more
    // try when the page is next looked at (see tileRefresh.ts).
    // (Only those: MapLibre cannot reload a failed PHOTO tile in place — it
    // would draw it before it has a picture. The detail photos are asked for
    // again by their own loader instead: see imagery.ts.)
    else if (sourceId === CITY_SOURCE_ID) tileRefresh.current?.failed();
  };

  const pin = dragSpot ?? (hasPlace ? { lat, lng } : null);
  const imageryVisibility = imagery ? "visible" : "none";
  const detailVisibility = imagery && detailNeeded ? "visible" : "none";
  // (A layer that is not drawn makes its source load nothing.)
  const cityFlatVisibility = imagery || extruded ? "none" : "visible";
  const flatVisibility = extruded ? "none" : "visible";
  const extrudedVisibility = extruded ? "visible" : "none";

  return (
    <div className="relative h-full w-full">
      <MapGL
        ref={mapRef}
        initialViewState={initialViewState}
        mapStyle={isDark ? DARK_STYLE : LIGHT_STYLE}
        style={MAP_STYLE}
        attributionControl={false}
        maxPitch={70}
        maxTileCacheSize={MAX_CACHED_TILES}
        onClick={onClick}
        onDblClick={clickGate.cancel}
        onPitchEnd={(event) => {
          useMapUi.getState().report({ tilted: event.viewState.pitch > 5 });
        }}
        onRotateEnd={(event) => {
          useMapUi.getState().report({ bearing: Math.round(event.viewState.bearing) });
        }}
        onStyleData={(event) => {
          const map = event.target;
          setLabelLayerId(
            labelAnchorId(
              map.getLayersOrder().map((id) => ({ id, type: map.getLayer(id)?.type ?? "" })),
            ),
          );
        }}
        onMoveEnd={(event) => {
          // The journey is over (arrived, or the user took the map elsewhere).
          flight.current = null;
          const { lat: centerLat, lng: centerLng } = event.target.getCenter();
          const center = { lat: centerLat, lng: centerLng };
          setCenterHasPhotos(hasAerialPhotos(center));
          setCenterHasTrees(hasTreeHeights(center));
          setRegionalId(regionalImageryAt(center)?.id ?? null);
          setDetailNeeded(needsImageryDetail(center));
        }}
        onLoad={(event) => {
          setReady(true);
          const map = event.target;
          useMapUi.getState().report({
            ready: true,
            tilted: map.getPitch() > 5,
            bearing: Math.round(map.getBearing()),
          });
          // A lost WebGL context usually comes back; give up only if it stays
          // lost while the page is actually being looked at (see contextLoss.ts).
          const watch = createContextLossWatch({
            graceMs: CONTEXT_LOSS_GRACE_MS,
            isVisible: () => document.visibilityState === "visible",
            onGone: () => {
              onFatalError(new Error("WebGL context lost"));
            },
          });
          // Building tiles that failed while the page was away, or offline,
          // are asked for once more on return.
          const tiles = createTileRefreshWatch({
            delayMs: TILE_REFRESH_DELAY_MS,
            isVisible: () => document.visibilityState === "visible",
            isOnline: () => navigator.onLine,
            refresh: () => {
              if (map.getSource(CITY_SOURCE_ID)) map.refreshTiles(CITY_SOURCE_ID);
            },
          });
          tileRefresh.current = tiles;
          const onVisibility = () => {
            watch.visibilityChanged();
            if (document.visibilityState === "visible") tiles.woke();
          };
          const onOnline = () => {
            tiles.woke();
          };
          document.addEventListener("visibilitychange", onVisibility);
          window.addEventListener("online", onOnline);
          map.on("webglcontextlost", () => {
            watch.lost();
          });
          map.on("webglcontextrestored", () => {
            watch.restored();
          });
          map.on("remove", () => {
            watch.dispose();
            tiles.dispose();
            document.removeEventListener("visibilitychange", onVisibility);
            window.removeEventListener("online", onOnline);
          });
        }}
        onError={onError}
      >
        {/* Phones: a compact "i" just above the sheet. Desktop: spelled out, top right. */}
        <AttributionControl
          position={isDesktop ? "top-right" : "bottom-left"}
          compact={!isDesktop}
          customAttribution={BUILDING_DATA_ATTRIBUTION.html}
        />

        {/*
          Layers stack in the order they are created (each goes right below
          the basemap's labels): the photos, the trees, the shadows, every
          building in view, then the highlights.
        */}

        {/*
          The Satellite view. Always part of the map, drawn only when chosen:
          a hidden layer costs nothing and asks for no tiles, and being
          created first keeps the photos under everything else of ours. The
          cached base shows at once; the detail sharpens it as it arrives
          (see imagery.ts). The credit shows while the photos do.
        */}
        <Source
          id={IMAGERY_BASE_SOURCE_ID}
          type="raster"
          tiles={IMAGERY_BASE.tiles}
          tileSize={IMAGERY_BASE.tileSize}
          maxzoom={IMAGERY_BASE.maxzoom}
          attribution={IMAGERY_ATTRIBUTION}
        >
          <Layer
            id={IMAGERY_BASE_SOURCE_ID}
            type="raster"
            {...beneathLabels}
            layout={{ visibility: imageryVisibility }}
          />
        </Source>
        <Source
          id={IMAGERY_DETAIL_SOURCE_ID}
          type="raster"
          tiles={IMAGERY_DETAIL.tiles}
          tileSize={IMAGERY_DETAIL.tileSize}
          minzoom={IMAGERY_DETAIL.minzoom}
          maxzoom={IMAGERY_DETAIL.maxzoom}
        >
          <Layer
            id={IMAGERY_DETAIL_SOURCE_ID}
            type="raster"
            minzoom={IMAGERY_DETAIL.minzoom}
            {...beneathLabels}
            layout={{ visibility: detailVisibility }}
          />
        </Source>
        {/*
          A region's own, sharper photos, over the national ones: where a
          tile of theirs is missing or partly transparent, those show
          through. Drawn (and credited) only with the map at that region.
        */}
        {REGIONAL_IMAGERY.map((region) => (
          <Source
            key={region.id}
            id={region.sourceId}
            type="raster"
            tiles={region.tiles}
            tileSize={region.tileSize}
            minzoom={region.minzoom}
            maxzoom={region.maxzoom}
            bounds={region.bounds}
            attribution={region.attribution}
          >
            <Layer
              id={region.sourceId}
              type="raster"
              {...beneathLabels}
              layout={{ visibility: imagery && regionalId === region.id ? "visible" : "none" }}
            />
          </Source>
        ))}

        {/*
          The Trees layer: over the photos, under the shadows and every
          building (the buildings are cut out of it anyway). Like the photos
          always part of the map and drawn only when wanted: hidden, it asks
          for nothing. Its credit and its legend show while it is drawn.
        */}
        <Source
          id={TREES_SOURCE_ID}
          type="raster"
          tiles={treeTiles}
          tileSize={TREE_TILE_SIZE}
          minzoom={TREE_MIN_ZOOM}
          maxzoom={TREE_MAX_ZOOM}
          bounds={TREES_BOUNDS}
          attribution={TREES_ATTRIBUTION}
        >
          <Layer
            id={TREES_SOURCE_ID}
            type="raster"
            minzoom={TREE_MIN_ZOOM}
            {...beneathLabels}
            layout={{ visibility: trees ? "visible" : "none" }}
          />
        </Source>
        {trees && (
          <TreeLegend
            key={legendCorner}
            corner={legendCorner}
            look={look}
            place={hasPlace ? { lat, lng } : null}
          />
        )}

        {/*
          Over a photo, shade is shown on the ground only: the roofs are in
          the picture as they were lit that day. The shadows are thin slabs
          (below), and so are these: all but invisible lids on the nearby
          buildings, higher up and drawn first, so that the shadow slabs lie
          hidden beneath them.
        */}
        <Source id="sun-roofs" type="geojson" data={roofs} maxzoom={14} tolerance={0}>
          <Layer
            id="sun-roofs"
            type="fill-extrusion"
            {...beneathLabels}
            layout={{ visibility: imageryVisibility }}
            paint={{
              "fill-extrusion-color": theme.shadow,
              "fill-extrusion-height": ROOF_LID_HEIGHT_M,
              "fill-extrusion-base": 0,
              "fill-extrusion-opacity": 0.01,
              "fill-extrusion-vertical-gradient": false,
            }}
          />
        </Source>

        {/*
          Cut into few, large tiles (zoom 14: 25 cm precision, plenty at
          street level) rather than the default zoom-18 tiles. An update then
          re-tiles and redraws once or twice, not once per visible tile.
        */}
        <Source id="sun-shadows" type="geojson" data={shadowData} maxzoom={14} tolerance={0}>
          {/*
            An extrusion 5 cm tall rather than a flat fill: extrusion layers are
            composited as a group, so overlapping shadow pieces do not add up to
            darker patches.
          */}
          <Layer
            id="sun-shadows"
            type="fill-extrusion"
            {...beneathLabels}
            paint={{
              "fill-extrusion-color": theme.shadow,
              "fill-extrusion-height": 0.05,
              "fill-extrusion-base": 0,
              "fill-extrusion-opacity": imagery
                ? Math.max(theme.shadowOpacity, MIN_SHADOW_OPACITY_ON_PHOTO)
                : theme.shadowOpacity,
              "fill-extrusion-vertical-gradient": false,
            }}
          />
        </Source>

        {/*
          Every building in view, straight from the tiles the sun computation
          reads (zoom 14 is the only level that has them all, and MapLibre
          stretches it for closer views). Only `tiles` may ever change here:
          it is the one thing react-map-gl can update on a vector source.
        */}
        {cityTiles && (
          <Source
            id={CITY_SOURCE_ID}
            type="vector"
            tiles={cityTiles}
            minzoom={BUILDING_TILE_ZOOM}
            maxzoom={BUILDING_TILE_ZOOM}
          >
            <Layer
              id="sun-city-flat"
              type="fill"
              source-layer={BUILDING_TILE_LAYER}
              minzoom={CITY_MIN_ZOOM}
              {...beneathLabels}
              filter={CITY_BUILDING_FILTER}
              layout={{ visibility: cityFlatVisibility }}
              paint={{
                "fill-color": cityColor,
                "fill-opacity": 0.75,
                "fill-outline-color": theme.line,
              }}
            />
            <Layer
              id="sun-city-3d"
              type="fill-extrusion"
              source-layer={BUILDING_TILE_LAYER}
              minzoom={CITY_MIN_ZOOM}
              {...beneathLabels}
              filter={CITY_BUILDING_FILTER}
              layout={{ visibility: extrudedVisibility }}
              paint={{
                "fill-extrusion-color": cityColor,
                "fill-extrusion-height": cityHeight,
                "fill-extrusion-base": 0,
                "fill-extrusion-opacity": 0.8,
              }}
            />
          </Source>
        )}

        {/*
          The one or two buildings the analysis singles out. A new `key` once
          the city layers exist creates these anew, and so above them (the
          tile address arrives a moment after the map). Cut finely (zoom 17:
          3 cm), or the quarter metre they stand proud of the building below
          would be rounded away.
        */}
        <Source
          key={cityTiles ? "over-city" : "alone"}
          id="sun-highlights"
          type="geojson"
          data={highlightData}
          maxzoom={17}
          tolerance={0}
        >
          <Layer
            id="sun-highlight-flat"
            type="fill"
            {...beneathLabels}
            layout={{ visibility: flatVisibility }}
            paint={{
              "fill-color": highlightColor,
              // Over a photo only a tint: the building itself stays visible.
              "fill-opacity": imagery ? 0.22 : 0.9,
            }}
          />
          <Layer
            id="sun-highlight-3d"
            type="fill-extrusion"
            {...beneathLabels}
            layout={{ visibility: extrudedVisibility }}
            paint={{
              "fill-extrusion-color": highlightColor,
              "fill-extrusion-height": ["get", "heightM"],
              "fill-extrusion-base": 0,
              "fill-extrusion-opacity": 0.8,
            }}
          />
          {/* Over a photo the marked buildings are outlines, on a light or dark edge that shows on any roof. */}
          <Layer
            id="sun-highlight-edge"
            type="line"
            {...beneathLabels}
            layout={{ visibility: imageryVisibility, "line-join": "round" }}
            paint={{ "line-color": theme.surface, "line-width": 6, "line-opacity": 0.85 }}
          />
          <Layer
            id="sun-blocker-outline"
            type="line"
            {...beneathLabels}
            filter={BLOCKER_FILTER}
            layout={{ visibility: imageryVisibility, "line-join": "round" }}
            paint={{ "line-color": theme.blocked, "line-width": 3 }}
          />
          <Layer
            id="sun-pin-building"
            type="line"
            {...beneathLabels}
            filter={PIN_BUILDING_FILTER}
            layout={{ "line-join": "round" }}
            paint={{ "line-color": theme.accent, "line-width": imagery ? 3 : 2.5 }}
          />
        </Source>

        {ready && sacredPlaces && (
          // A layer that did not load (offline, a new version) must not take the map with it.
          <ErrorBoundary fallback={() => null} onError={sacredPlacesFailed}>
            <SacredPlacesLayer
              key={`sacred-${legendCorner}`}
              corner={legendCorner}
              hasPin={hasPlace}
            />
          </ErrorBoundary>
        )}

        {pin && (
          <Marker
            ref={compassMarkerRef}
            longitude={pin.lng}
            latitude={pin.lat}
            anchor="center"
            pitchAlignment="map"
            rotationAlignment="map"
            className="sun-compass-marker"
            style={COMPASS_MARKER_STYLE}
          >
            <SunCompass
              path={sunPath}
              instant={instant}
              observer={observer}
              dimmed={dragSpot !== null}
              overPhoto={imagery}
            />
          </Marker>
        )}
        {pin && (
          <Marker
            ref={pinMarkerRef}
            longitude={pin.lng}
            latitude={pin.lat}
            anchor="bottom"
            style={PIN_MARKER_STYLE}
            draggable
            onDragStart={onDrag}
            onDrag={onDrag}
            onDragEnd={onDragEnd}
            onClick={(event) => {
              event.originalEvent.stopPropagation();
            }}
          >
            <div
              role="button"
              tabIndex={0}
              aria-label="Pin. Drag it, or use the arrow keys, to move the spot being analysed."
              className="flex h-12 w-11 cursor-grab touch-none items-end justify-center rounded-xl active:cursor-grabbing"
              onKeyDown={onPinKeyDown}
            >
              <svg width="34" height="44" viewBox="0 0 34 44" aria-hidden="true">
                <ellipse cx="17" cy="41.5" rx="6" ry="2" fill="var(--ink)" opacity="0.25" />
                <path
                  d="M17 41C17 41 31 26 31 15.5a14 14 0 1 0-28 0C3 26 17 41 17 41Z"
                  fill="var(--ink)"
                  stroke="var(--surface)"
                  strokeWidth="2"
                />
                <circle cx="17" cy="15.5" r="5.5" fill="var(--accent-fill)" />
              </svg>
            </div>
          </Marker>
        )}
      </MapGL>
    </div>
  );
}

"use client";

import { useEffect, type JSX } from "react";
import {
  CrosshairIcon,
  LocateIcon,
  MinusIcon,
  PlusIcon,
  SatelliteIcon,
} from "@/components/ui/icons";
import { showToast } from "@/components/ui/toast";
import { pinSpot } from "@/hooks/placeActions";
import { impreciseMessage, IMPRECISE_ACCURACY_M, useGeolocation } from "@/hooks/useGeolocation";
import { selectPlace, useSettings } from "@/state";
import { NO_AERIAL_PHOTOS_MESSAGE, hasAerialPhotos, showsImagery } from "./imagery";
import { useMapUi } from "./mapUi";

/** A floating map button: 48 px, opaque, hairline and shadow so it reads over any map. */
const FAB =
  "flex h-12 w-12 items-center justify-center rounded-full border border-line bg-surface text-ink shadow-float transition-colors hover:bg-surface-2 disabled:opacity-60";

/** A floating button that is switched on. */
const FAB_ON = "border-ink! bg-ink! text-surface!";

/** Where the pin is, as a value: a new name for the same spot is not a new choice. */
const currentSpot = () => {
  const place = useSettings.getState().place;
  return place ? `${place.lat},${place.lng}` : null;
};

interface MapControlsProps {
  /**
   * "fabs": locate + satellite + 2D/3D (+ north when rotated), for phones.
   * "full": also zoom and re-centre, for desktop.
   */
  variant: "fabs" | "full";
  /**
   * Whether a place is pinned. Without one only zooming makes sense here: the
   * start screen has its own, bigger "Use my location".
   */
  hasPlace: boolean;
  className?: string;
}

/**
 * The buttons around the map. They never touch MapLibre themselves: they send
 * commands through `useMapUi`, so they work the same whether the map has
 * loaded yet or not.
 */
export function MapControls({ variant, hasPlace, className = "" }: MapControlsProps): JSX.Element {
  const ready = useMapUi((state) => state.ready);
  const tilted = useMapUi((state) => state.tilted);
  const bearing = useMapUi((state) => state.bearing);
  const send = useMapUi((state) => state.send);
  // The photos are shown only where there are any: the button says what the map does.
  const place = useSettings(selectPlace);
  const satellite = useMapUi((state) => state.satellite);
  const imagery = showsImagery(satellite, place, null);
  const toggleSatellite = () => {
    const { setSatellite } = useMapUi.getState();
    if (imagery) setSatellite(false);
    else if (place !== null && hasAerialPhotos(place)) setSatellite(true);
    else showToast(NO_AERIAL_PHOTOS_MESSAGE);
  };

  const geolocation = useGeolocation(
    (spot, accuracyM) => {
      pinSpot(spot);
      if (accuracyM !== null && accuracyM > IMPRECISE_ACCURACY_M) {
        showToast(impreciseMessage(accuracyM));
      }
    },
    // A fix that arrives after the person moved the pin or opened another place is not wanted.
    { getContext: currentSpot },
  );
  const { state } = geolocation;
  // Problems are said once, as a toast: there is no room for them next to the button.
  const problem = state.status === "error" ? state.message : null;
  const locating = state.status === "locating";
  useEffect(() => {
    if (problem !== null && problem !== "") showToast(problem);
  }, [problem]);

  return (
    <div className={`flex flex-col items-end gap-2 ${className}`}>
      {variant === "full" && (
        <div className="flex flex-col overflow-hidden rounded-full border border-line bg-surface shadow-float">
          <button
            type="button"
            aria-label="Zoom in"
            disabled={!ready}
            className="flex h-12 w-12 items-center justify-center text-ink hover:bg-surface-2 disabled:opacity-60"
            onClick={() => {
              send({ type: "zoom", delta: 1 });
            }}
          >
            <PlusIcon />
          </button>
          <span aria-hidden="true" className="mx-2.5 h-px bg-line" />
          <button
            type="button"
            aria-label="Zoom out"
            disabled={!ready}
            className="flex h-12 w-12 items-center justify-center text-ink hover:bg-surface-2 disabled:opacity-60"
            onClick={() => {
              send({ type: "zoom", delta: -1 });
            }}
          >
            <MinusIcon />
          </button>
        </div>
      )}
      {bearing !== 0 && (
        <button
          type="button"
          aria-label="Turn the map north up"
          className={FAB}
          onClick={() => {
            send({ type: "north" });
          }}
        >
          <svg
            viewBox="0 0 24 24"
            width="22"
            height="22"
            aria-hidden="true"
            style={{ transform: `rotate(${-bearing}deg)` }}
          >
            <path d="M12 3.5 15.5 12h-7L12 3.5Z" fill="var(--danger)" />
            <path d="M12 20.5 8.5 12h7L12 20.5Z" fill="var(--ink-3)" />
          </svg>
        </button>
      )}
      {variant === "full" && hasPlace && (
        <button
          type="button"
          aria-label="Centre the map on the pin"
          disabled={!ready}
          className={FAB}
          onClick={() => {
            send({ type: "recenter" });
          }}
        >
          <CrosshairIcon />
        </button>
      )}
      {hasPlace && (
        <button
          type="button"
          aria-label={locating ? "Finding your location" : "Use my location"}
          aria-busy={locating}
          disabled={locating}
          className={FAB}
          onClick={() => {
            geolocation.locate();
          }}
        >
          {locating ? (
            <span
              aria-hidden="true"
              className="h-5 w-5 rounded-full border-2 border-line border-t-ink motion-safe:animate-spin"
            />
          ) : (
            <LocateIcon />
          )}
        </button>
      )}
      {hasPlace && (
        <button
          type="button"
          aria-pressed={imagery}
          aria-label={imagery ? "Satellite photo. Switch to map" : "Map. Switch to satellite photo"}
          disabled={!ready}
          className={`${FAB} ${imagery ? FAB_ON : ""}`}
          onClick={toggleSatellite}
        >
          <SatelliteIcon width={22} height={22} />
        </button>
      )}
      {hasPlace && (
        <button
          type="button"
          aria-pressed={tilted}
          aria-label={
            tilted ? "Tilted 3D view. Switch to flat 2D" : "Flat 2D view. Switch to tilted 3D"
          }
          disabled={!ready}
          className={`${FAB} text-[13px] font-semibold ${tilted ? FAB_ON : ""}`}
          onClick={() => {
            send({ type: "tilt", tilted: !tilted });
          }}
        >
          3D
        </button>
      )}
    </div>
  );
}

"use client";

/**
 * The thin line between the map and the buttons around it. The map itself
 * (MapLibre, loaded lazily) lives in `SunMap`; the buttons live in the shell.
 * They meet here: buttons send commands, the map reports what it shows.
 */
import { create } from "zustand";
import type { LatLng } from "@/lib/types";

/** localStorage key that remembers the Satellite choice in this browser. */
export const SATELLITE_STORAGE_KEY = "sun-home:map-satellite:v1";

/**
 * localStorage key that remembers the "Indigenous sacred places" choice. Like
 * Satellite it is never in a link: a link to a house says nothing about them.
 */
export const SACRED_STORAGE_KEY = "sun-home:map-sacred-places:v1";

/** A remembered choice; off when there is none or storage cannot be read. */
function readChoice(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    // Private mode, storage disabled, no storage at all (the server): there
    // is simply nothing remembered.
    return false;
  }
}

function writeChoice(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? "1" : "0");
  } catch {
    // No storage (private mode, the server): the choice still holds for this visit.
  }
}

export const readSatelliteChoice = (): boolean => readChoice(SATELLITE_STORAGE_KEY);
const writeSatelliteChoice = (on: boolean): void => {
  writeChoice(SATELLITE_STORAGE_KEY, on);
};

export type MapCommand =
  | { type: "zoom"; delta: number }
  | { type: "north" }
  | { type: "recenter" }
  /** Look somewhere else; the pin stays where it is. */
  | { type: "look"; at: LatLng; zoom: number }
  | { type: "tilt"; tilted: boolean };

/** Space (px) on each side of the map that other things cover. */
export interface MapInsets {
  top: number;
  bottom: number;
}

interface MapUiState {
  /** True once the map has loaded and takes commands. */
  ready: boolean;
  /** Whether the camera is tilted right now (the "3D" view). */
  tilted: boolean;
  /** The person's choice of 2D / 3D, applied whenever the camera flies to a place. */
  wantsTilt: boolean;
  /**
   * The person's choice of the Satellite view (aerial photos), remembered in
   * this browser. Off until `hydrate()` has read it. Whether the map really
   * draws photos also depends on where it is: see `showsImagery`.
   */
  satellite: boolean;
  /** Whether the "Indigenous sacred places" are marked; remembered like Satellite. */
  sacredPlaces: boolean;
  /** Whether the map was sent to look at something else than the pin (`look`). */
  away: boolean;
  /** Compass bearing of "up" on the map, whole degrees; 0 = north up. */
  bearing: number;
  /** The command waiting for the map, and a counter that changes with every one. */
  command: MapCommand | null;
  commandSeq: number;
  insets: MapInsets;
  send: (command: MapCommand) => void;
  /** For the map only: the waiting command, once. A map made anew must not repeat an old one. */
  take: () => MapCommand | null;
  setInsets: (insets: MapInsets) => void;
  /** Choose or leave the Satellite view, and remember it. */
  setSatellite: (on: boolean) => void;
  /** Show or hide the "Indigenous sacred places", and remember it. */
  setSacredPlaces: (on: boolean) => void;
  /** Read what this browser remembers. Call once, after the page has mounted. */
  hydrate: () => void;
  /** For the map only. */
  report: (view: Partial<Pick<MapUiState, "ready" | "tilted" | "bearing" | "away">>) => void;
}

export const useMapUi = create<MapUiState>((set, get) => ({
  ready: false,
  tilted: false,
  wantsTilt: true,
  satellite: false,
  sacredPlaces: false,
  away: false,
  bearing: 0,
  command: null,
  commandSeq: 0,
  insets: { top: 0, bottom: 0 },
  send: (command) => {
    // Asking for the tilted 3D view is asking to leave the (top-down) photos.
    const leavesSatellite = command.type === "tilt" && command.tilted && get().satellite;
    if (leavesSatellite) writeSatelliteChoice(false);
    set({
      command,
      commandSeq: get().commandSeq + 1,
      ...(command.type === "tilt" ? { wantsTilt: command.tilted } : {}),
      ...(command.type === "look" ? { away: true } : {}),
      ...(leavesSatellite ? { satellite: false } : {}),
    });
  },
  take: () => {
    const { command } = get();
    if (command) set({ command: null });
    return command;
  },
  setSatellite: (on) => {
    writeSatelliteChoice(on);
    if (get().satellite !== on) set({ satellite: on });
  },
  setSacredPlaces: (on) => {
    writeChoice(SACRED_STORAGE_KEY, on);
    if (get().sacredPlaces !== on) set({ sacredPlaces: on });
  },
  hydrate: () => {
    const satellite = readSatelliteChoice();
    const sacredPlaces = readChoice(SACRED_STORAGE_KEY);
    if (get().satellite !== satellite || get().sacredPlaces !== sacredPlaces) {
      set({ satellite, sacredPlaces });
    }
  },
  setInsets: (insets) => {
    const current = get().insets;
    if (current.top !== insets.top || current.bottom !== insets.bottom) set({ insets });
  },
  report: (view) => {
    const current = get();
    const changed = (["ready", "tilted", "bearing", "away"] as const).some(
      (key) => view[key] !== undefined && view[key] !== current[key],
    );
    if (changed) set(view);
  },
}));

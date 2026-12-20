import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as photon from "@/lib/geocode/photon";
import { useSettings } from "@/state";
import {
  REVERSE_GEOCODE_DELAY_MS,
  cancelPendingPlaceLookup,
  clearPlace,
  nameCurrentPlace,
  openSelection,
  pinNamedPlace,
  pinSpot,
} from "./placeActions";

const reverseGeocode = vi.hoisted(() => vi.fn<typeof photon.reverseGeocode>());
vi.mock("@/lib/geocode/photon", () => ({ reverseGeocode }));

const A = { lat: 37.79, lng: -122.43 };
const B = { lat: 37.8, lng: -122.44 };
const place = () => useSettings.getState().place;

/** The arguments of the first reverse lookup; fails the test if none was made. */
function firstLookup(): Parameters<typeof photon.reverseGeocode> {
  const call = reverseGeocode.mock.calls[0];
  if (call === undefined) throw new Error("no reverse lookup was made");
  return call;
}

/** Let the debounce elapse and the lookup's promise chain settle. */
async function settle() {
  await vi.advanceTimersByTimeAsync(REVERSE_GEOCODE_DELAY_MS + 1);
}

beforeEach(() => {
  vi.useFakeTimers();
  reverseGeocode.mockReset();
  useSettings.getState().reset();
});

afterEach(() => {
  cancelPendingPlaceLookup();
  vi.useRealTimers();
});

describe("pinSpot", () => {
  it("pins at once, without the previous place's name", () => {
    useSettings.getState().setPlace({ ...B, name: "Old place" });
    reverseGeocode.mockResolvedValue(null);
    pinSpot(A);
    expect(place()).toEqual(A);
    expect(place()).not.toHaveProperty("name");
    expect(reverseGeocode).not.toHaveBeenCalled(); // still debouncing
  });

  it("adds the looked-up label when the pin has not moved", async () => {
    reverseGeocode.mockResolvedValue("2550 Pacific Avenue");
    pinSpot(A);
    await settle();
    expect(reverseGeocode).toHaveBeenCalledTimes(1);
    expect(firstLookup()[0]).toMatchObject(A);
    expect(place()).toEqual({ ...A, name: "2550 Pacific Avenue" });
  });

  it("looks up only the last of several quick pin moves", async () => {
    reverseGeocode.mockResolvedValue("Somewhere");
    pinSpot(A);
    await vi.advanceTimersByTimeAsync(100);
    pinSpot(B);
    await settle();
    expect(reverseGeocode).toHaveBeenCalledTimes(1);
    expect(firstLookup()[0]).toMatchObject(B);
    expect(place()).toEqual({ ...B, name: "Somewhere" });
  });

  it("ignores an answer that arrives after the pin moved on", async () => {
    const first = Promise.withResolvers<string>();
    reverseGeocode.mockImplementationOnce(() => first.promise);
    reverseGeocode.mockResolvedValue(null);
    pinSpot(A);
    await settle(); // first lookup is now in flight
    pinSpot(B);
    first.resolve("Label for A");
    await settle();
    expect(place()).toEqual(B);
  });

  it("aborts the lookup in flight when the pin moves", async () => {
    // A lookup that never answers.
    reverseGeocode.mockImplementation(() => Promise.withResolvers<string>().promise);
    pinSpot(A);
    await settle();
    const signal = firstLookup()[1]?.signal;
    if (signal === undefined) throw new Error("the lookup was made without a signal");
    expect(signal.aborted).toBe(false);
    pinSpot(B);
    expect(signal.aborted).toBe(true);
  });

  it("does not overwrite a name set in the meantime (a search result at the same spot)", async () => {
    const lookup = Promise.withResolvers<string>();
    reverseGeocode.mockImplementationOnce(() => lookup.promise);
    pinSpot(A);
    await settle();
    useSettings.getState().setPlace({ ...A, name: "Chosen name" });
    lookup.resolve("Looked-up name");
    await settle();
    expect(place()).toEqual({ ...A, name: "Chosen name" });
  });

  it("keeps the bare pin when the lookup fails or finds nothing", async () => {
    reverseGeocode.mockRejectedValueOnce(new Error("offline"));
    pinSpot(A);
    await settle();
    expect(place()).toEqual(A);

    reverseGeocode.mockResolvedValueOnce(null);
    pinSpot(B);
    await settle();
    expect(place()).toEqual(B);
  });
});

describe("pinNamedPlace", () => {
  it("pins a named place and cancels any pending lookup", async () => {
    reverseGeocode.mockResolvedValue("Should not be used");
    pinSpot(A);
    pinNamedPlace({ ...B, name: "Pacific Heights, San Francisco" });
    await settle();
    expect(reverseGeocode).not.toHaveBeenCalled();
    expect(place()).toEqual({ ...B, name: "Pacific Heights, San Francisco" });
  });

  it("restores the viewpoint that was saved with the place", () => {
    const observer = { mode: "window" as const, heightM: 4.5, facingDeg: 200, fovDeg: 120 };
    pinNamedPlace({ ...B, name: "Elm St kitchen window" }, observer);
    expect(useSettings.getState().observer).toEqual(observer);
    expect(place()).toEqual({ ...B, name: "Elm St kitchen window" });
  });
});

describe("openSelection", () => {
  it("opens a named result as it is", async () => {
    openSelection({ place: { ...A, name: "2550 Pacific Avenue" }, source: "search" });
    await settle();
    expect(reverseGeocode).not.toHaveBeenCalled();
    expect(place()).toEqual({ ...A, name: "2550 Pacific Avenue" });
  });

  it("looks up a label for a bare spot (my location, typed coordinates)", async () => {
    reverseGeocode.mockResolvedValue("Somewhere on Clay Street");
    openSelection({ place: A, source: "location" });
    expect(place()).toEqual(A);
    await settle();
    expect(place()).toEqual({ ...A, name: "Somewhere on Clay Street" });
  });

  it("restores a saved place's viewpoint", () => {
    const observer = { mode: "yard" as const, heightM: 3, facingDeg: 180, fovDeg: 180 };
    openSelection({ place: { ...B, name: "Deck" }, observer, source: "saved" });
    expect(useSettings.getState().observer).toEqual(observer);
  });
});

describe("clearPlace", () => {
  it("forgets the place and any lookup on its way", async () => {
    reverseGeocode.mockResolvedValue("Late answer");
    pinSpot(A);
    clearPlace();
    await settle();
    expect(place()).toBeNull();
  });
});

describe("nameCurrentPlace", () => {
  it("looks up a label for a pin that arrived without one", async () => {
    useSettings.getState().setPlace(A);
    reverseGeocode.mockResolvedValue("2550 Pacific Avenue");
    nameCurrentPlace();
    await settle();
    expect(reverseGeocode).toHaveBeenCalledTimes(1);
    expect(place()).toEqual({ ...A, name: "2550 Pacific Avenue" });
  });

  it("leaves a named place and an empty app alone", async () => {
    nameCurrentPlace();
    useSettings.getState().setPlace({ ...A, name: "Home" });
    nameCurrentPlace();
    await settle();
    expect(reverseGeocode).not.toHaveBeenCalled();
    expect(place()).toEqual({ ...A, name: "Home" });
  });

  it("does not apply the label if the pin moved meanwhile", async () => {
    useSettings.getState().setPlace(A);
    reverseGeocode.mockResolvedValue("Old spot");
    nameCurrentPlace();
    useSettings.getState().setPlace(B);
    await settle();
    expect(place()).toEqual(B);
  });
});

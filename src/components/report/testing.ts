/**
 * Test-only builders: small synthetic sun grids and skylines with known
 * answers, so report tests do not depend on real astronomy.
 */
import { analyzeYear, dateFromDayIndex } from "@/lib/analysis";
import {
  HORIZON_BINS,
  type DayAnalysis,
  type DaySample,
  type HorizonProfile,
  type Observer,
  type SunStateCode,
  type SunYearGrid,
  type YearAnalysis,
} from "@/lib/types";

export const YARD: Observer = { mode: "yard", heightM: 1.5, facingDeg: 180, fovDeg: 360 };

export interface SyntheticSun {
  year?: number;
  stepMinutes?: number;
  timeZone?: string;
  lat?: number;
  /** Sunrise / sunset as wall-clock minutes for a day index. */
  riseMinute?: (dayIndex: number) => number;
  setMinute?: (dayIndex: number) => number;
  /** Highest altitude of the day, degrees. */
  peakDeg?: (dayIndex: number) => number;
}

/**
 * A toy sun: up between `riseMinute` and `setMinute`, climbing to `peakDeg`
 * at the middle of that span while its azimuth sweeps from due east (90°) to
 * due west (270°). Below the horizon the altitude is -10°.
 */
export function syntheticGrid(options: SyntheticSun = {}): SunYearGrid {
  const {
    year = 2026,
    stepMinutes = 30,
    timeZone = "Etc/UTC",
    lat = 40,
    riseMinute = () => 6 * 60,
    setMinute = () => 18 * 60,
    peakDeg = () => 50,
  } = options;
  const dayCount = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
  const slotsPerDay = 1440 / stepMinutes;
  const azimuthDeg = new Float32Array(dayCount * slotsPerDay);
  const altitudeDeg = new Float32Array(dayCount * slotsPerDay);
  for (let day = 0; day < dayCount; day++) {
    const rise = riseMinute(day);
    const set = setMinute(day);
    for (let slot = 0; slot < slotsPerDay; slot++) {
      const minute = (slot + 0.5) * stepMinutes;
      const t = set > rise ? (minute - rise) / (set - rise) : -1;
      const index = day * slotsPerDay + slot;
      if (t > 0 && t < 1) {
        altitudeDeg[index] = Math.max(0.5, peakDeg(day) * 4 * t * (1 - t));
        azimuthDeg[index] = 90 + 180 * t;
      } else {
        altitudeDeg[index] = -10;
        azimuthDeg[index] = t <= 0 ? 80 : 280;
      }
    }
  }
  return {
    lat,
    lng: 0,
    year,
    timeZone,
    stepMinutes,
    dayCount,
    slotsPerDay,
    azimuthDeg,
    altitudeDeg,
  };
}

/** A skyline from a function of the bin's centre azimuth; 0 = open sky. */
export function syntheticHorizon(
  elevationAt: (azimuthDeg: number) => number,
  blockerAt: (azimuthDeg: number) => number = () => 0,
  distanceM = 40,
): HorizonProfile {
  const elevationDeg = new Float32Array(HORIZON_BINS);
  const blockerIndex = new Int32Array(HORIZON_BINS).fill(-1);
  const blockerDistanceM = new Float32Array(HORIZON_BINS);
  for (let bin = 0; bin < HORIZON_BINS; bin++) {
    const azimuth = ((bin + 0.5) * 360) / HORIZON_BINS;
    const elevation = elevationAt(azimuth);
    if (elevation > 0) {
      elevationDeg[bin] = elevation;
      blockerIndex[bin] = blockerAt(azimuth);
      blockerDistanceM[bin] = distanceM;
    }
  }
  return {
    binCount: HORIZON_BINS,
    elevationDeg,
    blockerIndex,
    blockerDistanceM,
    containingBuildingIndex: -1,
  };
}

/** A year analysis of the toy sun (the real `analyzeYear` does the classifying). */
export function syntheticYear(
  options: SyntheticSun = {},
  horizon: HorizonProfile | null = null,
  observer: Observer = YARD,
): { grid: SunYearGrid; year: YearAnalysis } {
  const grid = syntheticGrid(options);
  return { grid, year: analyzeYear(grid, horizon, observer) };
}

/** A hand-written day analysis from `[startMinute, endMinute, state]` runs. */
export function syntheticDay(
  date: string,
  runs: readonly (readonly [number, number, SunStateCode])[],
  stepMinutes = 1,
): DayAnalysis {
  const samples: DaySample[] = [];
  const windows: { startMinute: number; endMinute: number }[] = [];
  let sunMinutes = 0;
  let daylightMinutes = 0;
  for (let minute = 0; minute < 1440; minute += stepMinutes) {
    const run = runs.find(([start, end]) => minute >= start && minute < end);
    const state: SunStateCode = run ? run[2] : 0;
    samples.push({
      minute,
      azimuthDeg: 90 + minute / 8,
      altitudeDeg: state === 0 ? -5 : 30,
      state,
    });
    if (state !== 0) daylightMinutes += stepMinutes;
    if (state === 1) {
      sunMinutes += stepMinutes;
      const last = windows.at(-1);
      if (last?.endMinute === minute) last.endMinute = minute + stepMinutes;
      else windows.push({ startMinute: minute, endMinute: minute + stepMinutes });
    }
  }
  const lit = runs.filter(([, , state]) => state !== 0);
  return {
    date,
    timeZone: "Etc/UTC",
    stepMinutes,
    samples,
    windows,
    sunMinutes,
    daylightMinutes,
    sunriseMinute: lit.length > 0 ? Math.min(...lit.map(([start]) => start)) : null,
    sunsetMinute: lit.length > 0 ? Math.max(...lit.map(([, end]) => end)) : null,
    solarNoonMinute: lit.length > 0 ? 720 : null,
  };
}

/** The value a test expects to be there; throws (failing the test) when it is missing. */
export function present<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("Expected a value, got nothing");
  return value;
}

export function dateOfDay(year: number, dayIndex: number): string {
  return dateFromDayIndex(year, dayIndex);
}

// ─── DOM observers the tests drive (jsdom has neither) ─────────────────────

/** A `width` × `height` rectangle with its top-left corner at (`left`, `top`). */
export function rectAt(left: number, top: number, width: number, height: number): DOMRect {
  const rect = {
    x: left,
    y: top,
    width,
    height,
    left,
    top,
    right: left + width,
    bottom: top + height,
  };
  return { ...rect, toJSON: () => rect };
}

/** A `width` × `height` rectangle at the origin. */
function rectOf(width: number, height: number): DOMRect {
  return rectAt(0, 0, width, height);
}

/** An IntersectionObserver the test drives: `show()` brings every observed element into view. */
export class FakeIntersectionObserver implements IntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  readonly root = null;
  readonly rootMargin = "0px";
  readonly scrollMargin = "0px";
  readonly thresholds: readonly number[] = [0];
  private targets: Element[] = [];

  constructor(private readonly callback: IntersectionObserverCallback) {
    FakeIntersectionObserver.instances.push(this);
  }

  observe(target: Element): void {
    this.targets.push(target);
  }

  unobserve(target: Element): void {
    this.targets = this.targets.filter((observed) => observed !== target);
  }

  disconnect(): void {
    this.targets = [];
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  show(): void {
    const entries = this.targets.map((target): IntersectionObserverEntry => ({
      boundingClientRect: rectOf(100, 100),
      intersectionRatio: 1,
      intersectionRect: rectOf(100, 100),
      isIntersecting: true,
      rootBounds: null,
      target,
      time: 0,
    }));
    this.callback(entries, this);
  }
}

/** A ResizeObserver class whose every observed element measures `size()` at once. */
export function fakeResizeObserver(
  size: () => { width: number; height: number },
): typeof ResizeObserver {
  return class FakeResizeObserver implements ResizeObserver {
    private readonly targets = new Set<Element>();

    constructor(private readonly callback: ResizeObserverCallback) {}

    observe(target: Element): void {
      this.targets.add(target);
      const { width, height } = size();
      this.callback(
        [
          {
            target,
            contentRect: rectOf(width, height),
            borderBoxSize: [],
            contentBoxSize: [],
            devicePixelContentBoxSize: [],
          },
        ],
        this,
      );
    }

    unobserve(target: Element): void {
      this.targets.delete(target);
    }

    disconnect(): void {
      this.targets.clear();
    }
  };
}

/** A fetch that never answers: for tests where only whether a request is made matters. */
export function neverAnswer(): Promise<Response> {
  return new Promise<Response>(() => {
    // Deliberately never settles.
  });
}

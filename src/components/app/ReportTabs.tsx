"use client";

import { useEffect, useRef, useState, type JSX } from "react";
import { REPORT_SECTIONS } from "@/components/report/SunReport";
import { usePrefersReducedMotion } from "@/hooks/useMediaQuery";

/** After a jump, how long the section is kept on its line while content above it settles, ms. */
const JUMP_HOLD_MS = 3_000;
/** How often the held section is looked at, ms. */
const JUMP_TICK_MS = 120;
/** The reader's own input ends the holding at once. */
const READER_INPUT = ["pointerdown", "touchstart", "wheel", "keydown"] as const;

/** Stops nothing: what `stopHolding` is before the first jump. */
function holdNothing(): void {
  // Nothing is being held yet.
}

/** Height of the tab row, px. */
export const REPORT_TABS_HEIGHT = 44;

/** The nearest ancestor that scrolls vertically (the sheet on phones, the panel on desktop). */
function scrollParent(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const overflowY = getComputedStyle(node).overflowY;
    if (overflowY === "auto" || overflowY === "scroll") return node;
  }
  return null;
}

/**
 * Which section is "the one being read": the last one whose top has passed
 * the reading line — or simply the last one once the container is scrolled to
 * its end (a short final section can never reach the line). `tops` are the
 * sections' tops relative to the line, in reading order; null means none has
 * reached it yet.
 */
export function activeSectionIndex(tops: readonly number[], atEnd = false): number | null {
  if (atEnd && tops.length > 0) return tops.length - 1;
  let active: number | null = null;
  for (const [i, top] of tops.entries()) {
    if (top <= 1) active = i;
  }
  return active;
}

interface ReportTabsProps {
  /** Where the row sticks, px from the top of the scrolling container. */
  stickyTop: number;
  /**
   * Where a section's top comes to rest after a jump, px from the top of the
   * scrolling container — the same value the shell gives the report as
   * `--report-anchor-offset`.
   */
  anchorOffset: number;
  /** Changes when the report is replaced (another place), so the sections are found again. */
  resetKey?: string;
  className?: string;
}

/**
 * Jump tabs for the sun report: a slim row that sticks under the header,
 * marks the section being read and scrolls to the one that is tapped.
 * The report itself only exposes the targets (`REPORT_SECTIONS`).
 */
export function ReportTabs({
  stickyTop,
  anchorOffset,
  resetKey,
  className = "",
}: ReportTabsProps): JSX.Element {
  const navRef = useRef<HTMLElement>(null);
  const reducedMotion = usePrefersReducedMotion();
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const root = scrollParent(nav);
    if (!root) return;
    const sections: HTMLElement[] = [];
    for (const { id } of REPORT_SECTIONS) {
      const section = document.getElementById(id);
      if (section === null) return;
      sections.push(section);
    }
    const [first] = sections;
    if (first === undefined) return;

    // Read the positions once per frame while the container scrolls (five
    // rectangles: nothing next to the scrolling itself), and once more when a
    // jump comes to rest exactly on the line.
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = root.getBoundingClientRect().top + anchorOffset;
      const atEnd = root.scrollTop + root.clientHeight >= root.scrollHeight - 2;
      // Before the first section is in reach "the end" means nothing (a sheet at peek).
      const firstTop = first.getBoundingClientRect().top - line;
      setActive(
        activeSectionIndex(
          sections.map((section) => section.getBoundingClientRect().top - line),
          atEnd && firstTop <= 1,
        ),
      );
    };
    const onScroll = () => {
      if (frame === 0) frame = requestAnimationFrame(update);
    };
    root.addEventListener("scroll", onScroll, { passive: true });
    update();
    return () => {
      root.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [anchorOffset, resetKey]);

  const stopHolding = useRef<() => void>(holdNothing);
  useEffect(
    () => () => {
      stopHolding.current();
    },
    [],
  );

  const jump = (sectionId: string) => {
    const section = document.getElementById(sectionId);
    if (!section) return;
    // The sections carry `scroll-margin-top`, so they stop below the sticky rows.
    section.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });

    // A lazy section above may fill in while the page scrolls (or just after),
    // and push this one down: once the scrolling comes to rest, it is put back
    // on its line — for a few seconds, and only until the reader takes over.
    stopHolding.current();
    const root = scrollParent(section);
    if (!root) return;
    let ticks = 0;
    let lastScrollTop = -1;
    const stop = () => {
      clearInterval(timer);
      for (const type of READER_INPUT) window.removeEventListener(type, stop, true);
    };
    const timer = setInterval(() => {
      if (++ticks * JUMP_TICK_MS > JUMP_HOLD_MS || !section.isConnected) {
        stop();
        return;
      }
      const resting = root.scrollTop === lastScrollTop;
      lastScrollTop = root.scrollTop;
      if (!resting) return;
      const line = root.getBoundingClientRect().top + anchorOffset;
      const off = Math.abs(section.getBoundingClientRect().top - line) > 2;
      const atEnd = root.scrollTop + root.clientHeight >= root.scrollHeight - 2;
      // "auto": no second animation; a section near the end may not reach its line at all.
      if (off && !atEnd) section.scrollIntoView({ behavior: "auto", block: "start" });
    }, JUMP_TICK_MS);
    for (const type of READER_INPUT) {
      window.addEventListener(type, stop, { capture: true, passive: true });
    }
    stopHolding.current = stop;
  };

  return (
    <nav
      ref={navRef}
      aria-label="Report sections"
      className={`sticky z-[1] flex items-stretch gap-1 overflow-x-auto border-b border-line [scrollbar-width:none] ${className}`}
      style={{ top: stickyTop, height: REPORT_TABS_HEIGHT }}
    >
      {REPORT_SECTIONS.map((section, index) => {
        const current = index === active;
        return (
          <button
            key={section.id}
            type="button"
            aria-current={current ? "location" : undefined}
            className={`relative shrink-0 px-3 text-sm whitespace-nowrap transition-colors ${
              current ? "font-semibold text-ink" : "font-medium text-ink-2 hover:text-ink"
            }`}
            onClick={() => {
              jump(section.id);
            }}
          >
            {section.label}
            <span
              aria-hidden="true"
              className={`absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-ink transition-opacity ${
                current ? "opacity-100" : "opacity-0"
              }`}
            />
          </button>
        );
      })}
    </nav>
  );
}

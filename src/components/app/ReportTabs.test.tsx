// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REPORT_SECTIONS } from "@/components/report/SunReport";
import { ReportTabs, activeSectionIndex } from "./ReportTabs";
import { nth } from "./testing";
import { rectAt } from "@/test/dom";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("activeSectionIndex", () => {
  it("is the last section whose top has passed the reading line", () => {
    expect(activeSectionIndex([300, 900, 1500])).toBeNull();
    expect(activeSectionIndex([0, 600, 1200])).toBe(0);
    expect(activeSectionIndex([-500, 100, 700])).toBe(0);
    expect(activeSectionIndex([-900, -300, 300])).toBe(1);
    expect(activeSectionIndex([-2000, -1400, -800])).toBe(2);
    // Sub-pixel rounding after a jump still counts as "arrived".
    expect(activeSectionIndex([-600, 0.6, 600])).toBe(1);
  });

  it("is the last section at the end of the scroll, even if it never reaches the line", () => {
    expect(activeSectionIndex([-900, -300, 310], true)).toBe(2);
    expect(activeSectionIndex([-900, -300, 310], false)).toBe(1);
    expect(activeSectionIndex([], true)).toBeNull();
  });
});

describe("ReportTabs", () => {
  it("offers one tab per report section, in reading order", () => {
    render(<ReportTabs stickyTop={0} anchorOffset={56} />);
    const nav = screen.getByRole("navigation", { name: "Report sections" });
    expect(nav).toBeInTheDocument();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(
      REPORT_SECTIONS.map((section) => section.label),
    );
  });

  /** A scrolling container with the report's sections at the given tops (px from its top). */
  function page(tops: number[]) {
    const scroller = document.createElement("div");
    scroller.style.overflowY = "auto";
    scroller.getBoundingClientRect = () => rectAt(0);
    Object.defineProperties(scroller, {
      clientHeight: { value: 600 },
      scrollHeight: { value: 3000 },
    });
    const host = document.createElement("div");
    scroller.appendChild(host);
    const scrolls = REPORT_SECTIONS.map(() => vi.fn());
    const sections = REPORT_SECTIONS.map((section, index) => {
      const element = document.createElement("section");
      element.id = section.id;
      element.scrollIntoView = nth(scrolls, index);
      // Read when asked: the test moves the sections by changing `tops`.
      element.getBoundingClientRect = () => rectAt(nth(tops, index));
      scroller.appendChild(element);
      return element;
    });
    document.body.appendChild(scroller);
    return { scroller, host, sections, scrolls };
  }

  it("scrolls to the section that is tapped (below the sticky rows, via scroll-margin)", async () => {
    const { host, scrolls } = page([400, 900, 1400, 1900, 2400, 2900, 3400]);
    render(<ReportTabs stickyTop={0} anchorOffset={56} />, { container: host });
    await userEvent.click(screen.getByRole("button", { name: "Skyline" }));
    expect(nth(scrolls, 3)).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
  });

  it("marks the section being read, following the scroll", () => {
    // One top per section, in reading order (all seven).
    const tops = [400, 900, 1400, 1900, 2400, 2900, 3400];
    const { scroller, host } = page(tops);
    render(<ReportTabs stickyTop={0} anchorOffset={56} />, { container: host });
    // Nothing has reached the reading line (56 px down) yet.
    expect(screen.queryByRole("button", { current: "location" })).not.toBeInTheDocument();

    vi.useFakeTimers();
    // Scrolled: the second section sits at 0.
    for (const [i, top] of tops.entries()) tops[i] = top - 900;
    act(() => {
      scroller.dispatchEvent(new Event("scroll"));
      vi.advanceTimersByTime(50); // the next animation frame
    });
    vi.useRealTimers();
    expect(screen.getByRole("button", { current: "location" })).toHaveTextContent("Today");
  });

  it("does nothing when the report is not on the page", async () => {
    render(<ReportTabs stickyTop={0} anchorOffset={56} />);
    await userEvent.click(screen.getByRole("button", { name: "Year" }));
    expect(screen.queryByRole("button", { current: "location" })).not.toBeInTheDocument();
  });
});

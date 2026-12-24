import { describe, expect, it } from "vitest";
import {
  cityText,
  clip,
  floodText,
  formatAge,
  formatChange,
  formatMonthYear,
  formatUsd,
  statusLabel,
  streetText,
} from "./propertyText";

describe("the city's words, made readable", () => {
  it("puts text in capitals in sentence case, keeping codes and amperages", () => {
    expect(cityText("REPLACE OIL FIRED FURNACE")).toBe("Replace oil fired furnace");
    expect(cityText("200A SERVICE - FOR 100A PANEL REPLACEMENT")).toBe(
      "200A service - for 100A panel replacement",
    );
    expect(cityText("INSTALL ADU. NEW SEWER LATERAL")).toBe("Install ADU. New sewer lateral");
  });

  it("drops the clerical markers", () => {
    expect(
      cityText("*SINGLE PDF* LEGALIZE MINI SPLIT INSTALLED WITHOUT PERMIT. ET PT MT INCLUDED."),
    ).toBe("Legalize mini split installed without permit. ET PT MT included.");
    expect(cityText("SINGLE PDF - SB871: DEMOLISH SINGLE FAMILY RESIDENCE.")).toBe(
      "SB871: demolish single family residence.",
    );
    expect(cityText("Single pdf: convert basement to habitable space")).toBe(
      "Convert basement to habitable space",
    );
  });

  it("keeps what the city published, links and contacts too; drops lost quote marks", () => {
    expect(cityText("Comple rcvd: Airbnb run w/o permit - https://abnb.me/Sf4oRrGx1kb")).toBe(
      "Complaint received: Airbnb run without a permit - https://abnb.me/Sf4oRrGx1kb",
    );
    expect(cityText("An approximately 12¿x12¿ deck")).toBe("An approximately 12x12 deck");
    expect(cityText("CONTRACTOR TO REPLACE EXISTING LATERAL. Owner called back")).toBe(
      "Contractor to replace existing lateral. Owner called back",
    );
    expect(cityText("Reach jane.doe@example.com or 503-555-1234")).toBe(
      "Reach jane.doe@example.com or 503-555-1234",
    );
  });

  it("leaves text in mixed case as it is", () => {
    expect(cityText("Online street tree pruning permit")).toBe("Online street tree pruning permit");
  });

  it("clips long text at a word", () => {
    expect(clip("short", 10)).toBe("short");
    expect(clip("Remodel basement bathroom and legalize the mini split", 30)).toBe(
      "Remodel basement bathroom and…",
    );
  });
});

describe("numbers, dates and labels", () => {
  it("money, change, months and ages", () => {
    expect(formatUsd(800000)).toBe("$800,000");
    expect(formatChange(0.124)).toBe("+12%");
    expect(formatChange(-0.03)).toBe("−3%");
    expect(formatMonthYear("2022-07-19")).toBe("Jul 2022");
    expect(formatAge("2003-01-28", "2026-12-16")).toBe("23 yrs ago");
    expect(formatAge("2026-01-02", "2026-12-16")).toBe("this year");
  });

  it("statuses without the bureau suffixes", () => {
    expect(statusLabel("Expired - UF")).toBe("Expired");
    expect(statusLabel("Under Inspection")).toBe("Under inspection");
    expect(statusLabel("Issued-TM")).toBe("Issued");
  });

  it("the flood zone and the street in plain words", () => {
    expect(floodText(null)).toBe("Not in a FEMA-mapped flood zone");
    expect(floodText({ zone: "AE", subtype: "FLOODWAY", special: true })).toBe(
      "FEMA zone AE, floodway: the 1%-a-year (“100-year”) floodplain",
    );
    expect(
      streetText({
        street: "NE 36TH AVE",
        condition: 43,
        surface: "AC/AC",
        maintainedBy: "PDXTRANS",
        inspected: 2020,
      }),
    ).toBe("Asphalt, condition 43/100 (2020), maintained by the city");
    expect(
      streetText({
        street: "SE X ST",
        condition: null,
        surface: "GRAVEL",
        maintainedBy: "PRIVATE",
        inspected: null,
      }),
    ).toBe("Gravel, privately maintained, not by the city");
  });
});

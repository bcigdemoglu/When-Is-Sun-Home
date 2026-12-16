import { describe, expect, it } from "vitest";
import type { Permit, PropertyRecord } from "./portland";
import { change, pricePerSqFt, propertySignals, systemHistory, systemsOf } from "./signals";

let next = 0;
function permit(extra: Partial<Permit>): Permit {
  next += 1;
  return {
    id: `p${next}`,
    kind: "Electrical Permit",
    type: "Residential 1 & 2 Family",
    work: "Alteration",
    status: "Final",
    category: "work",
    opened: null,
    issued: "2010-01-01",
    finaled: null,
    description: "",
    valuationUsd: null,
    url: null,
    ...extra,
  };
}

const RECORD: PropertyRecord = {
  stateId: "1N1E25DB  1900",
  propertyId: "R291657",
  address: { number: 2124, street: "NE 36TH AVE" },
  siteAddress: "2124 NE 36TH AVE",
  city: "PORTLAND",
  zip: "97212",
  legalDescription: "",
  propertyClass: "RESIDENTIAL IMPROVED",
  yearBuilt: 1926,
  buildingSqFt: 1629,
  bedrooms: null,
  floors: null,
  units: 1,
  values: [],
  lastSale: { date: "2025-03-10", priceUsd: 610000 },
  owners: ["EXAMPLE HOLDINGS LLC"],
  lotSqFt: 4950,
  frontageFt: null,
};
const TODAY = "2026-12-16";
const kinds = (signals: ReturnType<typeof propertySignals>) => signals.map((s) => s.kind);

describe("major systems", () => {
  it("reads which system a permit touched from the city's own words", () => {
    expect(
      systemsOf(permit({ kind: "Mechanical Permit", description: "REPLACE OIL FIRED FURNACE" })),
    ).toEqual(["heating"]);
    expect(systemsOf(permit({ description: "200A SERVICE - FOR 100A PANEL REPLACEMENT" }))).toEqual(
      ["electrical"],
    );
    expect(
      systemsOf(permit({ kind: "BES - Sewer Repair Permit", description: "REPAIR LATERAL" })),
    ).toEqual(["sewer"]);
    expect(
      systemsOf(
        permit({
          kind: "Residential 1 & 2 Family Permit",
          description: "SEISMIC RETROFIT, FOUNDATION BOLTING",
        }),
      ),
    ).toEqual(["seismic"]);
    expect(systemsOf(permit({ kind: "Plumbing Permit", description: "NEW WATER HEATER" }))).toEqual(
      ["waterHeater"],
    );
    expect(
      systemsOf(
        permit({
          kind: "Residential 1 & 2 Family Permit",
          work: "Addition",
          description: "ADD BEDROOM",
        }),
      ),
    ).toEqual(["addition"]);
    expect(
      systemsOf(
        permit({
          kind: "Residential 1 & 2 Family Permit",
          description: "REROOF, REPLACE SHEATHING",
        }),
      ),
    ).toEqual(["roof"]);
    // A tree permit touches no system.
    expect(
      systemsOf(
        permit({ kind: "Parks Urban Forestry", category: "trees", description: "furnace" }),
      ),
    ).toEqual([]);
  });

  it("keeps the newest permit of each system and counts them", () => {
    const permits = [
      permit({ kind: "Mechanical Permit", issued: "2019-05-01", description: "INSTALL HEAT PUMP" }),
      permit({ kind: "Mechanical Permit", issued: "2003-01-01", description: "REPLACE FURNACE" }),
    ];
    const heating = systemHistory(permits).find((row) => row.system === "heating");
    expect(heating?.count).toBe(2);
    expect(heating?.latest?.description).toBe("INSTALL HEAT PUMP");
    expect(systemHistory(permits).find((row) => row.system === "seismic")?.latest).toBeNull();
  });
});

describe("signals", () => {
  it("a recent sale followed by real work, with a company owner", () => {
    const after = [
      permit({
        kind: "Residential 1 & 2 Family Permit",
        work: "Alteration",
        issued: "2025-06-01",
        description: "REMODEL KITCHEN",
      }),
    ];
    const signals = propertySignals({
      record: RECORD,
      permits: after,
      liquefactionHigh: false,
      today: TODAY,
    });
    expect(signals[0]).toMatchObject({ kind: "renovatedAfterSale", companyOwner: true });
  });

  it("not for one small trade permit after a sale, nor for an old sale", () => {
    const one = [permit({ issued: "2025-06-01", description: "ADD CIRCUIT" })];
    expect(
      kinds(
        propertySignals({ record: RECORD, permits: one, liquefactionHigh: false, today: TODAY }),
      ),
    ).not.toContain("renovatedAfterSale");
    const two = [
      permit({ issued: "2025-06-01" }),
      permit({ kind: "Plumbing Permit", issued: "2025-07-01" }),
    ];
    expect(
      kinds(
        propertySignals({ record: RECORD, permits: two, liquefactionHigh: false, today: TODAY }),
      ),
    ).toContain("renovatedAfterSale");
    const old = { ...RECORD, lastSale: { date: "2015-03-10", priceUsd: 400000 } };
    const work = [permit({ issued: "2015-06-01" }), permit({ issued: "2015-07-01" })];
    expect(
      kinds(propertySignals({ record: old, permits: work, liquefactionHigh: false, today: TODAY })),
    ).not.toContain("renovatedAfterSale");
  });

  it("open and lapsed work, code cases, oil heat and an old house with no seismic permit", () => {
    const permits = [
      permit({ status: "Issued", issued: "2024-01-01" }),
      permit({ status: "Expired", issued: "2018-01-01" }),
      permit({
        kind: "Nuisance",
        category: "enforcement",
        status: "Violation Not Corrected",
        issued: null,
        opened: "2022-05-01",
      }),
      permit({
        kind: "Mechanical Permit",
        issued: "2003-01-01",
        description: "REPLACE OIL FIRED FURNACE",
      }),
    ];
    const signals = propertySignals({
      record: { ...RECORD, lastSale: null },
      permits,
      liquefactionHigh: true,
      today: TODAY,
    });
    expect(kinds(signals)).toEqual([
      "openWork",
      "expiredWork",
      "codeCases",
      "oilHeat",
      "noSeismic",
    ]);
    const cases = signals.find((s) => s.kind === "codeCases");
    expect(cases?.kind === "codeCases" && cases.open).toHaveLength(1);
    expect(signals.at(-1)).toEqual({ kind: "noSeismic", yearBuilt: 1926, liquefactionHigh: true });
  });

  it("nothing while the permits are still unknown, beyond what the record alone shows", () => {
    expect(
      propertySignals({ record: RECORD, permits: null, liquefactionHigh: false, today: TODAY }),
    ).toEqual([]);
  });

  it("no seismic signal for a newer house or one with a retrofit on file", () => {
    const retrofit = [
      permit({ kind: "Residential 1 & 2 Family Permit", description: "SEISMIC RETROFIT" }),
    ];
    expect(
      kinds(
        propertySignals({
          record: RECORD,
          permits: retrofit,
          liquefactionHigh: false,
          today: TODAY,
        }),
      ),
    ).not.toContain("noSeismic");
    expect(
      kinds(
        propertySignals({
          record: { ...RECORD, yearBuilt: 1990 },
          permits: [],
          liquefactionHigh: false,
          today: TODAY,
        }),
      ),
    ).not.toContain("noSeismic");
  });
});

describe("signals from the ground", () => {
  const base = { record: RECORD, permits: [] as Permit[], liquefactionHigh: false, today: TODAY };
  it("a waiver or a pending district: an assessment may be ahead; a completed district is not", () => {
    const waiver = {
      type: "STREET",
      status: "VALID",
      recorded: "1999-07-15",
      document: "99137348",
    };
    expect(kinds(propertySignals({ ...base, waivers: [waiver], lids: [] }))).toContain(
      "futureAssessment",
    );
    expect(
      kinds(
        propertySignals({
          ...base,
          waivers: [],
          lids: [{ name: "X LID", status: "Pending Completion" }],
        }),
      ),
    ).toContain("futureAssessment");
    expect(
      kinds(
        propertySignals({ ...base, waivers: [], lids: [{ name: "X LID", status: "Completed" }] }),
      ),
    ).not.toContain("futureAssessment");
  });

  it("a gravel or private street, and a mapped landslide", () => {
    const street = {
      street: "SE X ST",
      condition: null,
      surface: "GRAVEL",
      maintainedBy: "PRIVATE",
      inspected: null,
    };
    expect(kinds(propertySignals({ ...base, street }))).toContain("streetNotCity");
    expect(
      kinds(
        propertySignals({
          ...base,
          street: { ...street, surface: "AC", maintainedBy: "PDXTRANS" },
        }),
      ),
    ).not.toContain("streetNotCity");
    expect(
      kinds(
        propertySignals({
          ...base,
          deposits: [{ movement: "Earth Flow", age: "Historic (<150yrs)" }],
        }),
      ),
    ).toContain("mappedLandslide");
  });
});

describe("sale and value arithmetic", () => {
  it("price per square foot and change", () => {
    expect(pricePerSqFt(800000, 1600)).toBe(500);
    expect(pricePerSqFt(null, 1600)).toBeNull();
    expect(pricePerSqFt(800000, 0)).toBeNull();
    expect(change(100, 112)).toBeCloseTo(0.12);
    expect(change(0, 5)).toBeNull();
  });
});

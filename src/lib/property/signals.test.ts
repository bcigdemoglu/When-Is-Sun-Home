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
  ownerMail: null,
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

describe("what is not a major system (live wordings)", () => {
  const building = { kind: "Residential 1 & 2 Family Permit" };
  it("solar panels and truss papers are not a roof; an addition that touches one is not either", () => {
    expect(
      systemsOf(
        permit({ ...building, description: "SOLAR INSTALLATION OF 8.88KW ROOF MOUNTED PV SYSTEM" }),
      ),
    ).toEqual([]);
    expect(systemsOf(permit({ ...building, description: "DFS FOR ROOF TRUSSES" }))).toEqual([]);
    expect(
      systemsOf(
        permit({ ...building, work: "Addition", description: "ADD DORMER, REBUILD PART OF ROOF" }),
      ),
    ).toEqual(["addition"]);
    expect(systemsOf(permit({ ...building, description: "TEAR-OFF AND RE-ROOF HOUSE" }))).toEqual([
      "roof",
    ]);
  });

  it("a branch circuit or solar panels are not the electrical service", () => {
    expect(systemsOf(permit({ description: "50 AMP HOT TUB CIRCUIT" }))).toEqual([]);
    expect(systemsOf(permit({ description: "60-AMP EV CHARGER CIRCUIT" }))).toEqual([]);
    expect(
      systemsOf(permit({ description: "INSTALL SOLAR PANELS, ADDITION OF (1) 0-60A CIRCUITS" })),
    ).toEqual([]);
    expect(systemsOf(permit({ description: "UPGRADE MAIN PANEL TO 200A" }))).toEqual([
      "electrical",
    ]);
  });

  it("a trade permit for a new house is not an addition; 'sheathing' is not heating", () => {
    expect(
      systemsOf(
        permit({
          kind: "Mechanical Permit",
          work: "New Construction",
          description: "NEW SFR HVAC",
        }),
      ),
    ).toEqual(["heating"]);
    expect(systemsOf(permit({ ...building, description: "REPLACE SHEATING ON WALLS" }))).toEqual(
      [],
    );
  });

  it("an application never issued is not the system's last work", () => {
    const applied = permit({
      ...building,
      work: "Addition",
      status: "Under Review",
      issued: null,
      opened: "2023-10-01",
      description: "CONVERT BASEMENT, ADD ADU",
    });
    expect(systemHistory([applied]).find((row) => row.system === "addition")?.latest).toBeNull();
  });
});

describe("work, applications and orders after a sale", () => {
  const base = { record: RECORD, liquefactionHigh: false, today: TODAY };
  it("applications never issued and a sidewalk order are their own signals, not open work", () => {
    const permits = [
      permit({
        kind: "Minor Improvement Permit",
        status: "Issued-TM",
        issued: "2024-04-18",
        description: "Mandated Sidewalk Repair Permit",
      }),
      permit({
        kind: "Residential 1 & 2 Family Permit",
        status: "Under Review",
        issued: null,
        opened: "2023-10-23",
        description: "CONVERT BASEMENT",
      }),
    ];
    const found = kinds(
      propertySignals({ ...base, record: { ...RECORD, lastSale: null }, permits }),
    );
    expect(found).toContain("sidewalkRepair");
    expect(found).toContain("applications");
    expect(found).not.toContain("openWork");
  });

  it("a sidewalk order or an application does not make 'worked on after the sale'", () => {
    const permits = [
      permit({
        kind: "Minor Improvement Permit",
        status: "Issued-TM",
        issued: "2025-06-01",
        description: "Mandated Sidewalk Repair Permit",
      }),
      permit({ status: "Under Review", issued: null, opened: "2025-07-01" }),
      permit({ issued: "2025-08-01" }),
    ];
    expect(kinds(propertySignals({ ...base, permits }))).not.toContain("renovatedAfterSale");
  });

  it("a condominium's common property: no sale or seismic signal, a note instead", () => {
    const condo = {
      ...RECORD,
      propertyClass: "CONDOMINIUM",
      legalDescription: "RIVERSTONE CONDOMINIUM, GENERAL COMMON ELEMENTS",
    };
    const work = [permit({ kind: "Residential 1 & 2 Family Permit", issued: "2025-06-01" })];
    const found = kinds(propertySignals({ ...base, record: condo, permits: work }));
    expect(found).toContain("condo");
    expect(found).not.toContain("renovatedAfterSale");
    expect(found).not.toContain("noSeismic");
  });

  it("no seismic signal for a commercial lot", () => {
    const shop = { ...RECORD, propertyClass: "COMMERCIAL IMPROVED" };
    expect(kinds(propertySignals({ ...base, record: shop, permits: [] }))).not.toContain(
      "noSeismic",
    );
  });
});

describe("the city's later wordings (second review)", () => {
  it("a main-floor remodel or a cable service is not the electrical service; a service upgrade is", () => {
    expect(systemsOf(permit({ description: "MAIN LEVEL BATHROOM REMODEL" }))).toEqual([]);
    expect(systemsOf(permit({ description: "VOICE DATA CABLE FOR COMCAST SERVICE" }))).toEqual([]);
    expect(systemsOf(permit({ description: "200A SERVICE UPGRADE" }))).toEqual(["electrical"]);
    expect(
      systemsOf(
        permit({ description: "200-AMP service overhead, 920 sq ft additional living space" }),
      ),
    ).toEqual(["electrical"]);
  });

  it("roof vents and patio covers are not a new roof; an HVAC retrofit is not seismic", () => {
    const building = { kind: "Residential 1 & 2 Family Permit" };
    expect(systemsOf(permit({ ...building, description: "NEW ROOF VENTS" }))).toEqual([]);
    expect(
      systemsOf(permit({ ...building, description: "PATIO COVER WITH METAL ROOFING" })),
    ).toEqual([]);
    expect(
      systemsOf(permit({ kind: "Mechanical Permit", description: "HVAC RETROFIT PROJECT" })),
    ).toEqual(["heating"]);
  });

  it("a basement converted to living space counts under additions", () => {
    expect(
      systemsOf(
        permit({
          kind: "Residential 1 & 2 Family Permit",
          work: "Alteration",
          description: "Convert basement to habitable space including two bedrooms",
        }),
      ),
    ).toEqual(["addition"]);
  });
});

describe("signals from the ground", () => {
  const noPermits: Permit[] = [];
  const base = { record: RECORD, permits: noPermits, liquefactionHigh: false, today: TODAY };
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

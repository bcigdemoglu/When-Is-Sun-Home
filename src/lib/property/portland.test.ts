import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseStreetAddress } from "@/lib/trees/portland";
import {
  PROPERTY_TAXLOT_FIELDS,
  buildingsUrl,
  chooseRecord,
  floodUrl,
  isApplication,
  isCondoCommon,
  isPortland,
  isSidewalkNotice,
  isCompanyName,
  isExpiredWork,
  isOpen,
  isoDateOfCountyDate,
  landslideUrl,
  liquefactionUrl,
  neighborhoodNameUrl,
  parseBuildings,
  parseCityName,
  parseFlood,
  parseInside,
  parseLandslideDeposits,
  parseLids,
  parseLiquefaction,
  parseNeighborhoodName,
  parsePermits,
  parsePropertyRecords,
  parseSchools,
  parseStreetSegments,
  parseWaivers,
  parseZoning,
  permitCategory,
  permitDate,
  permitsUrl,
  portlandDateOfEpoch,
  portlandMapsPropertyUrl,
  propertyTaxlotUrl,
  rollYear,
  schoolsUrl,
  stateIdWhere,
  streetInFront,
  wildfireUrl,
  zillowUrl,
  zoningUrl,
  type Permit,
} from "./portland";

const FIXTURES = path.join(__dirname, "..", "..", "..", "tests", "e2e", "fixtures", "property");
const fixture = (name: string): unknown =>
  JSON.parse(fs.readFileSync(path.join(FIXTURES, `${name}.json`), "utf8"));

/** 2124 NE 36th Ave, Portland: the test house. */
const HOUSE = { lat: 45.5382208, lng: -122.6257477 };
const STATE_ID = "1N1E25DB  1900";

describe("where the Property section asks", () => {
  it("asks only the city's own host, never an Esri one", () => {
    const urls = [
      propertyTaxlotUrl(HOUSE),
      buildingsUrl(STATE_ID),
      permitsUrl(STATE_ID),
      zoningUrl(HOUSE),
      floodUrl(HOUSE),
      landslideUrl(HOUSE),
      liquefactionUrl(HOUSE),
      wildfireUrl(HOUSE),
      schoolsUrl(HOUSE),
      neighborhoodNameUrl(HOUSE),
    ];
    for (const url of urls) {
      expect(new URL(url).hostname).toBe("www.portlandmaps.com");
      expect(url).not.toMatch(/arcgis\.com|arcgisonline/);
    }
  });

  it("never asks for the owner's mailing address", () => {
    for (const field of ["OWNERADDR", "OWNERCITY", "OWNERSTATE", "OWNERZIP"]) {
      expect(PROPERTY_TAXLOT_FIELDS.split(",")).not.toContain(field);
    }
    const asked = new URL(propertyTaxlotUrl(HOUSE)).searchParams.get("outFields");
    expect(asked).toBe(PROPERTY_TAXLOT_FIELDS);
    expect(asked).not.toMatch(/OWNERADDR|OWNERCITY|OWNERSTATE|OWNERZIP|\*/);
  });

  it("finds a lot's records by its state id, and nothing can break out of the quotes", () => {
    expect(stateIdWhere("STATEIDKEY", STATE_ID)).toBe("STATEIDKEY='1N1E25DB  1900'");
    expect(stateIdWhere("STATE_ID", "1N1E' OR '1'='1")).toBe("STATE_ID='1N1E OR 11'");
    expect(new URL(permitsUrl(STATE_ID)).searchParams.get("where")).toBe(
      "STATEIDKEY='1N1E25DB  1900'",
    );
  });
});

describe("links out", () => {
  it("builds the PortlandMaps page of a property id, and only of one", () => {
    expect(portlandMapsPropertyUrl("R291657")).toBe(
      "https://www.portlandmaps.com/detail/property/R291657_did/",
    );
    expect(portlandMapsPropertyUrl(null)).toBeNull();
    expect(portlandMapsPropertyUrl("R29/../x")).toBeNull();
  });

  it("builds a Zillow address search from a street address", () => {
    expect(zillowUrl("2124 NE 36th Ave, Portland, OR 97212")).toBe(
      "https://www.zillow.com/homes/2124-NE-36th-Ave-Portland-OR-97212_rb/",
    );
    expect(zillowUrl("1200 SW Park Ave #4, Portland, OR 97205")).toBe(
      "https://www.zillow.com/homes/1200-SW-Park-Ave-4-Portland-OR-97205_rb/",
    );
    expect(zillowUrl("Grant Park, Portland")).toBeNull();
    expect(zillowUrl("")).toBeNull();
  });
});

describe("the county's dates and years", () => {
  it("reads a county date, and its 1900 'none'", () => {
    expect(isoDateOfCountyDate("07/19/2022")).toBe("2022-07-19");
    expect(isoDateOfCountyDate("1/5/2021")).toBe("2021-01-05");
    expect(isoDateOfCountyDate("01/01/1900")).toBeNull();
    expect(isoDateOfCountyDate(null)).toBeNull();
  });

  it("reads a roll's year however it is written", () => {
    expect(rollYear("2024")).toBe(2024);
    expect(rollYear("9/27/2025")).toBe(2025);
    expect(rollYear("")).toBeNull();
  });

  it("dates a permit by Portland's calendar, not UTC's", () => {
    // 2023-11-16 03:00 UTC is still the 15th in Portland.
    expect(portlandDateOfEpoch(Date.UTC(2023, 10, 16, 3))).toBe("2023-11-15");
    expect(portlandDateOfEpoch(Date.UTC(2023, 10, 16, 20))).toBe("2023-11-16");
    expect(portlandDateOfEpoch(null)).toBeNull();
  });
});

describe("the county's record of the test house", () => {
  const records = parsePropertyRecords(fixture("taxlot"));

  it("reads the lot, the building, the values and the owner of record", () => {
    expect(records).toHaveLength(1);
    const [record] = records;
    expect(record).toMatchObject({
      stateId: STATE_ID,
      propertyId: "R291657",
      siteAddress: "2124 NE 36TH AVE",
      zip: "97212",
      yearBuilt: 1926,
      buildingSqFt: 1629,
      bedrooms: null,
      lotSqFt: 4950,
      owners: ["EXAMPLE HOLDINGS LLC"],
      lastSale: null,
    });
    expect(record?.values.map((value) => value.year)).toEqual([2023, 2024, 2025]);
    expect(record?.values[0]).toEqual({
      year: 2023,
      landUsd: 355000,
      buildingUsd: 353220,
      totalUsd: 708220,
    });
  });

  it("reads a sale, and a transfer without a price", () => {
    const answer = (sale: string, price: number) => ({
      features: [
        { attributes: { STATE_ID, SITEADDR: "1 A ST", SALEDATE: sale, SALEPRICE: price } },
      ],
    });
    expect(parsePropertyRecords(answer("07/19/2022", 800000))[0]?.lastSale).toEqual({
      date: "2022-07-19",
      priceUsd: 800000,
    });
    expect(parsePropertyRecords(answer("03/02/2020", 0))[0]?.lastSale).toEqual({
      date: "2020-03-02",
      priceUsd: null,
    });
  });

  it("picks the account at the address asked for among a condominium's", () => {
    const answer = {
      features: ["100 SW A ST UNIT 1", "100 SW A ST UNIT 2", ""].map((address, i) => ({
        attributes: { STATE_ID: `1S1E${i}`, SITEADDR: address },
      })),
    };
    const all = parsePropertyRecords(answer);
    expect(chooseRecord(all, parseStreetAddress("100 SW A St Unit 2"))?.stateId).toBe("1S1E1");
    expect(chooseRecord(all, null)?.stateId).toBe("1S1E0");
    expect(chooseRecord([], null)).toBeNull();
  });

  it("throws on an error answer (the query then fails, quietly)", () => {
    expect(() => parsePropertyRecords({ error: { message: "nope" } })).toThrow(/nope/);
  });
});

describe("owners of record", () => {
  it("tells a company from a person or a family trust", () => {
    expect(isCompanyName("EXAMPLE HOLDINGS LLC")).toBe(true);
    expect(isCompanyName("PDX HOMES INC")).toBe(true);
    expect(isCompanyName("RIVERSIDE PROPERTIES L.L.C.")).toBe(true);
    expect(isCompanyName("SMITH, JANE")).toBe(false);
    expect(isCompanyName("SMITH FAMILY TRUST")).toBe(false);
    expect(isCompanyName("DOE, JOHN & CO-TRUSTEE")).toBe(false);
  });
});

describe("the buildings, zoning, hazards and schools of the test house", () => {
  it("reads the house", () => {
    expect(parseBuildings(fixture("buildings"))[0]).toMatchObject({
      type: "House",
      use: "Single Family Residential",
      sqFt: 1629,
      stories: 1,
      yearBuilt: 1926,
      roof: "Pitched",
    });
  });

  it("reads the zone", () => {
    expect(parseZoning(fixture("zoning"))).toEqual({
      zone: "R5",
      zoneDescription: "Residential 5,000",
      plan: "",
      extras: [],
    });
  });

  it("reads the hazards: minimal flood hazard, no landslide area, no wildfire zone", () => {
    expect(parseFlood(fixture("flood"))).toEqual({
      zone: "X",
      subtype: "AREA OF MINIMAL FLOOD HAZARD",
      special: false,
    });
    expect(parseInside(fixture("landslide"))).toBe(false);
    expect(parseInside(fixture("wildfire"))).toBe(false);
    expect(parseLiquefaction(fixture("liquefaction"))).toBeNull();
  });

  it("puts the highest flood risk first", () => {
    const answer = {
      features: [
        { attributes: { FLD_ZONE: "X", ZONE_SUBTY: "AREA OF MINIMAL FLOOD HAZARD", SFHA_TF: "F" } },
        { attributes: { FLD_ZONE: "AE", ZONE_SUBTY: "FLOODWAY", SFHA_TF: "T" } },
      ],
    };
    expect(parseFlood(answer)).toMatchObject({ zone: "AE", special: true });
    expect(
      parseLiquefaction({
        features: [{ attributes: { LiqSuscept: "M" } }, { attributes: { LiqSuscept: "H" } }],
      }),
    ).toBe("high");
  });

  it("reads the schools and the neighborhood", () => {
    expect(parseSchools(fixture("schools"))).toEqual({
      elementary: "Beverly Cleary",
      middle: "Beverly Cleary",
      high: "Grant High School",
      elementaryGrades: "K-8",
    });
    expect(parseNeighborhoodName(fixture("neighborhood"))).toBe("Grant Park");
  });
});

describe("permits and cases", () => {
  it("reads the test house's records, newest first, each with its own page", () => {
    const { permits, truncated } = parsePermits(fixture("permits"));
    expect(truncated).toBe(false);
    expect(permits.length).toBeGreaterThanOrEqual(5);
    const dates = permits.map((permit) => permit.issued ?? permit.opened ?? "");
    expect([...dates].sort().reverse()).toEqual(dates);
    const furnace = permits.find((permit) => permit.description.includes("OIL FIRED FURNACE"));
    expect(furnace).toMatchObject({
      kind: "Mechanical Permit",
      category: "work",
      status: "Final",
    });
    for (const permit of permits) {
      if (permit.url !== null) {
        expect(permit.url).toMatch(/^https:\/\/www\.portlandmaps\.com\/detail\/permit\//);
      }
    }
  });

  it("sorts records into work, enforcement, trees, land use and other", () => {
    expect(permitCategory("Electrical Permit")).toBe("work");
    expect(permitCategory("Residential 1 & 2 Family Permit")).toBe("work");
    expect(permitCategory("BES - Sewer Repair Permit")).toBe("work");
    expect(permitCategory("Nuisance")).toBe("enforcement");
    expect(permitCategory("Housing")).toBe("enforcement");
    expect(permitCategory("Code Compliance")).toBe("enforcement");
    expect(permitCategory("Dangerous Building")).toBe("enforcement");
    expect(permitCategory("Residential 1 & 2 Family Permit", "Lien Assessed")).toBe("enforcement");
    expect(permitCategory("Parks Urban Forestry")).toBe("trees");
    expect(permitCategory("Online Pruning Permit")).toBe("trees");
    expect(permitCategory("Land Use Review")).toBe("land");
    expect(permitCategory("Sign Permit")).toBe("other");
    expect(permitCategory("Public Registry")).toBe("other");
  });

  it("tells issued work, applications and finished work apart", () => {
    const permit = (status: string, extra: Partial<Permit> = {}): Permit => ({
      id: "x",
      kind: "Electrical Permit",
      type: "",
      work: "",
      status,
      category: "work",
      opened: "2023-01-01",
      issued: "2023-02-01",
      finaled: null,
      description: "",
      valuationUsd: null,
      url: null,
      ...extra,
    });
    expect(isOpen(permit("Issued"))).toBe(true);
    expect(isOpen(permit("Under Inspection"))).toBe(true);
    expect(isOpen(permit("Final", { finaled: "2023-03-01" }))).toBe(false);
    // Never issued: an application, not open work.
    expect(isOpen(permit("Under Review", { issued: null }))).toBe(false);
    expect(isApplication(permit("Under Review", { issued: null }))).toBe(true);
    expect(isApplication(permit("Application", { issued: null }))).toBe(true);
    expect(isApplication(permit("Void/ Withdrawn", { issued: null }))).toBe(false);
    expect(isApplication(permit("Issued"))).toBe(false);
    expect(isOpen(permit("Issued - UF", { category: "trees" }))).toBe(false);
    expect(isOpen(permit("Violation Not Corrected", { category: "enforcement" }))).toBe(true);
    expect(isExpiredWork(permit("Expired"))).toBe(true);
    expect(isExpiredWork(permit("Expired - UF", { category: "trees" }))).toBe(false);
    expect(isExpiredWork(permit("Final"))).toBe(false);
    const sidewalk = permit("Issued-TM", {
      kind: "Minor Improvement Permit",
      description: "Mandated Sidewalk Repair Permit",
    });
    expect(isSidewalkNotice(sidewalk)).toBe(true);
    expect(isSidewalkNotice(permit("Issued"))).toBe(false);
  });

  it("dates a code case by its opening, a permit by its issue", () => {
    const base = {
      id: "x",
      type: "",
      work: "",
      description: "",
      valuationUsd: null,
      url: null,
      finaled: "2026-01-21",
    };
    // Opened under an earlier owner (2022), acted on in 2025: it is a 2022 case.
    const complaint: Permit = {
      ...base,
      kind: "Housing",
      status: "Closed",
      category: "enforcement",
      opened: "2022-02-07",
      issued: "2025-08-22",
    };
    expect(permitDate(complaint)).toBe("2022-02-07");
    expect((permitDate(complaint) ?? "") < "2024-12-17").toBe(true);
    const work: Permit = {
      ...complaint,
      kind: "Electrical Permit",
      category: "work",
      status: "Final",
    };
    expect(permitDate(work)).toBe("2025-08-22");
  });

  it("files a tree-code violation as a case", () => {
    expect(permitCategory("Parks Urban Forestry", "Closed - UF", "Code Compliance")).toBe(
      "enforcement",
    );
    expect(permitCategory("Parks Urban Forestry", "Final - UF", "Removal/Replant")).toBe("trees");
  });
});

describe("whose records these are", () => {
  it("reads the city limits: Portland's records cover Portland only", () => {
    expect(parseCityName(fixture("city"))).toBe("Portland");
    expect(isPortland(parseCityName(fixture("city")))).toBe(true);
    expect(
      isPortland(parseCityName({ features: [{ attributes: { CITYNAME: "Milwaukie" } }] })),
    ).toBe(false);
    expect(isPortland(parseCityName({ features: [] }))).toBe(false);
  });

  it("knows a condominium's common property from a house", () => {
    const [house] = parsePropertyRecords(fixture("taxlot"));
    if (house === undefined) throw new Error("Expected the test house's record");
    expect(isCondoCommon(house)).toBe(false);
    expect(
      isCondoCommon({
        ...house,
        legalDescription: "RIVERSTONE CONDOMINIUM, GENERAL COMMON ELEMENTS",
      }),
    ).toBe(true);
  });

  it("counts associations, banks and agencies as organizations", () => {
    expect(isCompanyName("RIVERSTONE CONDOMINIUM OWNERS' ASSN")).toBe(true);
    expect(isCompanyName("FEDERAL NATIONAL MORTGAGE ASSOCIATION")).toBe(true);
    expect(isCompanyName("HOUSING AUTHORITY OF PORTLAND")).toBe(true);
  });
});

describe("the street, assessments and mapped landslides", () => {
  it("reads the test house's street, and finds the house's own among several", () => {
    const segments = parseStreetSegments(fixture("streets"));
    expect(streetInFront(segments, "NE 36TH AVE")).toEqual({
      street: "NE 36TH AVE",
      condition: 43,
      surface: "AC/AC",
      maintainedBy: "PDXTRANS",
      inspected: 2020,
    });
    const two = parseStreetSegments({
      features: [
        { attributes: { Streetname: "NE KNOTT ST", SurfaceType: "AC" } },
        { attributes: { Streetname: "SE 132ND AVE", SurfaceType: "GRAVEL", MaintResp: "PRIVATE" } },
      ],
    });
    expect(streetInFront(two, "SE 132ND AVE")?.surface).toBe("GRAVEL");
    expect(streetInFront(two, null)?.street).toBe("NE KNOTT ST");
    expect(streetInFront([], "X")).toBeNull();
  });

  it("keeps waivers that may still bind, and the districts", () => {
    expect(parseWaivers(fixture("waivers"))).toEqual([]);
    expect(
      parseWaivers({
        features: [
          { attributes: { WaiverType: "STREET", WaiverStatus: "VALID", WaiverDocNo: "99137348" } },
          { attributes: { WaiverType: "STORM", WaiverStatus: "VOID" } },
        ],
      }),
    ).toEqual([{ type: "STREET", status: "VALID", recorded: null, document: "99137348" }]);
    expect(parseLids(fixture("lids"))).toEqual([]);
    expect(
      parseLids({
        features: [
          { attributes: { Name: "Errol Heights Street LID", LID_Status: "Pending Completion" } },
        ],
      }),
    ).toEqual([{ name: "Errol Heights Street LID", status: "Pending Completion" }]);
  });

  it("reads mapped landslide deposits", () => {
    expect(parseLandslideDeposits(fixture("deposits"))).toEqual([]);
    expect(
      parseLandslideDeposits({
        features: [{ attributes: { MOVE_CLASS: "Earth Flow", AGE: "Historic (<150yrs)" } }],
      }),
    ).toEqual([{ movement: "Earth Flow", age: "Historic (<150yrs)" }]);
  });
});

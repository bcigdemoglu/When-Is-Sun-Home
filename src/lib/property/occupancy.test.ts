import { describe, expect, it } from "vitest";
import { parseCountyRoll, shareAName, type CountyRoll } from "./county";
import { mailGoes, oneSlipApart, readOccupancy, type OccupancyRead } from "./occupancy";
import {
  mailToAskAbout,
  parseOtherHouses,
  parseRentalPermits,
  rentalPermitsUrl,
  sameMailUrl,
  type RentalPermit,
} from "./rentals";
import { parsePermits, parsePropertyRecords, type Permit, type PropertyRecord } from "./portland";

const TODAY = "2026-12-24";

/** The county's record of a made-up house, as the taxlot layer answers. */
function house(fields: Record<string, unknown> = {}): PropertyRecord {
  const [record] = parsePropertyRecords({
    features: [
      {
        attributes: {
          STATE_ID: "1N1E25DB  1900",
          SITEADDR: "2124 NE 36TH AVE ",
          SITECITY: "PORTLAND",
          SITEZIP: "97212",
          OWNER1: "DOE,PAT",
          OWNERADDR: "2124 NE 36TH AVE",
          OWNERCITY: "PORTLAND",
          OWNERSTATE: "OR",
          OWNERZIP: "97212-0000",
          SALEDATE: "06/15/2015",
          ...fields,
        },
      },
    ],
  });
  if (record === undefined) throw new Error("no record");
  return record;
}
const goes = (street: string, zip = "97212") => {
  const record = house({
    OWNERADDR: street,
    OWNERZIP: zip,
    OWNERCITY: zip === "98101" ? "SEATTLE" : "PORTLAND",
  });
  return mailGoes(record.ownerMail, record);
};

/** City records at the house: [kind, type, description, "YYYY-MM-DD"]. */
const records = (...rows: [string, string, string, string][]) =>
  parsePermits({
    features: rows.map(([PERMIT, TYPE, DESCRIPTION, day], i) => ({
      attributes: {
        APPLICATION: `case-${String(i)}`,
        PERMIT,
        TYPE,
        DESCRIPTION,
        CREATEDATE: Date.parse(`${day}T20:00:00Z`),
      },
    })),
  }).permits;

describe("where the tax bill goes", () => {
  it("knows the house through formatting, a missing unit and a typo", () => {
    for (const street of [
      "2124 NE 36TH AVE",
      "2124 ne 36th avenue",
      "2124 N.E. 36TH AVE.",
      "C/O 2124 NE 36TH AVE",
      "2124 NE 36TH AVE UNIT B",
      "2124 NE 36TH AVE #2",
      "2124 NE 36TH",
    ]) {
      expect(goes(street), street).toBe("here");
    }
  });

  it("knows another address, however alike", () => {
    expect(goes("2124 N 36TH AVE")).toBe("elsewhere");
    const vancouver = house({ OWNERCITY: "VANCOUVER", OWNERSTATE: "WA", OWNERZIP: "98660" });
    expect(mailGoes(vancouver.ownerMail, vancouver)).toBe("elsewhere");
    expect(goes("2126 NE 36TH AVE")).toBe("elsewhere");
    // One block over, in the same ZIP: another house, not a typo.
    expect(goes("2124 NE 35TH AVE")).toBe("elsewhere");
    expect(goes("2124 NE 36TH PL", "97213")).toBe("elsewhere");
    expect(goes("2124 SE MAIN ST")).toBe("elsewhere");
    expect(goes("100 EXAMPLE PLAZA STE 5", "98101")).toBe("elsewhere");
  });

  it("does not take a missing ZIP or town for another town", () => {
    for (const blank of [
      { SITEZIP: "", SITECITY: "" },
      { OWNERZIP: "", OWNERCITY: "" },
      // A neighbor's ZIP on the mail, the same town.
      { OWNERZIP: "97211" },
    ]) {
      const record = house(blank);
      expect(mailGoes(record.ownerMail, record), JSON.stringify(blank)).toBe("here");
    }
  });

  it("reads nothing into a PO box, a blank or another unit of the same house", () => {
    for (const street of ["PO BOX 123", "P.O. BOX 9", "P O BOX 77", "PMB 12 100 MAIN ST", ""]) {
      expect(goes(street), street).toBe("unclear");
    }
    const flat = house({ SITEADDR: "2124 NE 36TH AVE UNIT #A", OWNERADDR: "2124 NE 36TH AVE #C" });
    expect(mailGoes(flat.ownerMail, flat)).toBe("unclear");
  });

  it("forgives one slip of the pen, not two", () => {
    expect(oneSlipApart("NE ALAMEDA", "NE ALAMDEA")).toBe(true);
    expect(oneSlipApart("NE ALAMEDA", "NE ALMEDA")).toBe(true);
    expect(oneSlipApart("NE ALAMEDA", "NE ALMDA")).toBe(false);
  });
});

const ms = (day: string) => Date.parse(`${day}T08:00:00Z`);

/** A row of the county's roll for the made-up house. */
function roll(asOf: string, fields: Record<string, unknown> = {}): CountyRoll {
  const answer = parseCountyRoll({
    features: [
      {
        attributes: {
          PROPID: "R1",
          NAME: "DOE,PAT",
          NAME2: "",
          ADDR1: "2124 NE 36TH AVE",
          ADDR2: "",
          CITY: "PORTLAND",
          STATE: "OR",
          ZIP: "97212-0000",
          DEED_TYPE: "WD",
          INST_NUM: "2015063384",
          DEED_DATE: ms("2015-06-20"),
          SALE_DATE: ms("2015-06-15"),
          SALE_PRICE: 600000,
          EXEMPTION: " SA, SA",
          ETLRecordUpdateDtTm: ms(asOf),
          ...fields,
        },
      },
    ],
  });
  if (answer === null) throw new Error("no roll");
  return answer;
}
const NOW = "2026-12-18";
const THEN = "2025-08-01";

/** The county's roll agreeing with the city's record, unless a test hands in its own. */
const agreeing = (fields: Record<string, unknown>) => {
  const { OWNER1: NAME, OWNERADDR: ADDR1, OWNERZIP: ZIP } = fields;
  return roll(NOW, {
    ...(NAME === undefined ? {} : { NAME }),
    ...(ADDR1 === undefined ? {} : { ADDR1 }),
    ...(ZIP === undefined ? {} : { ZIP }),
  });
};
const read = (
  permits: readonly Permit[] = [],
  fields: Record<string, unknown> = {},
  now: CountyRoll | null = agreeing(fields),
  then: CountyRoll | null = null,
  rentals: RentalPermit[] = [],
): OccupancyRead =>
  readOccupancy({ record: house(fields), permits, now, then, rentals, today: TODAY });
const cityRecords = (answer: OccupancyRead) =>
  answer.owners.flatMap((span, i) =>
    span.evidence.flatMap((e) => (e.permit === null ? [] : [[e.date, e.says, e.source, i]])),
  );

describe("the county's roll", () => {
  it("reads the deed, and drops padding, typing errors and future dates", () => {
    expect(roll(NOW)).toMatchObject({
      owner: "DOE,PAT",
      deed: {
        code: "WD",
        instrument: "2015063384",
        recorded: "2015-06-20",
        sold: "2015-06-15",
        priceUsd: 600000,
      },
      exemptions: [],
      asOf: NOW,
    });
    expect(roll(NOW, { EXEMPTION: " SA, SA, 17, SA" }).exemptions).toEqual(["17"]);
    expect(roll(NOW, { DEED_DATE: ms("2922-01-01") }).deed.recorded).toBeNull();
    expect(roll(NOW, { DEED_DATE: ms("2005-06-20") }).deed.recorded).toBeNull();
    expect(roll(NOW, { SALE_PRICE: 0, SALE_DATE: null }).deed).toMatchObject({
      sold: null,
      priceUsd: null,
    });
    expect(roll(NOW, { ADDR1: "C/O PAT DOE", ADDR2: "1 FIRST ST" }).mail?.street).toBe(
      "1 FIRST ST",
    );
    expect(parseCountyRoll({ features: [] })).toBeNull();
    expect(() => parseCountyRoll({ error: { code: 400 } })).toThrow();
  });

  it("knows when two owners share a name, whatever the trust is called", () => {
    expect(shareAName("DOE,PAT", "DOE FAMILY TRUST")).toBe(true);
    expect(shareAName("DOE,PAT", "ROE FAMILY TRUST")).toBe(false);
    expect(shareAName("DOE LIVING TRUST", "ROE LIVING TRUST")).toBe(false);
  });
});

describe("who owned it, from when to when", () => {
  const sold = {
    INST_NUM: "2026050000",
    NAME: "ROE,SAM",
    DEED_DATE: ms("2026-06-05"),
    SALE_DATE: ms("2026-06-01"),
    SALE_PRICE: 700000,
  };

  it("names the owner before, once a newer deed is on record", () => {
    const { owners } = read([], { OWNER1: "ROE,SAM" }, roll(NOW, sold), roll(THEN));
    expect(owners.map((o) => [o.names, o.from, o.to, o.acquired, o.tie])).toEqual([
      ["ROE,SAM", "2026-06-01", null, "sale", null],
      ["DOE,PAT", "2015-06-15", "2026-06-01", "sale", null],
      [null, null, "2015-06-15", "unknown", null],
    ]);
    // The older copy says where the bill went while the owner before had the house.
    expect(owners[1]?.evidence.map((e) => [e.date, e.says])).toEqual([[THEN, "owner"]]);
  });

  it("gives the older bill to the owner it names, even when that copy lags the sale", () => {
    const july = {
      ...sold,
      DEED_DATE: ms("2025-07-20"),
      SALE_DATE: ms("2025-07-18"),
      INST_NUM: "2025050000",
    };
    const moved = roll(THEN, { ADDR1: "1 FIRST ST", ZIP: "97201" });
    const answer = read([], { OWNER1: "ROE,SAM" }, roll(NOW, july), moved);
    expect(answer.owners[0]?.evidence.map((e) => e.date)).toEqual([TODAY]);
    expect(answer.owners[1]?.evidence.map((e) => [e.date, e.says])).toEqual([[THEN, "not_owner"]]);
    expect(answer.now).toBe("likely_owner_occupied");
  });

  it("takes the owner and the bill from the county when the city's copy lags a sale", () => {
    const answer = read(
      [],
      {},
      roll(NOW, { ...sold, ADDR1: "1 FIRST ST", ZIP: "97201" }),
      roll(THEN),
    );
    expect(answer.owners.map((o) => o.names)).toEqual(["ROE,SAM", "DOE,PAT", null]);
    expect(answer.now).toBe("likely_not_owner_occupied");
  });

  it("does not start a new owner at a deed that names an heir, or one recorded again", () => {
    const heir = {
      INST_NUM: "2026050000",
      DEED_TYPE: "TOD",
      DEED_DATE: ms("2026-06-05"),
      SALE_DATE: null,
      SALE_PRICE: 0,
    };
    const since = (now: CountyRoll, then: CountyRoll | null) =>
      read([], { SALEDATE: "01/01/1900" }, now, then).owners.map((o) => [o.names, o.from]);
    const same = [
      ["DOE,PAT", "2015-06-15"],
      [null, null],
    ];
    expect(since(roll(NOW, heir), roll(THEN))).toEqual(same);
    expect(since(roll(NOW, { ...heir, DEED_TYPE: "WD" }), roll(THEN))).toEqual(same);
    expect(since(roll(NOW, heir), null)).toEqual([["DOE,PAT", null]]);
  });

  it("believes the recording date over a sale dated years before it", () => {
    const typo = { ...sold, SALE_DATE: ms("2022-06-01") };
    expect(read([], {}, roll(NOW, typo)).owners[0]?.from).toBe("2026-06-05");
  });

  it("tells a move into a trust from a sale", () => {
    const trust = {
      INST_NUM: "2026050000",
      NAME: "DOE FAMILY TRUST",
      DEED_TYPE: "BSD",
      DEED_DATE: ms("2026-06-05"),
      SALE_DATE: null,
      SALE_PRICE: 0,
    };
    const { owners } = read([], { OWNER1: "DOE FAMILY TRUST" }, roll(NOW, trust), roll(THEN));
    expect(owners[0]).toMatchObject({ acquired: "transfer", tie: "same_name", from: "2026-06-05" });
    // With no older copy to name anyone, it may be the same owner.
    const alone = read([], {}, roll(NOW, trust)).owners;
    expect(alone.map((o) => [o.names, o.tie])).toEqual([
      ["DOE FAMILY TRUST", null],
      [null, "maybe_same"],
    ]);
  });

  it("falls back on the city's last sale, or on nothing, without the county", () => {
    expect(read([], {}, null).owners.map((o) => [o.from, o.acquired])).toEqual([
      ["2015-06-15", "sale"],
      [null, "unknown"],
    ]);
    const bare = read([], { SALEDATE: "01/01/1900" }, null).owners;
    expect(bare.map((o) => [o.names, o.from])).toEqual([["DOE,PAT", null]]);
  });
});

describe("what the records say about who lived there", () => {
  it("reads the city's label, rental permits and complaints, each in its owner's time", () => {
    const answer = read(
      records(
        ["Nuisance", "Residential Rental", "TRASH AND DEBRIS", "2011-03-04"],
        ["Home Occupation Permit", "Short Term Rental", "2 BEDROOMS", "2018-05-01"],
        ["Noise Complaint", "Residential", "About 3 weeks ago tenant played music", "2009-07-01"],
        ["Housing", "General", "HOUSE VACANT FOR 2 YRS, CHIMNEY IS LEANING", "2013-01-10"],
        ["Code Compliance", "Zoning", "Renting out entire house on Airbnb", "2019-08-08"],
        [
          "Electrical Permit",
          "Residential 1 & 2 Family",
          "HOMEOWNER IS DOING THE WORK",
          "2016-02-02",
        ],
      ),
    );
    expect(cityRecords(answer)).toEqual([
      ["2019-08-08", "short_term_rental", "city_words", 0],
      ["2018-05-01", "short_term_rental", "rental_permit", 0],
      ["2016-02-02", "owner", "city_words", 0],
      ["2013-01-10", "vacant", "city_words", 1],
      ["2011-03-04", "rented", "city_label", 1],
      ["2009-07-01", "rented", "city_words", 1],
    ]);
  });

  it("reads the city's other labels, and an owner said to live elsewhere", () => {
    const says = (kind: string, type: string, text: string) =>
      cityRecords(read(records([kind, type, text, "2020-08-10"]))).map(([, what]) => what);
    expect(says("Nuisance", "Occupied Building", "TRASH")).toEqual(["occupied"]);
    expect(says("Housing", "Garbage Service", "NO SERVICE")).toEqual(["rented"]);
    expect(says("Nuisance", "Occupied Building", "THIS MAYBE A RENTAL").sort()).toEqual([
      "occupied",
      "rented",
    ]);
    expect(says("Housing", "General", "Owner lives in California")).toEqual(["not_owner"]);
    expect(says("Zoning", "Zoning", "Owner does not live on property")).toEqual([]);
    expect(says("Code Compliance", "Zoning", "Owner does not live on property")).toEqual([
      "not_owner",
    ]);
    expect(says("Housing", "General", "Owner lives in the basement")).toEqual(["owner"]);
    expect(says("Housing", "General", "HOUSE NOW VACANT")).toEqual(["vacant"]);
  });

  it("never turns a sentence it does not understand into a rental or an owner elsewhere", () => {
    const says = (text: string, type = "General", kind = "Housing") =>
      cityRecords(read(records([kind, type, text, "2020-08-10"]))).map(([, what]) => what);
    for (const text of [
      "Owner lives in the main unit with 12 cats",
      "Owner lives in the back unit",
      "Owner lives in ADU behind house",
      "Owner lives in one side of the duplex",
      "Owner lives in RV on the property",
      "Owner lives in unsanitary conditions",
      "Owner lives out of his truck in the driveway",
      "Owner does not live in the basement",
      "Owner doesn't occupy the ADU",
      "Vehicle owner does not live here",
      "Dog owner lives in blue house next door",
      "Previous owner lives in Arizona",
      "This isn't a rental",
      "This is no longer a rental",
      "This may not be a rental",
      "Not used as a rental",
      "House was never a rental",
      "Unknown if this is a rental",
      "Not a rental property",
      "House is not being rented",
      "No tenants",
      "A rental dumpster in the street",
      "a rental trailer parked in ROW",
      "Dumpster rental with debris on street",
      "Equipment rental has been left in yard",
      "House next door is a rental",
      "Owner/tenant taking pallets apart",
      "Abandoned structure behind garage",
      "Vacant house next door",
      "Van owner doesn't live here",
      "Tree owner lives in Seattle",
      "Ex-owner lives in Texas",
      "The adjacent lot's owner lives in California",
      "Owner does not live in the house, lives in the ADU",
      "Owner does not live there but in the basement",
      "Owner lives in his house in Seattle",
      "Owner lives in house across street",
      "Owner lives in Washington Park area",
      "Plans to rent it out",
      "Wants to rent out basement",
      "Converting garage to be a rental",
      "Intends for ADU to be a rental",
      "House across the street is a rental",
      "Complainant is a tenant at 2130",
      "Owner is landlord of another property",
      "Truck being rented",
      "Trailer is rented",
      "Storage pod rental is blocking the street",
      "A rental storage container in driveway",
      "porta-potty rental is in ROW",
      "Owner denies having tenants",
      "Not sure whether the house is rented",
      "Is this a rental?",
      "Tenants moved out last year",
      "House is for sale, formerly a rental",
      "Doesn't have any tenants",
      "Do not have tenants",
      "Not occupied by tenants",
      "Do not think it is a rental",
      "Owner will rent it out",
      "Remodeling house to rent it out",
      "Will be a rental",
      "Owner may rent the basement",
      "Tenants have not lived here since 2019",
      "Tenants evicted",
      "House behind is a rental",
      "Rental property to the north",
      "Complainant rents the house behind",
      "Owner doesn't live here full time",
      "Owner lives in Seattle half the year",
      "Bike rental",
      "Lawnmower is rented",
      "Rent to own sign",
    ]) {
      expect(says(text), text).toEqual([]);
    }
    for (const text of [
      "Owner lives in this house with 12 cats",
      "Owner lives in the main house",
    ]) {
      expect(says(text), text).toEqual(["owner"]);
    }
    for (const text of [
      "Owner lives in Seattle",
      "Owner lives out of town",
      "Owner lives elsewhere",
    ]) {
      expect(says(text), text).toEqual(["not_owner"]);
    }
    for (const text of [
      "House is a rental with no heat",
      "Tenant says no heat",
      "It is being rented",
      "No hot water in rental house",
      "Not safe for tenants",
      "Yard used by tenants for dumping",
      "Is there no heat? Tenants say so",
      "Owner will not fix leak, tenants have no heat",
      "Unsafe wiring, tenants are being evicted",
      "House used to rent to students",
    ]) {
      expect(says(text), text).toEqual(["rented"]);
    }
  });

  it("ends a denial where the next statement begins", () => {
    const says = (text: string) =>
      cityRecords(read(records(["Housing", "General", text, "2020-08-10"]))).map(
        ([, what]) => what,
      );
    expect(says("BEDROOM, NO EGRESS AND IS BEING RENTED")).toEqual(["part_rented"]);
    expect(says("Basement conversion without permit and renting it out")).toEqual(["part_rented"]);
    expect(says("For the past 45 days renters have occupied the residence")).toEqual(["rented"]);
  });

  it("lets a case's own words overrule its label", () => {
    const says = (type: string, text: string) =>
      cityRecords(read(records(["Housing", type, text, "2020-08-10"]))).map(([, what]) => what);
    for (const text of [
      "",
      "NO GARBAGE SERVICE FOR RENTAL HOUSE",
      "No garbage service for tenants",
      "NO SERVICE AT RENTAL PROPERTY",
    ]) {
      expect(says("Garbage Service", text), text).toEqual(["rented"]);
    }
    expect(says("Garbage Service", "Roofing damaged, scaffolding there for 2 years")).toEqual([]);
    expect(says("Garbage Service", "OWNER OCCUPIED - NO GARBAGE SERVICE")).toEqual(["owner"]);
    expect(says("Garbage Service", "NOT A RENTAL, NO GARBAGE SERVICE")).toEqual([]);
    for (const type of ["Garbage Service", "Residential Rental"]) {
      expect(says(type, "RENTING BASEMENT W/O EGRESS"), type).toEqual(["part_rented"]);
    }
  });

  it("reads rooms let by an owner as that, and a denial as nothing", () => {
    const says = (...rows: [string, string, string, string][]) =>
      cityRecords(read(records(...rows))).map(([, what]) => what);
    const day = "2020-08-10";
    expect(
      says(["Housing", "General", "Owner-occupied house with rental bedrooms", day]).sort(),
    ).toEqual(["owner", "part_rented"]);
    expect(says(["Housing", "General", "BASEMENT BEING RENTED AS APT", day])).toEqual([
      "part_rented",
    ]);
    for (const text of [
      "NOT OWNER OCCUPIED",
      "Non-owner occupied",
      "This is not a vacant house",
      "This is not a rental",
      "Left by a rental truck",
    ]) {
      expect(says(["Housing", "General", text, day]), text).toEqual([]);
    }
  });

  it("does not take a shop's tenant or a vacant lot for the house's", () => {
    const answer = read(
      records(
        ["Commercial Building Permit", "Business", "TENANT IMPROVEMENT", "2012-01-01"],
        ["Nuisance", "Grass and Weeds", "VACANT LOT AT THE CORNER HAS TALL GRASS", "2007-01-01"],
        ["Plumbing Permit", "Residential 1 & 2 Family", "REPLACE WATER HEATER", "2014-01-01"],
      ),
    );
    expect(cityRecords(answer)).toEqual([]);
  });

  it("weighs the bill, the exemption and the city's recent records, and says when they disagree", () => {
    const away = { OWNERADDR: "1 FIRST ST", OWNERZIP: "97201" };
    const box = { OWNERADDR: "PO BOX 1" };
    const rental = records(["Nuisance", "Residential Rental", "", "2025-06-01"]);
    expect(read().now).toBe("likely_owner_occupied");
    expect(read([], away).now).toBe("likely_not_owner_occupied");
    expect(read(rental).now).toBe("mixed");
    expect(read(rental, away).now).toBe("likely_not_owner_occupied");
    expect(read([], box).now).toBe("unknown");
    expect(read(rental, box).now).toBe("likely_not_owner_occupied");
    // An exemption that requires the owner to live there speaks for itself.
    expect(read([], {}, roll(NOW, { ADDR1: "PO BOX 1", EXEMPTION: "18" })).now).toBe(
      "likely_owner_occupied",
    );
    // "Owner Occupied" is what an inspector picks for any lived-in house: shown, never counted.
    const label = records(["Nuisance", "Owner Occupied", "", "2025-06-01"]);
    expect(read(label, box).now).toBe("unknown");
    expect(cityRecords(read(label, box))).toHaveLength(1);
    // Old, or an earlier owner's: it does not speak for today.
    expect(read(records(["Nuisance", "Residential Rental", "", "2019-06-01"])).now).toBe(
      "likely_owner_occupied",
    );
    expect(read(rental, { SALEDATE: "01/01/2026" }, null).now).toBe("likely_owner_occupied");
    // Rooms for short stays need a resident, who may be the owner.
    expect(
      read(records(["Home Occupation Permit", "Short Term Rental", "", "2025-06-01"])).now,
    ).toBe("likely_owner_occupied");
    // A company cannot live in a house, so its mail coming there says nothing.
    expect(read([], { OWNER1: "EXAMPLE HOLDINGS LLC" }).now).toBe("unknown");
  });
});

describe("the city's other layers", () => {
  const attributes = (id: string, from: string, until: string | null) => ({
    attributes: {
      ApplicationID: id,
      PermitStatus: "Active",
      CreateDate: ms(from),
      ExpirationDate: until === null ? null : ms(until),
      PortlandMapsLink: "",
    },
  });

  it("lists the short-term-rental permits proper, newest first, in their owner's time", () => {
    const rentals = parseRentalPermits({
      features: [
        attributes("24ASTR-APP-00074", "2024-04-17", null),
        attributes("24ASTR-PER-00074", "2024-04-18", "2026-04-18"),
        attributes("26ASTR-PER-00011", "2026-04-20", "2028-04-20"),
        attributes("17-118035-000-00-HO", "2017-02-08", null),
      ],
    });
    expect(rentals.map(({ id, from, until }) => [id, from, until])).toEqual([
      ["26ASTR-PER-00011", "2026-04-20", "2028-04-20"],
      ["24ASTR-PER-00074", "2024-04-18", "2026-04-18"],
    ]);
    const answer = read([], {}, roll(NOW), null, rentals);
    expect(answer.owners[0]?.evidence.filter((e) => e.rental !== null)).toHaveLength(2);
    // Someone must live there, but a tenant may: it does not settle whether the owner does.
    expect(answer.now).toBe("likely_owner_occupied");
    expect(read([], {}, roll(NOW, { ADDR1: "PO BOX 1" }), null, rentals).now).toBe("unknown");
  });

  it("counts the other houses whose tax bill goes to the same address, not this one", () => {
    expect(parseOtherHouses({ count: 7 })).toBe(6);
    expect(parseOtherHouses({ count: 0 })).toBe(0);
    expect(() => parseOtherHouses({ error: { code: 400 } })).toThrow();
    const mail = mailToAskAbout(house({ OWNERADDR: "1 O'NEIL ST", OWNERZIP: "97201-1234" }));
    expect(mailToAskAbout(house({ OWNERZIP: "" }))).toBeNull();
    const where = new URL(mail === null ? "" : sameMailUrl(mail)).searchParams.get("where");
    expect(where).toContain("OWNERADDR='1 O''NEIL ST' AND OWNERZIP LIKE '97201%'");
    expect(new URL(rentalPermitsUrl("1 O'NEIL ST ")).searchParams.get("where")).toBe(
      "Address = '1 O''NEIL ST'",
    );
  });
});

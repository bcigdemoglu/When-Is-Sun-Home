import { describe, expect, it } from "vitest";
import { parseCountyRoll, shareAName, type CountyRoll } from "./county";
import { mailGoes, oneSlipApart, readOccupancy, type OccupancyRead } from "./occupancy";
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
  const record = house({ OWNERADDR: street, OWNERZIP: zip });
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
    expect(goes("2126 NE 36TH AVE")).toBe("elsewhere");
    // One block over, in the same ZIP: another house, not a typo.
    expect(goes("2124 NE 35TH AVE")).toBe("elsewhere");
    expect(goes("2124 NE 36TH PL", "97213")).toBe("elsewhere");
    expect(goes("2124 SE MAIN ST")).toBe("elsewhere");
    expect(goes("100 EXAMPLE PLAZA STE 5", "98101")).toBe("elsewhere");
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

const read = (
  permits: readonly Permit[] = [],
  fields: Record<string, unknown> = {},
  now: CountyRoll | null = roll(NOW),
  then: CountyRoll | null = null,
): OccupancyRead => readOccupancy({ record: house(fields), permits, now, then, today: TODAY });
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
    expect(owners[1]?.lived).toBe("likely_owner_occupied");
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
      ["DOE,PAT", null],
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
    expect(answer.owners.map((o) => o.lived)).toEqual([
      "likely_owner_occupied",
      // Everyone before may be several owners: listed, not judged.
      "unknown",
    ]);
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
    expect(read([], box, roll(NOW, { EXEMPTION: "18" })).now).toBe("likely_owner_occupied");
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

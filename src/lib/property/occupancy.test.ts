import { describe, expect, it } from "vitest";
import { mailGoes, oneSlipApart, readOccupancy } from "./occupancy";
import { parsePermits, parsePropertyRecords, type PropertyRecord } from "./portland";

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

describe("what the city's records say about who lived there", () => {
  it("reads the city's label, rental permits and complaints, each at its date and owner", () => {
    const { evidence } = readOccupancy(
      house(),
      records(
        ["Nuisance", "Residential Rental", "TRASH AND DEBRIS", "2011-03-04"],
        ["Home Occupation Permit", "Short Term Rental", "2 BEDROOMS", "2018-05-01"],
        [
          "Noise Complaint",
          "Residential",
          "About 3 weeks ago tenant began playing music",
          "2009-07-01",
        ],
        ["Housing", "General", "HOUSE VACANT FOR 2 YRS, CHIMNEY IS LEANING", "2013-01-10"],
        ["Code Compliance", "Zoning", "Renting out entire house on Airbnb", "2019-08-08"],
        [
          "Electrical Permit",
          "Residential 1 & 2 Family",
          "HOMEOWNER IS DOING THE WORK",
          "2016-02-02",
        ],
      ),
      TODAY,
    );
    expect(evidence.map((e) => [e.date, e.says, e.source, e.under])).toEqual([
      ["2019-08-08", "short_term_rental", "city_words", "current"],
      ["2018-05-01", "short_term_rental", "rental_permit", "current"],
      ["2016-02-02", "owner", "city_words", "current"],
      ["2013-01-10", "vacant", "city_words", "earlier"],
      ["2011-03-04", "rented", "city_label", "earlier"],
      ["2009-07-01", "rented", "city_words", "earlier"],
    ]);
  });

  it("does not take a shop's tenant or a vacant lot for the house's", () => {
    const { evidence } = readOccupancy(
      house({ SALEDATE: "01/01/1900" }),
      records(
        ["Commercial Building Permit", "Business", "TENANT IMPROVEMENT", "2012-01-01"],
        ["Nuisance", "Grass and Weeds", "VACANT LOT AT THE CORNER HAS TALL GRASS", "2007-01-01"],
        ["Plumbing Permit", "Residential 1 & 2 Family", "REPLACE WATER HEATER", "2014-01-01"],
      ),
      TODAY,
    );
    expect(evidence).toEqual([]);
  });

  it("puts the bill and the city's recent records together, and says when they disagree", () => {
    const now = (fields: Record<string, unknown>, ...rows: [string, string, string, string][]) =>
      readOccupancy(house(fields), records(...rows), TODAY).now;
    const away = { OWNERADDR: "1 FIRST ST", OWNERZIP: "97201" };
    const rental: [string, string, string, string] = [
      "Nuisance",
      "Residential Rental",
      "",
      "2025-06-01",
    ];
    expect(now({})).toBe("likely_owner_occupied");
    expect(now(away)).toBe("likely_not_owner_occupied");
    expect(now({}, rental)).toBe("mixed");
    expect(now(away, rental)).toBe("likely_not_owner_occupied");
    expect(now({ OWNERADDR: "PO BOX 1" })).toBe("unknown");
    expect(now({ OWNERADDR: "PO BOX 1" }, rental)).toBe("likely_not_owner_occupied");
    // Old, or an earlier owner's: it does not speak for today.
    expect(now({}, ["Nuisance", "Residential Rental", "", "2019-06-01"])).toBe(
      "likely_owner_occupied",
    );
    expect(now({ SALEDATE: "01/01/2026" }, rental)).toBe("likely_owner_occupied");
    // Rooms for short stays need a resident, who may be the owner.
    expect(now({}, ["Home Occupation Permit", "Short Term Rental", "", "2025-06-01"])).toBe(
      "likely_owner_occupied",
    );
    // A company cannot live in a house, so its mail coming there says nothing.
    expect(now({ OWNER1: "EXAMPLE HOLDINGS LLC" })).toBe("unknown");
  });
});

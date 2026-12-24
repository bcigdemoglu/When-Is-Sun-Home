/**
 * Records the Property section's answers at the test house (2124 NE 36th
 * Ave, Portland) into `tests/e2e/fixtures/property/`, for the unit and
 * browser tests:
 *
 *   pnpm exec tsx scripts/property-fixtures.ts
 *
 * The answers are kept as the city gives them, except the owner of record:
 * a real person's name has no place in the repository, so it is replaced by
 * a made-up company name (which also lets the tests see a company owner).
 */
import fs from "node:fs";
import path from "node:path";
import { countyRollThenUrl, countyRollUrl } from "../src/lib/property/county";
import { rentalPermitsUrl } from "../src/lib/property/rentals";
import {
  buildingsUrl,
  cityLimitsUrl,
  floodUrl,
  landslideDepositsUrl,
  landslideUrl,
  lidsUrl,
  liquefactionUrl,
  neighborhoodNameUrl,
  pavementUrl,
  permitsUrl,
  propertyTaxlotUrl,
  schoolsUrl,
  waiversUrl,
  wildfireUrl,
  zoningUrl,
} from "../src/lib/property/portland";

const HOUSE = { lat: 45.5382208, lng: -122.6257477 };
const OUT = path.join(__dirname, "..", "tests", "e2e", "fixtures", "property");
const MADE_UP_OWNER = "EXAMPLE HOLDINGS LLC";
/** The house's property id, in the county's roll. */
const HOUSE_ID = "R291657";
const MADE_UP_ROLL = {
  NAME: MADE_UP_OWNER,
  NAME2: "",
  ADDR1: "100 EXAMPLE PLAZA STE 5",
  ADDR2: "",
  CITY: "SEATTLE",
  STATE: "WA",
  ZIP: "98101",
};
const MADE_UP_MAIL = {
  OWNERADDR: "100 EXAMPLE PLAZA STE 5",
  OWNERCITY: "SEATTLE",
  OWNERSTATE: "WA",
  OWNERZIP: "98101",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** ArcGIS features, each with its attributes (checked in place: they are edited, then saved). */
function isFeatureList(value: unknown): value is { attributes: Record<string, unknown> }[] {
  return (
    Array.isArray(value) &&
    value.every((feature) => isRecord(feature) && isRecord(feature["attributes"]))
  );
}

async function get(url: string): Promise<Record<string, unknown>> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  const answer: unknown = await response.json();
  if (!isRecord(answer)) throw new Error(`Not a JSON object for ${url}`);
  if (Boolean(answer["error"])) {
    throw new Error(`${JSON.stringify(answer["error"])} for ${url}`);
  }
  return answer;
}

function save(name: string, answer: unknown) {
  fs.writeFileSync(path.join(OUT, `${name}.json`), `${JSON.stringify(answer, null, 1)}\n`);
  console.log(`wrote ${name}.json`);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const taxlot = await get(propertyTaxlotUrl(HOUSE));
  const features = taxlot["features"] ?? [];
  if (!isFeatureList(features)) throw new Error("The taxlot answer has no features");
  for (const { attributes } of features) {
    attributes["OWNER1"] = MADE_UP_OWNER;
    attributes["OWNER2"] = null;
    attributes["OWNER3"] = null;
    Object.assign(attributes, MADE_UP_MAIL);
  }
  save("taxlot", taxlot);
  const stateIdValue = features[0]?.attributes["STATE_ID"];
  const stateId =
    typeof stateIdValue === "string" || typeof stateIdValue === "number"
      ? String(stateIdValue)
      : "";
  for (const [name, url] of [
    ["county", countyRollUrl(HOUSE_ID)],
    ["county-then", countyRollThenUrl(HOUSE_ID)],
  ] as const) {
    const roll = await get(url);
    if (!isFeatureList(roll["features"])) throw new Error("The county's answer has no features");
    for (const { attributes } of roll["features"]) Object.assign(attributes, MADE_UP_ROLL);
    save(name, roll);
  }
  save("rentals", await get(rentalPermitsUrl("2124 NE 36TH AVE")));
  // The made-up owner's other houses are made up too.
  save("other-houses", { count: 4 });
  save("buildings", await get(buildingsUrl(stateId)));
  save("permits", await get(permitsUrl(stateId)));
  save("zoning", await get(zoningUrl(HOUSE)));
  save("flood", await get(floodUrl(HOUSE)));
  save("landslide", await get(landslideUrl(HOUSE)));
  save("liquefaction", await get(liquefactionUrl(HOUSE)));
  save("wildfire", await get(wildfireUrl(HOUSE)));
  save("schools", await get(schoolsUrl(HOUSE)));
  save("neighborhood", await get(neighborhoodNameUrl(HOUSE)));
  save("city", await get(cityLimitsUrl(HOUSE)));
  save("deposits", await get(landslideDepositsUrl(HOUSE)));
  save("waivers", await get(waiversUrl(HOUSE)));
  save("lids", await get(lidsUrl(HOUSE)));
  save("streets", await get(pavementUrl(HOUSE)));
}

void main();

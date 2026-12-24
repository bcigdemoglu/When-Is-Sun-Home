/**
 * The sacred places say nothing about a house: nothing that describes one
 * (the report, the property records, a link, a share picture) may read them.
 */
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../..");
const ALLOWED = [
  "app/sacred-places.json/route.ts",
  "app/sacred-places.md/route.ts",
  "components/controls/ViewpointControls.tsx",
  "components/map/SacredPlacesLayer.tsx",
  "lib/report/guide.ts",
];

it("only the layer, its switch, its own document and the guide read them", () => {
  const readers = fs
    .readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.|^lib\/sacredPlaces\//.test(file))
    .filter((file) => fs.readFileSync(path.join(SRC, file), "utf8").includes("sacredPlaces/"));
  expect(readers.sort()).toEqual(ALLOWED);
});

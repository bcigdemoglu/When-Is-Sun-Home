# Project Commands

Always use `pnpm` for all commands. Never use `npm`, `yarn`, or `npx`.

- **Dev server:** `pnpm dev`
- **Build:** `pnpm build`
- **All checks (lint + typecheck + unit tests):** `pnpm check`
- **Test:** `pnpm test`
- **Playwright tests:** `pnpm test:playwright`
- **Lint:** `pnpm lint`
- **Typecheck:** `pnpm typecheck`
- **Format:** `pnpm format`
- **Fetch test fixtures:** `pnpm fetch-fixture`

# Architecture notes

- `src/lib/types.ts` is the contract between layers; read it first.
- All dates and times are wall-clock values in the pinned place's time zone, never the browser's.
- The engine (`src/lib/solar`, `horizon`, `terrain`, `analysis`) is pure TypeScript: no React, DOM or network.
- Colours come from the design tokens in `src/app/globals.css`; do not use raw hex or palette utilities in components.
- Building data comes from OpenFreeMap vector tiles (Overpass is only a fallback and is blocked from most cloud hosts). Browser tests mock all map data with `tests/e2e/helpers/mockMapData.ts`.
- The map draws the buildings in view natively from the same tiles (a MapLibre `vector` source, `sun-city` in `SunMap.tsx`; MapLibre loads and drops tiles as the map moves). The analysed collection around the pin is only drawn for what is per building: the highlighted blocker and pin building, and the shadows. Rules shared by both live in `src/components/map/mapData.ts`; the tile address comes from `loadTileTemplate()` for both, so they read the same weekly build.
- The Satellite view draws USGS aerial photos under the shadows in place of the drawn buildings: two keyless raster sources (a cached base plus the slow, sharp detail), United States only, all rules in `src/components/map/imagery.ts`. The choice lives in the `mapUi` store and localStorage, never in the URL or the settings store. Do not use Esri / arcgisonline hosts (their terms need an account).
- Regional aerial photos (`REGIONAL_IMAGERY` in `imagery.ts`; so far the City of Portland's) are drawn over the two USGS layers in Satellite. Where a region's coverage table says everything in view is covered, the USGS detail is not requested. A new city is one registry entry plus its coverage table from `node scripts/imagery-coverage.mjs`. Both the USGS detail and the regional tiles go through our own loaders (`usgs-detail://`, `regional-photo://`): MapLibre never retries a tile, and one that failed stays blurry until the map moves.
- The Trees layer (the `trees` setting, `tr=1` in links, off by default) draws Oregon DOGAMI lidar canopy heights as a picture only: trees are NEVER part of a sun-hours number. Rules in `src/components/map/trees.ts`, pixel work (classes, cutting the building footprints out, specks, colours from the `--tree-*` tokens) in `treeRaster.ts`, run in a worker by `treeTiles.ts` under the `tree-heights://` scheme; Oregon only (`TREES_BOUNDS`), and no request while the switch is off.
- The report's Trees tab (`TreesCard.tsx`, data in `useTreeReport.ts` / `treesModel.ts`, pure rules in `src/lib/trees/` and `canopySummary.ts`) shows four separate parts — in front (on the street), backyard, this block, the area — from the City of Portland's www.portlandmaps.com open data (street trees, heritage trees, neighborhoods, taxlots) and the DOGAMI canopy heights cut by the same building tiles as the Trees layer (`canopyWindow.ts`, measured in the tree worker). At runtime only those two hosts (plus the OpenFreeMap building tiles the app already reads), never Esri; taxlots are asked for `SITEADDR,A_T_SQFT` and geometry only, never owner or sale fields; nothing is fetched until the section is scrolled to; trees are NEVER part of a sun-hours number. Native/nuisance and genus→family come from the checked-in `speciesTable.ts` (`node scripts/street-tree-species.mjs`).
- The report's Property tab (`PropertyCard.tsx`, data in `useProperty.ts`, words in `propertyText.ts`, pure rules in `src/lib/property/`) shows what the City of Portland and the county have on file for the house — buyer signals, the last sale, three years of county value, the owner of record, every permit and code case (`BDS_Permit` layer 22, by the lot's state id), the major systems' last permits, zoning, hazards, schools — plus links out to Zillow (an address search) and the property's PortlandMaps page. Keyless www.portlandmaps.com ArcGIS services only (the city's `/api/` needs a key we do not have), its own two-at-a-time queue (`createCityFetcher` in `cityFetch.ts`; the Trees tab has another), nothing fetched until the section reaches the middle of the screen. City of Portland only, decided by the city-limits layer (the box around Portland holds suburbs whose lots are in the county layer but whose permits, zoning and streets are not). A condominium's county record is its common property, not a unit: say so rather than show the association as the owner. PRIVACY: the owner's NAME is shown; the owner's mailing address (OWNERADDR/CITY/STATE/ZIP) is never requested (`PROPERTY_TAXLOT_FIELDS` is the whole list), nor are staff or applicant fields (FOLDERUSER, CUSTOMER); links, emails and phone numbers are cut from the city's free text (`cityText`). Signals state what the record shows with a date and never a verdict: no permit on file is not proof that no work was done. Fixtures: `pnpm exec tsx scripts/property-fixtures.ts` (the owner is replaced by a made-up company).
- A listing link (Zillow, Redfin, Realtor.com, Trulia) pasted into the search is only READ: `src/lib/geocode/listingLink.ts` takes the address out of its text, `listingLookup.ts` geocodes it, and `listingMatch.ts` decides whether a result is clearly that house (then it opens without a tap; otherwise the list). Never request anything from a listing site, from the browser or the server.
- Git hooks: pre-commit runs `pnpm build`, pre-push runs `pnpm check`. Never bypass them with `--no-verify`; every push is deployed.
- `/dev/*` pages are development-only harnesses (404 in production).

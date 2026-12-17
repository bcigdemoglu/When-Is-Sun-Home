"use client";

import { Fragment, useId, useState, type ReactNode } from "react";

import { useNow } from "@/hooks/useNow";

import {
  isApplication,
  isCompanyName,
  isCondoCommon,
  isExpiredWork,
  isOpen,
  isPortland,
  permitDate,
  PORTLAND_TIME_ZONE,
  portlandMapsPropertyUrl,
  streetInFront,
  zillowUrl,
  type Building,
  type Permit,
} from "@/lib/property/portland";
import { change, pricePerSqFt, propertySignals, systemHistory } from "@/lib/property/signals";
import { parseStreetAddress, titleCase } from "@/lib/trees/portland";
import type { Place } from "@/lib/types";

import { formatCount } from "./format";
import { SectionTitle, SkeletonText } from "./parts";
import {
  NOT_A_REPORT,
  OUTSIDE_PORTLAND_TEXT,
  SYSTEM_LABELS,
  SYSTEM_NONE,
  VALUE_NOTE,
  assessmentsText,
  cityText,
  clip,
  depositsText,
  floodText,
  formatAge,
  formatChange,
  formatFullDate,
  formatMonthYear,
  formatUsd,
  liquefactionText,
  permitLabel,
  recordAddress,
  recordFullAddress,
  signalText,
  statusLabel,
  streetText,
} from "./propertyText";
import { REPORT_SECTION_IDS } from "./sections";
import { Failed, Figures, Loaded, Part, Waiting, useOpened } from "./sectionParts";
import type { Loadable } from "./treesModel";
import { useProperty, type PropertyData, type PropertyLot } from "./useProperty";

/** Work records listed before "Show all". */
const WORK_SHOWN = 6;

const LINK =
  "rounded-sm text-ink-2 underline decoration-line underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent";

interface PropertyCardProps {
  place: Place;
}

/**
 * What the City of Portland and the county have on file for a pinned
 * address — the sale, the values, the owner of record, every permit and code
 * case, the major systems, the ground — read as a buyer would want it: the
 * record, not the listing. With links out to the listing site and the
 * property's PortlandMaps page. Nothing here is part of the sun hours.
 */
export function PropertyCard({ place }: PropertyCardProps) {
  const headingId = useId();
  const placeKey = `${place.lat.toFixed(5)},${place.lng.toFixed(5)}`;
  const { ref, opened } = useOpened(placeKey);
  const data = useProperty(place, opened);
  const today = useNow(PORTLAND_TIME_ZONE)?.date ?? null;
  const lot = data.lot.state === "ready" ? data.lot.value : null;
  const record = lot?.record ?? null;

  const zillow = zillowUrl(
    record ? recordFullAddress(record) : parseStreetAddress(place.name) ? (place.name ?? "") : "",
  );
  const portlandMaps = portlandMapsPropertyUrl(record?.propertyId ?? null);
  // The records are the City of Portland's own: its suburbs are not in them.
  const cityName = data.city.state === "ready" ? data.city.value : undefined;
  const covered = cityName !== undefined && isPortland(cityName);
  const outside = cityName !== undefined && !covered ? (cityName ?? "This spot") : null;

  return (
    <section
      ref={ref}
      id={REPORT_SECTION_IDS.property}
      aria-labelledby={headingId}
      className="report-section rounded-[20px] border border-line bg-surface p-4"
    >
      <SectionTitle id={REPORT_SECTION_IDS.property} headingId={headingId} title="Property" />
      <p className="mt-1 text-[15px]/[22px] text-ink-2">
        {!data.inCity
          ? OUTSIDE_PORTLAND_TEXT
          : outside !== null
            ? `${outside} is outside the City of Portland. ${OUTSIDE_PORTLAND_TEXT}`
            : "What the city and county have on file, not what the listing says."}
      </p>
      <OutLinks zillow={zillow} portlandMaps={portlandMaps} />
      {data.inCity && data.city.state === "loading" && (
        <div className="mt-4">
          <Waiting />
        </div>
      )}
      {data.inCity && data.city.state === "error" && (
        <div className="mt-4">
          <Failed what="the city's records" onRetry={data.retry} />
        </div>
      )}
      {covered && (
        <>
          {record && (
            <p className="mt-2 text-xs/4 text-ink-3">
              {recordAddress(record)} · Lot {record.stateId.replace(/\s+/g, " ")}
              {record.propertyId ? ` · ${record.propertyId}` : ""}
              {record.legalDescription ? ` · ${titleCase(record.legalDescription)}` : ""}
            </p>
          )}
          <GlancePart data={data} />
          <AskPart data={data} today={today} />
          <WorkPart data={data} />
          <CasesPart data={data} />
          <ComparePart data={data} />
          <SystemsPart data={data} today={today} />
          <GroundPart data={data} />
        </>
      )}
      <p className="mt-3 border-t border-line pt-3 text-xs/4 text-ink-3">
        {NOT_A_REPORT} Not part of the sun hours.
        {covered && (
          <>
            {" "}
            Sources: Multnomah County assessment and Metro RLIS taxlots, City of Portland building
            permits and cases (BDS), building footprints, zoning, natural-hazard maps (FEMA, DOGAMI)
            and school attendance areas, all via{" "}
            <a
              href="https://www.portlandmaps.com"
              target="_blank"
              rel="noopener noreferrer"
              className={LINK}
            >
              PortlandMaps
            </a>
            .
          </>
        )}
      </p>
    </section>
  );
}

// ─── Links out ─────────────────────────────────────────────────────────────

function OutLinks({
  zillow,
  portlandMaps,
}: {
  zillow: string | null;
  portlandMaps: string | null;
}) {
  if (!zillow && !portlandMaps) return null;
  const button =
    "inline-flex min-h-11 items-center gap-1 rounded-full border border-line bg-surface-2 px-4 text-sm font-medium text-ink hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent";
  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-2">
        {zillow && (
          <a href={zillow} target="_blank" rel="noopener noreferrer" className={button}>
            Open on Zillow <span aria-hidden="true">↗</span>
          </a>
        )}
        {portlandMaps && (
          <a href={portlandMaps} target="_blank" rel="noopener noreferrer" className={button}>
            Open on PortlandMaps <span aria-hidden="true">↗</span>
          </a>
        )}
      </div>
      {zillow && (
        <p className="mt-1 text-xs/4 text-ink-3">
          Back from a listing on Zillow, Redfin or Realtor.com? Paste its link into the search to
          open the house here.
        </p>
      )}
    </div>
  );
}

// ─── Worth asking about ────────────────────────────────────────────────────

function AskPart({ data, today }: { data: PropertyData; today: string | null }) {
  const { lot, permits, liquefaction } = data;
  return (
    <Part title="Worth asking about" caption="What the record shows, and the question it raises">
      <Loaded value={lot} what="the county's record" onRetry={data.retry}>
        {(found) =>
          !found ? (
            <p className="text-[15px]/[22px] text-ink-2">
              No tax lot found at this spot. Try moving the pin onto the house itself.
            </p>
          ) : (
            <Loaded value={permits} what="the permits" onRetry={data.retry}>
              {({ permits: list }) => {
                if (!today) return <Waiting />;
                const signals = propertySignals({
                  record: found.record,
                  permits: list,
                  liquefactionHigh: liquefaction.state === "ready" && liquefaction.value === "high",
                  today,
                  waivers: readyOr(data.waivers, null),
                  lids: readyOr(data.lids, null),
                  street: streetInFront(
                    readyOr(data.streets, []),
                    found.record.address?.street ?? null,
                  ),
                  deposits: readyOr(data.deposits, null),
                });
                if (signals.length === 0) {
                  return (
                    <p className="text-[15px]/[22px] text-ink-2">
                      Nothing in the record stands out. That is not an inspection.
                    </p>
                  );
                }
                return (
                  <ul className="flex flex-col gap-2">
                    {signals.map((signal) => {
                      const words = signalText(signal);
                      return (
                        <li key={signal.kind} className="rounded-xl bg-surface-2 p-3">
                          <p className="text-[15px]/[22px] font-semibold text-ink">{words.title}</p>
                          <p className="mt-0.5 text-[13px]/5 text-ink">{words.fact}</p>
                          <p className="mt-1 text-[13px]/5 text-ink-2">{words.ask}</p>
                        </li>
                      );
                    })}
                  </ul>
                );
              }}
            </Loaded>
          )
        }
      </Loaded>
    </Part>
  );
}

// ─── At a glance ───────────────────────────────────────────────────────────

/** Oregon's business registry: who stands behind a company that owns the house. */
const BUSINESS_REGISTRY_URL = "https://sos.oregon.gov/business/Pages/find.aspx";

function GlancePart({ data }: { data: PropertyData }) {
  return (
    <Part title="At a glance" caption="The last sale, the county's value and the owner of record">
      <Loaded value={data.lot} what="the county's record" onRetry={data.retry}>
        {(found) =>
          !found ? (
            <p className="text-[15px]/[22px] text-ink-2">
              No tax lot found at this spot. Try moving the pin onto the house itself.
            </p>
          ) : isCondoCommon(found.record) ? (
            <p className="text-[15px]/[22px] text-ink-2">
              This is a condominium: the county’s record here is the building’s common property, not
              a unit. The unit’s own sale, value and owner are on its PortlandMaps page.
            </p>
          ) : (
            <GlanceDetails lot={found} />
          )
        }
      </Loaded>
    </Part>
  );
}

function GlanceDetails({ lot }: { lot: PropertyLot }) {
  const { record } = lot;
  const sale = record.lastSale;
  const perSqFt = pricePerSqFt(sale?.priceUsd ?? null, record.buildingSqFt);
  const latest = record.values.at(-1) ?? null;
  const company = record.owners.some(isCompanyName);
  return (
    <>
      <Figures
        items={[
          {
            value: sale?.priceUsd ? formatUsd(sale.priceUsd) : "–",
            label: sale
              ? sale.priceUsd
                ? `last sale, ${formatFullDate(sale.date)}`
                : `changed hands ${formatFullDate(sale.date)}, no price recorded`
              : "no sale on file",
          },
          {
            value: perSqFt !== null ? `${formatUsd(Math.round(perSqFt))}/sq ft` : "–",
            label:
              perSqFt !== null && record.buildingSqFt
                ? `at that sale, on the county's ${formatCount(record.buildingSqFt)} sq ft`
                : "per sq ft at the sale",
          },
          {
            value: latest ? formatUsd(latest.totalUsd) : "–",
            label: latest ? `county value, Jan 1, ${latest.year}` : "no county value",
          },
        ]}
      />
      <p className="mt-3 text-[13px]/5 text-ink">
        <span className="text-ink-2">Owner of record: </span>
        {record.owners.length > 0 ? record.owners.join(" & ") : "not on file"}
        {company && <span className="text-ink-2"> (a company or organization)</span>}
      </p>
      {company && (
        <p className="text-xs/4 text-ink-3">
          Who stands behind it:{" "}
          <a
            href={BUSINESS_REGISTRY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={LINK}
          >
            search its name in Oregon&apos;s business registry
          </a>
          .
        </p>
      )}
      <AskingPrice lot={lot} />
      {record.values.length > 0 && <ValueTable lot={lot} />}
      <p className="mt-2 text-xs/4 text-ink-3">
        {VALUE_NOTE} The county records only the latest sale, and a recent one can take weeks to
        appear.
      </p>
    </>
  );
}

function ValueTable({ lot }: { lot: PropertyLot }) {
  const { values } = lot.record;
  return (
    <table className="mt-3 w-full text-[13px]/5 tabular-nums">
      <caption className="sr-only">County real market value by roll year</caption>
      <thead>
        <tr className="text-left text-xs/4 text-ink-2">
          <th scope="col" className="font-normal">
            Year
          </th>
          <th scope="col" className="text-right font-normal">
            Land
          </th>
          <th scope="col" className="text-right font-normal">
            Building
          </th>
          <th scope="col" className="text-right font-normal">
            Total
          </th>
        </tr>
      </thead>
      <tbody>
        {values.map((value, i) => {
          const delta = i > 0 ? change(values[i - 1].totalUsd, value.totalUsd) : null;
          return (
            <tr key={value.year} className="border-t border-line">
              <th scope="row" className="py-1 text-left font-normal text-ink">
                {value.year}
              </th>
              <td className="text-right text-ink">
                {value.landUsd !== null ? formatUsd(value.landUsd) : "–"}
              </td>
              <td className="text-right text-ink">
                {value.buildingUsd !== null ? formatUsd(value.buildingUsd) : "–"}
              </td>
              <td className="text-right font-medium text-ink">
                {formatUsd(value.totalUsd)}
                {delta !== null && (
                  <span className="ml-1 text-xs text-ink-2">{formatChange(delta)}</span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** The asking price, typed in from the listing: stays on this page, sent nowhere. */
function AskingPrice({ lot }: { lot: PropertyLot }) {
  const id = useId();
  const [text, setText] = useState("");
  const asking = Number(text.replace(/[^\d.]/g, "")) || null;
  const { record } = lot;
  const sale = record.lastSale?.priceUsd ?? null;
  const sinceSale = change(sale, asking);
  const perSqFt = pricePerSqFt(asking, record.buildingSqFt);
  return (
    <div className="mt-3 rounded-xl bg-surface-2 p-3">
      <label htmlFor={id} className="text-xs/4 font-medium text-ink-2">
        Asking price, from the listing
      </label>
      <input
        id={id}
        inputMode="numeric"
        autoComplete="off"
        placeholder="$"
        value={text}
        onChange={(event) => setText(event.target.value)}
        className="mt-1 block min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-[15px] text-ink tabular-nums placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-accent"
      />
      <p className="mt-1 min-h-5 text-[13px]/5 text-ink" aria-live="polite">
        {asking === null
          ? ""
          : (sinceSale !== null && record.lastSale
              ? `${formatChange(sinceSale)} on the ${formatMonthYear(record.lastSale.date)} sale (${formatUsd(sale as number)})`
              : "No sale price on file to compare with") +
            (perSqFt !== null
              ? ` · ${formatUsd(Math.round(perSqFt))}/sq ft on the county's area`
              : "")}
      </p>
    </div>
  );
}

// ─── Compare with the listing ──────────────────────────────────────────────

function ComparePart({ data }: { data: PropertyData }) {
  return (
    <Part
      title="Compare with the listing"
      caption="The county's figures, to set beside the listing's"
    >
      <Loaded value={data.lot} what="the county's record" onRetry={data.retry}>
        {(found) => {
          if (!found) return null;
          const { record } = found;
          if (isCondoCommon(record)) {
            return (
              <p className="text-[15px]/[22px] text-ink-2">
                The county’s figures here are the whole building’s: compare the unit on its
                PortlandMaps page.
              </p>
            );
          }
          const building =
            data.buildings.state === "ready" ? (data.buildings.value[0] ?? null) : null;
          const rows: [string, string, string][] = [
            [
              "Living area",
              record.buildingSqFt ? `${formatCount(record.buildingSqFt)} sq ft` : "Not on file",
              "The county may leave out a finished basement or attic: a larger listing figure is common, and the extra space should match a permit.",
            ],
            [
              "Beds and baths",
              "Not in the county's data",
              "Bedrooms or bathrooms added since the last sale should match a permit (a basement bedroom needs an egress window).",
            ],
            [
              "Lot",
              record.lotSqFt
                ? `${formatCount(record.lotSqFt)} sq ft (${(record.lotSqFt / 43560).toFixed(2)} acres)`
                : "Not on file",
              "",
            ],
            ["Year built", record.yearBuilt ? String(record.yearBuilt) : "Not on file", ""],
            ["Building", buildingText(building, record.units), ""],
          ];
          return (
            <dl className="flex flex-col">
              {rows.map(([label, value, note]) => (
                <div
                  key={label}
                  className="grid grid-cols-[7.5rem_1fr] gap-x-3 border-t border-line py-1.5 first:border-t-0"
                >
                  <dt className="text-[13px]/5 text-ink-2">{label}</dt>
                  <dd className="min-w-0 text-[13px]/5 text-ink tabular-nums">
                    {value}
                    {note && <span className="block text-xs/4 text-ink-3">{note}</span>}
                  </dd>
                </div>
              ))}
            </dl>
          );
        }}
      </Loaded>
    </Part>
  );
}

function buildingText(building: Building | null, units: number | null): string {
  const parts = [
    building?.type || building?.use || "",
    building?.stories ? `${building.stories} ${building.stories === 1 ? "story" : "stories"}` : "",
    units ? `${units} ${units === 1 ? "unit" : "units"}` : "",
  ].filter((part) => part !== "");
  return parts.length > 0 ? parts.join(", ") : "Not on file";
}

// ─── Permits and cases ─────────────────────────────────────────────────────

function StatusChip({ permit }: { permit: Permit }) {
  const label = statusLabel(permit.status);
  if (!label) return null;
  const flagged = isOpen(permit) || isExpiredWork(permit);
  return (
    <span
      className={`shrink-0 rounded-full px-2 text-xs/5 font-medium ${
        flagged ? "bg-accent-fill text-accent-fill-ink" : "bg-surface-2 text-ink-2"
      }`}
    >
      {label}
    </span>
  );
}

function PermitRow({ permit }: { permit: Permit }) {
  const date = permitDate(permit);
  return (
    <li className="border-t border-line py-2 first:border-t-0">
      <div className="flex items-baseline justify-between gap-2">
        <p className="min-w-0 text-[13px]/5 text-ink">
          <span className="font-semibold tabular-nums">{date ? date.slice(0, 4) : "—"}</span>{" "}
          {permitLabel(permit)}
        </p>
        <StatusChip permit={permit} />
      </div>
      {permit.description && (
        <p className="line-clamp-3 text-[13px]/5 text-ink-2" title={cityText(permit.description)}>
          {cityText(permit.description)}
        </p>
      )}
      <p className="text-xs/4 text-ink-3">
        {[
          ...(permit.category === "enforcement"
            ? [
                permit.opened ? `opened ${formatFullDate(permit.opened)}` : "",
                permit.finaled ? `closed ${formatFullDate(permit.finaled)}` : "",
              ]
            : [
                date ? formatFullDate(date) : "",
                permit.finaled ? `final ${formatFullDate(permit.finaled)}` : "",
              ]),
          permit.valuationUsd ? `valued ${formatUsd(permit.valuationUsd)}` : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        {permit.url && (
          <>
            {" · "}
            <a href={permit.url} target="_blank" rel="noopener noreferrer" className={LINK}>
              {permit.id || "Record"}
              <span className="sr-only"> (opens PortlandMaps)</span>
            </a>
          </>
        )}
      </p>
    </li>
  );
}

/** The last sale, as a line in the history: what is above it happened since. */
interface SaleMark {
  date: string;
  text: string;
}

function SaleRow({ mark }: { mark: SaleMark }) {
  return (
    <li className="my-1 rounded-lg bg-surface-2 px-2 py-1.5 text-[13px]/5 font-medium text-ink">
      {mark.text}
      <span className="block text-xs/4 font-normal text-ink-2">
        Everything above is since then.
      </span>
    </li>
  );
}

function PermitList({
  permits,
  shown,
  sale = null,
}: {
  permits: Permit[];
  shown: number;
  sale?: SaleMark | null;
}) {
  const [all, setAll] = useState(false);
  const visible = all ? permits : permits.slice(0, shown);
  // Newest first: the sale goes before the first record older than it.
  const at = sale ? visible.findIndex((permit) => (permitDate(permit) ?? "") < sale.date) : -1;
  const saleAtEnd = sale !== null && at < 0 && visible.length === permits.length;
  return (
    <>
      <ul>
        {visible.map((permit, i) => (
          <Fragment key={`${permit.id}-${i}`}>
            {sale && i === at && i > 0 && <SaleRow mark={sale} />}
            <PermitRow permit={permit} />
          </Fragment>
        ))}
        {saleAtEnd && <SaleRow mark={sale} />}
      </ul>
      {permits.length > visible.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="inline-flex min-h-11 cursor-pointer items-center rounded px-1 text-[13px] font-medium text-ink underline decoration-line underline-offset-4 focus-visible:outline-2 focus-visible:outline-accent"
        >
          Show all {permits.length}
        </button>
      )}
    </>
  );
}

function WorkPart({ data }: { data: PropertyData }) {
  return (
    <Part title="Work on record" caption="Permits filed under this lot's current id, newest first">
      <LotRecords data={data}>
        {({ permits, truncated }) => {
          const work = permits.filter(
            (p) => p.category !== "enforcement" && p.category !== "trees",
          );
          const trees = permits.filter((p) => p.category === "trees").length;
          if (work.length === 0) {
            return (
              <p className="text-[15px]/[22px] text-ink-2">
                No permits on file for this lot. For an older house that is unusual: the
                PortlandMaps page may list permits filed under an earlier lot id.
              </p>
            );
          }
          const dates = work
            .map(permitDate)
            .filter((d): d is string => d !== null)
            .sort();
          const open = work.filter((p) => isOpen(p) || isExpiredWork(p)).length;
          const applied = work.filter(isApplication).length;
          const record = data.lot.state === "ready" ? (data.lot.value?.record ?? null) : null;
          const sold = record && !isCondoCommon(record) ? record.lastSale : null;
          const sale: SaleMark | null = sold
            ? {
                date: sold.date,
                text: sold.priceUsd
                  ? `${formatFullDate(sold.date)}: sold for ${formatUsd(sold.priceUsd)}`
                  : `${formatFullDate(sold.date)}: changed hands (no price recorded)`,
              }
            : null;
          return (
            <>
              <p className="mb-1 text-[13px]/5 text-ink-2">
                {work.length} {work.length === 1 ? "record" : "records"}
                {dates.length > 0 &&
                  ` since ${dates[0].slice(0, 4)} · latest ${dates.at(-1)!.slice(0, 4)}`}
                {open > 0 && ` · ${open} not finaled`}
                {applied > 0 && ` · ${applied} never issued`}
              </p>
              <PermitList permits={work} shown={WORK_SHOWN} sale={sale} />
              {trees > 0 && (
                <p className="mt-1 text-xs/4 text-ink-3">
                  Also {trees} tree {trees === 1 ? "permit" : "permits"} (see Trees).
                </p>
              )}
              {truncated && (
                <p className="mt-1 text-xs/4 text-ink-3">
                  More are on file than are listed here: see PortlandMaps.
                </p>
              )}
            </>
          );
        }}
      </LotRecords>
    </Part>
  );
}

function CasesPart({ data }: { data: PropertyData }) {
  return (
    <Part
      title="Complaints and code cases"
      caption="Nuisance, housing, code and noise cases on the lot"
    >
      <LotRecords data={data}>
        {({ permits }) => {
          const cases = permits.filter((p) => p.category === "enforcement");
          return cases.length === 0 ? (
            <p className="text-[15px]/[22px] text-ink-2">None on file for this lot.</p>
          ) : (
            <PermitList permits={cases} shown={WORK_SHOWN} />
          );
        }}
      </LotRecords>
    </Part>
  );
}

/** The lot's permits once they are here (nothing when there is no lot). */
function LotRecords({
  data,
  children,
}: {
  data: PropertyData;
  children: (value: { permits: Permit[]; truncated: boolean }) => ReactNode;
}) {
  if (data.lot.state === "ready" && !data.lot.value) {
    return <p className="text-[15px]/[22px] text-ink-2">No tax lot found at this spot.</p>;
  }
  return (
    <Loaded value={data.permits} what="the permits" onRetry={data.retry}>
      {children}
    </Loaded>
  );
}

// ─── Major systems ─────────────────────────────────────────────────────────

function SystemsPart({ data, today }: { data: PropertyData; today: string | null }) {
  return (
    <Part title="Major systems, last permit" caption="The newest issued permit on file for each">
      <LotRecords data={data}>
        {({ permits }) => (
          <dl className="flex flex-col">
            {systemHistory(permits).map(({ system, latest }) => {
              const date = latest ? permitDate(latest) : null;
              return (
                <div
                  key={system}
                  className="grid grid-cols-[7.5rem_1fr] gap-x-3 border-t border-line py-1.5 first:border-t-0"
                >
                  <dt className="text-[13px]/5 text-ink-2">{SYSTEM_LABELS[system]}</dt>
                  <dd className="min-w-0 text-[13px]/5 text-ink">
                    {latest ? (
                      <>
                        <span className="tabular-nums">
                          {date ? date.slice(0, 4) : "—"}
                          {date && today ? ` (${formatAge(date, today)})` : ""}
                        </span>
                        {" · "}
                        {permitLabel(latest)}
                        {statusLabel(latest.status) ? ` · ${statusLabel(latest.status)}` : ""}
                        {latest.url && (
                          <>
                            {" · "}
                            <a
                              href={latest.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={LINK}
                            >
                              record
                              <span className="sr-only"> {latest.id} (opens PortlandMaps)</span>
                            </a>
                          </>
                        )}
                        {latest.description && (
                          <span className="block truncate text-xs/4 text-ink-2">
                            {clip(cityText(latest.description), 80)}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        None on file
                        {SYSTEM_NONE[system] && (
                          <span className="block text-xs/4 text-ink-3">{SYSTEM_NONE[system]}</span>
                        )}
                      </>
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
      </LotRecords>
      <p className="mt-2 text-xs/4 text-ink-3">
        No permit on file is common for older or small work: it does not mean the work was not done,
        or that it was done badly.
      </p>
    </Part>
  );
}

// ─── Zoning, hazards, schools ──────────────────────────────────────────────

function GroundPart({ data }: { data: PropertyData }) {
  const lotStreet =
    data.lot.state === "ready" ? (data.lot.value?.record.address?.street ?? null) : null;
  const rows: [string, ReactNode][] = [
    [
      "Street in front",
      show(data.streets, (segments) => {
        const street = streetInFront(segments, lotStreet);
        return street ? streetText(street) : "Not on the city's street map";
      }),
    ],
    [
      "Assessments",
      data.waivers.state === "ready" && data.lids.state === "ready"
        ? assessmentsText(data.waivers.value, data.lids.value)
        : show(data.waivers.state === "ready" ? data.lids : data.waivers, () => ""),
    ],
    [
      "Zoning",
      show(data.zoning, (zoning) =>
        zoning
          ? [
              `${zoning.zone} · ${zoning.zoneDescription}`,
              zoning.plan && `Plan: ${zoning.plan}`,
              ...zoning.extras,
            ]
              .filter(Boolean)
              .join(" · ")
          : "Not zoned by the city",
      ),
    ],
    ["Flood", show(data.flood, floodText)],
    [
      "Landslide",
      show(data.landslide, (inside) =>
        inside
          ? "In a potential landslide hazard area (Title 33)"
          : "Not in a mapped landslide hazard area",
      ),
    ],
    ["Past landslides", show(data.deposits, depositsText)],
    ["Liquefaction", show(data.liquefaction, liquefactionText)],
    [
      "Wildfire",
      show(data.wildfire, (inside) =>
        inside ? "In a wildfire hazard zone" : "Not in a wildfire hazard zone",
      ),
    ],
    [
      "Schools",
      show(data.schools, (schools) =>
        schools
          ? [
              `${schools.elementary}${schools.elementaryGrades ? ` (${schools.elementaryGrades})` : ""}`,
              schools.middle !== schools.elementary ? schools.middle : "",
              schools.high,
            ]
              .filter(Boolean)
              .join(" · ")
          : "Not on file",
      ),
    ],
    ["Neighborhood", show(data.neighborhood, (name) => name ?? "Not on file")],
  ];
  const failed = [
    data.zoning,
    data.flood,
    data.landslide,
    data.liquefaction,
    data.wildfire,
    data.schools,
    data.neighborhood,
    data.deposits,
    data.waivers,
    data.lids,
    data.streets,
  ].some((value) => value.state === "error");
  return (
    <Part title="Street, zoning, hazards and schools" caption="The city's maps at the pin">
      <dl className="flex flex-col">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="grid grid-cols-[7.5rem_1fr] gap-x-3 border-t border-line py-1.5 first:border-t-0"
          >
            <dt className="text-[13px]/5 text-ink-2">{label}</dt>
            <dd className="min-w-0 text-[13px]/5 text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      {failed && <Failed what="every map" onRetry={data.retry} />}
    </Part>
  );
}

function readyOr<T, F>(value: Loadable<T>, fallback: F): T | F {
  return value.state === "ready" ? value.value : fallback;
}

function show<T>(value: Loadable<T>, render: (value: T) => ReactNode): ReactNode {
  if (value.state === "ready") return render(value.value);
  if (value.state === "error") return <span className="text-ink-2">Couldn{"’"}t load</span>;
  if (value.state === "loading") return <SkeletonText width="60%" className="h-4" />;
  return "–";
}

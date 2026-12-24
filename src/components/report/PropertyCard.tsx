"use client";

import { Fragment, useId, useState, type JSX, type ReactNode } from "react";

import { useNow } from "@/hooks/useNow";

import {
  isCondoCommon,
  permitDate,
  PORTLAND_TIME_ZONE,
  type Permit,
  type PropertyRecord,
} from "@/lib/property/portland";
import { change, pricePerSqFt } from "@/lib/property/signals";
import type { Place } from "@/lib/types";

import { formatDate } from "./format";
import { hasText } from "./guards";
import { SectionTitle, SkeletonText } from "./parts";
import {
  NOT_A_REPORT,
  VALUE_NOTE,
  cityText,
  formatChange,
  formatMonthYear,
  formatUsd,
  permitLabel,
  signalText,
  statusLabel,
} from "./propertyText";
import {
  BUSINESS_REGISTRY_URL,
  CONDO_COMPARE_TEXT,
  CONDO_GLANCE_TEXT,
  NO_CASES_TEXT,
  NO_LOT_SHORT_TEXT,
  NO_LOT_TEXT,
  NO_PERMITS_TEXT,
  NOTHING_STANDS_OUT_TEXT,
  PROPERTY_PARTS,
  SALE_LAG_NOTE,
  SYSTEMS_NOTE,
  TRUNCATED_PERMITS_TEXT,
  compareRows,
  glanceFigures,
  groundFailed,
  groundRows,
  isCovered,
  isFlagged,
  ownerOf,
  permitMeta,
  propertyIntro,
  outLinks,
  recordLine,
  recordOf,
  saleMarkOf,
  signalsOf,
  systemRows,
  splitPermits,
  treePermitsText,
  valueRows,
  workSummary,
  type SaleMark,
} from "./propertyView";
import { OCCUPANCY_CONDO_TEXT, occupancyView, type OccupancyView } from "./occupancyText";
import { OutLinks } from "./OutLinks";
import { REPORT_SECTION_IDS } from "./sections";
import { Failed, Figures, Loaded, Part, Waiting, useOpened } from "./sectionParts";
import type { Loadable } from "./treesModel";
import { useProperty, type PropertyData, type PropertyLot } from "./useProperty";
import type { CountyRoll } from "@/lib/property/county";
import { occupancyInputs, readyOr } from "@/lib/report/propertyPlan";

/** Work records listed before "Show all". */
const WORK_SHOWN = 6;
/** Dated occupancy records listed before "Show all". */
const OCCUPANCY_SHOWN = 4;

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
export function PropertyCard({ place }: PropertyCardProps): JSX.Element {
  const headingId = useId();
  const placeKey = `${place.lat.toFixed(5)},${place.lng.toFixed(5)}`;
  const { ref, opened } = useOpened(placeKey);
  const data = useProperty(place, opened);
  const today = useNow(PORTLAND_TIME_ZONE)?.date ?? null;
  const record = recordOf(data);
  const links = outLinks(place, record);
  // The records are the City of Portland's own: its suburbs are not in them.
  const covered = isCovered(data);

  return (
    <section
      ref={ref}
      id={REPORT_SECTION_IDS.property}
      aria-labelledby={headingId}
      className="report-section rounded-[20px] border border-line bg-surface p-4"
    >
      <SectionTitle id={REPORT_SECTION_IDS.property} headingId={headingId} title="Property" />
      <p className="mt-1 text-[15px]/[22px] text-ink-2">{propertyIntro(data)}</p>
      <OutLinks links={links} className="mt-3 flex-wrap" />
      {links.some(({ site }) => site === "Zillow") && (
        <p className="mt-1 text-xs/4 text-ink-3">
          Back from a listing on Zillow, Redfin or Realtor.com? Paste its link into the search to
          open the house here.
        </p>
      )}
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
          {record && <p className="mt-2 text-xs/4 text-ink-3">{recordLine(record)}</p>}
          <GlancePart data={data} />
          <OccupancyPart data={data} today={today} />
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

// ─── Lived in or rented ────────────────────────────────────────────────────

function OccupancyPart({ data, today }: { data: PropertyData; today: string | null }) {
  return (
    <Part title={PROPERTY_PARTS.occupancy.title} caption={PROPERTY_PARTS.occupancy.caption}>
      <Loaded value={data.lot} what="the county's record" onRetry={data.retry}>
        {(found) =>
          !found ? (
            <p className="text-[15px]/[22px] text-ink-2">{NO_LOT_TEXT}</p>
          ) : isCondoCommon(found.record) ? (
            <p className="text-[15px]/[22px] text-ink-2">{OCCUPANCY_CONDO_TEXT}</p>
          ) : (
            <OccupancyOnceRead record={found.record} data={data} today={today} />
          )
        }
      </Loaded>
    </Part>
  );
}

/** Shown with what could be had: a record that did not come is named in the notes. */
function OccupancyOnceRead({
  record,
  data,
  today,
}: {
  record: PropertyRecord;
  data: PropertyData;
  today: string | null;
}) {
  const inputs = occupancyInputs(data);
  return today === null || inputs === null ? (
    <Waiting />
  ) : (
    <>
      <Occupancy view={occupancyView({ record, ...inputs, today })} />
      {inputs.cityMissing && <Failed what="all of the city's records" onRetry={data.retry} />}
    </>
  );
}

function Occupancy({ view }: { view: OccupancyView }) {
  const [all, setAll] = useState(false);
  const shown = all ? view.timeline : view.timeline.slice(0, OCCUPANCY_SHOWN);
  return (
    <div className="text-[13px]/5 text-ink-2">
      <p className="text-[15px]/[22px] font-medium text-ink">{view.headline}</p>
      <p className="mt-1">{view.taxBill.text}</p>
      {view.exemption !== null && <p className="mt-1">{view.exemption}</p>}
      <h4 className="mt-3 font-semibold text-ink">Who owned it</h4>
      <ol className="mt-1">
        {view.owners.map((owner) => (
          <li key={owner.text} className="border-t border-line py-2 first:border-t-0">
            <p className="text-ink">{owner.text}</p>
            <p>{owner.livedText}</p>
          </li>
        ))}
      </ol>
      <p className="text-xs/4 text-ink-3">
        {view.trace.text}{" "}
        <a href={view.trace.url} target="_blank" rel="noopener noreferrer" className={LINK}>
          Open the recorder’s search
        </a>
      </p>
      <h4 className="mt-3 font-semibold text-ink">The dated records</h4>
      {view.noTimeline !== null ? (
        <p className="mt-1">{view.noTimeline}</p>
      ) : (
        <ul className="mt-1">
          {shown.map((entry) => (
            <li
              key={`${entry.date}-${entry.url ?? entry.text}`}
              className="border-t border-line py-2 first:border-t-0"
            >
              <p className="text-ink">
                <span className="font-semibold tabular-nums">{entry.date.slice(0, 4)}</span>{" "}
                {entry.label}
              </p>
              <p className="line-clamp-4" title={entry.text}>
                {entry.text}
              </p>
              <p className="text-xs/4 text-ink-3">
                {formatDate(entry.date, { year: true })}
                {hasText(entry.url) && (
                  <>
                    {" · "}
                    <a href={entry.url} target="_blank" rel="noopener noreferrer" className={LINK}>
                      Record<span className="sr-only"> (opens PortlandMaps)</span>
                    </a>
                  </>
                )}
              </p>
            </li>
          ))}
        </ul>
      )}
      {view.timeline.length > OCCUPANCY_SHOWN && (
        <button
          type="button"
          className="min-h-11 text-[13px]/5 font-medium text-ink underline decoration-line underline-offset-4 focus-visible:outline-2 focus-visible:outline-accent"
          aria-expanded={all}
          onClick={() => {
            setAll(!all);
          }}
        >
          {all ? "Show fewer" : `Show all ${view.timeline.length}`}
        </button>
      )}
      {view.notes.map((note) => (
        <p key={note} className="mt-3 text-xs/4 text-ink-3">
          {note}
        </p>
      ))}
      <h4 className="mt-3 font-semibold text-ink">To know for certain, ask the seller</h4>
      <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 marker:text-ink-3">
        {view.askSeller.map((question) => (
          <li key={question}>{question}</li>
        ))}
      </ul>
    </div>
  );
}

// ─── Worth asking about ────────────────────────────────────────────────────

function AskPart({ data, today }: { data: PropertyData; today: string | null }) {
  const { lot, permits } = data;
  return (
    <Part title={PROPERTY_PARTS.ask.title} caption={PROPERTY_PARTS.ask.caption}>
      <Loaded value={lot} what="the county's record" onRetry={data.retry}>
        {(found) =>
          !found ? (
            <p className="text-[15px]/[22px] text-ink-2">{NO_LOT_TEXT}</p>
          ) : (
            <Loaded value={permits} what="the permits" onRetry={data.retry}>
              {({ permits: list }) => {
                if (!hasText(today)) return <Waiting />;
                const signals = signalsOf(data, found.record, list, today);
                if (signals.length === 0) {
                  return <p className="text-[15px]/[22px] text-ink-2">{NOTHING_STANDS_OUT_TEXT}</p>;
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

function GlancePart({ data }: { data: PropertyData }) {
  return (
    <Part title={PROPERTY_PARTS.glance.title} caption={PROPERTY_PARTS.glance.caption}>
      <Loaded value={data.lot} what="the county's record" onRetry={data.retry}>
        {(found) =>
          !found ? (
            <p className="text-[15px]/[22px] text-ink-2">{NO_LOT_TEXT}</p>
          ) : isCondoCommon(found.record) ? (
            <p className="text-[15px]/[22px] text-ink-2">{CONDO_GLANCE_TEXT}</p>
          ) : (
            <GlanceDetails lot={found} county={readyOr(data.county, null)} />
          )
        }
      </Loaded>
    </Part>
  );
}

function GlanceDetails({ lot, county }: { lot: PropertyLot; county: CountyRoll | null }) {
  const { record } = lot;
  const owner = ownerOf(record, county);
  const company = owner.company;
  return (
    <>
      <Figures items={glanceFigures(record)} />
      <p className="mt-3 text-[13px]/5 text-ink">
        <span className="text-ink-2">Owner of record: </span>
        {owner.text}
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
        {VALUE_NOTE} {SALE_LAG_NOTE}
      </p>
    </>
  );
}

function ValueTable({ lot }: { lot: PropertyLot }) {
  const rows = valueRows(lot.record);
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
        {rows.map((row) => (
          <tr key={row.year} className="border-t border-line">
            <th scope="row" className="py-1 text-left font-normal text-ink">
              {row.year}
            </th>
            <td className="text-right text-ink">{row.land}</td>
            <td className="text-right text-ink">{row.building}</td>
            <td className="text-right font-medium text-ink">
              {row.total}
              {row.change !== null && <span className="ml-1 text-xs text-ink-2">{row.change}</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The asking price, typed in from the listing: stays on this page, sent nowhere. */
function AskingPrice({ lot }: { lot: PropertyLot }) {
  const id = useId();
  const [text, setText] = useState("");
  const typed = Number(text.replace(/[^\d.]/g, ""));
  // Nothing typed, or no number in it: no asking price.
  const asking = Number.isFinite(typed) && typed > 0 ? typed : null;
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
        onChange={(event) => {
          setText(event.target.value);
        }}
        className="mt-1 block min-h-11 w-full rounded-lg border border-line bg-surface px-3 text-[15px] text-ink tabular-nums placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-accent"
      />
      <p className="mt-1 min-h-5 text-[13px]/5 text-ink" aria-live="polite">
        {asking === null
          ? ""
          : (sinceSale !== null && sale !== null && record.lastSale
              ? `${formatChange(sinceSale)} on the ${formatMonthYear(record.lastSale.date)} sale (${formatUsd(sale)})`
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
    <Part title={PROPERTY_PARTS.compare.title} caption={PROPERTY_PARTS.compare.caption}>
      <Loaded value={data.lot} what="the county's record" onRetry={data.retry}>
        {(found) => {
          if (!found) return null;
          const { record } = found;
          if (isCondoCommon(record)) {
            return <p className="text-[15px]/[22px] text-ink-2">{CONDO_COMPARE_TEXT}</p>;
          }
          const building =
            data.buildings.state === "ready" ? (data.buildings.value[0] ?? null) : null;
          const rows = compareRows(record, building);
          return (
            <dl className="flex flex-col">
              {rows.map(({ label, value, note }) => (
                <div
                  key={label}
                  className="grid grid-cols-[7.5rem_1fr] gap-x-3 border-t border-line py-1.5 first:border-t-0"
                >
                  <dt className="text-[13px]/5 text-ink-2">{label}</dt>
                  <dd className="min-w-0 text-[13px]/5 text-ink tabular-nums">
                    {value}
                    {note !== "" && <span className="block text-xs/4 text-ink-3">{note}</span>}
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

// ─── Permits and cases ─────────────────────────────────────────────────────

function StatusChip({ permit }: { permit: Permit }) {
  const label = statusLabel(permit.status);
  if (label === "") return null;
  const flagged = isFlagged(permit);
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
          <span className="font-semibold tabular-nums">
            {hasText(date) ? date.slice(0, 4) : "—"}
          </span>{" "}
          {permitLabel(permit)}
        </p>
        <StatusChip permit={permit} />
      </div>
      {permit.description !== "" && (
        <p className="line-clamp-3 text-[13px]/5 text-ink-2" title={cityText(permit.description)}>
          {cityText(permit.description)}
        </p>
      )}
      <p className="text-xs/4 text-ink-3">
        {permitMeta(permit)}
        {hasText(permit.url) && (
          <>
            {" · "}
            <a href={permit.url} target="_blank" rel="noopener noreferrer" className={LINK}>
              {permit.id !== "" ? permit.id : "Record"}
              <span className="sr-only"> (opens PortlandMaps)</span>
            </a>
          </>
        )}
      </p>
    </li>
  );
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
          onClick={() => {
            setAll(true);
          }}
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
    <Part title={PROPERTY_PARTS.work.title} caption={PROPERTY_PARTS.work.caption}>
      <LotRecords data={data}>
        {({ permits, truncated }) => {
          const { work, trees } = splitPermits(permits);
          if (work.length === 0) {
            return <p className="text-[15px]/[22px] text-ink-2">{NO_PERMITS_TEXT}</p>;
          }
          const sale = saleMarkOf(recordOf(data));
          return (
            <>
              <p className="mb-1 text-[13px]/5 text-ink-2">{workSummary(work)}</p>
              <PermitList permits={work} shown={WORK_SHOWN} sale={sale} />
              {trees > 0 && <p className="mt-1 text-xs/4 text-ink-3">{treePermitsText(trees)}</p>}
              {truncated && <p className="mt-1 text-xs/4 text-ink-3">{TRUNCATED_PERMITS_TEXT}</p>}
            </>
          );
        }}
      </LotRecords>
    </Part>
  );
}

function CasesPart({ data }: { data: PropertyData }) {
  return (
    <Part title={PROPERTY_PARTS.cases.title} caption={PROPERTY_PARTS.cases.caption}>
      <LotRecords data={data}>
        {({ permits }) => {
          const { cases } = splitPermits(permits);
          return cases.length === 0 ? (
            <p className="text-[15px]/[22px] text-ink-2">{NO_CASES_TEXT}</p>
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
    return <p className="text-[15px]/[22px] text-ink-2">{NO_LOT_SHORT_TEXT}</p>;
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
    <Part title={PROPERTY_PARTS.systems.title} caption={PROPERTY_PARTS.systems.caption}>
      <LotRecords data={data}>
        {({ permits }) => (
          <dl className="flex flex-col">
            {systemRows(permits, today).map(({ label, latest, value, note }) => (
              <div
                key={label}
                className="grid grid-cols-[7.5rem_1fr] gap-x-3 border-t border-line py-1.5 first:border-t-0"
              >
                <dt className="text-[13px]/5 text-ink-2">{label}</dt>
                <dd className="min-w-0 text-[13px]/5 text-ink">
                  <span className="tabular-nums">{value}</span>
                  {hasText(latest?.url) && (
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
                  {note !== "" && (
                    <span
                      className={`block text-xs/4 ${latest ? "truncate text-ink-2" : "text-ink-3"}`}
                    >
                      {note}
                    </span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </LotRecords>
      <p className="mt-2 text-xs/4 text-ink-3">{SYSTEMS_NOTE}</p>
    </Part>
  );
}

// ─── Zoning, hazards, schools ──────────────────────────────────────────────

function GroundPart({ data }: { data: PropertyData }) {
  const rows = groundRows(data);
  const failed = groundFailed(data);
  return (
    <Part title={PROPERTY_PARTS.ground.title} caption={PROPERTY_PARTS.ground.caption}>
      <dl className="flex flex-col">
        {rows.map(({ label, value }) => (
          <div
            key={label}
            className="grid grid-cols-[7.5rem_1fr] gap-x-3 border-t border-line py-1.5 first:border-t-0"
          >
            <dt className="text-[13px]/5 text-ink-2">{label}</dt>
            <dd className="min-w-0 text-[13px]/5 text-ink">{show(value, (text) => text)}</dd>
          </div>
        ))}
      </dl>
      {failed && <Failed what="every map" onRetry={data.retry} />}
    </Part>
  );
}

function show<T>(value: Loadable<T>, render: (value: T) => ReactNode): ReactNode {
  if (value.state === "ready") return render(value.value);
  if (value.state === "error") return <span className="text-ink-2">Couldn{"’"}t load</span>;
  if (value.state === "loading") return <SkeletonText width="60%" className="h-4" />;
  return "–";
}

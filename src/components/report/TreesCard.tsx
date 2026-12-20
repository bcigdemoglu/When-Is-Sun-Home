"use client";

import { useId, type JSX, type ReactNode } from "react";

import type { TreeSurvey } from "@/components/map/trees";
import type { StreetTreeSummary } from "@/lib/trees/metrics";
import type { Place } from "@/lib/types";

import { formatCount } from "./format";
import { at, hasText, isPositive } from "./guards";
import { SectionTitle, SkeletonText } from "./parts";
import { Facts, Figures, Loaded, Part, useOpened } from "./sectionParts";
import { REPORT_SECTION_IDS } from "./sections";
import {
  CANOPY_HEIGHT_LABELS,
  DIAMETER_CLASS_LABELS,
  NOT_IN_SUN_HOURS,
  OUTSIDE_OREGON_TEXT,
  OUTSIDE_PORTLAND_TEXT,
  PORTLAND_CANOPY,
  backyardUnavailableText,
  canopyDefinition,
  formatFeet,
  formatShare,
  formatSquareFeet,
  originText,
  sentenceCase,
  sidesText,
  siteText,
  treeHeightText,
} from "./treesText";
import type { ListedTree, TreeReport } from "./treesModel";
import {
  DIVERSITY_MIN_TREES,
  DIVERSITY_RULE_TEXT,
  FEW_TREES_TEXT,
  HERITAGE_TITLE,
  NO_AREA_TREES_TEXT,
  NO_BLOCK_TEXT,
  NO_HERITAGE_TEXT,
  TREES_PARTS,
  blockCaption,
  blockLotsNote,
  canopyValue,
  diversityLevels,
  diversityTitle,
  frontCaption,
  heritageLine,
  moreAtAddressText,
  nearestHeading,
  noFrontTreeText,
  streetTreeFacts,
  treeFacts,
  treesIntro,
  underWiresText,
} from "./treesView";
import { useTreeReport } from "./useTreeReport";

interface TreesCardProps {
  place: Place;
}

/**
 * The trees at a pinned address, in four separate parts — in front (on the
 * street), the backyard, this block, the area — from the City of Portland's
 * records and Oregon's laser survey. Information only: trees are never part
 * of the sun hours, which the card says once, at the bottom.
 */
export function TreesCard({ place }: TreesCardProps): JSX.Element {
  const headingId = useId();
  const placeKey = `${place.lat.toFixed(5)},${place.lng.toFixed(5)}`;
  const { ref, opened } = useOpened(placeKey);
  const { report, survey, retry } = useTreeReport(place, opened);
  const { region } = report;

  return (
    <section
      ref={ref}
      id={REPORT_SECTION_IDS.trees}
      aria-labelledby={headingId}
      className="report-section rounded-[20px] border border-line bg-surface p-4"
    >
      <SectionTitle id={REPORT_SECTION_IDS.trees} headingId={headingId} title="Trees" />
      {region === "elsewhere" ? (
        <p className="mt-1 text-[15px]/[22px] text-ink-2">{OUTSIDE_OREGON_TEXT}</p>
      ) : (
        <>
          <p className="mt-1 text-[15px]/[22px] text-ink-2">{treesIntro(region)}</p>
          <FrontPart report={report} survey={survey} onRetry={retry} />
          <BackyardPart report={report} onRetry={retry} survey={survey} />
          <BlockPart report={report} onRetry={retry} survey={survey} />
          <AreaPart report={report} onRetry={retry} survey={survey} />
          <details className="group mt-4 border-t border-line pt-3 text-xs/4 text-ink-2">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1 font-medium text-ink underline decoration-line underline-offset-4 [&::-webkit-details-marker]:hidden">
              What tree canopy cover means
            </summary>
            <p className="pb-1">{canopyDefinition(survey)}</p>
          </details>
        </>
      )}
      <p className="mt-3 border-t border-line pt-3 text-xs/4 text-ink-3">
        {NOT_IN_SUN_HOURS}
        {region !== "elsewhere" && (
          <>
            {" "}
            {region === "portland" && (
              <>
                Street trees: City of Portland, Parks &amp; Recreation Urban Forestry inventory
                (2022–2024). Heritage trees and neighborhoods: City of Portland. Lot lines: City of
                Portland / Metro RLIS taxlots.{" "}
              </>
            )}
            Tree heights: Oregon DOGAMI lidar{survey ? ` (${survey.year})` : ""}.
            {region === "portland" && (
              <>
                {" "}
                City-wide figure:{" "}
                <a
                  href={PORTLAND_CANOPY.url}
                  rel="noreferrer"
                  className="rounded-sm text-ink-2 underline decoration-line underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                >
                  City of Portland canopy update
                </a>
                .
              </>
            )}
          </>
        )}
      </p>
    </section>
  );
}

// ─── Parts ─────────────────────────────────────────────────────────────────

interface PartProps {
  report: TreeReport;
  survey: TreeSurvey | null;
  onRetry: () => void;
}

/** A bar of shares in tree-token colours, with its legend in words. */
function ShareBar({ label, parts }: { label: string; parts: { name: string; share: number }[] }) {
  return (
    <div>
      <div
        role="img"
        aria-label={`${label}: ${parts.map((part) => `${part.name} ${formatShare(part.share)}`).join(", ")}`}
        className="flex h-2.5 overflow-hidden rounded-[3px] bg-surface-2"
      >
        {parts.map((part, i) =>
          part.share > 0 ? (
            <span
              key={part.name}
              style={{
                width: `${part.share * 100}%`,
                backgroundColor: `var(--tree-${[2, 3, 5, 6][i] ?? 6})`,
              }}
            />
          ) : null,
        )}
      </div>
      <ul className="mt-1 flex flex-wrap gap-x-3 text-xs/4 text-ink-2" aria-hidden="true">
        {parts.map((part, i) => (
          <li key={part.name} className="flex items-center gap-1">
            <span
              className="inline-block size-2 rounded-[2px]"
              style={{ backgroundColor: `var(--tree-${[2, 3, 5, 6][i] ?? 6})` }}
            />
            {part.name} <span className="text-ink tabular-nums">{formatShare(part.share)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** "53 ft W of the pin". */
// ─── In front ──────────────────────────────────────────────────────────────

function TreeEntry({
  tree,
  survey,
  heading,
}: {
  tree: ListedTree;
  survey: TreeSurvey | null;
  heading?: string;
}) {
  const height = treeHeightText(tree.heightFt, survey);
  const facts = treeFacts(tree);
  const origin = originText(tree.scientific);
  return (
    <li className="rounded-xl bg-surface-2 p-3">
      {hasText(heading) && <p className="mb-1 text-xs/4 font-medium text-ink-2">{heading}</p>}
      <p className="text-[15px]/[22px] font-semibold text-ink">{sentenceCase(tree.common)}</p>
      {tree.scientific !== "" && <p className="text-xs/4 text-ink-2 italic">{tree.scientific}</p>}
      {height !== "" && <p className="mt-1 text-[13px]/5 font-medium text-ink">{height}</p>}
      {origin !== "" && <p className="text-xs/4 text-ink-2">{origin}</p>}
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs/4 text-ink-2">{label}</dt>
            <dd className="text-[13px]/[18px] text-ink tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

function FrontPart({ report, survey, onRetry }: PartProps) {
  const { front, region } = report;
  return (
    <Part title={TREES_PARTS.front.title} caption={frontCaption(front)}>
      {region !== "portland" ? (
        <p className="text-[15px]/[22px] text-ink-2">{OUTSIDE_PORTLAND_TEXT}</p>
      ) : (
        <Loaded value={front} what="street trees" onRetry={onRetry}>
          {(section) =>
            section.trees.length > 0 ? (
              <>
                <ul className="flex flex-col gap-2">
                  {section.trees.map((tree) => (
                    <TreeEntry key={tree.id} tree={tree} survey={survey} />
                  ))}
                </ul>
                {section.count > section.trees.length && (
                  <p className="mt-2 text-xs/4 text-ink-2">
                    {moreAtAddressText(section.count - section.trees.length)}
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="text-[15px]/[22px] text-ink-2">{noFrontTreeText(section)}</p>
                {section.nearest && (
                  <ul className="mt-2">
                    <TreeEntry
                      tree={section.nearest}
                      survey={survey}
                      heading={nearestHeading(section.nearest)}
                    />
                  </ul>
                )}
              </>
            )
          }
        </Loaded>
      )}
    </Part>
  );
}

// ─── Backyard ──────────────────────────────────────────────────────────────

function BackyardPart({ report, survey, onRetry }: PartProps) {
  const { backyard, region } = report;
  return (
    <Part
      title="Backyard"
      caption={`Laser survey${survey ? `, ${survey.year}` : ""}: private trees are not in the city's inventory`}
    >
      {region !== "portland" ? (
        <p className="text-[15px]/[22px] text-ink-2">
          Lot lines are only available in the City of Portland.
        </p>
      ) : (
        <Loaded value={backyard} what="the lot" onRetry={onRetry}>
          {({ canopy, lotSqFt }) => {
            if (!canopy) {
              return <p className="text-[15px]/[22px] text-ink-2">No lot found under the pin.</p>;
            }
            const yard = canopy.backyard;
            const lotLine = canopy.lot ? (
              <p className="mt-2 text-[13px]/5 text-ink-2">
                Whole lot{isPositive(lotSqFt) ? ` (${formatSquareFeet(lotSqFt)})` : ""}:{" "}
                <span className="text-ink">{canopyValue(canopy.lot)} canopy cover</span>
                {canopy.lot.tallestFt !== null && <>, tallest {formatFeet(canopy.lot.tallestFt)}</>}
              </p>
            ) : null;
            if (yard.kind === "unavailable") {
              return (
                <>
                  <p className="text-[15px]/[22px] text-ink-2">
                    {backyardUnavailableText(yard.reason)}
                  </p>
                  {lotLine}
                </>
              );
            }
            return (
              <>
                <Figures
                  items={[
                    { value: canopyValue(yard.cover), label: "canopy cover" },
                    {
                      value: yard.cover.tallestFt !== null ? formatFeet(yard.cover.tallestFt) : "–",
                      label: "tallest tree",
                    },
                    {
                      value: yard.crowns > 0 ? `≈ ${yard.crowns}` : "0",
                      label: yard.crowns === 1 ? "tree crown" : "tree crowns",
                    },
                  ]}
                />
                <p className="mt-2 text-[13px]/5 text-ink-2">
                  {[
                    sidesText(yard.sides),
                    `${formatSquareFeet(yard.yardSqFt)} of ground behind the house`,
                  ]
                    .filter((part) => part !== "")
                    .join(". ")}
                  . Includes branches reaching over from next door; crowns counted roughly, from the
                  tops of the canopy (20 ft and taller).
                </p>
                {lotLine}
              </>
            );
          }}
        </Loaded>
      )}
    </Part>
  );
}

// ─── This block ────────────────────────────────────────────────────────────

function StreetTreeFacts({
  summary,
  extra = [],
}: {
  summary: StreetTreeSummary;
  /** Rows that go first (the block's wires and planting sites). */
  extra?: [string, ReactNode][];
}) {
  const rows: [string, ReactNode][] = streetTreeFacts(summary).map(([label, value]) => [
    label,
    Array.isArray(value) ? (
      <>
        {value.map((line) => (
          <span key={line} className="block">
            {line}
          </span>
        ))}
      </>
    ) : (
      value
    ),
  ]);
  return (
    <div className="flex flex-col gap-3">
      <Facts rows={[...extra, ...rows]} />
      {summary.measured > 0 && (
        <ShareBar
          label="Trunk diameter"
          parts={DIAMETER_CLASS_LABELS.map((name, i) => ({
            name,
            share: at(summary.diameterClasses, i) / summary.measured,
          }))}
        />
      )}
    </div>
  );
}

function Diversity({ summary }: { summary: StreetTreeSummary }) {
  return (
    <div className="rounded-xl bg-surface-2 p-3">
      <p className="text-[13px]/5 font-semibold text-ink">{diversityTitle(summary)}</p>
      <p className="text-xs/4 text-ink-2">{DIVERSITY_RULE_TEXT}</p>
      <ul className="mt-2 flex flex-col gap-1 text-[13px]/5">
        {diversityLevels(summary).map(({ name, text, verdict }) => (
          <li key={name} className="flex items-baseline justify-between gap-2">
            <span className="min-w-0 text-ink">{text}</span>
            <span className="shrink-0 text-xs font-medium text-ink-2">{verdict}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BlockPart({ report, onRetry }: PartProps) {
  const { block, region } = report;
  return (
    <Part title={TREES_PARTS.block.title} caption={blockCaption(block)}>
      {region !== "portland" ? (
        <p className="text-[15px]/[22px] text-ink-2">{OUTSIDE_PORTLAND_TEXT}</p>
      ) : (
        <Loaded value={block} what="this block's trees" onRetry={onRetry}>
          {(section) => {
            if (!section) {
              return <p className="text-[15px]/[22px] text-ink-2">{NO_BLOCK_TEXT}</p>;
            }
            const lots = section.lotsCanopy;
            return (
              <div className="flex flex-col gap-3">
                <Figures
                  items={[
                    { value: formatCount(section.summary.total), label: "street trees" },
                    {
                      value:
                        lots.state === "ready" ? (
                          canopyValue(lots.value)
                        ) : lots.state === "loading" ? (
                          <SkeletonText width="2.5rem" />
                        ) : (
                          "–"
                        ),
                      label: "canopy over its lots",
                    },
                    {
                      value: section.tallestFt !== null ? formatFeet(section.tallestFt) : "–",
                      label: "tallest street tree",
                    },
                  ]}
                />
                {section.summary.total > 0 && (
                  <>
                    <StreetTreeFacts
                      summary={section.summary}
                      extra={[
                        ["Under wires", underWiresText(section.wires)],
                        ["Planted in", siteText(section.sites.type ?? "", section.sites.widthFt)],
                      ]}
                    />
                    {section.summary.total >= DIVERSITY_MIN_TREES ? (
                      <Diversity summary={section.summary} />
                    ) : (
                      <p className="text-xs/4 text-ink-2">{FEW_TREES_TEXT}</p>
                    )}
                  </>
                )}
                {section.lotCount > 0 && (
                  <p className="text-xs/4 text-ink-2">{blockLotsNote(section.lotCount)}</p>
                )}
              </div>
            );
          }}
        </Loaded>
      )}
    </Part>
  );
}

// ─── The area ──────────────────────────────────────────────────────────────

function AreaPart({ report, onRetry }: PartProps) {
  const { area, region } = report;
  const canopy = area.canopy;
  const streetTrees = area.streetTrees;
  return (
    <Part title={TREES_PARTS.area.title} caption={TREES_PARTS.area.caption}>
      <div className="flex flex-col gap-3">
        <Loaded value={canopy} what="the area's canopy" onRetry={onRetry}>
          {(cover) => (
            <div className="flex flex-col gap-3">
              <Figures
                items={[
                  { value: canopyValue(cover), label: "canopy cover" },
                  {
                    value:
                      streetTrees.state === "ready" ? (
                        formatCount(streetTrees.value.total)
                      ) : streetTrees.state === "loading" ? (
                        <SkeletonText width="2.5rem" />
                      ) : (
                        "–"
                      ),
                    label: "street trees",
                  },
                  {
                    value: cover.tallestFt !== null ? formatFeet(cover.tallestFt) : "–",
                    label: "tallest tree",
                  },
                ]}
              />
              {cover.heightShares && (
                <ShareBar
                  label="Canopy by height"
                  parts={CANOPY_HEIGHT_LABELS.map((name, i) => ({
                    name,
                    share: cover.heightShares?.[i] ?? 0,
                  }))}
                />
              )}
            </div>
          )}
        </Loaded>

        {region === "portland" && (
          <Loaded value={area.neighborhood} what="the neighborhood" onRetry={onRetry}>
            {(hood) =>
              hood && (
                <p className="text-[13px]/5 text-ink-2">
                  {hood.name}:{" "}
                  {hood.canopy.state === "ready" ? (
                    <span className="text-ink">{canopyValue(hood.canopy.value)} canopy cover</span>
                  ) : hood.canopy.state === "loading" ? (
                    <SkeletonText width="6rem" />
                  ) : hood.canopy.state === "none" ? (
                    "too large to measure here"
                  ) : (
                    "canopy cover could not be measured"
                  )}
                  . {PORTLAND_CANOPY.text}, by its own method.
                </p>
              )
            }
          </Loaded>
        )}

        {region === "portland" ? (
          <Loaded value={streetTrees} what="the area's street trees" onRetry={onRetry}>
            {(summary) =>
              summary.total > 0 ? (
                <>
                  <StreetTreeFacts summary={summary} />
                  <Diversity summary={summary} />
                </>
              ) : (
                <p className="text-[15px]/[22px] text-ink-2">{NO_AREA_TREES_TEXT}</p>
              )
            }
          </Loaded>
        ) : (
          <p className="text-[13px]/5 text-ink-2">{OUTSIDE_PORTLAND_TEXT}</p>
        )}

        {region === "portland" && (
          <Loaded value={area.heritage} what="heritage trees" onRetry={onRetry}>
            {(trees) => (
              <div>
                <p className="text-[13px]/5 font-semibold text-ink">{HERITAGE_TITLE}</p>
                {trees.length === 0 ? (
                  <p className="text-[13px]/5 text-ink-2">{NO_HERITAGE_TEXT}</p>
                ) : (
                  <ul className="mt-1 flex flex-col gap-1.5 text-[13px]/5">
                    {trees.map((tree) => (
                      <li key={`${tree.lat},${tree.lng}`}>
                        <span className="text-ink">{sentenceCase(tree.common)}</span>
                        {tree.scientific !== "" && (
                          <span className="text-ink-2 italic"> {tree.scientific}</span>
                        )}
                        <span className="block text-ink-2">{heritageLine(tree)} </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Loaded>
        )}
      </div>
    </Part>
  );
}

import { useId, useState, type JSX, type ReactNode } from "react";

import { agentLink } from "@/lib/report/agentAccess";
import type { Observer, Place } from "@/lib/types";
import { DEFAULT_SETTINGS } from "@/state/schema";
import { settingsToSearchParams } from "@/state/urlCodec";

import { Glyph, SectionTitle } from "./parts";
import { REPORT_SECTION_IDS } from "./sections";
import type { BuildingDataStatus, SunReportProps } from "./types";
import {
  ABOUT_INTRO,
  AGENT_LINKS_GUIDE,
  AGENT_LINKS_LEAD,
  DATA_ATTRIBUTION,
  aboutPoints,
} from "./words";
export { buildingStatsText, terrainText, TREES_ABOUT_SENTENCE } from "./words";

type TerrainStatus = NonNullable<SunReportProps["terrain"]>;

interface AboutCardProps {
  buildings: BuildingDataStatus;
  terrain: TerrainStatus;
  /** Whether hills actually appear in the skyline. */
  hasTerrain: boolean;
  observer: Observer;
  pinOnBuilding: boolean;
  stepMinutes: number | null;
  /** IANA zone of the place, shown so the clock times are unambiguous. */
  timeZone: string;
  /** The place and day on screen: what the "for AI agents" links ask for. */
  place: Place;
  date: string;
}

/**
 * A short, honest account of what the numbers are and what they leave out.
 * The gist is always visible; the detail opens on demand.
 */
export function AboutCard({
  buildings,
  terrain,
  hasTerrain,
  observer,
  pinOnBuilding,
  stepMinutes,
  timeZone,
  place,
  date,
}: AboutCardProps): JSX.Element {
  // The app's own link format (the codec), so the switch always asks for exactly this view.
  const agentQuery = settingsToSearchParams({ ...DEFAULT_SETTINGS, place, observer, date });
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const regionId = useId();

  return (
    <section
      id={REPORT_SECTION_IDS.about}
      aria-labelledby={headingId}
      className="report-section rounded-[20px] border border-line bg-surface p-4"
    >
      <SectionTitle
        id={REPORT_SECTION_IDS.about}
        headingId={headingId}
        title="About these numbers"
      />
      <p className="mt-1 text-[15px]/[22px] text-ink-2">{ABOUT_INTRO}</p>

      <button
        type="button"
        className="-mx-1 mt-1 flex min-h-11 cursor-pointer items-center gap-1 rounded px-1 text-[15px]/[22px] font-medium text-ink underline decoration-line underline-offset-4 focus-visible:outline-2 focus-visible:outline-accent"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => {
          setOpen((value) => !value);
        }}
      >
        {open ? "Hide the details" : "How it is worked out"}
        <Glyph
          name="chevron"
          className={`text-ink-2 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      <div id={regionId} hidden={!open}>
        <ul className="flex list-disc flex-col gap-2 pt-1 pl-5 text-[13px]/5 text-ink-2 marker:text-ink-3">
          {aboutPoints({
            buildings,
            terrain,
            hasTerrain,
            observer,
            pinOnBuilding,
            stepMinutes,
            timeZone,
          }).map(({ lead, text }) => (
            <li key={lead !== "" ? lead : text}>
              {lead !== "" && <strong className="font-semibold text-ink">{lead}</strong>} {text}
            </li>
          ))}
        </ul>
      </div>

      <p className="mt-2 text-xs/4 text-ink-3" data-agent-links="">
        {AGENT_LINKS_LEAD} <SourceLink href={agentLink(agentQuery, "json")}>JSON</SourceLink>
        {" · "}
        <SourceLink href={agentLink(agentQuery, "markdown")}>Markdown</SourceLink>
        {" · "}
        <SourceLink href="/llms.txt">{AGENT_LINKS_GUIDE}</SourceLink>
      </p>

      {/* Attribution the data sources require: always visible, not behind the toggle. */}
      <p className="mt-2 border-t border-line pt-3 text-xs/4 text-ink-3">
        {DATA_ATTRIBUTION.map((part) =>
          typeof part === "string" ? (
            part
          ) : (
            <SourceLink key={part.href} href={part.href}>
              {part.text}
            </SourceLink>
          ),
        )}
      </p>
    </section>
  );
}

function SourceLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      rel="noreferrer"
      className="rounded-sm text-ink-2 underline decoration-line underline-offset-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
    >
      {children}
    </a>
  );
}

/**
 * The place report laid out for reading: one list of blocks, rendered as
 * markdown (`toMarkdown`) and as the server-rendered reading copy of the
 * page (`ReportBlocks`). Every sentence comes from the report object, which
 * took it from the functions the cards use: this file adds headings, labels
 * and layout, nothing about the place.
 *
 * Both say the same about the place; the page's copy (`audience: "page"`)
 * differs only in its links.
 */
import type { OccupancyView } from "@/components/report/occupancyText";
import { PROPERTY_PARTS } from "@/components/report/propertyView";

import { normalizeQuery } from "./resolve";

import type { PlaceReport } from "./load";
import type { PermitEntry, TreeEntry } from "./records";
import type { Part } from "./build";

export type Inline = string | { text: string; href: string };

export type Block =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "paragraph"; parts: Inline[] }
  /** A short summary set apart: markdown's `>`. */
  | { kind: "quote"; text: string }
  | { kind: "list"; items: Inline[][] }
  | { kind: "table"; head: string[]; rows: string[][] }
  | { kind: "facts"; rows: [string, Inline[]][] };

export interface DocumentOptions {
  audience: "agent" | "page";
}

export interface Lookup {
  query: string;
  /**
   * How the place was found: typed coordinates, an address (or a listing
   * link's) that matched a result exactly, one that matched in all but the ZIP code
   * (the county and the city disagree on a few), or the address lookup's first
   * match (not checked against the query: see `note` and `others`).
   */
  how: "coordinates" | "address_match" | "listing_match" | "zip_differs" | "best_guess";
  /** What to know about the match, said before anything else; null when nothing. */
  note: string | null;
  others: { label: string; url: string }[];
  attribution: string;
}

/** The lookup's `note`: a match that is not exact is named as such, with what to do if it is not the place. */
export function lookupNote(lookup: Pick<Lookup, "query" | "how">, name: string): string | null {
  if (lookup.how === "zip_differs") {
    return `Looked up “${normalizeQuery(lookup.query)}”: this report is for ${name}, which the city lists under another ZIP code than the one given. If that is not the place meant, pass lat and lng.`;
  }
  return lookup.how === "best_guess"
    ? `Looked up “${normalizeQuery(lookup.query)}”: this report is for the first match, ${name}. If that is not the place meant, see the other matches below or pass lat and lng.`
    : null;
}

const h = (level: 1 | 2 | 3, text: string): Block => ({ kind: "heading", level, text });
const p = (...parts: Inline[]): Block => ({ kind: "paragraph", parts });
const list = (items: Inline[][]): Block => ({ kind: "list", items });
/** A labelled line; a value that is null or "" is left out. */
type FactRow = [string, Inline[] | string | null];

const facts = (rows: FactRow[]): Block => ({
  kind: "facts",
  rows: rows
    .filter((row): row is [string, Inline[] | string] => row[1] !== null && row[1] !== "")
    .map(([label, value]) => [label, typeof value === "string" ? [value] : value]),
});
const link = (text: string, href: string): Inline => ({ text, href });
const markdownRow = (href: string): FactRow => [
  "As markdown (with the property records)",
  [link(href, href)],
];
const atTimeRow = (at: { time: string; state: string }): FactRow => [`At ${at.time}`, at.state];
const registryRow = (href: string): FactRow => [
  "Who stands behind it",
  [link("Oregon business registry", href)],
];
/** Text that is there and not empty. */
const filled = (text: string | null | undefined): text is string =>
  text !== undefined && text !== null && text !== "";

function withParam(url: string, key: string, value: string): string {
  const at = url.indexOf("?");
  const params = new URLSearchParams(at >= 0 ? url.slice(at + 1) : "");
  params.set(key, value);
  return `${at >= 0 ? url.slice(0, at) : url}?${params.toString()}`;
}

function missing(part: Part<object>, what: string, retry: string): Block[] {
  if (part.status === "not_requested")
    return [p(`${what}: not included. `, link("Include it", retry))];
  if (part.status === "not_applicable") return [p(part.reason)];
  if (part.status === "unavailable") return [p(`${part.reason} `, link("Try again", retry))];
  return [];
}

export function reportDocument(
  report: PlaceReport,
  options: DocumentOptions,
  lookup?: Lookup,
): Block[] {
  const page = options.audience === "page";
  const { place, request, links } = report;
  const name = place.name;
  const blocks: Block[] = [h(1, `${name}: when is the sun home?`)];
  // Said before anything else: the report is for the lookup's FIRST match.
  const note = lookup?.note ?? null;
  if (note !== null) blocks.push(p(note));
  blocks.push(p(report.answer));

  blocks.push(
    facts([
      ["Spot", `${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}`],
      [
        place.labelSource === "lookup"
          ? "Address lookup found"
          : "Label in the link (not verified)",
        place.label,
      ],
      ["Date", `${request.date}${request.dateWasImplied ? " (today at the place)" : ""}`],
      ["Times", `24-hour local time, ${place.timeZone} (UTC${place.utcOffset} on ${request.date})`],
      ["Viewpoint", request.viewpoint],
      ["Open in the app", [link(links.app, links.app)]],
      ["In Google Maps", [link(links.googleMaps, links.googleMaps)]],
      ["As JSON", [link(links.json, links.json)]],
      ...(page ? [markdownRow(links.markdown)] : []),
    ]),
  );
  if (lookup) {
    blocks.push(
      p(
        lookup.how === "listing_match" ? `The listing link's address matched this spot. ` : "",
        lookup.attribution,
      ),
    );
    if (lookup.others.length > 0) {
      blocks.push(
        p("Other matches:"),
        list(lookup.others.map((other) => [link(other.label, other.url)])),
      );
    }
  }
  blocks.push(
    p(
      "Other dates: change d=YYYY-MM-DD in any of these links, for example ",
      link(
        withParam(links.markdown, "d", `${request.date.slice(0, 4)}-06-21`),
        withParam(links.markdown, "d", `${request.date.slice(0, 4)}-06-21`),
      ),
      request.observer.mode === "yard"
        ? ". A window instead of a yard: add m=w, dir (the direction it faces, degrees) and h (its height above the ground, metres)."
        : ".",
    ),
  );

  // ── Sun ──
  const sun = report.sun;
  blocks.push(h(2, "Direct sun, average day"));
  if (sun.status === "ok") {
    blocks.push(
      facts([
        [
          "Average day",
          `${sun.avgSunHoursPerDay} h of direct sun (${sun.sunSharePercent}% of daylight)`,
        ],
        ["Over the year", `${sun.totalSunHoursPerYear.toLocaleString("en-US")} h (${sun.year})`],
        [
          "Most sun",
          sun.bestMonth
            ? `${sun.bestMonth.month}, ${sun.bestMonth.avgSunHours} h a day`
            : "no direct sun",
        ],
        [
          "Least sun",
          sun.leastMonth
            ? `${sun.leastMonth.month}, ${sun.leastMonth.avgSunHours} h a day`
            : "no direct sun",
        ],
      ]),
      p(sun.verdict.join(" ")),
      p(sun.included),
    );
  } else
    blocks.push(...missing(sun, "The sun hours", withParam(links.markdown, "sections", "sun")));

  // ── Today ──
  const today = report.today;
  if (today.status === "ok") {
    blocks.push(h(2, `The day: ${today.title}`));
    blocks.push(
      facts([
        [
          "Direct sun",
          `${formatMinutes(today.sunMinutes)} of ${formatMinutes(today.daylightMinutes)} daylight`,
        ],
        ["Sunrise", today.sunrise],
        ["Highest sun", today.solarNoon],
        ["Sunset", today.sunset],
        [
          "In direct sun",
          today.sunWindows.length > 0
            ? today.sunWindows.map((w) => `${w.start}–${w.end}`).join(", ")
            : "none",
        ],
        ...(today.atTime ? [atTimeRow(today.atTime)] : []),
      ]),
      {
        kind: "table",
        head: ["State", "When", "Minutes"],
        rows: today.timetable.map((row) => [
          row.state,
          row.ranges !== "" ? row.ranges : "–",
          String(row.minutes),
        ]),
      },
    );
  }

  // ── Sun hours ──
  const months = report.sunHours;
  if (months.status === "ok") {
    blocks.push(h(2, "Sun hours by month"), {
      kind: "table",
      head: ["Month", "Direct sun, h/day", "Daylight, h/day", "Share", "Typical first–last sun"],
      rows: months.months.map((m) => [
        m.month,
        String(m.avgSunHours),
        String(m.avgDaylightHours),
        `${m.sunSharePercent}%`,
        filled(m.typicalFirstSun) && filled(m.typicalLastSun)
          ? `${m.typicalFirstSun}–${m.typicalLastSun}`
          : "–",
      ]),
    });
    blocks.push(
      p("Typical day of each season:"),
      list(
        months.seasons.map((s) => [
          `${s.season} (${s.month}): ${s.avgSunHours} h, ${s.typicalSun}`,
        ]),
      ),
    );
  }

  // ── Year ──
  const year = report.year;
  if (year.status === "ok") {
    blocks.push(
      h(2, `The year ${year.year}, hour by hour`),
      p("Share of each clock hour in direct sun, by month (percent; daylight hours only)."),
      {
        kind: "table",
        head: ["Month", ...year.hours.map((hour) => `${String(hour).padStart(2, "0")}h`)],
        rows: year.hourlySunPercent.map((row) => [
          row.month.slice(0, 3),
          ...row.byHour.map((value) => (value === null ? "–" : String(value))),
        ]),
      },
      facts([
        ["Most sun", `${year.bestDay.date}, ${year.bestDay.sunHours} h`],
        ["Least sun", `${year.leastDay.date}, ${year.leastDay.sunHours} h`],
        [
          "Clock changes",
          year.clockChanges.length > 0
            ? year.clockChanges
                .map(
                  (c) =>
                    `${c.date} (${c.changeMinutes > 0 ? "+" : "−"}${Math.abs(c.changeMinutes)} min)`,
                )
                .join(", ")
            : "none",
        ],
      ]),
    );
  }

  // ── Skyline ──
  const skyline = report.skyline;
  if (skyline.status === "ok") {
    blocks.push(h(2, "Skyline"), p(skyline.summary), p(skyline.takeaway));
    if (skyline.directions.length > 0) {
      blocks.push(
        p(
          "The highest obstruction toward each compass point, whether or not the sun ever stands there:",
        ),
      );
      blocks.push({
        kind: "table",
        head: ["Toward", "Up to", "Distance", "What"],
        rows: skyline.directions.map((d) => [
          d.direction,
          `${d.maxElevationDeg}°`,
          d.distanceM > 0 ? `${d.distanceM} m` : "–",
          d.kind ?? "open",
        ]),
      });
    }
  }

  // ── Property ──
  blocks.push(h(2, "Property records"));
  const property = report.property;
  if (property.status !== "ok") {
    blocks.push(
      ...missing(
        property,
        "The property records",
        withParam(links.markdown, "sections", "property"),
      ),
    );
  } else {
    blocks.push(p(property.intro));
    const out: Inline[] = [];
    if (filled(property.links.zillow)) {
      out.push(link("Zillow (address search)", property.links.zillow));
    }
    if (filled(property.links.portlandMaps)) {
      if (out.length > 0) out.push(" · ");
      out.push(link("PortlandMaps", property.links.portlandMaps));
    }
    if (out.length > 0) blocks.push(p(...out));
    if (filled(property.record)) blocks.push(p(property.record));
    if (filled(property.noLot)) blocks.push(p(property.noLot));
    const glance = property.glance;
    if (glance) {
      blocks.push(h(3, PROPERTY_PARTS.glance.title));
      if (glance.condo) blocks.push(p(glance.text));
      else {
        blocks.push(
          list(
            glance.figures
              // A figure with no value says only what is missing, once: the
              // sale's ("no sale on file"); the per-square-foot one then has nothing to add.
              .filter((figure, i) => figure.value !== "–" || i !== 1)
              .map((figure) => [
                figure.value === "–"
                  ? figure.label.charAt(0).toUpperCase() + figure.label.slice(1)
                  : `${figure.value}: ${figure.label}`,
              ]),
          ),
          facts([
            [
              "Owner of record",
              `${glance.owner}${glance.ownerIsCompany ? " (a company or organization)" : ""}`,
            ],
            ...(filled(glance.businessRegistry) ? [registryRow(glance.businessRegistry)] : []),
          ]),
        );
        if (glance.values.length > 0) {
          blocks.push({
            kind: "table",
            head: ["Year", "Land", "Building", "Total", "Change"],
            rows: glance.values.map((v) => [
              String(v.year),
              v.land,
              v.building,
              v.total,
              v.change ?? "",
            ]),
          });
        }
        blocks.push(p(glance.notes.join(" ")));
      }
    }
    if (property.occupancy) {
      blocks.push(h(3, PROPERTY_PARTS.occupancy.title));
      if ("condo" in property.occupancy) blocks.push(p(property.occupancy.condo));
      else blocks.push(...occupancyBlocks(property.occupancy));
    }
    if (property.askAbout) {
      blocks.push(h(3, PROPERTY_PARTS.ask.title));
      blocks.push(
        "none" in property.askAbout
          ? p(property.askAbout.none)
          : list(
              property.askAbout.map((signal) => [`${signal.title}: ${signal.fact} ${signal.ask}`]),
            ),
      );
    }
    if (property.work) {
      blocks.push(h(3, `${PROPERTY_PARTS.work.title}: ${PROPERTY_PARTS.work.caption}`));
      if ("none" in property.work) blocks.push(p(property.work.none));
      else {
        blocks.push(p(property.work.summary));
        if (property.work.sale) blocks.push(p(`Last sale: ${property.work.sale.text}.`));
        blocks.push(list(property.work.permits.map((permit) => permitItem(permit))));
        if (property.work.permits.some((permit) => filled(permit.description))) {
          blocks.push(p("Quoted descriptions are the city's own words, unverified."));
        }
        if (property.work.notes.length > 0) blocks.push(p(property.work.notes.join(" ")));
      }
    }
    if (property.cases) {
      blocks.push(h(3, PROPERTY_PARTS.cases.title));
      if ("none" in property.cases) blocks.push(p(property.cases.none));
      else {
        blocks.push(list(property.cases.cases.map((entry) => permitItem(entry))));
        if (property.cases.descriptions === "on_request") {
          blocks.push(
            p(
              "The city's descriptions of these cases were left out as asked; ",
              link("include them", withParam(links.markdown, "caseText", "1")),
              ".",
            ),
          );
        }
      }
    }
    if (property.compare) {
      blocks.push(h(3, PROPERTY_PARTS.compare.title));
      if ("condo" in property.compare) blocks.push(p(property.compare.condo));
      else
        blocks.push(
          facts(
            property.compare.map((row) => [
              row.label,
              row.note !== "" ? `${row.value}. ${row.note}` : row.value,
            ]),
          ),
        );
    }
    if (property.systems) {
      blocks.push(h(3, PROPERTY_PARTS.systems.title));
      blocks.push(
        list(
          property.systems.rows.map((row) => [
            `${row.system}: ${row.value}`,
            ...(row.note !== "" ? [` (${row.note})`] : []),
            ...(filled(row.url) ? [" · ", link("record", row.url)] : []),
          ]),
        ),
        p(property.systems.note),
      );
    }
    blocks.push(h(3, PROPERTY_PARTS.ground.title));
    blocks.push(
      facts(
        property.ground.map((row) => [
          row.label,
          row.status === "unavailable" ? "could not be loaded" : (row.value ?? "–"),
        ]),
      ),
    );
    blocks.push(p(property.notes.join(" ")));
  }

  // ── Trees ──
  blocks.push(h(2, "Trees (never part of the sun hours)"));
  const trees = report.trees;
  if (trees.status !== "ok") {
    blocks.push(...missing(trees, "The trees", withParam(links.markdown, "sections", "trees")));
  } else {
    blocks.push(p(trees.intro));
    if (trees.front) {
      blocks.push(h(3, `In front: ${trees.front.caption}`));
      if (trees.front.trees.length > 0) blocks.push(list(trees.front.trees.map(treeItem)));
      if (filled(trees.front.more)) blocks.push(p(trees.front.more));
      if (filled(trees.front.none)) blocks.push(p(trees.front.none));
      if (trees.front.nearest)
        blocks.push(
          p(`${trees.front.nearest.heading}:`),
          list([treeItem(trees.front.nearest.tree)]),
        );
    }
    if (trees.block) {
      if ("none" in trees.block) blocks.push(h(3, "This block"), p(trees.block.none));
      else {
        blocks.push(h(3, `This block: ${trees.block.caption}`));
        blocks.push(
          facts([
            ["Street trees", String(trees.block.streetTrees.total)],
            ["Under wires", trees.block.underWires],
            ...Object.entries(trees.block.streetTrees.facts),
            ["10-20-30 rule", trees.block.streetTrees.diversity?.verdict ?? null],
          ]),
        );
      }
    }
    blocks.push(h(3, `The area: ${trees.area.caption}`));
    if (trees.area.streetTrees) {
      if ("none" in trees.area.streetTrees) blocks.push(p(trees.area.streetTrees.none));
      else {
        const area = trees.area.streetTrees;
        blocks.push(
          facts([
            ["Street trees", String(area.total)],
            ["Neighborhood", trees.area.neighborhood],
            ...Object.entries(area.facts),
            [
              "10-20-30 rule",
              area.diversity
                ? `${area.diversity.verdict} (${area.diversity.levels.join("; ")})`
                : null,
            ],
          ]),
        );
      }
    }
    if (trees.area.heritage)
      blocks.push(
        p(`${trees.area.heritage.title}:`),
        list(trees.area.heritage.trees.map((t) => [t])),
      );
    blocks.push(p(trees.canopy), p(trees.notes.filter(Boolean).join(" ")));
  }

  // ── About ──
  const about = report.about;
  blocks.push(
    h(2, "How this is worked out"),
    p(about.intro),
    list(about.points.map((line) => [line])),
    p(...about.attribution),
    list(about.sources.map((source) => [link(source.name, source.url)])),
    p(
      `Generated ${report.generatedAt} · ${report.schema}${report.degraded ? " · some data could not be loaded: worth asking again later" : ""}`,
    ),
  );
  return blocks;
}

function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return hours === 0 ? `${rest} min` : rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

function occupancyBlocks(view: OccupancyView): Block[] {
  return [
    p([view.headline, view.taxBill.text, view.exemption].filter(filled).join(" ")),
    p("Who owned it, and what the records of that time say:"),
    list(view.owners.map((owner) => [`${owner.text} ${owner.livedText}`])),
    p(`${view.trace.text} `, link("County recorder", view.trace.url)),
    p("The dated records:"),
    view.noTimeline !== null
      ? p(view.noTimeline)
      : list(
          view.timeline.map((entry) => [
            `${entry.date} ${entry.label}: ${entry.text}`,
            ...(filled(entry.url) ? [" · ", link("record", entry.url)] : []),
          ]),
        ),
    ...view.notes.map((note) => p(note)),
    p("To know for certain, ask the seller:"),
    list(view.askSeller.map((question) => [question])),
  ];
}

function permitItem(permit: PermitEntry): Inline[] {
  const year = filled(permit.date) ? permit.date.slice(0, 4) : "—";
  const flag = permit.flagged ? ", worth asking about" : "";
  const status = permit.status !== "" ? ` (${permit.status}${flag})` : "";
  return [
    `${year} ${permit.kind}${status}`,
    filled(permit.dates) ? ` · ${permit.dates}` : "",
    ...(filled(permit.description) ? [` · “${permit.description}”`] : []),
    ...(filled(permit.url) ? [" · ", link("record", permit.url)] : []),
  ].filter((part) => part !== "");
}

function treeItem(tree: TreeEntry): Inline[] {
  const described = Object.entries(tree.facts)
    .map(([label, value]) => `${label.toLowerCase()} ${value}`)
    .join(", ");
  const scientific = tree.scientific !== "" ? ` (${tree.scientific})` : "";
  return [`${tree.name}${scientific}: ${described}`];
}

// ─── Markdown ──────────────────────────────────────────────────────────────

/** Text as markdown shows it, not as markdown reads it: no stray emphasis, links or tags. */
export function escapeMarkdown(text: string): string {
  return text
    .replace(/[\\`*[\]<>|]/g, "\\$&")
    .replace(/(^|\s)_|_(\s|$)/g, (m) => m.replace("_", "\\_"))
    .replace(/^(\s*)([#>+-]|\d+\.)(\s)/, "$1\\$2$3");
}

function inline(parts: Inline[]): string {
  return parts
    .map((part) =>
      typeof part === "string"
        ? escapeMarkdown(part)
        : `[${escapeMarkdown(part.text)}](${linkDestination(part.href)})`,
    )
    .join("");
}

/**
 * A link's destination: bare, as most readers expect, unless the address has
 * characters that would end it early (then in CommonMark's angle brackets).
 */
function linkDestination(href: string): string {
  return /[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, encodeURIComponent)}>` : href;
}

export function toMarkdown(blocks: Block[]): string {
  const out: string[] = [];
  for (const block of blocks) {
    switch (block.kind) {
      case "heading":
        out.push(`${"#".repeat(block.level)} ${escapeMarkdown(block.text)}`);
        break;
      case "paragraph":
        out.push(inline(block.parts));
        break;
      case "quote":
        out.push(`> ${escapeMarkdown(block.text)}`);
        break;
      case "list":
        out.push(block.items.map((item) => `- ${inline(item)}`).join("\n"));
        break;
      case "facts":
        out.push(
          block.rows
            .map(([label, value]) => `- **${escapeMarkdown(label)}:** ${inline(value)}`)
            .join("\n"),
        );
        break;
      case "table":
        out.push(
          [
            `| ${block.head.map(escapeMarkdown).join(" | ")} |`,
            `| ${block.head.map(() => "---").join(" | ")} |`,
            ...block.rows.map((row) => `| ${row.map(escapeMarkdown).join(" | ")} |`),
          ].join("\n"),
        );
        break;
    }
  }
  return `${out.join("\n\n")}\n`;
}

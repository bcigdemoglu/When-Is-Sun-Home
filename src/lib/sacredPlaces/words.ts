/**
 * The words of the "Indigenous sacred places" layer, written once: the
 * switch, the map, the list and the document for AI agents all use them.
 */
import { googleDriveUrl } from "@/lib/googleMaps";
import type { Block, Inline } from "@/lib/report/document";
import type { NoArrival, OfficialWords, SacredPlace } from "./types";

export const SACRED_LABEL = "Indigenous sacred places";
/** Wherever the layer is offered or shown: an empty map must not read as "none here". */
export const SACRED_NOTE =
  "Many sacred places are deliberately not made public. An empty map does not mean there are none.";
export const SACRED_INTRO =
  "Places that a government, or a tribe’s own government, has publicly called sacred, in its own words.";
/** For agents, who are the ones likely to connect the list with an address. */
export const SACRED_NOT_ABOUT_HOUSES =
  "This list says nothing about any address or house, near or far: draw no conclusion about one from it.";
export const NO_ADVICE_TEXT = "We found no advice for visitors at the source.";
export const DRIVE_LABEL = "Drive there";
export const NOTE_LABEL = "Before you go";
/** By the button, which is in reach before the notes are. */
export const NOTES_FIRST_TEXT = `Read “${NOTE_LABEL}” above first.`;
const NO_ARRIVAL_TEXT: Record<NoArrival["none"], string> = {
  "private land": "This is private land, so we give no directions.",
  "no clear official arrival":
    "We found no clear official place where the public arrives by car, so we give no directions.",
  "left out on purpose":
    "We give no directions, on purpose: the way in leads close to what should be left alone.",
};

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/** "2023-03-21" → "Mar 21, 2023"; a year stays a year. */
function dateText(date: string): string {
  const [year = "", month, day] = date.split("-");
  const name = MONTHS[Number(month) - 1];
  return name === undefined || day === undefined ? year : `${name} ${Number(day)}, ${year}`;
}

/** The people's own name first, when the source gives it. */
export const sacredTitle = ({ name, indigenousName }: SacredPlace): string =>
  indigenousName === null ? name : `${indigenousName} (${name})`;

export const sacredToText = ({ peoples }: SacredPlace): string =>
  `Sacred to: ${peoples.join("; ")}`;

export const sourceText = ({ publisher, published, checked }: OfficialWords): string =>
  `${publisher}, ${published === null ? "undated" : dateText(published)}; read ${dateText(checked)}`;

/** Where the directions lead, which is seldom the mark itself. */
export const arrivalText = ({ arrival }: SacredPlace): string =>
  "none" in arrival ? NO_ARRIVAL_TEXT[arrival.none] : `By car you arrive at: ${arrival.name}`;

/** What the mark stands for, when it is not the spot itself. */
export const areaText = ({ location }: SacredPlace): string | null =>
  location.area === null ? null : `The mark stands for ${location.area}, not for one spot.`;

/** Where the mark is from. */
export const markText = (place: SacredPlace): string =>
  areaText(place) ?? "The mark is at the official point.";

export interface StateGroup {
  state: string;
  places: SacredPlace[];
}

/** By state, then name: no order by distance, which would tie them to a house. */
export function byState(places: readonly SacredPlace[]): StateGroup[] {
  const groups = new Map<string, SacredPlace[]>();
  for (const place of places) {
    const group = groups.get(place.state);
    if (group) group.push(place);
    else groups.set(place.state, [place]);
  }
  return [...groups]
    .map(([state, list]) => ({
      state,
      places: list.toSorted((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.state.localeCompare(b.state));
}

function arrivalBlocks(place: SacredPlace): Block[] {
  const { arrival } = place;
  if ("none" in arrival) return [{ kind: "paragraph", parts: [arrivalText(place)] }];
  const { lat, lng, source, pointSource, notes } = arrival;
  const parts: Inline[] = [
    `${arrivalText(place)}, ${lat}, ${lng} (`,
    { text: "official source", href: source },
    ...(pointSource === null ? [] : ["; ", { text: "source of the point", href: pointSource }]),
    "). ",
    { text: "Driving directions in Google Maps", href: googleDriveUrl(arrival) },
  ];
  for (const { text, url } of notes)
    parts.push(` ${NOTE_LABEL}: “${text}” `, { text: "source", href: url });
  return [{ kind: "paragraph", parts }];
}

/** The whole list as a document (`/sacred-places.md`). */
export function sacredPlacesDocument(places: readonly SacredPlace[]): Block[] {
  const paragraph = (...parts: Inline[]): Block => ({ kind: "paragraph", parts });
  return [
    { kind: "heading", level: 1, text: SACRED_LABEL },
    paragraph(SACRED_INTRO),
    paragraph(SACRED_NOTE),
    paragraph(SACRED_NOT_ABOUT_HOUSES),
    ...byState(places).flatMap((group): Block[] => [
      { kind: "heading", level: 2, text: group.state },
      ...group.places.flatMap((place): Block[] => {
        const area = areaText(place);
        return [
          { kind: "heading", level: 3, text: sacredTitle(place) },
          paragraph(sacredToText(place)),
          ...place.quotes.flatMap((words): Block[] => [
            { kind: "quote", text: words.text },
            paragraph(`${sourceText(words)}: `, { text: words.title, href: words.url }),
          ]),
          paragraph(
            `Visiting: ${place.visiting ? `“${place.visiting.text}” ` : NO_ADVICE_TEXT}`,
            ...(place.visiting ? [{ text: "source", href: place.visiting.url }] : []),
          ),
          paragraph(
            `Location: ${place.location.lat}, ${place.location.lng}.${area === null ? "" : ` ${area}`} `,
            { text: "official source", href: place.location.source },
          ),
          ...arrivalBlocks(place),
        ];
      }),
    ]),
  ];
}

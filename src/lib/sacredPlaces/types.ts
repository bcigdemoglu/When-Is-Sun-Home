/**
 * The places drawn by the "Indigenous sacred places" layer.
 *
 * There is no official list of sacred places, on purpose: the law lets
 * agencies withhold them, and tribes ask that they are not mapped. So this is
 * a short list checked by hand, and a place is in it only when ALL of these
 * hold (the product owner's rule: "only public and official, none else"):
 *
 *  1. A government (federal, state, county or city), or a tribe's own
 *     government, says in its own voice that the place is sacred or used for
 *     prayer or ceremony, and for whom. Not a public comment it repeats, not
 *     news, a museum, a charity or a wiki.
 *     The word is "sacred" (or "holy"): "spiritual" or "important" is not enough.
 *  2. The same kind of source shows the public where it is. Never work a
 *     location out from several sources, or be more precise than they are.
 *  3. Nothing marks it as restricted, and no tribe has been found to ask that
 *     it is not publicised or visited.
 *
 * Doubtful: leave it out, and out of the repository's history too, which is
 * public. When a source withdraws its words, or a tribe asks, take the place
 * out; never swap in an archived copy, and keep no list of what was removed.
 *
 * It says nothing about a house: it is never part of the report, the property
 * records or a link to a place (`boundary.test.ts`).
 */
export interface OfficialWords {
  /** Exactly as published; "…" where a sentence is cut. */
  text: string;
  publisher: string;
  title: string;
  url: string;
  /** When it was published or last updated, ISO date or year; null: undated. */
  published: string | null;
  /** The day the words were last read at the source. */
  checked: string;
}

export interface SacredPlace {
  id: string;
  /** The common name. */
  name: string;
  /** The people's own name, only when the official source gives it. */
  indigenousName: string | null;
  state: string;
  /** To whom it is sacred: only the peoples the source names, as it names them. */
  peoples: string[];
  /**
   * At least one. Where several peoples speak for a place, each in its own
   * words: never one people's claim over another's.
   */
  quotes: OfficialWords[];
  location: {
    /** For an area, rounded to 0.01° (about 1 km), so that it marks no spot in it. */
    lat: number;
    lng: number;
    /** The official page or service the point is from. */
    source: string;
    /** What the mark stands for when that is an area, "the whole monument"; null: the spot itself. */
    area: string | null;
  };
  /** What the people or the agency ask of visitors, in their words. */
  visiting: { text: string; url: string } | null;
  /** Where "Drive there" leads, or why there is no such button. */
  arrival: Arrival | NoArrival;
}

/**
 * The standard for every "Drive there" link (Google Maps, driving directions):
 * the one point where an official source receives the PUBLIC by car, a visitor
 * center, entrance, car park or viewpoint. Never the mark, which is often the
 * middle of a mountain.
 *
 *  - Within about 100 m of a public car park or entrance road, looked up on a
 *    map: never on a business or a house. An address found by a geocoder can be
 *    hundreds of metres off, and even an official "GPS" may be the campground's.
 *  - It goes against nothing in `visiting`, and leads past nothing to be left alone.
 *  - Any doubt: no directions (`NoArrival`).
 */
export interface Arrival {
  /** As the official source calls it, clear on its own. */
  name: string;
  lat: number;
  lng: number;
  /** The official page for people that names it and says how to get there, or where it is. */
  source: string;
  /**
   * Where the point itself is from, when that is another official page or
   * service. null: the same page, or an official service without a public page.
   */
  pointSource: string | null;
  /** The day the point and the page were last looked at. */
  checked: string;
  /**
   * What a driver must know first, in the official words. Only what holds from
   * year to year (a winter closure, a reservation, a road to avoid): nobody
   * takes down today's alert when it is over.
   */
  notes: { text: string; url: string }[];
}

export interface NoArrival {
  none: "private land" | "no clear official arrival" | "left out on purpose";
}

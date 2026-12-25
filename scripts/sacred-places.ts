/**
 * Reads every source of the "Indigenous sacred places" list again and says
 * whether the quoted words are still there (needs the network, so it is not
 * part of `pnpm check`):
 *
 *     pnpm exec tsx scripts/sacred-places.ts
 *
 *  found       nothing to do (set `checked` to today when all are)
 *  answers     an arrival's page is there; whether it still says so is read by eye
 *  changed     the page is there, the words are not: read it, update or remove
 *  gone        404 or 410: remove the place. Never use an archived copy: the
 *              words may have been withdrawn to protect it
 *  unreadable  refused, a robot check, an empty page, not answering or a PDF: read it by eye; proves nothing
 */
import { SACRED_PLACES } from "../src/lib/sacredPlaces/places";

const ENTITIES: Record<string, string> = { amp: "&", quot: '"', apos: "'", nbsp: " " };

/** Tags that do not end a word: "H<span>ō</span>naunau" is one. */
const INLINE_TAG = /<\/?(a|abbr|b|em|i|span|strong|sup|sub|u|font|wbr)\b[^>]*>/gi;

/** The page's words with one kind of space, quotation mark and dash. */
function plain(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(INLINE_TAG, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex: string, code: string) =>
      String.fromCodePoint(Number.parseInt(code, hex === "" ? 10 : 16)),
    )
    .replace(/&[lr]squo;|[\u2018\u2019]/g, "'")
    .replace(/&[lr]dquo;|[\u201C\u201D]/g, '"')
    .replace(/&[mn]dash;|[\u2010-\u2015]/g, "-")
    .replace(/&([a-z]+);/gi, (all, name: string) => ENTITIES[name.toLowerCase()] ?? all)
    .replace(/\u200B/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Every part of a quote cut with "…" stands on the page, in the quote's order. */
function has(page: string, words: string): boolean {
  let from = 0;
  for (const part of words.split("…").map(plain)) {
    const at = page.indexOf(part, from);
    if (at === -1) return false;
    from = at + part.length;
  }
  return true;
}

async function check(url: string, words: string): Promise<string> {
  try {
    const answer = await fetch(url, {
      headers: {
        "user-agent": "when-is-sun-home (source check)",
        // nps.gov sends a compressed page without its text.
        "accept-encoding": "identity",
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (answer.status === 404 || answer.status === 410) return "gone";
    const type = answer.headers.get("content-type") ?? "";
    // Not only errors: a "prove you are human" page is a 202.
    if (answer.status !== 200 || !/html|text/.test(type))
      return `unreadable (${answer.status} ${type})`;
    const page = plain(await answer.text());
    // Some sites send a script a page with nothing in it.
    if (page.length < 500) return "unreadable (an empty page)";
    return has(page, words) ? "found" : "changed";
  } catch (error) {
    return `unreadable (${String(error)})`;
  }
}

async function main(): Promise<void> {
  for (const { name, quotes, visiting, arrival } of SACRED_PLACES) {
    const checks = quotes.map(({ url, text }) => ({ what: "quote", url, text }));
    if (visiting) checks.push({ what: "visiting", ...visiting });
    if (!("none" in arrival)) {
      const { source, pointSource, notes } = arrival;
      // No quote to look for: only whether the page still answers.
      checks.push({ what: "arrival", url: source, text: "" });
      if (pointSource !== null) checks.push({ what: "arrival point", url: pointSource, text: "" });
      for (const note of notes) checks.push({ what: "before you go", ...note });
    }
    for (const { what, url, text } of checks) {
      const answer = await check(url, text);
      const result = text === "" && answer === "found" ? "answers" : answer;
      console.log(`${result.padEnd(10)} ${name}, ${what}: ${url}`);
      if (result === "gone" || result === "changed") process.exitCode = 1;
    }
  }
}

void main();

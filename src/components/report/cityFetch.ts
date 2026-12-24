/**
 * Asking the City of Portland's server (www.portlandmaps.com) and the
 * county's (www3.multco.us), for the report's Trees and Property sections. Each section has its own queue of
 * two questions at a time (`createCityFetcher`), so one section's questions
 * never wait behind the other's.
 *
 * The city's server turns a burst away (without the headers a browser needs
 * to read the refusal): a question that is turned away is asked again after
 * a short wait, as the regional photos are.
 */
import { createLimiter, fetchPicture } from "@/components/map/imagery";

const CITY_PARALLEL_REQUESTS = 2;
const CITY_RETRY_WAITS_MS: readonly number[] = [400, 1_200];
export type CityFetcher = (url: string, signal: AbortSignal) => Promise<unknown>;

/**
 * How long one host may take over one question, tries included. The county's
 * server adds to the report and must never hold it up: without its answer
 * the report says so and goes on.
 */
const ANSWER_LIMIT_MS: Readonly<Record<string, number>> = { "www3.multco.us": 4_000 };

/**
 * A queue of its own for one section, and in it one for each host: JSON
 * answers, two questions at a time.
 * (The server hands in its own `fetch`, see `lib/report/serverFetch.ts`.)
 */
export function createCityFetcher(fetchImpl?: typeof fetch): CityFetcher {
  const turns = new Map<string, ReturnType<typeof createLimiter>>();
  return async (url, signal) => {
    const { host } = new URL(url);
    const turn = turns.get(host) ?? createLimiter(CITY_PARALLEL_REQUESTS);
    turns.set(host, turn);
    const limitMs = ANSWER_LIMIT_MS[host];
    const { data } = await turn(
      () =>
        fetchPicture(url, CITY_RETRY_WAITS_MS, false, {
          // The clock starts when the question's turn comes.
          signal:
            limitMs === undefined
              ? signal
              : AbortSignal.any([signal, AbortSignal.timeout(limitMs)]),
          ...(fetchImpl ? { fetchImpl } : {}),
        }),
      signal,
    );
    const parsed: unknown = JSON.parse(new TextDecoder().decode(data));
    return parsed;
  };
}

/** Records do not change while the page is open; one quiet second try. */
export const CITY_QUERY_DEFAULTS = {
  staleTime: Infinity,
  retry: 1,
  retryDelay: 1_500,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const;

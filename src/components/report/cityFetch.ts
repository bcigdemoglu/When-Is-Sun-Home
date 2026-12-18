/**
 * Asking the City of Portland's server (www.portlandmaps.com), for the
 * report's Trees and Property sections. Each section has its own queue of
 * two questions at a time (`createCityFetcher`), so one section's questions
 * never wait behind the other's.
 *
 * The city's server turns a burst away (without the headers a browser needs
 * to read the refusal): a question that is turned away is asked again after
 * a short wait, as the regional photos are.
 */
import type { UseQueryResult } from "@tanstack/react-query";
import { createLimiter, fetchPicture } from "@/components/map/imagery";
import type { Loadable } from "./treesModel";

const CITY_PARALLEL_REQUESTS = 2;
const CITY_RETRY_WAITS_MS: readonly number[] = [400, 1_200];
export type CityFetcher = (url: string, signal: AbortSignal) => Promise<unknown>;

/**
 * A queue of its own for one section: JSON answers, two questions at a time.
 * (The server hands in its own `fetch`, see `lib/report/serverFetch.ts`.)
 */
export function createCityFetcher(fetchImpl?: typeof fetch): CityFetcher {
  const turn = createLimiter(CITY_PARALLEL_REQUESTS);
  return async (url, signal) => {
    const { data } = await turn(
      () =>
        fetchPicture(url, CITY_RETRY_WAITS_MS, false, {
          signal,
          ...(fetchImpl ? { fetchImpl } : {}),
        }),
      signal,
    );
    return JSON.parse(new TextDecoder().decode(data));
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

/** A query's state as a section shows it: "none" when it was never asked. */
export function loadable<T>(query: UseQueryResult<T>, asked: boolean): Loadable<T> {
  if (!asked) return { state: "none" };
  if (query.isSuccess) return { state: "ready", value: query.data };
  if (query.isError) return { state: "error" };
  return { state: "loading" };
}

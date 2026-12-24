/**
 * The server's ONE way out to the network, for the agent-facing report.
 *
 *  - Only the hosts the browser app itself reads are allowed (no listing
 *    site, no Esri, no Nominatim): anything else is refused before a request.
 *  - Every request names the app (`User-Agent`), as OpenFreeMap's terms and
 *    Overpass ask.
 *  - A few requests at a time per host (OpenFreeMap allows 4 in parallel for
 *    a download a user started; the City of Portland gets 2, as from the
 *    browser).
 *  - Answers are kept in Next's data cache per host: map tiles and terrain
 *    a day (the tile index an hour), the city's records and the geocoder a
 *    day. A burst of agents asking about one street costs the upstreams
 *    one request.
 *  - Tests and the local e2e harness may point every upstream at one mock
 *    server (`SUN_UPSTREAM_ORIGIN`, refused on Vercel): `https://host/path`
 *    becomes `<origin>/host/path`.
 */
import { createLimiter } from "@/components/map/imagery";
import { BUILDINGS_USER_AGENT } from "@/lib/buildings/server";

interface HostRule {
  parallel: number;
  /** Seconds an answer is reused from the data cache (0: not cached). */
  revalidateS: number;
}

const DAY_S = 86_400;

export const UPSTREAM_HOSTS: Readonly<Record<string, HostRule>> = {
  "tiles.openfreemap.org": { parallel: 4, revalidateS: DAY_S },
  "s3.amazonaws.com": { parallel: 4, revalidateS: DAY_S },
  "overpass-api.de": { parallel: 1, revalidateS: 0 },
  "overpass.private.coffee": { parallel: 1, revalidateS: 0 },
  "www.portlandmaps.com": { parallel: 2, revalidateS: DAY_S },
  "www3.multco.us": { parallel: 2, revalidateS: DAY_S },
  "photon.komoot.io": { parallel: 1, revalidateS: DAY_S },
};

/** The tile index names this week's build: asked again hourly, like the browser does. */
const TILE_INDEX_REVALIDATE_S = 3_600;

export class UpstreamRefusedError extends Error {
  constructor(host: string) {
    super(`Requests to ${host} are not allowed from the server`);
    this.name = "UpstreamRefusedError";
  }
}

/** Where upstream requests really go: the real host, or the local mock server. */
export function upstreamOrigin(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const origin = env["SUN_UPSTREAM_ORIGIN"]?.replace(/\/+$/, "") ?? "";
  const onVercel = (env["VERCEL"] ?? "") !== "";
  return origin === "" || onVercel ? null : origin;
}

export function routeUpstream(url: URL, origin: string | null): string {
  return origin !== null && origin !== ""
    ? `${origin}/${url.host}${url.pathname}${url.search}`
    : url.href;
}

const limiters = new Map<string, ReturnType<typeof createLimiter>>();
function limiterFor(host: string, parallel: number) {
  let limiter = limiters.get(host);
  if (!limiter) {
    limiter = createLimiter(parallel);
    limiters.set(host, limiter);
  }
  return limiter;
}

/** A `fetch` for the server's report: allow-listed, named, queued and cached per host. */
export const serverFetch: typeof fetch = async (input, init = {}) => {
  const url = new URL(
    typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
  );
  const rule = UPSTREAM_HOSTS[url.host];
  if (url.protocol !== "https:" || !rule) throw new UpstreamRefusedError(url.host);
  const headers = new Headers(init.headers);
  headers.set("User-Agent", BUILDINGS_USER_AGENT);
  const method = (init.method ?? "GET").toUpperCase();
  const revalidate =
    url.host === "tiles.openfreemap.org" && url.pathname.replace(/\/$/, "") === "/planet"
      ? TILE_INDEX_REVALIDATE_S
      : rule.revalidateS;
  const cache: RequestInit =
    method === "GET" && revalidate > 0 ? { next: { revalidate } } : { cache: "no-store" };
  return limiterFor(url.host, rule.parallel)(
    () =>
      fetch(routeUpstream(url, upstreamOrigin()), {
        ...init,
        headers,
        ...cache,
      }),
    init.signal ?? undefined,
  );
};

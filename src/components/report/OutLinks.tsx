"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useSyncExternalStore, type JSX } from "react";
import { lotKey, propertyInput, type PropertyRecords } from "@/lib/report/propertyPlan";
import type { Place } from "@/lib/types";
import { outLinks, type OutLink } from "./propertyView";

const LINK =
  "inline-flex h-11 shrink-0 items-center gap-1 rounded-full border border-line bg-surface px-3.5 text-sm font-medium whitespace-nowrap text-ink select-none hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent";

/** The place on other sites, each in a new tab (or its app, on a phone that has it). */
export function OutLinks({
  links,
  className = "",
}: {
  links: readonly OutLink[];
  className?: string;
}): JSX.Element {
  return (
    <nav aria-label="Open this place elsewhere" className={`flex gap-2 ${className}`}>
      {links.map(({ site, href }) => (
        <a
          key={site}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open on ${site}`}
          className={LINK}
        >
          {site} <span aria-hidden="true">↗</span>
        </a>
      ))}
    </nav>
  );
}

/**
 * The county's record for the place, if the Property section has loaded it.
 * Read from the cache itself, not with `useQuery`: a query keeps the options
 * of whoever rendered last, so a second observer that cannot fetch would
 * break the section's own retry.
 */
function useCachedLot(place: Place): PropertyRecords["lot"] | undefined {
  const client = useQueryClient();
  const subscribe = useCallback(
    (onChange: () => void) => client.getQueryCache().subscribe(onChange),
    [client],
  );
  const read = () => client.getQueryData<PropertyRecords["lot"]>(lotKey(propertyInput(place)));
  return useSyncExternalStore(subscribe, read, read);
}

/** The pin view's links out: exact once the county's record is here, which they never ask for. */
export function PinLinks({ place, className }: { place: Place; className?: string }): JSX.Element {
  const record = useCachedLot(place)?.record ?? null;
  return (
    <OutLinks links={outLinks(place, record)} {...(className !== undefined ? { className } : {})} />
  );
}

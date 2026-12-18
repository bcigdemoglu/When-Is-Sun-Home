"use client";

/**
 * Holds the server's reading copy of the report (for clients that do not run
 * the app). The page only sends it to requests that are not a browser's
 * navigation; should a browser get it all the same (one that sends no
 * `Sec-Fetch-*` headers), it is hidden as soon as the app is running.
 */
import { useSyncExternalStore, type ReactNode } from "react";

const subscribe = () => () => {};

export function ReadingCopy({ children }: { children: ReactNode }) {
  // False on the server and while hydrating, true once the app runs here.
  const running = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  return (
    <main id="reading-copy" hidden={running}>
      {children}
    </main>
  );
}

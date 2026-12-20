"use client";

/**
 * Holds the server's reading copy of the report (for clients that do not run
 * the app). The page only sends it to requests that are not a browser's
 * navigation; should a browser get it all the same (one that sends no
 * `Sec-Fetch-*` headers), it is hidden as soon as the app is running.
 */
import { useSyncExternalStore, type JSX, type ReactNode } from "react";

/** Nothing to stop listening to: whether the app runs here never changes. */
function unsubscribeNothing(): void {
  // Deliberately empty.
}

/** The value never changes once the app runs, so there is nothing to listen to. */
const subscribe = () => unsubscribeNothing;

export function ReadingCopy({ children }: { children: ReactNode }): JSX.Element {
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

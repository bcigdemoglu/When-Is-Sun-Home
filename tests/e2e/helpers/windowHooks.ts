/**
 * What the browser tests hang on `window` to watch the app from outside
 * (`page.addInitScript` sets them, `page.evaluate` reads them). The app
 * itself never sets or reads any of these.
 */
import type { SharedData } from "../pages/share";

declare global {
  interface Window {
    /** Location requests the app made (first-run.spec). */
    __locationRequests?: number;
    /** Answers a pending location request, when the test says so. */
    __answerLocation?: (latitude: number, longitude: number) => void;
    /** `history.replaceState` calls (links.spec). */
    __replaceStateCalls?: number;
    /** Set only if markup in a link ever ran (links.spec). */
    __xss?: number;
    /** What the fake share sheet and clipboard received (pages/share.ts). */
    __shared?: SharedData[];
    __copied?: string[];
  }
}

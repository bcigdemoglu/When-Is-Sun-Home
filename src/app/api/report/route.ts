/**
 * GET /api/report?lat=…&lng=…  or  ?q=<address or listing link>
 *
 * The place report as JSON — the same numbers and words as the app's report.
 * All the logic lives in `src/lib/report/` (see `http.ts`); a route file may
 * only export handlers and segment config.
 */
import { handleReportRequest, preflight } from "@/lib/report/http";

export const runtime = "nodejs";
/** Seconds. The handler's own deadline is 25 s. */
export const maxDuration = 30;

export function GET(request: Request): Promise<Response> {
  return handleReportRequest(request, "json");
}

/** CORS preflight: any site may read the report. */
export function OPTIONS(): Response {
  return preflight();
}

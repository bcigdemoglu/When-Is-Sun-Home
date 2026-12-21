/**
 * GET /api/report.md?lat=…&lng=…  or  ?q=<address or listing link>
 *
 * The place report as markdown (also what `/?lat=…` answers to a request
 * that asks for `text/markdown`, see `next.config.ts`). All the logic lives in
 * `src/lib/report/` (see `http.ts`).
 */
import { handleReportRequest, preflight } from "@/lib/report/http";

export const runtime = "nodejs";
/** Seconds. The handler's own deadline is 25 s. */
export const maxDuration = 30;

export function GET(request: Request): Promise<Response> {
  return handleReportRequest(request, "markdown");
}

/** CORS preflight: any site may read the report. */
export function OPTIONS(): Response {
  return preflight();
}

/** GET /llms.txt — how an agent uses this site (`src/lib/report/guide.ts`). */
import { toMarkdown } from "@/lib/report/document";
import { guideBlocks } from "@/lib/report/guide";

export function GET(): Response {
  return new Response(toMarkdown(guideBlocks()), {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "cache-control": "public, max-age=3600, s-maxage=86400",
      "access-control-allow-origin": "*",
    },
  });
}

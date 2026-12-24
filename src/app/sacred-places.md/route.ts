/** GET /sacred-places.md: the "Indigenous sacred places" layer's list, for AI agents and scripts. */
import { toMarkdown } from "@/lib/report/document";
import { SACRED_PLACES } from "@/lib/sacredPlaces/places";
import { sacredPlacesDocument } from "@/lib/sacredPlaces/words";

export const dynamic = "force-static";

export function GET(): Response {
  return new Response(toMarkdown(sacredPlacesDocument(SACRED_PLACES)), {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "access-control-allow-origin": "*",
    },
  });
}

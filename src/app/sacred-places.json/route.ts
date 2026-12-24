/** GET /sacred-places.json: the same list as /sacred-places.md, structured. */
import { SACRED_PLACES } from "@/lib/sacredPlaces/places";
import {
  SACRED_INTRO,
  SACRED_LABEL,
  SACRED_NOT_ABOUT_HOUSES,
  SACRED_NOTE,
} from "@/lib/sacredPlaces/words";

export const dynamic = "force-static";

export function GET(): Response {
  return Response.json(
    {
      title: SACRED_LABEL,
      about: SACRED_INTRO,
      note: SACRED_NOTE,
      limits: SACRED_NOT_ABOUT_HOUSES,
      places: SACRED_PLACES,
    },
    { headers: { "access-control-allow-origin": "*" } },
  );
}

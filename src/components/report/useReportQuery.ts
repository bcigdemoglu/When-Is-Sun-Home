import { reportQuery } from "@/lib/report/request";
import { pickSettings, useSettings, useSettingsHydrated } from "@/state";

/**
 * The report query (`reportQuery`) for the settings on screen, so links to
 * the report follow the pin, the day, the time and the viewpoint as they
 * change. Until the settings have loaded it is `initial`: what the server
 * rendered from the page's own link.
 */
export function useReportQuery(initial = ""): string {
  const hydrated = useSettingsHydrated();
  const live = useSettings((state) => reportQuery(pickSettings(state)).toString());
  return hydrated ? live : initial;
}

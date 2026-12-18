/** How many buildings, and where their heights came from (pure: browser and server). */
import type { BuildingCollection } from "@/lib/types";

export interface BuildingStats {
  total: number;
  /** Buildings by where their height came from. */
  tagged: number;
  levels: number;
  default: number;
}

export function buildingStats(buildings: BuildingCollection): BuildingStats {
  const stats: BuildingStats = {
    total: buildings.features.length,
    tagged: 0,
    levels: 0,
    default: 0,
  };
  for (const feature of buildings.features) stats[feature.properties.heightSource]++;
  return stats;
}

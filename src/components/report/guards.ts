/** Small guards for the report's pure modules. */

/** Indexed reads whose index is in bounds by construction: one shared helper (`lib/arrays`). */
export { at } from "@/lib/arrays";

/** A string with something in it: neither missing nor empty. */
export function hasText(value: string | null | undefined): value is string {
  return value !== null && value !== undefined && value !== "";
}

/** A count, area, price or year that is on file: present and above zero. */
export function isPositive(value: number | null | undefined): value is number {
  return value !== null && value !== undefined && value > 0;
}

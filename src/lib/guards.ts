/**
 * Narrowing for values whose shape is not known in advance — parsed JSON,
 * browser storage, thrown values, other services' answers — so that reading
 * them never takes a type assertion.
 */

export type UnknownRecord = Record<string, unknown>;

/** Any non-null object (arrays included): its properties can be read as `unknown`. */
export function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null;
}

/** A non-null object that is not an array. */
export function isPlainRecord(value: unknown): value is UnknownRecord {
  return isRecord(value) && !Array.isArray(value);
}

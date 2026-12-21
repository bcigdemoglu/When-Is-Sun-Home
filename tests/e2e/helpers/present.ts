/**
 * Reads a browser test expects to succeed: a miss throws, naming what was
 * missing, instead of handing `undefined` to the next step.
 */

/** `value`, which the test expects to exist: `null` or `undefined` throws, naming `what`. */
export function defined<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`Expected ${what}`);
  return value;
}

/** The item at `index` (negative counts from the end), which the test expects to be there. */
export function nth<T>(items: readonly T[], index: number): T {
  const item = items.at(index);
  if (item === undefined) {
    throw new RangeError(`Expected an item at ${String(index)}, found ${String(items.length)}`);
  }
  return item;
}

/**
 * Test helpers shared by the app, places, search and share component tests.
 */

/**
 * The item at `index` (negative counts from the end), for a test that expects
 * it to be there: a miss throws, naming the index, instead of handing
 * `undefined` to the next assertion.
 */
export function nth<T>(items: readonly T[], index: number): T {
  const item = items.at(index);
  if (item === undefined) {
    throw new RangeError(`Expected an item at ${String(index)}, found ${String(items.length)}`);
  }
  return item;
}

/** `value`, which the test expects to exist: `null` or `undefined` throws, naming `what`. */
export function defined<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`Expected ${what}`);
  return value;
}

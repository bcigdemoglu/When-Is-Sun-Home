/**
 * TEST HELPERS ONLY — never import this from application code.
 */
import fc from "fast-check";

/**
 * A real number in [min, max], mostly UNIFORMLY distributed.
 *
 * `fc.double` is uniform over float bit patterns, so almost everything it
 * produces is within a hair of zero — "random" buildings would all sit on the
 * observer or on an axis. This draws uniformly instead, and mixes in some
 * `fc.double` values to keep its edge cases (0, the bounds, tiny numbers).
 */
export function real(min: number, max: number): fc.Arbitrary<number> {
  const steps = 2 ** 31 - 1;
  const uniform = fc
    .integer({ min: 0, max: steps })
    .map((i) => Math.min(max, min + ((max - min) * i) / steps));
  return fc.oneof(
    { weight: 5, arbitrary: uniform },
    { weight: 1, arbitrary: fc.double({ min, max, noNaN: true }) },
  );
}

/** `items[i]`, failing the test when there is no such element. */
export function at<T>(items: ArrayLike<T>, i: number): T {
  const item = items[i];
  if (item === undefined) throw new RangeError(`No element ${i} in an array of ${items.length}`);
  return item;
}

/** `value`, failing the test when it is null or undefined. */
export function defined<T>(value: T | null | undefined, what = "value"): T {
  if (value === null || value === undefined) throw new TypeError(`Expected a ${what}`);
  return value;
}

/** `value` as an instance of `type`, failing the test when it is not one. */
export function instanceOf<T>(value: unknown, type: abstract new (...args: never[]) => T): T {
  if (!(value instanceof type)) {
    throw new TypeError(`Expected a ${type.name}, got ${String(value)}`);
  }
  return value;
}

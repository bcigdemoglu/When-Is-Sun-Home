/**
 * Checked element reads for arrays whose indexes are in bounds by construction (the engine's vertices, grid nodes,
 * pixels, per-bin values).
 *
 * The engine indexes those arrays with offsets that are in bounds by
 * construction. These helpers state that invariant where it is relied on:
 * they return the element, and throw if the invariant is ever broken instead
 * of letting an `undefined` read turn silently into NaN downstream.
 *
 * The typed variants exist for speed, not style: each sees only one kind of
 * array, so the JIT keeps it monomorphic and cheap to call. The very hottest
 * loops (the skyline's edge walk, the year grid, per-pixel decoding) check
 * their reads inline instead (`if (v === undefined) throw …`): measured, a
 * call per read there costs up to half the skyline's speed.
 */

function outOfBounds(index: number, length: number): RangeError {
  return new RangeError(`Index ${index} is out of bounds (length ${length})`);
}

/** Element `index` of a plain array or other array-like. */
export function at<T>(xs: ArrayLike<T>, index: number): T {
  const value = xs[index];
  if (value === undefined) throw outOfBounds(index, xs.length);
  return value;
}

/** Element `index` of a Float64Array. */
export function float64At(xs: Float64Array, index: number): number {
  const value = xs[index];
  if (value === undefined) throw outOfBounds(index, xs.length);
  return value;
}

/** Element `index` of a Float32Array. */
export function float32At(xs: Float32Array, index: number): number {
  const value = xs[index];
  if (value === undefined) throw outOfBounds(index, xs.length);
  return value;
}

/** Element `index` of an Int32Array. */
export function int32At(xs: Int32Array, index: number): number {
  const value = xs[index];
  if (value === undefined) throw outOfBounds(index, xs.length);
  return value;
}

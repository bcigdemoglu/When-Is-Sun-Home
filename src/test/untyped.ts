/**
 * For robustness tests: call a function with arguments OUTSIDE its declared
 * types — what corrupt storage, a hand-edited link or a careless caller can
 * hand it at run time — and get its result back as `unknown`. Said outright,
 * instead of a type assertion that pretends the junk is valid.
 */
export function callUntyped(fn: (...args: never[]) => unknown, ...args: unknown[]): unknown {
  const result: unknown = Reflect.apply(fn, undefined, args);
  return result;
}
